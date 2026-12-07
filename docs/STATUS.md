# Meta Maps — status & handoff log

Last updated: 2026-12-07

## State of `main` before the Dec 2026 rebuild (commit 463d90a, 30 Apr 2025)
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
Google Cloud project: MetaMaps (`metamaps-458307`).
- [x] Billing upgraded from expired free trial to paid account (2026-12-07) — fixed the
      "For development purposes only" watermark
- [x] Places API (New) enabled
- [x] Key: website restriction `https://*.vercel.app/*` (Google only allows a leading
      wildcard, so per-project preview patterns aren't possible); API restriction to Maps JS,
      Geocoding, Places, Places (New)
- [x] Daily quotas: Places legacy 100/day; Places (New) SearchText, SearchNearby, GetPlace
      30/day each; Geocoding 300/day; Maps JS 300/day
- [x] Budget alert ($5)
- [x] Map ID "MetaMaps" (vector) created and used in app.js
- [x] Rebuild shipped to production 2026-12-07 (PR #1). Legacy Places API removed from the key's
      API restrictions; disable the API itself in APIs & Services if not done

## Cost notes (checked 2026-12-07)
- Google gives free monthly usage per SKU: Essentials 10,000, Pro 5,000, Enterprise 1,000.
  Billing account must still be linked. Quotas stop requests instead of charging.
- `rating` / `userRatingCount` are most likely Enterprise-tier fields → ~1,000 free searches/month
  if each search is ONE Text Search call. The current 25-call grid would allow only ~40.
- Development uses fixture data (no API calls) so building costs nothing.
- [x] GitHub: Claude can push branches
- [ ] Vercel: confirm the project is still connected to the repo and builds previews for branches

## Rebuild — LIVE on main since 2026-12-07 (PR #1)
Done: Places API (New) text search (1 request/search, viewport-restricted), "X in Y" parsing,
place-name fallback, numbered markers for all results, list ↔ map selection, loading/empty/
error states, stale-search guard, safe text rendering, missing review counts handled,
category chips back, desktop side-by-side / mobile Map-List toggle, `?mock` mode.
Tested headless (mock + one real "pizza" search in La Vila Joiosa).

Also: iOS location needs Settings → Privacy & Security → Location Services → Safari Websites
set to "While Using" or "Ask"; otherwise the app falls back to San Francisco. `?debug` shows why.

## Combined score (branch `claude/next`, 2026-12-07)
Built: backend + matching + combined score + expandable per-site breakdown, tested with sample
data. Waiting on: Tripadvisor (Terra) developer key → verify adapter against Terra docs;
Yelp trial to be started just before the US trip (a few months out; 30-day trial, 5,000 calls,
then ~$229/mo — don't let it roll into paid without deciding). Make the site private before
real Yelp/Tripadvisor data goes live (personal-use only; their terms likely forbid blending).

## Plan
- Phase 1 — Working again: billing, fix bugs above, loading/error states, escaping.
- Phase 2 — Modernise: move to Places API (New) (`Place.searchNearby` / `searchByText`,
  `userRatingCount`), Advanced Markers, fewer requests per search, separate keyword vs.
  location search.
- Phase 3 — Review aggregation: Yelp + TripAdvisor data via Vercel serverless functions
  (keys server-side). Check each provider's API terms first (display, caching, and whether
  combining scores with other sources is allowed) and approval requirements.
- Later: review summaries, favorites, trending, local favorites (see original handoff doc).
