// GET /api/ratings?name=...&lat=...&lng=...[&mock=1]
// Looks the place up on every provider that has a key configured and returns their ratings.
//
// Response: {
//   sources: [{ id, name, rating, scale, reviews, url }],   // matched providers only
//   checked: ["yelp", ...],                                  // providers that were asked
//   errors:  { yelp: "message" }                             // providers that failed
// }
//
// Responses are cached on Vercel's CDN for a week (same URL → no provider calls), which keeps
// usage inside the providers' free allowances.

const { providers, mock } = require("./_lib/providers.js");

const CACHE_SECONDS = 7 * 24 * 3600;

module.exports = async function handler(req, res) {
  const q = req.query || Object.fromEntries(new URL(req.url, "http://x").searchParams);
  const name = String(q.name || "").trim().slice(0, 200);
  const lat = parseFloat(q.lat), lng = parseFloat(q.lng);

  if (!name || !Number.isFinite(lat) || !Number.isFinite(lng) ||
      Math.abs(lat) > 90 || Math.abs(lng) > 180) {
    return send(res, 400, { error: "name, lat and lng are required" });
  }
  const place = { name, lat, lng };

  if (q.mock) {
    return send(res, 200, { sources: await mock.lookup(place), checked: ["yelp", "tripadvisor"], errors: {} },
      CACHE_SECONDS);
  }

  // Only answer real lookups for our own pages, so others can't spend the providers' allowances.
  if (!fromOurSite(req)) return send(res, 403, { error: "not allowed" });

  const active = providers.filter((p) => p.enabled());
  const results = await Promise.allSettled(active.map((p) => p.lookup(place)));

  const sources = [], errors = {};
  results.forEach((r, i) => {
    if (r.status === "fulfilled") { if (r.value && r.value.rating != null) sources.push(r.value); }
    else {
      errors[active[i].id] = String(r.reason?.message || r.reason).slice(0, 300);
      console.error(`ratings: ${active[i].id} failed for "${name}":`, r.reason);
    }
  });

  // Don't cache on the CDN when a provider failed, so a temporary error isn't remembered.
  const cache = Object.keys(errors).length ? 0 : CACHE_SECONDS;
  send(res, 200, { sources, checked: active.map((p) => p.id), errors }, cache);
};

// Allowed: any *.vercel.app page of this project, plus hosts listed in ALLOWED_HOSTS
// (comma-separated, e.g. a custom domain). Browsers always send Referer/Origin for fetch().
function fromOurSite(req) {
  const h = req.headers || {};
  const src = h.origin || h.referer || "";
  let host;
  try { host = new URL(src).hostname; } catch { return false; }
  const extra = (process.env.ALLOWED_HOSTS || "").split(",").map((s) => s.trim()).filter(Boolean);
  return (host.startsWith("metamaps") && host.endsWith(".vercel.app")) || extra.includes(host);
}

function send(res, status, body, cacheSeconds = 0) {
  res.statusCode = status;
  res.setHeader("Content-Type", "application/json; charset=utf-8");
  res.setHeader("Cache-Control", cacheSeconds
    ? `public, s-maxage=${cacheSeconds}, stale-while-revalidate=86400`
    : "no-store");
  res.end(JSON.stringify(body));
}
