// MetaMaps — find places in the visible map area and rank them by review count.
//
// Search flow (one Places request per search):
//   1. "X in Y" / "X near Y"  → geocode Y, move the map there, then search X.
//   2. Anything else          → Text Search for the query restricted to the visible map.
//      If that finds nothing, try the query as a place name (geocode), move there and
//      search "top sights".
//
// Add ?mock to the URL to use generated sample places instead of calling the Places API
// (map tiles still load). Useful for UI work without spending quota.

import { mockSearch } from "./mock.js";
import { fetchSources, combine, searchLinks, SOURCE_INFO } from "./sources.js";
import { ATTRIBUTE_FIELDS, categoryOf, traitsOf, traitLabel, traitGroup, CATEGORY_LABELS } from "./traits.js";
import * as taste from "./taste.js";

const FALLBACK_CENTER = { lat: 37.7749, lng: -122.4194 }; // San Francisco
const DEFAULT_QUERY = "top sights";
const PAGE_SIZE = 10;
const MAX_RESULTS = 20; // Text Search (New) maximum per request
// Map ID from Google Cloud → Google Maps Platform → Map Management ("MetaMaps", vector).
// Required for advanced markers. Not a secret.
const MAP_ID = "570f0812d63e49e50e40eb33";
const MOCK = new URLSearchParams(location.search).has("mock");
// One search returns everything the list, the combined score and the taste engine need.
// (Atmosphere fields put this in the Text Search "Enterprise + Atmosphere" SKU: 1,000 free/month,
// which the 30/day quota stays under.)
const SEARCH_FIELDS = [
  "id", "displayName", "location", "rating", "userRatingCount", "formattedAddress", "googleMapsURI",
  "primaryType", "primaryTypeDisplayName", "types", "priceLevel",
  "editorialSummary", "reviewSummary", "generativeSummary",
  ...ATTRIBUTE_FIELDS,
];
const knownPlaces = new Map(); // id → normalised place, this session only

const els = {
  app: document.getElementById("app"),
  form: document.getElementById("search-form"),
  input: document.getElementById("search-input"),
  chips: document.getElementById("chips"),
  status: document.getElementById("status"),
  list: document.getElementById("places-list"),
  more: document.getElementById("show-more-btn"),
  redo: document.getElementById("redo-search"),
  locate: document.getElementById("locate-btn"),
  viewToggle: document.getElementById("view-toggle"),
  sortBar: document.getElementById("sort-bar"),
  tastePanel: document.getElementById("taste-panel"),
  sheet: document.getElementById("save-sheet"),
};

const state = {
  query: DEFAULT_QUERY,
  results: [],
  visible: 0,
  markers: [],
  searchId: 0,
  movingProgrammatically: false,
  selectedIndex: -1,
  locationInfo: "not requested",
  mode: "search",   // "search" | "saved"
  sort: "reviews",  // "reviews" | "foryou"
  userActed: false, // the user searched, tapped a category or moved the map
  userDot: null,
};

let map, infoWindow, Place, AdvancedMarkerElement, Geocoder;

// ---------- startup ----------

init().catch((err) => {
  console.error(err);
  setStatus("The map could not load. Check your connection and reload the page.", "error");
});

async function init() {
  // Ask for location right away so the permission prompt appears while the map loads.
  // No timeout: on iOS the timeout can run out while the prompt is still on screen.
  const locationPromise = requestLocation();

  const [{ Map, InfoWindow }, places, markerLib, geocoding] = await Promise.all([
    google.maps.importLibrary("maps"),
    google.maps.importLibrary("places"),
    google.maps.importLibrary("marker"),
    google.maps.importLibrary("geocoding"),
  ]);
  Place = places.Place;
  AdvancedMarkerElement = markerLib.AdvancedMarkerElement;
  Geocoder = geocoding.Geocoder;

  // Use the location if it arrives quickly; otherwise start at the fallback and move later.
  const quick = await Promise.race([locationPromise, wait(8000).then(() => null)]);
  debugLog(`start: ${quick ? "at your location" : "fallback (San Francisco)"}; secure=${window.isSecureContext}; ua=${navigator.userAgent}`);
  map = new Map(document.getElementById("map"), {
    center: quick || FALLBACK_CENTER,
    zoom: 14,
    mapId: MAP_ID,
    clickableIcons: false,
    gestureHandling: "greedy",
    mapTypeControl: false,
    streetViewControl: false,
    fullscreenControl: false,
  });
  infoWindow = new InfoWindow();

  // Show "Search this area" only after the user moves the map themselves.
  map.addListener("dragend", () => { state.userActed = true; showRedo(); });
  map.addListener("zoom_changed", () => {
    if (!state.movingProgrammatically) { state.userActed = true; showRedo(); }
  });

  bindUi();
  await whenIdle();
  if (quick) showUserDot(quick);
  runSearch(DEFAULT_QUERY);

  if (!quick) {
    // Permission granted late (or slow GPS): move there unless the user already started exploring.
    const late = await locationPromise;
    if (late && !state.userActed) goToLocation(late);
  }
}

