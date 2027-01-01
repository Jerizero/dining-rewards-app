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
const BOOKING_STRIP_PARAMS = new Set([
  // Hardcoded date, time, and party parameters
  'date',
  'datetime',
  'searchdatetime',
  'time',
  'seats',
  'covers',
  'partysize',
  'party_size',
  // Tracking and referrer parameters
  'rwg_token',
  'sourceurl',
  'rlz',
  'gei',
  'opi',
  'ihs',
  'gclid',
  'gclsrc',
  'gad_source',
  'extlink',
  '_gl',
  '_ga',
  'correlationid',
  'corrid',
  'r3uid',
  'ot_source',
  'otsource',
  'ot_campaign',
  'source',
  'callback_url',
]);
const OPENTABLE_STRIP_PARAMS = new Set([
  // OpenTable hardcoded slot/party/availability params
  'sd',
  'p',
  'avt',
  // OpenTable Google Ads PPC tracking params
  'sp',
  'cmid',
  'aid',
  'tid',
  'locp',
  'loci',
  'mt',
  'nw',
  'd',
  'cid',
  'pos',
]);
const PROVIDER_STRIP_PARAMS = new Set([
  // SpotHopper popup/promo referrer params leaked onto Resy/Yelp links
  'spot_id',
  'destination',
  'promotion',
  // Provider referral tracking param (e.g. SevenRooms ?tracking=yelp)
  'tracking',
]);
function matchesHost(hostname, domain) {
  return hostname === domain || hostname.endsWith(`.${domain}`);
}
function getBookingProviderNameFromHost(hostname) {
  const host = (hostname || '').toLowerCase();
  if (matchesHost(host, 'resy.com')) return 'Resy';
  if (matchesHost(host, 'opentable.com') || matchesHost(host, 'opentable.com.au')) return 'OpenTable';
  if (matchesHost(host, 'yelp.com')) return 'Yelp';
  if (matchesHost(host, 'sevenrooms.com')) return 'SevenRooms';
  if (matchesHost(host, 'google.com')) return 'Google';
  if (matchesHost(host, 'exploretock.com')) return 'Tock';
  if (matchesHost(host, 'toasttab.com')) return 'Toast';
  return undefined;
}
function getBookingProviderName(raw) {
  const validated = validateHttpUrl(raw);
  if (!validated) return undefined;
  try {
    return getBookingProviderNameFromHost(new URL(validated).hostname);
  } catch {
    return undefined;
  }
}
function sanitizeBookingUrl(raw) {
  const validated = validateHttpUrl(raw);
  if (!validated) return undefined;
  let parsed;
  try {
    parsed = new URL(validated);
  } catch {
    return undefined;
  }

  const host = parsed.hostname.toLowerCase();
  if (host === 'www.opentable.com.au' || host === 'opentable.com.au') {
    parsed.hostname = 'www.opentable.com';
  }

  const normalizedHost = parsed.hostname.toLowerCase();
  if (matchesHost(normalizedHost, 'yelp.com') && /^\/biz(\/|$)/i.test(parsed.pathname)) {
    return undefined;
  }

  const provider = getBookingProviderNameFromHost(normalizedHost);
  const isOpenTable = matchesHost(normalizedHost, 'opentable.com');

  for (const key of Array.from(parsed.searchParams.keys())) {
    const lower = key.toLowerCase();
    if (
      BOOKING_STRIP_PARAMS.has(lower) ||
      lower.startsWith('utm_') ||
      (isOpenTable && OPENTABLE_STRIP_PARAMS.has(lower)) ||
      (provider && PROVIDER_STRIP_PARAMS.has(lower))
    ) {
      parsed.searchParams.delete(key);
      continue;
    }
    if (lower === 'hl') {
      const value = (parsed.searchParams.get(key) || '').trim().toLowerCase();
      if (value !== 'en-us' && value !== 'en') {
        parsed.searchParams.delete(key);
      }
      continue;
    }
    if (lower === 'lang') {
      const value = (parsed.searchParams.get(key) || '').trim().toLowerCase();
      if (!/^en([-_].*)?$/.test(value)) {
        parsed.searchParams.delete(key);
      }
    }
  }

  if (Array.from(parsed.searchParams.keys()).length === 0 && parsed.search === '?') {
    parsed.search = '';
  }

  const isBarePath = parsed.pathname === '/' || parsed.pathname === '';
  if (provider && isBarePath && Array.from(parsed.searchParams.keys()).length === 0) {
    return undefined;
  }

  return parsed.toString();
}
function normalizeNeighborhood(raw) {
  const trimmed = (raw ?? '').trim();
  if (!trimmed) return '';
  return Object.prototype.hasOwnProperty.call(NEIGHBORHOOD_ALIASES, trimmed) ? NEIGHBORHOOD_ALIASES[trimmed] : trimmed;
}
module.exports = {
  NEIGHBORHOOD_ALIASES,
  foldDiacritics,
  normalizeVenueName,
  validateHttpUrl,
  sanitizeBookingUrl,
  getBookingProviderName,
  normalizeNeighborhood,
};
