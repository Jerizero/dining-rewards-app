import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import path from 'node:path';
import { getCuisine, getNeighborhood, NTA_CHIP, NTAS, UNKNOWN, OUTSIDE } from '../scripts/classifier.cjs';
import {
  inferStateCode as inferClientStateCode,
  repairAddressState as repairClientAddressState,
} from '../src/utils/neighborhoods';
import { NEIGHBORHOOD_ALIASES, normalizeVenueName, validateHttpUrl, normalizeNeighborhood } from '../src/utils/sharedHelpers.cjs';

const { getRawDir, createUniqueSlug, preserveFallbackVenues, buildGoogleMapsSearchUrl } =
  createRequire(import.meta.url)(path.resolve(process.cwd(), 'scripts/catalogUtils.cjs'));

const requireFromRepo = createRequire(path.resolve(process.cwd(), 'package.json'));
const {
  loadCuratedVenues,
  parseCuratedVenuesSource,
  generateCatalog,
  inferStateCode,
  repairAddressState,
  formatBlackbirdAddress,
  buildMapsSearchUrl,
  normalizeVenueLocation,
} = requireFromRepo('./scripts/generate_full_catalog.cjs');
const { fetchPage: fetchBiltPage } = requireFromRepo('./scripts/fetch_all_bilt.cjs');
const { fetchPage: fetchSeatedPage } = requireFromRepo('./scripts/fetch_all_seated.cjs');

// Neighborhoods come from NYC's 2020 Neighborhood Tabulation Area polygons
// (data/geo/nta2020.json). Cases 3, 4 and 5 failed on the old lat/lng boxes.

test('1. Grotta Azzurra (177 Mulberry St) is Little Italy, not Brooklyn', () => {
  assert.equal(getNeighborhood(40.7203, -73.9973), 'Chinatown & Little Italy');
});

test('1b. Nolita above Broome St and SoHo west of Lafayette St', () => {
  assert.equal(getNeighborhood(40.7228, -73.9955), 'Nolita'); // Elizabeth St at Prince
  assert.equal(getNeighborhood(40.7243, -74.0018), 'SoHo'); // Prince St at Greene
});

test('2. Swagat (411A Amsterdam Ave) is Indian on the Upper West Side', () => {
  assert.equal(getCuisine('indian', 'Swagat'), 'Indian');
  assert.equal(getNeighborhood(40.7835, -73.9777), 'Upper West Side');
});

test('3. 2nd Ave at 79th St is the Upper East Side', () => {
  assert.equal(getNeighborhood(40.775, -73.955), 'Upper East Side');
});

test('4. East Harlem is Harlem, not Midtown', () => {
  assert.equal(getNeighborhood(40.8, -73.94), 'Harlem');
});

test('5. Seaport (Pier 17 area) is Tribeca & FiDi, not Brooklyn', () => {
  assert.equal(getNeighborhood(40.706, -74.003), 'Tribeca & FiDi');
  assert.equal(getNeighborhood(40.7052, -74.0025), 'Tribeca & FiDi'); // Carne Mare, 89 South St
});

test('6. DUMBO and Williamsburg stay in Brooklyn chips', () => {
  assert.equal(getNeighborhood(40.7033, -73.9881), 'DUMBO & Heights');
  assert.equal(getNeighborhood(40.7081, -73.9571), 'Williamsburg');
});

test('7. A point in the Upper Bay, over 1 km from any shore, is unknown', () => {
  assert.equal(getNeighborhood(40.668, -74.04), UNKNOWN);
  assert.equal(getNeighborhood(40.668, -74.04, '1 Harbor, New York, NY 10004'), UNKNOWN);
});

test('7b. A pier geocode just off shore snaps to the nearest neighborhood', () => {
  // Pier 57 / Hudson River Park, a few dozen meters past the Chelsea shoreline.
  assert.equal(getNeighborhood(40.7432, -74.0105), 'Chelsea');
});

test('7c. Suburbs read Outside NYC, never Midtown', () => {
  assert.equal(getNeighborhood(40.58602, -73.694417, '960 W Beech St, Long Beach, NY 11561'), OUTSIDE);
  assert.equal(getNeighborhood(40.7164, -74.0334, '10 Exchange Place, Jersey City, NY 07302'), OUTSIDE);
  assert.equal(getNeighborhood(NaN, NaN), UNKNOWN);
});

