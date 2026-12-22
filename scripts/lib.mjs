// Availability logic shared by the background job. It mirrors the rules in docs/app.js.

export const SERVICES = ["Netflix", "HBO Max", "Prime Video", "Disney+", "Hulu", "Apple TV+", "Paramount+", "Peacock", "Criterion Channel", "MUBI", "Tubi", "YouTube"];
const ALIASES = { "Max": "HBO Max", "HBO Max": "HBO Max", "Disney Plus": "Disney+", "Apple TV Plus": "Apple TV+", "Apple TV": "Apple TV+",
  "Paramount Plus": "Paramount+", "Peacock Premium": "Peacock", "Peacock Premium Plus": "Peacock", "Tubi TV": "Tubi",
  "YouTube Free": "YouTube", "YouTube Premium": "YouTube", "The Criterion Channel": "Criterion Channel" };
export const NEW_DAYS = 14;

/** Add-on versions sold through another store ("MGM+ Amazon Channel", "Apple TV channel"...) are never kept. */
export const isAddon = n => /\b(Amazon|Apple TV|Roku Premium|Roku|Prime Video|YouTube Primetime|YouTube|Hulu)\s+(Premium\s+)?Channels?$/i.test(n) && !/^(The )?Roku Channel$/i.test(n);
export const canon = n => ALIASES[n] || (n.startsWith("Amazon Prime Video") ? "Prime Video" : n.startsWith("Netflix") ? "Netflix" : n.startsWith("Peacock") ? "Peacock" : n.startsWith("Paramount") ? "Paramount+" : n);

/** Streaming services (subscription, free and ad-supported) for one country, from a TMDB movie response. */
export function providersFrom(d, region) {
  const r = ((d["watch/providers"] && d["watch/providers"].results) || {})[region] || {};
  const names = [...(r.flatrate || []), ...(r.free || []), ...(r.ads || [])].filter(p => !isAddon(p.provider_name)).map(p => canon(p.provider_name));
  return { services: [...new Set(names)], rentBuy: !!((r.rent && r.rent.length) || (r.buy && r.buy.length)) };
}

/** Current, still-valid "New on" entries as [service, date] pairs. */
export function newOnList(m, nowMs = Date.now()) {
  return (m.newOn || []).map(x => String(x).split("|"))
    .filter(([sv, d]) => (m.services || []).includes(sv) && d && nowMs - new Date(d + "T00:00:00").getTime() < NEW_DAYS * 864e5);
}

/** The fields to save after a re-check. A film's first check, or the first check in a new country, never tags anything. */
export function availPatch(m, r, region, today, nowMs = Date.now()) {
  const keep = newOnList(m, nowMs).map(([sv, d]) => sv + "|" + d), have = new Set(keep.map(x => x.split("|")[0]));
  if (m.checked && m.region === region) for (const sv of r.services) if (!(m.services || []).includes(sv) && !have.has(sv)) keep.push(sv + "|" + today);
  return { services: r.services, rentBuy: r.rentBuy, checked: today, region, newOn: keep };
}

/** Films still to watch that were not checked today, or were checked for another country. */
export function isDue(m, region, today) {
  return (m.wl === undefined ? !m.watched : !!m.wl) && !!m.tmdbId && (!m.checked || m.region !== region || m.checked < today);
}
