import { test } from 'node:test';
import assert from 'node:assert/strict';
import { venueNextActions } from '../src/utils/nextActions';
import { CardProfile, Venue } from '../src/types';

const base = {
  id: 'v1',
  name: 'Le Pavillon',
  neighborhood: 'Midtown' as never,
  address: '702 2nd Ave',
  lat: 40.7485,
  lng: -73.9725,
  cuisine: 'French' as never,
  priceRange: '$$$' as const,
  description: 'Le Pavillon in Midtown offering signature French fare.',
  hours: [],
};

test('Resy Rewards venue gets an up-to-8x directive via the Rewards tab', () => {
  const venue = {
    ...base,
    resyRewards: { available: true, bonusMultiplier: 4 },
  } as unknown as Venue;
  const actions = venueNextActions(venue, 'https://maps.example.com');
  const resy = actions.find((a) => a.program === 'Resy Rewards');
  assert.ok(resy, 'missing Resy Rewards action');
  assert.match(resy.action, /Rewards tab/);
  assert.match(resy.action, /up to 8x total on the Gold Card/);
  assert.match(resy.action, /4 extra MR points per dollar/);
  assert.doesNotMatch(resy.action, /to earn 8x/);
});

test('venue without Resy Rewards gets no Resy action', () => {
  const actions = venueNextActions(base as unknown as Venue, 'https://maps.example.com');
  assert.ok(!actions.some((a) => a.program === 'Resy Rewards'));
});

test('catalog keeps all six Resy Rewards launch venues (weekly refresh once dropped them)', async () => {
  const { default: venues } = await import('../src/data/venues.json');
  const names = (venues as Venue[]).filter((v) => v.resyRewards?.available).map((v) => v.name).sort();
  assert.deepEqual(names, ['Carne Mare', 'Hearth', 'Kiko', 'Le Crocodile', 'Le Pavillon', 'OPTO']);
});

test('Seated and Bilt actions do not link to the venue booking page (that skips the reward platform)', () => {
  const venue = {
    ...base,
    bookingUrl: 'https://resy.com/cities/ny/le-pavillon',
    seated: { available: true, bookingRequired: false, rewardPercentage: 10 },
    bilt: { available: true, baseMultiplier: 3 },
  } as unknown as Venue;
  const actions = venueNextActions(venue, 'https://maps.example.com');
  const seated = actions.find((a) => a.program === 'Seated');
  const bilt = actions.find((a) => a.program === 'Bilt');
  assert.ok(seated && bilt, 'missing Seated or Bilt action');
  assert.equal(seated.url, undefined);
  assert.equal(bilt.url, undefined);
  // The booking page stays reachable from its own action
  assert.equal(actions.find((a) => a.program === 'Book')?.url, 'https://resy.com/cities/ny/le-pavillon');
});

test('stale catalog hides program actions but keeps directions and booking', async () => {
  const { visibleActions } = await import('../src/utils/nextActions');
  const venue = {
    ...base,
    bookingUrl: 'https://www.opentable.com/r/le-pavillon',
    seated: { available: true, bookingRequired: false, rewardPercentage: 10 },
    inKind: { available: true, bonusPercentage: 20 },
  } as unknown as Venue;
  const actions = venueNextActions(venue, 'https://maps.example.com');
  assert.deepEqual(visibleActions(actions, 'hidden').map((a) => a.program), ['Go', 'Book']);
  assert.deepEqual(
    visibleActions(actions, 'muted').map((a) => a.program),
    ['inKind', 'Seated', 'Go', 'Book']
  );
});