// Resolves to {lat, lng, accuracy} or null. Never rejects. Records what happened in
// state.locationInfo so problems can be shown on screen.
function requestLocation(timeoutMs = 0) {
  return new Promise((resolve) => {
    if (!window.isSecureContext || !navigator.geolocation) {
      state.locationInfo = "not supported in this browser";
      return resolve(null);
    }
    state.locationInfo = "waiting for permission or GPS…";
    let done = false;
    const finish = (loc, info) => {
      if (done) return;
      done = true;
      state.locationInfo = info;
      debugLog(`location: ${info}`);
      resolve(loc);
    };
    if (timeoutMs) setTimeout(() => finish(null, "timed out"), timeoutMs);
    navigator.geolocation.getCurrentPosition(
      (pos) => finish(
        { lat: pos.coords.latitude, lng: pos.coords.longitude },
        `found ${pos.coords.latitude.toFixed(3)}, ${pos.coords.longitude.toFixed(3)} (±${Math.round(pos.coords.accuracy)} m)`
      ),
      (err) => finish(null, ["", "blocked", "unavailable", "timed out"][err.code] || err.message),
      { maximumAge: 60000 }
    );
  });
}

async function goToLocation(loc) {
  showUserDot(loc);
  state.movingProgrammatically = true;
  map.setCenter(loc);
  if (map.getZoom() < 13) map.setZoom(14);
  await whenIdle();
  state.movingProgrammatically = false;
  runSearch(state.query);
}

function showUserDot(loc) {
  if (!state.userDot) {
    const dot = el("div", "user-dot");
    state.userDot = new AdvancedMarkerElement({ map, content: dot, title: "You are here", zIndex: 1000 });
  }
  state.userDot.position = loc;
}

async function locateMe() {
  els.locate.disabled = true;
  setStatus("Finding your location…", "loading");
  const loc = await requestLocation(20000);
  els.locate.disabled = false;
  if (loc) {
    setView("map");
    return goToLocation(loc);
  }
  const info = state.locationInfo;
  if (info === "blocked") {
    setStatus("Location is blocked for this site. iPhone: Settings → Privacy & Security → " +
      "Location Services → Safari Websites → While Using. Then in Safari tap aA → " +
      "Website Settings → Location → Allow, and reload.", "error");
  } else if (info === "timed out") {
    setStatus("Couldn't get your location in time. If no permission pop-up appeared, " +
      "open this page directly in Safari (not inside another app) and try again.", "error");
  } else {
    setStatus(`Couldn't get your location (${info}).`, "error");
  }
  setView("list"); // on phones, make sure the message is visible
}

// Add ?debug to the URL to see location and search events on screen.
const DEBUG = new URLSearchParams(location.search).has("debug");
function debugLog(msg) {
  if (!DEBUG) return;
  let box = document.getElementById("debug-log");
  if (!box) {
    box = el("pre", "", "");
    box.id = "debug-log";
    document.body.append(box);
  }
  box.textContent += `${new Date().toLocaleTimeString()} ${msg}\n`;
}

const wait = (ms) => new Promise((r) => setTimeout(r, ms));

