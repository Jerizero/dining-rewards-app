# Catalog & Provenance Pipeline Rebuild Specification

> **Status:** Draft design spec (Step 0). **No application code, scripts, tests, or `src/data/venues.json` are changed in this PR.** Implementation begins only after owner approval.

## 1. Context, Audit Baseline & Objectives

An audit of `src/data/venues.json` (`3,444` records) shows **2,032 defective venues (59.0%)** reaching NYC diners:

| Defect Class | Observed Count | Root Cause in Current Pipeline |
| --- | ---: | --- |
| Unverified Bilt proxies shown as confirmed | `1,821 / 1,821` | `venues.json` lacks `bilt.verified`; runtime checks `verified === false` fail open |
| Seated rate ranges missing | `709 / 709` | Generator updated without regenerating `venues.json`; no schema gate in `npm test` |
| Outside NYC rows with corrupted `, NY ` state | `758` (`757` with `, NY `) | `generate_full_catalog.cjs:L253,L419` hardcode `, NY `; no five-borough gate |
| Times Square placeholder coordinates | `121` | `generate_full_catalog.cjs:L511-L512` assigns `40.7580, -73.9855`; `refresh_all.sh` skips geocoding |
| NTA 2020 neighborhood disagreements | `103` | Unplaced/legacy rows bypass `data/geo/nta2020.json` enforcement |
| False `American` cuisine defaults | `237` | `scripts/classifier.cjs:L178-L181` silently falls back to `'American'` |
| Near-duplicate cards within 300m | `54` pairs (`52` cross-platform) | Name-only `venuesByNormName` merging splits suffixed names and collapses chains |
| Missing per-offer provenance / stale catalog | `0` `verifiedAt` / `2026-12-06` | `CATALOG_AS_OF` drifted 15+ days behind; adapters emit zero per-offer `verifiedAt` dates |

**Goal:** Replace the single-pass generator with a four-stage normalized pipeline and local CI invariant gate (`npm test`) so all five structural defect classes become impossible to ship—using zero new paid services and zero `.github/workflows` changes.

---

## 2. Components Replaced

| Current Component | Current Defect | Replacement in New Architecture |
| --- | --- | --- |
| `scripts/generate_full_catalog.cjs` (`L164,L226,L302,L379,L477`) | Single-pass `venuesByNormName` map with zero distance or address checks; collapses multi-location chains and splits suffixed cross-platform names. | Stage 2 deterministic geo-bounded entity resolver (brand normalization + `<= 150m` Haversine + address compatibility). |
| `scripts/generate_full_catalog.cjs` (`L253,L419`) | Hardcodes `, NY ` into inKind and Bilt formatted addresses, turning NJ/CT suburbs into fake NY addresses. | Stage 1 source adapters preserve raw `state` codes (`NY`, `NJ`, `CT`, etc.) and raw ZIP codes without rewriting state. |
| `scripts/generate_full_catalog.cjs` (`L511-L512`) | Assigns Times Square placeholder coordinates (`40.7580, -73.9855`) to unmatched Blackbird venues. | Cached free OpenStreetMap Nominatim geocoding via `scripts/geocode_blackbird.cjs`; unresolved rows route to quarantine, never `venues.json`. |
| `scripts/classifier.cjs` (`L178-L181`) | Silently defaults unmatched cuisines to `'American'`. | Return explicit `'Unclassified'` when neither strong nor weak rules match; retain and enforce `data/geo/nta2020.json` polygons + ZIP checks. |
| `scripts/refresh_all.sh` (`L1-L29`) | Hardcodes macOS user path/PATH and BSD `sed -i ''`, skips `scripts/geocode_blackbird.cjs`, and has no inKind fetcher. | Portable POSIX/Node runner using repo-relative paths, Node-based atomic `CATALOG_AS_OF` update, cached Blackbird geocoder, and explicit source refresh flags. |
| `src/data/venues.ts` (`L11-L63`) | `CATALOG_AS_OF` (`2026-12-06`) can drift from `venues.json`; wraps catalog in runtime `dedupeVenues()`. | Atomic build output updates both `src/data/venues.json` and `CATALOG_AS_OF` (verified by `npm test`); remove runtime `dedupeVenues()` wrapper in Step 4. |
| `src/utils/dedupe.ts` (`L1-L130`) | Load-time patch that only collapses exact normalized name matches and hides generator bugs. | Retired in Step 4 once build-time geo entity resolution and `npm test` duplicate-card gate enforce zero duplicates within 300m. |
| `src/utils/calculator.ts` (`L472,L543`), `src/utils/nextActions.ts` (`L140`), `src/components/VenueCard.tsx` (`L92,L421`) | Checks `venue.bilt.verified === false`, which fails open and treats `verified: undefined` as confirmed Bilt enrollment. | Fail-closed guard `venue.bilt?.verified !== true` across calculator, next-actions, and card UI so missing/false flags always render as unverified proxy listings. |

