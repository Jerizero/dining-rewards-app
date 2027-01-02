import { test } from 'node:test';
import assert from 'node:assert/strict';
import { getBookingProviderName, PARTNER_ACTION_URLS, sanitizeBookingUrl, venueNextActions } from '../src/utils/nextActions';
import {
  clusterVenues,
  computeBounds,
  computeFitView,
  computeViewportBounds,
  computeVisibleTiles,
  filterItemsByBounds,
  formatPinPercent,
  latLngToWorldPx,
  worldPxToLatLng,
} from '../src/utils/mapCluster';
import { calculateRankedStacks } from '../src/utils/calculator';
import {
  buildVenueProgramBadges,
  formatVenueHoursLabel,
  resolveVenueHoursStatus,
  resolveWinningCard,
} from '../src/utils/venueDisplay';
import { VENUES, CATALOG_AS_OF } from '../src/data/venues';
import { CardProfile, Venue } from '../src/types';
import type { PointValuations } from '../src/types';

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
    bilt: { available: true, baseMultiplier: 3, verified: true },
  } as unknown as Venue;
  const actions = venueNextActions(venue, 'https://maps.example.com');
  const seated = actions.find((a) => a.program === 'Seated');
  const bilt = actions.find((a) => a.program === 'Bilt');
  assert.ok(seated && bilt, 'missing Seated or Bilt action');
  assert.equal(seated.url, PARTNER_ACTION_URLS.Seated);
  assert.equal(bilt.url, PARTNER_ACTION_URLS.Bilt);
  assert.notEqual(seated.url, venue.bookingUrl);
  assert.notEqual(bilt.url, venue.bookingUrl);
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
    bilt: { available: true, baseMultiplier: 3, isNeighborhoodPartner: true, verified: true },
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

test('venueNextActions flags inKind against Bilt & Seated and flags Seated bookingRequired against third-party Book link', () => {
  const venue = {
    ...base,
    bookingUrl: 'https://resy.com/cities/ny/le-pavillon',
    inKind: { available: true, bonusPercentage: 20 },
    seated: { available: true, bookingRequired: true, rewardPercentage: 15 },
    bilt: { available: true, baseMultiplier: 3, isNeighborhoodPartner: true, verified: true },
  } as unknown as Venue;

  const actions = venueNextActions(venue, 'https://maps.example.com', {
    now: new Date('2026-12-11T12:00:00Z'),
  });
  const byProgram = Object.fromEntries(actions.map((a) => [a.program, a]));

  assert.equal(byProgram.inKind.exclusivityGroup, 'in-app-exclusive');
  assert.match(byProgram.inKind.action, /food and beverage only \(excludes tax and tip\)/i);
  assert.doesNotMatch(byProgram.inKind.action, /Costco/i);
  assert.deepEqual(byProgram.inKind.conflictsWith, ['Bilt', 'Seated']);
  assert.match(byProgram.inKind.conflictNote ?? '', /forfeits card-linked rewards/i);

  assert.equal(byProgram.Seated.exclusivityGroup, 'card-linked');
  assert.deepEqual(byProgram.Seated.conflictsWith, ['inKind', 'Book']);
  assert.match(byProgram.Seated.conflictNote ?? '', /third-party booking links/i);

  assert.equal(byProgram.Bilt.exclusivityGroup, 'card-linked');
  assert.deepEqual(byProgram.Bilt.conflictsWith, ['inKind']);
  assert.equal(byProgram.Bilt.conflictNote, undefined);

  assert.equal(byProgram.Book.exclusivityGroup, 'venue');
  assert.deepEqual(byProgram.Book.conflictsWith, ['Seated']);
  assert.match(byProgram.Book.conflictNote ?? '', /skips Seated/i);
});

test('venueNextActions omits duplicate inKind conflictNote on Seated when bookingRequired is false', () => {
  const venue = {
    ...base,
    inKind: { available: true, bonusPercentage: 20 },
    seated: { available: true, bookingRequired: false, rewardPercentage: 15 },
    bilt: { available: true, baseMultiplier: 3, isNeighborhoodPartner: true, verified: true },
  } as unknown as Venue;

  const actions = venueNextActions(venue, 'https://maps.example.com', {
    now: new Date('2026-12-11T12:00:00Z'),
  });
  const byProgram = Object.fromEntries(actions.map((a) => [a.program, a]));
  assert.deepEqual(byProgram.Seated.conflictsWith, ['inKind']);
  assert.equal(byProgram.Seated.conflictNote, undefined);
  assert.deepEqual(byProgram.Bilt.conflictsWith, ['inKind']);
  assert.equal(byProgram.Bilt.conflictNote, undefined);
});

test('venueNextActions omits expired offers', () => {
  const venue = {
    ...base,
    inKind: { available: true, bonusPercentage: 20, expiresAt: '2026-12-01' },
    bilt: { available: true, baseMultiplier: 3, isNeighborhoodPartner: true, verified: true },
  } as unknown as Venue;

  const actions = venueNextActions(venue, 'https://maps.example.com', {
    now: new Date('2026-12-11T12:00:00Z'),
  });
  assert.deepEqual(
    actions.map((a) => a.program),
    ['Bilt', 'Go']
  );
  assert.equal(actions[0].conflictsWith, undefined);
});

