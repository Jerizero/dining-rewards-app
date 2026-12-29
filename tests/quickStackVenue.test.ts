import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildQuickStackVenue,
  clampOfferInputValue,
  createInitialLiveOfferDraft,
  parseOfferNumber,
} from '../src/utils/quickStackVenue';
import { calculateRankedStacks, DEFAULT_POINT_VALUATIONS } from '../src/utils/calculator';
import { USER_CARDS, VENUES } from '../src/data/venues';
import type { CardProfile, Venue } from '../src/types';

const TEST_NOW = new Date('2026-12-26T18:00:00Z');
const TEST_AS_OF = '2026-12-26';

test('quickStackVenue: unlisted Atomix returns Amex Gold ~8% on standard day and Bilt ~10.8% with rent-day-cap on Rent Day', () => {
  const draft = createInitialLiveOfferDraft({ query: 'Atomix' });
  assert.equal(draft.restaurantName, 'Atomix');
  assert.equal(draft.biltEnabled, false);
  assert.equal(draft.seatedEnabled, false);
  assert.equal(draft.inKindEnabled, false);
  assert.equal(draft.blackbirdEnabled, false);
  assert.equal(draft.resyEnabled, false);

  const venue = buildQuickStackVenue(draft);
  assert.equal(venue.name, 'Atomix');
  assert.equal(venue.bilt, undefined);
  assert.equal(venue.seated, undefined);
  assert.equal(venue.inKind, undefined);

  const standardDay = calculateRankedStacks(venue, USER_CARDS, false, {
    asOf: TEST_AS_OF,
    now: TEST_NOW,
    valuations: DEFAULT_POINT_VALUATIONS,
  });
  assert.equal(standardDay.length, 1);
  assert.equal(standardDay[0].primaryPlatform, 'Direct Card');
  assert.equal(standardDay[0].recommendedCard, 'American Express Gold');
  assert.equal(standardDay[0].rawPercentValue, 8);
  assert.equal(standardDay[0].effectiveValue, '~8% back');
  assert.equal(standardDay[0].warnings.length, 0);

  const rentDay = calculateRankedStacks(venue, USER_CARDS, true, {
    asOf: TEST_AS_OF,
    now: TEST_NOW,
    valuations: DEFAULT_POINT_VALUATIONS,
  });
  assert.equal(rentDay.length, 1);
  assert.equal(rentDay[0].primaryPlatform, 'Direct Card');
  assert.equal(rentDay[0].recommendedCard, 'Bilt Mastercard');
  assert.equal(rentDay[0].rawPercentValue, 10.8);
  assert.equal(rentDay[0].effectiveValue, '~10.8% back');
  assert.ok(
    rentDay[0].warnings.some((w) => w.code === 'rent-day-cap'),
    'Rent Day Bilt winner includes rent-day-cap warning'
  );
});

test('quickStackVenue: Ella Funt leaves unverified Bilt unchecked initially, and confirming 5x Bilt boosts Seated + Bilt to 30.2%', () => {
  const ellaFunt = VENUES.find((v) => v.id === 'ella-funt');
  assert.ok(ellaFunt, 'Ella Funt exists in catalog');
  const originalBilt = ellaFunt.bilt ? { ...ellaFunt.bilt } : undefined;

  const initialDraft = createInitialLiveOfferDraft({ venue: ellaFunt });
  assert.equal(initialDraft.restaurantName, 'Ella Funt');
  assert.equal(initialDraft.biltEnabled, false, 'unverified Bilt proxy must stay unchecked initially');
  assert.equal(initialDraft.biltMultiplier, '', 'unverified Bilt multiplier must not be auto-populated');
  assert.equal(initialDraft.seatedEnabled, true);
  assert.equal(initialDraft.seatedPercentage, '17');
  assert.equal(initialDraft.inKindEnabled, true);
  assert.equal(initialDraft.inKindPercentage, '20');

  const initialVenue = buildQuickStackVenue(initialDraft, ellaFunt);
  assert.equal(initialVenue.bilt, undefined, 'unchecked Bilt is omitted from simulated venue');

  // Under NYC total-bill normalization (8.875% tax + 20% tip, fbShare ≈ 0.7759):
  // Seated 17% F&B + 8% Amex Gold = 21.2%; inKind 20% F&B + 8% card on tax+tip = 17.3%
  const initialStacks = calculateRankedStacks(initialVenue, USER_CARDS, false, {
    asOf: TEST_AS_OF,
    now: TEST_NOW,
    valuations: DEFAULT_POINT_VALUATIONS,
  });
  assert.equal(initialStacks[0].primaryPlatform, 'Seated');
  assert.equal(initialStacks[0].rawPercentValue, 21.2);
  assert.equal(initialStacks[1].primaryPlatform, 'inKind');
  assert.equal(initialStacks[1].rawPercentValue, 17.3);

  const confirmedDraft = {
    ...initialDraft,
    biltEnabled: true,
    biltMultiplier: '5',
  };
  const confirmedVenue = buildQuickStackVenue(confirmedDraft, ellaFunt);
  assert.ok(confirmedVenue.bilt, 'confirmed Bilt is attached');
  assert.equal(confirmedVenue.bilt.verified, true);
  assert.equal(confirmedVenue.bilt.source, 'curated');
  assert.equal(confirmedVenue.bilt.baseMultiplier, 5);

  // Ensure static catalog venue was not mutated
  assert.deepEqual(ellaFunt.bilt, originalBilt);

  const confirmedStacks = calculateRankedStacks(confirmedVenue, USER_CARDS, false, {
    asOf: TEST_AS_OF,
    now: TEST_NOW,
    valuations: DEFAULT_POINT_VALUATIONS,
  });
  assert.equal(confirmedStacks[0].primaryPlatform, 'Seated');
  assert.equal(confirmedStacks[0].rawPercentValue, 30.2);
  assert.equal(confirmedStacks[0].effectiveValue, '~30.2% back');
  assert.equal(confirmedStacks[0].runnerUpPlatform, 'inKind');
  assert.equal(confirmedStacks[0].marginVsNextPct, 12.9);
  const inKindRunnerUp = confirmedStacks.find((s) => s.primaryPlatform === 'inKind');
  assert.ok(inKindRunnerUp, 'inKind remains in ranked comparison');
  assert.equal(inKindRunnerUp.rawPercentValue, 17.3);
});