function bindUi() {
  els.form.addEventListener("submit", (e) => {
    e.preventDefault();
    const q = els.input.value.trim();
    if (!q) return;
    els.input.blur();
    state.userActed = true;
    setActiveChip(null);
    handleQuery(q);
  });

  els.chips.addEventListener("click", (e) => {
    const chip = e.target.closest(".chip");
    if (!chip) return;
    if (chip.dataset.action === "saved") {
      state.userActed = true;
      setActiveChip(chip);
      showSaved();
      return;
    }
    els.input.value = "";
    state.userActed = true;
    setActiveChip(chip);
    runSearch(chip.dataset.query);
  });

  els.more.addEventListener("click", renderNextPage);

  // A save or "not for me" changes the thesis: refresh scores and the sort bar in place
  // (without reordering the list under the user's finger).
  taste.onChange(() => {
    if (state.mode !== "search" || !state.results.length) return;
    state.scores = taste.scorePlaces(state.results);
    renderSortBar([...state.scores.values()].some((s) => s.known));
  });
  els.redo.addEventListener("click", () => runSearch(state.query));
  els.locate.addEventListener("click", locateMe);

  els.viewToggle.addEventListener("click", (e) => {
    const btn = e.target.closest("button[data-view]");
    if (btn) setView(btn.dataset.view);
  });
}

// ---------- search ----------

async function handleQuery(raw) {
  const match = raw.match(/^(.+?)\s+(?:in|near|around)\s+(.+)$/i);
  if (match) {
    const moved = await moveToPlaceName(match[2]);
    if (!moved) return setStatus(`Couldn't find "${match[2]}".`, "error");
    return runSearch(match[1]);
  }

  const found = await runSearch(raw);
  if (found === 0 && !MOCK) {
    // Maybe it was a place name ("Chicago", "Eiffel Tower"): go there instead.
    const moved = await moveToPlaceName(raw);
    if (moved) {
      setActiveChip(els.chips.querySelector(`[data-query="${DEFAULT_QUERY}"]`));
      els.input.value = "";
      runSearch(DEFAULT_QUERY);
    }
  }
}

async function moveToPlaceName(text) {
  if (MOCK) return true;
  try {
    const { results } = await new Geocoder().geocode({ address: text });
    if (!results?.length) return false;
    const g = results[0].geometry;
    state.movingProgrammatically = true;
    if (g.viewport) map.fitBounds(g.viewport);
    else { map.setCenter(g.location); map.setZoom(14); }
    await whenIdle();
    state.movingProgrammatically = false;
    return true;
  } catch (err) {
    state.movingProgrammatically = false;
    console.warn("Geocode failed", err);
    return false;
  }
}

/** Runs one search for the visible map. Returns the number of results, or -1 on error. */
async function runSearch(query) {
  const id = ++state.searchId;
  state.query = query;
  state.mode = "search";
  els.tastePanel.hidden = true;
  hideRedo();
  clearResults();
  setStatus("Searching…", "loading");

  const bounds = map.getBounds();
  debugLog(`search "${query}" centred on ${map.getCenter().toUrlValue(3)}`);
  let places;
  try {
    places = MOCK
      ? await mockSearch(query, bounds.toJSON())
      : (await Place.searchByText({
          textQuery: query,
          fields: SEARCH_FIELDS,
          locationRestriction: bounds,
          maxResultCount: MAX_RESULTS,
        })).places;
  } catch (err) {
    if (id !== state.searchId) return -1;
    console.error("Search failed", err);
    setStatus(describeError(err), "error");
    return -1;
  }
  if (id !== state.searchId) return -1; // a newer search started; drop this one

  state.results = rank(places || []);
  if (!state.results.length) {
    setStatus(`No results for "${query}" in this area. Try zooming out or another search.`, "empty");
    return 0;
  }
  showResults();
  return state.results.length;
}

function rank(places) {
  const seen = new Set();
  return places
    .filter((p) => p.id && !seen.has(p.id) && seen.add(p.id))
    .map(normalisePlace)
    .sort((a, b) =>
      b.reviews - a.reviews ||
      (b.rating ?? 0) - (a.rating ?? 0) ||
      a.name.localeCompare(b.name)
    );
}

function normalisePlace(p) {
  const place = {
    id: p.id,
    name: p.displayName || "Unnamed place",
    location: p.location,
    rating: typeof p.rating === "number" ? p.rating : null,
    reviews: typeof p.userRatingCount === "number" ? p.userRatingCount : 0,
    address: p.formattedAddress || "",
    url: p.googleMapsURI || "",
    type: p.primaryType || null,
    typeName: p.primaryTypeDisplayName || null,
    types: Array.isArray(p.types) ? p.types : [],
    priceLevel: p.priceLevel || null,
    attrs: Object.fromEntries(ATTRIBUTE_FIELDS.map((f) => [f, p[f] ?? null])),
    summaries: [p.editorialSummary, p.reviewSummary, p.generativeSummary].map(textOf).filter(Boolean),
  };
  knownPlaces.set(place.id, place);
  return place;
}