test('8. Every Manhattan, Brooklyn and Queens neighborhood code has a chip', () => {
  const missing = NTAS.filter((n: { code: string; boro: string }) =>
    ['Manhattan', 'Brooklyn', 'Queens'].includes(n.boro) && !NTA_CHIP[n.code]).map((n: { code: string }) => n.code);
  assert.deepEqual(missing, []);
  assert.equal(NTAS.length, 262);
});

test('9. Cuisine keywords match whole words only', () => {
  // "hospitality" contains "pita"; Gramercy Tavern is American.
  assert.equal(getCuisine('', 'Gramercy Tavern temple of warm hospitality, rustic farm-to-table cuisine'), 'American');
  // A vegetarian diner that serves gelato is not Italian.
  assert.notEqual(getCuisine('', 'Superiority Burger vegetarian diner with gelato'), 'Italian');
  // "chophouse" contains "pho".
  assert.equal(getCuisine('', 'Old Homestead Chophouse'), 'Steakhouse');
  assert.equal(getCuisine('', 'Pho Bang'), 'Vietnamese');
});

test('9b. Source tags decide before the name, and dessert is never Italian', () => {
  assert.equal(getCuisine('Japanese', 'Bella Pasta House'), 'Japanese');
  assert.equal(getCuisine('Dessert Gelato', 'Gelateria Gentile'), 'Bakery & Coffee');
  // A weak tag ("Dessert", "Wine Bar") does not beat a seafood name.
  assert.equal(getCuisine('Wine Bar Brunch Dessert', 'El Fish Marisqueria'), 'Seafood');
  assert.equal(getCuisine('Tacos Margaritas', 'Café Habana'), 'Mexican');
  assert.equal(getCuisine('', ''), 'American');
});

test('10. AST loader reads all curated venues from curated_72_full.ts with intact structure', () => {
  const venues = loadCuratedVenues();
  assert.equal(Array.isArray(venues), true);
  assert.ok(venues.length >= 60, `Expected at least 60 curated venues, got ${venues.length}`);

  const lArtusi = venues.find((v: { id: string }) => v.id === 'l-artusi');
  assert.ok(lArtusi, 'Expected L\'Artusi in curated venues');
  assert.equal(lArtusi.name, "L'Artusi");
  assert.equal(lArtusi.lat, 40.7339);
  assert.equal(lArtusi.lng, -74.0055);
  assert.equal(lArtusi.bilt?.available, true);
  assert.equal(lArtusi.bilt?.baseMultiplier, 5);
  assert.equal(lArtusi.blackbird?.hasResyHook, true);
  assert.deepEqual(lArtusi.hours[0], { days: [0, 1, 2, 3, 4, 5, 6], openHour: 17, closeHour: 23 });
  assert.deepEqual(lArtusi.tags, ['Pasta', 'Wine Bar', 'Date Night', 'Trendy']);

  const llamaSan = venues.find((v: { id: string }) => v.id === 'llama-san');
  assert.ok(llamaSan, 'Expected Llama San in curated venues');
  assert.equal(llamaSan.seated?.bookingRequired, false);
});

test('10b. AST loader supports static literals and rejects executable expressions', () => {
  const validSource = `export const VENUES = [{ id: 'demo-spot', name: \`Demo Spot\`, lat: +40.7128, lng: -74.006, active: true, closed: false, note: null, 'quoted-key': [1, -2, 'three'] }];`;
  assert.deepEqual(parseCuratedVenuesSource(validSource, 'valid.ts'), [
    { id: 'demo-spot', name: 'Demo Spot', lat: 40.7128, lng: -74.006, active: true, closed: false, note: null, 'quoted-key': [1, -2, 'three'] },
  ]);

  assert.throws(() => parseCuratedVenuesSource('export const VENUES = [{ id: process.exit(1) }];', 'exec.ts'), /Disallowed non-literal expression/);
  assert.throws(() => parseCuratedVenuesSource('export const VENUES = [{ id: (() => "x")() }];', 'iife.ts'), /Disallowed non-literal expression/);
  assert.throws(() => parseCuratedVenuesSource('export const VENUES = [{ id: `bad-${1 + 1}` }];', 'tpl.ts'), /Disallowed non-literal expression/);
  assert.throws(() => parseCuratedVenuesSource('export const VENUES = [{ [key]: "val" }];', 'computed.ts'), /Disallowed property key/);
  assert.throws(() => parseCuratedVenuesSource('export const OTHER = [];', 'missing.ts'), /Could not find exported VENUES array/);
  assert.throws(() => parseCuratedVenuesSource('export const VENUES = [{ id: "unclosed" ', 'malformed.ts'), /Failed to parse/);
});

