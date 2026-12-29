// Shared boilerplate for catalog fetch, generation, and geocoding scripts.
const path = require('path');
const { normalizeVenueName } = require('../src/utils/sharedHelpers.cjs');

const FETCH_TIMEOUT_MS = 15000;

function getRawDir(env = process.env) {
  return env.DINING_RAW_DIR || path.resolve(__dirname, '../../dining-rewards-re');
}
async function fetchJson(url, { headers, fetchImpl = fetch, timeoutMs = FETCH_TIMEOUT_MS, label = 'API' } = {}) {
  const init = { signal: AbortSignal.timeout(timeoutMs) };
  if (headers) init.headers = headers;
  const res = await fetchImpl(url, init);
  if (!res.ok) {
    throw new Error(`${label} request failed (HTTP ${res.status})`);
  }
  return res.json();
}
function createUniqueSlug(name, fallbackId, seenIds) {
  const baseId = (name || '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || fallbackId;
  let uniqueId = baseId;
  let counter = 1;
  while (seenIds.has(uniqueId)) uniqueId = `${baseId}-${counter++}`;
  seenIds.add(uniqueId);
  return uniqueId;
}
function normalizePreservedBilt(bilt) {
  if (!bilt || typeof bilt !== 'object') return bilt;
  const verified = bilt.verified === true;
  const source = bilt.source || (verified ? 'curated' : 'rewards-network-proxy');
  return { ...bilt, source, verified };
}
function copyMissingPrograms(target, source) {
  for (const key of ['inKind', 'seated', 'bilt', 'blackbird']) {
    if (!target[key] && source[key]) {
      target[key] = key === 'bilt' ? normalizePreservedBilt(source[key]) : source[key];
    }
  }
}
function preserveFallbackVenues(previousVenues, programKey, seenIds, finalVenues, venuesByNormName, hooks = {}) {
  let preserved = 0;
  for (const prev of previousVenues) {
    if (!prev[programKey]?.available) continue;
    const norm = normalizeVenueName(prev.name);
    const match = venuesByNormName.get(norm);
    if (match) {
      if (hooks.onMatch) hooks.onMatch(match, prev);
      else copyMissingPrograms(match, prev);
      continue;
    }
    const clone = hooks.cloneVenue
      ? hooks.cloneVenue(prev)
      : (prev.bilt ? { ...prev, bilt: normalizePreservedBilt(prev.bilt) } : { ...prev });
    seenIds.add(clone.id);
    finalVenues.push(clone);
    venuesByNormName.set(norm, clone);
    preserved++;
  }
  return preserved;
}
function buildGoogleMapsSearchUrl(query) {
  return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(query)}`;
}
module.exports = { FETCH_TIMEOUT_MS, getRawDir, fetchJson, createUniqueSlug, normalizePreservedBilt, copyMissingPrograms, preserveFallbackVenues, buildGoogleMapsSearchUrl };
