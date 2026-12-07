# Meta Maps — notes for Claude sessions

Mobile-first web app: search Google Places for the visible map area and rank results by
**review count** (not star rating). No sign-in, no backend (yet).

## Read first
- `docs/STATUS.md`: current state, known problems, account checklist, roadmap. Keep it updated
  at the end of every session; it is the running handoff log.

## Stack
- Static site: `index.html` (all JS inline) + `styles.css`. No build step, no package.json.
- Google Maps JavaScript API + legacy Places library (`PlacesService.nearbySearch`), legacy
  `google.maps.Marker`. Both deprecated by Google; migration to `Place` class / Advanced Markers planned.
- Hosting: Vercel, auto-deploys `main`. Branch pushes get Vercel preview URLs.
- Browser API key is in `index.html`. It is referrer-restricted (verified Dec 2026), so it only
  works from allowed domains, not from curl or localhost unless localhost is added.

## Workflow
- Work on a `claude/*` branch → push → user checks the Vercel preview → merge to `main` to ship.
- Never commit server-side secrets (Yelp/TripAdvisor/LLM keys). Those go in Vercel env vars
  and are used only from serverless functions in `api/`.
