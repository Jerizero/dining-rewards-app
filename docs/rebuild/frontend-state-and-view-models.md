# Frontend Rebuild Spec: Precomputed `VenueViewModel` and Unified Hooks

- **Status:** Draft — awaiting owner review and approval before any implementation PR opens
- **Baseline commit:** `e350b4f` (`main`)
- **Scope:** Frontend state orchestration, view-model projection, and presentation boundaries in `src/`
- **Non-goals:** No changes to `src/utils/calculator.ts` reward math or stacking rules, no new runtime dependencies, no new paid services, and no production code changes in this PR.

## 1. Context and Problem Statement

Core UI modules in `dining-rewards-app` currently mix state orchestration, `localStorage` persistence, geolocation concurrency, domain freshness/conflict math, and JSX rendering in the same files. At commit `e350b4f`, this coupling has turned four files into a recurring merge bottleneck:

| File | Size (at `e350b4f`) | Open PRs Touching File | 30-Day Commits | Why Changes Collide Here |
| --- | ---: | ---: | ---: | --- |
| `src/App.tsx` | 932 LOC (933 lines) | **19 of 28** | 32 | Owns wallet state, filter state, `PersistedViewState` sync, geolocation, hidden venues, undo toast, focus restoration, stack memoization, platform filtering, pagination, and modal wiring. |
| `src/components/VenueCard.tsx` | 468 LOC (469 lines) | **14 of 28** | 26 | Mixes card layout with inline `evaluateVenueFreshness`, hardcoded card IDs (`'bilt'`, `'amex-gold'`), inline conflict-code parsing, and inline Bilt Rent Day multiplier math. |
| `src/components/VenueDetailModal.tsx` | 322 LOC (323 lines) | **14 of 28** | 10 | Duplicates `isOpenNow`, `venueFreshnessState`, conflict-code filtering, and next-action grouping inside the modal render body. |
| `src/components/FilterBar.tsx` | 239 LOC (240 lines) | **11 of 28** | 15 | Receives 15 prop-drilled filter values and callbacks from `src/App.tsx`. |

Four open PRs (`#61`, `#93`, `#95`, and `#97`) are already in `CONFLICTING` state because unrelated wallet, filter, freshness, and card-display changes must edit overlapping line ranges in `src/App.tsx`, `src/components/VenueCard.tsx`, and `src/components/VenueDetailModal.tsx`.

**Hypothesis:** Moving all venue display derivation into one pure `buildVenueViewModel` mapper and splitting `src/App.tsx` orchestration into two focused hooks (`useWalletStore` and `useFeedQuery`) eliminates UI-vs-domain drift structurally and shrinks future PR footprints to isolated, non-overlapping modules.

## 2. What to Replace (Verified Current State)

Every item below cites the exact file and line range at commit `e350b4f` to replace during migration.

### 2.1 Monolithic State and Persistence Orchestration in `src/App.tsx`

- **Target to replace:** `src/App.tsx:L68-L620` (and imports at `src/App.tsx:L19-L40`).
- **Fragmented wallet persistence across four `localStorage` keys:**
  - `src/utils/storage.ts:L9-L12` defines `CARDS_STORAGE_KEY` (`dining_arbitrage_cards_v1`), `CARDS_V2_KEY` (`dining_arbitrage_cards_v2`), `VALUATIONS_KEY` (`dining_arbitrage_valuations_v1`), and `WALLET_CONFIRMED_KEY` (`dining_arbitrage_wallet_confirmed_v1`).
  - `src/App.tsx:L19-L23` imports all four keys directly into the root component, and `src/App.tsx:L119-L131` manages `cards`, `valuations`, `walletConfirmed`, `activeCardCount`, and `hasBiltCard` as separate React state hooks.
  - `src/App.tsx:L255-L266` manually listens to all four keys in one monolithic `window` `storage` event handler alongside `HIDDEN_KEY` and `VIEW_STATE_KEY`.
  - `src/App.tsx:L312-L371` duplicates `saveWalletCards(...)`, `markWalletConfirmed()`, and `setWalletConfirmed(true)` across five separate wallet mutation handlers.
- **Interleaved feed, persistence, geolocation, and pagination logic:**
  - `src/App.tsx:L70-L93` lazily hydrates `PersistedViewState` and keeps seven separate `useState` hooks plus `dirtyViewFieldsRef` and `lastKnownViewStateRawRef`.
  - `src/App.tsx:L139-L147` and `src/App.tsx:L375-L454` embed geolocation concurrency guards (`isMountedRef`, `locationInFlightRef`, `locationRequestIdRef`, `clearLocationEpochRef`) and `resolveEffectiveSortMode` directly in `App`.
  - `src/App.tsx:L156-L186` manages pagination (`visibleCount`) and the 60-second / `visibilitychange` `now` clock refresh.
  - `src/App.tsx:L196-L309` manually wires `syncStaleViewStateBeforeWrite` and `persistViewDelta` into every filter setter.