test('venueNextActions reflects active wallet and Rent Day for Bilt and Resy Rewards', () => {
  const fullWallet: CardProfile[] = [
    { id: 'bilt', name: 'Bilt Mastercard', diningMultiplier: 3, rentDayMultiplier: 6, pointType: 'Bilt Points', enabled: true },
    { id: 'csr', name: 'Chase Sapphire Reserve', diningMultiplier: 3, pointType: 'Chase UR', enabled: true },
    { id: 'amex-gold', name: 'American Express Gold', diningMultiplier: 4, pointType: 'Amex MR', enabled: true },
  ];
  const noBiltNoAmex = fullWallet.map((c) =>
    c.id === 'bilt' || c.id === 'amex-gold' ? { ...c, enabled: false } : c
  );
  const emptyWallet = fullWallet.map((c) => ({ ...c, enabled: false }));
  const comboVenue = {
    ...base,
    bilt: { available: true, baseMultiplier: 3, isNeighborhoodPartner: true },
    resyRewards: { available: true, bonusMultiplier: 4 },
  } as unknown as Venue;

  // Rent Day with full wallet -> Bilt shows +6x Rent Day = 9x total, Resy shows up to 8x on Gold Card
  const rentDayActions = venueNextActions(comboVenue, 'https://maps.example.com', fullWallet, true);
  assert.match(rentDayActions.find((a) => a.program === 'Bilt')!.action, /\+6x on Bilt Card Rent Day = 9x total/);
  assert.match(rentDayActions.find((a) => a.program === 'Resy Rewards')!.action, /up to 8x total on the Gold Card/);

  // Bilt + Amex Gold disabled -> uses Chase Sapphire Reserve for Bilt and omits Gold Card / 8x from Resy
  const disabledActions = venueNextActions(comboVenue, 'https://maps.example.com', noBiltNoAmex, true);
  const biltDisabled = disabledActions.find((a) => a.program === 'Bilt')!.action;
  const resyDisabled = disabledActions.find((a) => a.program === 'Resy Rewards')!.action;
  assert.match(biltDisabled, /Chase Sapphire Reserve/);
  assert.match(biltDisabled, /\+3x Bilt Dining bonus/);
  assert.doesNotMatch(biltDisabled, /\+3x on Bilt Card|\+6x on Bilt Card|Rent Day/);
  assert.doesNotMatch(resyDisabled, /Gold Card|8x total|4x MR/);

  // Empty wallet -> neutral copy with no disabled card names
  const emptyActions = venueNextActions(comboVenue, 'https://maps.example.com', emptyWallet, false);
  const biltEmpty = emptyActions.find((a) => a.program === 'Bilt')!.action;
  assert.match(biltEmpty, /\+3x Bilt Dining bonus/);
  assert.doesNotMatch(biltEmpty, /Bilt Card|Chase Sapphire|Amex Gold/);

  // Non-Rent Day with both Bilt and Amex Gold enabled -> matches calculateBestStack by preferring Amex Gold linked in Bilt
  const nonRentDayFull = venueNextActions(comboVenue, 'https://maps.example.com', fullWallet, false);
  const biltNonRentDay = nonRentDayFull.find((a) => a.program === 'Bilt')!.action;
  assert.match(biltNonRentDay, /American Express Gold linked in Bilt/);
  assert.doesNotMatch(biltNonRentDay, /\+3x on Bilt Card/);

  // Cents-based card ranking: CSR (3x Chase UR = 6%) beats Robinhood Gold (3x Cash Back = 3%) even when Robinhood is first
  const robinhoodFirstWallet: CardProfile[] = [
    { id: 'robinhood', name: 'Robinhood Gold Card', diningMultiplier: 3, pointType: 'Cash Back', enabled: true },
    { id: 'csr', name: 'Chase Sapphire Reserve', diningMultiplier: 3, pointType: 'Chase UR', enabled: true },
    { id: 'bilt', name: 'Bilt Mastercard', diningMultiplier: 3, rentDayMultiplier: 6, pointType: 'Bilt Points', enabled: false },
    { id: 'amex-gold', name: 'American Express Gold', diningMultiplier: 4, pointType: 'Amex MR', enabled: false },
  ];
  const centsRankedActions = venueNextActions(comboVenue, 'https://maps.example.com', robinhoodFirstWallet, false);
  const biltCentsRanked = centsRankedActions.find((a) => a.program === 'Bilt')!.action;
  assert.match(biltCentsRanked, /Chase Sapphire Reserve linked in Bilt/);
  assert.doesNotMatch(biltCentsRanked, /Robinhood Gold Card/);

  // Missing/undefined resyRewards.bonusMultiplier defaults to 4 without producing NaN
  const missingBonusVenue = {
    ...base,
    resyRewards: { available: true },
  } as unknown as Venue;
  const missingBonusActions = venueNextActions(missingBonusVenue, 'https://maps.example.com', fullWallet, false);
  const missingBonusResy = missingBonusActions.find((a) => a.program === 'Resy Rewards')!.action;
  assert.match(missingBonusResy, /up to 8x total on the Gold Card/);
  assert.doesNotMatch(missingBonusResy, /NaN/);
});

