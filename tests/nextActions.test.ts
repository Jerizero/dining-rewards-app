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
  assert.equal(seated.url, undefined);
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
  const proxyBilt = venueNextActions(proxyVenue, 'https://maps.example.com').find((a) => a.program === 'Bilt');
  assert.ok(proxyBilt, 'missing proxy Bilt action');
  assert.equal(proxyBilt.url, undefined);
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
});

test('regenerated catalog populates Seated ranges/activation flags and tags Bilt proxy vs curated provenance', async () => {
  const { default: venues } = await import('../src/data/venues.json');
  const all = venues as Venue[];
  const seatedFromApi = all.filter((v) => v.seated?.available && v.seated.activationRequired);
  assert.ok(seatedFromApi.length > 600, `expected >600 API Seated venues, got ${seatedFromApi.length}`);
  assert.equal(
    seatedFromApi.filter((v) => v.seated?.bookingRequired).length,
    0,
    'dine-in API Seated venues must not have bookingRequired: true'
  );
  assert.ok(
    seatedFromApi.every(
      (v) =>
        typeof v.seated?.baseRewardPercentage === 'number' &&
        typeof v.seated?.maxRewardPercentage === 'number' &&
        v.seated.rewardPercentage === v.seated.baseRewardPercentage &&
        v.seated.maxRewardPercentage >= v.seated.baseRewardPercentage
    ),
    'every API Seated venue must store valid base/max ranges and baseline rewardPercentage'
  );

  const biltAll = all.filter((v) => v.bilt?.available);
  const biltCurated = biltAll.filter((v) => v.bilt?.verified === true && v.bilt?.source === 'curated');
  const biltProxy = biltAll.filter((v) => v.bilt?.verified === false && v.bilt?.source === 'rewards-network-proxy');
  assert.ok(biltCurated.length >= 42, `expected >=42 curated Bilt venues, got ${biltCurated.length}`);
  assert.ok(biltProxy.length > 1500, `expected >1500 proxy Bilt venues, got ${biltProxy.length}`);
  assert.equal(biltCurated.length + biltProxy.length, biltAll.length, 'every Bilt venue must be tagged curated or proxy');
});
