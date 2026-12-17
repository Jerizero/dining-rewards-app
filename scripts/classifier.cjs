// Cuisine and neighborhood classifiers shared by the catalog generator
// (scripts/generate_full_catalog.cjs) and the unit tests (tests/classifier.test.ts).
// Runs in the generator only; the browser bundle never loads the polygons.

// Static path so esbuild can inline it for the unit tests.
const NTAS = require('../data/geo/nta2020.json');

const UNKNOWN = 'Area unknown';
const OUTSIDE = 'Outside NYC';
const SNAP_METERS = 150;

// Every NYC 2020 Neighborhood Tabulation Area -> the app's neighborhood chip.
// Brooklyn and Queens codes without a finer chip are filled in with the borough
// chip below; Bronx and Staten Island codes take BORO_CHIP. The tests fail if
// any Manhattan, Brooklyn or Queens code is missing from this table.
const NTA_CHIP = {
  // Manhattan
  MN0101: 'Tribeca & FiDi', MN0102: 'Tribeca & FiDi', MN0191: 'Tribeca & FiDi',
  MN0201: 'SoHo', // split below: east of Lafayette St is Little Italy or Nolita
  MN0202: 'Greenwich Village', MN0203: 'West Village',
  MN0301: 'Chinatown & Little Italy', MN0302: 'Lower East Side', MN0303: 'East Village',
  MN0401: 'Chelsea', MN0402: "Hell's Kitchen",
  MN0501: 'Flatiron & NoMad', MN0502: 'Midtown',
  MN0601: 'Gramercy & Murray Hill', MN0602: 'Gramercy & Murray Hill', MN0603: 'Gramercy & Murray Hill',
  MN0604: 'Midtown', MN0661: 'Midtown',
  MN0701: 'Upper West Side', MN0702: 'Upper West Side', MN0703: 'Upper West Side',
  MN0801: 'Upper East Side', MN0802: 'Upper East Side', MN0803: 'Upper East Side',
  MN6491: 'Upper West Side', // Central Park: split below by the park's midline
  MN0901: 'Harlem', MN0902: 'Harlem', MN0903: 'Harlem', MN1001: 'Harlem', MN1002: 'Harlem',
  MN1101: 'Harlem', MN1102: 'Harlem', MN1191: 'Harlem',
  MN1201: 'Washington Heights & Inwood', MN1202: 'Washington Heights & Inwood', MN1203: 'Washington Heights & Inwood',
  MN1291: 'Washington Heights & Inwood', MN1292: 'Washington Heights & Inwood',
  // Brooklyn (finer chips; every other Brooklyn code is listed as 'Brooklyn' below)
  BK0101: 'Greenpoint',
  BK0102: 'Williamsburg', BK0103: 'Williamsburg', BK0104: 'Williamsburg',
  BK0201: 'DUMBO & Heights', BK0202: 'DUMBO & Heights',
  BK0601: 'Park Slope & Boerum Hill', BK0602: 'Park Slope & Boerum Hill', BK0701: 'Park Slope & Boerum Hill',
  BK0401: 'Bushwick', BK0402: 'Bushwick',
  // Queens (finer chips; every other Queens code is listed as 'Queens' below)
  QN0101: 'Astoria', QN0102: 'Astoria', QN0103: 'Astoria', QN0104: 'Astoria', QN0191: 'Astoria',
  QN0105: 'Long Island City', QN0201: 'Long Island City', QN0161: 'Long Island City', QN0261: 'Long Island City',
};
const BORO_CHIP = { Manhattan: null, Brooklyn: 'Brooklyn', Queens: 'Queens', Bronx: 'The Bronx', 'Staten Island': 'Staten Island' };
for (const n of NTAS) {
  if (!(n.code in NTA_CHIP) && (n.boro === 'Brooklyn' || n.boro === 'Queens')) NTA_CHIP[n.code] = BORO_CHIP[n.boro];
}

