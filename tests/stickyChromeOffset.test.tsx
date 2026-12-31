import './domSetup';
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { act, useRef } from 'react';
import { useStickyChromeOffset } from '../src/hooks/useStickyChromeOffset';
import { mountElement } from './testDom';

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

      const view = await mountElement(<TestHost />);

      try {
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
      } finally {
        await view.unmount();
      }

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
});
