import { initializeApp } from "https://www.gstatic.com/firebasejs/10.14.1/firebase-app.js";
import { getAuth, onAuthStateChanged, GoogleAuthProvider, signInWithPopup, signInWithRedirect, signOut } from "https://www.gstatic.com/firebasejs/10.14.1/firebase-auth.js";
import { getFirestore, collection, doc, onSnapshot, setDoc, deleteDoc } from "https://www.gstatic.com/firebasejs/10.14.1/firebase-firestore.js";
import { firebaseConfig, TMDB_API_KEY, OMDB_API_KEY } from "./config.js";

const SERVICES = ["Netflix", "Prime Video", "Hulu", "HBO Max", "Paramount+", "Disney+", "Peacock", "Apple TV+", "AMC+", "Starz", "YouTube"];
const ALIASES = { "Max": "HBO Max", "HBO Max": "HBO Max", "Disney Plus": "Disney+", "Apple TV Plus": "Apple TV+", "Apple TV": "Apple TV+",
  "Paramount Plus": "Paramount+", "Peacock Premium": "Peacock", "Peacock Premium Plus": "Peacock", "Tubi TV": "Tubi", "YouTube Free": "YouTube", "YouTube Premium": "YouTube", "The Criterion Channel": "Criterion Channel", "STARZ": "Starz", "AMC Plus": "AMC+" };
const REGIONS = [["US", "United States"], ["CA", "Canada"], ["GB", "United Kingdom"], ["AU", "Australia"], ["DE", "Germany"], ["FR", "France"], ["IN", "India"], ["JP", "Japan"]];
const IMG = "https://image.tmdb.org/t/p/";

const $ = s => document.querySelector(s);
const configured = !String(firebaseConfig.apiKey).startsWith("YOUR_");
let db, auth, uid = null, unsubMovies = null, unsubSettings = null;
const state = { movies: [], region: "US", myServices: [], hidden: [], onlyMineSvc: false, lists: [] };
let prefs = { tab: "queue", q: "", sort: "added", onlyMine: false, view: "list", hideWatched: false, hideSkipped: true, list: "" };
prefs.view = "home";
try { Object.assign(prefs, JSON.parse(localStorage.getItem("wl-prefs") || "{}")); } catch (e) {}
const savePrefs = () => { try { localStorage.setItem("wl-prefs", JSON.stringify(prefs)); } catch (e) {} };
const busy = new Set();
let ratingOpen = null, confirmId = null;
const el = {};

function h(tag, props, ...kids) {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(props || {})) {
    if (v == null || v === false) continue;
    if (k === "class") e.className = v;
    else if (k === "text") e.textContent = v;
    else if (k.startsWith("on")) e.addEventListener(k.slice(2), v);
    else e.setAttribute(k, v === true ? "" : v);
  }
  for (const c of kids.flat()) { if (c == null || c === false) continue; e.append(c.nodeType ? c : document.createTextNode(String(c))); }
  return e;
}
const today = () => new Date().toLocaleDateString("en-CA");
const fmtDate = d => d ? new Date(d + "T00:00:00").toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" }) : "";
const bookmark = () => { const s = document.createElementNS("http://www.w3.org/2000/svg", "svg"); s.setAttribute("viewBox", "0 0 24 24"); s.setAttribute("width", "14"); s.setAttribute("height", "14"); s.setAttribute("aria-hidden", "true"); s.setAttribute("class", "ico");
  const p = document.createElementNS("http://www.w3.org/2000/svg", "path"); p.setAttribute("d", "M6 3h12a1 1 0 0 1 1 1v17l-7-4.5L5 21V4a1 1 0 0 1 1-1z"); p.setAttribute("fill", "currentColor"); s.append(p); return s; };
const svgIcon = (d, size) => { const s = document.createElementNS("http://www.w3.org/2000/svg", "svg"); s.setAttribute("viewBox", "0 0 24 24"); s.setAttribute("width", size || "14"); s.setAttribute("height", size || "14"); s.setAttribute("aria-hidden", "true"); s.setAttribute("class", "ico");
  const p = document.createElementNS("http://www.w3.org/2000/svg", "path"); p.setAttribute("d", d); p.setAttribute("fill", "currentColor"); s.append(p); return s; };
const playIcon = () => svgIcon("M8 5.5v13a1 1 0 0 0 1.5.86l11-6.5a1 1 0 0 0 0-1.72l-11-6.5A1 1 0 0 0 8 5.5z");
const watchedBtn = (m, big, done) => h("button", { class: "btn watchedbtn" + (big ? "" : " small"), type: "button", title: "Watched. Click to mark as not watched.", "aria-label": "Watched. Click to mark as not watched.",
  onclick: () => { if (done) done(); if (m.wl) patchMovie(m.id, { watched: "", rating: 0 }); else deleteDoc(movieDoc(m.id)).catch(() => toast("Couldn't update it.")); } }, checkIcon(), "Watched");
const strokeIcon = (paths, size) => { const s = document.createElementNS("http://www.w3.org/2000/svg", "svg"); s.setAttribute("viewBox", "0 0 24 24"); s.setAttribute("width", size || "16"); s.setAttribute("height", size || "16"); s.setAttribute("aria-hidden", "true"); s.setAttribute("class", "ico");
  s.setAttribute("fill", "none"); s.setAttribute("stroke", "currentColor"); s.setAttribute("stroke-width", "2"); s.setAttribute("stroke-linecap", "round"); s.setAttribute("stroke-linejoin", "round");
  for (const d of paths) { const p = document.createElementNS("http://www.w3.org/2000/svg", "path"); p.setAttribute("d", d); s.append(p); } return s; };
const REV_ICONS = {
  rt: ["M12 21.5a7.5 7.5 0 1 0 0-15 7.5 7.5 0 0 0 0 15z", "M12 6.5C10.5 4.5 8.5 4.2 7 5c1.1.3 1.8.9 2.1 1.6M12 6.5c1.5-2 3.5-2.3 5-1.5-1.1.3-1.8.9-2.1 1.6M12 6.5V3.5"],
  mc: ["M4 5h16v11H9l-5 4z"],
  imdb: ["M12 3.5l2.7 5.5 6 .9-4.4 4.2 1 6-5.3-2.8-5.3 2.8 1-6L3.3 9.9l6-.9z"],
  lb: ["M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12z", "M12 14.8a2.8 2.8 0 1 0 0-5.6 2.8 2.8 0 0 0 0 5.6z"],
  ext: ["M14 4h6v6", "M20 4l-9 9", "M18 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h5"] };
function reviewLinks(d) {
  const q = encodeURIComponent(d.title);
  const link = (key, label, href) => h("a", { class: "btn revlink", href, target: "_blank", rel: "noopener" }, strokeIcon(REV_ICONS[key]), label, strokeIcon(REV_ICONS.ext, "14"));
  return h("section", { class: "stack" }, h("h2", { class: "sec", text: "Read reviews" }),
    h("div", { class: "revlinks" },
      link("rt", "Rotten Tomatoes", "https://www.rottentomatoes.com/search?search=" + q),
      link("mc", "Metacritic", "https://www.metacritic.com/search/" + q + "/"),
      link("imdb", "IMDb", d.imdb_id && /^tt\d+$/.test(d.imdb_id) ? "https://www.imdb.com/title/" + d.imdb_id + "/reviews/" : "https://www.imdb.com/find/?q=" + q),
      link("lb", "Letterboxd", "https://letterboxd.com/tmdb/" + d.id + "/")));
}
const checkIcon = () => svgIcon("M9 16.2 4.8 12l-1.4 1.4L9 19 21 7l-1.4-1.4z");
const markBtn = (small, onclick, disabled) => h("button", { class: "btn" + (small ? " small" : ""), type: "button", disabled: disabled || null, onclick }, checkIcon(), "Watched");
const onListBtn = (local, tmdbId, title, done) => h("button", { class: "pill onlist", type: "button", title: "Choose which lists it's in", onclick: () => { if (done) done(); openListPicker({ local, tmdbId, title }); } }, bookmark(), "Watchlist");
const withIcon0 = (ic, label) => [ic, label];
const withIcon = label => [bookmark(), label];
const fmtVotes = v => { const n = parseInt(String(v || "").replace(/\D/g, ""), 10); if (!n) return ""; return n >= 1000 ? (n / 1000).toFixed(1).replace(/\.0$/, "") + "k" : String(n); };
const fmtRun = m => m ? (m >= 60 ? Math.floor(m / 60) + "h " + String(m % 60).padStart(2, "0") + "m" : m + "m") : "";
function toast(msg) { const t = $("#toast"); t.textContent = msg; clearTimeout(toast.t); toast.t = setTimeout(() => t.textContent = "", 4500); }
const mineSet = () => new Set(state.myServices);
/* services you chose to hide from film cards (your own services always show) */
const showSvc = s => mineSet().has(s) || (!state.onlyMineSvc && !(state.hidden || []).includes(s));
const onMine = m => (m.services || []).some(s => mineSet().has(s));
const langName = code => {
  if (!code || code === "xx" || code === "en") return "";
  if (code === "cn") return "Cantonese";
  try { return new Intl.DisplayNames(["en"], { type: "language" }).of(code) || code.toUpperCase(); } catch (e) { return code.toUpperCase(); }
};
const hue = t => { let x = 0; for (const c of t) x = (x * 31 + c.charCodeAt(0)) % 360; return x; };

/* ---------- TMDB (posters, details, JustWatch-sourced availability) ---------- */
async function tmdb(path, params = {}) {
  const u = new URL("https://api.themoviedb.org/3" + path);
  u.searchParams.set("api_key", TMDB_API_KEY);
  for (const [k, v] of Object.entries(params)) if (v) u.searchParams.set(k, v);
  const r = await fetch(u);
  if (!r.ok) throw new Error("TMDB " + r.status);
  return r.json();
}
/* add-on versions sold through another store ("MGM+ Amazon Channel", "Roku Premium Channel"...) are hidden; they only add clutter */
const isAddon = n => /\b(Amazon|Apple TV|Roku Premium|Roku|Prime Video|YouTube Primetime|YouTube|Hulu)\s+(Premium\s+)?Channels?$/i.test(n) && !/^(The )?Roku Channel$/i.test(n);
const canon = n => ALIASES[n] || (n.startsWith("Amazon Prime Video") ? "Prime Video" : n.startsWith("Netflix") ? "Netflix" : n.startsWith("Peacock") ? "Peacock" : n.startsWith("Paramount") ? "Paramount+" : n);
function providersFrom(d) {
  const r = (d["watch/providers"] && d["watch/providers"].results || {})[state.region] || {};
  const names = [...(r.flatrate || []), ...(r.free || []), ...(r.ads || [])].filter(p => !isAddon(p.provider_name)).map(p => canon(p.provider_name));
  return { services: [...new Set(names)], rentBuy: !!((r.rent && r.rent.length) || (r.buy && r.buy.length)) };
}
async function tmdbDetails(id) {
  return mapDetails(await tmdb("/movie/" + id, { append_to_response: "credits,watch/providers" }));
}
function mapDetails(d) {
  const directors = (d.credits && d.credits.crew || []).filter(c => c.job === "Director").map(c => c.name);
  return Object.assign({
    tmdbId: d.id, title: d.title || "", year: parseInt((d.release_date || "").slice(0, 4), 10) || 0, director: directors.join(", "),
    runtime: d.runtime || 0, lang: d.original_language || "", genres: (d.genres || []).slice(0, 3).map(g => g.name), synopsis: d.overview || "", posterPath: d.poster_path || ""
  }, providersFrom(d));
}
/* ---------- Firestore ---------- */
const userDoc = () => doc(db, "users", uid);
const movieDoc = id => doc(db, "users", uid, "movies", id);
const clean = o => JSON.parse(JSON.stringify(o));
async function patchMovie(id, patch) {
  if (patch.checked) patch = Object.assign({}, patch, { region: state.region });
  if (patch.wl === true || patch.watched) patch = Object.assign({}, patch, { skip: false }); // adding or watching a film means you are interested after all
  try { await setDoc(movieDoc(id), clean(patch), { merge: true }); }
  catch (e) { toast("Couldn't save that change. Check your connection and try again."); }
}
const GUEST_KEY = "wl-guest";
const loadGuest = () => { try { return JSON.parse(localStorage.getItem(GUEST_KEY)) || {}; } catch (e) { return {}; } };
async function saveSettings(patch) {
  if (!uid) { // signed out: keep country and services in this browser only
    const g = Object.assign(loadGuest(), clean(patch)); try { localStorage.setItem(GUEST_KEY, JSON.stringify(g)); } catch (e) {}
    applySettings(g); return;
  }
  try { await setDoc(userDoc(), patch, { merge: true }); }
  catch (e) { toast("Couldn't save your settings."); }
}
function startSync() {
  unsubSettings = onSnapshot(userDoc(), s => applySettings(s.exists() ? s.data() : {}), () => toast("Couldn't load your settings."));
  unsubMovies = onSnapshot(collection(db, "users", uid, "movies"), snap => {
    state.movies = snap.docs.map(d => { const o = Object.assign({ services: [], genres: [], notes: "", newOn: [], watched: "", rating: 0, added: 0 }, d.data(), { id: d.id }); o.wl = o.wl === undefined ? !o.watched : !!o.wl; o.skip = !!o.skip; o.services = (o.services || []).filter(s => !isAddon(s)); return o; }); // wl = on the watchlist; watched is separate, a film can be both
    got.movies = true; maybeAuto();
    if (el.list) update();
  }, () => toast("Couldn't load your movies. Check the Firestore rules."));
}
function applySettings(d) {
  {
    const prevRegion = state.region, prevMine = JSON.stringify(state.myServices);
    state.region = d.region || "US"; state.myServices = Array.isArray(d.myServices) ? d.myServices : [];
    state.hidden = Array.isArray(d.hiddenServices) ? d.hiddenServices : []; state.onlyMineSvc = !!d.onlyMineSvc;
    state.lists = Array.isArray(d.lists) ? d.lists.filter(l => l && l.id && l.name) : [];
    if (state.region !== prevRegion) autoRan = false;
    got.settings = true; maybeAuto();
    if (el.list) update();
    if (el.disc && state.region !== prevRegion) { disc.providers = null; if (prefs.view === "disc") startDisc(); }
    else if (el.disc && prefs.view === "disc" && disc.f.svc === "__mine" && JSON.stringify(state.myServices) !== prevMine) runDiscover(true);
  }
}
function stopSync() { got.movies = got.settings = false; autoRan = false; if (unsubMovies) unsubMovies(); if (unsubSettings) unsubSettings(); unsubMovies = unsubSettings = null; state.movies = []; }

