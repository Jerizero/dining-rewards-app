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

const DUPLICATE_RADIUS_MILES = 300 / 1609.34;
const CENTROID_RADIUS_MILES = 2;

function calculateDistanceMiles(lat1, lon1, lat2, lon2) {
  const R = 3958.8; // miles
  const dLat = ((lat2 - lat1) * Math.PI) / 180;
  const dLon = ((lon2 - lon1) * Math.PI) / 180;
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos((lat1 * Math.PI) / 180) *
      Math.cos((lat2 * Math.PI) / 180) *
      Math.sin(dLon / 2) *
      Math.sin(dLon / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return R * c;
}

function hasStreetAddress(v) {
  return /^\d+\s/.test((v.address || '').trim());
}

function programCount(v) {
  return [v.inKind, v.seated, v.bilt, v.blackbird, v.resyRewards].filter((p) => p?.available).length;
}

function mergeProgram(winnerVal, loserVal) {
  if (winnerVal?.available) return winnerVal;
  if (loserVal?.available) return loserVal;
  return winnerVal;
}

function mergeVenues(winner, loser) {
  const merged = { ...winner };

  const inKind = mergeProgram(winner.inKind, loser.inKind);
  if (inKind !== undefined) merged.inKind = inKind;

  const seated = mergeProgram(winner.seated, loser.seated);
  if (seated !== undefined) merged.seated = seated;

  const bilt = mergeProgram(winner.bilt, loser.bilt);
  if (bilt !== undefined) merged.bilt = bilt;

  const blackbird = mergeProgram(winner.blackbird, loser.blackbird);
  if (blackbird !== undefined) merged.blackbird = blackbird;

  const resyRewards = mergeProgram(winner.resyRewards, loser.resyRewards);
  if (resyRewards !== undefined) merged.resyRewards = resyRewards;

  if (!merged.bookingUrl && loser.bookingUrl) {
    merged.bookingUrl = loser.bookingUrl;
  }
  if (merged.rating === undefined && loser.rating !== undefined) {
    merged.rating = loser.rating;
  }
  if (merged.reviewCount === undefined && loser.reviewCount !== undefined) {
    merged.reviewCount = loser.reviewCount;
  }
  if (winner.tags || loser.tags) {
    merged.tags = Array.from(new Set([...(winner.tags ?? []), ...(loser.tags ?? [])]));
  }

  return merged;
}

function richerVenue(a, b) {
  const street = Number(hasStreetAddress(b)) - Number(hasStreetAddress(a));
  if (street !== 0) return street > 0 ? b : a;
  const programs = programCount(b) - programCount(a);
  if (programs !== 0) return programs > 0 ? b : a;
  return (b.description || '').length > (a.description || '').length ? b : a;
}

function dedupeVenues(venues) {
  const kept = [];
  const dropped = [];
  const byNormalizedName = new Map();

  for (const v of venues) {
    const norm = normalizeName(v.name);
    const bucket = byNormalizedName.get(norm);
    const vHasStreet = hasStreetAddress(v);

    let twinIndex = -1;
    if (bucket) {
      for (const idx of bucket) {
        const k = kept[idx];
        const miles = calculateDistanceMiles(k.lat, k.lng, v.lat, v.lng);
        if (
          miles <= DUPLICATE_RADIUS_MILES ||
          ((!hasStreetAddress(k) || !vHasStreet) && miles <= CENTROID_RADIUS_MILES)
        ) {
          twinIndex = idx;
          break;
        }
      }
    }

    if (twinIndex === -1) {
      const nextIndex = kept.length;
      kept.push(v);
      if (bucket) {
        bucket.push(nextIndex);
      } else {
        byNormalizedName.set(norm, [nextIndex]);
      }
      continue;
    }

    const winner = richerVenue(kept[twinIndex], v);
    const loser = winner === kept[twinIndex] ? v : kept[twinIndex];
    kept[twinIndex] = mergeVenues(winner, loser);
    dropped.push({ keptId: winner.id, droppedId: loser.id, name: winner.name });
  }
  return { venues: kept, dropped };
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

function generateCatalog() {
  const rawDir = process.env.DINING_RAW_DIR || path.resolve(__dirname, '../../dining-rewards-re');
  const inkindPath = path.join(rawDir, 'inkind/all_locations.json');
  const seatedPath = path.join(rawDir, 'seated/all_seated_nyc.json');
  const biltPath = path.join(rawDir, 'bilt/all_bilt_nyc.json');
  const blackbirdPath = path.join(rawDir, 'blackbird/harvested_blackbird.json');
  const curatedPath = defaultCuratedPath;

  const defaultOutputPath = path.resolve(__dirname, '../src/data/venues.json');
  const jsonOutputPath = process.env.DINING_OUTPUT_PATH || defaultOutputPath;
  const previousVenues = fs.existsSync(defaultOutputPath) ? JSON.parse(fs.readFileSync(defaultOutputPath, 'utf8')) : [];
  const hasInkindRaw = fs.existsSync(inkindPath);
  const hasBlackbirdRaw = fs.existsSync(blackbirdPath);

  const inkindRaw = hasInkindRaw ? JSON.parse(fs.readFileSync(inkindPath, 'utf8')) : { locations: [], brands: [], tags: [] };
  const seatedRaw = fs.existsSync(seatedPath) ? JSON.parse(fs.readFileSync(seatedPath, 'utf8')) : [];
  const biltRaw = fs.existsSync(biltPath) ? JSON.parse(fs.readFileSync(biltPath, 'utf8')) : [];
  const blackbirdRaw = hasBlackbirdRaw ? JSON.parse(fs.readFileSync(blackbirdPath, 'utf8')) : [];

  const brandsMap = new Map((inkindRaw.brands || []).map(b => [b.slug, b]));
  const tagsMap = new Map((inkindRaw.tags || []).map(t => [t.id, t.name]));

  // 1. Initial curated venues
  const existingVenues = loadCuratedVenues(curatedPath);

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
      target[key] = source[key];
    }
  }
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
    const clone = { ...prev };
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
  const address = `${loc.address.street}, ${loc.address.city}, NY ${loc.address.zip_code || ''}`.trim();
  const neighborhood = getNeighborhood(lat, lng, `${loc.address.city || ''}, NY ${loc.address.zip_code || ''}`);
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

// 3. Seated (804 venues)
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

// 4. Bilt Rewards (2,000 venues)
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
  const address = `${addrObj.address1 || ''}, ${addrObj.city || 'New York'}, NY ${addrObj.zip || ''}`.trim();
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
    const clone = { ...prev };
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

  // Blackbird sends free-text names (no coordinates); src/utils/neighborhoods.ts normalizes them.
  const neighborhood = (bb.neighborhood || '').trim() || UNKNOWN;
  const cuisine = getCuisine(bb.cuisine || '', cleanName);
  const priceRange = getPriceRange(bb.price);

  const newV = {
    id: uniqueId,
    name: cleanName,
    neighborhood,
    address: `${cleanName}, ${neighborhood}, New York, NY`,
    lat: 40.7580, // Default midtown coords for map clustering if exact coords not in UI dump
    lng: -73.9855,
    cuisine,
    priceRange,
    description: `${cleanName} in ${neighborhood}. Pay or check in via Blackbird for 200 $FLY points and exclusive loyalty perks.`,
    hours: [{ days: [0, 1, 2, 3, 4, 5, 6], openHour: 11.0, closeHour: 23.0 }],
    blackbird: bbReward,
    tags: [neighborhood, cuisine, '10X Club'].filter(Boolean),
    mapsUrl: `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(cleanName + ' ' + neighborhood + ' New York')}`,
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
const PLACEHOLDER = (v) => v.lat === 40.7580 && v.lng === -73.9855;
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

const { venues: dedupedVenues, dropped: dedupeDrops } = dedupeVenues(finalVenues);

console.log(`\n=== CATALOG SUMMARY ===`);
console.log(`Total Venues in Directory: ${dedupedVenues.length} (dropped ${dedupeDrops.length} duplicates)`);
console.log(`inKind Active: ${dedupedVenues.filter(v => v.inKind?.available).length}`);
console.log(`Seated Active: ${dedupedVenues.filter(v => v.seated?.available).length}`);
console.log(`Bilt Active: ${dedupedVenues.filter(v => v.bilt?.available).length}`);
console.log(`Blackbird Active: ${dedupedVenues.filter(v => v.blackbird?.available).length}`);
console.log(`Resy Rewards Active: ${dedupedVenues.filter(v => v.resyRewards?.available).length}`);

const multiPlatform = dedupedVenues.filter(v => {
  const count = (v.inKind ? 1 : 0) + (v.seated ? 1 : 0) + (v.bilt ? 1 : 0) + (v.blackbird ? 1 : 0);
  return count >= 2;
});
console.log(`Multi-Platform Arbitrage Spots: ${multiPlatform.length}`);

// Write final deduplicated venues.json and dedupe audit log
const dropsOutputPath =
  process.env.DINING_DEDUPE_DROPS_PATH ||
  path.join(path.dirname(jsonOutputPath), 'venue-dedupe-drops.json');
fs.writeFileSync(jsonOutputPath, JSON.stringify(dedupedVenues, null, 2), 'utf8');
fs.writeFileSync(dropsOutputPath, JSON.stringify(dedupeDrops, null, 2) + '\n', 'utf8');
console.log(`Wrote ${dedupedVenues.length} venues to ${jsonOutputPath}`);
console.log(`Wrote ${dedupeDrops.length} dedupe drops to ${dropsOutputPath}`);
}

if (typeof require !== 'undefined' && typeof module !== 'undefined' && require.main === module) {
  generateCatalog();
}

module.exports = { loadCuratedVenues, parseCuratedVenuesSource, generateCatalog, dedupeVenues };
