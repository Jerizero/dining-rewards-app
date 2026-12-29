// Catalog dates that tell the truth (JER-1281).
//
// src/data/catalog-meta.json holds two dates and a fingerprint:
//   termsChangedAt  the last day a refresh found different reward terms (or a different venue list)
//   checkedAt       the last day a refresh fetched the live sources and finished cleanly
//   termsSha256     fingerprint of the reward terms in venues.json as of termsChangedAt
// Only this script writes it. A refresh that finds the same terms moves checkedAt only.
// A refresh that fails never gets here (scripts/refresh_all.sh runs with `set -e`).
//
// Usage: node scripts/catalog_meta.mjs [YYYY-MM-DD]   (default: today in New York)
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const REWARD_FIELDS = ['bilt', 'seated', 'inKind', 'blackbird', 'resyRewards'];
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

function stableStringify(value) {
  if (Array.isArray(value)) return `[${value.map(stableStringify).join(',')}]`;
  if (value && typeof value === 'object') {
    const keys = Object.keys(value).filter((k) => value[k] !== undefined).sort();
    return `{${keys.map((k) => `${JSON.stringify(k)}:${stableStringify(value[k])}`).join(',')}}`;
  }
  return JSON.stringify(value === undefined ? null : value);
}

/** Fingerprint of the reward terms only, so a neighborhood or review-count change doesn't count. */
export function rewardTermsHash(venues) {
  if (!Array.isArray(venues) || venues.length === 0) {
    throw new Error('catalog is empty or unreadable; refusing to stamp a date on it');
  }
  const terms = venues
    .map((v) => {
      const row = { id: v.id };
      for (const f of REWARD_FIELDS) row[f] = v[f] ?? null;
      return row;
    })
    .sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  return crypto.createHash('sha256').update(stableStringify(terms)).digest('hex');
}

export function stampCatalogMeta(prev, venues, today) {
  if (!DATE_RE.test(today || '')) throw new Error(`bad check date: ${today}`);
  if (prev && prev.checkedAt && today < prev.checkedAt) {
    throw new Error(`check date ${today} is before the last check ${prev.checkedAt}`);
  }
  const termsSha256 = rewardTermsHash(venues);
  if (prev && prev.termsSha256 === termsSha256) {
    return { termsChangedAt: prev.termsChangedAt, checkedAt: today, termsSha256 };
  }
  return { termsChangedAt: today, checkedAt: today, termsSha256 };
}

function newYorkToday() {
  return new Date().toLocaleDateString('en-CA', { timeZone: 'America/New_York' });
}

// Run as a CLI only when invoked directly (tests bundle this file and must not trigger a write).
if (path.basename(process.argv[1] || '') === 'catalog_meta.mjs') {
  const dataDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../src/data');
  const metaPath = path.join(dataDir, 'catalog-meta.json');
  const venues = JSON.parse(fs.readFileSync(path.join(dataDir, 'venues.json'), 'utf8'));
  const prev = JSON.parse(fs.readFileSync(metaPath, 'utf8'));
  const next = stampCatalogMeta(prev, venues, process.argv[2] || newYorkToday());
  fs.writeFileSync(metaPath, `${JSON.stringify(next, null, 2)}\n`, 'utf8');
  const changed = next.termsChangedAt !== prev.termsChangedAt || next.termsSha256 !== prev.termsSha256;
  console.log(
    changed
      ? `[catalog-meta] reward terms changed; termsChangedAt and checkedAt = ${next.checkedAt}`
      : `[catalog-meta] no reward-term changes; checkedAt = ${next.checkedAt}, terms unchanged since ${next.termsChangedAt}`
  );
}