/* ---------- views ---------- */
function showGate(msg) {
  const app = $("#app"); app.replaceChildren(); Object.keys(el).forEach(k => delete el[k]);
  app.append(h("div", { class: "gate" },
    h("h1", {}, h("span", { class: "brand" }, h("img", { src: "favicon.svg", alt: "", width: "40", height: "40" }), h("span", { text: "Movie Watchlist" }))),
    h("p", { class: "sub", text: msg || "Keep a list of movies you want to see, check where they stream, and log what you watched." }),
    configured ? h("button", { class: "btn primary", type: "button", onclick: async () => {
      try { await signInWithPopup(auth, new GoogleAuthProvider()); } catch (e) { if (e.code === "auth/popup-blocked") { signInWithRedirect(auth, new GoogleAuthProvider()); return; } if (e.code !== "auth/popup-closed-by-user" && e.code !== "auth/cancelled-popup-request") toast("Sign-in failed. " + (e.code || "")); }
    } }, "Sign in with Google") : h("p", { class: "msg", text: "Firebase isn't configured yet. Add your project's settings to config.js, as the README explains." })));
}
const signIn = async () => {
  try { await signInWithPopup(auth, new GoogleAuthProvider()); } catch (e) { if (e.code === "auth/popup-blocked") { signInWithRedirect(auth, new GoogleAuthProvider()); return; } if (e.code !== "auth/popup-closed-by-user" && e.code !== "auth/cancelled-popup-request") toast("Sign-in failed. " + (e.code || "")); }
};
function requireAuth(what) {
  if (uid) return true;
  const ed = $("#editor");
  ed.replaceChildren(h("div", { class: "ed stack" }, h("h2", { text: "Sign in to " + what }),
    h("p", { text: "Browsing is open to everyone. A free Google sign-in lets you keep a watchlist, log what you've watched and make lists." }),
    h("div", { class: "row", style: "justify-content:flex-end" }, h("button", { class: "btn", type: "button", onclick: () => ed.close() }, "Not now"),
      h("button", { class: "btn primary", type: "button", onclick: () => { ed.close(); signIn(); } }, "Sign in with Google"))));
  if (!ed.open) ed.showModal();
  return false;
}
/* wraps a search box with an x that shows while it has text and clears it */
function withClear(input, cls) {
  const x = h("button", { class: "sclear", type: "button", "aria-label": "Clear search", title: "Clear", tabindex: "-1" }, strokeIcon(["M6 6l12 12", "M18 6L6 18"], "14"));
  const sync = () => { x.hidden = !input.value; };
  x.addEventListener("mousedown", e => e.preventDefault());
  x.addEventListener("click", () => { input.value = ""; sync(); input.dispatchEvent(new Event("input", { bubbles: true })); input.focus(); });
  input.addEventListener("input", sync); sync();
  const w = h("div", { class: "swrap" + (cls ? " " + cls : "") }, input, x); w.sync = sync; return w;
}
/* search any movie by title (TMDB) and jump to its page */
function globalSearch() {
  if (!TMDB_API_KEY) return null;
  const input = h("input", { type: "search", id: "gs", placeholder: "Search movies", autocomplete: "off", "aria-label": "Search movies", role: "combobox", "aria-expanded": "false", "aria-controls": "gs-list" });
  const list = h("ul", { class: "gsresults", id: "gs-list", role: "listbox", hidden: true });
  let timer, token = 0, items = [], active = -1;
  const close = () => { list.hidden = true; active = -1; input.setAttribute("aria-expanded", "false"); };
  const go = it => { close(); input.value = ""; items = []; input.blur(); input.dispatchEvent(new Event("input")); location.hash = "#m/" + it.id; };
  const mark = () => [...list.children].forEach((li, i) => li.classList.toggle("on", i === active));
  const draw = msg => {
    if (!items.length) { list.replaceChildren(h("li", { class: "gsmsg", text: msg || "No movies found." })); }
    else list.replaceChildren(...items.map((it, i) => {
      const local = state.movies.find(m => m.tmdbId === it.id), year = (it.release_date || "").slice(0, 4);
      return h("li", { role: "option", onmousedown: e => { e.preventDefault(); go(it); }, onmouseenter: () => { active = i; mark(); } },
        it.poster_path ? h("img", { src: IMG + "w92" + it.poster_path, alt: "", loading: "lazy" }) : h("span", { class: "nopic" }),
        h("span", { class: "gst" }, h("b", { text: it.title }), h("small", { text: [year || null, langName(it.original_language) || null, local ? [local.wl ? "Watchlist" : null, local.watched ? "Watched" : null].filter(Boolean).join(" · ") : null].filter(Boolean).join(" · ") })));
    }));
    list.hidden = false; input.setAttribute("aria-expanded", "true"); active = -1;
  };
  input.addEventListener("input", () => {
    clearTimeout(timer); const q = input.value.trim(); const t = ++token;
    if (q.length < 2) { close(); return; }
    timer = setTimeout(async () => {
      try { const r = await tmdb("/search/movie", { query: q, include_adult: "false", language: "en-US" }); if (t !== token) return; items = (r.results || []).slice(0, 8); draw(); }
      catch (e) { if (t !== token) return; items = []; draw("Couldn't search right now."); }
    }, 250);
  });
  input.addEventListener("keydown", e => {
    if (e.key === "Escape") { close(); input.blur(); return; }
    if (list.hidden || !items.length) return;
    if (e.key === "ArrowDown") { e.preventDefault(); active = (active + 1) % items.length; mark(); }
    else if (e.key === "ArrowUp") { e.preventDefault(); active = (active - 1 + items.length) % items.length; mark(); }
    else if (e.key === "Enter") { e.preventDefault(); go(items[active >= 0 ? active : 0]); }
  });
  input.addEventListener("focus", () => { if (items.length && input.value.trim().length >= 2) { list.hidden = false; input.setAttribute("aria-expanded", "true"); } });
  input.addEventListener("blur", () => setTimeout(close, 120));
  el.gs = input;
  return h("div", { class: "gsearch", role: "search" }, svgIcon("M15.5 14h-.79l-.28-.27A6.47 6.47 0 0 0 16 9.5 6.5 6.5 0 1 0 9.5 16c1.61 0 3.09-.59 4.23-1.57l.27.28v.79l5 4.99L20.49 19l-4.99-5zm-6 0C7.01 14 5 11.99 5 9.5S7.01 5 9.5 5 14 7.01 14 9.5 11.99 14 9.5 14z", "16"), withClear(input), list);
}
document.addEventListener("keydown", e => {
  if (e.key !== "/" || e.ctrlKey || e.metaKey || e.altKey || !el.gs) return;
  const t = e.target; if (t instanceof Element && t.closest("input,textarea,select,[contenteditable]")) return;
  const ed = $("#editor"); if (ed && ed.open) return;
  e.preventDefault(); el.gs.focus();
});
function build() {
  const app = $("#app"); app.replaceChildren();
  el.sub = h("p", { class: "sub" });
  el.stats = h("dl", { class: "stats" });
  el.chips = h("div", { class: "chips", hidden: true }); // kept so older code paths still find it
  el.region = h("select", { id: "region", "aria-label": "Country", style: "width:auto", onchange: e => { saveSettings({ region: e.target.value }).then(() => renderSvc()); } }, REGIONS.map(r => h("option", { value: r[0], text: r[1] })));
  /* ---- My streaming services dialog: country, then one list where tapping a service marks it as yours or hides it ---- */
  let svcQ = "", svcMode = "sub", svcTypes = null;
  /* paid or free: Watchmode's list (saved daily in service-types.json) when available, otherwise a guess from the name */
  const FREE_RE = /\b(free|ads?|tubi|pluto|plex|freevee|roku channel|crackle|kanopy|hoopla|xumo|cineverse|fawesome|filmrise|vudu free|tv plus)\b/i;
  async function loadSvcTypes() {
    if (svcTypes) return svcTypes;
    svcTypes = {};
    try { const r = await fetch("service-types.json", { cache: "no-cache" }); if (r.ok) { const j = await r.json(); for (const [n, t] of Object.entries(j.types || {})) svcTypes[svcKey(canon(n))] = t; } } catch (e) {}
    return svcTypes;
  }
  const svcKind = n => { const t = svcTypes && svcTypes[svcKey(n)]; if (t === "free" || t === "sub" || t === "purchase" || t === "tve") return t; return FREE_RE.test(n) ? "free" : "sub"; };
  const allProv = new Map(), sv = {};
  async function loadAllProv() {
    if (allProv.has(state.region)) return allProv.get(state.region);
    const names = new Set();
    try { const p = await tmdb("/watch/providers/movie", { watch_region: state.region, language: "en-US" }); for (const x of p.results || []) if (!isAddon(x.provider_name)) names.add(canon(x.provider_name)); } catch (e) {}
    allProv.set(state.region, names); return names;
  }
  const saveSvc = () => { update(); saveSettings({ myServices: state.myServices, hiddenServices: state.hidden, onlyMineSvc: !!state.onlyMineSvc }); renderSvc(); };
  async function renderSvc() {
    const base = await loadAllProv(); await loadSvcTypes();
    if (!sv.box) {
      sv.q = h("input", { type: "search", placeholder: "Search all services", "aria-label": "Search all services", oninput: e => { svcQ = e.target.value; renderSvc(); } });
      sv.subBtn = h("button", { type: "button", onclick: () => { svcMode = "sub"; renderSvc(); } }, "I subscribe to");
      sv.hideBtn = h("button", { type: "button", onclick: () => { svcMode = "hide"; renderSvc(); } }, "Hide from cards");
      sv.all = h("button", { class: "btn small svcall", type: "button", onclick: () => {
        const vis = sv.vis, allHidden = vis.every(n => state.hidden.includes(n));
        state.hidden = allHidden ? state.hidden.filter(n => !vis.includes(n)) : [...new Set([...state.hidden, ...vis])]; saveSvc(); } }, "Hide all");
      sv.hint = h("p", { class: "msg svc-hint" });
      sv.body = h("div", { class: "svc-scroll" });
      sv.only = h("input", { type: "checkbox", id: "only-mine-svc", onchange: e => { state.onlyMineSvc = e.target.checked; saveSvc(); } });
      sv.sum = h("small", { class: "meta" });
      sv.reset = h("button", { class: "btn small danger svcreset", type: "button", onclick: () => {
        if (!confirm("Reset your streaming services and your hidden list? This clears both.")) return;
        state.myServices = []; state.hidden = []; state.onlyMineSvc = false; saveSvc(); } }, "Reset");
      sv.box = h("div", { class: "svcdlg" },
        h("div", { class: "svc-head" }, h("h2", { text: "My streaming services" }), h("button", { class: "btn small svcx", type: "button", "aria-label": "Close", title: "Close", onclick: () => $("#editor").close() }, strokeIcon(["M6 6l12 12", "M18 6L6 18"], "16"))),
        h("div", { class: "svc-country" }, h("label", { for: "region", text: "Country" }), el.region),
        h("div", { class: "svc-modes" }, h("div", { class: "tabs", role: "group", "aria-label": "Tapping a service will" }, sv.subBtn, sv.hideBtn), sv.all),
        sv.hint, withClear(sv.q), sv.body,
        h("label", { class: "toggle", for: "only-mine-svc" }, sv.only, "Show only my services on cards"),
        h("div", { class: "svc-foot" }, h("div", {}, sv.reset, sv.sum), h("button", { class: "btn primary", type: "button", onclick: () => $("#editor").close() }, "Done")));
    }
    const mine = new Set(state.myServices), hid = new Set(state.hidden), only = !!state.onlyMineSvc, hideMode = svcMode === "hide";
    const rest = [...new Set([...base, ...state.movies.flatMap(m => m.services || []), ...state.hidden])].filter(n => n && !SERVICES.includes(n)).sort((x, y) => x.localeCompare(y));
    const q = svcQ.trim().toLowerCase(), match = n => !q || n.toLowerCase().includes(q);
    sv.subBtn.setAttribute("aria-pressed", String(!hideMode)); sv.hideBtn.setAttribute("aria-pressed", String(hideMode));
    sv.hint.textContent = hideMode ? "Tap services you'll never use to hide them from every movie card." : "Tap the services you pay for. Movies on them get a green mark.";
    sv.all.hidden = !hideMode;
    const chip = n => {
      const isMine = mine.has(n), isHid = !isMine && (only || hid.has(n));
      return h("button", { class: "chip svcchip" + (isMine ? " mine-on" : "") + (isHid ? " hid-on" : ""), type: "button", disabled: (hideMode && (isMine || only)) || null, "aria-pressed": String(hideMode ? isHid : isMine),
        onclick: () => {
          if (!hideMode) { state.myServices = isMine ? state.myServices.filter(x => x !== n) : [...state.myServices, n]; if (!isMine) state.hidden = state.hidden.filter(x => x !== n); }
          else state.hidden = isHid ? state.hidden.filter(x => x !== n) : [...state.hidden, n];
          saveSvc(); } }, (isMine ? "✓ " : "") + n);
    };
    const top = sv.body.scrollTop, secs = [];
    const sect = (t, list) => { const l = list.filter(match); if (l.length) secs.push(h("h3", { class: "svc-h", text: t }), h("div", { class: "chips" }, l.map(chip))); };
    sect("Popular services", SERVICES);
    sect("Your other services", state.myServices.filter(n => !SERVICES.includes(n)).sort((x, y) => x.localeCompare(y)));
    const others = rest.filter(n => !mine.has(n));
    sect("Subscription services", others.filter(n => svcKind(n) === "sub"));
    sect("Free services (with ads)", others.filter(n => svcKind(n) === "free"));
    sect("Buy or rent", others.filter(n => svcKind(n) === "purchase"));
    sect("TV channel apps", others.filter(n => svcKind(n) === "tve"));
    sv.body.replaceChildren(...(secs.length ? secs : [h("p", { class: "msg", text: "No services match." })])); sv.body.scrollTop = top;
    sv.vis = [...SERVICES, ...rest].filter(n => match(n) && !mine.has(n));
    sv.all.textContent = sv.vis.length && sv.vis.every(n => hid.has(n)) ? "Unhide all" : "Hide all"; sv.all.disabled = only || !sv.vis.length || null;
    sv.only.checked = only; el.region.value = state.region;
    sv.sum.textContent = state.myServices.length + " selected · " + state.hidden.length + " hidden. Reset clears both.";
    return sv.box;
  }
  const openServices = async () => {
    const ed = $("#editor"), box = await renderSvc();
    ed.replaceChildren(box); ed.classList.add("svcmodal"); ed.addEventListener("close", () => ed.classList.remove("svcmodal"), { once: true });
    ed.showModal();
  };
  const NAV_ICONS = { home: "M12 3 2 12h3v8h5v-6h4v6h5v-8h3z", list: "M6 3h12a1 1 0 0 1 1 1v17l-7-4.5L5 21V4a1 1 0 0 1 1-1z",
    disc: "M15.5 14h-.79l-.28-.27A6.47 6.47 0 0 0 16 9.5 6.5 6.5 0 1 0 9.5 16c1.61 0 3.09-.59 4.23-1.57l.27.28v.79l5 4.99L20.49 19l-4.99-5zm-6 0C7.01 14 5 11.99 5 9.5S7.01 5 9.5 5 14 7.01 14 9.5 11.99 14 9.5 14z",
    new: "M12 22a2 2 0 0 0 2-2h-4a2 2 0 0 0 2 2zm6-6V11a6 6 0 0 0-5-5.9V4a1 1 0 0 0-2 0v1.1A6 6 0 0 0 6 11v5l-2 2v1h16v-1l-2-2z" };
  el.tabs = h("div", { class: "tabs", role: "group", "aria-label": "Show" }, [["queue", "To watch"], ["seen", "Watched"]].map(([k, l]) =>
    h("button", { type: "button", "data-t": k, onclick: () => { prefs.tab = k; savePrefs(); update(); } }, l, h("span", { class: "n" }))));
  el.q = h("input", { type: "text", id: "q", class: "grow", placeholder: "Search title, director or genre", "aria-label": "Search", value: prefs.q,
    oninput: e => { prefs.q = e.target.value; savePrefs(); renderList(); } });
  el.sort = h("select", { id: "sort", "aria-label": "Sort", onchange: e => { prefs.sort = e.target.value; savePrefs(); renderList(); } },
    [["added", "Newest added"], ["title", "Title A to Z"], ["year", "Release year"], ["runtime", "Shortest first"], ["rating", "Highest rated"], ["watched", "Recently watched"]].map(([v, l]) => h("option", { value: v, text: l })));
  el.sort.value = prefs.sort;
  el.mine = h("input", { type: "checkbox", id: "mine", checked: prefs.onlyMine, onchange: e => { prefs.onlyMine = e.target.checked; savePrefs(); renderList(); } });
  el.list = h("div", { class: "grid" });
  el.listBar = h("div", { class: "listbar" });
  el.nav = h("nav", { class: "mainnav", "aria-label": "Main" },
    [["home", "Home"], ["list", "Watchlist"], ["disc", "Discover"], ["new", "New on…"]].map(([k, l]) => h("button", { type: "button", "data-v": k, onclick: () => { history.pushState(null, "", location.pathname + location.search + (VIEW_HASH[k] || "")); if (k === "disc") openDiscover({}); else setView(k); } }, svgIcon(NAV_ICONS[k], "18"), h("span", { text: l }), k === "new" ? h("span", { class: "n" }) : null)));
  const tonBtn = h("button", { class: "btn small svcbtn", type: "button", onclick: openTonight, title: "Pick something from your watchlist to watch now" }, svgIcon("M21 12.8A9 9 0 1 1 11.2 3a7 7 0 0 0 9.8 9.8z", "15"), "Watch tonight");
  const svcBtn = h("button", { class: "btn small svcbtn", type: "button", onclick: openServices, title: "Choose your streaming services and country" }, svgIcon("M21 3H3a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h5v2h8v-2h5a2 2 0 0 0 2-2V5a2 2 0 0 0-2-2zm0 14H3V5h18z", "15"), "My services");
  el.disc = discoverView();
  el.newv = h("div", { class: "stack", hidden: true });
  el.prompt = h("div", { class: "stack", hidden: true }, h("h2", { class: "sec", text: "Sign in to keep your watchlist" }),
    h("p", { class: "msg", text: "Browsing movies is open to everyone. Sign in with Google to save a watchlist, log what you've watched, make lists and get \"New on\" alerts." }),
    h("div", {}, h("button", { class: "btn primary", type: "button", onclick: signIn }, "Sign in with Google")));
  el.home = h("div", { class: "stack", hidden: true });
  el.detail = h("div", { class: "stack", hidden: true });
  const user = auth.currentUser;
  app.append(h("div", { class: "wrap" },
    h("header", { class: "top" }, h("div", {}, h("h1", {}, h("a", { class: "brand", href: location.pathname + location.search, title: "Go to the home page", onclick: e => { e.preventDefault(); goHome(); } }, h("img", { src: "favicon.svg", alt: "", width: "40", height: "40" }), h("span", { text: "Movie Watchlist" })))),
      globalSearch(),
      h("div", { class: "row" }, uid ? [
        h("span", { class: "acct", text: user && (user.email || user.displayName) || "" }),
        h("button", { class: "btn small", type: "button", onclick: () => signOut(auth) }, "Sign out")]
        : h("button", { class: "btn primary", type: "button", onclick: signIn }, "Sign in with Google"))),
    h("div", { class: "navrow" }, el.nav, h("div", { class: "navtools" }, tonBtn, svcBtn)),
    h("div", { class: "stack", id: "v-list" }, el.listBar,
      h("div", { class: "controls" }, el.tabs, withClear(el.q, "grow"), el.sort, h("label", { class: "toggle", for: "mine" }, el.mine, "Only on my services")),
      el.list),
    el.home, el.disc, el.newv, el.prompt, el.detail,
    h("p", { class: "attr" }, "Movie data and posters from TMDB. This product uses the TMDB API but is not endorsed or certified by TMDB. Streaming availability data provided by ",
      h("a", { href: "https://www.justwatch.com", target: "_blank", rel: "noopener", text: "JustWatch" }), ". New-on dates from ", h("a", { href: "https://api.watchmode.com", target: "_blank", rel: "noopener", text: "Watchmode" }), ". Critic and audience scores from the OMDb API.")));
  prefs.view = "home"; update(); route();
}
const scoped = () => prefs.list ? state.movies.filter(m => (m.lists || []).includes(prefs.list)) : state.movies;
const queue = () => scoped().filter(m => m.wl);
const seen = () => scoped().filter(m => m.watched);
function update() { if (!el.list) return; renderListBar(); renderStats(); renderServices(); renderTabs(); renderList(); renderNewBadge(); if (prefs.view === "home") renderHome(); if (prefs.view === "new") renderNew(); if (prefs.view === "disc") renderDisc(); if (detailRef && !el.detail.hidden && (detailData || !detailRef.tmdbId)) renderDetail(); }
const stat = (l, v) => h("div", { class: "stat" }, h("dt", { text: l }), h("dd", { text: v }));
function renderStats() {
  const q = queue();
  const ln = queue().length; const cl = state.lists.find(l => l.id === prefs.list);
  el.sub.textContent = !uid ? "Browse movies freely. Sign in to keep a watchlist." : ln ? ln + (ln === 1 ? " movie" : " movies") + (cl ? " in " + cl.name : " on your list") : cl ? "Nothing in " + cl.name + " yet" : "Nothing here yet";
  el.stats.replaceChildren(stat("To watch", String(q.length)),
    stat("On my services", state.myServices.length ? String(q.filter(onMine).length) : "Set services"));
}
function renderServices() {
  el.region.value = state.region;
}
function renderTabs() {
  const c = { queue: queue().length, seen: seen().length, all: scoped().length };
  if (prefs.tab !== "seen") prefs.tab = "queue";
  el.tabs.querySelectorAll("button").forEach(b => { b.setAttribute("aria-pressed", String(prefs.tab === b.dataset.t)); b.querySelector(".n").textContent = c[b.dataset.t]; });
}
function visible() {
  const q = prefs.q.trim().toLowerCase();
  let r = scoped().filter(m => prefs.tab === "all" || (prefs.tab === "seen" ? !!m.watched : m.wl));
  if (q) r = r.filter(m => [m.title, m.director || "", (m.genres || []).join(" ")].join(" ").toLowerCase().includes(q));
  if (prefs.onlyMine) r = r.filter(onMine);
  const by = {
    added: (a, b) => (b.added || 0) - (a.added || 0),
    title: (a, b) => a.title.localeCompare(b.title), year: (a, b) => (b.year || 0) - (a.year || 0),
    runtime: (a, b) => (a.runtime || 9999) - (b.runtime || 9999), rating: (a, b) => (b.rating || 0) - (a.rating || 0),
    watched: (a, b) => (b.watched || "").localeCompare(a.watched || "")
  };
  return r.sort(by[prefs.sort] || by.added);
}
function stars(m) {
  const wrap = h("span", { class: "stars", role: "group", "aria-label": "Rating: " + (m.rating || 0) + " of 5" });
  for (let i = 1; i <= 5; i++) wrap.append(h("button", { type: "button", class: i <= (m.rating || 0) ? "on" : "", "aria-label": i + (i === 1 ? " star" : " stars"), onclick: () => {
    const rating = (m.rating === i && ratingOpen !== m.id) ? 0 : i; const was = m.watched; ratingOpen = null;
    patchMovie(m.id, { rating, watched: was || today() }); update(); } }, "★"));
  return wrap;
}
function poster(m) {
  if (m.posterPath) return h("img", { class: "poster-img", src: IMG + "w185" + m.posterPath, alt: "", loading: "lazy" });
  const hu = hue(m.title);
  return h("div", { class: "poster", style: "background:linear-gradient(155deg,hsl(" + hu + " 42% 34%),hsl(" + ((hu + 40) % 360) + " 48% 15%))", "aria-hidden": "true" }, h("b", { text: m.title }), h("span", { text: m.year || "" }));
}
function card(m) {
  const meta = [m.year || null, fmtRun(m.runtime) || null, langName(m.lang) || null, m.director || null].filter(Boolean).join(" · ");
  let avail = null;
  if (m.wl) avail = !m.checked ? h("div", { class: "avail" }, h("small", { text: "Streaming not checked yet" })) :
    h("div", { class: "avail" },
      m.services.filter(showSvc).length ? h("div", { class: "chips" }, m.services.filter(showSvc).map(s => h("span", { class: "chip" + (mineSet().has(s) ? " mine" : "") }, (mineSet().has(s) ? "✓ " : "") + s))) : null,
      m.services.length ? null : h("small", { text: "Not on a streaming service." }));
  const actions = h("div", { class: "actions" });
  actions.append(m.wl ? onListBtn(m, m.tmdbId, m.title) : addLocalBtn(m, true));
  if (!m.watched) actions.append(
    ratingOpen === m.id ? h("span", { class: "seen-line" }, h("span", { text: "Rate it:" }), stars(m), h("button", { class: "btn small", type: "button", onclick: () => { ratingOpen = null; patchMovie(m.id, { watched: today() }); update(); } }, "Skip rating"))
      : markBtn(true, () => { ratingOpen = m.id; update(); }));
  if (m.wl) actions.append(
    h("button", { class: "btn small", type: "button", onclick: async () => {
      if (confirmId === m.id) { confirmId = null; try { await removeFromWl(m); } catch (e) { toast("Couldn't remove it."); } }
      else { confirmId = m.id; update(); setTimeout(() => { if (confirmId === m.id) { confirmId = null; update(); } }, 3500); } } }, strokeIcon(["M6 6l12 12", "M18 6L6 18"], "14"), confirmId === m.id ? "Confirm remove" : "Remove"));
  return h("article", { class: "card", "data-tmdb": m.tmdbId || null }, h("a", { href: m.tmdbId ? "#m/" + m.tmdbId : "#l/" + m.id, class: "plink", "aria-label": "Open " + m.title, tabindex: "-1" }, poster(m)),
    h("div", { class: "info" },
      h("div", {}, h("h3", {}, h("a", { class: "tlink", href: m.tmdbId ? "#m/" + m.tmdbId : "#l/" + m.id, text: m.title })), h("div", { class: "meta", text: meta }), newTagRow(m)),
      ratingsRow(m.tmdbId),
      m.wl ? listChips(m) : null,
      (m.genres || []).length ? h("div", { class: "chips" }, m.genres.map(g => h("a", { class: "chip glink", href: "#g/" + encodeURIComponent(g), title: "Browse " + g + " movies", text: g }))) : null,
      m.notes ? h("p", { class: "note", text: m.notes }) : null,
      m.watched ? h("div", { class: "seen-line" }, watchedBtn(m), stars(m)) : null,
      avail, actions));
}
function renderList() {
  const r = visible();
  el.list.replaceChildren(...(r.length ? r.map(card) : [h("div", { class: "empty" }, state.movies.length ? (prefs.list && !scoped().length ? "Nothing in this list yet. Use the Lists button on a movie to add it." : "No movies match. Clear the search or turn off the services filter.") : "Your list is empty. Add a movie you want to see.")]));
}


