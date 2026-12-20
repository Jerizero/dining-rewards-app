import './domSetup';
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import React, { act, useRef } from 'react';
import { createRoot } from 'react-dom/client';
import { useStickyChromeOffset } from '../src/hooks/useStickyChromeOffset';

describe('useStickyChromeOffset', () => {
  it('syncs --sticky-chrome-offset on mount, updates on ResizeObserver resize, and cleans up on unmount', async () => {
    let observedTarget: Element | null = null;
    let disconnectCount = 0;
    let triggerResize: ((height: number) => void) | null = null;
    let currentHeight = 150;

    class MockResizeObserver {
      private callback: ResizeObserverCallback;
      constructor(callback: ResizeObserverCallback) {
        this.callback = callback;
        triggerResize = (height: number) => {
          currentHeight = height;
          this.callback(
            [
              {
                borderBoxSize: [{ blockSize: height, inlineSize: 1280 }],
                contentRect: { height } as DOMRectReadOnly,
              } as unknown as ResizeObserverEntry,
            ],
            this as unknown as ResizeObserver
          );
        };
      }
      observe(target: Element) {
        observedTarget = target;
      }
      unobserve() {}
      disconnect() {
        disconnectCount += 1;
      }
    }

    const prevResizeObserver = globalThis.ResizeObserver;
    (globalThis as Record<string, unknown>).ResizeObserver = MockResizeObserver;

    try {
      function TestHost() {
        const ref = useRef<HTMLDivElement>(null);
        useStickyChromeOffset(ref);
        return (
          <div
            ref={(node) => {
              ref.current = node;
              if (node) {
                node.getBoundingClientRect = () =>
                  ({ height: currentHeight } as DOMRect);
              }
            }}
          >
            Sticky Chrome
          </div>
        );
      }

      const container = document.createElement('div');
      document.body.appendChild(container);
      const root = createRoot(container);

      await act(async () => root.render(<TestHost />));

      assert.ok(observedTarget, 'ResizeObserver observes the sticky chrome element');
      assert.equal(
        document.documentElement.style.getPropertyValue('--sticky-chrome-offset'),
        '150px',
        'initial desktop height is synced to --sticky-chrome-offset'
      );

      await act(async () => triggerResize?.(154));
      assert.equal(
        document.documentElement.style.getPropertyValue('--sticky-chrome-offset'),
        '154px',
        'mobile resize updates --sticky-chrome-offset'
      );

      await act(async () => triggerResize?.(298.4));
      assert.equal(
        document.documentElement.style.getPropertyValue('--sticky-chrome-offset'),
        '299px',
        'fractional zoom height rounds up with Math.ceil'
      );

      await act(async () => root.unmount());
      container.remove();

      assert.equal(disconnectCount, 1, 'ResizeObserver disconnects on unmount');
      assert.equal(
        document.documentElement.style.getPropertyValue('--sticky-chrome-offset'),
        '',
        '--sticky-chrome-offset is cleaned up on unmount'
      );
    } finally {
      (globalThis as Record<string, unknown>).ResizeObserver = prevResizeObserver;
    }
  });

  it('sets --sticky-chrome-offset to 0px when computed position is static and sums only sticky/fixed elements', async () => {
    const prevResizeObserver = globalThis.ResizeObserver;
    (globalThis as Record<string, unknown>).ResizeObserver = undefined;

    try {
      let headerNode: HTMLDivElement | null = null;
      let filterNode: HTMLDivElement | null = null;

      function DualHost() {
        const filterRef = useRef<HTMLDivElement>(null);
        const headerRef = useRef<HTMLDivElement>(null);
        useStickyChromeOffset(filterRef, headerRef);
        return (
          <>
            <div
              style={{ position: 'static' }}
              ref={(node) => {
                headerRef.current = node;
                headerNode = node;
                if (node) {
                  node.getBoundingClientRect = () => ({ height: 56 } as DOMRect);
                }
              }}
            >
              Header
            </div>
            <div
              style={{ position: 'static' }}
              ref={(node) => {
                filterRef.current = node;
                filterNode = node;
                if (node) {
                  node.getBoundingClientRect = () => ({ height: 104 } as DOMRect);
                }
              }}
            >
              FilterBar
            </div>
          </>
        );
      }

      const container = document.createElement('div');
      document.body.appendChild(container);
      const root = createRoot(container);

      await act(async () => root.render(<DualHost />));

      assert.equal(
        document.documentElement.style.getPropertyValue('--sticky-chrome-offset'),
        '0px',
        'resets --sticky-chrome-offset to 0px when observed elements are static'
      );

      // Mobile: FilterBar sticky, Header static
      filterNode!.style.position = 'sticky';
      await act(async () => {
        window.dispatchEvent(new window.Event('resize'));
      });
      assert.equal(
        document.documentElement.style.getPropertyValue('--sticky-chrome-offset'),
        '104px',
        'uses only the sticky FilterBar height on mobile'
      );

      // Desktop: both Header and FilterBar sticky
      headerNode!.style.position = 'sticky';
      await act(async () => {
        window.dispatchEvent(new window.Event('resize'));
      });
      assert.equal(
        document.documentElement.style.getPropertyValue('--sticky-chrome-offset'),
        '160px',
        'sums both sticky chrome elements on desktop'
      );

      // Fixed position is also counted
      headerNode!.style.position = 'static';
      filterNode!.style.position = 'fixed';
      await act(async () => {
        window.dispatchEvent(new window.Event('resize'));
      });
      assert.equal(
        document.documentElement.style.getPropertyValue('--sticky-chrome-offset'),
        '104px',
        'counts fixed elements in --sticky-chrome-offset'
      );

      await act(async () => root.unmount());
      container.remove();
    } finally {
      (globalThis as Record<string, unknown>).ResizeObserver = prevResizeObserver;
    }
  });
});
