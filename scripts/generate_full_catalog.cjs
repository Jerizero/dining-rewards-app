const fs = require('fs');
const path = require('path');
const ts = require('typescript');

const { getNeighborhood, getBorough, getCuisine, zipOf, UNKNOWN, OUTSIDE } = require('./classifier.cjs');

const defaultCuratedPath = path.resolve(__dirname, 'curated_72_full.ts');

function evaluateLiteralNode(node) {
  if (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node)) {
    return node.text;
  }
  if (ts.isNumericLiteral(node)) {
    return Number(node.text);
  }
  if (node.kind === ts.SyntaxKind.TrueKeyword) {
    return true;
  }
  if (node.kind === ts.SyntaxKind.FalseKeyword) {
    return false;
  }
  if (node.kind === ts.SyntaxKind.NullKeyword) {
    return null;
  }
  if (
    ts.isPrefixUnaryExpression(node) &&
    (node.operator === ts.SyntaxKind.MinusToken || node.operator === ts.SyntaxKind.PlusToken) &&
    ts.isNumericLiteral(node.operand)
  ) {
    const value = Number(node.operand.text);
    return node.operator === ts.SyntaxKind.MinusToken ? -value : value;
  }
  if (ts.isArrayLiteralExpression(node)) {
    return node.elements.map((el) => {
      if (ts.isOmittedExpression(el)) {
        throw new Error('Disallowed sparse array element in curated venues literal');
      }
      return evaluateLiteralNode(el);
    });
  }
  if (ts.isObjectLiteralExpression(node)) {
    const obj = {};
    for (const prop of node.properties) {
      if (!ts.isPropertyAssignment(prop)) {
        throw new Error(`Disallowed object member (${ts.SyntaxKind[prop.kind]}) in curated venues literal`);
      }
      let key;
      if (
        ts.isIdentifier(prop.name) ||
        ts.isStringLiteral(prop.name) ||
        ts.isNumericLiteral(prop.name) ||
        ts.isNoSubstitutionTemplateLiteral(prop.name)
      ) {
        key = prop.name.text;
      } else {
        throw new Error(`Disallowed property key (${ts.SyntaxKind[prop.name.kind]}) in curated venues literal`);
      }
      obj[key] = evaluateLiteralNode(prop.initializer);
    }
    return obj;
  }
  throw new Error(`Disallowed non-literal expression (${ts.SyntaxKind[node.kind]}) in curated venues data`);
}

function parseCuratedVenuesSource(sourceText, fileName = 'curated_72_full.ts') {
  const sourceFile = ts.createSourceFile(fileName, sourceText, ts.ScriptTarget.Latest, true);
  if (Array.isArray(sourceFile.parseDiagnostics) && sourceFile.parseDiagnostics.length > 0) {
    const firstMsg = ts.flattenDiagnosticMessageText(sourceFile.parseDiagnostics[0].messageText, '\n');
    throw new Error(`Failed to parse ${fileName}: ${firstMsg}`);
  }

  for (const stmt of sourceFile.statements) {
    const isExported =
      ts.isVariableStatement(stmt) &&
      Array.isArray(stmt.modifiers) &&
      stmt.modifiers.some((m) => m.kind === ts.SyntaxKind.ExportKeyword);
    if (!isExported) continue;

    for (const decl of stmt.declarationList.declarations) {
      if (ts.isIdentifier(decl.name) && decl.name.text === 'VENUES' && decl.initializer) {
        const value = evaluateLiteralNode(decl.initializer);
        if (!Array.isArray(value)) {
          throw new Error(`Exported VENUES in ${fileName} must be an array literal`);
        }
        return value;
      }
    }
  }

  throw new Error(`Could not find exported VENUES array in ${fileName}`);
}

function loadCuratedVenues(filePath = defaultCuratedPath) {
  const sourceText = fs.readFileSync(filePath, 'utf8');
  return parseCuratedVenuesSource(sourceText, path.basename(filePath));
}

function getPriceRange(ratingOrStr) {
  if (typeof ratingOrStr === 'number') {
    if (ratingOrStr <= 1) return '$';
    if (ratingOrStr === 2) return '$$';
    if (ratingOrStr === 3) return '$$$';
    if (ratingOrStr >= 4) return '$$$$';
  }
  if (ratingOrStr === '$' || ratingOrStr === '$$' || ratingOrStr === '$$$' || ratingOrStr === '$$$$') return ratingOrStr;
  if (ratingOrStr === 'very_low' || ratingOrStr === 'low') return '$';
  if (ratingOrStr === 'mid') return '$$';
  if (ratingOrStr === 'high') return '$$$';
  if (ratingOrStr === 'very_high') return '$$$$';
  return '$$';
}

