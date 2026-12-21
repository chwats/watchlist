// Daily background job: re-checks streaming availability for every unwatched film on every list in Firestore.
// Runs from .github/workflows/refresh.yml. Needs two secrets: FIREBASE_SERVICE_ACCOUNT and TMDB_API_KEY.
import { initializeApp, cert } from "firebase-admin/app";
import { getFirestore } from "firebase-admin/firestore";
import { providersFrom, availPatch, isDue } from "./lib.mjs";

const { FIREBASE_SERVICE_ACCOUNT, TMDB_API_KEY } = process.env;
if (!FIREBASE_SERVICE_ACCOUNT || !TMDB_API_KEY) {
  console.log("Skipping: add the FIREBASE_SERVICE_ACCOUNT and TMDB_API_KEY secrets to turn this job on.");
  process.exit(0);
}
const TZ = process.env.APP_TIMEZONE || "America/New_York";
const MAX_PER_USER = Number(process.env.MAX_PER_USER || 300);
const today = new Date().toLocaleDateString("en-CA", { timeZone: TZ });

let account;
try { account = JSON.parse(FIREBASE_SERVICE_ACCOUNT); }
catch (e) { console.error("FIREBASE_SERVICE_ACCOUNT is not valid JSON. Paste the whole key file into the secret."); process.exit(1); }
initializeApp({ credential: cert(account) });
const db = getFirestore();

async function tmdb(id, attempt = 1) {
  const u = new URL("https://api.themoviedb.org/3/movie/" + id);
  u.searchParams.set("api_key", TMDB_API_KEY);
  u.searchParams.set("append_to_response", "watch/providers");
  const r = await fetch(u);
  if (r.status === 429 && attempt < 4) { await new Promise(res => setTimeout(res, (Number(r.headers.get("retry-after")) || 2) * 1000)); return tmdb(id, attempt + 1); }
  if (!r.ok) throw new Error("TMDB " + r.status);
  return r.json();
}

async function pool(items, size, fn) {
  const queue = items.slice();
  await Promise.all(Array.from({ length: Math.min(size, queue.length) }, async () => { while (queue.length) await fn(queue.shift()); }));
}

let checked = 0, tagged = 0, failed = 0;
const users = await db.collection("users").listDocuments();
for (const userRef of users) {
  const settings = (await userRef.get()).data() || {};
  const region = settings.region || "US";
  const snap = await userRef.collection("movies").get();
  const due = snap.docs.filter(d => isDue(d.data(), region, today))
    .sort((a, b) => (a.data().checked || "").localeCompare(b.data().checked || "")).slice(0, MAX_PER_USER);
  console.log(`User ${userRef.id.slice(0, 6)}…: ${snap.size} films, ${due.length} due, region ${region}`);
  await pool(due, 4, async doc => {
    const m = doc.data();
    try {
      const d = await tmdb(m.tmdbId);
      const patch = availPatch(m, providersFrom(d, region), region, today);
      if (!m.lang && d.original_language) patch.lang = d.original_language;
      await doc.ref.update(patch);
      checked++; if (patch.newOn.length > (m.newOn || []).length) tagged++;
    } catch (e) { failed++; console.warn(`Could not refresh "${m.title}": ${e.message}`); }
  });
}
console.log(`Done. Checked ${checked} films, ${tagged} newly tagged, ${failed} failed.`);
if (failed && !checked) process.exit(1);