---

## 3. Four-Stage Normalized Pipeline Architecture

```text
+---------------------------------------------------------------------------------+
| STAGE 1: Per-Source Adapters (pure, lossless, per-offer verifiedAt)             |
|  curated_72_full.ts | inKind | Seated | Bilt (RN proxy) | Blackbird | Resy Rwd  |
|  - Preserve raw street/city/state/zip (never hardcode ", NY ")                  |
|  - Emit required bilt.verified (boolean) + bilt.source                          |
|  - Emit Seated baseRewardPercentage & maxRewardPercentage                       |
|  - Attach per-offer verifiedAt (YYYY-MM-DD) from source capture timestamp       |
|  - Blackbird: resolve coords via cached free Nominatim (geocode_blackbird.cjs)  |
+---------------------------------------+-----------------------------------------+
                                        | SourceRecord[]
                                        v
+---------------------------------------------------------------------------------+
| STAGE 2: Deterministic Geo Entity Resolution (build-time, replaces dedupe.ts)   |
|  - Normalize brand name (strip neighborhood/borough suffixes during matching)   |
|  - Candidate match iff normalized brand matches AND:                            |
|      * Haversine distance <= 150m, AND                                          |
|      * Street-number / address compatibility holds (prevents chain collapse)    |
|  - Deterministic precedence: Curated > Seated > inKind > Resy > Bilt > Blackbird|
|  - Union active reward programs; keep verified Bilt over unverified proxy       |
+---------------------------------------+-----------------------------------------+
                                        | ResolvedEntity[]
                                        v
+---------------------------------------------------------------------------------+
| STAGE 3: NYC Five-Borough Scope, Quarantine & Classification                    |
|  - Lookup NTA 2020 polygon in data/geo/nta2020.json (150m shoreline snap)       |
|  - Cross-check raw state === 'NY' and NYC ZIP (100-104, 111-114, 116, 11004-05) |
|  - Non-NYC, borough-conflict, or unplaced Blackbird -> data/quarantine.json     |
|  - Cuisine classifier: tags first, then name; unmatched -> 'Unclassified'       |
+---------------------------------------+-----------------------------------------+
                                        | Validated NYC Venue[] + QuarantineReport
                                        v
+---------------------------------------------------------------------------------+
| STAGE 4: Schema Contract, Atomic Write & Local CI Gate (npm test)               |
|  - Validate every Venue against versioned schema & invariants                   |
|  - Atomically write src/data/venues.json + bump CATALOG_AS_OF in venues.ts      |
|  - Mac local CI runs `npm test`: blocks schema drift, missing bilt.verified,    |
|    Outside NYC rows, placeholder coords, or duplicates within 300m              |
+---------------------------------------------------------------------------------+
```

### Stage 1: Per-Source Adapters
Each platform has an isolated adapter module (`scripts/adapters/*.cjs`) emitting a common `SourceRecord` shape with raw address components (`street`, `city`, `state`, `zip`), coordinates (`lat`, `lng`, `coordSource`), and typed offer payloads:

- **Curated (`curated_72_full.ts`)**: Parsed via the existing TypeScript AST literal loader (`parseCuratedVenuesSource`). Sets `bilt.source = 'curated'`, `bilt.verified = true` when curated Bilt enrollment is confirmed, and preserves curated `verifiedAt`.
- **inKind**: Reads live/cached inKind dump (via a dedicated fetcher or explicit `--preserve-inkind` fallback flag that preserves each preserved offer's original `verifiedAt`, never stamping today's date onto stale records). Preserves `loc.address.state_code` verbatim.
- **Seated (`fetch_all_seated.cjs`)**: Preserves raw address/state, extracts integer `baseRewardPercentage` and `maxRewardPercentage` (`max >= base`), sets `activationRequired: true`, `bookingRequired: false`, validates `bookingUrl` (`http:`/`https:` only), and stamps `verifiedAt` from the fetch run date.
- **Bilt Rewards Network proxy (`fetch_all_bilt.cjs`)**: Preserves `loc.address.state` (never hardcodes `NY`). Always emits `source: 'rewards-network-proxy'`, `verified: false`, `baseMultiplier`, and `verifiedAt` from the fetch run date.
- **Blackbird (`harvest_blackbird.py` + `geocode_blackbird.cjs`)**: Looks up coordinates in a persistent local JSON cache (`data/geo/blackbird_geocode_cache.json`) backed by free OpenStreetMap Nominatim (`<= 1 req/sec`, descriptive `User-Agent`, NYC viewbox bounded). Never injects `40.7580, -73.9855` or synthetic index-jittered centroids; rows that fail geocoding carry `lat: null, lng: null` so Stage 3 quarantines them cleanly.
- **Resy Rewards (Amex)**: Reads the curated launch list (`source: 'amex-news-2026-11-17'`), preserving its original verification date `verifiedAt: '2026-11-17'` so `src/utils/freshness.ts` evaluates its true age accurately.

