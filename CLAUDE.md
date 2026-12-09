# Meta Maps — notes for Claude sessions

Mobile-first web app: search Google Places for the visible map area and rank results by
**review count** (not star rating). No sign-in. Small serverless backend for other review sites.

## Read first
- `docs/STATUS.md`: current state, known problems, account checklist. Keep it updated
  at the end of every session; it is the running handoff log.
- `docs/ROADMAP.md`: build plans for favorites, review summaries, local favorites, trending,
  including the data/terms constraints that shape them.

## Stack
- Static site, no build step: `index.html` (layout + Maps loader with the browser key),
  `app.js` (all logic, ES module), `mock.js` (sample data), `styles.css`.
- Google Maps JS API, loaded with `importLibrary`. Search = ONE `Place.searchByText` call
  (Places API (New)) restricted to the visible map, max 20 results, sorted by `userRatingCount`.
  "X in Y" geocodes Y first. Markers are `AdvancedMarkerElement` (Map ID "MetaMaps",
  `570f0812d63e49e50e40eb33`, vector).
- `?mock` in the URL = sample data, no Places calls. Use it for UI work.
- Other review sites: `api/ratings.js` (Vercel Node function, CommonJS, no package.json) looks a
  place up on each provider whose key is set in Vercel env vars (`YELP_API_KEY`,
  `TRIPADVISOR_API_KEY`, optional `TRIPADVISOR_API_BASE`, `ALLOWED_HOSTS`). Matching by name +
  distance in `api/_lib/match.js`; providers in `api/_lib/providers.js` (Tripadvisor adapter is
  UNTESTED, written against the old Content API shape). Responses CDN-cached 7 days, browser
  localStorage 7 days. Only answers requests from metamaps*.vercel.app pages.
- Client side: `sources.js` fetches per place and computes the combined score
  (review-weighted average, rating scaled to 5). No keys set → Google only + "Find on" links.
- Taste: `traits.js` (place → category + trait ids), `taste.js` (saved reactions in
  localStorage, per-category weights, "For you" scoring; design in docs/ROADMAP.md §1c).
  Search requests atmosphere fields too (Enterprise + Atmosphere SKU). Field names verified
  against the live JS API 2026-12-09.
- Hosting: Vercel, auto-deploys `main`. Branch pushes get Vercel preview URLs.
- Browser key is referrer-restricted to `https://*.vercel.app/*` and to 4 APIs, with daily
  quotas (Text/Nearby 30, GetPlace 30 → ask to raise to ~100 for the Saved view, Geocoding 300, Maps JS 300). It won't work from localhost.

## Testing in a cloud session
Serve the files through Playwright (route `/api/ratings` to `require('api/ratings.js')`) under a fake `https://metamaps-test-will-denmans-projects.vercel.app`
host with `page.route()` so the key's referrer check passes. Prefer `?mock`; real searches
use the daily quota. Map tiles may show grey "no imagery" squares in the sandbox (network),
that's not an app bug.

## Workflow
- Work on a `claude/*` branch → push → user checks the Vercel preview → merge to `main` to ship.
- Never commit server-side secrets (Yelp/TripAdvisor/LLM keys). Those go in Vercel env vars
  and are used only from serverless functions in `api/`.
