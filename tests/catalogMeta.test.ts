import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import venues from '../src/data/venues.json';
import meta from '../src/data/catalog-meta.json';
import { CATALOG_AS_OF, CATALOG_CHANGED_AT, CATALOG_CHECKED_AT } from '../src/data/venues';
import { freshnessState, venueRewardTermsLine } from '../src/utils/freshness';
import { rewardTermsHash, stampCatalogMeta } from '../scripts/catalog_meta.mjs';

const clone = <T>(x: T): T => JSON.parse(JSON.stringify(x));

describe('F1: the catalog date matches the data it describes', () => {
  it("venues.json's reward terms are the ones stamped at termsChangedAt", () => {
    // Editing reward terms without restamping, or restamping without the terms, fails here.
    assert.equal(rewardTermsHash(venues), meta.termsSha256);
  });

  it('dates are well formed, checked is never before changed, and the app reads them', () => {
    assert.match(meta.termsChangedAt, /^\d{4}-\d{2}-\d{2}$/);
    assert.match(meta.checkedAt, /^\d{4}-\d{2}-\d{2}$/);
    assert.ok(meta.checkedAt >= meta.termsChangedAt);
    assert.equal(CATALOG_CHANGED_AT, meta.termsChangedAt);
    assert.equal(CATALOG_CHECKED_AT, meta.checkedAt);
    assert.equal(CATALOG_AS_OF, CATALOG_CHECKED_AT);
  });

  it('nothing hand-edits the date any more', () => {
    assert.doesNotMatch(readFileSync('scripts/refresh_all.sh', 'utf8'), /sed[^\n]*CATALOG/);
    assert.doesNotMatch(readFileSync('src/data/venues.ts', 'utf8'), /CATALOG_AS_OF = '\d/);
  });
});

describe('F2: a refresh that finds the same reward terms leaves termsChangedAt alone', () => {
  const prev = { termsChangedAt: '2026-11-29', checkedAt: '2026-12-06', termsSha256: rewardTermsHash(venues) };

  it('same terms, reordered venues and changed non-reward fields: only checkedAt moves', () => {
    const next = clone(venues).reverse();
    next[0].neighborhood = 'Somewhere else';
    next[1].reviewCount = 9999;
    const out = stampCatalogMeta(prev, next, '2026-12-13');
    assert.deepEqual(out, { ...prev, checkedAt: '2026-12-13' });
  });

  it('a real reward change moves both dates', () => {
    const next = clone(venues);
    const v = next.find((x: { bilt?: { baseMultiplier?: number } }) => x.bilt);
    v.bilt.baseMultiplier = (v.bilt.baseMultiplier ?? 0) + 1;
    const out = stampCatalogMeta(prev, next, '2026-12-13');
    assert.equal(out.termsChangedAt, '2026-12-13');
    assert.equal(out.checkedAt, '2026-12-13');
    assert.notEqual(out.termsSha256, prev.termsSha256);
  });

  it('a venue added or dropped counts as a change', () => {
    const out = stampCatalogMeta(prev, clone(venues).slice(1), '2026-12-13');
    assert.equal(out.termsChangedAt, '2026-12-13');
  });
});

describe('F3: a verified no-change week stays fresh; a failed refresh moves nothing', () => {
  it('the label says "checked, no changes since" and freshness counts from the check', () => {
    const venue = clone(venues).find(
      (x: { bilt?: { available?: boolean; verifiedAt?: string }; inKind?: unknown; seated?: unknown; blackbird?: unknown; resyRewards?: unknown }) =>
        x.bilt?.available && !x.bilt.verifiedAt && !x.inKind && !x.seated && !x.blackbird && !x.resyRewards
    );
    assert.ok(venue, 'a Bilt-only venue with no per-offer date exists');
    const now = new Date('2026-12-20T12:00:00Z');
    const line = venueRewardTermsLine(venue, '2026-12-13', now, '2026-11-29');
    assert.match(line, /^Reward terms checked Dec 13, 2026, no changes since Nov 29, 2026/);
    // 21 days after the last change but 7 after the check: still fresh.
    assert.equal(freshnessState('2026-12-13', now), 'fresh');
    // When the check found changes, the line is unchanged from before.
    assert.match(venueRewardTermsLine(venue, '2026-12-13', now, '2026-12-13'), /^Reward terms as of Dec 13, 2026/);
    assert.match(venueRewardTermsLine(venue, '2026-12-13', now), /^Reward terms as of Dec 13, 2026/);
  });

  it('an empty or unreadable catalog is refused, so no date is written', () => {
    const prev = { termsChangedAt: '2026-11-29', checkedAt: '2026-12-06', termsSha256: 'abc' };
    assert.throws(() => stampCatalogMeta(prev, [], '2026-12-13'), /empty or unreadable/);
    assert.throws(() => stampCatalogMeta(prev, null, '2026-12-13'), /empty or unreadable/);
  });

  it('a bad or backwards check date is refused', () => {
    assert.throws(() => stampCatalogMeta({ ...meta }, venues, 'Dec 13'), /bad check date/);
    assert.throws(() => stampCatalogMeta({ ...meta, checkedAt: '2026-12-13' }, venues, '2026-12-06'), /before the last check/);
  });

  it('the refresh script stamps only after both fetches and the generator, and stops on any failure', () => {
    const sh = readFileSync('scripts/refresh_all.sh', 'utf8');
    assert.match(sh, /^set -euo pipefail$/m);
    const at = (s: string) => sh.indexOf(s);
    assert.ok(at('node scripts/catalog_meta.mjs') > at('node scripts/generate_full_catalog.cjs'));
    assert.ok(at('node scripts/generate_full_catalog.cjs') > at('node scripts/fetch_all_seated.cjs'));
    assert.ok(at('node scripts/fetch_all_seated.cjs') > at('node scripts/fetch_all_bilt.cjs'));
    // Both fetchers exit non-zero on a failed or partial fetch instead of logging and carrying on.
    for (const f of ['scripts/fetch_all_bilt.cjs', 'scripts/fetch_all_seated.cjs']) {
      const src = readFileSync(f, 'utf8');
      assert.match(src, /process\.exit\(1\)/, f);
      assert.doesNotMatch(src, /\.catch\(console\.error\)/, f);
    }
  });
});
