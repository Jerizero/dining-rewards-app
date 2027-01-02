# Dollar-Denominated Check-Size & Cap Evaluator Architecture

> **Status:** Draft design for owner review. Zero application code, test, data, or config files are changed by this document.

## 1. Context & Objectives

NYC diners compare stacks across `inKind`, Seated, Bilt Neighborhood Dining, Blackbird, Resy Rewards, Rent Day, and credit cards. Today, `src/utils/calculator.ts` computes each stack as a percentage at an implicit `$100` check size with uncapped Rent Day `6x`, mixed integer/tenths rounding, a hardcoded Amex Gold `$692.31` warning, and additive dining multipliers on `inKind`.

**Goal:** Replace percentage-first, fixed-check scoring with a pure dollar-denominated evaluator (`evaluateStackDollars`) that computes every active reward leg in unrounded USD for a given `checkDollars`, evaluates verified caps piecewise, attaches warnings strictly to active legs, computes wallet crossovers analytically, and rounds only at the display boundary.

**Guardrails:**
- Model only caps verified in the codebase (Bilt Rent Day `1,000` bonus point cap at `$333.33` spend; Blackbird flat `flyEarn` at `FLY_CENTS_PER_TOKEN = 1.0`).
- Keep unverified vendor caps as display-only `capNote` strings until verified structured data exists.
- Add no new paid services, external APIs, or third-party dependencies.
- Keep `checkDollars = 100` as the backward-compatible default while migrating callers incrementally.

---

## 2. What to Replace (Verified Current Defects)