test('venueNextActions rejects non-HTTP(S) schemes and malformed bookingUrls', () => {
  const disallowedUrls = [
    'data:text/plain,marker',
    'DATA:text/plain,marker',
    '  data:text/html,<script>alert(1)</script>  ',
    'javascript:alert(1)',
    'JavaScript:alert(1)',
    '  javascript:void(0)',
    'vbscript:msgbox(1)',
    'file:///etc/passwd',
    'tel:+12125551234',
    'mailto:book@example.com',
    'customapp://reserve/123',
    '//evil.example/book',
    'not a valid url',
    'http://',
    '',
    '   ',
  ];

  for (const badUrl of disallowedUrls) {
    const venue = {
      ...base,
      bookingUrl: badUrl,
      resyRewards: { available: true, bonusMultiplier: 4 },
    } as unknown as Venue;
    const actions = venueNextActions(venue, 'https://maps.example.com');
    const resy = actions.find((a) => a.program === 'Resy Rewards');
    assert.ok(resy, `missing Resy Rewards action for ${JSON.stringify(badUrl)}`);
    assert.equal(resy.url, undefined, `Resy Rewards should clear url for ${JSON.stringify(badUrl)}`);
    assert.equal(
      actions.find((a) => a.program === 'Book'),
      undefined,
      `Book action should be omitted for ${JSON.stringify(badUrl)}`
    );
    assert.ok(
      actions.every((a) => a.url !== badUrl),
      `no action should carry disallowed url ${JSON.stringify(badUrl)}`
    );
  }
});

test('venueNextActions preserves valid http/https bookingUrls including URLs longer than 500 chars', () => {
  const longQuery = 'x'.repeat(850);
  const longGoogleReserveUrl = `https://www.google.com/maps/reserve/v/dine/c/example?source=pa&token=${longQuery}`;
  assert.ok(longGoogleReserveUrl.length > 900);

  const validCases: Array<{ input: string; expected: string }> = [
    { input: 'http://www.leafbarandlounge.com/reservations', expected: 'http://www.leafbarandlounge.com/reservations' },
    { input: 'https://resy.com/cities/ny/le-pavillon', expected: 'https://resy.com/cities/ny/le-pavillon' },
    { input: '  HTTPS://resy.com/cities/ny/le-pavillon  ', expected: 'https://resy.com/cities/ny/le-pavillon' },
    { input: longGoogleReserveUrl, expected: longGoogleReserveUrl },
  ];

  for (const { input, expected } of validCases) {
    const venue = {
      ...base,
      bookingUrl: input,
      resyRewards: { available: true, bonusMultiplier: 4 },
    } as unknown as Venue;
    const actions = venueNextActions(venue, 'https://maps.example.com');
    assert.equal(actions.find((a) => a.program === 'Book')?.url, expected);
    assert.equal(actions.find((a) => a.program === 'Resy Rewards')?.url, expected);
  }
});

test('all existing catalog bookingUrls remain valid and untruncated in venueNextActions', async () => {
  const { default: venues } = await import('../src/data/venues.json');
  const withBooking = (venues as Venue[]).filter((v) => Boolean(v.bookingUrl));
  assert.ok(withBooking.length > 0, 'expected catalog venues with bookingUrl');
  let over500Count = 0;
  for (const venue of withBooking) {
    const actions = venueNextActions(venue, 'https://maps.example.com');
    const book = actions.find((a) => a.program === 'Book');
    assert.ok(book?.url, `expected Book action with valid url for ${venue.name}`);
    assert.match(book.url, /^https?:\/\//);
    if (venue.bookingUrl!.length > 500) {
      over500Count++;
      assert.ok(book.url.length > 500, `long bookingUrl for ${venue.name} should not be truncated`);
    }
  }
  assert.ok(over500Count >= 4, 'expected at least 4 catalog bookingUrls longer than 500 chars');
});
