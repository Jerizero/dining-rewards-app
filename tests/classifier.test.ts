import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import path from 'node:path';
import { getCuisine, getNeighborhood, NTA_CHIP, NTAS, UNKNOWN, OUTSIDE } from '../scripts/classifier.cjs';
import { NEIGHBORHOOD_ALIASES, normalizeVenueName, validateHttpUrl, normalizeNeighborhood } from '../src/utils/sharedHelpers.cjs';

const { getRawDir, createUniqueSlug, preserveFallbackVenues, buildGoogleMapsSearchUrl } =
  createRequire(import.meta.url)(path.resolve(process.cwd(), 'scripts/catalogUtils.cjs'));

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

test('10. sharedHelpers normalizes venue names, URLs, and neighborhoods consistently', () => {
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

test('11. catalogUtils handles RAW_DIR, slug collisions, fallback preservation, and Maps URLs', () => {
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
