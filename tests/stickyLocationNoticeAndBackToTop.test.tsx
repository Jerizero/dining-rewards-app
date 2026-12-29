import './domSetup';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, it, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from '../src/App';
import { BackToTopButton, BACK_TO_TOP_SCROLL_THRESHOLD } from '../src/components/BackToTopButton';
import {
  LOCATION_ERROR_NOTICE,
  LOCATION_OFF_NOTICE,
  LOCATION_TIMEOUT_NOTICE,
  LOCATION_UNAVAILABLE_NOTICE,
} from '../src/utils/location';

function createMemoryStorage() {
  const store = new Map<string, string>();
  return {
    getItem: (k: string) => (store.has(k) ? store.get(k)! : null),
    setItem: (k: string, v: string) => store.set(k, v),
    removeItem: (k: string) => store.delete(k),
    clear: () => store.clear(),
  };
}

function setScrollY(value: number) {
  Object.defineProperty(window, 'scrollY', {
    configurable: true,
    writable: true,
    value,
  });
}

describe('Sticky locationNotice and floating Back to top', () => {
  const originalLocalStorage = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
  const originalGeolocation = Object.getOwnPropertyDescriptor(navigator, 'geolocation');
  const originalScrollY = Object.getOwnPropertyDescriptor(window, 'scrollY');
  const originalScrollTo = window.scrollTo;
  const originalMatchMedia = window.matchMedia;
  const originalResizeObserver = globalThis.ResizeObserver;

  beforeEach(() => {
    Object.defineProperty(globalThis, 'localStorage', {
      configurable: true,
      writable: true,
      value: createMemoryStorage(),
    });
    setScrollY(0);
  });

  afterEach(() => {
    if (originalLocalStorage) {
      Object.defineProperty(globalThis, 'localStorage', originalLocalStorage);
    } else {
      delete (globalThis as Record<string, unknown>).localStorage;
    }
    if (originalGeolocation) {
      Object.defineProperty(navigator, 'geolocation', originalGeolocation);
    } else {
      delete (navigator as unknown as Record<string, unknown>).geolocation;
    }
    if (originalScrollY) {
      Object.defineProperty(window, 'scrollY', originalScrollY);
    } else {
      setScrollY(0);
    }
    window.scrollTo = originalScrollTo;
    window.matchMedia = originalMatchMedia;
    (globalThis as Record<string, unknown>).ResizeObserver = originalResizeObserver;
    document.documentElement.style.removeProperty('--sticky-chrome-offset');
    document.documentElement.style.removeProperty('--bottom-overlay-offset');
  });

  it('docks locationNotice inside sticky chrome below FilterBar without scrolling or stealing focus, and restores focus on dismiss', async () => {
    let geoMode: 'denied' | 'timeout' | 'error' | 'unavailable' = 'denied';
    Object.defineProperty(navigator, 'geolocation', {
      configurable: true,
      value: {
        getCurrentPosition(
          _ok: unknown,
          err: (e: { code: number; PERMISSION_DENIED: number; TIMEOUT?: number }) => void
        ) {
          if (geoMode === 'denied') err({ code: 1, PERMISSION_DENIED: 1 });
          else if (geoMode === 'timeout') err({ code: 3, PERMISSION_DENIED: 1, TIMEOUT: 3 });
          else err({ code: 2, PERMISSION_DENIED: 1 });
        },
      },
    });

    const scrollCalls: unknown[] = [];
    window.scrollTo = ((...args: unknown[]) => {
      scrollCalls.push(args);
    }) as typeof window.scrollTo;

    setScrollY(1200);

    const container = document.createElement('div');
    document.body.appendChild(container);
    const root = createRoot(container);

    try {
      await act(async () => root.render(<App />));

      const stickyChrome = container.querySelector<HTMLElement>('[data-sticky-chrome]');
      assert.ok(stickyChrome, 'sticky chrome container renders');

      const nearMeBtn = container.querySelector<HTMLButtonElement>('button[aria-label="Near Me"]');
      assert.ok(nearMeBtn, 'Near Me button renders');
      nearMeBtn.focus();
      assert.equal(document.activeElement, nearMeBtn);

      await act(async () => {
        nearMeBtn.click();
      });

      assert.equal(scrollCalls.length, 0, 'failed geolocation does not scroll the page');
      assert.equal(document.activeElement, nearMeBtn, 'appearing notice does not steal focus from Near Me');
      assert.equal(container.querySelector('main div[role="status"]'), null, 'notice is no longer mounted inside <main>');

      const notice = stickyChrome.querySelector<HTMLElement>('div[role="status"][aria-live="polite"]');
      assert.ok(notice, 'locationNotice renders inside sticky chrome');
      assert.ok(notice.textContent?.includes(LOCATION_OFF_NOTICE));

      // Verify notice appears after FilterBar (<search>) inside sticky chrome
      const searchLandmark = stickyChrome.querySelector('search');
      assert.ok(searchLandmark, 'FilterBar search landmark renders inside sticky chrome');
      const stickyChildren = Array.from(stickyChrome.children);
      const filterIndex = stickyChildren.indexOf(searchLandmark);
      const noticeWrapperIndex = stickyChildren.findIndex((child) => child.contains(notice));
      assert.ok(noticeWrapperIndex > filterIndex, 'locationNotice is docked directly below FilterBar');

      // Timeout and error branches also render inside sticky chrome
      geoMode = 'timeout';
      const tryAgainBtn = Array.from(notice.querySelectorAll('button')).find(
        (b) => b.textContent?.trim() === 'Try again'
      ) as HTMLButtonElement | undefined;
      assert.ok(tryAgainBtn, 'Try again button renders on denied');

      await act(async () => {
        tryAgainBtn.click();
      });
      assert.ok(stickyChrome.querySelector('div[role="status"]')?.textContent?.includes(LOCATION_TIMEOUT_NOTICE));

      geoMode = 'error';
      await act(async () => {
        tryAgainBtn.click();
      });
      assert.ok(stickyChrome.querySelector('div[role="status"]')?.textContent?.includes(LOCATION_ERROR_NOTICE));

      // Dismiss from inside the notice restores focus safely (not document.body)
      const dismissBtn = stickyChrome.querySelector<HTMLButtonElement>(
        'button[aria-label="Dismiss location notice"]'
      );
      assert.ok(dismissBtn, 'dismiss button renders');
      await act(async () => {
        dismissBtn.focus();
      });
      await act(async () => {
        dismissBtn.click();
      });

      assert.equal(stickyChrome.querySelector('div[role="status"]'), null, 'notice clears on dismiss');
      assert.notEqual(document.activeElement, document.body, 'focus does not drop to document.body on dismiss');
      assert.equal(scrollCalls.length, 0, 'dismissing notice does not scroll the page');

      // Unavailable branch renders without Try again
      Object.defineProperty(navigator, 'geolocation', {
        configurable: true,
        value: undefined,
      });
      await act(async () => {
        nearMeBtn.click();
      });
      const unavailableNotice = stickyChrome.querySelector('div[role="status"]');
      assert.ok(unavailableNotice?.textContent?.includes(LOCATION_UNAVAILABLE_NOTICE));
      assert.equal(
        Array.from(unavailableNotice!.querySelectorAll('button')).find(
          (b) => b.textContent?.trim() === 'Try again'
        ),
        undefined,
        'Try again is hidden when geolocation is unavailable'
      );
    } finally {
      await act(async () => root.unmount());
      container.remove();
    }
  });

  it('updates --sticky-chrome-offset when locationNotice mounts and restores baseline height when dismissed', async () => {
    let triggerResize: ((height: number) => void) | null = null;
    let currentHeight = 148;

    class MockResizeObserver {
      private cb: ResizeObserverCallback;
      constructor(cb: ResizeObserverCallback) {
        this.cb = cb;
        triggerResize = (height: number) => {
          currentHeight = height;
          this.cb(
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
        (target as HTMLElement).getBoundingClientRect = () =>
          ({ height: currentHeight } as DOMRect);
      }
      unobserve() {}
      disconnect() {}
    }

    (globalThis as Record<string, unknown>).ResizeObserver = MockResizeObserver;
    Object.defineProperty(navigator, 'geolocation', {
      configurable: true,
      value: {
        getCurrentPosition(_ok: unknown, err: (e: { code: number; PERMISSION_DENIED: number }) => void) {
          err({ code: 1, PERMISSION_DENIED: 1 });
        },
      },
    });

    const container = document.createElement('div');
    document.body.appendChild(container);
    const root = createRoot(container);

    try {
      await act(async () => root.render(<App />));
      await act(async () => triggerResize?.(148));
      assert.equal(
        document.documentElement.style.getPropertyValue('--sticky-chrome-offset'),
        '148px',
        'baseline sticky chrome height is recorded'
      );

      // Trigger denied geolocation so locationNotice mounts inside stickyChromeRef
      const nearMeBtn = container.querySelector<HTMLButtonElement>('button[aria-label="Near Me"]')!;
      await act(async () => nearMeBtn.click());
      assert.ok(container.querySelector('[data-sticky-chrome] div[role="status"]'));

      await act(async () => triggerResize?.(204));
      assert.equal(
        document.documentElement.style.getPropertyValue('--sticky-chrome-offset'),
        '204px',
        '--sticky-chrome-offset increases when locationNotice mounts'
      );

      // Dismiss locationNotice and verify offset returns to baseline
      const dismissBtn = container.querySelector<HTMLButtonElement>(
        'button[aria-label="Dismiss location notice"]'
      )!;
      await act(async () => dismissBtn.click());
      await act(async () => triggerResize?.(148));
      assert.equal(
        document.documentElement.style.getPropertyValue('--sticky-chrome-offset'),
        '148px',
        '--sticky-chrome-offset returns to baseline when locationNotice is dismissed'
      );
    } finally {
      await act(async () => root.unmount());
      container.remove();
    }
  });

  it('reveals BackToTopButton past 600px with passive scroll listener, respects prefers-reduced-motion, and shifts above UndoToast', async () => {
    let passiveRegistered = false;
    const origAdd = window.addEventListener.bind(window);
    window.addEventListener = ((
      type: string,
      listener: EventListenerOrEventListenerObject,
      options?: boolean | AddEventListenerOptions
    ) => {
      if (type === 'scroll' && typeof options === 'object' && options?.passive === true) {
        passiveRegistered = true;
      }
      return origAdd(type, listener, options);
    }) as typeof window.addEventListener;

    const scrollToCalls: ScrollToOptions[] = [];
    window.scrollTo = ((opts: ScrollToOptions) => {
      scrollToCalls.push(opts);
    }) as typeof window.scrollTo;

    let reducedMotion = false;
    window.matchMedia = ((query: string) => ({
      matches: query === '(prefers-reduced-motion: reduce)' ? reducedMotion : false,
      media: query,
      onchange: null,
      addListener: () => {},
      removeListener: () => {},
      addEventListener: () => {},
      removeEventListener: () => {},
      dispatchEvent: () => false,
    })) as typeof window.matchMedia;

    const container = document.createElement('div');
    document.body.appendChild(container);
    const root = createRoot(container);

    try {
      setScrollY(0);
      await act(async () => root.render(<BackToTopButton />));
      assert.equal(passiveRegistered, true, 'registers a passive scroll listener');
      assert.equal(container.querySelector('[data-back-to-top]'), null, 'hidden at scrollY = 0');

      setScrollY(BACK_TO_TOP_SCROLL_THRESHOLD);
      await act(async () => {
        window.dispatchEvent(new window.Event('scroll'));
      });
      assert.equal(container.querySelector('[data-back-to-top]'), null, 'stays hidden at exact 600px threshold');

      setScrollY(BACK_TO_TOP_SCROLL_THRESHOLD + 1);
      await act(async () => {
        window.dispatchEvent(new window.Event('scroll'));
      });
      const btn = container.querySelector<HTMLButtonElement>('[data-back-to-top]');
      assert.ok(btn, 'appears when scrollY > 600');
      assert.equal(btn.textContent?.trim(), 'Back to top');
      assert.ok(btn.className.includes('bottom-6'), 'uses bottom-6 when no UndoToast is active');

      // Smooth scroll when reduced motion is off
      await act(async () => btn.click());
      assert.deepEqual(scrollToCalls[0], { top: 0, behavior: 'smooth' });

      // Instant auto scroll when prefers-reduced-motion: reduce is active
      reducedMotion = true;
      await act(async () => btn.click());
      assert.deepEqual(scrollToCalls[1], { top: 0, behavior: 'auto' });

      // Shifts above UndoToast when activeUndo is present
      await act(async () => root.render(<BackToTopButton hasUndoToast />));
      const shiftedBtn = container.querySelector<HTMLButtonElement>('[data-back-to-top]');
      assert.ok(shiftedBtn?.className.includes('bottom-24'), 'shifts to bottom-24 when UndoToast is active');

      // Hides when modal is open
      await act(async () => root.render(<BackToTopButton hasUndoToast hidden />));
      assert.equal(container.querySelector('[data-back-to-top]'), null, 'hides when hidden prop is true');

      // Hides again when scrolled back above 600px
      await act(async () => root.render(<BackToTopButton />));
      assert.ok(container.querySelector('[data-back-to-top]'));
      setScrollY(200);
      await act(async () => {
        window.dispatchEvent(new window.Event('scroll'));
      });
      assert.equal(container.querySelector('[data-back-to-top]'), null, 'hides again when scrollY <= 600');
    } finally {
      window.addEventListener = origAdd;
      await act(async () => root.unmount());
      container.remove();
    }
  });

  it('integrates Back to top with App UndoToast offset and hides when a modal dialog opens', async () => {
    setScrollY(1200);
    const container = document.createElement('div');
    document.body.appendChild(container);
    const root = createRoot(container);

    try {
      await act(async () => root.render(<App />));

      const backBtn = container.querySelector<HTMLButtonElement>('[data-back-to-top]');
      assert.ok(backBtn, 'Back to top renders in App when scrolled past 600px');
      assert.ok(backBtn.className.includes('bottom-6'));

      // Hide first venue to trigger UndoToast
      const hideBtn = container.querySelector<HTMLButtonElement>('button[aria-label^="Hide "]');
      assert.ok(hideBtn, 'Hide button renders');
      await act(async () => hideBtn.click());

      const shiftedBtn = container.querySelector<HTMLButtonElement>('[data-back-to-top]');
      assert.ok(shiftedBtn, 'Back to top remains visible above UndoToast');
      assert.ok(shiftedBtn.className.includes('bottom-24'), 'Back to top shifts above UndoToast');

      // Open Wallet modal -> Back to top hides
      const walletBtn = container.querySelector<HTMLButtonElement>('button[aria-label^="Wallet "]');
      assert.ok(walletBtn, 'Wallet button renders');
      await act(async () => walletBtn.click());
      assert.equal(container.querySelector('[data-back-to-top]'), null, 'Back to top hides while modal is open');
    } finally {
      await act(async () => root.unmount());
      container.remove();
    }
  });

  it('skips disabled, hidden, aria-hidden, and inert prior targets on locationNotice dismiss while preserving preventScroll', async () => {
    Object.defineProperty(navigator, 'geolocation', {
      configurable: true,
      value: {
        getCurrentPosition(_ok: unknown, err: (e: { code: number; PERMISSION_DENIED: number }) => void) {
          err({ code: 1, PERMISSION_DENIED: 1 });
        },
      },
    });

    const scrollCalls: unknown[] = [];
    window.scrollTo = ((...args: unknown[]) => {
      scrollCalls.push(args);
    }) as typeof window.scrollTo;

    const container = document.createElement('div');
    document.body.appendChild(container);
    const root = createRoot(container);

    try {
      await act(async () => root.render(<App />));

      const mainEl = container.querySelector<HTMLElement>('main#main-content')!;
      assert.ok(mainEl, 'main#main-content renders');

      const mainFocusArgs: unknown[][] = [];
      const nativeMainFocus = mainEl.focus.bind(mainEl);
      mainEl.focus = ((...args: [FocusOptions?]) => {
        mainFocusArgs.push(args);
        nativeMainFocus(...args);
      }) as HTMLElement['focus'];

      const nearMeBtn = container.querySelector<HTMLButtonElement>('button[aria-label="Near Me"]')!;
      const nearMeParent = nearMeBtn.parentElement!;

      const cases: Array<{ label: string; mutate: () => void; cleanup: () => void }> = [
        {
          label: 'disabled',
          mutate: () => {
            nearMeBtn.disabled = true;
          },
          cleanup: () => {
            nearMeBtn.disabled = false;
          },
        },
        {
          label: 'hidden',
          mutate: () => {
            nearMeBtn.hidden = true;
          },
          cleanup: () => {
            nearMeBtn.hidden = false;
          },
        },
        {
          label: 'aria-hidden',
          mutate: () => {
            nearMeBtn.setAttribute('aria-hidden', 'true');
          },
          cleanup: () => {
            nearMeBtn.removeAttribute('aria-hidden');
          },
        },
        {
          label: 'inert ancestor',
          mutate: () => {
            nearMeParent.setAttribute('inert', '');
          },
          cleanup: () => {
            nearMeParent.removeAttribute('inert');
          },
        },
      ];

      for (const testCase of cases) {
        mainFocusArgs.length = 0;

        // Open locationNotice via Near Me button
        nearMeBtn.focus();
        await act(async () => {
          nearMeBtn.click();
        });

        const dismissBtn = container.querySelector<HTMLButtonElement>(
          'button[aria-label="Dismiss location notice"]'
        )!;
        assert.ok(dismissBtn, `dismiss button renders for ${testCase.label} case`);

        // Move focus from Near Me into the notice so Near Me is captured as prevFocus
        await act(async () => {
          dismissBtn.focus();
        });

        // Make prior target unfocusable before dismissing
        testCase.mutate();
        await act(async () => {
          dismissBtn.click();
        });

        assert.equal(
          document.activeElement,
          mainEl,
          `skips ${testCase.label} prior target and falls back to main#main-content`
        );
        assert.deepEqual(
          mainFocusArgs,
          [[{ preventScroll: true }]],
          `preserves preventScroll: true when falling back for ${testCase.label}`
        );
        assert.equal(scrollCalls.length, 0, `does not scroll page for ${testCase.label}`);

        testCase.cleanup();
      }
    } finally {
      await act(async () => root.unmount());
      container.remove();
    }
  });

  it('syncs --bottom-overlay-offset for default, hasUndoToast, and measured height states and cleans up on unmount', async () => {
    let triggerResize: ((height: number) => void) | null = null;
    let disconnectCount = 0;
    let currentHeight = 36;

    class MockResizeObserver {
      private cb: ResizeObserverCallback;
      constructor(cb: ResizeObserverCallback) {
        this.cb = cb;
        triggerResize = (height: number) => {
          currentHeight = height;
          this.cb(
            [
              {
                borderBoxSize: [{ blockSize: height, inlineSize: 115 }],
                contentRect: { height } as DOMRectReadOnly,
              } as unknown as ResizeObserverEntry,
            ],
            this as unknown as ResizeObserver
          );
        };
      }
      observe(target: Element) {
        (target as HTMLElement).getBoundingClientRect = () =>
          ({ height: currentHeight } as DOMRect);
      }
      unobserve() {}
      disconnect() {
        disconnectCount += 1;
      }
    }

    (globalThis as Record<string, unknown>).ResizeObserver = MockResizeObserver;

    const container = document.createElement('div');
    document.body.appendChild(container);
    const root = createRoot(container);

    try {
      // Below threshold: uses fallback offset so first Tab past 600px clears appearing overlay
      setScrollY(0);
      await act(async () => root.render(<BackToTopButton />));
      assert.equal(
        document.documentElement.style.getPropertyValue('--bottom-overlay-offset'),
        '4.5rem',
        'sets default fallback --bottom-overlay-offset when hidden below threshold'
      );

      await act(async () => root.render(<BackToTopButton hasUndoToast />));
      assert.equal(
        document.documentElement.style.getPropertyValue('--bottom-overlay-offset'),
        '9rem',
        'increases fallback --bottom-overlay-offset when UndoToast is active'
      );

      // Past threshold: measures rendered button height + bottom inset (24px default, 96px with UndoToast)
      setScrollY(BACK_TO_TOP_SCROLL_THRESHOLD + 50);
      await act(async () => root.render(<BackToTopButton />));
      await act(async () => {
        window.dispatchEvent(new window.Event('scroll'));
      });
      await act(async () => triggerResize?.(36));
      assert.equal(
        document.documentElement.style.getPropertyValue('--bottom-overlay-offset'),
        '60px',
        'sets measured --bottom-overlay-offset for default bottom-6 + 36px button'
      );

      await act(async () => root.render(<BackToTopButton hasUndoToast />));
      await act(async () => triggerResize?.(36));
      assert.equal(
        document.documentElement.style.getPropertyValue('--bottom-overlay-offset'),
        '132px',
        'updates measured --bottom-overlay-offset for bottom-24 + 36px button when UndoToast is active'
      );

      await act(async () => root.unmount());
      assert.ok(disconnectCount >= 1, 'disconnects ResizeObserver on unmount');
      assert.equal(
        document.documentElement.style.getPropertyValue('--bottom-overlay-offset'),
        '',
        'removes --bottom-overlay-offset on unmount'
      );
    } finally {
      await act(async () => root.unmount());
      container.remove();
    }
  });

  it('hands off focus to focusTargetRef or main#main-content when scroll hides focused BackToTopButton, without moving focus from other elements', async () => {
    setScrollY(BACK_TO_TOP_SCROLL_THRESHOLD + 100);

    const container = document.createElement('div');
    document.body.appendChild(container);
    const root = createRoot(container);

    const targetMain = document.createElement('main');
    targetMain.id = 'main-content';
    targetMain.tabIndex = -1;
    document.body.appendChild(targetMain);

    const otherButton = document.createElement('button');
    otherButton.type = 'button';
    otherButton.textContent = 'Other control';
    document.body.appendChild(otherButton);

    const focusCalls: Array<FocusOptions | undefined> = [];
    const origTargetFocus = targetMain.focus.bind(targetMain);
    targetMain.focus = ((options?: FocusOptions) => {
      focusCalls.push(options);
      origTargetFocus(options);
    }) as typeof targetMain.focus;

    const focusTargetRef = { current: targetMain };

    try {
      // 1. Focused BackToTopButton hands off to focusTargetRef with preventScroll: true
      await act(async () => root.render(<BackToTopButton focusTargetRef={focusTargetRef} />));
      const btn = container.querySelector<HTMLButtonElement>('[data-back-to-top]');
      assert.ok(btn, 'BackToTopButton renders above threshold');
      btn.focus();
      assert.equal(document.activeElement, btn);

      setScrollY(200);
      await act(async () => {
        window.dispatchEvent(new window.Event('scroll'));
      });
      assert.equal(container.querySelector('[data-back-to-top]'), null, 'button hides when scrollY <= 600');
      assert.equal(document.activeElement, targetMain, 'focus transfers to focusTargetRef instead of document.body');
      assert.deepEqual(focusCalls[focusCalls.length - 1], { preventScroll: true });

      // 2. Falls back to main#main-content when focusTargetRef is omitted
      setScrollY(BACK_TO_TOP_SCROLL_THRESHOLD + 100);
      await act(async () => root.render(<BackToTopButton />));
      await act(async () => {
        window.dispatchEvent(new window.Event('scroll'));
      });
      const fallbackBtn = container.querySelector<HTMLButtonElement>('[data-back-to-top]');
      assert.ok(fallbackBtn, 'BackToTopButton reappears above threshold');
      fallbackBtn.focus();
      assert.equal(document.activeElement, fallbackBtn);

      setScrollY(0);
      await act(async () => {
        window.dispatchEvent(new window.Event('scroll'));
      });
      assert.equal(document.activeElement, targetMain, 'focus falls back to main#main-content');

      // 3. Leaves focus alone when another element is focused
      setScrollY(BACK_TO_TOP_SCROLL_THRESHOLD + 100);
      await act(async () => {
        window.dispatchEvent(new window.Event('scroll'));
      });
      otherButton.focus();
      assert.equal(document.activeElement, otherButton);

      const focusCountBefore = focusCalls.length;
      setScrollY(100);
      await act(async () => {
        window.dispatchEvent(new window.Event('scroll'));
      });
      assert.equal(document.activeElement, otherButton, 'does not steal focus from another focused control');
      assert.equal(focusCalls.length, focusCountBefore, 'does not invoke focus handoff when another control is focused');
    } finally {
      await act(async () => root.unmount());
      container.remove();
      targetMain.remove();
      otherButton.remove();
    }
  });

  it('declares scroll-margin-bottom using --bottom-overlay-offset in src/index.css without scroll-padding-bottom', () => {
    const css = readFileSync(resolve(process.cwd(), 'src/index.css'), 'utf8');
    assert.match(
      css,
      /main\s+:is\(a,\s*button,\s*input,\s*select,\s*textarea,\s*summary,\s*\[tabindex\]:not\(\[tabindex="-1"\]\)\)\s*\{[^}]*scroll-margin-bottom:\s*calc\(var\(--bottom-overlay-offset,\s*4\.5rem\)\s*\+\s*1rem\);/s,
      'src/index.css defines scroll-margin-bottom using --bottom-overlay-offset with 4.5rem fallback'
    );
    assert.doesNotMatch(
      css,
      /scroll-padding-bottom\s*:/,
      'src/index.css does not add scroll-padding-bottom'
    );
  });
});