const abortablePendingFetch = (_url: string, init?: RequestInit) =>
  new Promise((_resolve, reject) => {
    const pending = setTimeout(() => {}, 5000);
    init?.signal?.addEventListener('abort', () => {
      clearTimeout(pending);
      reject(init.signal?.reason);
    });
  });

const isAbortOrTimeout = (err: unknown) =>
  err instanceof Error && (err.name === 'TimeoutError' || err.name === 'AbortError');

test('11. fetch_all_bilt fetchPage sends User-Agent and timeout signal, and rejects non-2xx and aborts', async () => {
  let capturedUrl = '';
  let capturedInit: RequestInit | undefined;
  const okPayload = { totalPages: 1, totalResultSize: 1, merchants: [{ name: 'Test' }] };

  const result = await fetchBiltPage(2, {
    fetchImpl: async (url: string, init?: RequestInit) => {
      capturedUrl = url;
      capturedInit = init;
      return new Response(JSON.stringify(okPayload), { status: 200 });
    },
  });
  assert.deepEqual(result, okPayload);
  assert.match(capturedUrl, /pageNo=2&pageSize=50/);
  assert.equal((capturedInit?.headers as Record<string, string>)?.['User-Agent'], 'Mozilla/5.0');
  assert.ok(capturedInit?.signal instanceof AbortSignal);

  await assert.rejects(() => fetchBiltPage(1, { fetchImpl: async () => new Response('Unavailable', { status: 503 }) }), /503/);
  await assert.rejects(() => fetchBiltPage(1, { timeoutMs: 20, fetchImpl: abortablePendingFetch }), isAbortOrTimeout);
});

test('11b. fetch_all_seated fetchPage sends timeout signal and rejects non-2xx and aborts', async () => {
  let capturedUrl = '';
  let capturedInit: RequestInit | undefined;
  const okPayload = { restaurants: [{ name: 'Seated Spot' }], metaData: { hasMoreItems: false } };

  const result = await fetchSeatedPage(3, {
    fetchImpl: async (url: string, init?: RequestInit) => {
      capturedUrl = url;
      capturedInit = init;
      return new Response(JSON.stringify(okPayload), { status: 200 });
    },
  });
  assert.deepEqual(result, okPayload);
  assert.match(capturedUrl, /page=3$/);
  assert.ok(capturedInit?.signal instanceof AbortSignal);

  await assert.rejects(() => fetchSeatedPage(1, { fetchImpl: async () => new Response('Error', { status: 500 }) }), /500/);
  await assert.rejects(() => fetchSeatedPage(1, { timeoutMs: 20, fetchImpl: abortablePendingFetch }), isAbortOrTimeout);
});

test('12. sharedHelpers normalizes venue names, URLs, and neighborhoods consistently', () => {
  assert.equal(normalizeVenueName("L'Artusi NYC"), 'l artusi');
  assert.equal(normalizeVenueName('  Arthur & Sons  '), 'arthur sons');
  assert.equal(normalizeVenueName(''), '');
  assert.equal(validateHttpUrl('  https://resy.com/cities/ny/opt  '), 'https://resy.com/cities/ny/opt');
  assert.equal(validateHttpUrl('http://example.com'), 'http://example.com/');
  for (const bad of ['javascript:alert(1)', 'not-a-url', '   ', null]) assert.equal(validateHttpUrl(bad), undefined);
  assert.equal(NEIGHBORHOOD_ALIASES['Husdon Yards'], 'Hudson Yards');
  assert.equal(normalizeNeighborhood('  Hudon Yards  '), 'Hudson Yards');
  assert.equal(normalizeNeighborhood('Gramercy'), 'Gramercy & Murray Hill');
  assert.equal(normalizeNeighborhood('Murray Hill'), 'Gramercy & Murray Hill');
  assert.equal(normalizeNeighborhood('SoHo'), 'SoHo');
  assert.equal(normalizeNeighborhood('   '), '');
});

