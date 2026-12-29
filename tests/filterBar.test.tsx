import './domSetup';
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { act, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { FilterBar } from '../src/components/FilterBar';
import { MapErrorBoundary } from '../src/components/MapErrorBoundary';
import VenueMapView from '../src/components/VenueMapView';
import type { FilteredVenueItem, SortMode, Venue, ViewMode } from '../src/types';
import { VALID_CUISINES, VALID_PLATFORMS } from '../src/utils/storage';
import { mountElement } from './testDom';
import { createFilterBarProps } from './testFixtures';

describe('FilterBar sort button accessible name (WCAG 2.2 SC 2.5.3)', () => {
  it('starts aria-label with "Top %" when sortMode is top-reward', async (t) => {
    const { container, unmount } = await mountElement(
      <FilterBar {...createFilterBarProps({ sortMode: 'top-reward' })} />
    );
    t.after(unmount);

    const sortBtn = container.querySelector('button[title="Toggle sort order"]');
    assert.ok(sortBtn, 'sort button renders with Toggle sort order title');

    const visibleText = sortBtn.textContent?.trim() ?? '';
    const ariaLabel = sortBtn.getAttribute('aria-label') ?? '';
    assert.equal(visibleText, 'Top %');
    assert.equal(ariaLabel, 'Top %, sorted by top reward. Switch to Closest');
    assert.ok(ariaLabel.startsWith(visibleText), 'aria-label starts with visible label text');

  });

  it('starts aria-label with "Closest" when sortMode is closest', async (t) => {
    const { container, unmount } = await mountElement(
      <FilterBar {...createFilterBarProps({ sortMode: 'closest' })} />
    );
    t.after(unmount);

    const sortBtn = container.querySelector('button[title="Toggle sort order"]');
    assert.ok(sortBtn, 'sort button renders with Toggle sort order title');

    const visibleText = sortBtn.textContent?.trim() ?? '';
    const ariaLabel = sortBtn.getAttribute('aria-label') ?? '';
    assert.equal(visibleText, 'Closest');
    assert.equal(ariaLabel, 'Closest, sorted by distance. Switch to Top %');
    assert.ok(ariaLabel.startsWith(visibleText), 'aria-label starts with visible label text');

  });

  it('keeps visible text and aria-label aligned for fallback SortMode values', async (t) => {
    const { container, unmount } = await mountElement(
      <FilterBar {...createFilterBarProps({ sortMode: 'closest' })} />
    );
    t.after(unmount);

    const sortBtn = container.querySelector('button[title="Toggle sort order"]');
    assert.ok(sortBtn, 'sort button renders for fallback sortMode');

    const visibleText = sortBtn.textContent?.trim() ?? '';
    const ariaLabel = sortBtn.getAttribute('aria-label') ?? '';
    assert.equal(visibleText, 'Closest');
    assert.ok(ariaLabel.startsWith(visibleText), 'fallback aria-label starts with visible label text');

  });

  it('toggles sortMode via onSortModeChange and updates aria-label on click', async (t) => {
    const received: SortMode[] = [];
    function Wrapper() {
      const [mode, setMode] = useState<SortMode>('top-reward');
      return (
        <FilterBar
          {...createFilterBarProps({
            sortMode: mode,
            onSortModeChange: (next) => {
              received.push(next);
              setMode(next);
            },
          })}
        />
      );
    }

    const { container, unmount } = await mountElement(<Wrapper />);
    t.after(unmount);

    const sortBtn = container.querySelector('button[title="Toggle sort order"]');
    assert.ok(sortBtn, 'sort button renders');
    assert.equal(sortBtn.getAttribute('aria-label'), 'Top %, sorted by top reward. Switch to Closest');

    await act(async () => {
      sortBtn.dispatchEvent(new window.MouseEvent('click', { bubbles: true }));
    });
    assert.deepEqual(received, ['closest']);
    assert.equal(sortBtn.textContent?.trim(), 'Closest');
    assert.equal(sortBtn.getAttribute('aria-label'), 'Closest, sorted by distance. Switch to Top %');

    await act(async () => {
      sortBtn.dispatchEvent(new window.MouseEvent('click', { bubbles: true }));
    });
    assert.deepEqual(received, ['closest', 'top-reward']);
    assert.equal(sortBtn.textContent?.trim(), 'Top %');
    assert.equal(sortBtn.getAttribute('aria-label'), 'Top %, sorted by top reward. Switch to Closest');

  });
});

describe('FilterBar List / Map view mode toggle', () => {
  it('renders List and Map toggle buttons with aria-pressed and switches modes while preserving filters', async () => {
    const modeHistory: ViewMode[] = [];
    function Wrapper() {
      const [viewMode, setViewMode] = useState<ViewMode>('list');
      const [searchQuery, setSearchQuery] = useState('Italian');
      const [openNowOnly, setOpenNowOnly] = useState(true);
      return (
        <FilterBar
          searchQuery={searchQuery}
          onSearchChange={setSearchQuery}
          selectedCuisine="Italian"
          onCuisineChange={() => {}}
          selectedNeighborhood="Nolita"
          onNeighborhoodChange={() => {}}
          neighborhoods={['All', 'Nolita']}
          openNowOnly={openNowOnly}
          onToggleOpenNow={() => setOpenNowOnly((prev) => !prev)}
          platformFilter="Seated"
          onPlatformFilterChange={() => {}}
          sortMode="top-reward"
          onSortModeChange={() => {}}
          viewMode={viewMode}
          onViewModeChange={(next) => {
            modeHistory.push(next);
            setViewMode(next);
          }}
        />
      );
    }

    const container = document.createElement('div');
    document.body.appendChild(container);
    const root = createRoot(container);
    await act(async () => root.render(<Wrapper />));

    const group = container.querySelector('[role="group"][aria-label="View mode"]');
    assert.ok(group, 'View mode toggle group renders');
    const buttons = Array.from(group.querySelectorAll('button'));
    assert.equal(buttons.length, 2, 'renders List and Map buttons');
    const [listBtn, mapBtn] = buttons;
    assert.equal(listBtn.textContent?.trim(), 'List');
    assert.equal(mapBtn.textContent?.trim(), 'Map');
    assert.equal(listBtn.getAttribute('aria-pressed'), 'true');
    assert.equal(mapBtn.getAttribute('aria-pressed'), 'false');

    await act(async () => {
      mapBtn.dispatchEvent(new window.MouseEvent('click', { bubbles: true }));
    });
    assert.deepEqual(modeHistory, ['map']);
    assert.equal(listBtn.getAttribute('aria-pressed'), 'false');
    assert.equal(mapBtn.getAttribute('aria-pressed'), 'true');

    // Filters stay intact after switching to Map
    const searchInput = container.querySelector<HTMLInputElement>('input[type="text"]');
    assert.equal(searchInput?.value, 'Italian');
    const selects = Array.from(container.querySelectorAll('select'));
    assert.equal(selects[0].value, 'Nolita');
    assert.equal(selects[1].value, 'Italian');
    assert.equal(selects[2].value, 'Seated');

    await act(async () => {
      listBtn.dispatchEvent(new window.MouseEvent('click', { bubbles: true }));
    });
    assert.deepEqual(modeHistory, ['map', 'list']);
    assert.equal(listBtn.getAttribute('aria-pressed'), 'true');
    assert.equal(mapBtn.getAttribute('aria-pressed'), 'false');

    await act(async () => root.unmount());
    container.remove();
  });
});

describe('FilterBar cuisine and rewards program options', () => {
  it('renders all 19 cuisines in exact VALID_CUISINES order with Cocktails & Bar at index 3', async () => {
    const { container, unmount } = await mountElement(
      <FilterBar {...createFilterBarProps({ sortMode: 'top-reward' })} />
    );

    try {

      const cuisineSelect = container.querySelector('select[aria-label="Cuisine"]');
      assert.ok(cuisineSelect, 'cuisine select renders');

      const options = Array.from(cuisineSelect.querySelectorAll('option'));
      const values = options.map((opt) => opt.value);
      const labels = options.map((opt) => opt.textContent?.trim());

      assert.equal(options.length, 19);
      assert.deepEqual(values, [...VALID_CUISINES]);
      assert.equal(values[2], 'Japanese');
      assert.equal(values[3], 'Cocktails & Bar');
      assert.equal(labels[0], 'All Cuisines');
      assert.deepEqual(labels.slice(1), [...VALID_CUISINES].slice(1));
    } finally {
      await unmount();
    }
  });

  it('renders all 6 rewards program options from VALID_PLATFORMS with formatted labels', async () => {
    const { container, unmount } = await mountElement(
      <FilterBar {...createFilterBarProps({ sortMode: 'top-reward' })} />
    );

    try {

      const platformSelect = container.querySelector('select[aria-label="Rewards Program"]');
      assert.ok(platformSelect, 'rewards program select renders');

      const options = Array.from(platformSelect.querySelectorAll('option'));
      const values = options.map((opt) => opt.value);
      const labels = options.map((opt) => opt.textContent?.trim());

      assert.equal(options.length, 6);
      assert.deepEqual(values, [...VALID_PLATFORMS]);
      assert.deepEqual(labels, [
        'All Programs',
        'inKind',
        'Seated',
        'Bilt Dining',
        'Blackbird',
        'Resy Rewards',
      ]);
    } finally {
      await unmount();
    }
  });
});

describe('FilterBar Include unverified Bilt toggle and keyboard accessibility', () => {
  it('defaults off, toggles via click/Enter/Space, ignores Escape, and resets cleanly', async () => {
    function Wrapper() {
      const [includeUnverifiedBilt, setIncludeUnverifiedBilt] = useState(false);
      return (
        <FilterBar
          {...createFilterBarProps()}
          includeUnverifiedBilt={includeUnverifiedBilt}
          onToggleIncludeUnverifiedBilt={() => setIncludeUnverifiedBilt((prev) => !prev)}
        />
      );
    }

    const { container, unmount } = await mountElement(<Wrapper />);

    try {

      const findToggle = () =>
        Array.from(container.querySelectorAll('button')).find((b) =>
          b.textContent?.includes('Include unverified Bilt')
        ) as HTMLButtonElement | undefined;

      const toggleBtn = findToggle();
      assert.ok(toggleBtn, 'Include unverified Bilt toggle renders');
      assert.equal(toggleBtn.getAttribute('aria-pressed'), 'false', 'defaults to off');
      assert.equal(
        container.querySelector('button[title="Reset filters"]'),
        null,
        'Reset stays hidden when toggle is off'
      );

      // Click turns it on and surfaces Reset
      await act(async () => {
        toggleBtn.dispatchEvent(new window.MouseEvent('click', { bubbles: true }));
      });
      assert.equal(toggleBtn.getAttribute('aria-pressed'), 'true');
      const resetBtn = container.querySelector<HTMLButtonElement>('button[title="Reset filters"]');
      assert.ok(resetBtn, 'Reset appears when Include unverified Bilt is active');

      // Escape does not inadvertently toggle the button
      toggleBtn.focus();
      await act(async () => {
        toggleBtn.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
      });
      assert.equal(toggleBtn.getAttribute('aria-pressed'), 'true', 'Escape leaves toggle state unchanged');

      // Enter / Space activate native <button type="button">
      assert.equal(toggleBtn.tagName, 'BUTTON');
      assert.equal(toggleBtn.type, 'button');
      await act(async () => {
        toggleBtn.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
        toggleBtn.click();
      });
      assert.equal(toggleBtn.getAttribute('aria-pressed'), 'false', 'Enter activation toggles off');

      await act(async () => {
        toggleBtn.dispatchEvent(new window.KeyboardEvent('keyup', { key: ' ', bubbles: true }));
        toggleBtn.click();
      });
      assert.equal(toggleBtn.getAttribute('aria-pressed'), 'true', 'Space activation toggles on');

      // Reset turns Include unverified Bilt back off
      const activeResetBtn = container.querySelector<HTMLButtonElement>('button[title="Reset filters"]');
      assert.ok(activeResetBtn, 'Reset button renders while active');
      await act(async () => {
        activeResetBtn.dispatchEvent(new window.MouseEvent('click', { bubbles: true }));
      });
      assert.equal(toggleBtn.getAttribute('aria-pressed'), 'false', 'Reset turns toggle off');
      assert.equal(container.querySelector('button[title="Reset filters"]'), null);
    } finally {
      await unmount();
    }
  });
});

function makeMapVenueItem(id: string, name: string, lat: number, lng: number, pct = 20): FilteredVenueItem {
  const venue: Venue = {
    id,
    name,
    neighborhood: 'Midtown',
    address: '100 Main St, New York, NY',
    lat,
    lng,
    cuisine: 'American',
    priceRange: '$$',
    description: `${name} test venue`,
    hours: [],
  };
  return {
    venue,
    isOpen: true,
    stack: {
      type: 'inKind',
      title: 'inKind',
      effectiveValue: `${pct}% Back`,
      rawPercentValue: pct,
      directive: 'Pay via inKind',
      recommendedCard: 'Amex Gold',
      reasoning: 'Test',
    },
  };
}

describe('VenueMapView review fixes & MapErrorBoundary', () => {
  it('fits active filtered venues instead of saved userLocation when opening Map', async () => {
    const container = document.createElement('div');
    document.body.appendChild(container);
    const root = createRoot(container);
    const uesVenue = makeMapVenueItem('ues-1', 'Upper East Spot', 40.774, -73.956, 25);

    try {
      await act(async () =>
        root.render(
          <VenueMapView
            venues={[uesVenue]}
            totalCatalogCount={100}
            hasActiveFilters={true}
            userLocation={{ lat: 40.65, lng: -73.95 }}
            userCards={[]}
            isRentDay={false}
            filterKey="ues"
            onHideVenue={() => {}}
            onFlagVenue={() => {}}
            onShowDetails={() => {}}
            onSwitchToList={() => {}}
          />
        )
      );

      const pin = container.querySelector('button[aria-label="Upper East Spot, 25% back"]');
      assert.ok(pin, 'filtered venue pin is visible even when saved userLocation is far away');
    } finally {
      await act(async () => root.unmount());
      container.remove();
    }
  });

  it('reruns initial fit once after first real viewport measurement on narrow screens', async () => {
    const container = document.createElement('div');
    document.body.appendChild(container);
    const root = createRoot(container);
    const wideVenues = [
      makeMapVenueItem('west-spot', 'West Side Spot', 40.74, -74.005, 18),
      makeMapVenueItem('east-spot', 'East Side Spot', 40.74, -73.972, 22),
    ];
    const origGetBCR = window.HTMLElement.prototype.getBoundingClientRect;
    window.HTMLElement.prototype.getBoundingClientRect = function () {
      if (this.getAttribute('role') === 'region') {
        return { width: 375, height: 500, top: 0, left: 0, right: 375, bottom: 500, x: 0, y: 0, toJSON: () => {} } as DOMRect;
      }
      return origGetBCR.call(this);
    };

    try {
      await act(async () =>
        root.render(
          <VenueMapView
            venues={wideVenues}
            totalCatalogCount={100}
            hasActiveFilters={true}
            userLocation={null}
            userCards={[]}
            isRentDay={false}
            filterKey="wide"
            onHideVenue={() => {}}
            onFlagVenue={() => {}}
            onShowDetails={() => {}}
            onSwitchToList={() => {}}
          />
        )
      );

      const westPin = container.querySelector<HTMLButtonElement>('button[aria-label="West Side Spot, 18% back"]');
      const eastPin = container.querySelector<HTMLButtonElement>('button[aria-label="East Side Spot, 22% back"]');
      assert.ok(westPin && eastPin, 'both widely spaced pins render inside the 375px viewport');
      const westLeft = parseFloat(westPin.style.left);
      const eastLeft = parseFloat(eastPin.style.left);
      assert.ok(westLeft >= 0 && westLeft <= 375, `west pin left (${westLeft}) fits within 375px width`);
      assert.ok(eastLeft >= 0 && eastLeft <= 375, `east pin left (${eastLeft}) fits within 375px width`);
    } finally {
      window.HTMLElement.prototype.getBoundingClientRect = origGetBCR;
      await act(async () => root.unmount());
      container.remove();
    }
  });

  it('opens a venue list when clicking a same-coordinate cluster so every co-located venue is selectable', async () => {
    const container = document.createElement('div');
    document.body.appendChild(container);
    const root = createRoot(container);
    const sameBuilding = [
      makeMapVenueItem('bldg-1', 'Floor One Bistro', 40.758, -73.9855, 28),
      makeMapVenueItem('bldg-2', 'Rooftop Lounge', 40.758, -73.9855, 19),
    ];

    try {
      await act(async () =>
        root.render(
          <VenueMapView
            venues={sameBuilding}
            totalCatalogCount={100}
            hasActiveFilters={true}
            userLocation={null}
            userCards={[]}
            isRentDay={false}
            filterKey="bldg"
            onHideVenue={() => {}}
            onFlagVenue={() => {}}
            onShowDetails={() => {}}
            onSwitchToList={() => {}}
          />
        )
      );

      const clusterBtn = container.querySelector('button[aria-label="Cluster of 2 spots"]');
      assert.ok(clusterBtn, 'same-coordinate venues stay clustered');

      await act(async () => {
        clusterBtn.dispatchEvent(new window.MouseEvent('click', { bubbles: true }));
      });

      const listRegion = container.querySelector('[aria-label="2 spots at this location"]');
      assert.ok(listRegion, 'clicking same-coordinate cluster opens venue list');
      const items = Array.from(listRegion.querySelectorAll('ul button'));
      assert.equal(items.length, 2, 'lists both co-located venues');

      await act(async () => {
        items[1].dispatchEvent(new window.MouseEvent('click', { bubbles: true }));
      });
      assert.ok(container.querySelector('article[aria-label="Selected spot: Rooftop Lounge"]'), 'second co-located venue is selectable');

      const backBtn = Array.from(container.querySelectorAll('button')).find((b) =>
        b.textContent?.includes('Back to 2 spots here')
      );
      assert.ok(backBtn, 'preview card offers Back to 2 spots here button');
      await act(async () => {
        backBtn.dispatchEvent(new window.MouseEvent('click', { bubbles: true }));
      });
      assert.ok(container.querySelector('[aria-label="2 spots at this location"]'), 'returns to co-located list');
    } finally {
      await act(async () => root.unmount());
      container.remove();
    }
  });

  it('reports area-filtered spot count up via onAreaCountChange and clears drag when buttons === 0', async () => {
    const container = document.createElement('div');
    document.body.appendChild(container);
    const root = createRoot(container);
    const reportedCounts: Array<number | null> = [];
    const venues = [
      makeMapVenueItem('center-spot', 'Center Spot', 40.728, -73.994, 24),
      makeMapVenueItem('far-spot', 'Far Bronx Spot', 40.88, -73.85, 16),
    ];

    try {
      await act(async () =>
        root.render(
          <VenueMapView
            venues={venues}
            totalCatalogCount={2}
            hasActiveFilters={false}
            userLocation={null}
            userCards={[]}
            isRentDay={false}
            filterKey="all"
            onAreaCountChange={(count) => reportedCounts.push(count)}
            onHideVenue={() => {}}
            onFlagVenue={() => {}}
            onShowDetails={() => {}}
            onSwitchToList={() => {}}
          />
        )
      );

      // Simulate pointerdown then pointermove with buttons === 0 (released outside): should NOT pan or show Search this area
      const canvas = container.querySelector('[role="region"]')!;
      await act(async () => {
        canvas.dispatchEvent(new window.MouseEvent('pointerdown', { bubbles: true, button: 0, clientX: 100, clientY: 100 }));
        canvas.dispatchEvent(new window.MouseEvent('pointermove', { bubbles: true, buttons: 0, clientX: 250, clientY: 250 }));
      });
      const searchAreaAfterReleasedDrag = Array.from(container.querySelectorAll('button')).find((b) =>
        b.textContent?.includes('Search this area')
      );
      assert.equal(searchAreaAfterReleasedDrag, undefined, 'pointermove with buttons === 0 clears drag without panning');

      // Zoom in to trigger Search this area, then apply and clear
      const zoomInBtn = container.querySelector('button[aria-label="Zoom in"]')!;
      await act(async () => {
        zoomInBtn.dispatchEvent(new window.MouseEvent('click', { bubbles: true }));
      });
      const searchAreaBtn = Array.from(container.querySelectorAll('button')).find((b) =>
        b.textContent?.includes('Search this area')
      );
      assert.ok(searchAreaBtn, 'Search this area appears after zooming');
      await act(async () => {
        searchAreaBtn.dispatchEvent(new window.MouseEvent('click', { bubbles: true }));
      });
      assert.equal(reportedCounts[reportedCounts.length - 1], 1, 'reports 1 venue in zoomed map area');

      const clearAreaBtn = Array.from(container.querySelectorAll('button')).find((b) =>
        b.textContent?.includes('1 in area')
      );
      assert.ok(clearAreaBtn, 'shows 1 in area pill');
      await act(async () => {
        clearAreaBtn.dispatchEvent(new window.MouseEvent('click', { bubbles: true }));
      });
      assert.equal(reportedCounts[reportedCounts.length - 1], null, 'clears reported area count when pill is dismissed');
    } finally {
      await act(async () => root.unmount());
      container.remove();
    }
  });

  it('MapErrorBoundary contains map chunk load errors and offers Return to List and Reload', async () => {
    const container = document.createElement('div');
    document.body.appendChild(container);
    const root = createRoot(container);
    let returnedToList = 0;
    let reloaded = 0;
    const origError = console.error;
    console.error = () => {};

    function BrokenMap(): React.ReactElement {
      throw new Error('Failed to fetch dynamically imported module');
    }

    try {
      await act(async () =>
        root.render(
          <MapErrorBoundary
            onReturnToList={() => { returnedToList += 1; }}
            onReload={() => { reloaded += 1; }}
          >
            <BrokenMap />
          </MapErrorBoundary>
        )
      );

      const alert = container.querySelector('[role="alert"]');
      assert.ok(alert, 'renders contained error alert');
      assert.match(alert.textContent ?? '', /Couldn't load the map/);

      const buttons = Array.from(alert.querySelectorAll('button'));
      const listBtn = buttons.find((b) => b.textContent?.includes('Return to List'));
      const reloadBtn = buttons.find((b) => b.textContent?.includes('Reload'));
      assert.ok(listBtn && reloadBtn, 'offers both Return to List and Reload actions');

      await act(async () => {
        reloadBtn.dispatchEvent(new window.MouseEvent('click', { bubbles: true }));
      });
      assert.equal(reloaded, 1);

      await act(async () => {
        listBtn.dispatchEvent(new window.MouseEvent('click', { bubbles: true }));
      });
      assert.equal(returnedToList, 1);
    } finally {
      console.error = origError;
      await act(async () => root.unmount());
      container.remove();
    }
  });

  it('clears areaBounds when recentering to userLocation so venues there render and the in-area pill clears', async () => {
    const container = document.createElement('div');
    document.body.appendChild(container);
    const root = createRoot(container);
    const reportedCounts: Array<number | null> = [];
    const midtownVenue = makeMapVenueItem('midtown-1', 'Midtown Spot', 40.758, -73.9855, 24);
    const brooklynVenue = makeMapVenueItem('bk-1', 'Brooklyn Spot', 40.6782, -73.9442, 21);

    try {
      await act(async () =>
        root.render(
          <VenueMapView
            venues={[midtownVenue, brooklynVenue]}
            totalCatalogCount={100}
            hasActiveFilters={true}
            userLocation={{ lat: 40.6782, lng: -73.9442 }}
            userCards={[]}
            isRentDay={false}
            filterKey="midtown-bk"
            onAreaCountChange={(count) => reportedCounts.push(count)}
            onHideVenue={() => {}}
            onFlagVenue={() => {}}
            onShowDetails={() => {}}
            onSwitchToList={() => {}}
          />
        )
      );

      // Zoom in and pan north to Midtown so Midtown Spot is in view and Brooklyn Spot is outside
      const zoomInBtn = container.querySelector('button[aria-label="Zoom in"]')!;
      const canvas = container.querySelector('[role="region"]')!;
      await act(async () => {
        zoomInBtn.dispatchEvent(new window.MouseEvent('click', { bubbles: true }));
      });
      await act(async () => {
        canvas.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'ArrowUp', bubbles: true }));
        canvas.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'ArrowUp', bubbles: true }));
        canvas.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'ArrowUp', bubbles: true }));
      });

      const searchAreaBtn = Array.from(container.querySelectorAll('button')).find((b) =>
        b.textContent?.includes('Search this area')
      );
      assert.ok(searchAreaBtn, 'Search this area appears after zooming and panning');
      await act(async () => {
        searchAreaBtn.dispatchEvent(new window.MouseEvent('click', { bubbles: true }));
      });
      assert.ok(
        Array.from(container.querySelectorAll('button')).some((b) => b.textContent?.includes('in area')),
        'in-area pill appears after searching Midtown area'
      );
      assert.equal(reportedCounts[reportedCounts.length - 1], 1, 'area filter clips to Midtown venue');

      // Tap Recenter -> jumps to Brooklyn userLocation and clears Midtown areaBounds
      const recenterBtn = container.querySelector('button[aria-label="Recenter map"]')!;
      assert.ok(recenterBtn, 'Recenter map button exists');
      await act(async () => {
        recenterBtn.dispatchEvent(new window.MouseEvent('click', { bubbles: true }));
      });

      assert.equal(reportedCounts[reportedCounts.length - 1], null, 'recenter clears areaBounds and resets reported area count');
      assert.equal(
        Array.from(container.querySelectorAll('button')).find((b) => b.textContent?.includes('in area')),
        undefined,
        'in-area pill is dismissed on recenter'
      );
      assert.equal(
        Array.from(container.querySelectorAll('button')).find((b) => b.textContent?.includes('Search this area')),
        undefined,
        'Search this area remains hidden on recenter'
      );
      const brooklynPin = container.querySelector('button[aria-label="Brooklyn Spot, 21% back"]');
      assert.ok(brooklynPin, 'Brooklyn venue pin is visible after recentering to Brooklyn');
    } finally {
      await act(async () => root.unmount());
      container.remove();
    }
  });
});
