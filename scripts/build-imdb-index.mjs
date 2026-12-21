// Builds docs/imdb-index.json: every movie with enough IMDb votes, with its IMDb score and TMDB details.
// IMDb publishes the scores as free datasets (personal, non-commercial use): https://developer.imdb.com/non-commercial-datasets/
// Each IMDb id is matched to a TMDB film once with TMDB's /find endpoint. Matches are kept in the file,
// so later runs only look up films that are new.
//
// Entry format: [tmdbId, imdbNumber, scoreTimes10, votes, year, [tmdbGenreIds], title, posterPathWithoutSlash, language]
import fs from "node:fs";
import zlib from "node:zlib";
import readline from "node:readline";
import { Readable } from "node:stream";

const TMDB = process.env.TMDB_BASE || "https://api.themoviedb.org/3";
const IMDB = process.env.IMDB_BASE || "https://datasets.imdbws.com";
const KEY = process.env.TMDB_API_KEY;
const OUT = process.env.OUT || "docs/imdb-index.json";
const MIN_VOTES = Number(process.env.MIN_VOTES || 1000);
const BUDGET_MS = Number(process.env.BUDGET_MIN || 100) * 60000; // stop looking up new films after this long; the next run carries on
const CONCURRENCY = Number(process.env.CONCURRENCY || 12);
if (!KEY) { console.error("TMDB_API_KEY is not set."); process.exit(1); }

const started = Date.now();
const sleep = ms => new Promise(r => setTimeout(r, ms));

async function* rows(name) {
  const res = await fetch(IMDB + "/" + name);
  if (!res.ok) throw new Error(name + ": HTTP " + res.status);
  const rl = readline.createInterface({ input: Readable.fromWeb(res.body).pipe(zlib.createGunzip()), crlfDelay: Infinity });
  let first = true;
  for await (const line of rl) { if (first) { first = false; continue; } yield line.split("\t"); }
}
const num = tt => parseInt(tt.slice(2), 10);

// 1. scores for films with enough votes
const scores = new Map(); // imdb number -> { r: score x 10, v: votes }
for await (const [tt, avg, votes] of rows("title.ratings.tsv.gz")) {
  const v = parseInt(votes, 10), r = Math.round(parseFloat(avg) * 10);
  if (v >= MIN_VOTES && r > 0) scores.set(num(tt), { r, v });
}
console.log("Rated titles with", MIN_VOTES + "+ votes:", scores.size);

// 2. keep only feature films and TV movies, and note their year
const years = new Map();
for await (const [tt, type, , , , year] of rows("title.basics.tsv.gz")) {
  if (type !== "movie" && type !== "tvMovie") continue;
  const n = num(tt); if (!scores.has(n)) continue;
  years.set(n, parseInt(year, 10) || 0);
}
for (const n of [...scores.keys()]) if (!years.has(n)) scores.delete(n);
console.log("Movies:", scores.size);

// 3. earlier results (so only new films need a TMDB lookup)
let prev = { films: [], x: [] };
try { prev = JSON.parse(fs.readFileSync(OUT, "utf8")); } catch (e) {}
const known = new Map((prev.films || []).map(f => [f[1], f]));
const misses = new Set(prev.x || []);

const films = [], seenTmdb = new Set(), todo = [];
for (const [n, s] of scores) {
  const old = known.get(n);
  if (old) { if (!seenTmdb.has(old[0])) { seenTmdb.add(old[0]); films.push([old[0], n, s.r, s.v, years.get(n) || old[4], old[5], old[6], old[7], old[8]]); } }
  else if (!misses.has(n)) todo.push(n);
}
todo.sort((a, b) => scores.get(b).v - scores.get(a).v); // most-voted first, in case time runs out
console.log("Already matched:", films.length, "| to look up:", todo.length);

// 4. match new films to TMDB
async function find(n) {
  const url = TMDB + "/find/tt" + String(n).padStart(7, "0") + "?external_source=imdb_id&language=en-US&api_key=" + KEY;
  for (let a = 0; a < 6; a++) {
    try {
      const res = await fetch(url);
      if (res.status === 429 || res.status >= 500) { await sleep((Number(res.headers.get("retry-after")) || 2 ** a) * 1000); continue; }
      if (!res.ok) return undefined;
      const j = await res.json();
      return (j.movie_results || [])[0] || null;
    } catch (e) { await sleep(1000 * (a + 1)); }
  }
  return undefined; // couldn't reach TMDB: try again next run
}
let idx = 0, done = 0, failed = 0, stopped = false;
async function worker() {
  while (idx < todo.length) {
    if (Date.now() - started > BUDGET_MS) { stopped = true; return; }
    const n = todo[idx++], s = scores.get(n), m = await find(n);
    if (m === undefined) failed++;
    else if (m === null) misses.add(n);
    else if (!seenTmdb.has(m.id)) {
      seenTmdb.add(m.id);
      films.push([m.id, n, s.r, s.v, years.get(n) || parseInt((m.release_date || "").slice(0, 4), 10) || 0, m.genre_ids || [], m.title || "", (m.poster_path || "").replace(/^\//, ""), m.original_language || ""]);
    }
    if (++done % 2000 === 0) console.log("Looked up", done, "of", todo.length);
  }
}
await Promise.all(Array.from({ length: CONCURRENCY }, worker));
console.log("Looked up", done, "| no TMDB match:", misses.size, "| failed (will retry):", failed, stopped ? "| stopped early (time budget)" : "");

// 5. write the file (one film per line keeps changes easy to read)
if (films.length < 100 && !fs.existsSync(OUT)) { console.error("Too few films to be right. Not writing a file."); process.exit(1); }
films.sort((a, b) => a[0] - b[0]);
const body = '{"v":1,"built":"' + new Date().toISOString().slice(0, 10) + '","minVotes":' + MIN_VOTES + ',"films":[\n' + films.map(f => JSON.stringify(f)).join(",\n") + '\n],"x":' + JSON.stringify([...misses].sort((a, b) => a - b)) + "}\n";
fs.writeFileSync(OUT, body);
console.log("Wrote", OUT, "with", films.length, "films,", (body.length / 1e6).toFixed(1), "MB");
