import { test } from 'node:test';
import assert from 'node:assert/strict';
import { venueNextActions } from '../src/utils/nextActions';
import { Venue } from '../src/types';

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

test('venueNextActions flags inKind against Bilt & Seated and flags Seated bookingRequired against third-party Book link', () => {
  const venue = {
    ...base,
    bookingUrl: 'https://resy.com/cities/ny/le-pavillon',
    inKind: { available: true, bonusPercentage: 20 },
    seated: { available: true, bookingRequired: true, rewardPercentage: 15 },
    bilt: { available: true, baseMultiplier: 3, isNeighborhoodPartner: true },
  } as unknown as Venue;

  const actions = venueNextActions(venue, 'https://maps.example.com', {
    now: new Date('2026-12-11T12:00:00Z'),
  });
  const byProgram = Object.fromEntries(actions.map((a) => [a.program, a]));

  assert.equal(byProgram.inKind.exclusivityGroup, 'in-app-exclusive');
  assert.deepEqual(byProgram.inKind.conflictsWith, ['Bilt', 'Seated']);
  assert.match(byProgram.inKind.conflictNote ?? '', /forfeits card-linked rewards/i);

  assert.equal(byProgram.Seated.exclusivityGroup, 'card-linked');
  assert.deepEqual(byProgram.Seated.conflictsWith, ['inKind', 'Book']);
  assert.match(byProgram.Seated.conflictNote ?? '', /third-party booking links/i);

  assert.equal(byProgram.Bilt.exclusivityGroup, 'card-linked');
  assert.deepEqual(byProgram.Bilt.conflictsWith, ['inKind']);

  assert.equal(byProgram.Book.exclusivityGroup, 'venue');
  assert.deepEqual(byProgram.Book.conflictsWith, ['Seated']);
  assert.match(byProgram.Book.conflictNote ?? '', /skips Seated/i);
});

test('venueNextActions omits expired offers', () => {
  const venue = {
    ...base,
    inKind: { available: true, bonusPercentage: 20, expiresAt: '2026-12-01' },
    bilt: { available: true, baseMultiplier: 3, isNeighborhoodPartner: true },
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
    bilt: { available: true, baseMultiplier: 3, isNeighborhoodPartner: true },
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