/* "New on <service>": set when a re-check finds a service the film wasn't on before. Kept for 14 days. */
const NEW_DAYS = 14;
const newOnList = m => (m.newOn || []).map(x => String(x).split("|")).filter(([sv, d]) => (m.services || []).includes(sv) && d && Date.now() - new Date(d + "T00:00:00").getTime() < NEW_DAYS * 864e5);
function availPatch(m, r) {
  const keep = newOnList(m).map(([sv, d]) => sv + "|" + d), have = new Set(keep.map(x => x.split("|")[0]));
  if (m.checked && m.region === state.region) for (const sv of r.services) if (!(m.services || []).includes(sv) && !have.has(sv)) keep.push(sv + "|" + today());
  return { services: r.services, rentBuy: r.rentBuy, checked: today(), newOn: keep };
}
function newTagRow(m) {
  if (!m.wl) return null;
  const l = newOnList(m).filter(([sv]) => showSvc(sv)); if (!l.length) return null;
  return h("div", { class: "chips" }, l.filter(([sv]) => showSvc(sv)).map(([sv]) => h("span", { class: "pill newtag", text: "New on " + sv })));
}

/* ---------- home page: rows of films to browse, each with "See all" into Discover ---------- */
const home = { key: "", rows: [], loading: false, token: 0 };
const homeKey = () => state.region + "|" + state.myServices.join(",");
function goHome() { if (location.hash) history.pushState(null, "", location.pathname + location.search); setView("home"); window.scrollTo(0, 0); }
function homeSpecs() {
  const ago = n => new Date(Date.now() - n * 864e5).toLocaleDateString("en-CA");
  const specs = [{ title: "Trending this week", path: "/trending/movie/week", params: {}, see: {} }];
  const ids = [...new Set(state.myServices.flatMap(n => (disc.providers && disc.providers[n]) || []))];
  if (ids.length) specs.push({ title: "Popular on your services", path: "/discover/movie", see: { svc: "__mine" },
    params: { sort_by: "popularity.desc", watch_region: state.region, with_watch_providers: ids.join("|"), with_watch_monetization_types: "flatrate|free|ads", "vote_count.gte": "50", language: "en-US" } });
  specs.push({ title: "New releases", path: "/discover/movie", see: { sort: "primary_release_date.desc" },
    params: { sort_by: "popularity.desc", "primary_release_date.gte": ago(75), "primary_release_date.lte": today(), "vote_count.gte": "20", language: "en-US" } });
  specs.push({ title: "Top rated of all time", path: "/discover/movie", see: { sort: "vote_average.desc" }, params: { sort_by: "vote_average.desc", "vote_count.gte": "3000", language: "en-US" } });
  specs.push({ title: "Classics", path: "/discover/movie", see: { to: "1979", sort: "vote_average.desc" }, params: { sort_by: "vote_average.desc", "vote_count.gte": "1500", "primary_release_date.lte": "1979-12-31", language: "en-US" } });
  return specs;
}
async function loadHome() {
  const key = homeKey(), t = ++home.token;
  home.key = key; home.loading = true; home.rows = []; renderHome();
  await loadProviders();
  const rows = await Promise.all(homeSpecs().map(async sp => {
    try { const r = await tmdb(sp.path, sp.params); return Object.assign({}, sp, { items: (r.results || []).filter(x => x.poster_path).slice(0, 20) }); }
    catch (e) { return Object.assign({}, sp, { items: [], error: true }); }
  }));
  if (t !== home.token) return;
  home.rows = rows; home.loading = false; renderHome();
}
async function openDiscover(f) {
  const hadPerson = !!disc.person; disc.person = null;
  window.scrollTo(0, 0);
  await loadGenres();
  disc.f = Object.assign({ genre: "", from: "", to: "", svc: "", cert: "", imdb: "", sort: "popularity.desc" }, f);
  el.dGenre.value = disc.f.genre;
  [["#d-from", disc.f.from], ["#d-to", disc.f.to], ["#d-svc", disc.f.svc], ["#d-cert", disc.f.cert], ["#d-imdb", disc.f.imdb], ["#d-sort", disc.f.sort]].forEach(([q, v]) => { const x = $(q); if (x) x.value = v; });
  const wasStarted = disc.started;
  setView("disc");
  if (wasStarted || hadPerson) runDiscover(true);
}
function htile(it) {
  const local = state.movies.find(m => m.tmdbId === it.id), watched = !!(local && local.watched), isBusy = busy.has("d" + it.id);
  const year = (it.release_date || "").slice(0, 4);
  return h("article", { class: "tile" + (watched || (local && local.skip) ? " seen" : ""), "data-tmdb": it.id },
    h("a", { href: "#m/" + it.id, class: "plink", "aria-label": "Open " + it.title, tabindex: "-1" }, h("img", { class: "poster-img", src: IMG + "w342" + it.poster_path, alt: "", loading: "lazy" })),
    h("a", { class: "tlink ttitle", href: "#m/" + it.id, text: it.title }),
    h("div", { class: "meta", text: [year || null, langName(it.original_language) || null].filter(Boolean).join(" · ") }),
    ratingsRow(it.id),
    h("div", { class: "tileacts" }, local && local.wl ? onListBtn(local, it.id, it.title)
      : h("button", { class: "btn small", type: "button", disabled: isBusy, onclick: () => addFromDiscover(it) }, isBusy ? "Adding…" : "+ Watchlist"),
      watched ? watchedBtn(local) : null));
}
function homeRow(sp) {
  const scroller = h("div", { class: "hrow" }, sp.items.filter(it => !(prefs.hideSkipped && isSkipped(it.id))).map(htile));
  const step = dir => () => scroller.scrollBy({ left: dir * scroller.clientWidth * 0.8, behavior: "smooth" });
  return h("section", { class: "stack", style: "gap:10px" },
    h("div", { class: "rowhead" }, h("h2", { class: "sec", text: sp.title }),
      h("span", { class: "row", style: "gap:6px" },
        h("button", { class: "btn small", type: "button", "aria-label": "Scroll " + sp.title + " left", onclick: step(-1) }, "‹"),
        h("button", { class: "btn small", type: "button", "aria-label": "Scroll " + sp.title + " right", onclick: step(1) }, "›"),
        h("button", { class: "btn small", type: "button", onclick: () => openDiscover(sp.see) }, "See all"))),
    sp.items.length ? scroller : h("p", { class: "msg", text: sp.error ? "Couldn't load this row. Try again in a moment." : "Nothing to show here yet." }));
}
function renderHome() {
  if (!el.home) return;
  if (!TMDB_API_KEY) { fill(el.home, h("p", { class: "msg", text: "Browsing needs a TMDB key in config.js." })); return; }
  if (!got.settings) { fill(el.home, h("p", { class: "msg", text: "Loading…" })); return; }
  if (home.key !== homeKey()) { loadHome(); return; }
  if (home.loading && !home.rows.length) { fill(el.home, h("p", { class: "msg", text: "Loading…" })); return; }
  fill(el.home, !state.myServices.length ? h("p", { class: "msg", text: "Pick your streaming services under My streaming services above to get a row of what's popular on them." }) : null, home.rows.map(homeRow));
}