function textOf(v) {
  if (!v) return "";
  if (typeof v === "string") return v;
  return String(v.text?.text ?? v.text ?? v.overview?.text ?? v.overview ?? "");
}

/** (Re)draws the current results in the current sort order. */
function showResults() {
  state.markers.forEach((m) => (m.map = null));
  state.markers = [];
  state.visible = 0;
  state.selectedIndex = -1;
  els.list.replaceChildren();
  infoWindow?.close();

  if (state.mode === "search") {
    state.scores = taste.scorePlaces(state.results);
    const canPersonalise = [...state.scores.values()].some((s) => s.known);
    if (state.sort === "foryou" && canPersonalise) {
      state.results.sort((a, b) => state.scores.get(b.id).score - state.scores.get(a.id).score || b.reviews - a.reviews);
    } else {
      state.results.sort((a, b) => b.reviews - a.reviews || (b.rating ?? 0) - (a.rating ?? 0) || a.name.localeCompare(b.name));
    }
    renderSortBar(canPersonalise);
    const how = state.sort === "foryou" && canPersonalise ? "best match for your taste first" : "most reviewed first";
    setStatus(`${state.results.length} places for "${state.query}", ${how}`);
  } else {
    els.sortBar.hidden = true;
  }
  document.getElementById("coverage-note").hidden = state.mode !== "search";
  addMarkers();
  renderNextPage();
}

function renderSortBar(canPersonalise) {
  els.sortBar.hidden = false;
  const mk = (value, label, disabled) => {
    const b = el("button", state.sort === value ? "active" : "", label);
    b.type = "button";
    b.disabled = disabled;
    if (disabled) b.title = "Save a few places with ♥ to teach MetaMaps your taste";
    b.addEventListener("click", () => { state.sort = value; showResults(); });
    return b;
  };
  els.sortBar.replaceChildren(
    el("span", "sort-label", "Sort:"),
    mk("reviews", "Most reviewed", false),
    mk("foryou", "For you", !canPersonalise),
  );
  if (!canPersonalise && state.sort === "foryou") state.sort = "reviews";
}

function describeError(err) {
  const msg = String(err?.message || err);
  if (/quota|RESOURCE_EXHAUSTED|429/i.test(msg))
    return "Today's search limit has been reached. Please try again tomorrow.";
  if (/PERMISSION_DENIED|403|API key|referer/i.test(msg))
    return "Search isn't available right now (API key not allowed). Please try later.";
  return "Search failed. Check your connection and try again.";
}

// ---------- rendering ----------

function clearResults() {
  state.markers.forEach((m) => (m.map = null));
  state.markers = [];
  state.results = [];
  state.visible = 0;
  state.selectedIndex = -1;
  els.list.replaceChildren();
  els.more.hidden = true;
  infoWindow?.close();
}

function addMarkers() {
  state.results.forEach((place, i) => {
    const pin = document.createElement("div");
    pin.className = "pin";
    pin.textContent = String(i + 1);
    const marker = new AdvancedMarkerElement({
      map,
      position: place.location,
      content: pin,
      title: `${i + 1}. ${place.name}`,
      gmpClickable: true,
      zIndex: MAX_RESULTS - i,
    });
    marker.addEventListener("gmp-click", () => selectPlace(i, { fromMap: true }));
    state.markers.push(marker);
  });
}

function renderNextPage() {
  const end = Math.min(state.visible + PAGE_SIZE, state.results.length);
  for (let i = state.visible; i < end; i++) els.list.appendChild(listItem(state.results[i], i));
  state.visible = end;
  els.more.hidden = state.visible >= state.results.length;
}

