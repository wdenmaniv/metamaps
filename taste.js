// Saved places and the per-category taste "thesis" built from them.
//
// Model:
//  - Each saved place records its category and its traits at the time you saved it, plus the
//    traits you said you LIKED about it (strong evidence). "Not for me" records the traits you
//    said put you off.
//  - A category's thesis = weighted evidence per trait, from that category's reactions only.
//    Liking a bar never changes what's recommended for bookstores…
//  - …except for traits proven across categories: a trait you've liked in 2+ categories becomes
//    a light-weight global preference (e.g. "quiet" everywhere).
//
// Stored on this device (localStorage). Only Google place IDs and our own derived trait ids are
// stored — no Google names, ratings or reviews (their terms limit storing those).

import { categoryOf, traitsOf, traitLabel, CATEGORY_LABELS } from "./traits.js";

const KEY = "mm:taste:v1";

const W = {
  saved: 1,          // each trait of a saved place
  been: 0.5,         // extra for places you've actually been to
  liked: 3,          // a trait you said you liked
  dismissed: -1,     // each trait of a "not for me" place
  disliked: -3,      // a trait you said put you off
  globalFactor: 0.3, // weight of cross-category preferences
};

let data = load();
const listeners = new Set();

function load() {
  try {
    const d = JSON.parse(localStorage.getItem(KEY));
    if (d && d.v === 1) return d;
  } catch { /* ignore */ }
  return { v: 1, reactions: {} };
}
function persist() {
  try { localStorage.setItem(KEY, JSON.stringify(data)); } catch { /* storage full/blocked */ }
  listeners.forEach((fn) => fn());
}

export function onChange(fn) { listeners.add(fn); }

// ---------- reactions ----------

/** reaction: { kind: "saved"|"dismissed", status?: "want"|"been", picked: [traitIds], note } */
export function react(place, reaction) {
  data.reactions[place.id] = {
    kind: reaction.kind,
    status: reaction.status || "want",
    category: categoryOf(place),
    traits: traitsOf(place),
    picked: reaction.picked || [],
    note: (reaction.note || "").slice(0, 500),
    at: Date.now(),
  };
  persist();
}

export function forget(placeId) {
  delete data.reactions[placeId];
  persist();
}

export function reactionFor(placeId) { return data.reactions[placeId] || null; }

export function savedPlaces() {
  return Object.entries(data.reactions)
    .filter(([, r]) => r.kind === "saved")
    .map(([id, r]) => ({ id, ...r }))
    .sort((a, b) => b.at - a.at);
}

// ---------- theses ----------

function categoryWeights(category) {
  const w = {}, add = (t, v) => (w[t] = (w[t] || 0) + v);
  const support = {}, picked = {}; // how many places show a trait; how often it was explicitly picked
  let n = 0;
  for (const r of Object.values(data.reactions)) {
    if (r.category !== category) continue;
    n++;
    if (r.kind === "saved") {
      const base = W.saved + (r.status === "been" ? W.been : 0);
      r.traits.forEach((t) => { add(t, base); support[t] = (support[t] || 0) + 1; });
      r.picked.forEach((t) => { add(t, W.liked); picked[t] = (picked[t] || 0) + 1; });
    } else {
      r.traits.forEach((t) => { add(t, W.dismissed); support[t] = (support[t] || 0) - 1; });
      r.picked.forEach((t) => { add(t, W.disliked); picked[t] = (picked[t] || 0) - 1; });
    }
  }
  // Average per reaction so 10 saves don't drown out 1 strong signal elsewhere.
  if (n) for (const t in w) w[t] /= n;
  return { weights: w, count: n, support, picked };
}

/** Traits liked (picked) in at least two different categories. */
function globalWeights() {
  const cats = {};
  for (const r of Object.values(data.reactions)) {
    if (r.kind !== "saved") continue;
    for (const t of r.picked) {
      if (t.startsWith("type:")) continue; // place kinds never transfer
      (cats[t] ||= new Set()).add(r.category);
    }
  }
  const g = {};
  for (const [t, set] of Object.entries(cats)) if (set.size >= 2) g[t] = W.liked * W.globalFactor;
  return g;
}

/** Human-readable thesis for one category. */
export function thesis(category) {
  const { weights, count, support, picked } = categoryWeights(category);
  // Only state a preference you told us (picked) or that shows up in 2+ of your places;
  // one place's incidental features aren't a taste yet. (Scoring still uses all evidence.)
  const confident = ([t, v]) => (v > 0 ? (picked[t] || 0) > 0 || (support[t] || 0) >= 2
                                       : (picked[t] || 0) < 0 || (support[t] || 0) <= -2);
  const sorted = Object.entries(weights).filter(confident).sort((a, b) => b[1] - a[1]);
  return {
    category,
    label: CATEGORY_LABELS[category] || category,
    count,
    likes: sorted.filter(([, v]) => v >= 0.75).slice(0, 6).map(([t, v]) => ({ id: t, label: traitLabel(t), weight: v })),
    avoids: sorted.filter(([, v]) => v <= -0.75).reverse().slice(0, 4).map(([t, v]) => ({ id: t, label: traitLabel(t), weight: v })),
  };
}

export function allTheses() {
  const cats = new Set(Object.values(data.reactions).map((r) => r.category));
  const general = Object.keys(globalWeights()).map((t) => ({ id: t, label: traitLabel(t) }));
  return { categories: [...cats].map(thesis).filter((t) => t.likes.length || t.avoids.length), general };
}

/**
 * Score places against their own category's thesis (+ global preferences).
 * Returns Map(placeId → { score, reasons: [labels], known: bool }).
 */
export function scorePlaces(places) {
  const cache = {}, global = globalWeights();
  const out = new Map();
  for (const p of places) {
    const cat = categoryOf(p);
    const { weights, count } = (cache[cat] ||= categoryWeights(cat));
    const traits = traitsOf(p);
    let score = 0;
    const contrib = [];
    for (const t of traits) {
      const v = (weights[t] || 0) + (global[t] || 0);
      if (v) { score += v; contrib.push([t, v]); }
    }
    score /= Math.sqrt(Math.max(traits.length, 1)); // don't favour places just for having many attributes
    const r = reactionFor(p.id);
    if (r?.kind === "dismissed") score -= 100;
    contrib.sort((a, b) => b[1] - a[1]);
    out.set(p.id, {
      score,
      reasons: contrib.filter(([, v]) => v > 0).slice(0, 3).map(([t]) => traitLabel(t, p)),
      known: count > 0 || Object.keys(global).length > 0,
    });
  }
  return out;
}
