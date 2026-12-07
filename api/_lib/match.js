// Decide whether a provider's place is the same as the Google place.
// Uses name similarity plus distance, so "Café de Flore" matches "Cafe De Flore Paris"
// 40 m away, but not a different café with a similar name across town.

const STOP = new Set(["the", "a", "an", "and", "of", "de", "del", "la", "el", "le", "les",
  "los", "las", "y", "et", "&", "restaurant", "restaurante", "cafe", "bar", "hotel"]);

function normalize(name) {
  return String(name || "")
    .normalize("NFD").replace(/[̀-ͯ]/g, "") // strip accents
    .toLowerCase()
    .replace(/[^a-z0-9 ]+/g, " ")
    .split(/\s+/)
    .filter(Boolean);
}

/** 0..1 similarity between two place names. */
function nameSimilarity(a, b) {
  const ta = normalize(a), tb = normalize(b);
  if (!ta.length || !tb.length) return 0;
  if (ta.join(" ") === tb.join(" ")) return 1;
  const sa = new Set(ta.filter((t) => !STOP.has(t)));
  const sb = new Set(tb.filter((t) => !STOP.has(t)));
  const A = sa.size ? sa : new Set(ta), B = sb.size ? sb : new Set(tb);
  let shared = 0;
  for (const t of A) if (B.has(t)) shared++;
  // Overlap coefficient: "Louvre" vs "Musée du Louvre" should match well.
  return shared / Math.min(A.size, B.size);
}

/** Distance in metres between two {lat, lng} points. */
function distanceM(p, q) {
  const R = 6371000, rad = Math.PI / 180;
  const dLat = (q.lat - p.lat) * rad, dLng = (q.lng - p.lng) * rad;
  const h = Math.sin(dLat / 2) ** 2 +
    Math.cos(p.lat * rad) * Math.cos(q.lat * rad) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}

/**
 * Pick the candidate that best matches the target, or null.
 * candidates: [{ name, lat, lng, ... }]. Candidates without coordinates are judged by name only,
 * with a stricter threshold.
 */
function bestMatch(target, candidates, { maxDistanceM = 250 } = {}) {
  let best = null, bestScore = 0;
  for (const c of candidates) {
    const sim = nameSimilarity(target.name, c.name);
    let score;
    if (typeof c.lat === "number" && typeof c.lng === "number") {
      const d = distanceM(target, c);
      if (d > maxDistanceM) continue;
      score = sim - d / (maxDistanceM * 4); // small penalty for distance
      if (sim < 0.5) continue;
    } else {
      if (sim < 0.8) continue;
      score = sim - 0.1;
    }
    if (score > bestScore) { best = c; bestScore = score; }
  }
  return best;
}

module.exports = { nameSimilarity, distanceM, bestMatch };
