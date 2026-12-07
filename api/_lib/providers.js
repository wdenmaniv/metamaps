// Review providers. Each one is switched on by setting its key in Vercel →
// Project → Settings → Environment Variables. Without a key, the provider is skipped.
//
// Every provider returns { id, name, rating, scale, reviews, url } or null (no match).

const { bestMatch } = require("./match.js");

const TIMEOUT_MS = 6000;

async function getJson(url, headers = {}) {
  const res = await fetch(url, { headers, signal: AbortSignal.timeout(TIMEOUT_MS) });
  if (!res.ok) {
    const body = await res.text().catch(() => "");
    const err = new Error(`${new URL(url).host} ${res.status}: ${body.slice(0, 200)}`);
    err.status = res.status;
    throw err;
  }
  return res.json();
}

// ---------- Yelp (Yelp Places API, formerly Fusion) ----------
// Docs: https://docs.developer.yelp.com/reference/v3_business_search
// Display rules: show the Yelp logo, link to the Yelp page, and the review count with the stars.
const yelp = {
  id: "yelp",
  name: "Yelp",
  enabled: () => Boolean(process.env.YELP_API_KEY),
  async lookup(place) {
    const q = new URLSearchParams({
      term: place.name,
      latitude: String(place.lat),
      longitude: String(place.lng),
      radius: "300",
      limit: "5",
    });
    const data = await getJson(`https://api.yelp.com/v3/businesses/search?${q}`, {
      Authorization: `Bearer ${process.env.YELP_API_KEY}`,
      Accept: "application/json",
    });
    const candidates = (data.businesses || []).map((b) => ({
      name: b.name,
      lat: b.coordinates?.latitude,
      lng: b.coordinates?.longitude,
      raw: b,
    }));
    const m = bestMatch(place, candidates);
    if (!m) return null;
    return {
      id: "yelp", name: "Yelp", scale: 5,
      rating: num(m.raw.rating),
      reviews: num(m.raw.review_count),
      url: m.raw.url,
    };
  },
};

// ---------- Tripadvisor ----------
// Written against the Content API's location search + details endpoints. Tripadvisor moved
// developers to its "Terra" platform in 2026; if Terra's URLs or field names differ,
// set TRIPADVISOR_API_BASE and adjust the two field mappings below.
// UNTESTED against a live key — verify when the key arrives.
// Display rules: show the Tripadvisor logo and link back to the Tripadvisor page.
const tripadvisor = {
  id: "tripadvisor",
  name: "Tripadvisor",
  enabled: () => Boolean(process.env.TRIPADVISOR_API_KEY),
  async lookup(place) {
    const base = process.env.TRIPADVISOR_API_BASE || "https://api.content.tripadvisor.com/api/v1";
    const key = process.env.TRIPADVISOR_API_KEY;
    const headers = { Accept: "application/json" };
    const sq = new URLSearchParams({
      key,
      searchQuery: place.name,
      latLong: `${place.lat},${place.lng}`,
      radius: "0.3",
      radiusUnit: "km",
      language: "en",
    });
    const search = await getJson(`${base}/location/search?${sq}`, headers);
    const candidates = (search.data || []).map((d) => ({
      name: d.name,
      lat: num(d.latitude),
      lng: num(d.longitude),
      raw: d,
    }));
    const m = bestMatch(place, candidates);
    if (!m) return null;
    const details = await getJson(
      `${base}/location/${encodeURIComponent(m.raw.location_id)}/details?` +
        new URLSearchParams({ key, language: "en" }),
      headers
    );
    return {
      id: "tripadvisor", name: "Tripadvisor", scale: 5,
      rating: num(details.rating),
      reviews: num(details.num_reviews),
      url: details.web_url || "",
    };
  },
};

// ---------- Sample data for ?mock / local testing ----------
const mock = {
  id: "mock",
  enabled: () => false,
  async lookup(place) {
    const h = [...place.name].reduce((s, c) => (s * 31 + c.charCodeAt(0)) >>> 0, 7);
    const out = [];
    if (h % 5 !== 0) out.push({ id: "yelp", name: "Yelp", scale: 5,
      rating: 3 + (h % 5) / 2.5, reviews: 20 + (h % 900),
      url: "https://www.yelp.com/" });
    if (h % 7 !== 0) out.push({ id: "tripadvisor", name: "Tripadvisor", scale: 5,
      rating: 3.5 + (h % 4) / 2.5, reviews: 50 + (h % 2500),
      url: "https://www.tripadvisor.com/" });
    return out.map((s) => ({ ...s, rating: Math.round(s.rating * 2) / 2 }));
  },
};

function num(v) {
  const n = typeof v === "number" ? v : parseFloat(v);
  return Number.isFinite(n) ? n : null;
}

module.exports = { providers: [yelp, tripadvisor], mock };