function inRing(x, y, ring) {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, yi] = ring[i];
    const [xj, yj] = ring[j];
    if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

function inPolys(x, y, polys) {
  // GeoJSON MultiPolygon: first ring is the outline, the rest are holes.
  return polys.some(([outer, ...holes]) => inRing(x, y, outer) && !holes.some((h) => inRing(x, y, h)));
}

// Meters from a point to the nearest polygon edge (equirectangular; fine at city scale).
function metersToPolys(lng, lat, polys) {
  const kx = 111320 * Math.cos((lat * Math.PI) / 180);
  const ky = 110540;
  let best = Infinity;
  for (const poly of polys) for (const ring of poly) {
    for (let i = 1; i < ring.length; i++) {
      const ax = (ring[i - 1][0] - lng) * kx, ay = (ring[i - 1][1] - lat) * ky;
      const bx = (ring[i][0] - lng) * kx, by = (ring[i][1] - lat) * ky;
      const dx = bx - ax, dy = by - ay;
      const len2 = dx * dx + dy * dy;
      const t = len2 ? Math.max(0, Math.min(1, -(ax * dx + ay * dy) / len2)) : 0;
      const px = ax + t * dx, py = ay + t * dy;
      best = Math.min(best, Math.hypot(px, py));
    }
  }
  return best;
}

// The NTA a point falls in, or the nearest one within 150 m (piers, geocodes just off shore).
function findNta(lat, lng) {
  if (typeof lat !== 'number' || typeof lng !== 'number' || Number.isNaN(lat) || Number.isNaN(lng)) return null;
  for (const n of NTAS) {
    const [minX, minY, maxX, maxY] = n.bbox;
    if (lng < minX || lng > maxX || lat < minY || lat > maxY) continue;
    if (inPolys(lng, lat, n.polys)) return n;
  }
  const pad = 0.002; // ~170-220 m, wider than the snap radius
  let best = null, bestD = SNAP_METERS;
  for (const n of NTAS) {
    const [minX, minY, maxX, maxY] = n.bbox;
    if (lng < minX - pad || lng > maxX + pad || lat < minY - pad || lat > maxY + pad) continue;
    const d = metersToPolys(lng, lat, n.polys);
    if (d <= bestD) { best = n; bestD = d; }
  }
  return best;
}

function chipFor(nta, lat, lng) {
  // SoHo-Little Italy-Hudson Square: east of Lafayette St is Little Italy below
  // Broome St and Nolita above it.
  if (nta.code === 'MN0201') {
    if (lng < -73.998) return 'SoHo';
    return lat < 40.7208 ? 'Chinatown & Little Italy' : 'Nolita';
  }
  if (nta.code === 'MN6491') return lng >= -73.967 ? 'Upper East Side' : 'Upper West Side';
  return NTA_CHIP[nta.code] || BORO_CHIP[nta.boro] || UNKNOWN;
}

// ZIPs that belong to the five boroughs (100-104, 111-114, 116, plus Glen Oaks
// 11004-11005). Anything else is a suburb or New Jersey.
function isNycZip(zip) {
  const p = zip.slice(0, 3);
  return ['100', '101', '102', '103', '104', '111', '112', '113', '114', '116'].includes(p) || zip === '11004' || zip === '11005';
}

// The last 5-digit ZIP in an address string, or null.
function zipOf(address) {
  const all = (address || '').match(/\b\d{5}\b/g);
  return all ? all[all.length - 1] : null;
}

// Returns the chip for a venue's coordinates. A point outside every NYC
// neighborhood (and farther than 150 m from one) reads 'Outside NYC' when its
// address ZIP is outside the five boroughs, else 'Area unknown'.
function getNeighborhood(lat, lng, address = '') {
  const nta = findNta(lat, lng);
  if (nta) return chipFor(nta, lat, lng);
  const zip = zipOf(address);
  return zip && !isNycZip(zip) ? OUTSIDE : UNKNOWN;
}