function normalizeName(name) {
  return (name || '')
    .toLowerCase()
    .replace(/[^a-z0-9 ]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/ nyc$/, '');
}

const PLACEHOLDER_LAT = 40.7580;
const PLACEHOLDER_LNG = -73.9855;

const NEIGHBORHOOD_ALIASES = {
  'Husdon Yards': 'Hudson Yards',
  'Hudon Yards': 'Hudson Yards',
  'Upper West Side 440': 'Upper West Side',
  'Upper West Side (Broadway)': 'Upper West Side',
  'Pera Mediterranean Brasserie - Bryant Park': 'Bryant Park',
  'Thai Pavilion NYC - Midtown West': 'Midtown',
  Gramercy: 'Gramercy & Murray Hill',
  'Murray Hill': 'Gramercy & Murray Hill',
  Flatiron: 'Flatiron & NoMad',
  NoMad: 'Flatiron & NoMad',
  'The Hugh': 'Midtown',
  Manhatto: UNKNOWN,
};

function normalizeNeighborhoodLabel(raw) {
  const trimmed = (raw || '').trim();
  if (!trimmed) return UNKNOWN;
  return NEIGHBORHOOD_ALIASES[trimmed] || trimmed;
}

function inferStateCode(state, zip) {
  const cleanedState = (state || '').trim().toUpperCase();
  if (/^[A-Z]{2}$/.test(cleanedState)) {
    return cleanedState;
  }
  const zipMatch = String(zip || '').match(/\b(\d{5})\b/);
  if (zipMatch) {
    const zip5 = zipMatch[1];
    if (zip5 === '06390') return 'NY';
    const prefix = zip5.slice(0, 2);
    if (prefix === '07' || prefix === '08') return 'NJ';
    if (prefix === '06') return 'CT';
    if (prefix >= '10' && prefix <= '14') return 'NY';
  }
  return 'NY';
}

function repairAddressState(address) {
  if (typeof address !== 'string' || !address) return address;
  return address.replace(/,\s*NY\s+(0[678]\d{3})\b/g, (_match, zip) => {
    const state = inferStateCode(undefined, zip);
    return `, ${state} ${zip}`;
  });
}

function formatBlackbirdAddress(neighborhood) {
  const normalized = normalizeNeighborhoodLabel(neighborhood);
  if (!normalized || normalized === UNKNOWN) {
    return 'New York, NY';
  }
  return `${normalized}, New York, NY`;
}