| # | Defect | Verified Location | Current Behavior & Impact |
|---|---|---|---|
| 1 | Hardcoded `$100` Blackbird check | `src/utils/calculator.ts:L76-L81`, `L594-L625` (`L596`, `L604`) | `REFERENCE_CHECK_DOLLARS = 100` converts flat `flyEarn` (`FLY_CENTS_PER_TOKEN = 1.0`) via `(fly * 1.0) / 100`. Under-scores `$45` lunches (100 `$FLY` = `$1.00` = `2.2%`, shown as `1%`) and over-scores `$500` dinners (`0.2%`, shown as `1%`). |
| 2 | Uncapped Rent Day `6x` | `src/utils/calculator.ts:L112-L126` (`getEffectiveCardMultiplier`, `getCardEffectivePercent`) | Returns `Math.max(card.diningMultiplier, card.rentDayMultiplier)` for any spend. Scores `$500` and `$700` checks at `10.8%` (`6x * 1.8¢`) with zero `1,000`-point (`$333.33`) bonus cap. |
| 3 | Integer `Math.round` vs `0.1%` rounding | `src/utils/calculator.ts:L418` vs `L155-L157`, `L322`, `L447`, `L473`, `L518-L520`, `L546`, `L596`, `L598` | `biltDiningBonusPct = Math.round(biltDiningBonusPts * biltCpp)` rounds to whole integers while card/stack math uses `roundPercent` (`0.1%`). At `1.8¢`, `3x` Bilt Dining is `5.4%` but truncates to `5%` (`0.4%` error on the same currency), and rounded leg percentages are summed into further `roundPercent(...)` calls. |
| 4 | Static `$692.31` warning & global warning leakage | `src/utils/calculator.ts:L12-L17`, `L420-L439`, `L459`, `L506`, `L534`, `L587`, `L621`, `L641` | `RENT_DAY_CAP_WARNING` hardcodes `"Amex Gold wins above $692.31"` regardless of enabled cards or `PointValuations`. A single `warnings` array (including every active venue offer's `capNote`) is attached to **every** candidate stack, leaking `rent-day-cap` onto `Resy Rewards` and `inKind` and leaking one platform's `capNote` onto unrelated stacks. |
| 5 | Additive `inKind` dining card math | `src/utils/calculator.ts:L445-L463` (`L447`) | Computes `bonus + bestDiningCardPct`, adding dining-category multipliers (including `6x` Rent Day Bilt) to `inKind.bonusPercentage`, even though `inKind` settles via prepaid app credit rather than a restaurant MCC swipe. |
| 6 | Unparsed `capNote` strings | `src/types/index.ts:L65-L69` (`RewardTermMetadata.capNote`), `src/utils/calculator.ts:L424-L439` | `capNote?: string` is unstructured display text (currently populated on `0 / 3,444` venues in `src/data/venues.json`) with no typed numeric cap fields on `CardProfile` or `RewardTermMetadata`. |

---

## 3. Target Architecture: `evaluateStackDollars`

### 3.1 Core Data Flow

```text
Inputs: (venue, activeCards, isRentDay, valuations, checkDollars = 100)
  1. Normalize checkDollars (finite && > 0 ? checkDollars : REFERENCE_CHECK_DOLLARS)
  2. For each legal stack template (inKind, Seated, Resy Rewards, Bilt, Blackbird, Direct Card):
       a. Select the optimal eligible card leg FOR THAT STACK at checkDollars (in unrounded USD)
       b. Evaluate each active platform leg in unrounded USD using structured caps when present
       c. Sum exact leg dollars -> totalDollars, exactPercent = (totalDollars / checkDollars) * 100
       d. Collect warnings ONLY from legs participating in this stack
  3. Sort stacks by exact unrounded totalDollars descending (deterministic tie-break)
  4. Format display fields (0.1% via roundPercent, $0.01 via roundDollars) at the boundary only
```

### 3.2 Evaluator Contract

```ts
export type StackLegKind =
  | 'card-dining'
  | 'card-credit-purchase'
  | 'inkind'
  | 'seated'
  | 'bilt-dining'
  | 'resy-rewards'
  | 'blackbird-fly';

export interface EvaluatedLeg {
  kind: StackLegKind;
  program: string;
  dollars: number;            // Unrounded USD return for checkDollars
  pointsEarned?: number;      // Optional points/tokens earned (unrounded)
  capApplied: boolean;        // True if a structured cap reduced this leg's payout
  warnings: RecommendationWarning[];
}

export interface StackDollarEvaluation {
  primaryPlatform: Recommendation['primaryPlatform'];
  checkDollars: number;
  card?: CardProfile;
  legs: EvaluatedLeg[];
  totalDollars: number;       // Exact unrounded sum of legs[i].dollars
  exactPercent: number;       // (totalDollars / checkDollars) * 100, unrounded
  warnings: RecommendationWarning[]; // Union of active leg warnings, deduplicated
}

export function evaluateStackDollars(
  stackSpec: StackSpec,
  checkDollars: number,
  valuations: PointValuations,
  context: { isRentDay: boolean; activeCards: CardProfile[] }
): StackDollarEvaluation;
```

### 3.3 Leg Math Specifications

#### A. Credit Card Dining Leg (Piecewise Rent Day Cap)
For a card with base dining multiplier $m_{\text{base}}$, optional Rent Day multiplier $m_{\text{rd}} > m_{\text{base}}$, point valuation $\text{cpp}$ (cents/point), and structured Rent Day cap `rentDayCap`:

- **Non-Rent Day** (or card without Rent Day boost):
  $$\text{points} = C \cdot m_{\text{base}}, \qquad \text{dollars} = \frac{\text{points} \cdot \text{cpp}}{100}$$
- **Rent Day** with bonus rate $\Delta m = m_{\text{rd}} - m_{\text{base}}$ and verified cap (`maxBonusPoints = 1000`, equivalently `maxEligibleSpendDollars = 1000 / 3 = 333.3333...`):
  $$\text{basePoints} = C \cdot m_{\text{base}}$$
  $$\text{bonusPoints} = \min\!\big(C \cdot \Delta m,\; \text{capBonusPoints}\big)$$
  $$\text{dollars} = \frac{(\text{basePoints} + \text{bonusPoints}) \cdot \text{cpp}}{100}$$
  where $\text{capBonusPoints}$ resolves from `maxBonusPoints`, `maxEligibleSpendDollars * Δm`, or `(maxRewardDollars * 100) / cpp` (taking the tightest defined bound). When no structured cap field is set on a Rent Day card, no cap is fabricated.

Because card selection runs inside dollar evaluation at `checkDollars`, `pickBestDiningCardForCheck(cards, isRentDay, valuations, checkDollars)` automatically switches from Bilt to the highest-yielding competing card once `checkDollars` exceeds the wallet's crossover point.

#### B. Blackbird `$FLY` Leg (Flat USD Conversion)
Blackbird awards a flat token count `flyEarn` per check-in at `FLY_CENTS_PER_TOKEN = 1.0` (`100 $FLY = $1.00`):
$$\text{flyDollars} = \frac{\text{flyEarn} \cdot \text{FLY\_CENTS\_PER\_TOKEN}}{100}$$
$$\text{flyExactPercent} = \frac{\text{flyDollars}}{C} \cdot 100$$
The USD payout is invariant to check size; its percentage impact naturally rises on small checks and falls on large checks.

#### C. `inKind` Credit-Purchase Leg (Separated from Dining Multipliers)
Paying in-app with `inKind` settles via prepaid app credit and does **not** code as a restaurant swipe at checkout:
- **Platform leg:** $\text{inKindDollars} = C \cdot \frac{\text{bonusPercentage}}{100}$.
- **Card leg (`card-credit-purchase`):** Uses an explicit non-dining earn rate on `CardProfile` (optional `creditPurchaseMultiplier`, e.g., general/non-bonus spend) rather than `diningMultiplier` or `rentDayMultiplier`. When `creditPurchaseMultiplier` is omitted/unverified on a card, the card leg contributes `$0` (no fabricated base earn rate and no fabricated Costco discount). The card-purchase note remains informational in `details`.

#### D. Percentage & Points-Per-Dollar Platform Legs
- **Seated:** $\text{seatedDollars} = C \cdot \frac{\text{baseRewardPercentage ?? rewardPercentage}}{100}$ (clamped by `RewardTermMetadata` structured cap if verified).
- **Bilt Neighborhood Dining:** $\text{biltDiningDollars} = C \cdot \text{baseMultiplier} \cdot \frac{\text{biltCpp}}{100}$ (unrounded; stacks with card earn on Seated, Resy Rewards, Blackbird, and Bilt stacks).
- **Resy Rewards:** Requires an enabled Amex MR card (`bestAmex`, evaluated at non-Rent-Day multiplier). Combined MR leg = $C \cdot (\text{bestAmexMult} + \text{resyBonus}) \cdot \frac{\text{amexCpp}}{100}$ plus Bilt Dining if active.

### 3.4 Worked Numerical Examples (Default Valuations: Bilt `1.8¢`, Amex MR `2.0¢`, Chase UR `2.0¢`)

| Scenario | Check (`$`) | Bilt Card (`3x` / `6x` RD, `1,000` bonus pt cap) | Amex Gold (`4x` MR) | Winner & Display |
|---|---:|---:|---:|---|
| Rent Day lunch | `$45.00` | `135 + 135 = 270` pts = `$4.86` (`10.8%`) | `180` pts = `$3.60` (`8.0%`) | Bilt (`$4.86`, `10.8%`) |
| Rent Day cap boundary | `$333.33` | `1,000 + 1,000 = 2,000` pts = `$36.00` (`10.8%`) | `1,333.33` pts = `$26.67` (`8.0%`) | Bilt (`$36.00`, `10.8%`) |
| Rent Day group dinner | `$500.00` | `1,500 + 1,000 = 2,500` pts = `$45.00` (`9.0%`) | `2,000` pts = `$40.00` (`8.0%`) | Bilt (`$45.00`, `9.0%`) |
| Rent Day post-crossover | `$700.00` | `2,100 + 1,000 = 3,100` pts = `$55.80` (`7.971%`) | `2,800` pts = `$56.00` (`8.0%`) | Amex Gold (`$56.00`, `8.0%`) |
| Blackbird `100 $FLY` + Amex Gold | `$45.00` | — | `$3.60` + `$1.00` = `$4.60` | `10.222%` -> `10.2%` |
| Blackbird `100 $FLY` + Amex Gold | `$500.00` | — | `$40.00` + `$1.00` = `$41.00` | `8.200%` -> `8.2%` |
| `3x` Bilt Dining + CSR (`3x` UR) | `$100.00` | — | CSR `$6.00` + Bilt Dining `$5.40` = `$11.40` | `11.4%` (was `11%` via `Math.round`) |

---

## 4. Structured Cap Schema & Single-Point Rounding

### 4.1 Type Extensions (`src/types/index.ts`)

```ts
export interface StructuredCap {
  maxBonusPoints?: number;          // e.g., 1000 for Bilt Rent Day 2x bonus
  maxRewardDollars?: number;        // e.g., verified dollar cap on a platform offer
  maxEligibleSpendDollars?: number; // e.g., verified spend cap in USD
}

export interface RewardTermMetadata extends StructuredCap {
  verifiedAt?: string;
  expiresAt?: string;
  capNote?: string;                 // Preserved for unverified/unstructured display notes
}

export interface CardProfile {
  id: string;
  name: string;
  diningMultiplier: number;
  rentDayMultiplier?: number;
  rentDayCap?: StructuredCap;       // Optional; default Bilt card sets { maxBonusPoints: 1000 }
  creditPurchaseMultiplier?: number;// Optional non-dining rate for prepaid credit (e.g. inKind)
  pointType: PointType;
  enabled?: boolean;
  isCustom?: boolean;
}
```

**Cap resolution rule:** Only evaluate caps from structured numeric fields (`maxBonusPoints`, `maxRewardDollars`, `maxEligibleSpendDollars`). Never regex-parse `capNote`; render `capNote` exclusively as a stack-scoped `offer-cap` warning when its owning platform leg is active.

### 4.2 Single-Point Rounding Policy
1. **Accumulation:** All leg computations (`dollars`, `pointsEarned`, `totalDollars`, `exactPercent`) stay in full IEEE-754 floating point. Never call `Math.round` or `roundPercent` on intermediate legs.
2. **Ranking:** Sort candidate stacks by exact `totalDollars` descending (tie-break by `exactPercent`, then deterministic platform order).
3. **Display boundary only:**
   - `rawPercentValue`: `roundPercent(exactPercent)` (`0.1%` precision).
   - `effectiveValue` / details: `formatPercent(exactPercent)` (`0.1%`) and `roundDollars(totalDollars)` (`$0.01`, `Math.round(v * 100) / 100`).

---

## 5. Stack-Scoped Warnings & Dynamic Crossover

### 5.1 Stack-Scoped Warning Attachment
Replace the single venue-wide `warnings` array (`src/utils/calculator.ts:L420-L439`) with per-leg emission:
- **`rent-day-cap`:** Emitted **only** on stacks whose chosen card leg actually uses a capped Rent Day boost. `Resy Rewards` (Amex MR), `inKind` (credit purchase), and stacks where a non-Rent-Day card wins never emit `rent-day-cap`.
- **`offer-cap`:** Emitted **only** for platform offers participating in that specific stack (e.g., `Seated` stack includes `venue.seated.capNote` and, if stacked, `venue.bilt.capNote`, never `venue.inKind.capNote` or `venue.blackbird.capNote`).
- **`stale-terms`:** Continues to emit on hidden/stale fallback recommendations.

### 5.2 Analytical Wallet Crossover Calculation
Replace the hardcoded `RENT_DAY_CAP_WARNING` (`src/utils/calculator.ts:L12-L17`) with `computeRentDayCrossover(rentDayCard, activeCards, valuations)`:

Let the Rent Day card $R$ have base rate $r_{\text{base}} = \frac{m_{\text{base}} \cdot \text{cpp}_R}{100}$, Rent Day bonus dollar cap $B = \frac{\text{capBonusPoints} \cdot \text{cpp}_R}{100}$, and cap spend threshold $C_{\text{cap}} = \frac{\text{capBonusPoints}}{m_{\text{rd}} - m_{\text{base}}}$. Let $A$ be the highest-rate enabled competing card ($A \neq R$) with uncapped dining rate $r_A = \frac{m_A \cdot \text{cpp}_A}{100}$.

- **Case 1:** No competing enabled card, or $r_A \le r_{\text{base}}$ -> No finite crossover; $R$ never loses to another enabled card. Omit any crossover sentence (still report the cap threshold: e.g., `1,000 bonus pts ($333.33 spend)`).
- **Case 2:** $r_A > r_{\text{base}}$ and $r_A < r_{\text{rd}}$ -> Exact crossover check size:
  $$C^* = \frac{B}{r_A - r_{\text{base}}}$$
  Format dynamically with `getCardShortName(A)` and `$C^*` rounded to `$0.01`:
  - Default wallet (`Amex Gold` 4x @ `2.0¢` = `8.0%`, `Bilt` 3x/6x @ `1.8¢` = `5.4%`, $B = \$18.00$):
    $C^* = \frac{18.00}{0.08 - 0.054} = \$692.31$ -> `"Amex Gold wins above $692.31."`
  - Amex Gold disabled, `CSR` 3x @ `2.0¢` = `6.0%`:
    $C^* = \frac{18.00}{0.06 - 0.054} = \$3,000.00$ -> `"Chase Sapphire wins above $3,000.00."`
  - Custom Bilt valuation `2.2¢` (`6.6%` base) with Amex Gold disabled and CSR `6.0%`:
    $r_A \le r_{\text{base}}$ -> no crossover clause emitted.
- **Case 3:** $r_A \ge r_{\text{rd}}$ -> Competing card $A$ already beats $R$ at all check sizes; $R$ is not selected as the winning card leg, so no Rent Day warning is emitted.

---

## 6. Failure Classes Made Impossible by Construction

| Failure Class | Why It Becomes Impossible |
|---|---|
| `Math.round` vs `roundPercent` drift (`3x` Bilt @ `1.8¢` = `5%` vs `5.4%`) | Every leg computes exact USD floats; rounding happens once at the display boundary. |
| Fixed `$100` Blackbird distortion | `flyDollars` is a constant USD amount divided by actual `checkDollars` only for display percentage. |
| Uncapped Rent Day scoring above `$333.33` | Piecewise card leg caps bonus points at `maxBonusPoints` before summing USD, and card selection compares exact USD at `checkDollars`. |
| Warning leakage across unrelated stacks | Warnings live on `EvaluatedLeg` and are aggregated strictly from each stack's own active legs. |
| Stale/hardcoded Amex Gold `$692.31` crossover | Crossover is derived analytically from enabled `CardProfile[]` and `PointValuations`, never a static string constant. |
| `inKind` dining-multiplier inflation | `inKind` evaluates a `card-credit-purchase` leg (`creditPurchaseMultiplier ?? 0`), structurally unable to read `diningMultiplier` or `rentDayMultiplier`. |
| Fabricated cap math | Structured cap fields are optional and only populated from verified sources; unverified caps stay in display-only `capNote`. |

---

## 7. Small Shippable Migration Plan

Each step is an independent PR (<400 lines) that keeps CI (`npm test` and `npm run build`) green and preserves backward compatibility for callers omitting `checkDollars`:

1. **Step 1 — Pure dollar leg evaluators & structured cap types (backward-compatible default):**
   - Add `StructuredCap`, optional cap fields on `RewardTermMetadata` and `CardProfile` (`rentDayCap?: StructuredCap`, `creditPurchaseMultiplier?: number`), and `checkDollars?: number` on `CalculateOptions` (default `REFERENCE_CHECK_DOLLARS = 100`).
   - Add `evaluateStackDollars` and pure leg helpers (`evaluateDiningCardLeg`, `evaluateBlackbirdLeg`, `evaluateBiltDiningLeg`, etc.) alongside existing `calculateRankedStacks` defaults so all existing callers and tests pass unchanged.
   - Add unit tests for `evaluateStackDollars` across `$45`, `$100`, `$333.33`, `$500`, and `$700` checks.
2. **Step 2 — Single-point display rounding & piecewise Rent Day integration:**
   - Wire `calculateRankedStacks` to rank by `evaluateStackDollars(...).totalDollars` and remove `Math.round` (`L418`) and intermediate `roundPercent` calls (`L322`, `L447`, `L473`, `L518-L520`, `L546`, `L596`, `L598`).
   - Add concrete numerical tests for exact same-currency Bilt math (`3x` @ `1.8¢` = `5.4%`, CSR + `3x` Bilt = `11.4%`), piecewise Rent Day cap above `$333.33`, and Blackbird scaling. Note: explicitly confirm with owner whether legacy `Math.round` assertions (e.g., `tests/calculator.test.ts:L189` expecting `11` instead of `11.4`) should be updated in this step.
3. **Step 3 — Stack-scoped warnings & dynamic wallet crossover:**
   - Replace the shared `warnings` array (`L420-L439`) with per-stack leg warning aggregation.
   - Replace static `RENT_DAY_CAP_WARNING` (`L12-L17`) with `computeRentDayCrossover(rentDayCard, activeCards, valuations)`.
   - Add tests verifying Resy Rewards / `inKind` do not receive `rent-day-cap`, `offer-cap` stays scoped to its platform, and crossover text updates when Amex Gold is disabled or valuations change.
4. **Step 4 — Separate `inKind` credit-purchase earn & wire `checkDollars` in UI:**
   - Switch `inKind` stack evaluation from `bestDiningCardPct` (`L447`) to `card-credit-purchase` (`creditPurchaseMultiplier ?? 0`).
   - Add optional check-size selector in `src/App.tsx` (default `$100`), passing `checkDollars` through `calculateRankedStacks` / `calculateBestStack` to `VenueCard.tsx` and `VenueDetailModal.tsx`.
