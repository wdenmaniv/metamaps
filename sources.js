// Ratings from other review sites (via /api/ratings) and the combined score.
//
// Combined score = average of all reviews across sites: each site's rating (scaled to 5)
// weighted by its number of reviews. Each site's own rating stays visible in the breakdown.

const CACHE_DAYS = 7;
const MAX_PARALLEL = 4;
const MOCK = new URLSearchParams(location.search).has("mock");

export const SOURCE_INFO = {
  google: { name: "Google", color: "#1a73e8" },
  yelp: { name: "Yelp", color: "#d32323" },
  tripadvisor: { name: "Tripadvisor", color: "#00aa6c" },
};

let configured = null; // provider ids the server has keys for (learned from the first reply)
let running = 0;
const queue = [];

/** Resolves to { sources: [...], checked: [...] } for a Google place. Never rejects. */
export async function fetchSources(place) {
  if (configured && configured.length === 0 && !MOCK) return { sources: [], checked: [] };

  const cacheKey = `mm:r:${MOCK ? "mock:" : ""}${place.id}`;
  const cached = readCache(cacheKey);
  if (cached) return cached;

  const loc = latLng(place.location);
  const q = new URLSearchParams({ name: place.name, lat: loc.lat.toFixed(5), lng: loc.lng.toFixed(5) });
  if (MOCK) q.set("mock", "1");

  try {
    const res = await limit(() => fetch(`/api/ratings?${q}`));
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const data = await res.json();
    configured = data.checked || [];
    const result = { sources: data.sources || [], checked: data.checked || [] };
    // Cache only real answers: not errors, and not "no sites switched on yet" (keys may be added later).
    const clean = !data.errors || !Object.keys(data.errors).length;
    if (clean && result.checked.length) writeCache(cacheKey, result);
    return result;
  } catch (err) {
    console.warn("ratings lookup failed", err);
    return { sources: [], checked: [], failed: true };
  }
}

/** Google + other sites → { combined, total, rows } (rows sorted by review count). */
export function combine(place, extra) {
  const rows = [
    { id: "google", name: "Google", rating: place.rating, scale: 5, reviews: place.reviews, url: place.url },
    ...extra.sources,
  ].filter((r) => r.rating != null && r.reviews > 0);

  const total = rows.reduce((s, r) => s + r.reviews, 0);
  const combined = total
    ? rows.reduce((s, r) => s + (r.rating / r.scale) * 5 * r.reviews, 0) / total
    : null;
  rows.sort((a, b) => b.reviews - a.reviews);
  return { combined, total, rows };
}

/** Search links for sites where this place wasn't found (or that aren't switched on). */
export function searchLinks(place, extra) {
  const have = new Set(extra.sources.map((s) => s.id));
  const where = shortAddress(place.address);
  const links = [];
  if (!have.has("yelp")) links.push({
    id: "yelp",
    label: "Find on Yelp",
    url: `https://www.yelp.com/search?${new URLSearchParams({ find_desc: place.name, find_loc: where })}`,
  });
  if (!have.has("tripadvisor")) links.push({
    id: "tripadvisor",
    label: "Find on Tripadvisor",
    url: `https://www.tripadvisor.com/Search?${new URLSearchParams({ q: `${place.name} ${where}`.trim() })}`,
  });
  return links;
}

// ---------- helpers ----------

function latLng(l) {
  return typeof l.lat === "function" ? { lat: l.lat(), lng: l.lng() } : l;
}

// "Carrer Hort, 1, 03570 La Vila Joiosa, Alicante, Spain" → "La Vila Joiosa, Alicante, Spain"
function shortAddress(address = "") {
  const parts = address.split(",").map((s) => s.trim()).filter(Boolean);
  return parts.slice(-3).join(", ").replace(/\b\d{4,6}\s*/g, "");
}

function limit(fn) {
  return new Promise((resolve, reject) => {
    const run = () => {
      running++;
      fn().then(resolve, reject).finally(() => {
        running--;
        queue.shift()?.();
      });
    };
    running < MAX_PARALLEL ? run() : queue.push(run);
  });
}

function readCache(key) {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return null;
    const { t, v } = JSON.parse(raw);
    if (Date.now() - t > CACHE_DAYS * 864e5) { localStorage.removeItem(key); return null; }
    return v;
  } catch { return null; }
}

function writeCache(key, v) {
  try { localStorage.setItem(key, JSON.stringify({ t: Date.now(), v })); } catch { /* storage full/blocked */ }
}