/* ---------- "New on…" page: films on your list that just arrived on a streaming service ---------- */
function newGroups() {
  const groups = new Map();
  for (const m of state.movies) { if (!m.wl) continue; for (const [sv, d] of newOnList(m).filter(([s]) => showSvc(s))) { if (!groups.has(sv)) groups.set(sv, []); groups.get(sv).push({ m, d }); } }
  return groups;
}
function renderNewBadge() {
  const b = el.nav && el.nav.querySelector('[data-v="new"] .n'); if (!b) return;
  const n = new Set([...newGroups().values()].flat().map(x => x.m.id)).size;
  b.textContent = n ? n : ""; b.style.marginLeft = n ? "4px" : "0";
}
/* every movie that just arrived on a service (Watchmode, collected daily into new-on.json), plus your own watchlist movies that the site spotted arriving */
let newOnFile = null, newOnTried = false;
async function loadNewOn() {
  if (newOnTried) return; newOnTried = true;
  try { const r = await fetch("new-on.json", { cache: "no-cache" }); if (r.ok) { const j = await r.json(); newOnFile = Array.isArray(j.items) ? j.items : []; } } catch (e) {}
  if (newOnFile && prefs.view === "new") renderNew();
}
const svcKey = n => String(n).toLowerCase().replace(/[^a-z0-9]/g, "");
const svcName = n => { const c = canon(n); if (SERVICES.includes(c)) return c; return SERVICES.find(s => svcKey(s) === svcKey(c)) || c; };
function renderNew() {
  if (!el.newv) return;
  loadNewOn();
  const groups = newGroups(), mine = mineSet(), seenKeys = new Set();
  for (const [sv, list] of groups) for (const x of list) seenKeys.add(sv + "|" + x.m.tmdbId);
  const wide = !!newOnFile && state.region === "US"; // the Watchmode list is for the United States
  if (wide) for (const o of newOnFile) {
    const sv = svcName(o.s); if (isAddon(o.s) || !showSvc(sv) || seenKeys.has(sv + "|" + o.id) || (prefs.hideSkipped && isSkipped(o.id))) continue;
    if (!groups.has(sv)) groups.set(sv, []);
    groups.get(sv).push({ it: { id: o.id, title: o.t, poster_path: o.p ? "/" + o.p : "", release_date: o.y ? o.y + "-01-01" : "", original_language: o.l, genre_ids: [] }, d: o.d });
  }
  const order = [...groups.entries()].sort((a, b) => (mine.has(b[0]) - mine.has(a[0])) || b[1].map(x => x.d).sort().pop().localeCompare(a[1].map(x => x.d).sort().pop()));
  const intro = h("p", { class: "msg", text: wide
    ? "Movies that arrived on a streaming service in the last " + NEW_DAYS + " days. Services you subscribe to come first."
    : "Movies on your watchlist that turned up on a streaming service in the last " + NEW_DAYS + " days. Services you subscribe to come first." });
  if (!order.length) { fill(el.newv, intro, h("div", { class: "empty" }, wide ? "Nothing new on your services right now." : "Nothing new yet. When a movie on your watchlist arrives on a service, it will show up here.")); return; }
  fill(el.newv, intro, order.map(([sv, items]) => h("section", { class: "stack" },
    h("h2", { class: "sec", text: "New on " + sv + " (" + items.length + ")" + (mine.has(sv) ? " · your service" : "") }),
    h("div", { class: "grid" }, items.sort((a, b) => b.d.localeCompare(a.d)).map(({ m, it, d }) => h("div", { class: "stack", style: "gap:6px" }, m ? card(m) : dcard(it), h("small", { class: "meta", text: "Added " + fmtDate(d) })))))));
}

/* ---------- automatic availability refresh ----------
   Uses TMDB only (never OMDb). At most MAX_AUTO films per page load, each at most once every 3 days
   (or when your country changes), one light request per film, a few at a time. */
const STALE_MS = 3 * 864e5, MAX_AUTO = 20;
const got = { movies: false, settings: false };
let autoRan = false;
function maybeAuto() { if (autoRan || !got.movies || !got.settings || !TMDB_API_KEY) return; autoRan = true; autoRefresh(); }
async function autoRefresh() {
  const cutoff = Date.now() - STALE_MS;
  const due = state.movies.filter(m => m.wl && m.tmdbId && (!m.checked || m.region !== state.region || new Date(m.checked + "T00:00:00").getTime() < cutoff))
    .sort((a, b) => (a.checked || "").localeCompare(b.checked || "")).slice(0, MAX_AUTO);
  due.forEach(m => enqueue(async () => {
    const d = await tmdb("/movie/" + m.tmdbId, { append_to_response: "watch/providers" });
    const patch = availPatch(m, providersFrom(d));
    if (!m.lang && d.original_language) patch.lang = d.original_language;
    await patchMovie(m.id, patch);
  }));
}
function syncLocalAvail(d) {
  const l = findLocal(detailRef); if (!l || !l.wl || !l.tmdbId) return;
  const r = providersFrom(d), same = JSON.stringify([...l.services].sort()) === JSON.stringify([...r.services].sort()) && !!l.rentBuy === r.rentBuy;
  const needLang = !l.lang && d.original_language;
  if (same && l.checked === today() && l.region === state.region && !needLang) return;
  patchMovie(l.id, Object.assign(availPatch(l, r), needLang ? { lang: d.original_language } : {}));
}

/* ---------- shared helpers for watched buttons ---------- */
function starPicker(cur, onPick) {
  const w = h("span", { class: "stars", role: "group", "aria-label": "Rating" });
  for (let i = 1; i <= 5; i++) w.append(h("button", { type: "button", class: i <= (cur || 0) ? "on" : "", "aria-label": i + (i === 1 ? " star" : " stars"), onclick: () => onPick(i) }, "★"));
  return w;
}
async function createMovie(r, extra) {
  const id = "m" + Date.now().toString(36) + Math.random().toString(36).slice(2, 5);
  await patchMovie(id, Object.assign({}, r, { checked: today(), notes: "", watched: "", rating: 0, added: Date.now(), wl: false }, extra));
}
const isSkipped = tmdbId => state.movies.some(m => m.tmdbId === tmdbId && m.skip);
const eyeOff = () => strokeIcon(["M3 3l18 18", "M10.6 10.6a2 2 0 0 0 2.8 2.8", "M9.9 5.1A9.7 9.7 0 0 1 12 5c5 0 8.5 4 9.5 7a13 13 0 0 1-2.2 3.4M6.6 6.6C4.6 8 3.2 10 2.5 12c1 3 4.5 7 9.5 7 1.5 0 2.9-.4 4.1-1"], "15");
/* "Not interested": a film you haven't seen and don't want to see. It stays out of the Watchlist and can be hidden on Discover. */
async function setSkip(tmdbId, on, after) {
  if (!requireAuth("mark movies as not interested")) return;
  const local = state.movies.find(m => m.tmdbId === tmdbId);
  try {
    if (on) { if (local) await patchMovie(local.id, { skip: true }); else await createMovie(await tmdbDetails(tmdbId), { skip: true }); }
    else if (local) { if (!local.wl && !local.watched) await deleteDoc(movieDoc(local.id)); else await patchMovie(local.id, { skip: false }); }
  } catch (e) { toast("Couldn't save that. Try again."); }
  if (after) after();
}
const skipBtn = (tmdbId, local, done, big) => local && local.skip
  ? h("button", { class: "btn" + (big ? "" : " small") + " skipbtn on", type: "button", title: "You marked this as not interested. Click to undo.", onclick: () => { if (done) done(); setSkip(tmdbId, false, redrawBrowse); } }, eyeOff(), "Not interested")
  : h("button", { class: "btn" + (big ? "" : " small") + " skipbtn", type: "button", title: "Hide this movie from Discover", onclick: () => { if (done) done(); setSkip(tmdbId, true, redrawBrowse); } }, eyeOff(), "Not interested");
const isWatched = tmdbId => state.movies.some(m => m.tmdbId === tmdbId && m.watched);
async function markWatchedFromDiscover(it, rating) {
  if (!requireAuth("log what you've watched")) return;
  ratingOpen = null; busy.add("d" + it.id); renderDisc();
  try {
    const local = state.movies.find(m => m.tmdbId === it.id);
    if (local) await patchMovie(local.id, { watched: today(), rating: rating || 0 });
    else await createMovie(await tmdbDetails(it.id), { watched: today(), rating: rating || 0 });
  } catch (e) { toast("Couldn't mark that watched. Try again."); }
  finally { busy.delete("d" + it.id); renderDisc();  }
}

/* ---------- discover (browse by year, genre, streaming service) ---------- */
const disc = { auto: 0, genres: null, providers: null, providerRegion: "", page: 0, pages: 1, total: 0, token: 0, items: [], loading: false, error: "",
  f: { genre: "", from: "", to: "", svc: "", cert: "", imdb: "", sort: "popularity.desc" } };
