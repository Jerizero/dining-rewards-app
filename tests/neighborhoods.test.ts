import test from 'node:test';
import assert from 'node:assert/strict';
import {
  normalizeNeighborhood,
  buildNeighborhoodOptions,
  resolveSavedNeighborhood,
} from '../src/utils/neighborhoods';
import { VENUES } from '../src/data/venues';

test('normalizeNeighborhood trims whitespace and maps known typos and venue-prefixed labels', () => {
  assert.equal(normalizeNeighborhood('Husdon Yards'), 'Hudson Yards');
  assert.equal(normalizeNeighborhood('Hudon Yards'), 'Hudson Yards');
  assert.equal(normalizeNeighborhood('  Husdon Yards  '), 'Hudson Yards');
  assert.equal(normalizeNeighborhood('Upper West Side 440'), 'Upper West Side');
  assert.equal(normalizeNeighborhood('Upper West Side (Broadway)'), 'Upper West Side');
  assert.equal(
    normalizeNeighborhood('Pera Mediterranean Brasserie - Bryant Park'),
    'Bryant Park'
  );
  assert.equal(
    normalizeNeighborhood('Thai Pavilion NYC - Midtown West'),
    'Midtown'
  );
  assert.equal(normalizeNeighborhood('  Brooklyn  '), 'Brooklyn');
  assert.equal(normalizeNeighborhood('West Village'), 'West Village');
  assert.equal(normalizeNeighborhood(''), '');
  assert.equal(normalizeNeighborhood('   \t\n  '), '');
});

test('buildNeighborhoodOptions skips blank values, deduplicates normalized areas, prepends All, and sorts alphabetically', () => {
  const options = buildNeighborhoodOptions([
    { neighborhood: 'SoHo' },
    { neighborhood: 'Husdon Yards' },
    { neighborhood: 'Hudon Yards' },
    { neighborhood: 'Hudson Yards' },
    { neighborhood: '' },
    { neighborhood: '   ' },
    { neighborhood: 'Brooklyn' },
    { neighborhood: 'All' },
    { neighborhood: 'Astoria' },
  ]);

  assert.deepEqual(options, ['All', 'Astoria', 'Brooklyn', 'Hudson Yards', 'SoHo']);
});

test('buildNeighborhoodOptions covers 100% of deduplicated catalog VENUES in alphabetical order after All', () => {
  const options = buildNeighborhoodOptions(VENUES);
  assert.equal(options[0], 'All');

  const areas = options.slice(1);
  const expectedSorted = [...areas].sort((a, b) => a.localeCompare(b));
  assert.deepEqual(areas, expectedSorted);
  assert.equal(new Set(areas).size, areas.length);

  // Every deduplicated venue must match an option in the dropdown
  const optionSet = new Set<string>(areas);
  const uncovered = VENUES.filter(
    (v) => !optionSet.has(normalizeNeighborhood(v.neighborhood))
  );
  assert.equal(uncovered.length, 0);

  // Previously unlisted neighborhoods are now selectable
  for (const area of [
    'Brooklyn',
    'Queens',
    'The Bronx',
    'Staten Island',
    'Flatiron',
    'Harlem',
    'Hudson Yards',
    'Bryant Park',
  ]) {
    assert.ok(optionSet.has(area), `Expected ${area} to be selectable`);
  }

  // Known typos and venue-prefixed labels are collapsed into canonical names
  for (const alias of [
    'Husdon Yards',
    'Hudon Yards',
    'Upper West Side 440',
    'Upper West Side (Broadway)',
    'Pera Mediterranean Brasserie - Bryant Park',
    'Thai Pavilion NYC - Midtown West',
  ]) {
    assert.ok(!optionSet.has(alias), `Expected alias ${alias} to be normalized away`);
  }
});

test('resolveSavedNeighborhood validates valid, aliased, and invalid localStorage values', () => {
  const options = buildNeighborhoodOptions(VENUES);

  assert.equal(resolveSavedNeighborhood('All', options), 'All');
  assert.equal(resolveSavedNeighborhood('Brooklyn', options), 'Brooklyn');
  assert.equal(resolveSavedNeighborhood('  Queens  ', options), 'Queens');

  // Legacy aliased values resolve to their canonical selectable option
  assert.equal(resolveSavedNeighborhood('Husdon Yards', options), 'Hudson Yards');
  assert.equal(resolveSavedNeighborhood('Hudon Yards', options), 'Hudson Yards');
  assert.equal(resolveSavedNeighborhood('Upper West Side 440', options), 'Upper West Side');
  assert.equal(
    resolveSavedNeighborhood('Pera Mediterranean Brasserie - Bryant Park', options),
    'Bryant Park'
  );
  assert.equal(
    resolveSavedNeighborhood('Thai Pavilion NYC - Midtown West', options),
    'Midtown'
  );

  // Invalid, removed, blank, or null values fall back cleanly to 'All'
  assert.equal(resolveSavedNeighborhood('Atlantis', options), 'All');
  assert.equal(resolveSavedNeighborhood('', options), 'All');
  assert.equal(resolveSavedNeighborhood('   ', options), 'All');
  assert.equal(resolveSavedNeighborhood(null, options), 'All');
  assert.equal(resolveSavedNeighborhood(undefined, options), 'All');
});
