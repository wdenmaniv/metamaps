# Meta Maps — status & handoff log

Last updated: 2026-12-07

## Current state of `main` (commit 463d90a, 30 Apr 2025)
- One smart search bar: tries the query as an address (geocode) first, otherwise uses it as a
  place keyword. The category buttons from earlier versions were removed.
- Search = 5×5 grid of `nearbySearch` calls (radius 1500 m) over the viewport, dedupe by
  `place_id`, sort by `user_ratings_total` descending, show 5 at a time ("Show More").
- Mobile (<768px): Map/List toggle. "Redo Search in This Area" appears after drag/zoom.

## Live site check (2026-12-07)
- Map loads with "For development purposes only" watermark and no results list.
  → The Google Cloud project most likely has no active billing account.
- API key tests from a server: key is referrer-restricted (good). Places API (New) returns
  PERMISSION_DENIED for this key (not enabled, or key's API restrictions exclude it).

## Known problems
1. Billing disabled on the Google Cloud project (blocks everything).
2. Uses deprecated legacy Places library and `google.maps.Marker`.
3. 25 Places requests per search; cost scales quickly.
4. Geocode-first search misreads "pizza" (may match a place called Pizza) and
   "bars in Chicago" (moves to Chicago but drops "bars").
5. Map pins only for the 5 visible list items; missing review counts break sorting (NaN);
   older searches can overwrite newer ones; no loading/empty/error states; place names
   inserted as raw HTML.

## Account checklist (owner: founder)
- [ ] Google Cloud: link an active billing account to the project the key belongs to
- [ ] Google Cloud: enable "Places API (New)"; add it to the key's API restrictions
- [ ] Google Cloud: key website restrictions include the production domain and Vercel
      preview domains (e.g. `metamaps-*-will-denmans-projects.vercel.app/*`)
- [ ] Google Cloud: set a budget alert
- [ ] GitHub: install the Claude GitHub App on wdenmaniv/metamaps so Claude can push branches
- [ ] Vercel: confirm the project is still connected to the repo and builds previews for branches

## Plan
- Phase 1 — Working again: billing, fix bugs above, loading/error states, escaping.
- Phase 2 — Modernise: move to Places API (New) (`Place.searchNearby` / `searchByText`,
  `userRatingCount`), Advanced Markers, fewer requests per search, separate keyword vs.
  location search.
- Phase 3 — Review aggregation: Yelp + TripAdvisor data via Vercel serverless functions
  (keys server-side). Check each provider's API terms first (display, caching, and whether
  combining scores with other sources is allowed) and approval requirements.
- Later: review summaries, favorites, trending, local favorites (see original handoff doc).