### 2.2 Raw Platform Flag Filtering Bypassing Computed Stacks

- **Target to replace:** `src/App.tsx:L534-L605`, specifically `src/App.tsx:L569-L573`.
- `src/App.tsx:L534-L540` precomputes `venueRankedStacks` via `calculateRankedStacks(venue, cards, isRentDay, valuations)` (notably without passing `App`'s memoized `now`).
- Inside `filteredVenues`, `src/App.tsx:L569-L573` filters venues by raw catalog flags:
  ```ts
  if (platformFilter === 'inKind' && !venue.inKind?.available) continue;
  if (platformFilter === 'Seated' && !venue.seated?.available) continue;
  if (platformFilter === 'Bilt' && !venue.bilt?.available) continue;
  if (platformFilter === 'Blackbird' && !venue.blackbird?.available) continue;
  if (platformFilter === 'Resy Rewards' && !venue.resyRewards?.available) continue;
  ```
- Meanwhile, `calculateRankedStacks` (`src/utils/calculator.ts:L399-L413`) excludes any offer where `offerFreshnessState(offer, asOf, now) === 'hidden'` (expired or older than 45 days). When a venue has an expired/stale offer on the selected platform, `App.tsx:L569-L573` still admits the venue, and `selectScopedStack(rankedStacks, platformFilter)` (`src/utils/calculator.ts:L653-L665`) silently falls back to `overallBest` (another platform or `'Direct Card'`).

### 2.3 Inline Freshness, Hardcoded Card IDs, Conflict Parsing, and Bilt Math in `VenueCard.tsx`

- **Targets to replace:** `src/components/VenueCard.tsx:L54-L162` and `src/components/VenueCard.tsx:L403-L453`.
- **Freshness clock drift (`VenueCard.tsx:L53-L66`):** `App.tsx:L829-L842` does not pass `now` to `<VenueCard />`. `VenueCard.tsx:L65` calls `evaluateVenueFreshness(venue, asOf, now)` with `now === undefined`, creating a fresh `new Date()` during render that can disagree with `App`'s `now` and with `venueRankedStacks`.
- **Hardcoded card IDs (`VenueCard.tsx:L68-L69`, `L109-L111`, `L133-L138`):**
  - `userCards.find((c) => c.id === 'bilt' && c.enabled !== false)`
  - `userCards.some((c) => c.id === 'amex-gold' && c.enabled !== false)`
  - Custom cards or cards identified by `rentDayMultiplier` / `pointType` are ignored by these UI-only ID checks, even though `App.tsx:L128-L131` and `src/utils/calculator.ts:L145-L153,L340-L356` already check card capabilities (`rentDayMultiplier`, `pointType`).
- **Hardcoded conflict-code and warning-code filtering (`VenueCard.tsx:L144-L162`):**
  - Filters `stack.warnings` for `w.code !== 'stale-terms'` and `stack.conflicts` for `'inkind-vs-card-linked'` and `'seated-booking-vs-third-party'`, then formats `conflictPills` and `conflictWarningSummary` inline in the component.
- **Inline Bilt Rent Day and offer-badge math (`VenueCard.tsx:L403-L453`):**
  - Computes Seated range formatting (`baseRewardPercentage` vs `maxRewardPercentage`), Bilt proxy prefix (`~`), Bilt Rent Day combined multiplier (`venue.bilt.baseMultiplier + activeBiltCard.rentDayMultiplier`), standard Bilt combined multiplier (`venue.bilt.baseMultiplier + (activeBiltCard.diningMultiplier ?? 3)`), and Resy default fallback (`venue.resyRewards.bonusMultiplier || 4`) directly inside JSX IIFEs.

### 2.4 Duplicated Freshness Evaluation and Conflict Parsing in `VenueDetailModal.tsx`

- **Target to replace:** `src/components/VenueDetailModal.tsx:L45-L70`.
- `App.tsx:L879-L887` does not pass `now` to `<VenueDetailModal />`.
- `VenueDetailModal.tsx:L45-L54` independently re-runs `isOpenNow(venue.hours)`, `venueFreshnessState(venue, asOf, now)`, `venueNextActions(...)`, `visibleActions(...)`, and `venueRewardTermsLine(venue, asOf, now)` on every modal render.
- `VenueDetailModal.tsx:L56-L61` repeats the exact same hardcoded `'stale-terms'`, `'inkind-vs-card-linked'`, and `'seated-booking-vs-third-party'` filters from `VenueCard.tsx:L144-L149`, and `VenueDetailModal.tsx:L63-L70` partitions `actions` into `cardLinkedActions`, `inAppExclusiveActions`, and `venueUtilityActions` inline.

### 2.5 Prop-Drilled Filter Wiring Between `App.tsx` and `FilterBar.tsx`

- **Targets to replace:** `src/App.tsx:L712-L728` and `src/components/FilterBar.tsx:L5-L52`.
- `App.tsx:L712-L728` passes 15 individual filter values, option arrays, loading flags, and handler callbacks into `FilterBar`.
- `FilterBar.tsx:L23-L52` also duplicates `CUISINES` and `PLATFORMS` lists that already exist as `VALID_CUISINES` and `VALID_PLATFORMS` in `src/utils/storage.ts:L121-L150`.

## 3. Target Architecture Shape

```text
  src/data/venues.ts + src/utils/calculator.ts + src/utils/freshness.ts + src/utils/nextActions.ts
                                            │
                                            ▼
          ┌─────────────────────────────────────────────────────────────┐
          │  useWalletStore()                  useFeedQuery(wallet)     │
          │  - single versioned wallet key     - filter + PersistedView │
          │  - legacy v1/v2 read fallbacks     - geolocation + guards   │
          │  - cross-tab storage sync          - single shared `now`    │
          │  - cards, valuations, confirmed    - stack-based filtering  │
          └──────────────┬─────────────────────────────┬────────────────┘
                         │                             │
                         ▼                             ▼
                   WalletModal           buildVenueViewModel(input)
                   WalletOnboarding         (pure, deterministic)
                                                       │
                                                       ▼
                                               VenueViewModel
                                          ┌────────────┴────────────┐
                                          ▼                         ▼
                                      VenueCard             VenueDetailModal
                                 (zero domain math)        (zero domain math)
```

No new runtime dependencies and no new paid services are introduced. All modules use existing React 19 hooks, TypeScript 5.7, and the existing domain utilities (`src/utils/calculator.ts`, `src/utils/freshness.ts`, `src/utils/nextActions.ts`, `src/utils/location.ts`, `src/utils/storage.ts`).

### 3.1 Pure `VenueViewModel` and `buildVenueViewModel` (`src/viewModels/venueViewModel.ts`)

`buildVenueViewModel` is a pure, synchronous function with no React or browser globals. Given the same inputs, it always produces the same immutable `VenueViewModel` shared by both `VenueCard` and `VenueDetailModal`.

#### Input & Output Contracts (`VenueViewModel`)

```ts
export interface WalletContext {
  readonly cards: readonly CardProfile[];
  readonly valuations: PointValuations;
  readonly isRentDay: boolean;
}

export interface BuildVenueViewModelInput {
  readonly venue: Venue;
  readonly rankedStacks: readonly Recommendation[]; // from calculateRankedStacks with same `now` & `asOf`
  readonly platformFilter: string;
  readonly now: Date;                               // single shared timestamp from useFeedQuery
  readonly asOf: string | Date;                     // e.g., CATALOG_AS_OF
  readonly wallet: WalletContext;
  readonly distanceMiles?: number;
}

export type MechanicIconKey = 'smartphone' | 'credit-card' | 'radio' | 'calendar-check';
export type BadgeTone = 'emerald' | 'sky' | 'amber' | 'purple' | 'rose' | 'neutral';

export interface MechanicBadgeViewModel {
  readonly icon: MechanicIconKey;
  readonly label: string;
  readonly description: string;
  readonly tone: BadgeTone;
}

export interface OfferBadgeViewModel {
  readonly key: 'inKind' | 'seated' | 'bilt' | 'blackbird' | 'resyRewards';
  readonly label: string;
  readonly tone: 'default' | 'highlight' | 'proxy';
  readonly tooltip?: string;
}

export interface ConflictSummaryViewModel {
  readonly pills: readonly string[];                // identical pills for VenueCard and VenueDetailModal
  readonly cardWarningText: string | null;          // concise inKind exclusivity warning for card
  readonly modalInKindWarningText: string | null;   // detailed inKind exclusivity warning for modal
  readonly bookingWarningText: string | null;       // Seated third-party booking conflict detail
}

export interface CapWarningViewModel {
  readonly key: string;
  readonly prefix: 'Cap & Crossover: ' | 'Cap Note: ';
  readonly label: string;
  readonly detail: string;
}

export interface ProgramComparisonItemViewModel {
  readonly platform: Recommendation['primaryPlatform'];
  readonly displayName: string;
  readonly rankBadge: string;                       // e.g., '#1 Best', '#2 · Active filter'
  readonly isBest: boolean;
  readonly isActiveFilter: boolean;
  readonly effectiveValue: string;
  readonly recommendedCard: string;
  readonly directive: string;
}

export interface GroupedNextActionsViewModel {
  readonly isGrouped: boolean;
  readonly all: readonly ProgramAction[];           // flat list when ungrouped or freshness === 'hidden'
  readonly cardLinked: readonly ProgramAction[];
  readonly inAppExclusive: readonly ProgramAction[];
  readonly inAppExclusiveNote: string | null;
  readonly venueUtility: readonly ProgramAction[];
}

export interface VenueViewModel {
  readonly id: string;
  readonly name: string;
  readonly address: string;
  readonly neighborhood: string;
  readonly cuisine: Venue['cuisine'];
  readonly priceRange: Venue['priceRange'];
  readonly rating?: number;
  readonly reviewCount?: number;
  readonly mapsUrl: string;
  readonly cardEditorialDescription: string;        // empty when boilerplate template-echo
  readonly modalDescription: string;
  readonly isOpenNow: boolean;                      // derived from shared `now`
  readonly formattedHours: string;
  readonly formattedDistance: string | null;
  readonly freshness: Freshness;
  readonly termsLine: string;
  readonly compactTermsText: string;
  readonly primaryStack: Recommendation;
  readonly higherOverallOffer: { readonly platformDisplayName: string; readonly effectiveValue: string } | null;
  readonly mechanicBadge: MechanicBadgeViewModel;
  readonly capWarnings: readonly CapWarningViewModel[];
  readonly conflicts: ConflictSummaryViewModel;
  readonly offerBadges: readonly OfferBadgeViewModel[];
  readonly programComparisons: readonly ProgramComparisonItemViewModel[];
  readonly nextActions: GroupedNextActionsViewModel;
}
```

#### Key Derivation Rules Inside `buildVenueViewModel`

1. **Single freshness pass:** Calls `evaluateVenueFreshness(venue, asOf, now)` once to obtain `freshness`, `effectiveVerifiedAt`, `termsLine`, and `visibleOffers`. Formats `compactTermsText` (`termsLine` when `freshness === 'hidden'`, otherwise `Terms MM/DD` with ` · re-verify` when `muted`).
2. **Scoped stack selection:** Calls `selectScopedStack(rankedStacks, platformFilter)` once so card and modal always agree on `primaryStack` and `higherOverallOffer`.
3. **Capability-based wallet inspection (no hardcoded card IDs):**
   - Resolves Bilt Rent Day capability by inspecting active cards for `pointType === 'Bilt Points'` / `Boolean(card.rentDayMultiplier)` via `getEffectiveCardMultiplier(card, isRentDay)` from `src/utils/calculator.ts:L112-L118`, rather than checking `c.id === 'bilt'`.
   - Resolves Amex MR enrollment copy by checking `pointType === 'Amex MR'` (matching `isAmexMrCard` in `src/utils/calculator.ts:L145-L148`) instead of `c.id === 'amex-gold'`.
4. **Centralized conflict & cap formatting:** Filters `primaryStack.warnings` (`code !== 'stale-terms'`) into `capWarnings` and reads `primaryStack.conflicts` (produced by `detectVenueConflicts` in `src/utils/calculator.ts:L41-L57` against `PROGRAM_EXCLUSIVITY` at `L20-L39`) once to build `conflicts.pills`, `conflicts.cardWarningText`, `conflicts.modalInKindWarningText`, and `conflicts.bookingWarningText`.
5. **Grouped next actions:** Calls `visibleActions(venueNextActions(venue, mapsUrl, [...wallet.cards], wallet.isRentDay, { asOf, now }), freshness)` once and partitions into `cardLinked`, `inAppExclusive`, and `venueUtility` using `exclusivityGroup`.
6. **Verified valuation & cap constants:** All percentage conversions and cap warnings continue to come strictly from `src/utils/calculator.ts` (`POINT_TYPE_CENTS_PER_POINT` at `L63-L69`, `FLY_CENTS_PER_TOKEN = 1.0` at `L76`, `REFERENCE_CHECK_DOLLARS = 100` at `L81`, and `RENT_DAY_CAP_WARNING` at `L12-L17`). `buildVenueViewModel` never re-implements reward percentage arithmetic.

### 3.2 Unified `useWalletStore` Hook (`src/hooks/useWalletStore.ts`)

`useWalletStore` replaces the fragmented wallet state (`src/App.tsx:L119-L131`), five mutation handlers (`src/App.tsx:L312-L371`), and four-key `storage` listener (`src/App.tsx:L255-L266`).

#### Single Versioned Storage Contract

```ts
export const WALLET_STORE_V3_KEY = 'dining_arbitrage_wallet_v3';

export interface PersistedWalletStoreV3 {
  readonly version: 3;
  readonly cards: CardProfile[];
  readonly valuations: PointValuations;
  readonly confirmed: boolean;
}
```

- **Read migration & fallback order (non-breaking):**
  1. Read and sanitize `WALLET_STORE_V3_KEY` (`sanitizeCard` + `mergePresets`, `clampValuation`, `confirmed` boolean).
  2. If absent or corrupt, fall back to `loadWalletCards(USER_CARDS)` (`CARDS_V2_KEY` → `CARDS_STORAGE_KEY`), `loadPointValuations()` (`VALUATIONS_KEY`), and `isWalletConfirmed()` (`WALLET_CONFIRMED_KEY` / presence of v1 or v2 card keys).
  3. On write, persist atomically to `WALLET_STORE_V3_KEY` inside `try/catch` (never throwing on quota-full or blocked storage).
- **Cross-tab `storage` sync:** Subscribes to `WALLET_STORE_V3_KEY`, `null` (`localStorage.clear()`), and the four legacy keys (`CARDS_V2_KEY`, `CARDS_STORAGE_KEY`, `VALUATIONS_KEY`, `WALLET_CONFIRMED_KEY`) during transition.
- **Atomic confirmation & cleanup:** Every card mutation (`toggleCard`, `updateCardMultiplier`, `addCustomCard`, `deleteCustomCard`) updates `cards` and sets `confirmed: true` in one state update and one `localStorage.setItem(WALLET_STORE_V3_KEY, ...)` call. `clearAppStorage()` (`src/utils/storage.ts:L456-L468`) clears `WALLET_STORE_V3_KEY` alongside legacy keys.

```ts
export interface WalletStore {
  readonly cards: readonly CardProfile[];
  readonly valuations: PointValuations;
  readonly walletConfirmed: boolean;
  readonly activeCardCount: number;
  readonly hasRentDayCard: boolean;
  readonly toggleCard: (cardId: string) => void;
  readonly updateCardMultiplier: (cardId: string, multiplier: number) => void;
  readonly addCustomCard: (card: CardProfile) => void;
  readonly deleteCustomCard: (cardId: string) => void;
  readonly updateValuations: (next: PointValuations) => void;
  readonly confirmWallet: () => void;
}
export function useWalletStore(presets?: readonly CardProfile[]): WalletStore;
```

### 3.3 Unified `useFeedQuery` Hook (`src/hooks/useFeedQuery.ts`)

`useFeedQuery` replaces filter state, `PersistedViewState` hydration & dirty-field cross-tab sync, geolocation request/cancellation guards, `now` ticking, stack memoization, platform filtering, pagination, and `VenueViewModel` projection (`src/App.tsx:L69-L93`, `L133-L309`, `L375-L474`, `L532-L624`).

```ts
export interface FeedFilters {
  readonly searchQuery: string;
  readonly selectedCuisine: CuisineType;
  readonly selectedNeighborhood: Neighborhood;
  readonly openNowOnly: boolean;
  readonly platformFilter: string;
  readonly sortMode: SortMode; // always effectiveSortMode via resolveEffectiveSortMode
  readonly isRentDay: boolean;
}
export interface FeedFilterActions {
  readonly setSearchQuery: (q: string) => void;
  readonly setCuisine: (c: CuisineType) => void;
  readonly setNeighborhood: (n: Neighborhood) => void;
  readonly toggleOpenNow: () => void;
  readonly setPlatformFilter: (p: string) => void;
  readonly setSortMode: (m: SortMode) => void;
  readonly toggleRentDay: () => void;
  readonly resetFilters: () => void;
}
export interface FeedLocationState {
  readonly userLocation: { lat: number; lng: number } | null;
  readonly locationLoading: boolean;
  readonly locationNotice: { message: string; canRetry: boolean } | null;
  readonly isNearMeActive: boolean;
  readonly handleNearMeClick: () => void;
  readonly locateMe: () => Promise<void>;
  readonly clearLocation: () => void;
  readonly dismissLocationNotice: () => void;
}
export interface FeedQueryResult {
  readonly filters: FeedFilters;
  readonly actions: FeedFilterActions;
  readonly location: FeedLocationState;
  readonly neighborhoodOptions: readonly Neighborhood[];
  readonly totalFilteredCount: number;
  readonly visibleCount: number;
  readonly hasMore: boolean;
  readonly loadMore: () => void;
  readonly visibleViewModels: readonly VenueViewModel[];        // precomputed visible feed slice
  readonly getVenueViewModel: (venueId: string) => VenueViewModel | null; // shared by VenueDetailModal
  readonly now: Date;                                           // single shared timestamp
}
export interface UseFeedQueryOptions {
  readonly venues: readonly Venue[];
  readonly wallet: WalletContext;
  readonly hasRentDayCard: boolean;
  readonly hiddenIdSet: ReadonlySet<string>;
  readonly asOf?: string | Date;
}
export function useFeedQuery(options: UseFeedQueryOptions): FeedQueryResult;
```

#### Behavioral Invariants Preserved by `useFeedQuery`

1. **URL-free `PersistedViewState` hydration & dirty-field cross-tab sync:** Preserves lazy `loadViewState` initialization, `dirtyViewFieldsRef` / `lastKnownViewStateRawRef` reconciliation before writes, and `storage` event handling for `VIEW_STATE_KEY` and `null` (`src/App.tsx:L74-L79,L196-L270`).
2. **Geolocation cancellation guards:** Preserves `isMountedRef`, `locationInFlightRef`, `locationRequestIdRef`, and `clearLocationEpochRef` so late geolocation responses after unmount, `clearLocation`, or `resetFilters` never overwrite state (`src/App.tsx:L375-L454`, `src/utils/location.ts`).
3. **Single shared `now` clock:** Runs the 60-second interval + `visibilitychange` refresh once inside `useFeedQuery`, passing `now` into `calculateRankedStacks`, `isOpenNow`, and `buildVenueViewModel`.
4. **Computed-stack platform filtering:** Replaces raw `venue.<platform>?.available` checks (`src/App.tsx:L569-L573`) with `platformFilter === 'all' || rankedStacks.some((s) => s.primaryPlatform === platformFilter)`, so a venue appears under a platform filter if and only if the stacking engine produced an active, non-expired recommendation for that platform.
5. **Pagination & Rent Day auto-disable:** Resets `visibleCount` to `40` on filter/sort/Rent-Day changes and disables `isRentDay` when `hasRentDayCard` becomes `false`.
6. **Lazy view-model projection:** Projects `buildVenueViewModel` only for `visibleVenues` (slice of 40+) plus on-demand via `getVenueViewModel(detailVenueId)` for the open modal, keeping filter keystrokes fast across 1,300+ venues.

### 3.4 Thin Presentation Components

| Component | Target Props | Removed Responsibilities |
| --- | --- | --- |
| `VenueCard` (`src/components/VenueCard.tsx`) | `viewModel: VenueViewModel`, `onHideVenue(id)`, `onFlagVenue?(id)`, `onShowDetails?(id)` | Removes `evaluateVenueFreshness`, `calculateBestStack`, `isOpenNow`, `formatHours`, `formatDistance`, `getPlatformDisplayName`, hardcoded `'bilt'`/`'amex-gold'` ID checks, conflict-code filtering, and inline Bilt/Seated/Resy JSX math. |
| `VenueDetailModal` (`src/components/VenueDetailModal.tsx`) | `viewModel: VenueViewModel | null`, `onClose()` | Removes `isOpenNow`, `venueFreshnessState`, `calculateRankedStacks`, `venueNextActions`, `visibleActions`, `venueRewardTermsLine`, conflict-code filtering, and action grouping. Keeps `useDialogA11y` focus trap and Escape/backdrop close behavior intact. |
| `FilterBar` (`src/components/FilterBar.tsx`) | `filters: FeedFilters`, `actions: FeedFilterActions`, `neighborhoods: readonly Neighborhood[]`, `locationLoading: boolean` | Replaces 15 prop-drilled props with 4 scoped props; imports canonical option lists instead of duplicating `CUISINES`/`PLATFORMS`. Keeps `searchInputRef` focus on clear/reset and all `aria-label` / `aria-pressed` / `aria-busy` attributes intact. |
| `App` (`src/App.tsx`) | Thin layout shell (~200–250 LOC) | Calls `useWalletStore`, `useFeedQuery`, and hidden-venue/undo/focus orchestration; wires `Header`, `FilterBar`, feed list, `UndoToast`, and modals (`VenueDetailModal`, `HiddenPlacesModal`, `WalletModal`, `ImproveModal`). |

## 4. Failure Modes Made Structurally Impossible

| Failure Mode (Current Codebase) | Why It Happens Today | Why It Becomes Structurally Impossible |
| --- | --- | --- |
| **Card vs. modal freshness, open-now, and multiplier drift** | `App.tsx:L537` calls `calculateRankedStacks` without `now`, `App.tsx:L584` calls `isOpenNow` with `now`, and `VenueCard.tsx:L53,L65` + `VenueDetailModal.tsx:L45-L54` re-run `isOpenNow` and `evaluateVenueFreshness`/`venueFreshnessState` with an unpassed `now` (`new Date()`). Card and modal also format badges and warnings independently. | `VenueCard` and `VenueDetailModal` both render the exact same `VenueViewModel` produced by `buildVenueViewModel` from one shared `now` timestamp in `useFeedQuery`. Neither component imports `freshness.ts`, `calculator.ts`, or `nextActions.ts`. |
| **Hardcoded card ID bugs (`'bilt'`, `'amex-gold'`) and duplicated conflict-code strings** | `VenueCard.tsx:L68-L69` hardcodes `c.id === 'bilt'` and `c.id === 'amex-gold'`. Both `VenueCard.tsx:L144-L149` and `VenueDetailModal.tsx:L56-L61` repeat string literals `'stale-terms'`, `'inkind-vs-card-linked'`, and `'seated-booking-vs-third-party'`. | Presentation components never receive `CardProfile[]` or inspect `stack.conflicts` / `stack.warnings` codes. Card capabilities (`rentDayMultiplier`, `pointType`) and conflict pills are derived once in `buildVenueViewModel`. |
| **Filter vs. stack mismatches** | `App.tsx:L569-L573` filters platforms on raw `venue.<platform>?.available`, which ignores per-offer expiration/staleness enforced by `calculateRankedStacks` (`calculator.ts:L399-L413`), causing `selectScopedStack` (`calculator.ts:L659`) to fall back silently to another platform. | `useFeedQuery` filters platforms strictly against `rankedStacks.some(s => s.primaryPlatform === platformFilter)`. A venue cannot pass a platform filter unless that platform has an active, eligible computed stack. |
| **14-PR to 19-PR merge collisions on `App.tsx`, `VenueCard.tsx`, and `VenueDetailModal.tsx`** | Wallet persistence, filter/geolocation orchestration, domain display formatting, and JSX layout all live in the same 3 files (932, 468, and 322 LOC). | Responsibilities live in isolated modules: wallet changes touch `useWalletStore.ts`, feed/filter/geo changes touch `useFeedQuery.ts`, badge/warning/copy logic touches `venueViewModel.ts`, and visual tweaks touch thin JSX components. |

## 5. Incremental Migration Plan (5 Small, Shippable Steps)

Each step is designed as one independent PR under **400 changed lines**, keeping all existing tests green (`npm test`, `npm run build`, and jsdom suites under `tests/`) and preserving all `localStorage` fallbacks, keyboard focus restoration, and accessibility behavior at every step.

### Step 1: Add Pure `VenueViewModel` Types and `buildVenueViewModel` + Unit Tests
- **Files:** Create `src/viewModels/venueViewModel.ts` and `tests/venueViewModel.test.ts`.
- **Scope:** Implement `VenueViewModel` types and `buildVenueViewModel` using existing `evaluateVenueFreshness`, `selectScopedStack`, `venueNextActions`, `visibleActions`, `isOpenNow`, `formatHours`, `formatDistance`, `getEffectiveCardMultiplier`, and `getPlatformDisplayName`. No production components modified yet.
- **Estimated diff:** ~320–380 lines.
- **Verification:** Unit tests with concrete numbers derived from `src/utils/calculator.ts` (`POINT_TYPE_CENTS_PER_POINT`, `FLY_CENTS_PER_TOKEN`, `RENT_DAY_CAP_WARNING`, `PROGRAM_EXCLUSIVITY`), covering:
  - Active vs. disabled cards (including custom cards with `rentDayMultiplier` or `pointType: 'Amex MR'` and non-preset IDs, plus zero enabled cards).
  - Fresh, muted (15–45 days), and hidden (>45 days or `expiresAt` in past) terms with a deterministic `now`.
  - `inKind` + `Bilt`/`Seated` conflicts and `Seated` + third-party `bookingUrl` conflict pills/warnings and grouped next actions.
  - Scoped `platformFilter` with and without `higherOverallOffer`.

### Step 2: Extract `useWalletStore` with Legacy Storage Fallbacks
- **Files:** Create `src/hooks/useWalletStore.ts`, add `WALLET_STORE_V3_KEY` helpers in `src/utils/storage.ts`, wire `useWalletStore` into `src/App.tsx`, and add `tests/walletStore.test.tsx`.
- **Scope:** Replace wallet `useState` hooks, five mutation handlers, and the wallet branch of the `storage` listener in `src/App.tsx` with `useWalletStore()`. Preserve read fallbacks from `CARDS_V2_KEY`, `CARDS_STORAGE_KEY`, `VALUATIONS_KEY`, and `WALLET_CONFIRMED_KEY`, quota/blocked-storage error handling, and cross-tab sync.
- **Estimated diff:** ~260–340 lines.
- **Verification:** `tests/storage.test.ts`, `tests/walletOnboardingBanner.test.tsx`, and new `tests/walletStore.test.tsx` (legacy key migration, quota error resilience, cross-tab `storage` events for v3, legacy keys, and `null`).

### Step 3: Extract `useFeedQuery` with Persistence, Geolocation, and Stack-Based Filtering
- **Files:** Create `src/hooks/useFeedQuery.ts`, wire `useFeedQuery` into `src/App.tsx`, update `src/components/FilterBar.tsx` to accept scoped `filters`/`actions` props, and add `tests/feedQuery.test.tsx`.
- **Scope:** Move filter state, `PersistedViewState` hydration & dirty-field cross-tab sync, geolocation request/cancellation guards (`isMountedRef`, `locationInFlightRef`, `locationRequestIdRef`, `clearLocationEpochRef`), `now` timer, stack-based platform filtering, pagination, and `VenueViewModel` projection into `useFeedQuery`. Preserve keyboard focus restoration (`pendingFeedFocus`, `mainRef`, `resetFiltersButtonRef`) and URL-free persistence.
- **Estimated diff:** ~340–390 lines.
- **Verification:** `tests/closestSortReset.test.tsx`, `tests/filterBar.test.tsx`, `tests/filterFocusSuite.test.tsx`, `tests/filterHeaderReflow.test.tsx`, `tests/dialogFocusAndLiveRegions.test.tsx`, and new `tests/feedQuery.test.tsx` (stale/expired platform exclusion, late geolocation response ignored after clear/reset/unmount, cross-tab `VIEW_STATE_KEY` sync).

### Step 4: Switch `VenueCard` and `VenueDetailModal` to Consume `VenueViewModel`
- **Files:** Update `src/components/VenueCard.tsx`, `src/components/VenueDetailModal.tsx`, `src/App.tsx` (pass `viewModel`), and update/extend `tests/venueCard.test.tsx` and `tests/venueUi.test.tsx`.
- **Scope:** Delete inline `evaluateVenueFreshness`, `venueFreshnessState`, `isOpenNow`, `calculateBestStack`, `calculateRankedStacks`, `venueNextActions`, hardcoded `'bilt'`/`'amex-gold'` checks, conflict-code filtering, and inline Bilt/Seated/Resy JSX math from both components. Both components render solely from `VenueViewModel`.
- **Estimated diff:** ~280–360 lines (net negative LOC across card + modal).
- **Verification:** `tests/venueCard.test.tsx`, `tests/venueUi.test.tsx`, `tests/semanticStructureSuite.test.tsx`, `tests/targetSizes.test.tsx`, `tests/contrastTokens.test.ts`, and an assertion test confirming card and modal render identical freshness, conflict pills, and effective values for the same `VenueViewModel`.

### Step 5: Slim `src/App.tsx` into a Thin Layout Shell
- **Files:** `src/App.tsx` (and optional `src/hooks/useHiddenVenues.ts` if hidden-venue + undo-stack + focus-target state exceeds ~80 lines in `App.tsx`).
- **Scope:** Remove remaining dead imports and glue code from `src/App.tsx` so `App.tsx` acts strictly as a layout shell wiring `Header`, `FilterBar`, feed list, `UndoToast`, and modals.
- **Estimated diff:** ~150–250 lines.
- **Verification:** Full test suite (`npm test`), all jsdom component tests (`tests/undoStack.test.tsx`, `tests/undoToast.test.tsx`, `tests/dialogFocusAndLiveRegions.test.tsx`, `tests/stickyChromeOffset.test.tsx`, `tests/appErrorBoundary.test.tsx`), and `npm run build` (`tsc && vite build`).

## 6. Guardrails and Non-Negotiable Constraints

1. **Zero behavior regressions:** Every existing `localStorage` fallback (`CARDS_STORAGE_KEY`, `CARDS_V2_KEY`, `VALUATIONS_KEY`, `WALLET_CONFIRMED_KEY`, legacy `NEIGHBORHOOD_KEY`), keyboard focus restoration flow (`pendingFeedFocus`, `useDialogA11y`, `searchInputRef` reset focus), and ARIA live-region announcement (`feedStatus`, `UndoToast`) must remain intact at every migration step.
2. **Single source of truth for numbers:** Never duplicate or invent reward rates, point valuations, or stacking rules in UI components or view-model examples; always source them from `src/utils/calculator.ts`.
3. **Reviewable PR sizes:** Keep every implementation PR under 400 changed lines so it can be reviewed and merged independently without recreating multi-PR conflicts.
4. **Approval gate:** Do not merge this draft PR or open Steps 1–5 until the owner approves this architecture blueprint.
