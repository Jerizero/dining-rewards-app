// Shared boilerplate for catalog fetch, generation, and geocoding scripts.
const https = require('https');
const path = require('path');
const { normalizeVenueName } = require('../src/utils/sharedHelpers.cjs');

function getRawDir(env = process.env) {
  return env.DINING_RAW_DIR || path.resolve(__dirname, '../../dining-rewards-re');
}
function fetchJson(url, options) {
  return new Promise((resolve, reject) => {
    const onResponse = (res) => {
      let data = '';
      res.on('data', (chunk) => { data += chunk; });
      res.on('end', () => {
        try { resolve(JSON.parse(data)); } catch (err) { reject(err); }
      });
    };
    (options ? https.get(url, options, onResponse) : https.get(url, onResponse)).on('error', reject);
  });
}
function createUniqueSlug(name, fallbackId, seenIds) {
  const baseId = (name || '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || fallbackId;
  let uniqueId = baseId;
  let counter = 1;
  while (seenIds.has(uniqueId)) uniqueId = `${baseId}-${counter++}`;
  seenIds.add(uniqueId);
  return uniqueId;
}
function copyMissingPrograms(target, source) {
  for (const key of ['inKind', 'seated', 'bilt', 'blackbird']) {
    if (!target[key] && source[key]) target[key] = source[key];
  }
}
function preserveFallbackVenues(previousVenues, programKey, seenIds, finalVenues, venuesByNormName) {
  let preserved = 0;
  for (const prev of previousVenues) {
    if (!prev[programKey]?.available) continue;
    const norm = normalizeVenueName(prev.name);
    const match = venuesByNormName.get(norm);
    if (match) { copyMissingPrograms(match, prev); continue; }
    const clone = { ...prev };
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
module.exports = { getRawDir, fetchJson, createUniqueSlug, copyMissingPrograms, preserveFallbackVenues, buildGoogleMapsSearchUrl };
