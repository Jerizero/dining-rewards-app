const fs = require('fs');
const path = require('path');

const RAW_DIR = process.env.DINING_RAW_DIR || path.resolve(__dirname, '../../dining-rewards-re');
const OUTPUT_FILE = path.join(RAW_DIR, 'bilt/all_bilt_nyc.json');
const PAGE_SIZE = 50;
const FETCH_TIMEOUT_MS = 15000;

async function fetchPage(page, { fetchImpl = fetch, timeoutMs = FETCH_TIMEOUT_MS } = {}) {
  const url = `https://aadvantagedining.com/api/v2/Merchants/Search?location=New%20York%2C%20NY&pageNo=${page}&pageSize=${PAGE_SIZE}`;
  const res = await fetchImpl(url, {
    headers: { 'User-Agent': 'Mozilla/5.0' },
    signal: AbortSignal.timeout(timeoutMs),
  });
  if (!res.ok) {
    throw new Error(`Bilt API request failed (HTTP ${res.status})`);
  }
  return res.json();
}

async function main() {
  console.log('Fetching first page to determine total results...');
  const first = await fetchPage(1);
  const totalPages = first.totalPages;
  const totalResultSize = first.totalResultSize;
  console.log(`Total merchants: ${totalResultSize}, Total pages: ${totalPages}`);

  const allMerchants = [...first.merchants];
  const failedPages = [];

  for (let p = 2; p <= totalPages; p++) {
    process.stdout.write(`Fetching page ${p}/${totalPages}... `);
    try {
      const res = await fetchPage(p);
      allMerchants.push(...(res.merchants || []));
      console.log(`+${res.merchants?.length || 0} (total: ${allMerchants.length})`);
    } catch (err) {
      console.error(`Error page ${p}:`, err.message);
      failedPages.push(p);
    }
    await new Promise(r => setTimeout(r, 150));
  }

  // A partial or empty fetch is not a verified refresh: stop before the raw file or the catalog dates move.
  if (failedPages.length || allMerchants.length === 0) {
    throw new Error(`Bilt fetch incomplete (${allMerchants.length} venues, failed pages: ${failedPages.join(', ') || 'none'}); raw file left as it was`);
  }

  console.log(`\nSuccessfully downloaded ${allMerchants.length} Bilt / Rewards Network venues!`);
  fs.mkdirSync(path.dirname(OUTPUT_FILE), { recursive: true });
  fs.writeFileSync(OUTPUT_FILE, JSON.stringify(allMerchants, null, 2), 'utf8');
  console.log('Saved to:', OUTPUT_FILE);
}

if (typeof require !== 'undefined' && typeof module !== 'undefined' && require.main === module) {
  main().catch((err) => {
    console.error(err);
    process.exit(1);
  });
}

module.exports = { fetchPage, FETCH_TIMEOUT_MS, main };
