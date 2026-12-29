// Pure, zero-dependency helpers shared between src/utils/ and scripts/.
const NEIGHBORHOOD_ALIASES = {
  'Husdon Yards': 'Hudson Yards',
  'Hudon Yards': 'Hudson Yards',
  'Upper West Side 440': 'Upper West Side',
  'Upper West Side (Broadway)': 'Upper West Side',
  'Pera Mediterranean Brasserie - Bryant Park': 'Bryant Park',
  'Thai Pavilion NYC - Midtown West': 'Midtown',
  // Blackbird's free-text names for the Gramercy & Murray Hill polygon chip.
  Gramercy: 'Gramercy & Murray Hill',
  'Murray Hill': 'Gramercy & Murray Hill',
  // Unify Flatiron / NoMad splits and clean up non-neighborhood Blackbird labels.
  Flatiron: 'Flatiron & NoMad',
  NoMad: 'Flatiron & NoMad',
  'The Hugh': 'Midtown',
  Manhatto: 'Area unknown',
};
function foldDiacritics(value) {
  return (value || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '');
}
function normalizeVenueName(name) {
  return foldDiacritics(name).toLowerCase().replace(/[^a-z0-9 ]/g, ' ').replace(/\s+/g, ' ').trim().replace(/ nyc$/, '');
}
function validateHttpUrl(raw) {
  if (typeof raw !== 'string') return undefined;
  const trimmed = raw.trim();
  if (!trimmed) return undefined;
  try {
    const parsed = new URL(trimmed);
    return parsed.protocol === 'http:' || parsed.protocol === 'https:' ? parsed.toString() : undefined;
  } catch {
    return undefined;
  }
}
function normalizeNeighborhood(raw) {
  const trimmed = (raw ?? '').trim();
  if (!trimmed) return '';
  return Object.prototype.hasOwnProperty.call(NEIGHBORHOOD_ALIASES, trimmed) ? NEIGHBORHOOD_ALIASES[trimmed] : trimmed;
}
module.exports = { NEIGHBORHOOD_ALIASES, foldDiacritics, normalizeVenueName, validateHttpUrl, normalizeNeighborhood };