test('13. catalogUtils handles RAW_DIR, slug collisions, fallback preservation, and Maps URLs', () => {
  assert.equal(getRawDir({ DINING_RAW_DIR: '/tmp/custom-raw' }), '/tmp/custom-raw');
  assert.ok(getRawDir({}).endsWith(path.join('dining-rewards-re')));
  const seenIds = new Set<string>();
  assert.deepEqual(
    ["L'Artusi!", "L'Artusi", "L'Artusi", '!!!', '!!!'].map((n, i) => createUniqueSlug(n, i < 3 ? `inkind-${i}` : 'seated-99', seenIds)),
    ['l-artusi', 'l-artusi-1', 'l-artusi-2', 'seated-99', 'seated-99-1']
  );
  assert.equal(buildGoogleMapsSearchUrl("L'Artusi 228 W 10th St, NY"), "https://www.google.com/maps/search/?api=1&query=L'Artusi%20228%20W%2010th%20St%2C%20NY");
  const existing = { id: 'spot-a', name: 'Spot A', bilt: { available: true, baseMultiplier: 5 } } as Record<string, unknown>;
  const fbSeen = new Set<string>(['spot-a']);
  const finalVenues: Record<string, unknown>[] = [existing];
  const byNorm = new Map<string, Record<string, unknown>>([['spot a', existing]]);
  const preserved = preserveFallbackVenues([
    { id: 'spot-a-old', name: 'Spot A NYC', inKind: { available: true, bonusPercentage: 20 }, bilt: { available: true, baseMultiplier: 2 } },
    { id: 'spot-b', name: 'Spot B', inKind: { available: true, bonusPercentage: 25 } },
    { id: 'spot-c', name: 'Spot C', seated: { available: true, rewardPercentage: 10 } },
  ], 'inKind', fbSeen, finalVenues, byNorm);
  assert.equal(preserved, 1);
  assert.equal(finalVenues.length, 2);
  assert.deepEqual(existing.inKind, { available: true, bonusPercentage: 20 });
  assert.deepEqual(existing.bilt, { available: true, baseMultiplier: 5 });
  assert.ok(fbSeen.has('spot-b'));
  assert.equal(byNorm.get('spot b')?.id, 'spot-b');
});

test('14. inferStateCode and repairAddressState resolve NJ, CT, and NY from state or ZIP prefix', () => {
  assert.equal(inferStateCode('nj', '07030'), 'NJ');
  assert.equal(inferStateCode('CT', '06830'), 'CT');
  assert.equal(inferStateCode('', '07030'), 'NJ');
  assert.equal(inferStateCode(undefined, '08540'), 'NJ');
  assert.equal(inferStateCode(undefined, '06830'), 'CT');
  assert.equal(inferStateCode(undefined, '10012'), 'NY');
  assert.equal(inferStateCode(undefined, '11211'), 'NY');
  assert.equal(inferStateCode(undefined, ''), 'NY');

  assert.equal(
    repairAddressState('61 14th St, Hoboken, NY 07030'),
    '61 14th St, Hoboken, NJ 07030'
  );
  assert.equal(
    repairAddressState('120 E Putnam Ave, Greenwich, NY 06830'),
    '120 E Putnam Ave, Greenwich, CT 06830'
  );
  assert.equal(
    repairAddressState('100 Spring St, New York, NY 10012'),
    '100 Spring St, New York, NY 10012'
  );
  assert.equal(inferStateCode(undefined, '06390'), 'NY');
  assert.equal(inferStateCode(undefined, '06390-0100'), 'NY');
  assert.equal(
    repairAddressState('123 Main St, Fishers Island, NY 06390'),
    '123 Main St, Fishers Island, NY 06390'
  );

  assert.equal(inferClientStateCode(undefined, '07030'), 'NJ');
  assert.equal(inferClientStateCode(undefined, '06830'), 'CT');
  assert.equal(inferClientStateCode(undefined, '06390'), 'NY');
  assert.equal(inferClientStateCode(undefined, '06390-0100'), 'NY');
  assert.equal(
    repairClientAddressState('123 Main St, Fishers Island, NY 06390'),
    '123 Main St, Fishers Island, NY 06390'
  );
  assert.equal(
    repairClientAddressState('120 E Putnam Ave, Greenwich, NY 06830'),
    '120 E Putnam Ave, Greenwich, CT 06830'
  );
});

