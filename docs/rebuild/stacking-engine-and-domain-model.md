# Rail-Based Stacking Engine & Domain Model Rebuild

> **Status:** Draft architectural blueprint for owner review (docs-only, zero code diffs)  
> **Baseline Commit:** `e350b4f` (`main`)  
> **Scope:** Replace the imperative `primaryPlatform` branching in `src/utils/calculator.ts`, consolidate 18 duplicated domain rule sites across six files, unify fragmented wallet persistence, and introduce a pure `evaluateVenue(venue, wallet, now) -> VenueEvaluation` projection.

---

## 1. Executive Summary & Problem Statement

Diners currently see incomplete reward stacks, leaked warnings and conflicts, and contradictory card advice because reward calculation and eligibility rules are hardcoded imperatively and duplicated across the codebase:

1. **Imperative platform branches omit valid combinations:** `calculateRankedStacks` (`src/utils/calculator.ts:L328-L651`) evaluates five separate `if` branches keyed by `primaryPlatform` (`inKind`, `Seated`, `Resy Rewards`, `Bilt`, `Blackbird`). Blackbird NFC check-in (`L594-L625`) only composes with Bilt (`L597-L598`) and never composes with Seated, Resy Rewards, or inKind. Across the **3,444 venues** in `src/data/venues.json` (164 Blackbird venues total), this omits **29 Blackbird overlap pairs** across **28 unique venues**:
   - **7** Blackbird + Seated overlaps (e.g., *David Burke Tavern*, *Golden HOF - Korean Bar & Grill*, *Essential By Christophe*)
   - **1** Blackbird + Resy Rewards overlap (*Le Pavillon*)
   - **21** Blackbird + inKind overlaps (e.g., *Employees Only*, *Milady's*, *Momofuku Noodle Bar*)  
   *(Note: David Burke Tavern overlaps both Seated and inKind, giving 29 overlap pairs across 28 unique venues.)*
2. **Venue-wide warnings and conflicts leak across unrelated stacks:** `PROGRAM_EXCLUSIVITY` (`src/utils/calculator.ts:L20-L39`) is a closed three-pair table that omits `inKind` vs `Resy Rewards`, and `detectVenueConflicts` (`L41-L57`) plus the shared `warnings` array (`L420-L439`) attach the exact same `warnings` and `conflicts` arrays to every candidate stack—even when a candidate does not use the capped card or conflicting program.
3. **18 duplicated domain rule sites cause live UI contradictions and PR churn:** Domain rules for conflicts, offer freshness, Seated reward ranges, and card/Rent Day eligibility are duplicated across six files (`src/utils/calculator.ts`, `src/utils/nextActions.ts`, `src/utils/freshness.ts`, `src/App.tsx`, `src/components/VenueCard.tsx`, `src/components/VenueDetailModal.tsx`). At commit `e350b4f`, **8 open PRs** (`#68`, `#71`, `#74`, `#80`, `#81`, `#84`, `#85`, `#88`) collide on `src/utils/calculator.ts` and **6 open PRs** collide on `src/utils/nextActions.ts`.

This document defines a clean, declarative rail-based stacking engine and unified `VenueEvaluation` projection so the owner can approve the target domain architecture once before incremental implementation PRs begin.

---

## 2. Exact Scope of Replacement

Every module, function, and pattern below is replaced or converted into a thin compatibility adapter by this rebuild.

### 2.1 Imperative Stacking Branches & Venue-Wide Conflict/Warning Lists

| Current Artifact | Location | What It Does Today | Why It Is Replaced |
| --- | --- | --- | --- |
| `PROGRAM_EXCLUSIVITY` | `src/utils/calculator.ts:L20-L39` | Closed 3-pair array (`inKind`/`Bilt`, `inKind`/`Seated`, `Seated`/`Book`) | Omits `inKind` vs `Resy Rewards`; cannot express rail-level tender/channel exclusivity |
| `detectVenueConflicts` | `src/utils/calculator.ts:L41-L57` | Evaluates conflicts once per venue and returns a single array | Attached verbatim to every candidate stack (`L460, L507, L535, L588, L622, L642`), leaking conflicts onto non-conflicting plays |
| Shared `warnings` builder | `src/utils/calculator.ts:L420-L439` | Builds one `warnings` array (`RENT_DAY_CAP_WARNING` + all active `offer.capNote` values) | Attached verbatim to every candidate stack (`L459, L506, L534, L587, L621, L641`), leaking Rent Day and offer caps onto unrelated plays (e.g., Resy Rewards using Amex Gold) |
| Five `primaryPlatform` branches in `calculateRankedStacks` | `src/utils/calculator.ts:L328-L651` | Hardcoded imperative blocks for `inKind` (`L444-L463`), `Seated` (`L465-L510`), `Resy Rewards` (`L512-L538`), `Bilt` (`L540-L591`), `Blackbird` (`L593-L625`), and `Direct Card` (`L627-L646`) | Forces manual pairwise `if` combinations; omits Blackbird check-in on 29 overlap pairs (7 Seated, 1 Resy Rewards, 21 inKind) |

### 2.2 All 18 Duplicated Domain Rule Sites Across Six Files

#### A. Program Conflict Rules (4 sites)
1. `src/utils/calculator.ts:L20-L57` — `PROGRAM_EXCLUSIVITY` table and `detectVenueConflicts` venue-level conflict evaluator.
2. `src/utils/nextActions.ts:L93-L106`, `L119-L128`, `L162-L167`, `L206-L212` — Re-implements `inKind` vs `Bilt`/`Seated` and `Seated` `bookingRequired` vs third-party `bookingUrl` conflict checks independently from `calculator.ts`.
3. `src/components/VenueCard.tsx:L145-L162` — Re-filters `stack.conflicts` by `code` (`inkind-vs-card-linked`, `seated-booking-vs-third-party`) and re-synthesizes `conflictPills` and `conflictWarningSummary` strings.
4. `src/components/VenueDetailModal.tsx:L57-L70`, `L189-L219`, `L284-L294` — Re-filters `stack.conflicts` by `code` and reconstructs conflict warning copy and grouped-actions display logic.

#### B. Freshness Gating & Offer Visibility (6 sites)
5. `src/utils/freshness.ts:L54-L95` (and `L145-L263`) — `offerFreshnessState`, `namedActiveOffers`, `relevantOffers`, and `evaluateVenueFreshness` (with verified thresholds `FRESH_DAYS = 14`, `STALE_DAYS = 45` at `L11-L12`).
6. `src/utils/calculator.ts:L44-L48` — Local `active()` helper inside `detectVenueConflicts` calling `offerFreshnessState(offer, asOf, now) !== 'hidden'`.
7. `src/utils/calculator.ts:L338`, `L375-L413` — `venueFreshnessState` check plus five inline `offerFreshnessState(...) !== 'hidden'` checks for `inKind`, `seated`, `bilt`, `resyRewards`, and `blackbird`.
8. `src/utils/nextActions.ts:L85-L91` — Local `isOfferVisible()` helper repeating the same five `offerFreshnessState(...) !== 'hidden'` checks.
9. `src/components/VenueCard.tsx:L54-L65` — Calls `evaluateVenueFreshness(venue, asOf, now)` inside the card render path (plus fallback `calculateBestStack` at `L66`).
10. `src/components/VenueDetailModal.tsx:L46`, `L53-L54` — Independently calls `venueFreshnessState(venue, asOf, now)`, `visibleActions(..., freshness)`, and `venueRewardTermsLine(venue, asOf, now)`.

#### C. Seated Reward Range Formatting (3 sites)
11. `src/utils/calculator.ts:L467-L470` — Derives `baseReward = venue.seated.baseRewardPercentage ?? venue.seated.rewardPercentage`, `maxReward`, `hasRange`, and `rateDisplay`.
12. `src/utils/nextActions.ts:L116-L118` — Repeats `base`, `max`, and `rateText` formatting for Seated action copy.
13. `src/components/VenueCard.tsx:L409-L413` — Repeats `base`, `max`, and `rateLabel` formatting for the Seated platform badge.

#### D. Card Selection, Rent Day, and Card-ID Checks (5 sites)
14. `src/utils/calculator.ts:L308-L327` — `pickBestDiningCard` filters `c.enabled !== false`, checks `card.id === 'bilt'` + `rentDayMultiplier > diningMultiplier`, and returns `null` when all cards are disabled (contradicting `WalletModal.tsx:L186`).
15. `src/utils/calculator.ts:L339-L363` — `calculateRankedStacks` re-filters `activeCards`, computes `hasRentDayCard` / `effectiveRentDay` / `isRentDayWinner`, and runs a separate loop for `bestAmex`.
16. `src/utils/nextActions.ts:L81-L83`, `L145-L156`, `L171-L174` — Hardcodes `activeAmexGold = activeCards.find((c) => c.id === 'amex-gold')`, calls `pickBestDiningCard(userCards, isRentDay)` **without** custom `valuations`, and hardcodes `bestCardEntry?.card.id === 'bilt'` with fallback `isRentDay ? 6 : 3`.
17. `src/App.tsx:L124-L137` — Re-filters `cards.filter((c) => c.enabled !== false)` and `cards.some((c) => c.enabled !== false && Boolean(c.rentDayMultiplier))` for `activeCardCount`, `hasBiltCard`, and auto-disabling `isRentDay`.
18. `src/components/VenueCard.tsx:L68-L69`, `L133-L138`, `L421-L427` — Hardcodes `userCards.find((c) => c.id === 'bilt' && c.enabled !== false)`, `userCards.some((c) => c.id === 'amex-gold' && c.enabled !== false)`, and re-computes `showBiltRentDay` and Bilt badge multipliers (`activeBiltCard.diningMultiplier ?? 3`).

*(Additional UI drift site eliminated by the unified projection: `src/App.tsx:L568-L573` filters platforms against raw `venue.<program>.available` flags rather than eligible computed stacks, and `src/components/VenueDetailModal.tsx:L53` omits `valuations` when calling `venueNextActions`.)*

### 2.3 Fragmented Wallet Persistence & State

| Key / State | Location | Current Responsibility |
| --- | --- | --- |
| `CARDS_STORAGE_KEY` (`dining_arbitrage_cards_v1`) | `src/utils/storage.ts:L9` | Legacy v1 card array (migrated on read at `L66-L77`) |
| `CARDS_V2_KEY` (`dining_arbitrage_cards_v2`) | `src/utils/storage.ts:L10` | Active card list + custom cards + multipliers |
| `VALUATIONS_KEY` (`dining_arbitrage_valuations_v1`) | `src/utils/storage.ts:L11` | Custom `PointValuations` (CPP overrides) |
| `WALLET_CONFIRMED_KEY` (`dining_arbitrage_wallet_confirmed_v1`) | `src/utils/storage.ts:L12` | Boolean onboarding confirmation flag |
| `isRentDay` (+ `rentDayDate`) in `VIEW_STATE_KEY` | `src/utils/storage.ts:L8,L158-L171`, `src/App.tsx:L93,L119-L137` | Stored inside view-filter state and wired separately from `cards` and `valuations` in `App.tsx` |

---

## 3. Declarative Rail-Based Stacking Algebra

Instead of enumerating hardcoded platform combinations, the new engine models dining rewards as **four orthogonal rails**. A candidate stack is a selection of at most one option per single-slot rail plus any compatible subset of multi-slot rails, filtered by declarative conflict predicates.

### 3.1 The Four Orthogonal Rails

| Rail | Cardinality | Mechanic | Current Programs / Options Mapped to This Rail |
| --- | --- | --- | --- |
| `booking` | `0..1` | Reservation-channel offer that dictates *where* the table is booked | `booking:resy-rewards` (book in Resy iOS Rewards tab; `+bonusMultiplier` Amex MR, default `4` from `calculator.ts:L516`), `booking:seated` (when `venue.seated.bookingRequired === true`, requires booking in Seated app), `booking:third-party` (venue `bookingUrl` utility link) |
| `checkin` | `0..1` | Arrival-time mechanic independent of payment tender | `checkin:blackbird` (tap Blackbird NFC puck at host/table to earn `venue.blackbird.flyEarn` `$FLY`, valued at verified `FLY_CENTS_PER_TOKEN = 1.0` over `referenceCheckDollars` defaulting to `REFERENCE_CHECK_DOLLARS = 100` from `calculator.ts:L76,L81`) |
| `payment` | `1` | How the bill is settled at the table | `payment:inkind` (pay in-app with inKind credit for `venue.inKind.bonusPercentage`% bonus + card earn on credit purchase), `payment:direct-card` (pay directly with highest-yielding eligible `CardProfile`, or `none` if empty wallet policy yields no card) |
| `cardLinked` | `0..N` | Passive network-linked dining bonuses triggered automatically when paying with a linked card | `cardLinked:bilt` (`venue.bilt.baseMultiplier`x Bilt Points, valued via `getPointCpp('Bilt Points', wallet.valuations)`), `cardLinked:seated` (`baseRewardPercentage ?? rewardPercentage`, with optional `maxRewardPercentage` range display, activated monthly in Seated with a linked card) |

### 3.2 Verified Constants & Math (Zero Fabricated Rules)

All numeric defaults and bounds are preserved verbatim from `src/utils/calculator.ts` and `src/utils/freshness.ts`:

- **Default point valuations (`DEFAULT_POINT_VALUATIONS`, `calculator.ts:L63-L69`):**
  - `'Amex MR': 2.0`, `'Bilt Points': 1.8`, `'Chase UR': 2.0`, `'CapOne Miles': 1.8`, `'Cash Back': 1.0`
- **Blackbird `$FLY` conversion (`calculator.ts:L76,L81,L596`):**
  - `FLY_CENTS_PER_TOKEN = 1.0` (100 `$FLY` = `$1.00`), `REFERENCE_CHECK_DOLLARS = 100`, `flyPct = roundPercent((flyEarn * FLY_CENTS_PER_TOKEN) / wallet.referenceCheckDollars)`
- **Clamping bounds (`calculator.ts:L83-L86`):**
  - `MIN_MULTIPLIER = 0.5`, `MAX_MULTIPLIER = 20`, `MIN_VALUATION_CPP = 0.5`, `MAX_VALUATION_CPP = 5.0`
- **Rent Day cap & crossover (`calculator.ts:L12-L17`):**
  - Bilt Rent Day 2x caps at 1,000 bonus points (`$333.33` spend); Amex Gold wins above `$692.31`.
- **Freshness thresholds (`freshness.ts:L11-L12`):**
  - `fresh` (`<= 14` days), `muted` (`<= 45` days), `hidden` (`> 45` days or `isOfferExpired === true`).
- **Rounding (`calculator.ts:L155-L157,L418`):**
  - `roundPercent(v) = Math.round(v * 10) / 10`; Bilt bonus percent uses `Math.round(baseMultiplier * biltCpp)` (or exact parity with `calculator.ts:L418` during strangler-fig parity testing).

### 3.3 Rail Descriptor & Candidate Generation

Each program registers a single `RailDescriptor` in `src/domain/rails.ts`:

```ts
export type RailKind = 'booking' | 'checkin' | 'payment' | 'cardLinked';

export type RailId =
  | 'booking:resy-rewards'
  | 'booking:seated'
  | 'checkin:blackbird'
  | 'payment:inkind'
  | 'payment:direct-card'
  | 'cardLinked:bilt'
  | 'cardLinked:seated';

export interface ActiveRailContribution {
  railId: RailId;
  railKind: RailKind;
  program: 'inKind' | 'Seated' | 'Bilt' | 'Blackbird' | 'Resy Rewards' | 'Direct Card';
  /** Additive return in percentage points (computed from venue offer + wallet valuations). */
  percentContribution: number;
  /** Optional card-network constraint (e.g., Resy Rewards requires an enabled Amex MR card). */
  requiredCardPredicate?: (card: CardProfile) => boolean;
  /** Offer-scoped warnings (e.g., offer.capNote) attached ONLY when this rail is in the stack. */
  warnings: RecommendationWarning[];
  /** Human-readable step fragment for directive/details/nextActions synthesis. */
  stepSummary: string;
  /** Unverified / proxy flag (e.g., venue.bilt.verified === false). */
  unverified?: boolean;
}
```

**Candidate generation algorithm (`src/domain/stackEngine.ts`):**
1. **Freshness & membership gate:** Extract active rail contributions for the venue where `offer.available === true`, `offerFreshnessState(offer, asOf, now) !== 'hidden'`, and the program is enabled in `wallet.memberships`. If venue freshness is `'hidden'`, short-circuit with the withheld stale-terms recommendation.
2. **Cartesian composition over active rails:**
   - Choose `payment` ∈ `{ 'payment:direct-card', ...(inKindActive ? ['payment:inkind'] : []) }`
   - Choose `booking` ∈ `{ null, ...(resyActive ? ['booking:resy-rewards'] : []), ...(seatedBookingRequired ? ['booking:seated'] : []) }`
   - Choose `checkin` ∈ `{ null, ...(blackbirdActive ? ['checkin:blackbird'] : []) }`
   - Choose `cardLinked` subset ⊆ `{ ...(biltActive ? ['cardLinked:bilt'] : []), ...(seatedActive ? ['cardLinked:seated'] : []) }`
3. **Conflict predicate filter:** Discard any candidate combination that violates a blocking conflict predicate (Section 4).
4. **Tender card resolution:** For each surviving candidate, resolve the highest-yielding eligible `CardProfile` from `wallet` that satisfies all `requiredCardPredicate` constraints in the candidate's active rails (e.g., `booking:resy-rewards` restricts card selection to enabled Amex MR cards; if none exist, that candidate is ineligible and discarded).
5. **Dominance pruning & ranking:** Within each primary tender/channel group, prune strictly dominated subsets (e.g., if `payment:direct-card + cardLinked:seated + cardLinked:bilt + checkin:blackbird` is legal, do not emit suboptimal partial subsets with the exact same payment/booking tender unless needed for platform-scoped comparison), compute `rawPercentValue`, attach stack-scoped warnings and conflicts, and sort descending by `rawPercentValue`.

**Result on the 29 Blackbird overlaps:** Because `checkin:blackbird` lives on the orthogonal `checkin` rail and has no conflict predicate against `payment:inkind`, `cardLinked:seated`, `booking:resy-rewards`, or `cardLinked:bilt`, it composes automatically with all four without a single pairwise `if` branch.

---

## 4. Explicit Conflict Predicates & Stack-Scoped Warnings

### 4.1 Declarative Conflict Predicate Table

Conflicts are evaluated **per candidate stack** against its `activeRails: Set<RailId>` and the venue's utility actions (`bookingUrl`):

```ts
export interface ConflictPredicate {
  id: string;
  code: 'inkind-vs-card-linked' | 'inkind-vs-resy-rewards' | 'seated-booking-vs-third-party';
  /** Blocking predicates prevent a candidate stack from combining both rails. */
  mode: 'blocking' | 'advisory';
  /** Returns true when the pair of rails/capabilities conflicts. */
  matches: (ctx: {
    activeRails: ReadonlySet<RailId>;
    venueActiveRails: ReadonlySet<RailId>;
    hasThirdPartyBookingUrl: boolean;
  }) => boolean;
  /** True when the conflict should be surfaced as a warning pill on THIS specific candidate stack. */
  appliesToStack: (activeRails: ReadonlySet<RailId>) => boolean;
  programs: [string, string];
  label: string;
  detail: string;
}
```

| Conflict Rule | Code | Mode | Condition | Surfaced On |
| --- | --- | --- | --- | --- |
| inKind vs Bilt Dining | `inkind-vs-card-linked` | `blocking` | `payment:inkind` cannot combine with `cardLinked:bilt` (inKind settles via app credit, forfeiting card-linked Bilt earn) | Stacks activating `payment:inkind` or `cardLinked:bilt` at venues where both are active |
| inKind vs Seated | `inkind-vs-card-linked` | `blocking` | `payment:inkind` cannot combine with `cardLinked:seated` (inKind settles via app credit, forfeiting Seated card-linked earn) | Stacks activating `payment:inkind` or `cardLinked:seated` at venues where both are active |
| inKind vs Resy Rewards | `inkind-vs-resy-rewards` | `blocking` | `payment:inkind` cannot combine with `booking:resy-rewards` (Resy Rewards requires direct Amex card settlement, which inKind app credit bypasses) | Stacks activating `payment:inkind` or `booking:resy-rewards` at venues where both are active |
| Seated booking vs third-party `bookingUrl` | `seated-booking-vs-third-party` | `advisory` | `booking:seated` (`venue.seated.bookingRequired === true`) conflicts with third-party `venue.bookingUrl` (`Book` utility action) | Only stacks that include Seated (and the `Book` venue action); never leaked onto inKind-only or Bilt-only stacks |

### 4.2 Stack-Scoped Warnings

Warnings are attached strictly from the rails and card **actually used** by each candidate stack:

- **`rent-day-cap` (`calculator.ts:L12-L17`):** Attached **only** to candidates where `wallet.isRentDay === true` AND the candidate's resolved tender card has `rentDayMultiplier > diningMultiplier` (i.e., Bilt Mastercard on Rent Day). A `Resy Rewards` stack using Amex Gold or a `Direct Card` stack with no Bilt card never receives `rent-day-cap`.
- **`offer-cap` (`calculator.ts:L424-L439`):** Attached **only** when an offer's `capNote` belongs to a rail present in that candidate's `activeRails`. An inKind cap note never leaks onto a Seated + Bilt stack, and vice versa.
- **`stale-terms` (`calculator.ts:L387-L391`):** Attached **only** when venue freshness is `'hidden'`.

---

## 5. Unified `WalletConfig` & Single `VenueEvaluation` Projection

### 5.1 Versioned `WalletConfig` Model

Replace the four scattered storage keys (`CARDS_STORAGE_KEY`, `CARDS_V2_KEY`, `VALUATIONS_KEY`, `WALLET_CONFIRMED_KEY`) and detached `isRentDay` state with one versioned domain model:

```ts
export type EmptyWalletPolicy = 'zero-card-earn' | 'fallback-all-cards';

export interface ProgramMemberships {
  inKind: boolean;
  seated: boolean;
  bilt: boolean;
  blackbird: boolean;
  resyRewards: boolean;
}

export interface WalletConfig {
  version: 1;
  cards: CardProfile[];
  valuations: PointValuations;
  memberships: ProgramMemberships;
  /** Defaults to REFERENCE_CHECK_DOLLARS (100) from src/utils/calculator.ts:L81. */
  referenceCheckDollars: number;
  /** Rent Day toggle (defaults to isNycRentDay(now) when an enabled card has rentDayMultiplier). */
  isRentDay: boolean;
  /** Single source of truth for behavior when every card has enabled === false. */
  emptyWalletPolicy: EmptyWalletPolicy;
  /** Onboarding confirmation flag (replaces standalone WALLET_CONFIRMED_KEY reads in UI). */
  confirmed: boolean;
}
```

**Empty-wallet policy resolution:** `WalletConfig.emptyWalletPolicy` defaults to `'zero-card-earn'` (matching current `pickBestDiningCard` math at `calculator.ts:L313` and `Direct Card` 0% back at `L632-L635`), and `WalletModal.tsx` reads the same policy helper to render accurate banner copy ("All cards are off. Card earn is 0% until you enable at least one card.") instead of contradicting the calculator.

### 5.2 Pure `evaluateVenue(venue, wallet, now)` Projection

One pure, deterministic function computes everything any view or filter needs for a venue:

```ts
export interface RankedStack extends Recommendation {
  /** Exact rails composed in this legal stack (e.g., ['payment:direct-card', 'cardLinked:seated', 'checkin:blackbird']). */
  activeRails: RailId[];
  /** Every platform represented in this stack (e.g., ['Seated', 'Bilt', 'Blackbird']). */
  platforms: Array<'inKind' | 'Seated' | 'Bilt' | 'Blackbird' | 'Resy Rewards' | 'Direct Card'>;
  /** Resolved tender card used by this stack, or null when no card applies. */
  resolvedCard: EvaluatedCard | null;
}

export interface VenueEvaluation {
  venueId: string;
  /** Ranked legal stacks, sorted by rawPercentValue descending; never empty. */
  rankedStacks: RankedStack[];
  /** Convenience pointer to rankedStacks[0]. */
  bestStack: RankedStack;
  /** Platforms that appear in at least one eligible, non-hidden ranked stack for the current wallet. */
  eligiblePlatforms: ReadonlySet<string>;
  /** Single-pass freshness metadata (freshness state, effectiveVerifiedAt, termsLine, visibleOffers). */
  freshness: VenueFreshnessEvaluation;
  /** Precomputed, wallet- and valuation-aware next actions derived from the same evaluation pass. */
  nextActions: ProgramAction[];
  /** Precomputed conflict groupings for detail modal rendering. */
  actionGroups: {
    showGrouped: boolean;
    cardLinked: ProgramAction[];
    inAppExclusive: ProgramAction[];
    venueUtility: ProgramAction[];
    inKindConflictTargets: string[];
  };
}

export function evaluateVenue(
  venue: Venue,
  wallet: WalletConfig,
  now: Date = new Date(),
  options?: { asOf?: string | Date; mapsUrl?: string }
): VenueEvaluation;
```

### 5.3 Strict Consumer Boundary

Once cutover completes (Step 5), **zero** UI components compute domain math, freshness, conflict parsing, or card lookups:

- **`src/App.tsx`:** Memoizes `Map<string, VenueEvaluation>` over `VENUES` keyed by `[wallet, now]`. Platform filtering reads `evaluation.eligiblePlatforms.has(platformFilter)` instead of raw `venue.<program>.available` flags.
- **`src/components/VenueCard.tsx`:** Receives `evaluation` (and scoped `stack` / `higherOverallStack`). Reads `evaluation.freshness`, `stack.warnings`, `stack.conflicts`, and preformatted badge labels directly; removes `evaluateVenueFreshness`, `calculateBestStack`, hardcoded `id === 'bilt'` / `id === 'amex-gold'` checks, and Seated range re-formatting.
- **`src/components/VenueDetailModal.tsx`:** Receives `evaluation`. Renders `evaluation.rankedStacks`, `evaluation.nextActions`, `evaluation.actionGroups`, and `evaluation.freshness.termsLine` directly; removes `venueFreshnessState`, `venueRewardTermsLine`, `venueNextActions`, and conflict re-parsing.
- **`src/components/WalletModal.tsx`:** Edits `WalletConfig` directly and derives empty-wallet banner copy from `wallet.emptyWalletPolicy`.
- **`src/utils/nextActions.ts`:** Becomes a pure formatter invoked inside `evaluateVenue` (with a thin legacy wrapper preserved until cutover) using the exact same `WalletConfig` and `EvaluatedCard` as the stack ranker.

---

## 6. Six Structural Failure Classes Eliminated by Construction

| # | Failure Class (Current Code) | Why Patching Fails | Why It Becomes Impossible by Construction |
| --- | --- | --- | --- |
| 1 | **Silent omission of orthogonal combinations:** Blackbird check-in omitted on 29 overlap pairs (7 Seated, 1 Resy Rewards, 21 inKind) in `calculator.ts:L328-L651` | Adding another `if (blackbirdActive)` block inside each platform branch scales as $O(2^n)$ and collides across PRs | Candidate generation takes the Cartesian product of active rails (`booking × checkin × payment × 2^cardLinked`) filtered by declarative conflict predicates. Any orthogonal rail composes automatically with every non-conflicting rail. |
| 2 | **Warning and conflict leakage onto unrelated stacks:** `calculator.ts:L420-L441` attaches one venue-wide `warnings` and `conflicts` array to every candidate | Ad-hoc filtering in `VenueCard.tsx` and `VenueDetailModal.tsx` drifts from calculator logic | Warnings and conflicts are derived per candidate strictly from `candidate.activeRails` and `candidate.resolvedCard`. A stack cannot carry a warning or conflict for a rail or card it does not activate. |
| 3 | **All-cards-off contradiction:** `WalletModal.tsx:L180-L188` claims rankings fall back to all configured cards while `calculator.ts:L308-L327` returns `null` (0% back) | Fixing copy in one place or math in another leaves no shared contract | One `WalletConfig.emptyWalletPolicy` field drives both tender resolution in `stackEngine.ts` and the banner message in `WalletModal.tsx`. |
| 4 | **Custom valuation drift between stacks and next actions:** `VenueDetailModal.tsx:L47-L54` passes `valuations` to `calculateRankedStacks` but omits it when calling `venueNextActions` (`nextActions.ts:L83`) | Any new caller of `venueNextActions` can forget an optional parameter | `evaluateVenue(venue, wallet, now)` computes both `rankedStacks` and `nextActions` from the single `WalletConfig` object in one call. Callers never invoke `venueNextActions` separately. |
| 5 | **Raw-flag platform filter drift:** `App.tsx:L568-L573` filters on `venue.<program>.available`, showing venues whose offer is expired/hidden or ineligible (e.g., Resy Rewards with no Amex MR card enabled) | Duplicating freshness and card-eligibility checks inside `App.tsx` adds a 7th freshness site | Platform filtering checks `evaluation.eligiblePlatforms.has(platformFilter)`, which is computed directly from the non-hidden, wallet-eligible `rankedStacks`. |
| 6 | **8-file edit tax for adding a new program:** Adding one program currently requires edits across `types/index.ts`, `calculator.ts`, `nextActions.ts`, `freshness.ts`, `storage.ts`, `App.tsx`, `FilterBar.tsx`, and `VenueCard.tsx` (plus `VenueDetailModal.tsx`) | Imperative switch/if chains scatter program knowledge across every layer | Adding a new program requires registering one `RailDescriptor` and its `ConflictPredicate` entries in `src/domain/`. Freshness inspection, stack composition, `eligiblePlatforms`, and filter options derive from the rail registry. |

---

## 7. Five-Step Strangler-Fig Migration Plan

After owner approval of this blueprint, implementation proceeds as **five sequential, standalone PRs**. Every PR:
- Changes **fewer than 400 lines** (keeping automated review fast and mergeable).
- Keeps **all existing tests green** without deleting or weakening any assertion.
- Introduces **zero** new dependencies, paid services, or CI/config changes.
- Preserves legacy exports until Step 5 cutover.

| Step | PR Scope & New/Modified Files | Line Budget | Compatibility & Verification |
| --- | --- | --- | --- |
| **Step 1** | **Unified `WalletConfig` & Storage Adapter** — Add `src/domain/wallet.ts` (`WalletConfig`, `EmptyWalletPolicy`, `resolveWalletCard`, `getEmptyWalletNotice`) and a `WalletConfig` load/save adapter in `src/utils/storage.ts` backed by existing `localStorage` keys (`CARDS_V2_KEY`, `VALUATIONS_KEY`, `WALLET_CONFIRMED_KEY`, `VIEW_STATE_KEY`). | ~200–280 lines | All existing `storage.ts` exports remain intact. Add unit tests in `tests/wallet.test.ts` covering migration from legacy keys, `emptyWalletPolicy`, and cross-tab consistency. Run `npm test` + `npm run build`. |
| **Step 2** | **Declarative Rail Engine & Conflict Predicates** — Add `src/domain/rails.ts` (rail descriptors & conflict predicate table) and `src/domain/stackEngine.ts` (Cartesian rail composer, tender card resolver, stack-scoped warnings/conflicts). | ~300–380 lines | Pure additive module; zero changes to `calculator.ts` or UI. Add `tests/stackEngine.test.ts` covering all 29 Blackbird overlap pairs (7 Seated, 1 Resy Rewards, 21 inKind), `inKind` vs `Resy Rewards` exclusivity, stack-scoped warnings, and existing `tests/calculator.test.ts` fixtures. |
| **Step 3** | **Single `evaluateVenue` Projection** — Add `src/domain/evaluateVenue.ts` producing `VenueEvaluation` (ranked stacks, `eligiblePlatforms`, single-pass freshness via `evaluateVenueFreshness`, wallet/valuation-aware `nextActions`, and `actionGroups`). | ~220–300 lines | Pure additive module. Add `tests/evaluateVenue.test.ts` verifying parity against existing outputs, custom valuation propagation into `nextActions`, `eligiblePlatforms` filtering on expired/ineligible offers, and zero warning leakage. |
| **Step 4** | **Thin Compatibility Adapters** — Refactor `calculateRankedStacks`, `calculateBestStack`, `detectVenueConflicts` (`src/utils/calculator.ts`) and `venueNextActions` (`src/utils/nextActions.ts`) to delegate to `evaluateVenue`. | ~220–320 lines | Public function signatures and return types remain 100% backward-compatible for all existing callers and tests. Existing `tests/calculator.test.ts` and `tests/nextActions.test.ts` pass untouched; extend tests for Blackbird stacking and stack-scoped warnings. |
| **Step 5** | **UI Cutover & Removal of Duplicated Rules** — Migrate `src/App.tsx`, `src/components/VenueCard.tsx`, `src/components/VenueDetailModal.tsx`, and `src/components/WalletModal.tsx` to consume `WalletConfig` and `VenueEvaluation` directly; remove raw-flag platform filtering (`App.tsx:L568-L573`), component-level freshness/card-ID/range logic, and contradictory empty-wallet copy. | ~250–350 lines | All component and integration tests (`tests/venueCard.test.tsx`, `tests/venueUi.test.tsx`, `tests/storage.test.ts`, etc.) pass green; verify `npm test` and `npm run build`. |

---

## 8. Non-Goals & Guardrails

- **No fabricated reward data:** This rebuild introduces zero new reward rates, point valuations, cap thresholds, or unverified stacking claims. All values come strictly from `src/utils/calculator.ts`, `src/utils/freshness.ts`, `src/data/venues.ts`, and `src/data/venues.json`.
- **No external services or dependencies:** Pure TypeScript domain modules using existing project tooling only.
- **No catalog schema breaking changes:** `src/data/venues.json` and `Venue` offer fields remain backward-compatible throughout all five migration steps.
- **No test weakening:** Every existing test assertion in `tests/` stays intact; new behavior (such as Blackbird overlap stacking and stack-scoped warnings) is verified by additive unit tests.
