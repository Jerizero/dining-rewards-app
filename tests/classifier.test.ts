import { test } from 'node:test';
import assert from 'node:assert/strict';
import { getCuisine, getNeighborhood, NTA_CHIP, NTAS, UNKNOWN, OUTSIDE } from '../scripts/classifier.cjs';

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