test('venueNextActions omits individual offers whose verifiedAt is older than 45 days', () => {
  const venue = {
    ...base,
    inKind: { available: true, bonusPercentage: 20, verifiedAt: '2026-09-01' },
    bilt: { available: true, baseMultiplier: 3, isNeighborhoodPartner: true, verified: true },
  } as unknown as Venue;

  const actions = venueNextActions(venue, 'https://maps.example.com', {
    asOf: '2026-12-06',
    now: new Date('2026-12-12T12:00:00Z'),
  });
  assert.deepEqual(actions.map((a) => a.program), ['Bilt', 'Go']);
  assert.equal(actions[0].conflictsWith, undefined);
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
  const expectedSanitizedLongUrl = `https://www.google.com/maps/reserve/v/dine/c/example?token=${longQuery}`;
  assert.ok(longGoogleReserveUrl.length > 900);
  assert.ok(expectedSanitizedLongUrl.length > 850);

  const validCases: Array<{ input: string; expected: string }> = [
    { input: 'http://www.leafbarandlounge.com/reservations', expected: 'http://www.leafbarandlounge.com/reservations' },
    { input: 'https://resy.com/cities/ny/le-pavillon', expected: 'https://resy.com/cities/ny/le-pavillon' },
    { input: '  HTTPS://resy.com/cities/ny/le-pavillon  ', expected: 'https://resy.com/cities/ny/le-pavillon' },
    { input: longGoogleReserveUrl, expected: expectedSanitizedLongUrl },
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

test('all existing catalog bookingUrls are sanitized, clean, and valid in venueNextActions', async () => {
  const { default: venues } = await import('../src/data/venues.json');
  const withBooking = (venues as Venue[]).filter((v) => Boolean(v.bookingUrl));
  assert.ok(withBooking.length > 0, 'expected catalog venues with bookingUrl');
  for (const venue of withBooking) {
    const rawUrl = venue.bookingUrl!;
    assert.equal(sanitizeBookingUrl(rawUrl), rawUrl, `catalog bookingUrl for ${venue.name} should already be sanitized`);
    const parsed = new URL(rawUrl);
    assert.notEqual(parsed.hostname.toLowerCase(), 'www.opentable.com.au', `${venue.name} should not use opentable.com.au`);
    assert.equal(parsed.searchParams.has('sourceurl'), false, `${venue.name} should not contain Chrome sourceurl`);
    assert.equal(parsed.searchParams.has('date'), false, `${venue.name} should not contain hardcoded date`);
    assert.equal(parsed.searchParams.has('rwg_token'), false, `${venue.name} should not contain rwg_token`);
    if (parsed.hostname.toLowerCase().endsWith('opentable.com')) {
      for (const param of ['sd', 'p', 'avt', 'sp']) {
        assert.equal(parsed.searchParams.has(param), false, `${venue.name} should not contain OpenTable ${param}`);
      }
    }
    if (parsed.hostname.toLowerCase().endsWith('resy.com') || parsed.hostname.toLowerCase().endsWith('yelp.com')) {
      for (const param of ['spot_id', 'destination', 'promotion']) {
        assert.equal(parsed.searchParams.has(param), false, `${venue.name} should not contain ${param}`);
      }
    }
    const actions = venueNextActions(venue, 'https://maps.example.com');
    const book = actions.find((a) => a.program === 'Book');
    assert.ok(book?.url, `expected Book action with valid url for ${venue.name}`);
    assert.equal(book.url, rawUrl);
    assert.match(book.url, /^https?:\/\//);
    const provider = getBookingProviderName(rawUrl);
    if (provider) {
      assert.equal(book.action, `Grab a table on ${provider}.`);
    } else {
      assert.equal(book.action, 'Grab a table on the venue booking page.');
    }
  }
});

test('venueNextActions names booking provider on Book action and drops non-booking URLs', () => {
  const resyActions = venueNextActions(
    { ...base, bookingUrl: 'https://resy.com/cities/ny/le-pavillon?date=2025-03-18&seats=2' } as unknown as Venue,
    'https://maps.example.com'
  );
  const resyBook = resyActions.find((a) => a.program === 'Book');
  assert.equal(resyBook?.action, 'Grab a table on Resy.');
  assert.equal(resyBook?.url, 'https://resy.com/cities/ny/le-pavillon');

  const directActions = venueNextActions(
    { ...base, bookingUrl: 'https://www.gigino-trattoria.com/reservations/' } as unknown as Venue,
    'https://maps.example.com'
  );
  const directBook = directActions.find((a) => a.program === 'Book');
  assert.equal(directBook?.action, 'Grab a table on the venue booking page.');
  assert.equal(directBook?.url, 'https://www.gigino-trattoria.com/reservations/');

  for (const nonBookingUrl of ['https://www.yelp.com/biz/tavola-new-york', 'https://resy.com/']) {
    const actions = venueNextActions(
      { ...base, bookingUrl: nonBookingUrl } as unknown as Venue,
      'https://maps.example.com'
    );
    assert.equal(actions.find((a) => a.program === 'Book'), undefined);
  }
});

test('Seated next action displays base-to-max range and monthly activation copy without receipt upload', () => {
  const venue = {
    ...base,
    seated: {
      available: true,
      rewardPercentage: 10,
      baseRewardPercentage: 10,
      maxRewardPercentage: 30,
      activationRequired: true,
      bookingRequired: false,
    },
  } as unknown as Venue;
  const actions = venueNextActions(venue, 'https://maps.example.com');
  const seated = actions.find((a) => a.program === 'Seated');
  assert.ok(seated, 'missing Seated action');
  assert.equal(seated.url, PARTNER_ACTION_URLS.Seated);
  assert.match(seated.action, /10% to 30%/);
  assert.match(seated.action, /activate this restaurant for the month in Seated/i);
  assert.match(seated.action, /no receipt upload/i);
});

test('Bilt proxy venue includes app confirmation note while curated Bilt venue keeps verified copy', () => {
  const proxyVenue = {
    ...base,
    bilt: {
      available: true,
      baseMultiplier: 3,
      isNeighborhoodPartner: true,
      source: 'rewards-network-proxy',
      verified: false,
    },
  } as unknown as Venue;
  const defaultProxyBilt = venueNextActions(proxyVenue, 'https://maps.example.com').find((a) => a.program === 'Bilt');
  assert.equal(defaultProxyBilt, undefined, 'unverified proxy Bilt action should be omitted by default');

  const proxyBilt = venueNextActions(proxyVenue, 'https://maps.example.com', { includeUnverifiedBilt: true }).find((a) => a.program === 'Bilt');
  assert.ok(proxyBilt, 'missing proxy Bilt action');
  assert.equal(proxyBilt.url, PARTNER_ACTION_URLS.Bilt);
  assert.match(proxyBilt.action, /Confirm enrollment in the Bilt app/i);
  assert.match(proxyBilt.action, /~3x/);
  assert.match(proxyBilt.action, /~6x total/);

  const curatedVenue = {
    ...base,
    bilt: {
      available: true,
      baseMultiplier: 5,
      isNeighborhoodPartner: true,
      source: 'curated',
      verified: true,
    },
  } as unknown as Venue;
  const curatedBilt = venueNextActions(curatedVenue, 'https://maps.example.com').find((a) => a.program === 'Bilt');
  assert.ok(curatedBilt, 'missing curated Bilt action');
  assert.doesNotMatch(curatedBilt.action, /proxy/i);
  assert.match(curatedBilt.action, /neighborhood partner/i);
  assert.match(curatedBilt.action, /5x Bilt Dining bonus/);

  const missingFlagVenue = {
    ...base,
    bilt: {
      available: true,
      baseMultiplier: 3,
      isNeighborhoodPartner: true,
    },
  } as unknown as Venue;
  const defaultMissingFlagBilt = venueNextActions(missingFlagVenue, 'https://maps.example.com').find((a) => a.program === 'Bilt');
  assert.equal(defaultMissingFlagBilt, undefined, 'missing-verified Bilt action should be omitted by default');

  const missingFlagBilt = venueNextActions(missingFlagVenue, 'https://maps.example.com', { includeUnverifiedBilt: true }).find((a) => a.program === 'Bilt');
  assert.ok(missingFlagBilt, 'missing undefined-verified Bilt action');
  assert.match(missingFlagBilt.action, /Confirm enrollment in the Bilt app/i);
  assert.match(missingFlagBilt.action, /~3x/);
  assert.match(missingFlagBilt.action, /~6x total/);
  assert.doesNotMatch(missingFlagBilt.action, /neighborhood partner/i);
});

test('catalog generator stores Seated ranges/activation flags and tags Bilt curated vs proxy provenance', async () => {
  const fs = await import('node:fs');
  const os = await import('node:os');
  const path = await import('node:path');
  const { execFileSync } = await import('node:child_process');
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'catalog-gen-test-'));
  try {
    fs.mkdirSync(path.join(tmpDir, 'seated'), { recursive: true });
    fs.mkdirSync(path.join(tmpDir, 'bilt'), { recursive: true });
    fs.writeFileSync(
      path.join(tmpDir, 'seated/all_seated_nyc.json'),
      JSON.stringify([
        { id: 's1', name: 'Test Seated Spot', baseReward: 10, maxReward: 30, isDineIn: false, latitude: 40.72, longitude: -74.0, address: '1 Main St, New York, NY' },
      ])
    );
    fs.writeFileSync(
      path.join(tmpDir, 'bilt/all_bilt_nyc.json'),
      JSON.stringify([
        { id: 'b1', name: 'Charlie Bird', benefits: [{ value: '3' }], location: { latitude: 40.728, longitude: -74.003 } },
        { id: 'b2', name: 'Proxy Bilt Spot', benefits: [{ value: '3' }], location: { latitude: 40.725, longitude: -74.001 } },
      ])
    );
    const outPath = path.join(tmpDir, 'venues.json');
    execFileSync(process.execPath, [path.resolve(process.cwd(), 'scripts/generate_full_catalog.cjs')], {
      env: { ...process.env, DINING_RAW_DIR: tmpDir, DINING_OUTPUT_PATH: outPath, DINING_PREVIOUS_PATH: path.resolve(process.cwd(), 'tests/fixtures/catalog-sample.json') },
      stdio: 'pipe',
    });
    const generated = JSON.parse(fs.readFileSync(outPath, 'utf8')) as Venue[];
    const seatedVenue = generated.find((v) => v.name === 'Test Seated Spot');
    assert.ok(seatedVenue?.seated, 'missing generated Seated venue');
    assert.equal(seatedVenue.seated.bookingRequired, false);
    assert.equal(seatedVenue.seated.activationRequired, true);
    assert.equal(seatedVenue.seated.baseRewardPercentage, 10);
    assert.equal(seatedVenue.seated.maxRewardPercentage, 30);
    assert.equal(seatedVenue.seated.rewardPercentage, 10);

    const curatedBilt = generated.find((v) => v.name === 'Charlie Bird');
    assert.equal(curatedBilt?.bilt?.verified, true);
    assert.equal(curatedBilt?.bilt?.source, 'curated');

    const proxyBilt = generated.find((v) => v.name === 'Proxy Bilt Spot');
    assert.equal(proxyBilt?.bilt?.verified, false);
    assert.equal(proxyBilt?.bilt?.source, 'rewards-network-proxy');

    const preservedMulti = generated.find((v) => v.id === 'rosa-mexicano-union-square');
    assert.equal(preservedMulti?.inKind?.available, true);
    assert.equal(preservedMulti?.seated?.available, true);

    const preservedCuratedMatch = generated.find((v) => v.id === 'scarpetta');
    assert.equal(preservedCuratedMatch?.bilt?.verified, true);
    assert.equal(preservedCuratedMatch?.inKind?.available, true);
    assert.equal(preservedCuratedMatch?.seated?.available, true);

    const preservedCuratedBlackbird = generated.find((v) => v.id === 'momofuku-noodle-bar');
    assert.equal(preservedCuratedBlackbird?.inKind?.available, true);
    assert.equal(preservedCuratedBlackbird?.blackbird?.available, true);

    // Every generated Bilt record must carry boolean verified and valid source (never undefined)
    for (const v of generated) {
      if (!v.bilt?.available) continue;
      assert.equal(typeof v.bilt.verified, 'boolean', `Generated venue ${v.id} missing boolean verified`);
      assert.ok(
        v.bilt.source === 'curated' || v.bilt.source === 'rewards-network-proxy',
        `Generated venue ${v.id} missing valid source`
      );
    }

    // Direct unit check on copyMissingPrograms: fails closed on legacy missing flags and preserves verified: true
    const { createRequire } = await import('node:module');
    const req = createRequire(import.meta.url);
    const { copyMissingPrograms } = req(path.resolve(process.cwd(), 'scripts/generate_full_catalog.cjs'));
    const legacyTarget: Record<string, unknown> = {};
    copyMissingPrograms(legacyTarget, { bilt: { available: true, baseMultiplier: 3, isNeighborhoodPartner: true } });
    assert.deepEqual(legacyTarget.bilt, {
      available: true,
      baseMultiplier: 3,
      isNeighborhoodPartner: true,
      source: 'rewards-network-proxy',
      verified: false,
    });
    const curatedTarget: Record<string, unknown> = {};
    copyMissingPrograms(curatedTarget, { bilt: { available: true, baseMultiplier: 5, isNeighborhoodPartner: true, verified: true, source: 'curated' } });
    assert.deepEqual(curatedTarget.bilt, {
      available: true,
      baseMultiplier: 5,
      isNeighborhoodPartner: true,
      source: 'curated',
      verified: true,
    });
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('venueNextActions includes Rewards Network unlinking note on Bilt actions without altering conflictsWith', () => {
  const biltOnlyVenue = {
    ...base,
    bilt: { available: true, verified: true, baseMultiplier: 3, isNeighborhoodPartner: true },
  } as unknown as Venue;
  const standalone = venueNextActions(biltOnlyVenue, 'https://maps.example.com');
  const biltAction = standalone.find((a) => a.program === 'Bilt');
  assert.ok(biltAction, 'missing Bilt action');
  assert.equal(biltAction.conflictsWith, undefined);
  assert.equal(biltAction.conflictNote, undefined);
  assert.match(biltAction.note ?? '', /Rewards Network/i);
  assert.match(biltAction.note ?? '', /AAdvantage Dining/i);

  const biltAndInKind = {
    ...biltOnlyVenue,
    inKind: { available: true, bonusPercentage: 20 },
  } as unknown as Venue;
  const combined = venueNextActions(biltAndInKind, 'https://maps.example.com');
  const biltCombined = combined.find((a) => a.program === 'Bilt');
  assert.deepEqual(biltCombined?.conflictsWith, ['inKind']);
  assert.equal(biltCombined?.conflictNote, undefined);
  assert.match(biltCombined?.note ?? '', /Rewards Network/i);
});

test('getBookingCreditProvider and getVenueCreditBadgeLabel match only validated resy.com and opentable.com hostnames', async () => {
  const { getBookingCreditProvider, getVenueCreditBadgeLabel } = await import('../src/utils/nextActions');

  assert.equal(getBookingCreditProvider('https://resy.com/cities/ny/via-carota'), 'resy');
  assert.equal(getBookingCreditProvider('https://widgets.resy.com/r/123'), 'resy');
  assert.equal(getBookingCreditProvider('https://www.opentable.com/r/carbone-new-york'), 'opentable');
  assert.equal(getBookingCreditProvider('https://opentable.com/r/test'), 'opentable');

  // Reject spoofed/non-matching hosts and unsafe schemes
  assert.equal(getBookingCreditProvider('https://evil-resy.com/r/1'), null);
  assert.equal(getBookingCreditProvider('https://resy.com.evil.test/r/1'), null);
  assert.equal(getBookingCreditProvider('https://example.com/?url=https://resy.com'), null);
  assert.equal(getBookingCreditProvider('javascript:alert(1)'), null);
  assert.equal(getBookingCreditProvider(undefined), null);

  const credits = {
    resy: { enabled: true, label: 'Amex Resy credit' },
    opentable: { enabled: false, label: 'OpenTable credit' },
  };
  assert.equal(getVenueCreditBadgeLabel('https://resy.com/cities/ny/via-carota', credits), 'Amex Resy credit');
  assert.equal(getVenueCreditBadgeLabel('https://www.opentable.com/r/carbone', credits), null);
  assert.equal(
    getVenueCreditBadgeLabel('https://resy.com/cities/ny/via-carota', {
      ...credits,
      resy: { enabled: true, label: '   ' },
    }),
    'Resy credit'
  );
});

test('venueNextActions classifies Blackbird under check-in without conflict flags alongside inKind, Seated, and Bilt', () => {
  const multiVenue = {
    ...base,
    bookingUrl: 'https://resy.com/cities/ny/david-burke-tavern',
    inKind: { available: true, bonusPercentage: 20 },
    seated: { available: true, bookingRequired: false, rewardPercentage: 13 },
    bilt: { available: true, baseMultiplier: 3, isNeighborhoodPartner: true, verified: true },
    blackbird: { available: true, flyEarn: 200 },
  } as unknown as Venue;

  const actions = venueNextActions(multiVenue, 'https://maps.example.com', {
    now: new Date('2026-12-11T12:00:00Z'),
  });
  const byProgram = Object.fromEntries(actions.map((a) => [a.program, a]));

  assert.ok(byProgram.Blackbird, 'missing Blackbird action');
  assert.equal(byProgram.Blackbird.exclusivityGroup, 'check-in');
  assert.equal(byProgram.Blackbird.conflictsWith, undefined);
  assert.equal(byProgram.Blackbird.conflictNote, undefined);

  // inKind still conflicts only with card-linked Bilt & Seated, not Blackbird
  assert.deepEqual(byProgram.inKind.conflictsWith, ['Bilt', 'Seated']);
  assert.equal(byProgram.Seated.exclusivityGroup, 'card-linked');
  assert.equal(byProgram.Bilt.exclusivityGroup, 'card-linked');
});

test('venueNextActions marks mutual inKind vs Resy Rewards conflicts alone and alongside Bilt and Seated', () => {
  const now = new Date('2026-12-11T12:00:00Z');
  const inKindAndResy = {
    ...base,
    bookingUrl: 'https://resy.com/cities/ny/le-pavillon',
    inKind: { available: true, bonusPercentage: 20 },
    resyRewards: { available: true, bonusMultiplier: 4 },
  } as unknown as Venue;

  const actions = venueNextActions(inKindAndResy, 'https://maps.example.com', { now });
  const byProgram = Object.fromEntries(actions.map((a) => [a.program, a]));
  assert.deepEqual(byProgram.inKind.conflictsWith, ['Resy Rewards']);
  assert.match(byProgram.inKind.conflictNote ?? '', /Resy Rewards/);
  assert.deepEqual(byProgram['Resy Rewards'].conflictsWith, ['inKind']);
  assert.match(byProgram['Resy Rewards'].conflictNote ?? '', /inKind/i);

  const allThree = {
    ...inKindAndResy,
    bilt: { available: true, baseMultiplier: 3, isNeighborhoodPartner: true, verified: true },
    seated: { available: true, bookingRequired: false, rewardPercentage: 15 },
  } as unknown as Venue;
  const allActions = Object.fromEntries(
    venueNextActions(allThree, 'https://maps.example.com', { now }).map((a) => [a.program, a])
  );
  assert.deepEqual(allActions.inKind.conflictsWith, ['Bilt', 'Seated', 'Resy Rewards']);
  assert.match(allActions.inKind.conflictNote ?? '', /Bilt & Seated & Resy Rewards/);
  assert.deepEqual(allActions['Resy Rewards'].conflictsWith, ['inKind']);
});

test('generate_full_catalog.cjs marks unmatched Blackbird venues with coordinatesApproximate: true', async () => {
  const fs = await import('node:fs');
  const os = await import('node:os');
  const path = await import('node:path');
  const { execFileSync } = await import('node:child_process');
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'catalog-blackbird-approx-'));
  try {
    fs.mkdirSync(path.join(tmpDir, 'seated'), { recursive: true });
    fs.mkdirSync(path.join(tmpDir, 'blackbird'), { recursive: true });
    fs.writeFileSync(
      path.join(tmpDir, 'seated/all_seated_nyc.json'),
      JSON.stringify([
        { id: 's1', name: 'Matched Blackbird Bistro', baseReward: 10, maxReward: 20, isDineIn: false, latitude: 40.72, longitude: -74.0, address: '1 Main St, New York, NY' },
      ])
    );
    fs.writeFileSync(
      path.join(tmpDir, 'blackbird/harvested_blackbird.json'),
      JSON.stringify([
        { name: 'Matched Blackbird Bistro', neighborhood: 'SoHo', cuisine: 'American', price: '$$' },
        { name: 'Unmatched LIC Blackbird Cafe', neighborhood: 'Long Island City', cuisine: 'Cafe', price: '$$' },
      ])
    );
    const outPath = path.join(tmpDir, 'venues.json');
    execFileSync(process.execPath, [path.resolve(process.cwd(), 'scripts/generate_full_catalog.cjs')], {
      env: { ...process.env, DINING_RAW_DIR: tmpDir, DINING_OUTPUT_PATH: outPath },
      stdio: 'pipe',
    });
    const generated = JSON.parse(fs.readFileSync(outPath, 'utf8')) as Venue[];
    const unmatched = generated.find((v) => v.name === 'Unmatched LIC Blackbird Cafe');
    assert.ok(unmatched, 'unmatched Blackbird venue should be emitted');
    assert.equal(unmatched.lat, 40.758);
    assert.equal(unmatched.lng, -73.9855);
    assert.equal(unmatched.coordinatesApproximate, true);

    const matched = generated.find((v) => v.name === 'Matched Blackbird Bistro');
    assert.ok(matched, 'matched Blackbird venue should be emitted');
    assert.equal(matched.blackbird?.available, true);
    assert.equal(matched.coordinatesApproximate, undefined);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('all partner actions link to official portals and Resy Rewards falls back to resy.com when bookingUrl is absent', () => {
  const bookingUrl = 'https://www.opentable.com/r/le-pavillon';
  const venueWithBooking = {
    ...base,
    bookingUrl,
    inKind: { available: true, bonusPercentage: 20 },
    seated: { available: true, bookingRequired: false, rewardPercentage: 15 },
    bilt: { available: true, baseMultiplier: 3, verified: true },
    blackbird: { available: true, flyEarn: 50 },
    resyRewards: { available: true, bonusMultiplier: 4 },
  } as unknown as Venue;

  const actionsWithBooking = venueNextActions(venueWithBooking, 'https://maps.example.com');
  const byProgram = Object.fromEntries(actionsWithBooking.map((a) => [a.program, a]));

  assert.equal(byProgram.inKind.url, PARTNER_ACTION_URLS.inKind);
  assert.equal(byProgram.Seated.url, PARTNER_ACTION_URLS.Seated);
  assert.equal(byProgram.Bilt.url, PARTNER_ACTION_URLS.Bilt);
  assert.equal(byProgram.Blackbird.url, PARTNER_ACTION_URLS.Blackbird);
  assert.notEqual(byProgram.inKind.url, bookingUrl);
  assert.notEqual(byProgram.Seated.url, bookingUrl);
  assert.notEqual(byProgram.Bilt.url, bookingUrl);
  assert.notEqual(byProgram.Blackbird.url, bookingUrl);
  assert.equal(byProgram['Resy Rewards'].url, bookingUrl);

  const resyWithoutBooking = {
    ...base,
    resyRewards: { available: true, bonusMultiplier: 4 },
  } as unknown as Venue;
  const fallbackActions = venueNextActions(resyWithoutBooking, 'https://maps.example.com');
  assert.equal(
    fallbackActions.find((a) => a.program === 'Resy Rewards')?.url,
    PARTNER_ACTION_URLS['Resy Rewards']
  );
});

test('clusterVenues clusters all 3,444 catalog venues cleanly with exact total count conservation', async () => {
  const { default: venues } = await import('../src/data/venues.json');
  const items = (venues as Venue[]).map((venue, idx) => ({
    venue,
    stack: { rawPercentValue: (idx % 40) + 5 },
  }));

  assert.equal(items.length, 3444, 'catalog contains 3,444 venues');

  const cityZoom = clusterVenues(items, 12);
  assert.ok(cityZoom.length < items.length / 4, `city zoom clusters 3,444 venues down to manageable markers (got ${cityZoom.length})`);
  const totalAtCity = cityZoom.reduce((sum, entry) => sum + (entry.type === 'cluster' ? entry.count : 1), 0);
  assert.equal(totalAtCity, items.length, 'sum of cluster counts and points equals exact filtered total');

  const streetZoom = clusterVenues(items, 16);
  const totalAtStreet = streetZoom.reduce((sum, entry) => sum + (entry.type === 'cluster' ? entry.count : 1), 0);
  assert.equal(totalAtStreet, items.length, 'zoom >= 16 conserves exact total count across points and co-located clusters');
  assert.ok(
    streetZoom.every(
      (entry) =>
        entry.type === 'point' ||
        (entry.bounds.north - entry.bounds.south < 1e-6 && entry.bounds.east - entry.bounds.west < 1e-6)
    ),
    'zoom >= 16 only keeps venues with identical coordinates clustered'
  );
});

test('clusterVenues keeps venues with identical coordinates clustered at max zoom while separating distinct coordinates', () => {
  const items = [
    { venue: { id: 'same-1', lat: 40.758, lng: -73.9855 }, stack: { rawPercentValue: 30 } },
    { venue: { id: 'same-2', lat: 40.758, lng: -73.9855 }, stack: { rawPercentValue: 20 } },
    { venue: { id: 'other', lat: 40.759, lng: -73.9845 }, stack: { rawPercentValue: 15 } },
  ];

  const atZoom16 = clusterVenues(items, 16);
  assert.equal(atZoom16.length, 2);
  const cluster = atZoom16.find((entry) => entry.type === 'cluster');
  const point = atZoom16.find((entry) => entry.type === 'point');
  assert.ok(cluster && cluster.type === 'cluster', 'identical coordinates stay clustered at zoom 16');
  assert.equal(cluster.count, 2);
  assert.equal(cluster.bounds.south, cluster.bounds.north);
  assert.equal(cluster.bounds.west, cluster.bounds.east);
  assert.ok(point && point.type === 'point' && point.id === 'other', 'distinct coordinate renders as individual point');
});

test('clusterVenues keeps selectedVenueId as a standalone point and expands on zoom', () => {
  const items = [
    { venue: { id: 'a', lat: 40.7200, lng: -73.9970 }, stack: { rawPercentValue: 43 } },
    { venue: { id: 'b', lat: 40.7201, lng: -73.9971 }, stack: { rawPercentValue: 25 } },
    { venue: { id: 'c', lat: 40.7202, lng: -73.9972 }, stack: { rawPercentValue: 30 } },
  ];

  const clustered = clusterVenues(items, 12);
  assert.equal(clustered.length, 1);
  assert.equal(clustered[0].type, 'cluster');
  if (clustered[0].type === 'cluster') {
    assert.equal(clustered[0].count, 3);
    assert.equal(clustered[0].maxPercent, 43);
  }

  const withSelected = clusterVenues(items, 12, { selectedVenueId: 'a' });
  const selectedPoint = withSelected.find((entry) => entry.type === 'point' && entry.id === 'a');
  const remainingCluster = withSelected.find((entry) => entry.type === 'cluster');
  assert.ok(selectedPoint, 'selected venue stays visible as an individual pin');
  assert.ok(remainingCluster && remainingCluster.type === 'cluster' && remainingCluster.count === 2);
});

test('computeBounds and filterItemsByBounds handle empty, single, and multi-point subsets', () => {
  assert.equal(computeBounds([]), null);

  const single = computeBounds([{ lat: 40.7196, lng: -73.9977 }]);
  assert.ok(single && single.north > single.south && single.east > single.west, 'single point gets padded bounds');

  const multi = computeBounds([
    { lat: 40.71, lng: -74.01 },
    { lat: 40.75, lng: -73.97 },
  ]);
  assert.deepEqual(multi, { south: 40.71, west: -74.01, north: 40.75, east: -73.97 });

  const venues = [
    { venue: { id: 'inside', lat: 40.73, lng: -73.99 } },
    { venue: { id: 'outside', lat: 40.80, lng: -73.95 } },
  ];
  assert.equal(filterItemsByBounds(venues, null).length, 2);
  const filtered = filterItemsByBounds(venues, multi);
  assert.deepEqual(filtered.map((v) => v.venue.id), ['inside']);
  assert.equal(formatPinPercent({ rawPercentValue: 42.6 }), '43%');
});

test('Web Mercator projection round-trips accurately and computes fit view and visible tiles', () => {
  const nyc = { lat: 40.728, lng: -73.994 };
  const px = latLngToWorldPx(nyc.lat, nyc.lng, 12);
  const back = worldPxToLatLng(px.x, px.y, 12);
  assert.ok(Math.abs(back.lat - nyc.lat) < 1e-6, 'latitude round-trips within 1e-6 deg');
  assert.ok(Math.abs(back.lng - nyc.lng) < 1e-6, 'longitude round-trips within 1e-6 deg');

  const viewport = computeViewportBounds(nyc, 12, 800, 540);
  assert.ok(viewport.north > nyc.lat && viewport.south < nyc.lat);
  assert.ok(viewport.east > nyc.lng && viewport.west < nyc.lng);

  const fit = computeFitView(
    { south: 40.71, west: -74.01, north: 40.75, east: -73.97 },
    800,
    540,
    { padding: 48, minZoom: 10, maxZoom: 16 }
  );
  assert.ok(fit.zoom >= 12 && fit.zoom <= 15, `expected NYC neighborhood fit zoom in [12, 15], got ${fit.zoom}`);
  assert.ok(Math.abs(fit.center.lat - 40.73) < 0.01);
  assert.ok(Math.abs(fit.center.lng - -73.99) < 0.01);

  const tiles = computeVisibleTiles(nyc, 12, 800, 540);
  assert.ok(tiles.length >= 6 && tiles.length <= 40, `expected reasonable tile grid count, got ${tiles.length}`);
  assert.ok(tiles.every((t) => t.z === 12 && t.x >= 0 && t.y >= 0));
});
test('venueNextActions honors custom valuations and custom Amex MR / Bilt cards', () => {
  const comboVenue = { ...base, bilt: { available: true, baseMultiplier: 3, verified: true }, resyRewards: { available: true, bonusMultiplier: 4 } } as unknown as Venue;
  const cash1c: PointValuations = { 'Amex MR': 1, 'Bilt Points': 1, 'Chase UR': 1, 'CapOne Miles': 1, 'Citi TYP': 1, 'Cash Back': 1 };
  const cashWallet: CardProfile[] = [
    { id: 'amex-gold', name: 'American Express Gold', diningMultiplier: 4, pointType: 'Amex MR', enabled: true },
    { id: 'custom-cash', name: 'Custom 5% Cash', diningMultiplier: 5, pointType: 'Cash Back', enabled: true },
  ];
  assert.match(venueNextActions(comboVenue, 'https://maps.example.com', cashWallet, false, { valuations: cash1c }).find((a) => a.program === 'Bilt')!.action, /Custom 5% Cash linked in Bilt.*5x Cash Back/);

  const customAmex: CardProfile[] = [{ id: 'custom-amex', name: 'Amex Green Custom', diningMultiplier: 3, pointType: 'Amex MR', enabled: true }];
  assert.match(venueNextActions(comboVenue, 'https://maps.example.com', customAmex, false).find((a) => a.program === 'Resy Rewards')!.action, /up to 7x total on Amex Green Custom/);

  const flatBilt: CardProfile[] = [{ id: 'custom-bilt-flat', name: 'Custom Bilt Flat', diningMultiplier: 4, pointType: 'Bilt Points', enabled: true }];
  const flatBiltAction = venueNextActions(comboVenue, 'https://maps.example.com', flatBilt, true).find((a) => a.program === 'Bilt')!.action;
  assert.match(flatBiltAction, /\+4x on Custom Bilt Flat = 7x total/);
  assert.doesNotMatch(flatBiltAction, /Rent Day/);

  const boostBilt: CardProfile[] = [{ id: 'custom-bilt-boost', name: 'Custom Bilt Plus', diningMultiplier: 3, rentDayMultiplier: 6, pointType: 'Bilt Points', enabled: true }];
  assert.match(venueNextActions(comboVenue, 'https://maps.example.com', boostBilt, true).find((a) => a.program === 'Bilt')!.action, /\+6x on Custom Bilt Plus Rent Day = 9x total/);
});

test('venueNextActions flips Bilt recommendation from Amex Gold to Bilt Card under custom PointValuations matching calculateRankedStacks', () => {
  const biltVenue = {
    ...base,
    bilt: { available: true, baseMultiplier: 3, isNeighborhoodPartner: true, verified: true },
  } as unknown as Venue;
  const wallet: CardProfile[] = [
    { id: 'amex-gold', name: 'American Express Gold', diningMultiplier: 4, pointType: 'Amex MR', enabled: true },
    { id: 'bilt', name: 'Bilt Mastercard', diningMultiplier: 3, rentDayMultiplier: 6, pointType: 'Bilt Points', enabled: true },
  ];
  const highBiltValuations: PointValuations = {
    'Amex MR': 1.0,
    'Bilt Points': 3.0,
    'Chase UR': 2.0,
    'CapOne Miles': 1.8,
    'Citi TYP': 1.8,
    'Cash Back': 1.0,
  };

  // Default valuations: Amex Gold (4x * 2c = 8%) beats Bilt (3x * 2c = 6%)
  const defaultBiltAction = venueNextActions(biltVenue, 'https://maps.example.com', wallet, false)
    .find((a) => a.program === 'Bilt')!.action;
  assert.match(defaultBiltAction, /American Express Gold linked in Bilt/);

  // Custom valuations: Bilt (3x * 3c = 9%) beats Amex Gold (4x * 1c = 4%) in both calculator and nextActions
  const [topStack] = calculateRankedStacks(biltVenue, wallet, false, highBiltValuations);
  assert.equal(topStack.recommendedCard, 'Bilt Mastercard');
  const customBiltAction = venueNextActions(biltVenue, 'https://maps.example.com', wallet, false, {
    valuations: highBiltValuations,
  }).find((a) => a.program === 'Bilt')!.action;
  assert.match(customBiltAction, /\+3x on Bilt Card = 6x total/);
  assert.doesNotMatch(customBiltAction, /American Express Gold/);
});

test('venueNextActions omits Bilt action and inKind-vs-Bilt conflict on unverified Bilt unless includeUnverifiedBilt is true', async () => {
  const overlapVenue = {
    ...base,
    inKind: { available: true, bonusPercentage: 20 },
    bilt: { available: true, baseMultiplier: 3, isNeighborhoodPartner: true, verified: false },
  } as unknown as Venue;

  const defaultActions = venueNextActions(overlapVenue, 'https://maps.example.com');
  assert.equal(defaultActions.find((a) => a.program === 'Bilt'), undefined);
  const defaultInKind = defaultActions.find((a) => a.program === 'inKind');
  assert.ok(defaultInKind);
  assert.equal(defaultInKind.conflictsWith, undefined);
  assert.equal(defaultInKind.conflictNote, undefined);

  const optedInActions = venueNextActions(overlapVenue, 'https://maps.example.com', {
    includeUnverifiedBilt: true,
  });
  const optedInBilt = optedInActions.find((a) => a.program === 'Bilt');
  assert.ok(optedInBilt);
  assert.match(optedInBilt.action, /Confirm enrollment in the Bilt app/i);
  assert.deepEqual(optedInBilt.conflictsWith, ['inKind']);
  const optedInInKind = optedInActions.find((a) => a.program === 'inKind');
  assert.deepEqual(optedInInKind?.conflictsWith, ['Bilt']);
  assert.match(optedInInKind?.conflictNote ?? '', /Mutually exclusive with Bilt/);

  // Catalog audit across all unverified Bilt venues
  const { VENUES } = await import('../src/data/venues');
  const unverifiedBiltVenues = VENUES.filter((v) => v.bilt?.available && v.bilt.verified !== true);
  assert.ok(unverifiedBiltVenues.length > 0, 'Expected unverified Bilt venues in catalog');

  for (const venue of unverifiedBiltVenues) {
    const actions = venueNextActions(venue, 'https://maps.example.com');
    assert.equal(
      actions.some((a) => a.program === 'Bilt'),
      false,
      `Default next actions must omit unverified Bilt for ${venue.name}`
    );
    const inKindAction = actions.find((a) => a.program === 'inKind');
    assert.equal(
      inKindAction?.conflictsWith?.includes('Bilt') ?? false,
      false,
      `Default inKind action must not list Bilt conflict for ${venue.name}`
    );

    const optIn = venueNextActions(venue, 'https://maps.example.com', {
      includeUnverifiedBilt: true,
    });
    const optInBilt = optIn.find((a) => a.program === 'Bilt');
    assert.ok(optInBilt, `Opt-in next actions must include proxy Bilt for ${venue.name}`);
    assert.match(optInBilt.action, /Confirm enrollment in the Bilt app/i);
  }
});

test('venueNextActions emits Seated booking conflictNote without bookingUrl while keeping Book out of conflictsWith', () => {
  const now = new Date(`${CATALOG_AS_OF}T12:00:00Z`);
  const opts = { asOf: CATALOG_AS_OF, now };

  // Seated-only bookingRequired venue with NO bookingUrl: conflictNote present, conflictsWith omitted (no 'Book')
  const seatedOnlyBooking = {
    ...base,
    seated: { available: true, bookingRequired: true, rewardPercentage: 15 },
  } as unknown as Venue;
  const seatedOnlyActions = venueNextActions(seatedOnlyBooking, 'https://maps.example.com', opts);
  const seatedOnly = seatedOnlyActions.find((a) => a.program === 'Seated')!;
  assert.match(seatedOnly.action, /activate this restaurant for the month in Seated/i);
  assert.equal(seatedOnly.conflictsWith, undefined);
  assert.match(seatedOnly.conflictNote ?? '', /Must book inside Seated/i);
  assert.equal(seatedOnlyActions.find((a) => a.program === 'Book'), undefined);

  // Catalog booking-required venues (Quality Bistro, STK Steakhouse Midtown, Delmonico's) have inKind + Seated, no bookingUrl
  for (const venueId of ['quality-bistro', 'stk-midtown', 'delmonicos']) {
    const venue = VENUES.find((v) => v.id === venueId);
    assert.ok(venue, `Expected catalog venue ${venueId}`);
    const actions = venueNextActions(venue, 'https://maps.example.com', opts);
    const seatedAction = actions.find((a) => a.program === 'Seated');
    assert.ok(seatedAction, `${venue.name} should include a Seated action`);
    assert.match(seatedAction.action, /activate this restaurant for the month in Seated/i);
    assert.deepEqual(seatedAction.conflictsWith, ['inKind']);
    assert.match(seatedAction.conflictNote ?? '', /Must book inside Seated/i);
    assert.equal(actions.find((a) => a.program === 'Book'), undefined);
  }

  // Walk-in Seated venue (bookingRequired: false) with bookingUrl keeps monthly activation copy and no booking conflict
  const walkInWithBookingUrl = {
    ...base,
    bookingUrl: 'https://resy.com/cities/ny/walk-in',
    seated: { available: true, bookingRequired: false, rewardPercentage: 15 },
  } as unknown as Venue;
  const walkInActions = venueNextActions(walkInWithBookingUrl, 'https://maps.example.com', opts);
  const walkInSeated = walkInActions.find((a) => a.program === 'Seated')!;
  const walkInBook = walkInActions.find((a) => a.program === 'Book')!;
  assert.match(walkInSeated.action, /activate this restaurant for the month in Seated/i);
  assert.equal(walkInSeated.conflictsWith, undefined);
  assert.equal(walkInSeated.conflictNote, undefined);
  assert.equal(walkInBook.conflictsWith, undefined);
  assert.equal(walkInBook.conflictNote, undefined);

  // Inactive or hidden Seated offer with bookingRequired: true and bookingUrl omits Seated and leaves Book unconflicted
  const inactiveSeatedWithBookingUrl = {
    ...base,
    bookingUrl: 'https://resy.com/cities/ny/inactive',
    seated: { available: false, bookingRequired: true, rewardPercentage: 15 },
  } as unknown as Venue;
  const inactiveActions = venueNextActions(inactiveSeatedWithBookingUrl, 'https://maps.example.com', opts);
  assert.equal(inactiveActions.find((a) => a.program === 'Seated'), undefined);
  const inactiveBook = inactiveActions.find((a) => a.program === 'Book')!;
  assert.equal(inactiveBook.conflictsWith, undefined);
  assert.equal(inactiveBook.conflictNote, undefined);

  const staleSeatedWithBookingUrl = {
    ...base,
    bookingUrl: 'https://resy.com/cities/ny/stale',
    seated: { available: true, bookingRequired: true, rewardPercentage: 15, verifiedAt: '2026-09-01' },
  } as unknown as Venue;
  const staleActions = venueNextActions(staleSeatedWithBookingUrl, 'https://maps.example.com', {
    asOf: '2026-12-06',
    now: new Date('2026-12-12T12:00:00Z'),
  });
  assert.equal(staleActions.find((a) => a.program === 'Seated'), undefined);
  const staleBook = staleActions.find((a) => a.program === 'Book')!;
  assert.equal(staleBook.conflictsWith, undefined);
  assert.equal(staleBook.conflictNote, undefined);
});

test('formatPinPercent withholds 0% when stack freshness is hidden', () => {
  assert.equal(formatPinPercent({ rawPercentValue: 0, freshness: 'hidden' }), '?');
  assert.equal(formatPinPercent({ rawPercentValue: 0, freshness: 'hidden' }, 'pin'), '?');
  assert.equal(formatPinPercent({ rawPercentValue: 0, freshness: 'hidden' }, 'row'), 'Re-verify');
  assert.equal(formatPinPercent({ rawPercentValue: 24.4, freshness: 'fresh' }, 'pin'), '24%');
  assert.equal(formatPinPercent({ rawPercentValue: 24.4, freshness: 'muted' }, 'row'), '24%');
});

test('venueDisplay resolves winning card, Bilt multipliers, Rent Day cutoff, program badges, and hours status', () => {
  const freshAsOf = '2026-12-01';
  const decRentDay = new Date('2026-12-01T17:00:00Z');
  const postCutoffRentDay = new Date('2027-02-01T17:00:00Z');
  const amexGold: CardProfile = {
    id: 'amex-gold',
    name: 'Amex Gold',
    diningMultiplier: 4,
    pointType: 'Amex MR',
    enabled: true,
  };
  const biltDefault: CardProfile = {
    id: 'bilt',
    name: 'Bilt Mastercard',
    diningMultiplier: 3,
    rentDayMultiplier: 6,
    pointType: 'Bilt Points',
    enabled: true,
  };
  const customBilt: CardProfile = {
    id: 'custom-bilt',
    name: 'Custom Bilt Elite',
    diningMultiplier: 4,
    rentDayMultiplier: 8,
    pointType: 'Bilt Points',
    enabled: true,
    isCustom: true,
  };

  // resolveWinningCard matches recommendedCardId and ignores disabled cards
  assert.equal(
    resolveWinningCard([amexGold, { ...biltDefault, enabled: false }, customBilt], {
      recommendedCardId: 'custom-bilt',
      recommendedCard: 'Custom Bilt Elite',
    })?.id,
    'custom-bilt'
  );
  assert.equal(
    resolveWinningCard([{ ...biltDefault, enabled: false }], {
      recommendedCardId: 'bilt',
      recommendedCard: 'Bilt Mastercard',
    }),
    undefined
  );

  // Default wallet (Amex Gold winning) shows Bilt +5x on verified and ~+5x · Unverified on proxy
  const verifiedBiltVenue = {
    ...base,
    id: 'v-bilt-verified',
    bilt: { available: true, baseMultiplier: 5, isNeighborhoodPartner: true, verified: true, verifiedAt: freshAsOf },
  } as unknown as Venue;
  const proxyBiltVenue = {
    ...base,
    id: 'v-bilt-proxy',
    bilt: { available: true, baseMultiplier: 5, isNeighborhoodPartner: true, verified: false, verifiedAt: freshAsOf },
  } as unknown as Venue;

  const amexWinningStack = {
    primaryPlatform: 'Bilt' as const,
    recommendedCardId: 'amex-gold',
    recommendedCard: 'Amex Gold',
  };
  const verifiedBadges = buildVenueProgramBadges({
    venue: verifiedBiltVenue,
    userCards: [amexGold, biltDefault],
    stack: amexWinningStack,
    isRentDay: false,
    asOf: freshAsOf,
    now: decRentDay,
  });
  assert.deepEqual(verifiedBadges, [{ program: 'Bilt', label: 'Bilt +5x', tone: 'default', title: undefined }]);

  const proxyBadges = buildVenueProgramBadges({
    venue: proxyBiltVenue,
    userCards: [amexGold, biltDefault],
    stack: amexWinningStack,
    isRentDay: false,
    asOf: freshAsOf,
    now: decRentDay,
  });
  assert.equal(proxyBadges[0]?.label, 'Bilt ~+5x · Unverified');
  assert.equal(proxyBadges[0]?.tone, 'proxy');
  assert.ok(proxyBadges[0]?.title);

  // Disabled id === 'bilt' + enabled custom Bilt Points card winning: doubles on Rent Day before cutoff, reverts after
  const customWinningStack = {
    primaryPlatform: 'Bilt' as const,
    recommendedCardId: 'custom-bilt',
    recommendedCard: 'Custom Bilt Elite',
  };
  const customCards = [{ ...biltDefault, enabled: false }, customBilt];
  const customNonRentDay = buildVenueProgramBadges({
    venue: verifiedBiltVenue,
    userCards: customCards,
    stack: customWinningStack,
    isRentDay: false,
    asOf: freshAsOf,
    now: decRentDay,
  });
  assert.equal(customNonRentDay[0]?.label, 'Bilt 9x');
  assert.equal(customNonRentDay[0]?.tone, 'default');

  const customRentDayBeforeCutoff = buildVenueProgramBadges({
    venue: verifiedBiltVenue,
    userCards: customCards,
    stack: customWinningStack,
    isRentDay: true,
    asOf: freshAsOf,
    now: decRentDay,
  });
  assert.equal(customRentDayBeforeCutoff[0]?.label, 'Bilt 13x Rent Day');
  assert.equal(customRentDayBeforeCutoff[0]?.tone, 'rent-day');

  const postCutoffVenue = {
    ...verifiedBiltVenue,
    bilt: { ...verifiedBiltVenue.bilt!, verifiedAt: '2027-01-25' },
  } as unknown as Venue;
  const customRentDayAfterCutoff = buildVenueProgramBadges({
    venue: postCutoffVenue,
    userCards: customCards,
    stack: customWinningStack,
    isRentDay: true,
    asOf: '2027-01-25',
    now: postCutoffRentDay,
  });
  assert.equal(customRentDayAfterCutoff[0]?.label, 'Bilt 9x');
  assert.equal(customRentDayAfterCutoff[0]?.tone, 'default');

  // Seated range and Resy || 4 fallback
  const multiProgramVenue = {
    ...base,
    id: 'v-multi-badges',
    inKind: { available: true, bonusPercentage: 20, verifiedAt: freshAsOf },
    seated: { available: true, rewardPercentage: 15, baseRewardPercentage: 15, maxRewardPercentage: 35, bookingRequired: false, verifiedAt: freshAsOf },
    blackbird: { available: true, flyEarn: 500, verifiedAt: freshAsOf },
    resyRewards: { available: true, bonusMultiplier: 0, verifiedAt: freshAsOf },
  } as unknown as Venue;
  const multiBadges = buildVenueProgramBadges({
    venue: multiProgramVenue,
    userCards: [amexGold],
    stack: { primaryPlatform: 'inKind', recommendedCardId: 'amex-gold', recommendedCard: 'Amex Gold' },
    isRentDay: false,
    asOf: freshAsOf,
    now: decRentDay,
  });
  assert.deepEqual(
    multiBadges.map((b) => b.label),
    ['inKind 20%', 'Seated 15% to 35%', 'Blackbird 500 $FLY', 'Resy Rewards +4x MR']
  );

  // Stale (>45d) catalog withholds all badges
  const staleBadges = buildVenueProgramBadges({
    venue: multiProgramVenue,
    userCards: [amexGold],
    stack: { primaryPlatform: 'Direct Card', recommendedCardId: 'amex-gold', recommendedCard: 'Amex Gold' },
    isRentDay: false,
    asOf: freshAsOf,
    now: postCutoffRentDay,
  });
  assert.deepEqual(staleBadges, []);

  // Hours status resolution
  const estimatedVenue = {
    hours: [{ days: [0, 1, 2, 3, 4, 5, 6], openHour: 12, closeHour: 23 }],
  };
  assert.equal(resolveVenueHoursStatus(estimatedVenue, false), 'unverified');
  assert.equal(formatVenueHoursLabel('unverified'), 'Hours unverified');

  const verifiedHoursVenue = {
    hours: [{ days: [0, 1, 2, 3, 4, 5, 6], openHour: 17, closeHour: 23 }],
  };
  assert.equal(resolveVenueHoursStatus(verifiedHoursVenue, true), 'open');
  assert.equal(formatVenueHoursLabel('open'), 'Open Now');
  assert.equal(resolveVenueHoursStatus(verifiedHoursVenue, false), 'closed');
  assert.equal(formatVenueHoursLabel('closed'), 'Closed');
});

test('venueNextActions displays active inKindCreditDiscountPct and preserves base copy when 0, omitted, or NaN', () => {
  const inKindVenue = {
    ...base,
    inKind: { available: true, bonusPercentage: 20 },
  } as unknown as Venue;
  const now = new Date('2026-12-11T12:00:00Z');
  const expectedBase =
    'Pay with the inKind app to get 20% back in bonus credit on food and beverage only (excludes tax and tip).';

  const discounted3Arg = venueNextActions(inKindVenue, 'https://maps.example.com', {
    now,
    inKindCreditDiscountPct: 25,
  }).find((a) => a.program === 'inKind')!;
  assert.equal(
    discounted3Arg.action,
    'Pay with the inKind app to get 20% back in bonus credit + 25% user credit discount on food and beverage only (excludes tax and tip).'
  );

  const discounted5Arg = venueNextActions(inKindVenue, 'https://maps.example.com', [], false, {
    now,
    inKindCreditDiscountPct: 25,
  }).find((a) => a.program === 'inKind')!;
  assert.equal(discounted5Arg.action, discounted3Arg.action);

  // Clamps above max (35%) and rounds to 1 decimal place
  const clampedHigh = venueNextActions(inKindVenue, 'https://maps.example.com', {
    now,
    inKindCreditDiscountPct: 50,
  }).find((a) => a.program === 'inKind')!;
  assert.match(clampedHigh.action, /\+ 35% user credit discount/);

  // 0, omitted, NaN, and negative all preserve the exact base copy
  for (const discount of [0, undefined, Number.NaN, -10]) {
    const action = venueNextActions(inKindVenue, 'https://maps.example.com', {
      now,
      ...(discount !== undefined ? { inKindCreditDiscountPct: discount } : {}),
    }).find((a) => a.program === 'inKind')!;
    assert.equal(action.action, expectedBase);
  }
});
