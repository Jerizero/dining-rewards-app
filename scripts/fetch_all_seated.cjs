const fs = require('fs');
const path = require('path');

const rawDir = process.env.DINING_RAW_DIR || path.resolve(__dirname, '../../dining-rewards-re');
const outputPath = path.join(rawDir, 'seated/all_seated_nyc.json');
const FETCH_TIMEOUT_MS = 15000;

async function fetchPage(page, { fetchImpl = fetch, timeoutMs = FETCH_TIMEOUT_MS } = {}) {
  const url = `https://api.seatedapp.io/v1/search/map?city=2&size=50&page=${page}`;
  const res = await fetchImpl(url, {
    signal: AbortSignal.timeout(timeoutMs),
  });
  if (!res.ok) {
    throw new Error(`Seated API request failed (HTTP ${res.status})`);
  }
  return res.json();
}

async function run() {
  console.log('Fetching all 804 Seated NYC restaurants...');
  const allRestaurants = [];
  let page = 1;
  let hasMore = true;

  while (hasMore) {
    try {
      console.log(`Fetching page ${page}...`);
      const res = await fetchPage(page);
      if (res && res.restaurants && res.restaurants.length > 0) {
        allRestaurants.push(...res.restaurants);
        console.log(`  Page ${page} fetched: +${res.restaurants.length} spots (Total: ${allRestaurants.length} / ${res.metaData?.totalCount})`);
        hasMore = res.metaData?.hasMoreItems === true;
        page++;
        // Polite delay
        await new Promise(r => setTimeout(r, 200));
      } else {
        hasMore = false;
      }
    } catch (err) {
      // A partial fetch is not a verified refresh: stop before the raw file or the catalog dates move.
      console.error(`Error on page ${page}:`, err.message);
      console.error('Seated fetch incomplete; raw file left as it was');
      process.exit(1);
    }
  }

  if (allRestaurants.length === 0) {
    console.error('Seated fetch returned no restaurants; raw file left as it was');
    process.exit(1);
  }

  console.log(`\nSuccessfully downloaded ${allRestaurants.length} Seated NYC restaurants.`);
  fs.writeFileSync(outputPath, JSON.stringify(allRestaurants, null, 2), 'utf8');
  console.log('Saved to:', outputPath);
}

if (typeof require !== 'undefined' && typeof module !== 'undefined' && require.main === module) {
  Promise.resolve(run()).catch((err) => {
    console.error(err);
    process.exit(1);
  });
}

module.exports = { fetchPage, FETCH_TIMEOUT_MS, run };