function listItem(place, i) {
  const li = document.createElement("li");
  li.className = "place";
  li.dataset.index = i;

  const row = el("div", "place-row");
  const btn = document.createElement("button");
  btn.type = "button";
  btn.className = "place-btn";
  btn.addEventListener("click", () => selectPlace(i, { fromMap: false }));

  const rankEl = el("span", "rank", String(i + 1));
  const body = el("span", "place-body");
  const meta = el("span", "place-meta", metaText(place));
  body.append(el("strong", "place-name", place.name), meta);
  if (place.address) body.append(el("span", "place-address", place.address));
  btn.append(rankEl, body);

  const heart = document.createElement("button");
  heart.type = "button";
  heart.className = "heart-btn";
  const paintHeart = () => {
    const r = taste.reactionFor(place.id);
    heart.textContent = r?.kind === "saved" ? "♥" : r?.kind === "dismissed" ? "✕" : "♡";
    heart.classList.toggle("on", r?.kind === "saved");
    heart.classList.toggle("off", r?.kind === "dismissed");
    heart.setAttribute("aria-label", r ? `Edit saved reaction to ${place.name}` : `Save ${place.name}`);
  };
  paintHeart();
  heart.addEventListener("click", () => openSaveSheet(place, paintHeart));

  const expand = document.createElement("button");
  expand.type = "button";
  expand.className = "expand-btn";
  expand.setAttribute("aria-expanded", "false");
  expand.setAttribute("aria-label", `Ratings by site for ${place.name}`);
  expand.textContent = "▾";

  const details = el("div", "breakdown");
  details.hidden = true;
  expand.addEventListener("click", () => {
    const open = details.hidden;
    details.hidden = !open;
    expand.setAttribute("aria-expanded", String(open));
    li.classList.toggle("expanded", open);
  });

  row.append(btn, heart, expand);

  if (state.mode === "saved") {
    const r = taste.reactionFor(place.id);
    meta.textContent = `${r?.status === "been" ? "Been there" : "Want to go"} · ${CATEGORY_LABELS[r?.category] || ""}`;
    if (r?.note) body.append(el("span", "place-note", `“${r.note}”`));
  } else if (state.sort === "foryou") {
    const sc = state.scores?.get(place.id);
    if (sc?.reasons.length) body.append(el("span", "place-why", `For you: ${sc.reasons.join(", ")}`));
  }
  li.append(row, details);

  // Show Google's numbers now; add the other sites when they arrive.
  renderBreakdown(details, place, { sources: [], checked: [] }, true);
  if (state.mode === "saved") {
    renderBreakdown(details, place, { sources: [], checked: [] }, false);
    return li;
  }
  fetchSources(place).then((extra) => {
    if (!li.isConnected) return; // results were replaced by a newer search
    const c = combine(place, extra);
    if (c.rows.length > 1) {
      meta.replaceChildren(
        el("span", "combined", `★ ${c.combined.toFixed(1)}`),
        ` combined · ${c.total.toLocaleString()} reviews · ${c.rows.length} sites`,
      );
    }
    renderBreakdown(details, place, extra, false);
  });
  return li;
}

function renderBreakdown(box, place, extra, loading) {
  const c = combine(place, extra);
  const rows = c.rows.map((r) => {
    const info = SOURCE_INFO[r.id] || { name: r.name, color: "#5f6368" };
    const line = el("div", "src-row");
    const badge = el("span", "src-name", info.name);
    badge.style.setProperty("--src", info.color);
    const score = el("span", "src-score", `★ ${r.rating.toFixed(1)}`);
    const count = el("span", "src-count", `${r.reviews.toLocaleString()} reviews`);
    line.append(badge, score, count);
    if (r.url) line.append(link(`Open on ${info.name}`, r.url, "src-link"));
    return line;
  });
  if (!rows.length) rows.push(el("div", "src-none", "No ratings yet."));

  const parts = [...rows];
  if (c.rows.length > 1) {
    parts.push(el("p", "src-note",
      `Combined ★ ${c.combined.toFixed(1)} is the average of all ${c.total.toLocaleString()} reviews across these sites.`));
  }
  if (loading) {
    parts.push(el("p", "src-note", "Checking other sites…"));
  } else {
    const links = searchLinks(place, extra);
    if (links.length) {
      const wrap = el("div", "src-links");
      links.forEach((l) => wrap.append(link(l.label + " ↗", l.url, `find-link find-${l.id}`)));
      parts.push(wrap);
    }
    if (extra.failed) parts.push(el("p", "src-note", "Couldn't reach the other review sites right now."));
  }
  box.replaceChildren(...parts);
}

function link(text, href, className) {
  const a = el("a", className, text);
  a.href = href;
  a.target = "_blank";
  a.rel = "noopener";
  return a;
}

function metaText(p) {
  const reviews = `${p.reviews.toLocaleString()} review${p.reviews === 1 ? "" : "s"}`;
  return p.rating != null ? `★ ${p.rating.toFixed(1)} · ${reviews}` : reviews;
}

