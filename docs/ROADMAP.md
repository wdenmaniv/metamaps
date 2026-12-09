# MetaMaps — feature roadmap and build plans

Written 2026-12-09. Covers the four concepts from the 2025 GPT handoff (review summaries,
favorites/recommendations, trending, local favorites), re-assessed against what is actually
available today. Usage is personal (founder only) for now; the site should be made private
before third-party review data goes live.

Status legend: **Verified** = checked against official docs. **Unverified** = from secondary
sources or memory; re-check before relying on it. Prices change often — confirm before enabling.

---

## Cross-cutting constraints (read before building any of these)

1. **Google data storage.** Google's terms allow storing **place IDs indefinitely** and
   **lat/lng for up to 30 days**; other Places content (names, ratings, review counts, reviews,
   summaries) should not be stored beyond normal short-term caching. (Lat/lng + place ID:
   Verified, Service Specific Terms. Rest: general ToS restriction, exact wording Unverified.)
   → Store place IDs; re-fetch details when shown. **This rules out building our own
   "trending" history from Google review counts.**
2. **Google content + AI.** Using our own LLM to rewrite/summarise Google reviews may conflict
   with the Maps ToS restriction on creating content from Google Maps Content (Unverified —
   read ToS §3.2.3 before doing it). Google's *own* AI outputs (Places `reviewSummary`,
   Gemini with Maps grounding) are the sanctioned route.
3. **Yelp / Tripadvisor.** Display-only licences, logo + link attribution, short caching
   (Yelp reportedly 24 h), reportedly no blending or re-ranking. Personal use lowers the
   practical risk, not the contractual one. Yelp: 30-day trial then ~$229/mo. Tripadvisor
   (Terra): 1,000 free lookups once, then pay per place. (Unverified, secondary sources.)
4. **Quotas protect cost.** Every new Google call type gets a daily cap in Cloud Console
   before it ships, same as today's Places/Geocoding caps.
5. **AI output is labelled.** Anything generated says so ("AI summary", "AI estimate") and
   names its sources.

---

## 1. Favorites & recommendations — BUILD FIRST

**Why first:** no cost, no terms issues, immediately useful on trips, and recommendations
later depend on it.

### Phase 1a — Favorites on this device (1 session, $0)
- ♥ button on each list item and in the map info window.
- Saved in `localStorage`: `{ placeId, savedAt, status: "want" | "been", note }`.
  Only the place ID is Google data (allowed to store); the rest is ours.
- "Saved" chip/view: fetch current name, location, rating via `Place.fetchFields`
  (Essentials/Pro fields where possible, rating needs Enterprise) and show them on the map
  and in a list, sortable by distance from you.
- Statuses: "Want to go" / "Been there", plus a free-text note ("ask for the terrace").
- Export / import as a JSON file (backup, move to another device).
- Quota: favorites view uses GetPlace calls (30/day cap today → raise to ~100 if needed).

### Phase 1b — Sync across devices (1 session, $0 on free tiers)
- Options: (a) **sync code** — a long random code you enter on each device; favorites stored
  server-side under that code in a free key-value store (Upstash Redis via Vercel
  Marketplace); no accounts. (b) Sign in with Google (more setup, only worth it if the app
  goes public). **Recommend (a)** for personal use.

### Phase 1c — Taste theses & recommendations (design agreed 2026-12-09)
**Principle (from the founder):** a place is more than its rating. Recommendations must learn
*what it is about a place* you like — kind of place, price, setting, menu, vibe/aesthetic,
what reviewers keep saying — and refine that per category with every reaction.

- **Per-category thesis.** Every reaction belongs to the place's category (bar, café,
  bookstore, restaurant, museum, outdoors, sight, shop, hotel). Liking a bar teaches only the
  bar thesis; it does not change bookstore recommendations.
- **Cross-category traits only when proven.** A trait you explicitly picked in 2+ different
  categories (e.g. "quiet") becomes a light global preference (30% weight). Place kinds
  ("wine bar") never transfer.
- **Evidence strength.** Saved place: +1 per trait (+0.5 if "Been there"). Trait you picked
  as the reason you like it: +3. "Not for me": −1 per trait, −3 per trait you picked as the
  reason. Averaged per reaction within a category.