test('14b. Blackbird approximateLocation normalization strips repeated venue name and maps aliases', () => {
  assert.equal(formatBlackbirdAddress('Flatiron'), 'Flatiron & NoMad, New York, NY');
  assert.equal(formatBlackbirdAddress('Manhatto'), 'New York, NY');
  assert.equal(
    buildMapsSearchUrl('Sweet Graffiti', 'Sweet Graffiti, Flatiron & NoMad, New York, NY'),
    `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent('Sweet Graffiti Flatiron & NoMad, New York, NY')}`
  );

  const normalized = normalizeVenueLocation({
    id: 'sweet-graffiti',
    name: 'Sweet Graffiti',
    neighborhood: 'Flatiron',
    address: 'Sweet Graffiti, Flatiron, New York, NY',
    lat: 40.758,
    lng: -73.9855,
    tags: ['Flatiron', 'Bakery & Coffee'],
  });
  assert.equal(normalized.approximateLocation, true);
  assert.equal(normalized.neighborhood, 'Flatiron & NoMad');
  assert.equal(normalized.address, 'Flatiron & NoMad, New York, NY');
  assert.deepEqual(normalized.tags, ['Flatiron & NoMad', 'Bakery & Coffee']);
  assert.ok(!normalized.mapsUrl.includes('Sweet%20Graffiti%20Sweet%20Graffiti'));
});

test('14c. generateCatalog in-place backfill repairs all NY 0xxxx rows and flags all placeholder Blackbird rows', async () => {
  const fs = await import('node:fs');
  const os = await import('node:os');
  const outPath = path.join(os.tmpdir(), `venues-audit-${Date.now()}.json`);
  const prevRawDir = process.env.DINING_RAW_DIR;
  const prevOutPath = process.env.DINING_OUTPUT_PATH;
  try {
    process.env.DINING_RAW_DIR = path.join(os.tmpdir(), `nonexistent-raw-${Date.now()}`);
    process.env.DINING_OUTPUT_PATH = outPath;
    generateCatalog();

    const venues = JSON.parse(fs.readFileSync(outPath, 'utf8'));
    const badNyZero = venues.filter((v: { address?: string }) => /, NY 0\d{4}/.test(v.address || ''));
    assert.equal(badNyZero.length, 0, 'Expected 0 ", NY 0xxxx" addresses after generator backfill');

    const shokudo = venues.find((v: { id: string }) => v.id === 'shokudo');
    assert.ok(shokudo, 'Expected Shokudo in generated catalog');
    assert.equal(shokudo.address, '61 14th St, Hoboken, NJ 07030');

    const placeholderRows = venues.filter(
      (v: { lat: number; lng: number }) => v.lat === 40.758 && v.lng === -73.9855
    );
    assert.ok(placeholderRows.length >= 118, `Expected at least 118 placeholder Blackbird rows, got ${placeholderRows.length}`);
    for (const row of placeholderRows) {
      assert.equal(row.approximateLocation, true, `Expected approximateLocation: true on ${row.id}`);
      assert.equal(
        row.address.toLowerCase().startsWith(`${row.name.toLowerCase()},`),
        false,
        `Expected ${row.id} address not to repeat venue name: ${row.address}`
      );
    }
  } finally {
    if (prevRawDir === undefined) delete process.env.DINING_RAW_DIR;
    else process.env.DINING_RAW_DIR = prevRawDir;
    if (prevOutPath === undefined) delete process.env.DINING_OUTPUT_PATH;
    else process.env.DINING_OUTPUT_PATH = prevOutPath;
    if (fs.existsSync(outPath)) fs.unlinkSync(outPath);
  }
});