function selectPlace(i, { fromMap }) {
  const place = state.results[i];
  if (!place) return;
  state.selectedIndex = i;

  // Make sure the item is rendered, then highlight it.
  while (state.visible <= i) renderNextPage();
  els.list.querySelectorAll(".place.selected").forEach((n) => n.classList.remove("selected"));
  const item = els.list.querySelector(`[data-index="${i}"]`);
  item?.classList.add("selected");
  state.markers.forEach((m, j) => m.content.classList.toggle("selected", j === i));

  const box = document.createElement("div");
  box.className = "info";
  box.append(el("strong", "", `${i + 1}. ${place.name}`), el("div", "", metaText(place)));
  if (place.address) box.append(el("div", "info-address", place.address));
  if (place.url) {
    const a = el("a", "", "Open in Google Maps");
    a.href = place.url;
    a.target = "_blank";
    a.rel = "noopener";
    box.append(a);
  }
  infoWindow.setContent(box);
  infoWindow.open({ map, anchor: state.markers[i] });

  if (fromMap) {
    item?.scrollIntoView({ block: "nearest", behavior: "smooth" });
  } else {
    setView("map");
    state.movingProgrammatically = true;
    map.panTo(place.location);
    whenIdle().then(() => (state.movingProgrammatically = false));
  }
}

// ---------- save sheet ----------

function openSaveSheet(place, onDone) {
  const existing = taste.reactionFor(place.id);
  const traits = traitsOf(place);
  const category = categoryOf(place);
  let kind = existing?.kind || "saved";
  let status = existing?.status || "want";
  const picked = new Set(existing?.picked || []);

  const sheet = els.sheet;
  const render = () => {
    const title = el("h2", "sheet-title", place.name);
    const sub = el("p", "sheet-sub",
      `Teaches your taste in ${(CATEGORY_LABELS[category] || "places").toLowerCase()}.`);

    const kindRow = el("div", "seg");
    [["saved", "♥ I like it"], ["dismissed", "✕ Not for me"]].forEach(([k, label]) => {
      const b = el("button", kind === k ? "active" : "", label);
      b.type = "button";
      b.addEventListener("click", () => { kind = k; picked.clear(); render(); });
      kindRow.append(b);
    });

    const parts = [title, sub, kindRow];
    if (kind === "saved") {
      const statusRow = el("div", "seg small");
      [["want", "Want to go"], ["been", "Been there"]].forEach(([k, label]) => {
        const b = el("button", status === k ? "active" : "", label);
        b.type = "button";
        b.addEventListener("click", () => { status = k; render(); });
        statusRow.append(b);
      });
      parts.push(statusRow);
    }

    parts.push(el("p", "sheet-q", kind === "saved"
      ? "What do you like about it? Pick what matters most."
      : "What puts you off?"));
    const groups = {};
    traits.forEach((t) => (groups[traitGroup(t)] ||= []).push(t));
    if (!traits.length) parts.push(el("p", "sheet-sub", "Google has no details for this place yet; your note still helps."));
    for (const [g, ids] of Object.entries(groups)) {
      const wrap = el("div", "trait-group");
      wrap.append(el("span", "trait-group-name", g));
      ids.forEach((t) => {
        const b = el("button", `trait-chip${picked.has(t) ? " on" : ""}`, traitLabel(t, place));
        b.type = "button";
        b.setAttribute("aria-pressed", String(picked.has(t)));
        b.addEventListener("click", () => { picked.has(t) ? picked.delete(t) : picked.add(t); render(); });
        wrap.append(b);
      });
      parts.push(wrap);
    }

    const note = el("textarea", "sheet-note");
    note.placeholder = kind === "saved" ? "Note (optional): what made it special?" : "Note (optional)";
    note.value = sheet.dataset.note ?? existing?.note ?? "";
    note.addEventListener("input", () => (sheet.dataset.note = note.value));
    parts.push(note);

    const actions = el("div", "sheet-actions");
    if (existing) {
      const del = el("button", "link-btn", "Remove");
      del.type = "button";
      del.addEventListener("click", () => { taste.forget(place.id); close(); });
      actions.append(del);
    }
    const cancel = el("button", "ghost-btn", "Cancel");
    cancel.type = "button";
    cancel.addEventListener("click", () => close(false));
    const save = el("button", "primary-btn", "Save");
    save.type = "button";
    save.addEventListener("click", () => {
      taste.react(place, { kind, status, picked: [...picked], note: note.value });
      close();
    });
    actions.append(cancel, save);
    parts.push(actions);
    sheet.replaceChildren(...parts);
  };

  const close = (changed = true) => {
    delete sheet.dataset.note;
    sheet.close();
    if (changed) {
      onDone?.();
      if (state.mode === "saved") showSaved();
    }
  };
  delete sheet.dataset.note;
  render();
  sheet.showModal();
}

