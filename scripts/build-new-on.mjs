// Builds docs/new-on.json: movies that arrived on a streaming service in the last few days, for the "New on…" page.
// Source: Watchmode's /releases endpoint (https://api.watchmode.com/docs). Titles are matched to TMDB by tmdb_id,
// and poster, year and language come from TMDB. Run daily; entries stay for DAYS days.
//
// Item format: { id: tmdbId, t: title, p: posterPath, y: year, l: language, s: serviceName, d: dateAddedToService }
import fs from "node:fs";

const WM = process.env.WATCHMODE_BASE || "https://api.watchmode.com/v1";
const TMDB = process.env.TMDB_BASE || "https://api.themoviedb.org/3";
const WKEY = process.env.WATCHMODE_API_KEY, TKEY = process.env.TMDB_API_KEY;
const OUT = process.env.OUT || "docs/new-on.json";
const DAYS = Number(process.env.DAYS || 14);
if (!WKEY) { console.log("WATCHMODE_API_KEY is not set, so the New on file is not updated."); process.exit(0); }
if (!TKEY) { console.error("TMDB_API_KEY is not set."); process.exit(1); }

const day = ms => new Date(ms).toISOString().slice(0, 10);
const now = Date.now(), today = day(now), from = day(now - DAYS * 864e5);
const sleep = ms => new Promise(r => setTimeout(r, ms));

async function getJson(url, headers) {
  for (let i = 0; i < 4; i++) {
    const r = await fetch(url, { headers });
    if (r.status === 429) { await sleep(2000 * (i + 1)); continue; }
    if (!r.ok) throw new Error(url.split("?")[0] + " HTTP " + r.status);
    return r.json();
  }
  throw new Error("Rate limited: " + url.split("?")[0]);
}

// 0. which services are subscription, free (ad-supported), buy/rent or TV-channel apps, for the My services popup (one more request)
try {
  const src = await getJson(`${WM}/sources/?regions=US`, { "X-API-Key": WKEY });
  const types = {};
  for (const s of (Array.isArray(src) ? src : (src.sources || []))) if (s && s.name && s.type) types[s.name] = s.type;
  if (Object.keys(types).length) { fs.writeFileSync(process.env.TYPES_OUT || "docs/service-types.json", JSON.stringify({ v: 1, built: today, types }) + "\n"); console.log("Service types:", Object.keys(types).length); }
} catch (e) { console.log("Could not get the service types:", e.message); }

// 1. releases on streaming sources in the window (one request, up to 250 titles)
const rel = await getJson(`${WM}/releases/?start_date=${from}&end_date=${today}&limit=250`, { "X-API-Key": WKEY });
const list = Array.isArray(rel) ? rel : (rel.releases || []);
const fresh = list.filter(r => r && r.tmdb_id && (r.tmdb_type === "movie" || r.type === "movie" || r.type === "tv_movie") && r.source_name && r.source_release_date
  && r.source_release_date >= from && r.source_release_date <= today);
console.log("Releases returned:", list.length, "| movies in the window:", fresh.length);

// 2. keep earlier entries that are still inside the window
let old = [], rejectedOld = []; // an older file without "rejected" was never checked against the US, so it is rebuilt
try { const prev = JSON.parse(fs.readFileSync(OUT, "utf8")); old = prev.rejected ? (prev.items || []) : []; rejectedOld = prev.rejected || []; } catch (e) {}
const rejected = new Map(rejectedOld.map(k => [k, 1]));
const known = new Set(old.map(o => o.id + "|" + o.s));

// 2b. the releases feed covers every country, so each new arrival is checked against the United States (1 request per new title)
const confirmed = [];
for (const r of fresh) {
  const key = r.tmdb_id + "|" + r.source_name;
  if (known.has(key)) { confirmed.push(r); continue; }
  const rk = key + "|" + r.source_release_date;
  if (rejected.has(rk)) continue;
  try {
    const src = await getJson(`${WM}/title/${r.id}/sources/?regions=US`, { "X-API-Key": WKEY });
    const rows = Array.isArray(src) ? src : (src.sources || []);
    const ok = rows.some(s => s.source_id === r.source_id && (!s.region || s.region === "US") && s.type !== "buy" && s.type !== "rent" && s.type !== "purchase");
    if (ok) confirmed.push(r); else { rejected.set(rk, 1); console.log("Not in the US:", r.title, "on", r.source_name); }
  } catch (e) { console.log("Could not confirm", r.title, e.message); confirmed.push(r); } // can't check: keep it
}
fresh.length = 0; fresh.push(...confirmed);
const details = new Map(old.map(o => [o.id, { t: o.t, p: o.p, y: o.y, l: o.l }]));

// 3. TMDB details for titles we haven't seen
const need = [...new Set(fresh.map(r => r.tmdb_id))].filter(id => !details.has(id));
let i = 0;
await Promise.all(Array.from({ length: 6 }, async () => {
  while (i < need.length) {
    const id = need[i++];
    try {
      const d = await getJson(`${TMDB}/movie/${id}?api_key=${TKEY}&language=en-US`);
      details.set(id, { t: d.title || "", p: (d.poster_path || "").replace(/^\//, ""), y: parseInt((d.release_date || "").slice(0, 4), 10) || 0, l: d.original_language || "" });
    } catch (e) { console.log("No TMDB details for", id, e.message); }
  }
}));

const items = new Map();
for (const o of old) if (o.d >= from) items.set(o.id + "|" + o.s, o);
for (const r of fresh) {
  const d = details.get(r.tmdb_id); if (!d || !d.t) continue;
  items.set(r.tmdb_id + "|" + r.source_name, { id: r.tmdb_id, t: d.t, p: d.p, y: d.y, l: d.l, s: r.source_name, d: r.source_release_date });
}
const out = [...items.values()].sort((a, b) => b.d.localeCompare(a.d) || a.t.localeCompare(b.t));
const rej = [...rejected.keys()].filter(k => k.split("|").pop() >= from);
const body = JSON.stringify({ v: 1, built: today, days: DAYS, rejected: rej, items: out.length ? "__ITEMS__" : [] }).replace('"__ITEMS__"', "[\n" + out.map(o => JSON.stringify(o)).join(",\n") + "\n]");
fs.writeFileSync(OUT, body + "\n");
console.log("Wrote", out.length, "entries to", OUT);