- **Thesis shown to you** ("Your taste" in Saved): only traits you picked or that appear in
  2+ of your places — no over-claiming from one place's incidental features.
- **"For you" sort** scores each result against *its own* category's thesis (+ global
  traits) and shows why ("For you: outdoor seating, mid-priced").

**v1 — BUILT 2026-12-09** (branch `claude/next`): traits from Google type, price and
atmosphere attributes (outdoor seating, live music, dogs, groups, cocktails, wine, coffee,
brunch…), vibe words from Google summaries where present, reputation (top rated / hidden gem
/ very popular). Save sheet with "I like it / Not for me", "Want to go / Been there", trait
chips, note. Saved view + taste panel. "For you" sort. All on-device.

**v2 — deeper "what is this place" (needs Gemini setup from feature 2):**
- Per place, Gemini with Maps grounding returns a structured profile: vibe/atmosphere,
  aesthetic (décor, light, music), menu highlights & specialities, price feel, crowd,
  recurring praise/complaints. Mapped to trait ids (extend `TRAITS` in traits.js) and fed
  through `place.extraTraits`, so the thesis model doesn't change.
- Fetched when you open the save sheet (so you can pick from richer traits) and for the top
  ~10 results when "For you" is on; session cache only (Google content).
- Optional: Gemini writes a one-paragraph plain-language thesis per category from the trait
  weights + your notes ("You like relaxed, mid-priced bars with outdoor space and good
  cocktails; you avoid loud sports bars"). Stored as your data, editable.

**v3:** sync across devices (Phase 1b), "More like this" on a saved place, thesis editing
(pin / remove a trait).

---

## 2. Review summaries — BUILD SECOND

**Goal:** in the ▾ panel, a 2–3 line "what people love / complain about" for the place.

### Options assessed
| Option | Coverage | Cost | Terms | Verdict |
|---|---|---|---|---|
| A. Google Places `reviewSummary` / `generativeSummary` fields | English in **US, UK, India** (+ Japanese in Japan) as of mid-2025 — not Spain yet (Verified via release notes; may have expanded) | Place Details **Enterprise + Atmosphere** SKU: 1,000 free/month, then roughly $0.02–0.04 each (Unverified) | Google's own content, shown with its disclaimer | **Use where available** (great for the US trip) |
| B. Gemini API with **Grounding with Google Maps** ("summarise what reviewers say about X") | Worldwide | Gemini 3+: grounding not on free tier; paid tier includes 5,000 grounded requests/month free, then ~$14 per 1,000 (Verified on Google AI pricing page, Dec 2026) + small token cost | Sanctioned use of Maps data; must show Google Maps attribution and (optionally) the Maps contextual widget | **Use as fallback** (covers Spain) |
| C. Claude/LLM over the 5 Google reviews | Worldwide | Cheap | Likely conflicts with Google ToS (constraint 2) | Don't |
| D. LLM over Yelp/Tripadvisor excerpts | Only during trials; 3–7 excerpts per place | Provider plan cost | Providers reportedly forbid modifying content | Don't summarise; **show excerpts as-is** with attribution if on a plan that includes them |

### Build plan (1–2 sessions)
1. On ▾ expand (never automatically for all 20 places), call
   `place.fetchFields({ fields: ["reviewSummary", "generativeSummary"] })` in the browser
   (browser key already allowed). Show the text + Google's disclaimer + attribution.
2. If empty → call our `/api/summary` (new Vercel function) which asks **Gemini with Maps
   grounding** for a short pros/cons summary of that place ID. Server-side `GEMINI_API_KEY`
   in Vercel env. Show "AI summary · based on Google Maps" + required attribution/widget.
3. Session-only cache (Google content); daily caps: Places Details E+A quota in Cloud
   Console, Gemini API quota in Cloud Console.
4. Setup needed from you: enable "Generative Language API" (Gemini) in the same Google
   Cloud project, create a server API key restricted to that API, set a daily quota.

---

## 3. Local favorites (locals vs tourists) — BUILD THIRD

**Goal:** a badge like "Mostly locals" / "Mixed" / "Tourist-heavy", with the evidence shown
on expand. Always presented as an estimate.

### Signals available
| Signal | How | Where it works | Strength |
|---|---|---|---|
| **Tripadvisor-to-Google review ratio** | We already fetch both. Tripadvisor is used far more by travellers, so a high TA share → touristy; a big Google count with little TA presence → local | Worldwide, needs TA key | Good, cheap — **new idea, needs calibration** |
| **Review language mix** | Google reviews include `originalTextLanguageCode` (Verified). Share in the local language vs others | Non-English-speaking areas (Spain: es/ca vs en/de/nl…). Useless in the US | Medium — only ~5 reviews per place |
| **Reviewer home location** | Tripadvisor reviews historically included reviewer location (Unverified on Terra) | Needs TA reviews access | Good if available |
| **Gemini with Maps grounding** | Ask "is this place mainly visited by locals or tourists? cite evidence" | Worldwide | Medium; useful tie-breaker, costs grounded requests |
| Tourist-area context | Distance to `tourist_attraction` places, place types | Worldwide | Weak alone |

### Build plan (2 sessions + calibration)
1. Compute a 0–100 "local score" from the available signals (weights stored in one place).
2. **Calibrate before showing it:** you label ~30 places you know (Vila Joiosa + one US city
   on the trip) as local/mixed/tourist; tune weights until it agrees. Keep the labelled set in
   the repo for regression checks.
3. Badge in the list, evidence on expand ("TA has 2% of Google's review count · 4 of 5
   recent reviews in Spanish"). "Locals' picks" chip re-sorts by local score.
4. Depends on: Tripadvisor key (for the ratio), Gemini setup from feature 2 (optional).

---

## 4. Hot / trending — BUILD LAST (most constrained)

**Problem:** true "trending" = review growth over time, which needs stored history. Google
forbids storing its counts (constraint 1); Yelp/TA caching limits are short too. So **no
honest review-velocity trend from these sources.** What we can do instead:

| Feature | Source | Cost | Notes |
|---|---|---|---|
| **"Busy right now"** badge (live busyness vs usual) | BestTime.app foot-traffic API | Paid, pricing Unverified | Real "hot now" signal; relative %, not counts |
| **"New & notable"** | Yelp `hot_and_new` attribute (Unverified, check docs) during US trial; Gemini grounded query "what's newly opened / getting attention in this area" | Trial / grounded requests | Label as AI; Gemini can also use Search grounding for news |
| **"Recently reviewed a lot"** | Publish dates of the ~5 Google reviews returned | Enterprise+Atmosphere calls | Weak signal; only as a hint |
| Our own trend history | — | — | **Not allowed** with Google/Yelp/TA data |

### Build plan (1–2 sessions, after deciding on BestTime cost)
1. "New & notable" chip using Gemini grounded search (reuses feature 2 setup).
2. During the Yelp trial: surface `hot_and_new` in the breakdown.
3. Optional: BestTime "Busy now" badge if you decide it's worth paying for.
4. Never call it "trending" unless it's measured growth; use "New & notable" / "Busy now".

---

## Suggested sequence

| # | Work | Depends on | Your setup | Cost |
|---|---|---|---|---|
| 1 | Favorites + taste theses v1 — **built, on preview** | — | Raise GetPlace daily quota to ~100 | $0 |
| 2 | Review summaries (Google native + Gemini fallback) | — | Enable Gemini API + key + quota | likely $0 within free allowances |
| 3 | Tripadvisor connection verified | TA key | Sign up for Terra | 1,000 free lookups |
| 4 | Local favorites v1 + calibration | 3 (and 2 optional) | Label ~30 places | small |
| 5 | Favorites sync (1b) + recommendations (1c) | 1 | Add Upstash from Vercel Marketplace | $0 free tier |
| 6 | Yelp trial + "New & notable" | US trip | Start Yelp trial before the trip | trial |
| 7 | "Busy now" (optional) | decision | BestTime account | paid |

Before any real Yelp/TA data goes live: make the site private (Vercel Deployment Protection).