// ---------- saved places & taste ----------

async function showSaved() {
  state.mode = "saved";
  ++state.searchId; // cancel any running search
  hideRedo();
  renderTastePanel();
  const saved = taste.savedPlaces();
  if (!saved.length) {
    state.results = [];
    showResults();
    setStatus("Nothing saved yet. Tap ♡ on any place to save it and teach MetaMaps your taste.", "empty");
    return;
  }
  setStatus(`Loading ${saved.length} saved place${saved.length === 1 ? "" : "s"}…`, "loading");
  const places = await Promise.all(saved.map((s) => loadPlace(s.id)));
  if (state.mode !== "saved") return;
  state.results = places.filter(Boolean);
  showResults();
  const missing = saved.length - state.results.length;
  setStatus(`${state.results.length} saved place${state.results.length === 1 ? "" : "s"}` +
    (missing ? ` (${missing} couldn't be loaded right now)` : ""));
  if (state.results.length) {
    const b = new google.maps.LatLngBounds();
    state.results.forEach((p) => b.extend(p.location));
    state.movingProgrammatically = true;
    map.fitBounds(b, 60);
    if (state.results.length === 1) map.setZoom(15);
    whenIdle().then(() => (state.movingProgrammatically = false));
  }
}

/** Current details for a saved place ID (Google content is fetched, not stored). */
async function loadPlace(id) {
  if (knownPlaces.has(id)) return knownPlaces.get(id);
  if (MOCK || id.startsWith("mock-")) return null;
  try {
    const p = new Place({ id });
    await p.fetchFields({ fields: ["id", "displayName", "location", "formattedAddress", "googleMapsURI"] });
    return normalisePlace(p);
  } catch (err) {
    console.warn("Couldn't load saved place", id, err);
    return null;
  }
}

function renderTastePanel() {
  const { categories, general } = taste.allTheses();
  const box = els.tastePanel;
  box.hidden = false;
  const parts = [el("h2", "taste-title", "Your taste")];
  if (!categories.length) {
    parts.push(el("p", "taste-empty",
      "As you save places and pick what you like about them, MetaMaps builds a picture of your taste for each kind of place, and uses it for the “For you” sort."));
  }
  for (const t of categories) {
    const card = el("div", "taste-card");
    card.append(el("strong", "", `${t.label}`), el("span", "taste-count", ` · from ${t.count} place${t.count === 1 ? "" : "s"}`));
    if (t.likes.length) card.append(el("p", "taste-likes", `Likes: ${t.likes.map((x) => x.label).join(", ")}`));
    if (t.avoids.length) card.append(el("p", "taste-avoids", `Avoids: ${t.avoids.map((x) => x.label).join(", ")}`));
    parts.push(card);
  }
  if (general.length) {
    parts.push(el("p", "taste-general", `Across categories you like: ${general.map((x) => x.label).join(", ")}`));
  }
  box.replaceChildren(...parts);
}

// ---------- small helpers ----------

function el(tag, className, text) {
  const n = document.createElement(tag);
  if (className) n.className = className;
  if (text != null) n.textContent = text;
  return n;
}

function setStatus(text, kind = "") {
  els.status.textContent = text;
  els.status.className = kind;
}

function setActiveChip(chip) {
  els.chips.querySelectorAll(".chip").forEach((c) => c.classList.toggle("active", c === chip));
}

function setView(view) {
  els.app.classList.toggle("view-map", view === "map");
  els.app.classList.toggle("view-list", view === "list");
  els.viewToggle.querySelectorAll("button").forEach((b) =>
    b.classList.toggle("active", b.dataset.view === view));
}

function showRedo() { if (state.searchId > 0) els.redo.hidden = false; }
function hideRedo() { els.redo.hidden = true; }

function whenIdle() {
  return new Promise((resolve) => google.maps.event.addListenerOnce(map, "idle", resolve));
}