/* the Discover filters live in the address (#d?genre=18&from=1990...) so a link can be shared */
const VIEW_HASH = { list: "#watchlist", new: "#new" }; // Home has no hash; Discover builds its own
function discHash() {
  if (disc.person) return "#p/" + disc.person.id + "/" + disc.person.role + "/" + encodeURIComponent(disc.person.name);
  const p = new URLSearchParams();
  for (const k of ["genre", "from", "to", "svc", "cert", "imdb", "sort"]) { const v = disc.f[k]; if (v && !(k === "sort" && v === "popularity.desc")) p.set(k, k === "svc" && v === "__mine" ? "mine" : v); }
  const s = p.toString(); return "#d" + (s ? "?" + s : "");
}
function syncDiscUrl() {
  if (prefs.view !== "disc") return;
  if (/^#[mlg]\//.test(location.hash)) return;
  const hsh = discHash(); if (location.hash !== hsh) history.replaceState(null, "", location.pathname + location.search + hsh);
}
function discFromHash(q) {
  const p = new URLSearchParams(q), f = {};
  if (/^\d+$/.test(p.get("genre") || "")) f.genre = p.get("genre");
  for (const k of ["from", "to"]) if (/^\d{4}$/.test(p.get(k) || "")) f[k] = p.get(k);
  if (SERVICES.includes(p.get("svc"))) f.svc = p.get("svc"); else if (p.get("svc") === "mine") f.svc = "__mine";
  if (/^[\w-]{1,10}$/.test(p.get("cert") || "")) f.cert = p.get("cert");
  if (["6", "6.5", "7", "7.5", "8", "8.5"].includes(p.get("imdb"))) f.imdb = p.get("imdb");
  if (["vote_average.desc", "primary_release_date.desc"].includes(p.get("sort"))) f.sort = p.get("sort");
  return f;
}
function setView(v) {
  if (v !== "detail") { prefs.view = v; savePrefs(); detailRef = null; detailData = null; }
  $("#v-list").hidden = v !== "list" || !uid; el.disc.hidden = v !== "disc"; el.detail.hidden = v !== "detail"; el.newv.hidden = v !== "new" || !uid; el.home.hidden = v !== "home";
  el.prompt.hidden = !(!uid && (v === "list" || v === "new"));
  el.nav.querySelectorAll("button").forEach(b => b.setAttribute("aria-pressed", String(b.dataset.v === v)));
  if (v === "disc") syncDiscUrl();
  else if (v !== "detail") { const want = VIEW_HASH[v] || ""; if (location.hash !== want) history.replaceState(null, "", location.pathname + location.search + want); }
  if (v === "home") renderHome();
  if (v === "new" && uid) renderNew();
  if (v === "disc" && !disc.started) startDisc(); else if (v === "disc") { loadGenres(); renderDisc(); }
}
async function startDisc() {
  disc.started = true; disc.person = null;
  if (!TMDB_API_KEY) { renderDisc(); return; }
  await Promise.all([loadGenres(), loadProviders()]);
  runDiscover(true);
}
async function loadGenres() {
  if (!disc.genres) { try { disc.genres = (await tmdb("/genre/movie/list", { language: "en-US" })).genres || []; } catch (e) { disc.genres = []; } }
  el.dGenre.replaceChildren(h("option", { value: "", text: "Any genre" }), ...disc.genres.map(g => h("option", { value: g.id, text: g.name })));
  el.dGenre.value = disc.f.genre;
  if (!disc.certs) { try { disc.certs = (await tmdb("/certification/movie/list")).certifications || {}; } catch (e) { disc.certs = {}; } }
  const list = (disc.certs[state.region] || []).slice().sort((x, y) => x.order - y.order).map(c => c.certification).filter(Boolean);
  if (disc.f.cert && !list.includes(disc.f.cert)) disc.f.cert = "";
  el.dCert.replaceChildren(h("option", { value: "", text: "Any rating" }), ...list.map(c => h("option", { value: c, text: c })));
  el.dCert.value = disc.f.cert || "";
}
/* TMDB provider ids, used if the live list can't be loaded */
const FALLBACK_IDS = { "Netflix": [8], "Prime Video": [9], "Disney+": [337], "Hulu": [15], "HBO Max": [1899, 384], "Apple TV+": [350], "Paramount+": [531],
  "Peacock": [386, 387], "AMC+": [526], "Starz": [43], "Criterion Channel": [258], "MUBI": [11], "Tubi": [73], "YouTube": [235] };
async function loadProviders() {
  if (disc.providers && disc.providerRegion === state.region && Object.keys(disc.providers).length) return;
  const map = {};
  try {
    const p = await tmdb("/watch/providers/movie", { watch_region: state.region, language: "en-US" });
    for (const x of p.results || []) { const n = canon(x.provider_name); if (!isAddon(x.provider_name)) (map[n] = map[n] || []).push(x.provider_id); }
  } catch (e) {}
  for (const [n, ids] of Object.entries(FALLBACK_IDS)) if (!map[n]) map[n] = ids.slice();
  disc.providers = map; disc.providerRegion = state.region;
}
/* TMDB can't filter by IMDb score, so each film's IMDb score is looked up (and cached) and the list is cut to the chosen minimum */
/* TMDB's discover filter can let through films whose real streaming list (the one on each film's page) doesn't include the chosen services, so every result is checked against that list */
const provCache = new Map();
async function onServices(items, names) {
  const want = new Set(names), reg = state.region;
  const out = await Promise.all(items.map(async it => {
    const key = reg + ":" + it.id; let s = provCache.get(key);
    if (!s) {
      try {
        const r = await enqueueTmdb(() => tmdb("/movie/" + it.id + "/watch/providers"));
        const p = (r.results || {})[reg] || {};
        s = new Set([...(p.flatrate || []), ...(p.free || []), ...(p.ads || [])].filter(x => !isAddon(x.provider_name)).map(x => canon(x.provider_name))); provCache.set(key, s);
      } catch (e) { return it; } // can't check: keep it rather than hide it
    }
    return [...s].some(n => want.has(n)) ? it : null;
  }));
  return out.filter(Boolean);
}
async function enqueueTmdb(fn) { return fn(); }
async function filterImdb(items, min) {
  const out = await Promise.all(items.map(async it => {
    const id = await enqueue(() => getImdbId(it.id)); if (!id) return null;
    const r = await enqueue(() => getRatings(id));
    return r && r.imdb && parseFloat(r.imdb) >= min ? it : null;
  }));
  if (omdbLimited) disc.error = "The IMDb score lookups hit today's limit, so this filter can't finish. Try again tomorrow, or set IMDb score back to Any.";
  return out.filter(Boolean);
}
/* IMDb scores for every film with 1,000+ votes, built weekly into imdb-index.json (see scripts/build-imdb-index.mjs) */
let imdbIdx = null, imdbIdxP = null;
function loadImdbIndex() {
  if (imdbIdx) return Promise.resolve(imdbIdx);
  if (!imdbIdxP) imdbIdxP = fetch("imdb-index.json").then(r => r.ok ? r.json() : null).then(j => {
    if (!j || !Array.isArray(j.films) || !j.films.length) { imdbIdxP = null; return null; }
    const films = j.films.map(f => ({ id: f[0], r: f[2] / 10, v: f[3], y: f[4], g: f[5] || [], t: f[6], p: f[7], l: f[8] }));
    imdbIdx = { built: j.built, films, byId: new Map(films.map(f => [f.id, f])) }; return imdbIdx;
  }).catch(() => { imdbIdxP = null; return null; });
  return imdbIdxP;
}
const idxItem = x => ({ id: x.id, title: x.t, release_date: x.y ? x.y + "-01-01" : "", poster_path: x.p ? "/" + x.p : "", genre_ids: x.g, original_language: x.l });
async function runDiscover(reset) {
  if (!TMDB_API_KEY) return;
  syncDiscUrl();
  const t = ++disc.token;
  if (reset) { disc.auto = 0; disc.items = []; disc.page = 0; disc.pages = 1; disc.total = 0; disc.local = null; }
  if (disc.page >= disc.pages) return;
  disc.loading = true; disc.error = ""; renderDisc();
  const min = disc.f.imdb ? Number(disc.f.imdb) : 0, idx = min ? await loadImdbIndex() : null;
  if (t !== disc.token) return;
  if (min && idx && !disc.f.svc && !disc.f.cert) { // every film from the ratings file that fits, shown 20 at a time
    const f = disc.f;
    if (!disc.local) {
      const from = Number(f.from) || 0, to = Number(f.to) || 9999, g = f.genre ? Number(f.genre) : 0;
      const list = idx.films.filter(x => x.r >= min && x.y >= from && x.y <= to && (!g || x.g.includes(g)));
      list.sort(f.sort === "vote_average.desc" ? (p, q) => q.r - p.r || q.v - p.v : f.sort === "primary_release_date.desc" ? (p, q) => q.y - p.y || q.v - p.v : (p, q) => q.v - p.v);
      disc.local = list; disc.total = list.length; disc.pages = Math.max(1, Math.ceil(list.length / 20));
    }
    disc.items = disc.items.concat(disc.local.slice(disc.page * 20, disc.page * 20 + 20).map(idxItem)); disc.page++;
    disc.loading = false; renderDisc(); return;
  }
  const f = disc.f, q = { sort_by: f.sort, include_adult: "false", language: "en-US", page: String(disc.page + 1) };
  if (f.sort === "vote_average.desc") q["vote_count.gte"] = "500";
  if (f.sort === "primary_release_date.desc") q["vote_count.gte"] = "10";
  if (f.genre) q.with_genres = f.genre;
  if (f.cert) { q.certification_country = state.region; q.certification = f.cert; }
  if (f.from) q["primary_release_date.gte"] = f.from + "-01-01";
  if (f.to) q["primary_release_date.lte"] = f.to + "-12-31"; else if (f.sort === "primary_release_date.desc") q["primary_release_date.lte"] = today();
  if (f.svc) {
    await loadProviders();
    const names = f.svc === "__mine" ? state.myServices : [f.svc];
    const ids = [...new Set(names.flatMap(n => (disc.providers && disc.providers[n]) || []))];
    if (!ids.length) { disc.loading = false; disc.error = f.svc === "__mine" && !state.myServices.length ? "Pick your streaming services above first." : "That service isn't listed for " + state.region + "."; renderDisc(); return; }
    Object.assign(q, { watch_region: state.region, with_watch_providers: ids.join("|"), with_watch_monetization_types: "flatrate|free|ads" });
  }
  if (min) { q["vote_average.gte"] = String(Math.max(0, min - (idx ? 2 : 1.5))); if (!q["vote_count.gte"]) q["vote_count.gte"] = "50"; }
  try {
    let added = 0, tries = 0; const maxTries = idx ? 15 : f.svc && !min ? 6 : 5;
    do {
      const r = await tmdb("/discover/movie", Object.assign({}, q, { page: String(disc.page + 1) }));
      if (t !== disc.token) return;
      let res = !min ? (r.results || []) : idx ? (r.results || []).filter(it => { const e = idx.byId.get(it.id); return e && e.r >= min; }) : await filterImdb(r.results || [], min);
      if (t !== disc.token) return;
      if (f.svc) { res = await onServices(res, f.svc === "__mine" ? state.myServices : [f.svc]); if (t !== disc.token) return; }
      disc.items = disc.items.concat(res); disc.page = r.page || disc.page + 1; disc.pages = Math.min(r.total_pages || 1, 500); disc.total = r.total_results || 0;
      added += res.length; tries++;
      if ((min || f.svc) && disc.page < disc.pages && added < 12 && tries < maxTries) renderDisc();
    } while ((min || f.svc) && added < 12 && disc.page < disc.pages && tries < maxTries && !disc.error);
  } catch (e) { if (t !== disc.token) return; disc.error = "Couldn't load movies. Try again in a moment."; }
  disc.loading = false; renderDisc();
}
function discoverView() {
  const sel = (id, label, opts, key) => { const s = h("select", { id, onchange: e => { disc.f[key] = e.target.value; runDiscover(true); } }, opts.map(([v, l]) => h("option", { value: v, text: l }))); s.value = disc.f[key]; return h("div", { class: "field" }, h("label", { for: id, text: label }), s); };
  let timer;
  const yr = (id, label, key) => h("div", { class: "field" }, h("label", { for: id, text: label }),
    h("input", { type: "number", id, min: 1900, max: 2100, placeholder: "Any", oninput: e => { clearTimeout(timer); const v = e.target.value.trim(); timer = setTimeout(() => { if (v === "" || /^\d{4}$/.test(v)) { disc.f[key] = v; runDiscover(true); } }, 600); } }));
  const sortField = sel("d-sort", "Sort by", [["popularity.desc", "Most popular"], ["vote_average.desc", "Highest rated"], ["primary_release_date.desc", "Newest"]], "sort");
  const certField = sel("d-cert", "Age rating", [["", "Any rating"]], "cert"); el.dCert = certField.querySelector("select");
  const imdbField = OMDB_API_KEY ? sel("d-imdb", "IMDb score", [["", "Any score"], ["6", "6+"], ["6.5", "6.5+"], ["7", "7+"], ["7.5", "7.5+"], ["8", "8+"], ["8.5", "8.5+"]], "imdb") : null;
  const genreField = sel("d-genre", "Genre", [["", "Any genre"]], "genre"); el.dGenre = genreField.querySelector("select");
  const hide = h("input", { type: "checkbox", id: "d-hide", checked: prefs.hideWatched, onchange: e => { prefs.hideWatched = e.target.checked; savePrefs(); disc.auto = 0; renderDisc(); } });
  const hideSkip = h("input", { type: "checkbox", id: "d-hideskip", checked: prefs.hideSkipped, onchange: e => { prefs.hideSkipped = e.target.checked; savePrefs(); disc.auto = 0; renderDisc(); if (prefs.view === "home") renderHome(); } });
  el.dPerson = h("div", { class: "personbar", hidden: true }); el.dGrid = h("div", { class: "grid" }); el.dMsg = h("p", { class: "msg", "aria-live": "polite" });
  el.dMore = h("button", { class: "btn", type: "button", onclick: () => { disc.auto = 0; runDiscover(false); } }, "Load more");
  return h("div", { class: "stack", hidden: true },
    el.dFilters = h("div", { class: "filters" }, genreField, yr("d-from", "From year", "from"), yr("d-to", "To year", "to"),
      sel("d-svc", "Streaming on", [["", "Anywhere"], ["__mine", "My services"], ...SERVICES.map(s => [s, s])], "svc"),
      certField, imdbField),
    h("div", { class: "discbar" }, h("div", { class: "discchecks" }, h("label", { class: "toggle", for: "d-hide" }, hide, "Hide watched movies"), h("label", { class: "toggle", for: "d-hideskip" }, hideSkip, "Hide movies I'm not interested in")), el.dSort = sortField), el.dPerson, el.dMsg, el.dGrid, h("div", { class: "row", style: "justify-content:center" }, el.dMore));
}
/* year · age rating · runtime for a Discover card; the last two need one extra TMDB lookup, done lazily and remembered for 30 days */
function lazyMeta(id, year, node, lang) {
  node.textContent = [year || null, lang || null].filter(Boolean).join(" · ");
  const key = "wl-m-" + id + "-" + state.region;
  const show = c => { node.textContent = [year || null, c.cert || null, fmtRun(c.runtime) || null, lang || null].filter(Boolean).join(" · "); };
  try { const c = JSON.parse(localStorage.getItem(key) || "null"); if (c && Date.now() - c.t < 30 * 864e5) { show(c); return; } } catch (e) {}
  const load = async () => {
    const d = await enqueue(() => tmdb("/movie/" + id, { append_to_response: "release_dates" })); if (!d) return;
    const v = { t: Date.now(), cert: certification(d), runtime: d.runtime || 0 };
    try { localStorage.setItem(key, JSON.stringify(v)); } catch (e) {}
    show(v);
  };
  if (io) { node._load = load; io.observe(node); } else load();
}
function dcard(it) {
  const local = state.movies.find(m => m.tmdbId === it.id), inList = !!(local && local.wl), watched = !!(local && local.watched);
  const isBusy = busy.has("d" + it.id), key = "t" + it.id, year = (it.release_date || "").slice(0, 4);
  const metaEl = h("div", { class: "meta" }); lazyMeta(it.id, year, metaEl, langName(it.original_language));
  const gnames = (it.genre_ids || []).map(id => (disc.genres || []).find(g => g.id === id)).filter(Boolean).slice(0, 3);
  const actions = h("div", { class: "actions" });
  if (inList) actions.append(onListBtn(local, it.id, it.title));
  else actions.append(h("button", { class: "btn small", type: "button", disabled: isBusy, onclick: () => addFromDiscover(it) }, isBusy ? "Adding…" : "+ Watchlist"));
  if (watched) actions.append(h("span", { class: "seen-line" }, watchedBtn(local), starPicker(local.rating, i => patchMovie(local.id, { rating: local.rating === i ? 0 : i }))));
  else {
    actions.append(ratingOpen === key ? h("span", { class: "seen-line" }, h("span", { text: "Rate it:" }), starPicker(0, i => markWatchedFromDiscover(it, i)), h("button", { class: "btn small", type: "button", onclick: () => markWatchedFromDiscover(it, 0) }, "Skip rating"))
      : markBtn(true, () => { if (!requireAuth("log what you've watched")) return; ratingOpen = key; renderDisc(); }, isBusy));
  }
  if (!inList && !watched) actions.append(skipBtn(it.id, local));
  return h("article", { class: "card" + (watched || (local && local.skip) ? " seen" : ""), "data-tmdb": it.id },
    h("a", { href: "#m/" + it.id, class: "plink", "aria-label": "Open " + it.title, tabindex: "-1" }, it.poster_path ? h("img", { class: "poster-img", src: IMG + "w185" + it.poster_path, alt: "", loading: "lazy" }) : poster({ title: it.title, year })),
    h("div", { class: "info" },
      h("div", {}, h("h3", {}, h("a", { class: "tlink", href: "#m/" + it.id, text: it.title })), metaEl),
      ratingsRow(it.id),
      gnames.length ? h("div", { class: "chips" }, gnames.map(g => h("a", { class: "chip glink", href: "#g/" + encodeURIComponent(g.name), title: "Browse " + g.name + " movies", text: g.name }))) : null,
      actions));
}
function matchText(shownCount, more) {
  if (disc.f.imdb && disc.local) return disc.total.toLocaleString() + " movies with an IMDb score of " + disc.f.imdb + "+ and 1,000+ votes";
  if (disc.f.imdb) return shownCount + " movies with an IMDb score of " + disc.f.imdb + "+" + (more ? " so far" : "");
  const n = disc.total; if (n >= 10000) { const r = Math.floor(n / 1000) * 1000; return (n > r ? "Over " : "") + r.toLocaleString() + " movies match"; }
  return n.toLocaleString() + " movies match";
}
function renderDisc() {
  if (!el.dGrid) return;
  if (!TMDB_API_KEY) { el.dMsg.textContent = "Browsing needs a TMDB key in config.js."; el.dGrid.replaceChildren(); el.dMore.hidden = true; return; }
  el.dFilters.hidden = !!disc.person; el.dSort.hidden = !!disc.person; el.dPerson.hidden = !disc.person;
  if (disc.person) el.dPerson.replaceChildren(h("span", {}, (ROLES[disc.person.role]) + " ", h("b", { text: disc.person.name })), h("button", { class: "btn small", type: "button", onclick: () => { disc.person = null; runDiscover(true); } }, "← Back to browse"));
  const more0 = disc.page < disc.pages && disc.items.length;
  const shown = disc.items.filter(it => !(prefs.hideWatched && isWatched(it.id)) && !(prefs.hideSkipped && isSkipped(it.id))), hidden = disc.items.length - shown.length;
  el.dMsg.textContent = disc.error || (disc.loading && !shown.length ? "Loading…" : shown.length ? matchText(shown.length, more0) + (hidden ? " · " + hidden + " hidden out of the " + disc.items.length + " loaded so far" : "") : disc.started && !disc.loading ? (hidden ? "Every movie loaded so far is hidden by your filters." : "No movies match these filters.") : "");
  el.dGrid.replaceChildren(...shown.map(dcard));
  const more = disc.page < disc.pages && disc.items.length;
  el.dMore.hidden = !more; el.dMore.disabled = disc.loading; el.dMore.textContent = disc.loading ? "Loading…" : "Load more";
  if ((prefs.hideWatched || prefs.hideSkipped) && more && !disc.loading && !disc.error && shown.length < 12 && disc.auto < 8) { disc.auto++; setTimeout(() => runDiscover(false), 0); }
}
function redrawBrowse() { renderDisc(); if (prefs.view === "home") renderHome(); }
async function addFromDiscover(it) {
  if (!requireAuth("add movies to your watchlist")) return;
  const dest = await chooseDestination(it.title); if (!dest) return;
  busy.add("d" + it.id); redrawBrowse();
  try {
    const r = await tmdbDetails(it.id), have = state.movies.find(m => m.tmdbId === it.id);
    if (have) await patchMovie(have.id, { wl: true, lists: dest, added: Date.now(), services: r.services, rentBuy: r.rentBuy, checked: today(), newOn: [] });
    else {
    const id = "m" + Date.now().toString(36) + Math.random().toString(36).slice(2, 5);
    await patchMovie(id, { title: r.title, year: r.year, director: r.director, runtime: r.runtime, genres: r.genres, synopsis: r.synopsis, posterPath: r.posterPath, tmdbId: r.tmdbId,
      services: r.services, rentBuy: r.rentBuy, checked: today(), notes: "", watched: "", rating: 0, added: Date.now(), lists: dest, wl: true });
    }
    toast("Added " + r.title + destNote(dest) + (r.services.length ? ". On " + r.services.join(", ") + "." : "."));
  } catch (e) { toast("Couldn't add that movie. Try again."); }
  finally { busy.delete("d" + it.id); redrawBrowse(); }
}

/* ---------- IMDb, Rotten Tomatoes and Metacritic scores via OMDb ---------- */
const ratingsCache = new Map();
let omdbLimited = false;
function peekRatings(imdbId) {
  if (ratingsCache.has(imdbId)) return ratingsCache.get(imdbId);
  try { const c = JSON.parse(localStorage.getItem("wl-r-" + imdbId) || "null"); if (c && Date.now() - c.t < 7 * 864e5) { ratingsCache.set(imdbId, c.v); return c.v; } } catch (e) {}
  return undefined;
}
async function getRatings(imdbId) {
  const hit = peekRatings(imdbId); if (hit !== undefined) return hit;
  if (omdbLimited) return null;
  try {
    const u = new URL("https://www.omdbapi.com/");
    u.searchParams.set("i", imdbId); u.searchParams.set("apikey", OMDB_API_KEY);
    const j = await (await fetch(u)).json();
    if (j.Response !== "True") { if (/limit/i.test(j.Error || "")) omdbLimited = true; else ratingsCache.set(imdbId, null); return null; }
    const ok = v => v && v !== "N/A" ? v : "";
    const rt = (j.Ratings || []).find(x => x.Source === "Rotten Tomatoes");
    const v = { imdb: ok(j.imdbRating), votes: ok(j.imdbVotes), rt: rt ? ok(rt.Value) : "", meta: ok(j.Metascore) };
    ratingsCache.set(imdbId, v);
    try { localStorage.setItem("wl-r-" + imdbId, JSON.stringify({ t: Date.now(), v })); } catch (e) {}
    return v;
  } catch (e) { return null; }
}
/* small queue so a page of cards doesn't fire dozens of requests at once */
const rq = []; let rActive = 0;
function pump() { while (rActive < 4 && rq.length) { rActive++; rq.shift()(); } }
function enqueue(fn) { return new Promise(res => { rq.push(() => fn().then(res, () => res(null)).finally(() => { rActive--; pump(); })); pump(); }); }
function peekImdbId(tmdbId) { try { return localStorage.getItem("wl-i-" + tmdbId) || ""; } catch (e) { return ""; } }
async function getImdbId(tmdbId) {
  const c = peekImdbId(tmdbId); if (c) return c;
  const x = await tmdb("/movie/" + tmdbId + "/external_ids");
  if (x.imdb_id && /^tt\d+$/.test(x.imdb_id)) { try { localStorage.setItem("wl-i-" + tmdbId, x.imdb_id); } catch (e) {} return x.imdb_id; }
  return "";
}
const io = window.IntersectionObserver ? new IntersectionObserver(es => es.forEach(e => { if (e.isIntersecting) { io.unobserve(e.target); e.target._load && e.target._load(); } }), { rootMargin: "300px" }) : null;
/* green / amber / red by each site's own scale */
function tone(kind, value) {
  const n = parseFloat(value); if (isNaN(n)) return "";
  const [good, ok] = kind === "imdb" ? [6.5, 5.5] : kind === "rt" ? [65, 40] : [61, 40];
  return n >= good ? "t-good" : n >= ok ? "t-ok" : "t-bad";
}
/* compact score row for any film card */
function ratingsRow(tmdbId) {
  if (!OMDB_API_KEY || !tmdbId) return null;
  const row = h("div", { class: "ratings compact" });
  const show = r => {
    const items = r ? [r.imdb ? ["IMDb", r.imdb, tone("imdb", r.imdb)] : null, r.rt ? ["RT", r.rt, tone("rt", r.rt)] : null, r.meta ? ["MC", r.meta, tone("meta", r.meta)] : null].filter(Boolean) : [];
    if (!items.length) { row.classList.add("none"); return; }
    row.classList.remove("none");
    row.replaceChildren(...items.map(([l, v, t]) => h("span", { class: "rs " + t, title: { IMDb: "IMDb rating", RT: "Rotten Tomatoes critics score", MC: "Metacritic Metascore" }[l] }, h("small", { text: l }), h("b", { text: v }))));
  };
  const id0 = peekImdbId(tmdbId), r0 = id0 ? peekRatings(id0) : undefined;
  if (r0 !== undefined) { show(r0); return row; }
  const load = async () => {
    const id = await enqueue(() => getImdbId(tmdbId)); if (!id) { show(null); return; }
    show(await enqueue(() => getRatings(id)));
  };
  if (io) { row._load = load; io.observe(row); } else load();
  return row;
}
function ratingsBox(d) {
  if (!OMDB_API_KEY || !d.imdb_id || !/^tt\d+$/.test(d.imdb_id)) return null;
  const box = h("div", { class: "ratings", "aria-label": "Ratings" });
  const badge = (label, value, sub, href, t) => h("a", { class: "rbadge " + (t || ""), href, target: "_blank", rel: "noopener" }, h("small", { text: label }), h("span", { class: "rv" }, h("b", { text: value }), sub ? h("small", { text: sub }) : null));
  const show = r => {
    if (!r) return;
    box.replaceChildren(...[
      r.imdb ? badge("IMDb", r.imdb, fmtVotes(r.votes), "https://www.imdb.com/title/" + d.imdb_id + "/", tone("imdb", r.imdb)) : null,
      r.rt ? badge("Rotten Tomatoes", r.rt, "", "https://www.rottentomatoes.com/search?search=" + encodeURIComponent(d.title), tone("rt", r.rt)) : null,
      r.meta ? badge("Metacritic", r.meta, "", "https://www.metacritic.com/search/" + encodeURIComponent(d.title) + "/", tone("meta", r.meta)) : null
    ].filter(Boolean));
  };
  if (ratingsCache.has(d.imdb_id)) show(ratingsCache.get(d.imdb_id)); else getRatings(d.imdb_id).then(show);
  return box;
}

/* ---------- movie page (#m/<tmdb id> or #l/<list id> for films without a TMDB match) ---------- */
let detailRef = null, detailData = null, detailToken = 0, inAppNav = false;
const detailCache = new Map();
const findLocal = r => r && (r.localId ? state.movies.find(x => x.id === r.localId) : state.movies.find(x => x.tmdbId === r.tmdbId));
function route() {
  if (!el.list) return;
  const m = /^#m\/(\d+)$/.exec(location.hash), l = /^#l\/([\w-]+)$/.exec(location.hash);
  const g = /^#g\/(.+)$/.exec(location.hash), pe = /^#p\/(\d+)\/(dir|wri|act)\/(.+)$/.exec(location.hash), dh = /^#d(?:\?(.*))?$/.exec(location.hash);
  if (pe) { let name = pe[3]; try { name = decodeURIComponent(name); } catch (e) {} showPerson(Number(pe[1]), pe[2], name); }
  else if (dh) openDiscover(discFromHash(dh[1] || ""));
  else if (g) { let name = g[1]; try { name = decodeURIComponent(name); } catch (e) {} history.replaceState(null, "", location.pathname + location.search); showGenre(name); }
  else if (m) showDetail({ tmdbId: Number(m[1]) }); else if (l) showDetail({ localId: l[1] });
  else if (location.hash === "#watchlist") setView("list");
  else if (location.hash === "#new") setView("new");
  else setView("home");
}
window.addEventListener("hashchange", () => { inAppNav = true; route(); });
function goBack() {
  if (inAppNav) history.back();
  else { history.replaceState(null, "", location.pathname + location.search); route(); }
}
const ROLES = { dir: "Directed by", wri: "Written by", act: "Acted in by" };
async function showPerson(id, role, name) {
  window.scrollTo(0, 0);
  if (!TMDB_API_KEY) { setView("disc"); return; }
  await loadGenres();
  const t = ++disc.token;
  disc.person = { id, role, name }; disc.started = true; disc.items = []; disc.page = 1; disc.pages = 1; disc.total = 0; disc.error = ""; disc.loading = true;
  setView("disc"); renderDisc();
  try {
    const c = await tmdb("/person/" + id + "/movie_credits", { language: "en-US" });
    if (t !== disc.token) return;
    const pool = role === "act" ? (c.cast || []) : (c.crew || []).filter(x => role === "dir" ? x.job === "Director" : ["Screenplay", "Writer", "Story"].includes(x.job));
    const seen = new Set();
    disc.items = pool.filter(x => x.poster_path && !seen.has(x.id) && seen.add(x.id)).sort((p, q) => (q.release_date || "9999").localeCompare(p.release_date || "9999"));
    disc.total = disc.items.length;
  } catch (e) { if (t !== disc.token) return; disc.error = "Couldn't load that person's movies. Try again in a moment."; }
  disc.loading = false; renderDisc();
}
async function showGenre(name) {
  disc.person = null;
  window.scrollTo(0, 0);
  if (!TMDB_API_KEY) { setView("disc"); return; }
  await loadGenres();
  const g = (disc.genres || []).find(x => x.name.toLowerCase() === name.toLowerCase());
  if (!g) { toast("Couldn't find the genre " + name + "."); setView("disc"); return; }
  disc.f = { genre: String(g.id), from: "", to: "", svc: "", cert: "", imdb: "", sort: "popularity.desc" };
  el.dGenre.value = disc.f.genre;
  [["#d-from", ""], ["#d-to", ""], ["#d-svc", ""], ["#d-cert", ""], ["#d-imdb", ""], ["#d-sort", "popularity.desc"]].forEach(([q, v]) => { const x = $(q); if (x) x.value = v; });
  const wasStarted = disc.started;
  setView("disc");
  if (wasStarted) runDiscover(true);
}
async function showDetail(ref) {
  setView("detail"); window.scrollTo(0, 0);
  detailRef = ref; detailData = null; const t = ++detailToken;
  if (!ref.tmdbId) { renderDetail(); return; }
  el.detail.replaceChildren(backBtn(), h("p", { class: "msg", text: "Loading…" }));
  try {
    let d = detailCache.get(ref.tmdbId);
    if (!d) { d = await tmdb("/movie/" + ref.tmdbId, { append_to_response: "credits,videos,watch/providers,release_dates,recommendations,similar", language: "en-US" }); detailCache.set(ref.tmdbId, d); }
    if (t !== detailToken) return;
    detailData = d; renderDetail(); syncLocalAvail(d);
  } catch (e) {
    if (t !== detailToken) return;
    el.detail.replaceChildren(backBtn(), h("p", { class: "msg", text: "Couldn't load this movie. Check your connection and try again." }));
  }
}
const fill = (node, ...kids) => node.replaceChildren(...kids.flat().filter(k => k != null && k !== false));
async function detailWatched(d, rating) {
  ratingOpen = null; busy.add("d" + d.id); renderDetail();
  try { await createMovie(mapDetails(d), { watched: today(), rating }); toast("Marked " + d.title + " as watched."); }
  catch (e) { toast("Couldn't save that. Try again."); }
  finally { busy.delete("d" + d.id); renderDetail(); }
}
const backBtn = () => h("button", { class: "btn small", type: "button", style: "align-self:flex-start", onclick: goBack }, "← Back");
function certification(d) {
  const r = (d.release_dates && d.release_dates.results || []).find(x => x.iso_3166_1 === state.region);
  const c = r && (r.release_dates || []).find(x => x.certification);
  return c ? c.certification : "";
}
function provGroup(label, list) {
  list = (list || []).filter(p => !isAddon(p.provider_name));
  if (!list || !list.length) return null;
  return h("div", { class: "avail" }, label === "Stream" ? null : h("span", { class: "lab", text: label }),
    h("div", { class: "chips" }, [...new Set(list.map(p => canon(p.provider_name)))].filter(showSvc).map(n => h("span", { class: "chip" + (mineSet().has(n) ? " mine" : "") }, (mineSet().has(n) ? "✓ " : "") + n))));
}
/* TMDB's "similar" list only matches loosely on genre and keywords, so "recommendations" (viewer behaviour) come first, and films must share the main film's genres (animation stays animation) */
function similarFilms(d) {
  const mine = new Set((d.genres || []).map(g => g.id)), anim = mine.has(16), seen = new Set([d.id]), out = [];
  for (const x of [...((d.recommendations && d.recommendations.results) || []), ...((d.similar && d.similar.results) || [])]) {
    if (!x.poster_path || x.adult || seen.has(x.id)) continue; seen.add(x.id);
    const g = x.genre_ids || [], shared = g.filter(id => mine.has(id)).length;
    if (mine.size && (!shared || (anim && !g.includes(16)) || (!anim && g.includes(16) && !mine.has(16)))) continue;
    out.push({ x, shared, rec: out.length });
  }
  return out.sort((p, q) => q.shared - p.shared || p.rec - q.rec).slice(0, 8).map(o => o.x);
}
function renderDetail() {
  const d = detailData, local = findLocal(detailRef), box = el.detail;
  if (!d) { // a film without a TMDB match: show what is saved
    if (!local) { fill(box, backBtn(), h("p", { class: "msg", text: "That movie isn't on your list any more." })); return; }
    const find = h("button", { class: "btn", type: "button", onclick: async () => {
      find.disabled = true; find.textContent = "Searching…";
      try {
        const s = await tmdb("/search/movie", { query: local.title, year: local.year || "" });
        if (!s.results || !s.results.length) throw new Error("none");
        await patchMovie(local.id, { tmdbId: s.results[0].id }); history.replaceState(null, "", "#m/" + s.results[0].id); route();
      } catch (e) { toast("Couldn't find a match on TMDB."); find.disabled = false; find.textContent = "Find more details"; }
    } }, "Find more details");
    fill(box, backBtn(), h("h1", { text: local.title }),
      h("div", { class: "meta", text: [local.year || null, fmtRun(local.runtime) || null, local.director || null].filter(Boolean).join(" · ") }),
      local.synopsis ? h("p", { text: local.synopsis }) : null, local.notes ? h("p", { class: "note", text: local.notes }) : null,
      TMDB_API_KEY ? find : null);
    return;
  }
  const year = (d.release_date || "").slice(0, 4), cert = certification(d);
  const crew = (d.credits && d.credits.crew) || [], cast = ((d.credits && d.credits.cast) || []).slice(0, 12);
  const people = jobs => { const seen = new Set(); return crew.filter(c => jobs.includes(c.job) && !seen.has(c.id) && seen.add(c.id)).slice(0, 3); };
  const plink = (p, role) => h("a", { class: "plink2", href: "#p/" + p.id + "/" + role + "/" + encodeURIComponent(p.name), title: "Other movies with " + p.name, text: p.name });
  const plinks = (ps, role) => ps.flatMap((p, i) => [i ? ", " : null, plink(p, role)]);
  const dir = people(["Director"]), writers = people(["Screenplay", "Writer", "Story"]);
  const trailer = ((d.videos && d.videos.results) || []).find(v => v.site === "YouTube" && v.type === "Trailer" && /^[\w-]{6,20}$/.test(v.key));
  const pr = ((d["watch/providers"] && d["watch/providers"].results) || {})[state.region] || {};
  const money = n => n > 0 ? "$" + n.toLocaleString() : "";
  const facts = [["Original title", d.original_title && d.original_title !== d.title ? d.original_title : ""], ["Release date", fmtDate(d.release_date)],
    ["Language", (d.spoken_languages || []).map(l => l.english_name).join(", ")], ["Countries", (d.production_countries || []).map(c => c.name).join(", ")],
    ["Budget", money(d.budget)], ["Box office", money(d.revenue)]].filter(x => x[1]);
  const acts = h("div", { class: "actions" });
  const isBusy = busy.has("d" + d.id);
  if (local && local.wl) acts.append(onListBtn(local, d.id, d.title));
  else acts.append(h("button", { class: "btn", type: "button", disabled: isBusy, onclick: async () => {
    if (!requireAuth("add movies to your watchlist")) return;
    const dest = await chooseDestination(d.title); if (!dest) return;
    busy.add("d" + d.id); renderDetail();
    const r = mapDetails(d);
    if (local) await patchMovie(local.id, { wl: true, lists: dest, added: Date.now(), services: r.services, rentBuy: r.rentBuy, checked: today(), newOn: [] });
    else await patchMovie("m" + Date.now().toString(36) + Math.random().toString(36).slice(2, 5), Object.assign(r, { checked: today(), notes: "", watched: "", rating: 0, added: Date.now(), lists: dest, wl: true }));
    busy.delete("d" + d.id); toast("Added " + r.title + destNote(dest)); renderDetail();
  } }, isBusy ? "Adding…" : "+ Watchlist"));
  if (local && local.watched) acts.append(h("span", { class: "seen-line" }, watchedBtn(local, true), stars(local)));
  else if (local) acts.append(
    ratingOpen === local.id ? h("span", { class: "seen-line" }, h("span", { text: "Rate it:" }), stars(local), h("button", { class: "btn small", type: "button", onclick: () => { ratingOpen = null; patchMovie(local.id, { watched: today() }); update(); } }, "Skip rating"))
      : markBtn(false, () => { ratingOpen = local.id; update(); }));
  else acts.append(
    ratingOpen === "t" + d.id ? h("span", { class: "seen-line" }, h("span", { text: "Rate it:" }), starPicker(0, i => detailWatched(d, i)), h("button", { class: "btn small", type: "button", onclick: () => detailWatched(d, 0) }, "Skip rating"))
      : markBtn(false, () => { if (!requireAuth("log what you've watched")) return; ratingOpen = "t" + d.id; renderDetail(); }, isBusy));
  if (!(local && (local.wl || local.watched))) acts.append(skipBtn(d.id, local, null, true));
  if (trailer) acts.append(h("a", { class: "btn", href: "https://www.youtube.com/watch?v=" + trailer.key, target: "_blank", rel: "noopener", style: "text-decoration:none;display:inline-flex;align-items:center" }, withIcon0(playIcon(), "Watch trailer")));
  const similar = similarFilms(d);
  fill(box, backBtn(),
    d.backdrop_path ? h("img", { class: "dbanner", src: IMG + "w780" + d.backdrop_path, alt: "" }) : null,
    h("div", { class: "dhead" }, d.poster_path ? h("img", { class: "poster-img", src: IMG + "w342" + d.poster_path, alt: "" }) : poster({ title: d.title, year }),
      h("div", { class: "info" },
        local ? newTagRow(local) : null, h("h1", { text: d.title }), d.tagline ? h("p", { class: "tagline", text: d.tagline }) : null,
        h("div", { class: "meta", text: [year || null, cert || null, fmtRun(d.runtime) || null, langName(d.original_language) || null].filter(Boolean).join(" · ") }),
        ratingsBox(d),
        (d.genres || []).length ? h("div", { class: "chips" }, d.genres.map(g => h("a", { class: "chip glink", href: "#g/" + encodeURIComponent(g.name), title: "Browse " + g.name + " movies", text: g.name }))) : null,
        d.overview ? h("p", { text: d.overview }) : null,
        dir.length ? h("p", { class: "meta" }, "Directed by ", h("b", {}, plinks(dir, "dir"))) : null,
        writers.length ? h("p", { class: "meta" }, "Written by ", h("b", {}, plinks(writers, "wri"))) : null,
        local && local.notes ? h("p", { class: "note", text: "Your note: " + local.notes }) : null,
        acts)),
    h("section", { class: "stack" }, h("h2", { class: "sec", text: "Where to watch in " + ((REGIONS.find(r => r[0] === state.region) || [])[1] || state.region) }),
      provGroup("Stream", pr.flatrate), provGroup("Free", [...(pr.free || []), ...(pr.ads || [])]),
      !(pr.flatrate || pr.free || pr.ads) ? h("p", { class: "msg", text: "Not streaming on any service listed for this country." }) : null),
    reviewLinks(d),
    cast.length ? h("section", { class: "stack" }, h("h2", { class: "sec", text: "Cast" }),
      h("div", { class: "cast" }, cast.map(c => h("div", { class: "castcard" },
        c.profile_path ? h("img", { src: IMG + "w185" + c.profile_path, alt: "", loading: "lazy" }) : h("span", { class: "nopic" }),
        h("b", {}, plink(c, "act")), h("small", { text: c.character || "" }))))) : null,
    facts.length ? h("section", { class: "stack" }, h("h2", { class: "sec", text: "Details" }),
      h("dl", { class: "facts" }, facts.map(([k, v]) => h("div", {}, h("dt", { text: k }), h("dd", { text: v }))))) : null,
    similar.length ? h("section", { class: "stack" }, h("h2", { class: "sec", text: "Similar movies" }),
      h("div", { class: "mini" }, similar.map(x => h("a", { href: "#m/" + x.id, class: "minicard", "data-tmdb": x.id }, h("img", { class: "plink", src: IMG + "w185" + x.poster_path, alt: "", loading: "lazy" }), h("span", { text: x.title }))))) : null);
}

/* ---------- custom lists (names live in your settings record; each film stores the ids of its lists) ---------- */
const newListId = () => "l" + Date.now().toString(36) + Math.random().toString(36).slice(2, 5);
function listChips(m) {
  const ls = (m.lists || []).map(id => state.lists.find(l => l.id === id)).filter(Boolean);
  if (!ls.length) return null;
  return h("div", { class: "chips" }, ls.map(l => h("button", { class: "chip lchip", type: "button", title: "Show the " + l.name + " list", onclick: () => { prefs.list = l.id; savePrefs(); history.pushState(null, "", location.pathname + location.search); setView("list"); update(); window.scrollTo(0, 0); } }, bookmark(), l.name)));
}
function renderListBar() {
  if (!el.listBar) return;
  if (prefs.list && !state.lists.some(l => l.id === prefs.list)) { prefs.list = ""; savePrefs(); }
  const cur = state.lists.find(l => l.id === prefs.list);
  const chip = (label, id, n) => h("button", { class: "chip", type: "button", "aria-pressed": String(prefs.list === id), onclick: () => { prefs.list = prefs.list === id ? "" : id; savePrefs(); update(); } }, label + " (" + n + ")");
  fill(el.listBar, h("span", { class: "lab", text: "Lists" }),
    sortedLists().map(l => chip(l.name, l.id, state.movies.filter(m => (m.lists || []).includes(l.id)).length)),
    h("button", { class: "btn small", type: "button", onclick: () => openListDialog(null) }, "+ New list"),
    cur ? h("button", { class: "btn small", type: "button", onclick: () => openListDialog(cur) }, "Rename or delete") : null);
}
function openListDialog(list) {
  const ed = $("#editor"); ed.replaceChildren();
  const name = h("input", { type: "text", id: "l-name", value: list ? list.name : "", maxlength: "40", autocomplete: "off", required: true, placeholder: "For example, Classics" });
  const msg = h("p", { class: "msg", "aria-live": "polite" });
  let confirm = false;
  const del = list ? h("button", { class: "btn", type: "button", onclick: async e => {
    if (!confirm) { confirm = true; e.currentTarget.textContent = "Confirm delete list"; return; }
    const films = state.movies.filter(m => (m.lists || []).includes(list.id));
    ed.close(); if (prefs.list === list.id) { prefs.list = ""; savePrefs(); }
    state.lists = state.lists.filter(l => l.id !== list.id); update();
    await saveSettings({ lists: state.lists });
    films.forEach(m => patchMovie(m.id, { lists: (m.lists || []).filter(x => x !== list.id) }));
    toast("Deleted " + list.name + ". Its movies are still on your watchlist.");
  } }, "Delete list") : null;
  ed.append(h("form", { class: "ed", onsubmit: async e => {
    e.preventDefault();
    const v = name.value.trim(); if (!v) return;
    if (state.lists.some(l => (!list || l.id !== list.id) && l.name.toLowerCase() === v.toLowerCase())) { msg.textContent = "You already have a list with that name."; return; }
    ed.close();
    if (list) state.lists = state.lists.map(l => l.id === list.id ? Object.assign({}, l, { name: v }) : l);
    else { const l = { id: newListId(), name: v }; state.lists = [...state.lists, l]; prefs.list = l.id; savePrefs(); }
    update(); await saveSettings({ lists: state.lists });
  } }, h("h2", { text: list ? "Rename list" : "New list" }),
    h("div", { class: "field" }, h("label", { for: "l-name", text: "List name" }), name), msg,
    h("div", { class: "row", style: "justify-content:space-between" }, del || h("span"), h("span", { class: "row" },
      h("button", { class: "btn", type: "button", onclick: () => ed.close() }, "Cancel"), h("button", { class: "btn primary", type: "submit" }, list ? "Save" : "Create list")))));
  ed.showModal(); name.focus();
}
/* ---------- Watch tonight: picks from your watchlist that stream on your services right now ---------- */
const RATINGS = [["G", "G"], ["PG", "PG"], ["PG-13", "PG-13"], ["R", "R"], ["NR", "Not rated"]];
const ratingKey = c => { c = (c || "").toUpperCase().trim(); return ["G", "PG", "PG-13", "R"].includes(c) ? c : "NR"; };
function openTonight() {
  const ed = $("#editor"); ed.replaceChildren();
  const f = { len: +(prefs.tonLen || 0), rt: Array.isArray(prefs.tonRt) ? prefs.tonRt.slice() : [], genre: prefs.tonGenre || "" };
  let off = 0, certBusy = false;
  const save = () => { prefs.tonLen = f.len; prefs.tonRt = f.rt; prefs.tonGenre = f.genre; savePrefs(); };
  const mine = mineSet();
  const base = () => state.movies.filter(m => m.wl && !m.watched && !m.skip && (m.services || []).some(s => mine.has(canon(s))));
  const lenSeg = h("div", { class: "tabs", role: "group", "aria-label": "Length" });
  const rtBox = h("div", { class: "row", style: "gap:6px;flex-wrap:wrap" });
  const genreSel = h("select", { id: "ton-genre", "aria-label": "Genre", style: "width:auto", onchange: e => { f.genre = e.target.value; off = 0; save(); draw(); } });
  const info = h("p", { class: "msg", "aria-live": "polite", style: "margin:4px 0" }), list = h("div", { class: "tonlist" });
  const pool = () => base().filter(m => (!f.len || (m.runtime || 0) && m.runtime <= f.len) && (!f.rt.length || f.rt.includes(ratingKey(m.cert))) && (!f.genre || (m.genres || []).includes(f.genre)));
  const trailers = new Map();
  const trailerBtn = m => {
    const a = h("a", { class: "btn small", href: "#", target: "_blank", rel: "noopener", hidden: true }, withIcon0(playIcon(), "Trailer"));
    const show = k => { if (k) { a.href = "https://www.youtube.com/watch?v=" + k; a.hidden = false; } };
    if (trailers.has(m.tmdbId)) show(trailers.get(m.tmdbId));
    else if (m.tmdbId) enqueue(() => tmdb("/movie/" + m.tmdbId + "/videos")).then(d => {
      const v = d && (d.results || []).find(x => x.site === "YouTube" && x.type === "Trailer" && /^[\w-]{6,20}$/.test(x.key));
      trailers.set(m.tmdbId, v ? v.key : ""); show(v && v.key);
    });
    return a;
  };
  const card = m => h("div", { class: "toncard" },
    m.posterPath ? h("img", { class: "tonposter", src: IMG + "w185" + m.posterPath, alt: "", loading: "lazy" }) : h("div", { class: "tonposter" }),
    h("div", { class: "toninfo" },
      h("a", { class: "tontitle", href: "#m/" + m.tmdbId, onclick: () => ed.close() }, m.title),
      h("div", { class: "meta", text: [m.year || null, m.cert || null, fmtRun(m.runtime) || null].filter(Boolean).join(" · ") }),
      h("div", { class: "chips" }, [...new Set((m.services || []).map(canon))].filter(s => mine.has(s)).map(s => h("span", { class: "chip mine" }, "✓ " + s)), (m.genres || []).map(g => h("span", { class: "chip" }, g)))),
    h("div", { class: "tonacts" }, trailerBtn(m), h("a", { class: "btn small", href: "#m/" + m.tmdbId, onclick: () => ed.close() }, "Open")));
  function draw() {
    fill(lenSeg, [[90, "90 mins or less"], [120, "2 hours or less"], [0, "Any length"]].map(([v, l]) => h("button", { type: "button", "aria-pressed": String(f.len === v), onclick: () => { f.len = v; off = 0; save(); draw(); } }, l)));
    fill(rtBox, RATINGS.map(([v, l]) => h("button", { type: "button", class: "chip", "aria-pressed": String(f.rt.includes(v)), onclick: () => { f.rt = f.rt.includes(v) ? f.rt.filter(x => x !== v) : [...f.rt, v]; off = 0; save(); draw(); } }, l)));
    const gs = [...new Set(base().flatMap(m => m.genres || []))].sort();
    if (f.genre && !gs.includes(f.genre)) f.genre = "";
    fill(genreSel, [h("option", { value: "", text: "Any genre" }), ...gs.map(g => h("option", { value: g, text: g }))]); genreSel.value = f.genre;
    const all = base(), p = pool(), n = Math.min(5, p.length);
    if (!state.myServices.length) { info.textContent = "Choose your streaming services under My services first. Picks come from your watchlist movies that stream on them."; fill(list); return; }
    if (!all.length) { info.textContent = "None of the movies on your watchlist are streaming on your services right now."; fill(list); return; }
    const missing = f.rt.length && all.some(m => m.cert === undefined);
    info.textContent = !p.length ? (missing ? "Checking age ratings…" : "Nothing on your watchlist fits. Try a longer length or fewer filters.") : p.length + (p.length === 1 ? " match. Showing " : " matches. Showing ") + n + ".";
    fill(list, Array.from({ length: n }, (_, k) => card(p[(off + k) % p.length])));
    if (missing) loadCerts(all);
  }
  /* age ratings are not saved with older movies yet, so fetch the missing ones once and keep them */
  async function loadCerts(all) {
    if (certBusy) return; certBusy = true;
    for (const m of all.filter(x => x.cert === undefined).slice(0, 40)) {
      if (!ed.open) break;
      const d = await enqueue(() => tmdb("/movie/" + m.tmdbId, { append_to_response: "release_dates" }));
      if (d) { m.cert = certification(d); patchMovie(m.id, { cert: m.cert }); }
    }
    certBusy = false; if (ed.open) draw();
  }
  draw();
  ed.append(h("div", { class: "tondlg" },
    h("div", { class: "svc-head" }, h("h2", { text: "Watch tonight" }), h("button", { class: "btn svcx", type: "button", "aria-label": "Close", onclick: () => ed.close() }, "✕")),
    h("div", { class: "field" }, h("label", { text: "Length" }), lenSeg),
    h("div", { class: "field" }, h("label", { text: "Age rating (choose any)" }), rtBox),
    h("div", { class: "field" }, h("label", { for: "ton-genre", text: "Genre" }), genreSel),
    info, list,
    h("div", { class: "row", style: "justify-content:space-between;align-items:center" },
      h("button", { class: "btn", type: "button", onclick: () => { off += 5; draw(); } }, "Shuffle"),
      h("span", { class: "msg", style: "font-size:.8rem", text: "Only movies on your watchlist that stream on your services now" }))));
  ed.classList.add("svcmodal"); ed.addEventListener("close", () => ed.classList.remove("svcmodal"), { once: true });
  ed.showModal();
}
const sortedLists = () => state.lists.slice().sort((x, y) => x.name.localeCompare(y.name, undefined, { sensitivity: "base" }));
function openListPicker(o) {
  if (!requireAuth("make lists")) return;
  const ed = $("#editor"); ed.replaceChildren();
  const sel = new Set(o.local && o.local.lists || []);
  const box = h("div", { class: "checks" });
  const draw = () => fill(box, state.lists.length ? sortedLists().map(l => h("label", { class: "toggle" }, h("input", { type: "checkbox", checked: sel.has(l.id), onchange: e => { if (e.target.checked) sel.add(l.id); else sel.delete(l.id); } }), l.name))
    : h("p", { class: "msg", text: "You don't have any lists yet. Create one below." }));
  draw();
  const nn = h("input", { type: "text", id: "pl-new", placeholder: "New list name", maxlength: "40", autocomplete: "off" });
  const add = () => {
    const v = nn.value.trim(); if (!v) return;
    let l = state.lists.find(x => x.name.toLowerCase() === v.toLowerCase());
    if (!l) { l = { id: newListId(), name: v }; state.lists = [...state.lists, l]; saveSettings({ lists: state.lists }); update(); }
    sel.add(l.id); nn.value = ""; draw();
  };
  nn.addEventListener("keydown", e => { if (e.key === "Enter") { e.preventDefault(); add(); } });
  ed.append(h("form", { class: "ed", onsubmit: async e => {
    e.preventDefault(); ed.close();
    const ids = [...sel];
    if (o.local) { await patchMovie(o.local.id, { lists: ids }); return; }
    if (!ids.length) return;
    try { await createMovie(await tmdbDetails(o.tmdbId), { lists: ids }); toast("Added " + o.title + " to your watchlist and " + ids.length + (ids.length === 1 ? " list." : " lists.")); }
    catch (err) { toast("Couldn't add that movie. Try again."); }
  } }, h("h2", { text: o.local ? "Lists for " + o.title : "Add " + o.title + " to a list" }),
    o.local ? null : h("p", { class: "msg", text: "The movie is added to your watchlist too." }),
    box, h("div", { class: "row" }, h("div", { class: "field", style: "flex:1 1 180px" }, h("label", { for: "pl-new", text: "Create a list" }), nn), h("button", { class: "btn", type: "button", style: "align-self:flex-end", onclick: add }, "Add list")),
    h("div", { class: "row", style: "justify-content:flex-end" }, o.local ? removeBtn(o.local, ed) : null, h("button", { class: "btn", type: "button", onclick: () => ed.close() }, "Cancel"), h("button", { class: "btn primary", type: "submit" }, "Save"))));
  ed.showModal();
}
/* takes a film off the watchlist; one you have watched stays on record as watched */
async function removeFromWl(m) { if (m.watched) await patchMovie(m.id, { wl: false, lists: [], newOn: [] }); else await deleteDoc(movieDoc(m.id)); }
const addLocalBtn = (m, small) => h("button", { class: "btn" + (small ? " small" : ""), type: "button", onclick: async () => {
  const dest = await chooseDestination(m.title); if (!dest) return;
  try { await patchMovie(m.id, { wl: true, lists: dest, added: Date.now(), newOn: [] }); toast("Added " + m.title + destNote(dest)); } catch (e) { toast("Couldn't add that movie."); }
} }, "+ Watchlist");
/* takes a film off the watchlist altogether */
function removeBtn(m, ed) {
  const b = h("button", { class: "btn danger", type: "button", style: "margin-right:auto", onclick: async () => {
    ed.close();
    try { await removeFromWl(m); toast("Removed " + m.title + " from your watchlist."); } catch (e) { toast("Couldn't remove it."); }
  } }, "Remove from watchlist");
  return b;
}

/* ---------- asking where a new film should go (only when you have custom lists) ---------- */
const destNote = ids => { const l = ids.map(id => state.lists.find(x => x.id === id)).filter(Boolean); return l.length ? " to " + l.map(x => x.name).join(", ") : ""; };
/** Resolves to an array of list ids ([] means the main list only), or null if cancelled. */
function chooseDestination(title) {
  if (!state.lists.length) return Promise.resolve([]);
  return new Promise(resolve => {
    const ed = $("#editor"); ed.replaceChildren();
    let done = false;
    const sel = new Set(state.lists.some(l => l.id === prefs.list) ? [prefs.list] : []);
    const box = h("div", { class: "checks" });
    const draw = () => fill(box, sortedLists().map(l => h("label", { class: "toggle" }, h("input", { type: "checkbox", checked: sel.has(l.id), onchange: e => { if (e.target.checked) sel.add(l.id); else sel.delete(l.id); } }), l.name)));
    draw();
    const nn = h("input", { type: "text", id: "dest-new", placeholder: "New list name", maxlength: "40", autocomplete: "off" });
    const add = () => {
      const v = nn.value.trim(); if (!v) return;
      let l = state.lists.find(x => x.name.toLowerCase() === v.toLowerCase());
      if (!l) { l = { id: newListId(), name: v }; state.lists = [...state.lists, l]; saveSettings({ lists: state.lists }); update(); }
      sel.add(l.id); nn.value = ""; draw();
    };
    nn.addEventListener("keydown", e => { if (e.key === "Enter") { e.preventDefault(); add(); } });
    ed.append(h("form", { class: "ed", onsubmit: e => { e.preventDefault(); add(); done = true; ed.close(); resolve([...sel]); } },
      h("h2", { text: "Add " + title + " to your watchlist" }), h("p", { class: "msg", text: "Optionally file it under one or more lists too." }), box,
      h("div", { class: "row" }, h("div", { class: "field", style: "flex:1 1 180px" }, h("label", { for: "dest-new", text: "Create a list" }), nn), h("button", { class: "btn", type: "button", style: "align-self:flex-end", onclick: add }, "Add list")),
      h("div", { class: "row", style: "justify-content:flex-end" }, h("button", { class: "btn", type: "button", onclick: () => ed.close() }, "Cancel"), h("button", { class: "btn primary", type: "submit" }, "Add to watchlist"))));
    ed.addEventListener("close", () => { if (!done) resolve(null); }, { once: true });
    ed.showModal();
  });
}

/* ---------- add / edit ---------- */
function openEditor(m) {
  const d = m ? Object.assign({}, m) : { title: "", year: "", director: "", runtime: "", genres: [], synopsis: "", services: [], rentBuy: false, notes: "", checked: "", posterPath: "", tmdbId: 0 };
  const sel = new Set(d.services || []);
  const ed = $("#editor"); ed.replaceChildren();
  const f = {};
  const inp = (id, label, type, val, extra) => { f[id] = h("input", Object.assign({ type, id: "ed-" + id, value: val == null ? "" : val }, extra || {})); return h("div", { class: "field" }, h("label", { for: "ed-" + id, text: label }), f[id]); };
  const chips = h("div", { class: "chips" }, SERVICES.map(s => h("button", { class: "chip", type: "button", "aria-pressed": String(sel.has(s)), text: s, onclick: e => {
    if (sel.has(s)) sel.delete(s); else sel.add(s); e.currentTarget.setAttribute("aria-pressed", String(sel.has(s))); } })));
  const rent = h("input", { type: "checkbox", id: "ed-rent", checked: d.rentBuy });
  f.synopsis = h("textarea", { id: "ed-synopsis" }); f.synopsis.value = d.synopsis || "";
  f.notes = h("textarea", { id: "ed-notes", placeholder: "Who recommended it, why you want to see it" }); f.notes.value = d.notes || "";
  const msg = h("p", { class: "msg", "aria-live": "polite" });
  const results = h("ul", { class: "results", hidden: true });
  const extra = {};
  const pick = async id => {
    msg.textContent = "Loading details…"; results.hidden = true;
    try {
      const r = await tmdbDetails(id);
      f.title.value = r.title; f.year.value = r.year || ""; f.director.value = r.director; f.runtime.value = r.runtime || "";
      f.genres.value = r.genres.join(", "); f.synopsis.value = r.synopsis;
      sel.clear(); r.services.forEach(s => sel.add(s)); chips.querySelectorAll("button").forEach(b => b.setAttribute("aria-pressed", String(sel.has(b.textContent))));
      rent.checked = r.rentBuy; Object.assign(extra, { tmdbId: r.tmdbId, posterPath: r.posterPath, lang: r.lang, checked: today() });
      msg.textContent = r.services.length ? "On " + r.services.join(", ") + " in " + state.region + ". Review, then save." : "Details filled in. No streaming service found in " + state.region + ".";
    } catch (e) { msg.textContent = "Couldn't load details. Try again or fill them in by hand."; }
  };
  const searchBtn = h("button", { class: "btn", type: "button" }, "Search movies");
  searchBtn.onclick = async () => {
    const t = f.title.value.trim(); if (!t) { msg.textContent = "Type a title first."; f.title.focus(); return; }
    searchBtn.disabled = true; msg.textContent = "Searching…";
    try {
      const s = await tmdb("/search/movie", { query: t, year: f.year.value.trim() });
      const rs = (s.results || []).slice(0, 6);
      msg.textContent = rs.length ? "Pick the right movie." : "No matches. Try fewer words, or fill the details in by hand.";
      results.replaceChildren(...rs.map(r => h("li", {}, h("button", { type: "button", onclick: () => pick(r.id) },
        r.poster_path ? h("img", { src: IMG + "w92" + r.poster_path, alt: "" }) : h("span", { class: "nopic" }),
        h("span", {}, h("b", { text: r.title }), h("small", { text: [(r.release_date || "").slice(0, 4), r.overview || ""].filter(Boolean).join(" · ") }))))));
      results.hidden = !rs.length;
    } catch (e) { msg.textContent = "Search failed. Check your TMDB key in config.js."; }
    finally { searchBtn.disabled = false; }
  };
  const form = h("form", { class: "ed", onsubmit: async e => {
    e.preventDefault();
    const title = f.title.value.trim(); if (!title) { msg.textContent = "A title is required."; f.title.focus(); return; }
    const id = m ? m.id : "m" + Date.now().toString(36) + Math.random().toString(36).slice(2, 5);
    const out = { title, year: parseInt(f.year.value, 10) || 0, director: f.director.value.trim(), runtime: parseInt(f.runtime.value, 10) || 0,
      genres: f.genres.value.split(",").map(s => s.trim()).filter(Boolean).slice(0, 5), synopsis: f.synopsis.value.trim(), notes: f.notes.value.trim(),
      services: SERVICES.filter(s => sel.has(s)), rentBuy: rent.checked, checked: extra.checked || d.checked || "",
      posterPath: extra.posterPath != null ? extra.posterPath : d.posterPath || "", tmdbId: extra.tmdbId || d.tmdbId || 0, lang: extra.lang || d.lang || "" };
    if (!m) Object.assign(out, { watched: "", rating: 0, added: Date.now(), wl: true });
    ed.close(); await patchMovie(id, out);
  } },
    h("h2", { text: m ? "Edit movie" : "Add a movie" }),
    h("div", { class: "two" }, inp("title", "Title", "text", d.title, { required: true, autocomplete: "off" }), inp("year", "Year (narrows the search)", "number", d.year || "", { min: 1888, max: 2100 })),
    TMDB_API_KEY ? h("div", { class: "row" }, searchBtn) : h("p", { class: "msg", text: "Add a TMDB key in config.js to search for movies, posters and streaming services." }),
    msg, results,
    h("div", { class: "two" }, inp("director", "Director", "text", d.director), inp("runtime", "Runtime in minutes", "number", d.runtime || "", { min: 1, max: 600 })),
    inp("genres", "Genres, separated by commas", "text", (d.genres || []).join(", ")),
    h("div", { class: "field" }, h("label", { for: "ed-synopsis", text: "Synopsis" }), f.synopsis),
    h("div", { class: "field" }, h("span", { class: "lab", text: "Streaming on" }), chips, h("label", { class: "toggle", for: "ed-rent" }, rent, "Also available to rent or buy")),
    h("div", { class: "field" }, h("label", { for: "ed-notes", text: "Your note" }), f.notes),
    h("div", { class: "row", style: "justify-content:flex-end" }, h("button", { class: "btn", type: "button", onclick: () => ed.close() }, "Cancel"), h("button", { class: "btn primary", type: "submit" }, m ? "Save changes" : "Add to list")));
  ed.append(form);
  ed.showModal();
  f.title.focus();
}

/* ---------- start ---------- */
if (!configured) { showGate(); }
else {
  const app = initializeApp(firebaseConfig);
  auth = getAuth(app); db = getFirestore(app);
  showGate("Loading…");
  onAuthStateChanged(auth, user => {
    if (user) { uid = user.uid; disc.started = false; disc.person = null; build(); startSync(); }
    else {
      stopSync(); uid = null;
      const g = loadGuest(); state.region = g.region || "US"; state.myServices = Array.isArray(g.myServices) ? g.myServices : []; state.lists = []; got.settings = true;
      disc.providers = null; disc.started = false; disc.person = null; home.key = "";
      build();
    }
  });
}

/* ---------- hover popover: more detail when the pointer rests on a card ---------- */
const pop = { el: null, open: 0, close: 0, anchor: null, token: 0 };
const popOK = () => matchMedia("(hover: hover) and (pointer: fine)").matches && !($("#editor") && $("#editor").open);
function closePop() {
  clearTimeout(pop.open); clearTimeout(pop.close); pop.anchor = null; pop.token++;
  if (pop.el) { pop.el.hidden = true; pop.el.replaceChildren(); }
}
function popPlace() {
  const p = pop.el, a = pop.anchor; if (!p || !a || !a.isConnected) return;
  const r = a.getBoundingClientRect(), w = Math.min(340, innerWidth - 16), ph = p.offsetHeight;
  const left = Math.max(8, Math.min(r.left + r.width / 2 - w / 2, innerWidth - w - 8));
  const top = Math.max(8, Math.min(r.top + r.height / 2 - ph / 2, innerHeight - ph - 8));
  p.style.width = w + "px"; p.style.left = left + "px"; p.style.top = top + "px";
}
function popBody(d) {
  const id = d.id, title = d.title, local = state.movies.find(m => m.tmdbId === id), watched = !!(local && local.watched);
  const it = { id, title };
  const year = (d.release_date || "").slice(0, 4);
  const meta = [year || null, certification(d) || null, fmtRun(d.runtime) || null, langName(d.original_language) || null].filter(Boolean).join(" · ");
  const crew = (d.credits && d.credits.crew) || [], cast = ((d.credits && d.credits.cast) || []).slice(0, 3).map(c => c.name);
  const dir = [...new Set(crew.filter(c => c.job === "Director").map(c => c.name))].slice(0, 2);
  const credit = [dir.length ? "Directed by " + dir.join(", ") : null, cast.length ? cast.join(", ") : null].filter(Boolean).join(" · ");
  const trailer = ((d.videos && d.videos.results) || []).find(v => v.site === "YouTube" && v.type === "Trailer" && /^[\w-]{6,20}$/.test(v.key));
  const svcAll = providersFrom(d).services, svc = svcAll.filter(showSvc);
  const act = fn => () => { closePop(); fn(); };
  const acts = h("div", { class: "pactions" },
    local && local.wl ? onListBtn(local, id, title, closePop) : h("button", { class: "btn small", type: "button", onclick: act(() => addFromDiscover(it)) }, "+ Watchlist"),
    watched ? watchedBtn(local, false, closePop) : markBtn(true, act(() => markWatchedFromDiscover(it, 0))),
    !(local && (local.wl || local.watched)) ? h("button", { class: "btn small skipbtn" + (local && local.skip ? " on" : ""), type: "button", title: local && local.skip ? "Not interested. Click to undo." : "Not interested", "aria-label": "Not interested", onclick: act(() => setSkip(id, !(local && local.skip), redrawBrowse)) }, eyeOff()) : null,
    trailer ? h("a", { class: "btn small", href: "https://www.youtube.com/watch?v=" + trailer.key, target: "_blank", rel: "noopener", title: "Watch trailer", "aria-label": "Watch trailer" }, "▶") : null,
    null);
  const art = d.backdrop_path ? h("img", { class: "pback", src: IMG + "w780" + d.backdrop_path, alt: "" }) : d.poster_path ? h("img", { class: "pback", src: IMG + "w342" + d.poster_path, alt: "" }) : h("div", { class: "pback" });
  return [h("a", { class: "part", href: "#m/" + id, "aria-label": "Open " + title, onclick: () => closePop() }, art, h("span", { class: "ptitle", text: title })),
    h("div", { class: "pbody" }, acts,
      meta ? h("div", { class: "pmeta", text: meta }) : null,
      ratingsRow(id),
      credit ? h("div", { class: "pmeta", text: credit }) : null,
      (d.genres || []).length ? h("div", { class: "chips" }, d.genres.slice(0, 4).map(g => h("a", { class: "chip glink", href: "#g/" + encodeURIComponent(g.name), onclick: () => closePop(), text: g.name }))) : null,
      svc.length ? h("div", { class: "chips" }, svc.map(s => h("span", { class: "chip" + (mineSet().has(s) ? " mine" : "") }, (mineSet().has(s) ? "✓ " : "") + s))) : svcAll.length ? null : h("div", { class: "pmeta", text: "Not streaming in " + state.region + " right now." }))];
}
async function openPop(a) {
  const id = Number(a.dataset.tmdb); if (!id || !popOK() || !a.isConnected) return;
  if (!pop.el) {
    pop.el = h("div", { class: "popover", hidden: true });
    pop.el.addEventListener("mouseenter", () => clearTimeout(pop.close));
    pop.el.addEventListener("mouseleave", () => schedClose());
    document.body.append(pop.el);
  }
  const t = ++pop.token; pop.anchor = a;
  let d = detailCache.get(id);
  if (!d) {
    try { d = await tmdb("/movie/" + id, { append_to_response: "credits,videos,watch/providers,release_dates,recommendations,similar", language: "en-US" }); detailCache.set(id, d); }
    catch (e) { return; }
  }
  if (t !== pop.token || pop.anchor !== a || !a.isConnected) return;
  pop.el.replaceChildren(...popBody(d)); pop.el.hidden = false; popPlace();
}
function schedClose() { clearTimeout(pop.close); pop.close = setTimeout(closePop, 140); }
document.addEventListener("mouseover", e => {
  if (!(e.target instanceof Element)) return;
  if (pop.el && pop.el.contains(e.target)) { clearTimeout(pop.close); return; }
  const th = e.target.closest(".plink"), a = th && th.closest("[data-tmdb]"); // only the poster opens it
  if (!a) { clearTimeout(pop.open); if (pop.anchor) schedClose(); return; }
  clearTimeout(pop.close);
  if (a === pop.anchor) return;
  clearTimeout(pop.open); if (pop.anchor) closePop();
  if (!popOK()) return;
  pop.open = setTimeout(() => openPop(a), 400);
});
document.addEventListener("mouseout", e => { if (!pop.anchor && !pop.open) return; if (e.relatedTarget == null) { clearTimeout(pop.open); schedClose(); } });
document.addEventListener("focusin", e => { const a = e.target instanceof Element && e.target.closest("[data-tmdb]"); if (a && a !== pop.anchor && !(pop.el && pop.el.contains(e.target))) { clearTimeout(pop.open); pop.open = setTimeout(() => openPop(a), 250); } });
document.addEventListener("keydown", e => { if (e.key === "Escape") closePop(); });
window.addEventListener("scroll", () => { if (pop.anchor || pop.open) closePop(); }, true);
window.addEventListener("hashchange", closePop);