### Stage 2: Deterministic Geo Entity Resolution
Replaces `venuesByNormName` with a pure resolver (`scripts/resolve_entities.cjs`):

1. **Brand normalization for matching**: Lowercase, strip diacritics and punctuation, collapse whitespace, and strip trailing location/neighborhood suffixes (e.g., `- SoHo`, `- West Village`, `- Midtown West`, `- Brooklyn`, `NYC`, `New York`) **only** to compute `matchKey` (the canonical display `name` is preserved from the winning source).
2. **Spatial & address gate**: Two records with the same `matchKey` merge if and only if:
   - Both have real coordinates and `haversineMeters(a, b) <= 150`, **and**
   - Street-number compatibility holds: if both have parsed leading house numbers, they must match (or differ only by unit/range on the same block face, e.g., `151` vs `151A`); if one lacks a street number (e.g., geocoded landmark), distance `<= 150m` decides.
3. **Multi-location chain safety**: Two branches of the same brand >150m apart (or with different street numbers) never merge; each receives a deterministic, stable slug (`<brand>-<neighborhood-or-street>`).
4. **Field & offer merge precedence**: Canonical identity fields (`name`, `address`, `lat`, `lng`, `bookingUrl`, `description`) follow `Curated > Seated > inKind > Resy Rewards > Bilt > Blackbird`. Reward programs are unioned; a `verified: true` curated Bilt record is never overwritten by an unverified proxy record.

### Stage 3: NYC Five-Borough Scope, Quarantine & Classification
1. **NTA 2020 polygon & ZIP gate**: Every resolved entity with coordinates is tested against `data/geo/nta2020.json` (262 NYC DCP 2020 NTAs, 150m shoreline snap). An entity enters `src/data/venues.json` only if:
   - It resolves to an NTA inside the five boroughs (`Manhattan`, `Brooklyn`, `Queens`, `Bronx`, `Staten Island`), **and**
   - Its raw state (when present) is `NY`, **and**
   - Its 5-digit ZIP (when present) passes `isNycZip(zip)` and does not conflict with the resolved borough (e.g., Manhattan `100xx–102xx` ZIP with non-Manhattan coords).
2. **Quarantine artifact**: Non-NYC records (NJ, CT, Long Island, Westchester), borough conflicts, and unplaced Blackbird records are written to `data/quarantine.json` (git-ignored or summary-logged) with an explicit `reason` (`outside_nyc`, `non_ny_state`, `borough_zip_conflict`, `unplaced_coordinates`) so nothing disappears silently and maintainers can inspect drops.
3. **Cuisine classification**: `scripts/classifier.cjs` keeps strong-before-weak whole-word matching (tags first, then name) and returns `'Unclassified'` instead of `'American'` when no rule matches. `CuisineType` in `src/types/index.ts` adds `'Unclassified'` (excluded from false `American` filtering while remaining transparent on cards).

### Stage 4: Schema Contract, Atomic Refresh & Local CI Gate
- **Strict validator (`scripts/validate_catalog.cjs`)**: Runs at the end of every build and inside `npm test` (executed by Mac local CI—no `.github/workflows` changes).
- **Atomic refresh (`scripts/refresh_all.sh`)**: Resolves repo root via `$(cd "$(dirname "$0")/.." && pwd)`, uses `node` instead of BSD `sed -i ''` to update `CATALOG_AS_OF` in `src/data/venues.ts` only after validation passes, invokes `scripts/geocode_blackbird.cjs` with its local cache, and fails fast if `npm test` or `npm run build` fails.
- **Fail-closed runtime Bilt guards**: Update `src/utils/calculator.ts:L472,L543`, `src/utils/nextActions.ts:L140`, and `src/components/VenueCard.tsx:L92,L421` to check `venue.bilt?.verified !== true` (instead of `=== false`).