test("quickStackVenue: Jack's Wife Freda live offer overrides flip winner between inKind and Seated", () => {
  const jwf = VENUES.find((v) => v.id === 'jacks-wife-freda-soho');
  assert.ok(jwf, "Jack's Wife Freda exists in catalog");

  const initialDraft = createInitialLiveOfferDraft({ venue: jwf });
  assert.equal(initialDraft.seatedEnabled, true);
  assert.equal(initialDraft.seatedPercentage, '15');
  assert.equal(initialDraft.inKindEnabled, true);
  assert.equal(initialDraft.inKindPercentage, '20');

  const initialStacks = calculateRankedStacks(
    buildQuickStackVenue(initialDraft, jwf),
    USER_CARDS,
    false,
    { asOf: TEST_AS_OF, now: TEST_NOW, valuations: DEFAULT_POINT_VALUATIONS }
  );
  assert.equal(initialStacks[0].primaryPlatform, 'Seated');
  assert.equal(initialStacks[0].rawPercentValue, 19.6);
  assert.equal(initialStacks[1].primaryPlatform, 'inKind');
  assert.equal(initialStacks[1].rawPercentValue, 17.3);

  // Higher live inKind offer (25%) flips winner to inKind (21.2% vs 19.6% Seated)
  const promoInKindVenue = buildQuickStackVenue(
    { ...initialDraft, inKindPercentage: '25' },
    jwf
  );
  const promoInKindStacks = calculateRankedStacks(promoInKindVenue, USER_CARDS, false, {
    asOf: TEST_AS_OF,
    now: TEST_NOW,
    valuations: DEFAULT_POINT_VALUATIONS,
  });
  assert.equal(promoInKindStacks[0].primaryPlatform, 'inKind');
  assert.equal(promoInKindStacks[0].rawPercentValue, 21.2);

  // Live 22% Seated flips winner back to Seated (25.1% vs 21.2% inKind)
  const liveSeatedVenue = buildQuickStackVenue(
    { ...initialDraft, inKindPercentage: '25', seatedPercentage: '22' },
    jwf
  );
  const liveStacks = calculateRankedStacks(liveSeatedVenue, USER_CARDS, false, {
    asOf: TEST_AS_OF,
    now: TEST_NOW,
    valuations: DEFAULT_POINT_VALUATIONS,
  });
  assert.equal(liveStacks[0].primaryPlatform, 'Seated');
  assert.equal(liveStacks[0].rawPercentValue, 25.1);
  assert.equal(liveStacks[0].effectiveValue, '~25.1% back');
  assert.equal(liveStacks[0].runnerUpPlatform, 'inKind');
  assert.equal(liveStacks[0].marginVsNextPct, 3.9);
  assert.equal(liveStacks[1].primaryPlatform, 'inKind');
  assert.equal(liveStacks[1].rawPercentValue, 21.2);
});