function buildMapsSearchUrl(name, address) {
  const cleanName = (name || '').trim();
  let cleanAddress = (address || '').trim();
  const prefix = `${cleanName},`;
  if (cleanName && cleanAddress.toLowerCase().startsWith(prefix.toLowerCase())) {
    cleanAddress = cleanAddress.slice(prefix.length).trim();
  }
  const query = [cleanName, cleanAddress].filter(Boolean).join(' ');
  return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(query)}`;
}

function normalizeVenueLocation(venue) {
  const isApprox =
    venue.approximateLocation === true ||
    venue.coordinatesApproximate === true ||
    (venue.lat === PLACEHOLDER_LAT && venue.lng === PLACEHOLDER_LNG);
  const nextNeighborhood = normalizeNeighborhoodLabel(venue.neighborhood);
  if (nextNeighborhood !== venue.neighborhood) {
    if (Array.isArray(venue.tags)) {
      venue.tags = venue.tags.map((t) => (t === venue.neighborhood ? nextNeighborhood : t));
    }
    venue.neighborhood = nextNeighborhood;
  }
  let nextAddress = repairAddressState(venue.address || '');
  if (isApprox) {
    venue.approximateLocation = true;
    venue.coordinatesApproximate = true;
    const prefix = `${(venue.name || '').trim()},`;
    const stripped = nextAddress.toLowerCase().startsWith(prefix.toLowerCase())
      ? nextAddress.slice(prefix.length).trim()
      : nextAddress.trim();
    nextAddress = /^\d+\s/.test(stripped) ? stripped : formatBlackbirdAddress(venue.neighborhood);
  }
  if (nextAddress !== venue.address || isApprox) {
    venue.address = nextAddress;
    venue.mapsUrl = buildMapsSearchUrl(venue.name, venue.address);
  }
  return venue;
}

function validateHttpUrl(raw) {
  if (typeof raw !== 'string') return undefined;
  const trimmed = raw.trim();
  if (!trimmed) return undefined;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      return undefined;
    }
    return parsed.toString();
  } catch {
    return undefined;
  }
}

function normalizePreservedBilt(bilt) {
  if (!bilt || typeof bilt !== 'object') return bilt;
  const verified = bilt.verified === true;
  const source = bilt.source || (verified ? 'curated' : 'rewards-network-proxy');
  return {
    ...bilt,
    source,
    verified,
  };
}

function copyMissingPrograms(target, source) {
  for (const key of ['inKind', 'seated', 'bilt', 'blackbird']) {
    if (!target[key] && source[key]) {
      target[key] = key === 'bilt' ? normalizePreservedBilt(source[key]) : source[key];
    }
  }
}

function generateCatalog() {
  const rawDir = process.env.DINING_RAW_DIR || path.resolve(__dirname, '../../dining-rewards-re');
  const inkindPath = path.join(rawDir, 'inkind/all_locations.json');
  const seatedPath = path.join(rawDir, 'seated/all_seated_nyc.json');
  const biltPath = path.join(rawDir, 'bilt/all_bilt_nyc.json');
  const blackbirdPath = path.join(rawDir, 'blackbird/harvested_blackbird.json');
  const curatedPath = defaultCuratedPath;

  const defaultOutputPath = path.resolve(__dirname, '../src/data/venues.json');
  const jsonOutputPath = process.env.DINING_OUTPUT_PATH || defaultOutputPath;
  const previousPath = process.env.DINING_PREVIOUS_PATH || defaultOutputPath;
  const previousVenues = fs.existsSync(previousPath) ? JSON.parse(fs.readFileSync(previousPath, 'utf8')) : [];
  const hasInkindRaw = fs.existsSync(inkindPath);
  const hasSeatedRaw = fs.existsSync(seatedPath);
  const hasBiltRaw = fs.existsSync(biltPath);
  const hasBlackbirdRaw = fs.existsSync(blackbirdPath);

  const inkindRaw = hasInkindRaw ? JSON.parse(fs.readFileSync(inkindPath, 'utf8')) : { locations: [], brands: [], tags: [] };
  const seatedRaw = hasSeatedRaw ? JSON.parse(fs.readFileSync(seatedPath, 'utf8')) : [];
  const biltRaw = hasBiltRaw ? JSON.parse(fs.readFileSync(biltPath, 'utf8')) : [];
  const blackbirdRaw = hasBlackbirdRaw ? JSON.parse(fs.readFileSync(blackbirdPath, 'utf8')) : [];

  const brandsMap = new Map((inkindRaw.brands || []).map(b => [b.slug, b]));
  const tagsMap = new Map((inkindRaw.tags || []).map(t => [t.id, t.name]));

  // 1. Initial curated venues
  const existingVenues = loadCuratedVenues(curatedPath);
  const curatedBiltIds = new Set(existingVenues.filter(v => v.bilt?.available).map(v => v.id));
  const curatedBiltNormNames = new Set(existingVenues.filter(v => v.bilt?.available).map(v => normalizeName(v.name)));

  function normalizeBiltProvenance(venue) {
    if (!venue.bilt?.available) return;
    const isCurated = curatedBiltIds.has(venue.id) || curatedBiltNormNames.has(normalizeName(venue.name));
    if (isCurated) {
      venue.bilt = {
        ...venue.bilt,
        source: venue.bilt.source || 'curated',
        verified: venue.bilt.verified ?? true,
      };
    } else {
      venue.bilt = {
        ...venue.bilt,
        source: venue.bilt.source || 'rewards-network-proxy',
        verified: venue.bilt.verified === true ? true : false,
      };
    }
  }

  if (!hasInkindRaw && !hasSeatedRaw && !hasBiltRaw && !hasBlackbirdRaw && previousVenues.length > 0) {
    const backfilled = previousVenues.map((prev) => {
      const clone = { ...prev, ...(prev.bilt ? { bilt: { ...prev.bilt } } : {}), ...(Array.isArray(prev.tags) ? { tags: [...prev.tags] } : {}) };
      if (clone.bilt?.available) {
        normalizeBiltProvenance(clone);
      }
      normalizeVenueLocation(clone);
      return clone;
    });
    fs.writeFileSync(jsonOutputPath, JSON.stringify(backfilled, null, 2), 'utf8');
    console.log(`Backfilled provenance and location fields in place across ${backfilled.length} venues to ${jsonOutputPath}`);
    return;
  }

const seenIds = new Set();
const finalVenues = [];
const venuesByNormName = new Map();

for (const v of existingVenues) {
  if (v.bilt?.available) {
    v.bilt = {
      ...v.bilt,
      source: v.bilt.source || 'curated',
      verified: v.bilt.verified ?? true,
    };
  }
  seenIds.add(v.id);
  const norm = normalizeName(v.name);
  venuesByNormName.set(norm, v);
  finalVenues.push(v);
}

function copyMissingPrograms(target, source) {
  for (const key of ['inKind', 'seated', 'bilt', 'blackbird']) {
    if (!target[key] && source[key]) {
      target[key] = key === 'bilt' ? { ...source[key] } : source[key];
    }
  }
  normalizeBiltProvenance(target);
}
// 2. inKind (1,306 venues) — fall back to existing catalog inKind entries if raw dump is absent
if (!hasInkindRaw && previousVenues.length > 0) {
  let preservedInKind = 0;
  for (const prev of previousVenues) {
    if (!prev.inKind?.available) continue;
    const norm = normalizeName(prev.name);
    const match = venuesByNormName.get(norm);
    if (match) {
      copyMissingPrograms(match, prev);
      continue;
    }
    const clone = prev.bilt ? { ...prev, bilt: normalizePreservedBilt(prev.bilt) } : { ...prev };
    seenIds.add(clone.id);
    finalVenues.push(clone);
    venuesByNormName.set(norm, clone);
    preservedInKind++;
  }
  console.log(`Preserved ${preservedInKind} inKind venues from existing catalog (raw dump absent).`);
}
const nycInKind = (inkindRaw.locations || []).filter(loc => {
  if (!loc.address) return false;
  const isNY = loc.address.state_code === 'NY';
  const lat = loc.address.latitude;
  const lng = loc.address.longitude;
  const inNYC = lat >= 40.50 && lat <= 40.95 && lng >= -74.25 && lng <= -73.65;
  return isNY && inNYC && loc.status === 'active';
});

console.log(`Processing ${nycInKind.length} inKind NYC locations...`);

for (const loc of nycInKind) {
  const brand = brandsMap.get(loc.brand_slug);
  let cleanName = loc.name || (brand ? brand.name : 'NYC Dining');
  cleanName = cleanName.replace(/\s*-\s*(New York|NYC|Manhattan|Brooklyn)\s*$/i, '').trim();

  const norm = normalizeName(cleanName);
  const brandNorm = brand ? normalizeName(brand.name) : '';

  const match = venuesByNormName.get(norm) || (brandNorm ? venuesByNormName.get(brandNorm) : null);
  const bonusRate = (loc.pbs && loc.pbs[0]) ? Math.round(loc.pbs[0] * 100) : 20;

  if (match) {
    if (!match.inKind) {
      match.inKind = {
        available: true,
        bonusPercentage: bonusRate,
        tierNote: `${bonusRate}% bonus credit on food and beverage via inKind House Account`,
      };
    }
    if (loc.rating && !match.rating) match.rating = loc.rating;
    if (loc.review_count && !match.reviewCount) match.reviewCount = loc.review_count;
    continue;
  }

  let baseId = cleanName.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
  if (!baseId) baseId = `inkind-${loc.id}`;
  let uniqueId = baseId;
  let counter = 1;
  while (seenIds.has(uniqueId)) {
    uniqueId = `${baseId}-${counter++}`;
  }
  seenIds.add(uniqueId);

  const lat = loc.address.latitude;
  const lng = loc.address.longitude;
  const state = inferStateCode(loc.address.state_code, loc.address.zip_code);
  const address = `${loc.address.street}, ${loc.address.city}, ${state} ${loc.address.zip_code || ''}`.trim();
  const neighborhood = getNeighborhood(lat, lng, `${loc.address.city || ''}, ${state} ${loc.address.zip_code || ''}`);
  const brandTagsText = (brand && brand.tags ? brand.tags.map(t => tagsMap.get(t.id)).join(' ') : '');
  const cuisine = getCuisine(brandTagsText, cleanName);
  const priceRange = getPriceRange(brand ? brand.check_average : 'mid');

  const tags = [];
  if (brand && brand.tags) {
    brand.tags.slice(0, 3).forEach(t => {
      const name = tagsMap.get(t.id);
      if (name && !tags.includes(name)) tags.push(name);
    });
  }
  if (!tags.includes(neighborhood)) tags.push(neighborhood);

  const newV = {
    id: uniqueId,
    name: cleanName,
    neighborhood,
    address,
    lat,
    lng,
    cuisine,
    priceRange,
    description: `${cleanName} in ${neighborhood} offering signature ${cuisine} fare. Rated ${loc.rating || 4.5}★.`,
    hours: [{ days: [0, 1, 2, 3, 4, 5, 6], openHour: 11.5, closeHour: 23.0 }],
    inKind: {
      available: true,
      bonusPercentage: bonusRate,
      tierNote: `${bonusRate}% bonus credit on food and beverage via inKind House Account`,
    },
    tags,
    rating: loc.rating || undefined,
    reviewCount: loc.review_count || undefined,
    mapsUrl: `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(cleanName + ' ' + address)}`,
  };

  finalVenues.push(newV);
  venuesByNormName.set(norm, newV);
}

// 3. Seated (804 venues) — fall back to existing catalog Seated entries if raw dump is absent
if (!hasSeatedRaw && previousVenues.length > 0) {
  let preservedSeated = 0;
  for (const prev of previousVenues) {
    if (!prev.seated?.available) continue;
    const norm = normalizeName(prev.name);
    const match = venuesByNormName.get(norm);
    if (match) {
      copyMissingPrograms(match, prev);
      continue;
    }
    const clone = { ...prev, ...(prev.bilt ? { bilt: { ...prev.bilt } } : {}) };
    normalizeBiltProvenance(clone);
    seenIds.add(clone.id);
    finalVenues.push(clone);
    venuesByNormName.set(norm, clone);
    preservedSeated++;
  }
  console.log(`Preserved ${preservedSeated} Seated venues from existing catalog (raw dump absent).`);
}
console.log(`Processing ${seatedRaw.length} Seated NYC locations...`);
let seatedMerged = 0;
let seatedAdded = 0;

for (const s of seatedRaw) {
  const cleanName = (s.name || '').trim();
  const norm = normalizeName(cleanName);
  const match = venuesByNormName.get(norm);

  const baseRate = Math.round(s.baseReward || s.maxReward || 15);
  const maxRate = Math.max(baseRate, Math.round(s.maxReward || s.baseReward || baseRate));
  const rateLabel = maxRate > baseRate ? `${baseRate}% to ${maxRate}%` : `${baseRate}%`;
  const seatedReward = {
    available: true,
    rewardPercentage: baseRate,
    baseRewardPercentage: baseRate,
    maxRewardPercentage: maxRate,
    activationRequired: true,
    bookingRequired: false,
    notes: `${rateLabel} back via Seated (activate monthly with linked card)`,
  };

  const validBookingUrl = validateHttpUrl(s.primaryBookingProvider?.url);

  if (match) {
    match.seated = seatedReward;
    if (s.placesRating && !match.rating) match.rating = s.placesRating;
    if (s.placesReviewCount && !match.reviewCount) match.reviewCount = s.placesReviewCount;
    if (validBookingUrl && !match.bookingUrl) match.bookingUrl = validBookingUrl;
    seatedMerged++;
    continue;
  }

  let baseId = cleanName.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
  if (!baseId) baseId = `seated-${s.id}`;
  let uniqueId = baseId;
  let counter = 1;
  while (seenIds.has(uniqueId)) {
    uniqueId = `${baseId}-${counter++}`;
  }
  seenIds.add(uniqueId);

  const lat = s.latitude;
  const lng = s.longitude;
  const address = s.address || 'New York, NY';
  const neighborhood = getNeighborhood(lat, lng, address);
  const cuisine = getCuisine((s.primaryCuisine?.name || '') + ' ' + (s.tags ? s.tags.map(t => t.name).join(' ') : ''), cleanName);
  const priceRange = getPriceRange(s.priceRating);

  const tags = (s.tags || []).slice(0, 3).map(t => t.name);
  if (!tags.includes(neighborhood)) tags.push(neighborhood);

  const newV = {
    id: uniqueId,
    name: cleanName,
    neighborhood,
    address,
    lat,
    lng,
    cuisine,
    priceRange,
    description: s.thoughts ? s.thoughts.replace(/[\r\n]+/g, ' ').slice(0, 150) + '...' : `${cleanName} in ${neighborhood} offering ${cuisine} dining. Rated ${s.placesRating || 4.4}★.`,
    hours: [{ days: [0, 1, 2, 3, 4, 5, 6], openHour: 12.0, closeHour: 23.0 }],
    seated: seatedReward,
    tags,
    rating: s.placesRating || s.yelpRating || undefined,
    reviewCount: s.placesReviewCount || s.yelpReviewCount || undefined,
    mapsUrl: `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(cleanName + ' ' + address)}`,
    bookingUrl: validBookingUrl,
  };

  finalVenues.push(newV);
  venuesByNormName.set(norm, newV);
  seatedAdded++;
}

// 4. Bilt Rewards (2,000 venues) — fall back to existing catalog Bilt entries if raw dump is absent
if (!hasBiltRaw && previousVenues.length > 0) {
  let preservedBilt = 0;
  for (const prev of previousVenues) {
    if (!prev.bilt?.available) continue;
    const norm = normalizeName(prev.name);
    const match = venuesByNormName.get(norm);
    if (match) {
      copyMissingPrograms(match, prev);
      continue;
    }
    const clone = { ...prev, bilt: { ...prev.bilt } };
    normalizeBiltProvenance(clone);
    seenIds.add(clone.id);
    finalVenues.push(clone);
    venuesByNormName.set(norm, clone);
    preservedBilt++;
  }
  console.log(`Preserved ${preservedBilt} Bilt venues from existing catalog (raw dump absent).`);
}
console.log(`Processing ${biltRaw.length} Bilt Rewards NYC locations...`);
let biltMerged = 0;
let biltAdded = 0;

for (const b of biltRaw) {
  const cleanName = (b.name || '').trim();
  const norm = normalizeName(cleanName);
  const match = venuesByNormName.get(norm);

  const maxBenefit = (b.benefits || []).reduce((max, item) => {
    const val = parseInt(item.value, 10);
    return !isNaN(val) && val > max ? val : max;
  }, 3);

  const biltReward = {
    available: true,
    baseMultiplier: maxBenefit,
    isNeighborhoodPartner: true,
    source: 'rewards-network-proxy',
    verified: false,
  };

  if (match) {
    if (!match.bilt || match.bilt.verified !== true) {
      match.bilt = biltReward;
    }
    if (b.details?.rating?.overallRating && !match.rating) match.rating = b.details.rating.overallRating;
    if (b.details?.rating?.numberOfRatings && !match.reviewCount) match.reviewCount = b.details.rating.numberOfRatings;
    biltMerged++;
    continue;
  }

  const loc = b.location || {};
  const lat = loc.latitude;
  const lng = loc.longitude;
  if (!lat || !lng) continue;

  let baseId = cleanName.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
  if (!baseId) baseId = `bilt-${b.id}`;
  let uniqueId = baseId;
  let counter = 1;
  while (seenIds.has(uniqueId)) {
    uniqueId = `${baseId}-${counter++}`;
  }
  seenIds.add(uniqueId);

  const addrObj = loc.address || {};
  const state = inferStateCode(addrObj.state, addrObj.zip);
  const address = `${addrObj.address1 || ''}, ${addrObj.city || 'New York'}, ${state} ${addrObj.zip || ''}`.trim();
  const neighborhood = getNeighborhood(lat, lng, address);
  const cuisinesList = b.details?.cuisines || [];
  const cuisine = getCuisine(cuisinesList.join(' '), cleanName);
  const priceRange = getPriceRange(b.details?.priceRange);

  const tags = [...cuisinesList.slice(0, 2)];
  if (!tags.includes(neighborhood)) tags.push(neighborhood);

  const newV = {
    id: uniqueId,
    name: cleanName,
    neighborhood,
    address,
    lat,
    lng,
    cuisine,
    priceRange,
    description: `${cleanName} in ${neighborhood} offering ${cuisine} cuisine. Listed via Rewards Network (~${maxBenefit}x Bilt points if enrolled; confirm in Bilt app).`,
    hours: [{ days: [0, 1, 2, 3, 4, 5, 6], openHour: 11.0, closeHour: 23.0 }],
    bilt: biltReward,
    tags,
    rating: b.details?.rating?.overallRating || undefined,
    reviewCount: b.details?.rating?.numberOfRatings || undefined,
    mapsUrl: `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(cleanName + ' ' + address)}`,
  };

  finalVenues.push(newV);
  venuesByNormName.set(norm, newV);
  biltAdded++;
}

// 5. Blackbird (152 harvested venues) — fall back to existing catalog Blackbird entries if raw dump is absent
if (!hasBlackbirdRaw && previousVenues.length > 0) {
  let preservedBlackbird = 0;
  for (const prev of previousVenues) {
    if (!prev.blackbird?.available) continue;
    const norm = normalizeName(prev.name);
    const match = venuesByNormName.get(norm);
    if (match) {
      copyMissingPrograms(match, prev);
      continue;
    }
    const clone = prev.bilt ? { ...prev, bilt: normalizePreservedBilt(prev.bilt) } : { ...prev };
    if (clone.lat === 40.7580 && clone.lng === -73.9855) {
      clone.coordinatesApproximate = true;
    }
    seenIds.add(clone.id);
    finalVenues.push(clone);
    venuesByNormName.set(norm, clone);
    preservedBlackbird++;
  }
  console.log(`Preserved ${preservedBlackbird} Blackbird venues from existing catalog (raw dump absent).`);
}
console.log(`Processing ${blackbirdRaw.length} Blackbird NYC locations...`);
let blackbirdMerged = 0;
let blackbirdAdded = 0;

for (const bb of blackbirdRaw) {
  const cleanName = (bb.name || '').trim();
  const norm = normalizeName(cleanName);
  const match = venuesByNormName.get(norm);

  const bbReward = {
    available: true,
    flyEarn: 200,
    perkTitle: '200 $FLY per visit + Tier Rewards',
    hasResyHook: true,
  };

  if (match) {
    match.blackbird = bbReward;
    blackbirdMerged++;
    continue;
  }

  let baseId = cleanName.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
  if (!baseId) baseId = `bb-${finalVenues.length}`;
  let uniqueId = baseId;
  let counter = 1;
  while (seenIds.has(uniqueId)) {
    uniqueId = `${baseId}-${counter++}`;
  }
  seenIds.add(uniqueId);

  // Blackbird sends free-text names (no coordinates); normalize known aliases and flag approximate location.
  const neighborhood = normalizeNeighborhoodLabel(bb.neighborhood);
  const address = formatBlackbirdAddress(neighborhood);
  const cuisine = getCuisine(bb.cuisine || '', cleanName);
  const priceRange = getPriceRange(bb.price);

  const newV = {
    id: uniqueId,
    name: cleanName,
    neighborhood,
    address,
    lat: PLACEHOLDER_LAT, // Default midtown coords for map clustering if exact coords not in UI dump
    lng: PLACEHOLDER_LNG,
    approximateLocation: true,
    coordinatesApproximate: true,
    cuisine,
    priceRange,
    description: `${cleanName} in ${neighborhood}. Pay or check in via Blackbird for 200 $FLY points and exclusive loyalty perks.`,
    hours: [{ days: [0, 1, 2, 3, 4, 5, 6], openHour: 11.0, closeHour: 23.0 }],
    blackbird: bbReward,
    tags: [neighborhood, cuisine, '10X Club'].filter(Boolean),
    mapsUrl: buildMapsSearchUrl(cleanName, address),
  };

  finalVenues.push(newV);
  venuesByNormName.set(norm, newV);
  blackbirdAdded++;
}

// 6. Resy Rewards (Amex): no public venue list, so the launch venues are kept here and survive
// the weekly refresh. Source: blog.resy.com/newsroom/introducing-resy-rewards (2026-11-17).
// Coordinates from OpenStreetMap Nominatim.
const RESY_REWARDS_SOURCE = 'amex-news-2026-11-17';
const resyRewardsVenues = [
  { name: 'Le Pavillon', neighborhood: 'Midtown', address: 'One Vanderbilt Ave, New York, NY 10017', lat: 40.7530, lng: -73.9785, cuisine: 'French' },
  { name: 'Carne Mare', neighborhood: 'Tribeca & FiDi', address: '89 South St (Pier 17), New York, NY 10038', lat: 40.7052, lng: -74.0025, cuisine: 'Italian' },
  { name: 'Le Crocodile', neighborhood: 'Williamsburg', address: '80 Wythe Ave, Brooklyn, NY 11249', lat: 40.7219, lng: -73.9581, cuisine: 'French' },
  { name: 'Hearth', neighborhood: 'East Village', address: '403 E 12th St, New York, NY 10009', lat: 40.7300, lng: -73.9832, cuisine: 'Italian' },
  { name: 'Kiko', neighborhood: 'SoHo', address: '307 Spring St, New York, NY 10013', lat: 40.7261, lng: -74.0085, cuisine: 'Japanese' },
  { name: 'OPTO', neighborhood: 'Flatiron', address: '35 W 20th St, New York, NY 10011', lat: 40.7407, lng: -73.9929, cuisine: 'Mediterranean' },
];
for (const rr of resyRewardsVenues) {
  const resyRewards = { available: true, bonusMultiplier: 4, source: RESY_REWARDS_SOURCE };
  const mapsUrl = `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(rr.name + ' ' + rr.address)}`;
  const match = venuesByNormName.get(normalizeName(rr.name));
  if (match) {
    Object.assign(match, { address: rr.address, lat: rr.lat, lng: rr.lng, mapsUrl, resyRewards });
    delete match.approximateLocation;
    delete match.coordinatesApproximate;
    continue;
  }
  let id = rr.name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
  while (seenIds.has(id)) id = `${id}-rr`;
  seenIds.add(id);
  const v = {
    id,
    name: rr.name,
    neighborhood: rr.neighborhood,
    address: rr.address,
    lat: rr.lat,
    lng: rr.lng,
    cuisine: rr.cuisine,
    priceRange: '$$$$',
    description: `${rr.name} in ${rr.neighborhood}. Book through the Rewards tab in the Resy iOS app and pay with an enrolled Amex card for 4 extra Membership Rewards points per dollar.`,
    hours: [{ days: [0, 1, 2, 3, 4, 5, 6], openHour: 17.0, closeHour: 22.0 }],
    resyRewards,
    tags: [rr.neighborhood, rr.cuisine, 'Resy Rewards'],
    mapsUrl,
  };
  finalVenues.push(v);
  venuesByNormName.set(normalizeName(rr.name), v);
}

// 7. Neighborhoods come from the city's 2020 Neighborhood Tabulation Area polygons
// (data/geo). Every venue with real coordinates is re-derived, curated ones included.
// Blackbird venues carry placeholder Midtown coordinates, so they keep their named chip.
const PLACEHOLDER = (v) =>
  v.approximateLocation === true ||
  v.coordinatesApproximate === true ||
  (v.lat === PLACEHOLDER_LAT && v.lng === PLACEHOLDER_LNG);
const unplaced = [];
let outsideNyc = 0;
const boroughConflicts = [];
for (const v of finalVenues) {
  if (PLACEHOLDER(v)) continue;
  const chip = getNeighborhood(v.lat, v.lng, v.address);
  if (chip !== v.neighborhood) {
    if (Array.isArray(v.tags)) v.tags = v.tags.map((t) => (t === v.neighborhood ? chip : t));
    v.neighborhood = chip;
  }
  if (chip === UNKNOWN) unplaced.push(v);
  if (chip === OUTSIDE) outsideNyc++;
  // Sources write "New York City, NY" for every borough, so the ZIP decides: 100xx-102xx is Manhattan.
  const zip = zipOf(v.address);
  const saysManhattan = !!zip && zip >= '10001' && zip <= '10299';
  const boro = getBorough(v.lat, v.lng);
  if (saysManhattan && boro && boro !== 'Manhattan') boroughConflicts.push(`${v.id} | ${v.address} | ${v.lat},${v.lng} -> ${boro}`);
}
console.log(`\nNeighborhoods: ${outsideNyc} venues outside the five boroughs ("${OUTSIDE}"), ${unplaced.length} unplaced ("${UNKNOWN}")`);
for (const v of unplaced.slice(0, 30)) console.log(`  unplaced: ${v.id} | ${v.address} | ${v.lat},${v.lng}`);
if (boroughConflicts.length) {
  console.log(`\nBorough conflicts (address says Manhattan, coordinates say another borough): ${boroughConflicts.length}`);
  for (const line of boroughConflicts) console.log(`  ${line}`);
  if (process.env.ALLOW_BOROUGH_CONFLICTS !== '1') {
    console.error('Refusing to write venues.json with borough conflicts. Fix the coordinates or set ALLOW_BOROUGH_CONFLICTS=1 after review.');
    process.exit(1);
  }
}

// Changes against the catalog being replaced.
const prevById = new Map(previousVenues.map((v) => [v.id, v]));
const changed = [];
for (const v of finalVenues) {
  const p = prevById.get(v.id);
  if (!p) continue;
  const fields = [];
  if (p.neighborhood !== v.neighborhood) fields.push(`neighborhood ${p.neighborhood} -> ${v.neighborhood}`);
  if (p.cuisine !== v.cuisine) fields.push(`cuisine ${p.cuisine} -> ${v.cuisine}`);
  if (fields.length) changed.push({ v, fields, hood: p.neighborhood !== v.neighborhood, cui: p.cuisine !== v.cuisine });
}
console.log(`\nChanged vs current venues.json: ${changed.filter((c) => c.hood).length} neighborhood, ${changed.filter((c) => c.cui).length} cuisine`);
const step = Math.max(1, Math.floor(changed.length / 20));
for (let i = 0; i < changed.length && i / step < 20; i += step) console.log(`  ${changed[i].v.name}: ${changed[i].fields.join('; ')}`);

console.log(`\n=== CATALOG SUMMARY ===`);
console.log(`Total Venues in Directory: ${finalVenues.length}`);
console.log(`inKind Active: ${finalVenues.filter(v => v.inKind?.available).length}`);
console.log(`Seated Active: ${finalVenues.filter(v => v.seated?.available).length}`);
console.log(`Bilt Active: ${finalVenues.filter(v => v.bilt?.available).length}`);
console.log(`Blackbird Active: ${finalVenues.filter(v => v.blackbird?.available).length}`);
console.log(`Resy Rewards Active: ${finalVenues.filter(v => v.resyRewards?.available).length}`);

const multiPlatform = finalVenues.filter(v => {
  const count = (v.inKind ? 1 : 0) + (v.seated ? 1 : 0) + (v.bilt ? 1 : 0) + (v.blackbird ? 1 : 0);
  return count >= 2;
});
console.log(`Multi-Platform Arbitrage Spots: ${multiPlatform.length}`);

for (const v of finalVenues) {
  normalizeBiltProvenance(v);
  normalizeVenueLocation(v);
}

// Write final combined venues.json
fs.writeFileSync(jsonOutputPath, JSON.stringify(finalVenues, null, 2), 'utf8');
console.log(`Wrote ${finalVenues.length} venues to ${jsonOutputPath}`);
}

if (typeof require !== 'undefined' && typeof module !== 'undefined' && require.main === module) {
  generateCatalog();
}

module.exports = {
  loadCuratedVenues,
  parseCuratedVenuesSource,
  normalizePreservedBilt,
  copyMissingPrograms,
  generateCatalog,
  inferStateCode,
  repairAddressState,
  formatBlackbirdAddress,
  buildMapsSearchUrl,
  normalizeVenueLocation,
};