---

## 4. Versioned `Venue` Schema & Provenance Contract

Every generated catalog build emits `src/data/venues.json` conforming to **Catalog Schema v2** (validated against TypeScript types in `src/types/index.ts` and runtime checks in `npm test`):

```ts
export const CATALOG_SCHEMA_VERSION = 2;

export interface OfferProvenance {
  verifiedAt: string;   // Required ISO YYYY-MM-DD (never omitted on active offers)
  expiresAt?: string;   // Optional ISO YYYY-MM-DD
  capNote?: string;
}

export interface BiltRewardV2 extends OfferProvenance {
  available: boolean;
  baseMultiplier: number;
  isNeighborhoodPartner: boolean;
  source: 'curated' | 'rewards-network-proxy'; // Required
  verified: boolean;                           // Required; false for all proxy rows
}

export interface SeatedRewardV2 extends OfferProvenance {
  available: boolean;
  rewardPercentage: number;
  baseRewardPercentage: number;                // Required (integer > 0)
  maxRewardPercentage: number;                 // Required (>= baseRewardPercentage)
  activationRequired: boolean;
  bookingRequired: boolean;
  notes?: string;
}
```

**Catalog-level invariants enforced by `npm test`:**
1. Every `Venue` has unique `id`, non-empty `name`, valid NYC `lat`/`lng` inside `data/geo/nta2020.json` (never `40.758, -73.9855`), `neighborhood !== 'Outside NYC'` and `neighborhood !== 'Area unknown'`, and `cuisine` in the allowed `CuisineType` union (including `'Unclassified'`).
2. Every active offer (`inKind`, `seated`, `bilt`, `blackbird`, `resyRewards`) carries a valid `YYYY-MM-DD` `verifiedAt` date `<= CATALOG_AS_OF`.
3. Every `bilt.available === true` record defines boolean `bilt.verified` and valid `bilt.source`; any `source === 'rewards-network-proxy'` record must have `verified === false`.
4. Every `seated.available === true` record defines `baseRewardPercentage` and `maxRewardPercentage` with `maxRewardPercentage >= baseRewardPercentage`.
5. No two venues share the same normalized brand key within `300m` (enforcing zero duplicate cards).
6. `CATALOG_AS_OF` in `src/data/venues.ts` is a valid ISO date matching the newest `verifiedAt` in `src/data/venues.json` (prevents stale metadata drift).

---

## 5. Failure Classes Made Structurally Impossible

| # | Defect Class | Why It Happens Today | Structural Invariant That Makes It Impossible |
| --- | --- | --- | --- |
| **1** | **Unverified Bilt proxy exposure** | `venues.json` omits `bilt.verified`; UI/calculator check `verified === false`, failing open to confirmed status for all 1,821 Bilt rows. | **Dual lock:** Build validator fails `npm test` if any Bilt record lacks boolean `verified` or sets `verified: true` on `rewards-network-proxy`; runtime checks `venue.bilt?.verified !== true` fail closed even on legacy/partial data. |
| **2** | **Outside NYC & `, NY ` address corruption** | `generate_full_catalog.cjs:L253,L419` hardcode `, NY `, and `Outside NYC` rows are written straight into `venues.json` (758 rows). | **Adapter + polygon gate:** Adapters preserve raw `state` codes; Stage 3 requires an NTA 2020 polygon match, `state === 'NY'`, and NYC ZIP compatibility, routing all non-NYC rows to quarantine. `npm test` rejects any `Outside NYC` or non-NY state row. |
| **3** | **Chain collapse & split cross-platform duplicates** | `venuesByNormName` merges solely by exact name without distance checks, collapsing chains while splitting 54 near-duplicate pairs (52 cross-platform). | **Geo-bounded resolver + 300m CI gate:** Stage 2 strips neighborhood suffixes for matching and requires `<= 150m` Haversine + street-number compatibility. `npm test` fails on any duplicate normalized brand pair within 300m. |
| **4** | **Placeholder Times Square coordinates** | `generate_full_catalog.cjs:L511-L512` assigns `40.7580, -73.9855` to 121 Blackbird rows and `refresh_all.sh` never invokes `geocode_blackbird.cjs`. | **Cached Nominatim + validator ban:** `refresh_all.sh` runs cached free Nominatim geocoding via `geocode_blackbird.cjs`; unplaced rows go to quarantine; `npm test` rejects any record at `(40.758, -73.9855)` or outside NTA 2020 polygons. |
| **5** | **Generator / catalog schema & `CATALOG_AS_OF` drift** | PR #36 updated generator code without regenerating `venues.json`, leaving 709 Seated ranges and 1,821 Bilt flags missing while `CATALOG_AS_OF` stayed at `2026-12-06`. | **Contract test in `npm test`:** Local CI validates the committed `src/data/venues.json` against the TypeScript schema and `CATALOG_AS_OF` on every PR—drifted generator or catalog commits cannot pass tests. |