function getBorough(lat, lng) {
  const nta = findNta(lat, lng);
  return nta ? nta.boro : null;
}

// --- Cuisine -----------------------------------------------------------------
// Ordered: the first bucket with a whole-word hit wins. Words may take a plural "s".
const CUISINE_RULES = [
  ['Japanese', ['sushi', 'japanese', 'ramen', 'omakase', 'izakaya', 'yakitori', 'donburi', 'udon', 'soba', 'tempura']],
  ['Indian', ['indian', 'tandoor', 'tandoori', 'curry', 'masala', 'tikka', 'naan', 'samosa', 'biryani', 'pakora', 'dosa']],
  ['Thai', ['thai', 'pad thai', 'satay']],
  ['Chinese', ['chinese', 'sichuan', 'szechuan', 'cantonese', 'dim sum', 'wonton', 'dumpling', 'hot pot', 'peking', 'xiao long bao']],
  ['Vietnamese', ['vietnamese', 'pho', 'banh mi', 'bun bo']],
  ['Korean', ['korean', 'k-bbq', 'kbbq', 'bibimbap']],
  ['Italian', ['italian', 'pasta', 'pizza', 'pizzeria', 'trattoria', 'osteria', 'enoteca', 'risotto']],
  ['Steakhouse', ['steakhouse', 'steak', 'chophouse', 'chop house', 'wagyu']],
  ['Seafood', ['seafood', 'oyster', 'raw bar', 'lobster', 'clam', 'crab', 'fish', 'marisqueria', 'ceviche']],
  ['Greek', ['greek', 'souvlaki', 'taverna', 'gyro']],
  ['Spanish', ['spanish', 'tapas', 'paella', 'pintxos', 'asador']],
  ['Middle Eastern', ['middle eastern', 'hummus', 'falafel', 'shawarma', 'kebab', 'kabab', 'turkish', 'israeli', 'persian', 'levantine', 'lebanese', 'afghan', 'pita']],
  ['Mediterranean', ['mediterranean']],
  ['Mexican', ['mexican', 'taco', 'cantina', 'burrito', 'taqueria', 'latin', 'latin american']],
  ['French', ['french', 'bistro', 'brasserie', 'crepe']],
  ['American', ['american', 'american fare', 'burger', 'diner', 'bbq', 'barbecue', 'southern', 'new american']],
  ['Bakery & Coffee', ['coffee', 'cafe', 'bakery', 'pastry', 'pastries', 'donut', 'bagel', 'dessert', 'gelato', 'ice cream', 'juice bar', 'tea house', 'boba tea']],
  ['Cocktails & Bar', ['cocktail', 'wine bar', 'speakeasy', 'brewery', 'bar', 'pub', 'lounge']],
];
const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const CUISINE_RES = CUISINE_RULES.map(([chip, words]) => [chip, new RegExp('\\b(?:' + words.map(esc).join('|') + ')s?\\b')]);

// Bars, cafes and plain American food are weak signals: a "Dessert" or "Wine Bar"
// tag must not beat a seafood restaurant's name.
const WEAK = new Set(['American', 'Bakery & Coffee', 'Cocktails & Bar']);

function matchCuisine(text, strong) {
  const t = (text || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
  if (!t.trim()) return null;
  for (const [chip, re] of CUISINE_RES) if (WEAK.has(chip) !== strong && re.test(t)) return chip;
  return null;
}

// Source cuisine tags (Seated, Bilt, Blackbird, inKind brand tags) decide first.
// The venue name or description is only read when the tags say nothing specific.
function getCuisine(tagText = '', fallbackText = '') {
  return matchCuisine(tagText, true) || matchCuisine(fallbackText, true)
    || matchCuisine(tagText, false) || matchCuisine(fallbackText, false) || 'American';
}

module.exports = { getNeighborhood, getBorough, getCuisine, zipOf, NTA_CHIP, NTAS, UNKNOWN, OUTSIDE };