test('quickStackVenue: empty-wallet zero-card fallback returns 0% back without errors', () => {
  const draft = createInitialLiveOfferDraft({ query: 'Atomix' });
  const venue = buildQuickStackVenue(draft);
  const disabledCards: CardProfile[] = USER_CARDS.map((c) => ({ ...c, enabled: false }));

  for (const wallet of [[] as CardProfile[], disabledCards]) {
    const stacks = calculateRankedStacks(venue, wallet, false, {
      asOf: TEST_AS_OF,
      now: TEST_NOW,
      valuations: DEFAULT_POINT_VALUATIONS,
    });
    assert.equal(stacks.length, 1);
    assert.equal(stacks[0].primaryPlatform, 'Direct Card');
    assert.equal(stacks[0].rawPercentValue, 0);
    assert.equal(stacks[0].effectiveValue, '0% back');
  }
});

test('quickStackVenue: invalid, blank, negative, and out-of-range numeric inputs are safely clamped or disabled', () => {
  assert.equal(parseOfferNumber('', 100), null);
  assert.equal(parseOfferNumber('   ', 100), null);
  assert.equal(parseOfferNumber('abc', 100), null);
  assert.equal(parseOfferNumber('NaN', 100), null);
  assert.equal(parseOfferNumber('Infinity', 100), null);
  assert.equal(parseOfferNumber('-5', 100), null);
  assert.equal(parseOfferNumber('0', 100), null);
  assert.equal(parseOfferNumber('150', 100), 100);
  assert.equal(parseOfferNumber('40', 25), 25);
  assert.equal(parseOfferNumber('5.5', 25), 5.5);

  const invalidVenue = buildQuickStackVenue({
    restaurantName: '  ',
    biltEnabled: true,
    biltMultiplier: '-3',
    seatedEnabled: true,
    seatedPercentage: 'abc',
    seatedBookingRequired: true,
    inKindEnabled: true,
    inKindPercentage: '0',
    blackbirdEnabled: true,
    blackbirdFlyEarn: '',
    resyEnabled: true,
    resyBonusMultiplier: 'Infinity',
  });
  assert.equal(invalidVenue.name, 'Custom restaurant');
  assert.equal(invalidVenue.bilt, undefined);
  assert.equal(invalidVenue.seated, undefined);
  assert.equal(invalidVenue.inKind, undefined);
  assert.equal(invalidVenue.blackbird, undefined);
  assert.equal(invalidVenue.resyRewards, undefined);

  const clampedVenue = buildQuickStackVenue({
    restaurantName: 'Clamp Bistro',
    biltEnabled: true,
    biltMultiplier: '99',
    seatedEnabled: true,
    seatedPercentage: '250',
    seatedBookingRequired: false,
    inKindEnabled: true,
    inKindPercentage: '180',
    blackbirdEnabled: true,
    blackbirdFlyEarn: '25000',
    resyEnabled: true,
    resyBonusMultiplier: '80',
  });
  assert.equal(clampedVenue.bilt?.baseMultiplier, 25);
  assert.equal(clampedVenue.bilt?.verified, true);
  assert.equal(clampedVenue.bilt?.source, 'curated');
  assert.equal(clampedVenue.seated?.rewardPercentage, 100);
  assert.equal(clampedVenue.inKind?.bonusPercentage, 100);
  assert.equal(clampedVenue.blackbird?.flyEarn, 10000);
  assert.equal(clampedVenue.resyRewards?.bonusMultiplier, 25);

  const verifiedVenue: Venue = {
    id: 'v-verified-bilt',
    name: 'Verified Bilt Spot',
    neighborhood: 'SoHo',
    address: '100 Greene St',
    lat: 40.7233,
    lng: -74.0005,
    cuisine: 'American',
    priceRange: '$$',
    description: '',
    hours: [],
    bilt: {
      available: true,
      baseMultiplier: 5,
      isNeighborhoodPartner: true,
      source: 'curated',
      verified: true,
    },
  };
  const verifiedDraft = createInitialLiveOfferDraft({ venue: verifiedVenue });
  assert.equal(verifiedDraft.biltEnabled, true);
  assert.equal(verifiedDraft.biltMultiplier, '5');
});

test('quickStackVenue: clampOfferInputValue clamps displayed input values to [0, max] while preserving intermediate typing states', () => {
  assert.equal(clampOfferInputValue('', 100), '');
  assert.equal(clampOfferInputValue('   ', 100), '');
  assert.equal(clampOfferInputValue('abc', 100), '');
  assert.equal(clampOfferInputValue('Infinity', 100), '');
  assert.equal(clampOfferInputValue('-5', 100), '0');
  assert.equal(clampOfferInputValue('0', 100), '0');
  assert.equal(clampOfferInputValue('5.', 25), '5.');
  assert.equal(clampOfferInputValue('5.5', 25), '5.5');
  assert.equal(clampOfferInputValue('100', 100), '100');
  assert.equal(clampOfferInputValue('150', 100), '100');
  assert.equal(clampOfferInputValue('100.5', 100), '100');
  assert.equal(clampOfferInputValue('40', 25), '25');
  assert.equal(clampOfferInputValue('25000', 10000), '10000');
});