---

## 6. Incremental Rollout Plan & Rollback Paths

Each post-approval step ships as a standalone, reversible PR (targeting `< 400` changed lines where feasible) that keeps the live app green and functional at every step:

| Step | Scope & Files | Verification Gate | Rollback Path |
| --- | --- | --- | --- |
| **Step 0** *(this PR)* | Merge-blocked **draft PR** adding only `docs/rebuild/catalog-pipeline-and-provenance.md`. | Owner design review; `git diff --stat` shows 1 doc file only. | Close draft PR; zero code impact. |
| **Step 1** | Change `venue.bilt.verified === false` to fail-closed `venue.bilt?.verified !== true` in `calculator.ts`, `nextActions.ts`, `VenueCard.tsx`; add **report-only** catalog schema audit test in `tests/` (logs baseline counts without failing yet) + unit tests for undefined/false/true Bilt verification. | `npm test` & `npm run build` pass; unverified Bilt rows immediately display proxy warnings in UI. | `git revert` Step 1 PR; restores prior UI behavior cleanly. |
| **Step 2** | Extract Stage 1 per-source adapters (`scripts/adapters/*.cjs`) preserving raw state codes, required `bilt.verified`/`bilt.source`, Seated `baseRewardPercentage`/`maxRewardPercentage`, and per-offer `verifiedAt`; update `scripts/classifier.cjs` fallback from `'American'` to `'Unclassified'` and add `'Unclassified'` to `CuisineType`. | Unit tests for every adapter, state parsing, and `'Unclassified'` fallback pass in `npm test`; existing `venues.json` still loads cleanly. | `git revert` Step 2 PR; old generator remains intact until Step 3. |
| **Step 3** | Replace `venuesByNormName` with Stage 2 geo-bounded entity resolver (`<= 150m` + address compatibility + suffix stripping) and Stage 3 NTA 2020 five-borough quarantine (`data/quarantine.json`). | Resolver unit tests (multi-location chains stay separate; suffixed cross-platform duplicates merge; NJ/CT/unplaced rows quarantine) pass in `npm test`. | `git revert` Step 3 PR; previous generator and runtime `dedupe.ts` remain active. |
| **Step 4** | Make `scripts/refresh_all.sh` portable (repo-relative paths, Node atomic `CATALOG_AS_OF` bump), wire cached free Nominatim geocoding in `scripts/geocode_blackbird.cjs`, regenerate `src/data/venues.json` + `CATALOG_AS_OF`, switch the schema/invariant test in `npm test` from report-only to **hard-fail**, and retire `src/utils/dedupe.ts`. | `npm test` (hard-fail invariants: 0 Outside NYC, 0 placeholders, 0 missing `bilt.verified`, 0 duplicates within 300m, matching `CATALOG_AS_OF`) & `npm run build` pass. | `git revert` Step 4 PR; restores prior `venues.json`, `CATALOG_AS_OF`, and `dedupe.ts` atomically. |

---

## 7. Guardrails & Non-Goals

- **Zero new paid services:** Uses only existing source feeds, free NYC Open Data NTA 2020 polygons (`data/geo/nta2020.json`), and free OpenStreetMap Nominatim with local caching.
- **No `.github/workflows` modifications:** All schema and invariant gates run through `npm test` on Mac local CI.
- **No fabricated reward data:** Reward multipliers, Seated ranges, stacking rules, and verification dates must come strictly from source feeds or explicit curated records.
- **Preserves existing user features:** Freshness thresholds (`14d` fresh / `45d` muted / `>45d` hidden in `src/utils/freshness.ts`), card wallet valuation math, and neighborhood chip taxonomy remain unchanged except for the explicit `'Unclassified'` cuisine option and removal of out-of-scope non-NYC rows.
