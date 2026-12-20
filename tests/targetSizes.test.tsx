import './domSetup';
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import React, { act, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { FilterBar } from '../src/components/FilterBar';
import { VenueCard } from '../src/components/VenueCard';
import type { CardProfile, Venue } from '../src/types';

const sampleVenue: Venue = {
  id: 'v-target-size',
  name: 'Grotta Azzurra',
  neighborhood: 'Nolita',
  cuisine: 'Italian',
  priceRange: '$$',
  address: '177 Mulberry St, New York, NY 10013',
  lat: 40.7196,
  lng: -73.9977,
  rating: 4.2,
  reviewCount: 1555,
  tags: [],
  hours: [{ days: [0, 1, 2, 3, 4, 5, 6], openHour: 12, closeHour: 23 }],
  seated: { available: true, rewardPercentage: 30, bookingRequired: false },
  bilt: { available: true, baseMultiplier: 3, isNeighborhoodPartner: true },
};

const sampleCards: CardProfile[] = [
  { id: 'amex-gold', name: 'Amex Gold', diningMultiplier: 4, pointType: 'MR', enabled: true },
  { id: 'bilt', name: 'Bilt', diningMultiplier: 3, rentDayMultiplier: 6, pointType: 'Bilt', enabled: true },
];

function hasTokens(el: Element, tokens: string[]) {
  const classList = el.className.split(/\s+/);
  return tokens.every((token) => classList.includes(token));
}

describe('WCAG 2.2 SC 2.5.8 target size regression checks', () => {
  it('enlarges FilterBar Clear search button to at least 24x24px and keeps input text clear', async () => {
    let lastQuery = 'Italian';
    function Wrapper() {
      const [query, setQuery] = useState('Italian');
      return (
        <FilterBar
          searchQuery={query}
          onSearchChange={(next) => {
            lastQuery = next;
            setQuery(next);
          }}
          selectedCuisine="All"
          onCuisineChange={() => {}}
          selectedNeighborhood="All"
          onNeighborhoodChange={() => {}}
          neighborhoods={['All']}
          openNowOnly={false}
          onToggleOpenNow={() => {}}
          platformFilter="all"
          onPlatformFilterChange={() => {}}
          sortMode="top-reward"
          onSortModeChange={() => {}}
        />
      );
    }

    const container = document.createElement('div');
    document.body.appendChild(container);
    const root = createRoot(container);
    await act(async () => root.render(<Wrapper />));

    const searchInput = container.querySelector('input[aria-label="Search spot, dish, or neighborhood"]');
    assert.ok(searchInput, 'search input renders');
    assert.ok(hasTokens(searchInput, ['pr-9']), 'search input uses pr-9 right padding');

    const clearBtn = container.querySelector('button[aria-label="Clear search"]');
    assert.ok(clearBtn, 'Clear search button renders when query is non-empty');
    assert.ok(
      hasTokens(clearBtn, ['min-w-6', 'min-h-6', 'inline-flex', 'items-center', 'justify-center', 'right-1.5']),
      'Clear search button applies 24x24px minimum target size and positioning classes'
    );

    await act(async () => {
      clearBtn.dispatchEvent(new window.MouseEvent('click', { bubbles: true }));
    });
    assert.equal(lastQuery, '', 'clicking Clear search clears the query');
    assert.equal(
      container.querySelector('button[aria-label="Clear search"]'),
      null,
      'Clear search button hides once query is empty'
    );

    await act(async () => root.unmount());
    container.remove();
  });

  it('renders VenueCard neighborhood as non-interactive text and keeps All programs button at least 24x24px', async () => {
    let detailsVenue: Venue | null = null;
    const container = document.createElement('div');
    document.body.appendChild(container);
    const root = createRoot(container);

    await act(async () =>
      root.render(
        <VenueCard
          venue={sampleVenue}
          userCards={sampleCards}
          isRentDay={false}
          onHideVenue={() => {}}
          onShowDetails={(v) => {
            detailsVenue = v;
          }}
        />
      )
    );

    const links = Array.from(container.querySelectorAll('a'));
    const neighborhoodLink = links.find((a) => a.textContent?.includes(sampleVenue.neighborhood));
    assert.equal(
      neighborhoodLink,
      undefined,
      'neighborhood is no longer rendered as a redundant anchor target'
    );

    const expandBtn = container.querySelector(`button[aria-label="Expand details for ${sampleVenue.name}"]`);
    assert.ok(expandBtn, 'expand details button renders');
    assert.ok(
      hasTokens(expandBtn, ['w-full', 'min-h-[44px]', 'min-w-[44px]']),
      'directive bar toggle button applies at least 44x44px touch target'
    );
    await act(async () => {
      expandBtn.dispatchEvent(new window.MouseEvent('click', { bubbles: true }));
    });

    const compareProgramsBtn = Array.from(container.querySelectorAll('button')).find(
      (btn) => btn.textContent?.trim() === 'Compare 2 programs'
    );
    assert.ok(compareProgramsBtn, 'Compare 2 programs button renders when expanded');
    assert.ok(
      hasTokens(compareProgramsBtn, ['min-h-6', 'min-w-6', 'py-1.5', 'px-2.5', 'inline-flex']),
      'Compare 2 programs button applies 24x24px minimum target size and vertical padding'
    );

    await act(async () => {
      compareProgramsBtn.dispatchEvent(new window.MouseEvent('click', { bubbles: true }));
    });
    assert.equal(detailsVenue?.id, sampleVenue.id, 'clicking Compare 2 programs invokes onShowDetails');

    await act(async () => root.unmount());
    container.remove();
  });
});
