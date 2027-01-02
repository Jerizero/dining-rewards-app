import './domSetup';
import { describe, it, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import React, { act, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from '../src/App';
import { HiddenPlacesModal } from '../src/components/HiddenPlacesModal';
import { ImproveModal } from '../src/components/ImproveModal';
import { VenueDetailModal } from '../src/components/VenueDetailModal';
import { WalletModal } from '../src/components/WalletModal';
import { LiveRegionAnnouncer } from '../src/components/LiveRegionAnnouncer';
import { useDialogA11y } from '../src/hooks/useDialogA11y';
import { LiveAnnouncement, useLiveAnnouncer } from '../src/hooks/useLiveAnnouncer';
import { USER_CARDS, VENUES } from '../src/data/venues';
import { DEFAULT_POINT_VALUATIONS } from '../src/utils/calculator';

function setInputValue(el: HTMLInputElement | HTMLTextAreaElement, value: string) {
  const proto =
    el instanceof window.HTMLTextAreaElement
      ? window.HTMLTextAreaElement.prototype
      : window.HTMLInputElement.prototype;
  const setter = Object.getOwnPropertyDescriptor(proto, 'value')!.set!;
  setter.call(el, value);
  el.dispatchEvent(new window.Event('input', { bubbles: true }));
}

function mount(element: React.ReactElement) {
  const container = document.createElement('div');
  document.body.appendChild(container);
  const root = createRoot(container);
  return {
    container,
    root,
    render: async (el: React.ReactElement = element) => {
      await act(async () => root.render(el));
    },
    unmount: async () => {
      await act(async () => root.unmount());
      container.remove();
    },
  };
}

describe('Fallback focus restoration and persistent live regions', () => {
  beforeEach(() => {
    localStorage.clear();
  });

  afterEach(() => {
    localStorage.clear();
  });

  it('moves focus to next card, previous card, Reset All Filters on VenueCard Hide and restores focus on Undo', async () => {
    const view = mount(<App />);
    await view.render();

    try {
      // Narrow the feed via search to a unique venue name so we can test empty state cleanly,
      // after first testing next/previous focus in the default feed.
      const cards = () => Array.from(view.container.querySelectorAll<HTMLElement>('main article'));
      const firstId = cards()[0].querySelector('[data-venue-primary-link]')!.getAttribute('data-venue-primary-link')!;
      const secondId = cards()[1].querySelector('[data-venue-primary-link]')!.getAttribute('data-venue-primary-link')!;
      const firstName = cards()[0].querySelector('h2')!.textContent!.trim();

      // Persistent status region is mounted before any hide action
      const statusRegion = view.container.querySelector('.sr-only[role="status"][aria-live="polite"][aria-atomic="true"]');
      assert.ok(statusRegion, 'persistent polite status region is mounted in App');

      // Hide first card -> focus moves to second card's primary link
      const firstHideBtn = cards()[0].querySelector<HTMLButtonElement>('button[aria-label^="Hide "]')!;
      firstHideBtn.focus();
      await act(async () => {
        firstHideBtn.click();
      });

      assert.notEqual(document.activeElement, document.body, 'focus never resets to document.body after Hide');
      assert.equal(
        (document.activeElement as HTMLElement)?.getAttribute('data-venue-primary-link'),
        secondId,
        'focus moves to the next venue card primary link'
      );
      assert.ok(
        statusRegion.textContent?.includes(firstName),
        'persistent live region announces hidden venue name'
      );
      assert.equal(
        view.container.querySelectorAll('[role="status"]').length,
        2,
        'only feed results summary and App persistent live region have role="status" while UndoToast is mounted'
      );

      // Click Undo in UndoToast -> restores venue and returns focus to its primary link
      const undoBtn = Array.from(view.container.querySelectorAll<HTMLButtonElement>('button')).find(
        (b) => b.textContent?.trim() === 'Undo'
      )!;
      assert.ok(undoBtn, 'Undo button renders in UndoToast');
      undoBtn.focus();
      await act(async () => {
        undoBtn.click();
      });

      assert.equal(
        (document.activeElement as HTMLElement)?.getAttribute('data-venue-primary-link'),
        firstId,
        'Undo restores focus to the unhidden venue card primary link'
      );

      // Filter to a unique venue so hiding it empties the feed -> focus moves to Reset All Filters
      const uniqueVenue = VENUES.find((v) => VENUES.filter((o) => o.name === v.name).length === 1)!;
      const searchInput = view.container.querySelector<HTMLInputElement>('search input[type="text"], search input[type="search"], search input')!;
      await act(async () => {
        setInputValue(searchInput, uniqueVenue.name);
      });

      // Hide all matching cards one by one (usually 1); if >1, hiding last moves to previous first
      while (cards().length > 1) {
        const currentCards = cards();
        const prevId = currentCards[currentCards.length - 2]
          .querySelector('[data-venue-primary-link]')!
          .getAttribute('data-venue-primary-link')!;
        const lastHideBtn = currentCards[currentCards.length - 1].querySelector<HTMLButtonElement>(
          'button[aria-label^="Hide "]'
        )!;
        lastHideBtn.focus();
        await act(async () => {
          lastHideBtn.click();
        });
        assert.equal(
          (document.activeElement as HTMLElement)?.getAttribute('data-venue-primary-link'),
          prevId,
          'hiding last card moves focus to previous card primary link'
        );
      }

      assert.equal(cards().length, 1, 'one card remains before emptying feed');
      const onlyHideBtn = cards()[0].querySelector<HTMLButtonElement>('button[aria-label^="Hide "]')!;
      onlyHideBtn.focus();
      await act(async () => {
        onlyHideBtn.click();
      });

      assert.equal(
        document.activeElement?.textContent?.trim(),
        'Unhide 1 matching spot',
        'hiding the last remaining card moves focus to the first recovery action button'
      );
    } finally {
      await view.unmount();
    }
  });

  it('recovers focus and announces status on HiddenPlacesModal Unhide and restores Header fallback on Unhide All / empty close', async () => {
    const view = mount(<App />);
    await view.render();

    try {
      // Hide 3 venues so HiddenPlacesModal has 3 rows
      for (let i = 0; i < 3; i++) {
        const hideBtn = view.container.querySelector<HTMLButtonElement>('main article button[aria-label^="Hide "]')!;
        await act(async () => {
          hideBtn.click();
        });
      }

      const hiddenTrigger = view.container.querySelector<HTMLButtonElement>(
        'header button[aria-label*="hidden"]'
      )!;
      assert.ok(hiddenTrigger, 'Header hidden places button renders');
      hiddenTrigger.focus();
      await act(async () => {
        hiddenTrigger.click();
      });

      const dialog = view.container.querySelector<HTMLElement>('[role="dialog"]')!;
      assert.ok(dialog, 'HiddenPlacesModal opens');
      const liveRegion = dialog.querySelector('[role="status"][aria-live="polite"][aria-atomic="true"]')!;
      assert.ok(liveRegion, 'HiddenPlacesModal mounts a persistent role=status live region');

      const unhideButtons = () =>
        Array.from(dialog.querySelectorAll<HTMLButtonElement>('button[aria-label^="Unhide "]'));

      assert.equal(unhideButtons().length, 3);
      const firstLabel = unhideButtons()[0].getAttribute('aria-label')!;
      const secondLabel = unhideButtons()[1].getAttribute('aria-label')!;
      const thirdLabel = unhideButtons()[2].getAttribute('aria-label')!;

      // Unhide row 0 -> focus moves to row 1 (now index 0)
      unhideButtons()[0].focus();
      await act(async () => {
        unhideButtons()[0].click();
      });
      assert.equal(
        (document.activeElement as HTMLElement)?.getAttribute('aria-label'),
        secondLabel,
        'Unhiding first row moves focus to next Unhide button'
      );
      assert.ok(
        liveRegion.textContent?.includes(firstLabel.replace(/^Unhide /, '')),
        'live region announces restored venue name'
      );

      // Unhide last row (now index 1, thirdLabel) -> focus moves to previous row (secondLabel)
      unhideButtons()[1].focus();
      await act(async () => {
        unhideButtons()[1].click();
      });
      assert.equal(
        (document.activeElement as HTMLElement)?.getAttribute('aria-label'),
        secondLabel,
        'Unhiding last row moves focus to previous Unhide button'
      );
      assert.ok(
        liveRegion.textContent?.includes(thirdLabel.replace(/^Unhide /, '')),
        'live region announces restored last venue name'
      );

      // Unhide final row -> modal auto-closes and focus moves to restored venue primary link (never document.body)
      unhideButtons()[0].focus();
      await act(async () => {
        unhideButtons()[0].click();
      });
      assert.equal(
        view.container.querySelector('[role="dialog"]'),
        null,
        'Unhiding final row auto-closes HiddenPlacesModal'
      );
      assert.notEqual(document.activeElement, document.body, 'unhiding final row does not reset focus to body');
      assert.ok(
        (document.activeElement as HTMLElement)?.hasAttribute('data-venue-primary-link'),
        'unhiding final row moves focus to restored venue primary link'
      );

      // Hide 2 venues again and test Unhide All Places
      for (let i = 0; i < 2; i++) {
        const hideBtn = view.container.querySelector<HTMLButtonElement>('main article button[aria-label^="Hide "]')!;
        await act(async () => {
          hideBtn.click();
        });
      }
      const hiddenTrigger2 = view.container.querySelector<HTMLButtonElement>(
        'header button[aria-label*="hidden"]'
      )!;
      hiddenTrigger2.focus();
      await act(async () => {
        hiddenTrigger2.click();
      });

      const restoreAllBtn = Array.from(
        view.container.querySelectorAll<HTMLButtonElement>('[role="dialog"] button')
      ).find((b) => b.textContent?.includes('Unhide All Places'))!;
      assert.ok(restoreAllBtn, 'Unhide All Places button renders');
      restoreAllBtn.focus();
      await act(async () => {
        restoreAllBtn.click();
      });

      assert.notEqual(document.activeElement, document.body, 'Unhide All Places never resets focus to body');
      assert.ok(
        (document.activeElement as HTMLElement)?.hasAttribute('data-venue-primary-link'),
        'Unhide All Places focuses first restored venue primary link in feed order'
      );
    } finally {
      await view.unmount();
    }
  });

  it('falls back to main landmark or first header button in useDialogA11y when trigger unmounts', async () => {
    function Harness({ withMain }: { withMain: boolean }) {
      const [open, setOpen] = useState(false);
      const [showTrigger, setShowTrigger] = useState(true);
      const dialogRef = useRef<HTMLDivElement>(null);

      useDialogA11y({
        isOpen: open,
        onClose: () => setOpen(false),
        containerRef: dialogRef,
      });

      return (
        <div>
          <header>
            <button type="button" aria-label="Header first">First</button>
          </header>
          {withMain && <main id="main-content" tabIndex={-1}>Main</main>}
          {showTrigger && (
            <button
              type="button"
              aria-label="Open test dialog"
              onClick={() => setOpen(true)}
            >
              Open
            </button>
          )}
          {open && (
            <div ref={dialogRef} role="dialog" tabIndex={-1}>
              <button
                type="button"
                aria-label="Close and drop trigger"
                onClick={() => {
                  setShowTrigger(false);
                  setOpen(false);
                }}
              >
                Close
              </button>
            </div>
          )}
        </div>
      );
    }

    // With <main id="main-content" tabIndex={-1}>
    const viewWithMain = mount(<Harness withMain />);
    await viewWithMain.render();
    try {
      const trigger = viewWithMain.container.querySelector<HTMLButtonElement>('button[aria-label="Open test dialog"]')!;
      trigger.focus();
      await act(async () => trigger.click());
      const closeBtn = viewWithMain.container.querySelector<HTMLButtonElement>('button[aria-label="Close and drop trigger"]')!;
      closeBtn.focus();
      await act(async () => closeBtn.click());
      assert.equal(document.activeElement?.id, 'main-content', 'falls back to main landmark when trigger unmounts');
    } finally {
      await viewWithMain.unmount();
    }

    // Without <main> -> falls back to first focusable header control
    const viewHeaderOnly = mount(<Harness withMain={false} />);
    await viewHeaderOnly.render();
    try {
      const trigger = viewHeaderOnly.container.querySelector<HTMLButtonElement>('button[aria-label="Open test dialog"]')!;
      trigger.focus();
      await act(async () => trigger.click());
      const closeBtn = viewHeaderOnly.container.querySelector<HTMLButtonElement>('button[aria-label="Close and drop trigger"]')!;
      closeBtn.focus();
      await act(async () => closeBtn.click());
      assert.equal(
        (document.activeElement as HTMLElement)?.getAttribute('aria-label'),
        'Header first',
        'falls back to first focusable header control when main is absent'
      );
    } finally {
      await viewHeaderOnly.unmount();
    }
  });

  it('moves focus to Done and announces issue identifier on ImproveModal submit, and announces Copy report success/failure without losing focus', async () => {
    const originalFetch = globalThis.fetch;
    const originalClipboard = navigator.clipboard;
    const originalExecCommand = document.execCommand;

    const view = mount(
      <ImproveModal isOpen onClose={() => {}} surface="header" itemId="global" />
    );

    try {
      // 1. Successful submission -> focus moves to Done, live region announces identifier
      globalThis.fetch = (async () =>
        new Response(
          JSON.stringify({ ok: true, issue: { identifier: 'JER-999', url: 'https://linear.app/jer/issue/JER-999' } }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        )) as typeof fetch;

      await view.render();
      const dialog = document.querySelector<HTMLElement>('[role="dialog"]')!;
      const liveRegion = dialog.querySelector('[role="status"][aria-live="polite"][aria-atomic="true"]')!;
      assert.ok(liveRegion, 'ImproveModal mounts a persistent role=status region');

      const textarea = dialog.querySelector<HTMLTextAreaElement>('textarea')!;
      await act(async () => setInputValue(textarea, 'Bilt multiplier updated'));

      const submitBtn = dialog.querySelector<HTMLButtonElement>('button[type="submit"]')!;
      submitBtn.focus();
      await act(async () => {
        submitBtn.click();
      });

      assert.equal(document.activeElement?.textContent?.trim(), 'Done', 'focus moves to Done button after submit');
      assert.ok(
        liveRegion.textContent?.includes('JER-999'),
        'persistent role=status region announces submitted issue identifier'
      );

      // 2. Failed submission + Copy report success and failure
      globalThis.fetch = (async () =>
        new Response(JSON.stringify({ ok: false, error: 'Unavailable' }), {
          status: 503,
          headers: { 'Content-Type': 'application/json' },
        })) as typeof fetch;

      await view.render(<ImproveModal isOpen={false} onClose={() => {}} surface="header" itemId="global" />);
      await view.render(<ImproveModal isOpen onClose={() => {}} surface="header" itemId="global" />);

      const dialog2 = document.querySelector<HTMLElement>('[role="dialog"]')!;
      const liveRegion2 = dialog2.querySelector('[role="status"][aria-live="polite"][aria-atomic="true"]')!;
      const textarea2 = dialog2.querySelector<HTMLTextAreaElement>('textarea')!;
      await act(async () => setInputValue(textarea2, 'Test fallback copy'));

      const submitBtn2 = dialog2.querySelector<HTMLButtonElement>('button[type="submit"]')!;
      await act(async () => submitBtn2.click());

      const copyBtn = Array.from(dialog2.querySelectorAll<HTMLButtonElement>('button')).find((b) =>
        b.textContent?.includes('Copy report')
      )!;
      assert.ok(copyBtn, 'Copy report button renders on failure');

      // Copy success via clipboard API
      Object.defineProperty(navigator, 'clipboard', {
        value: { writeText: async () => {} },
        configurable: true,
      });
      copyBtn.focus();
      await act(async () => copyBtn.click());
      assert.equal(document.activeElement, copyBtn, 'focus remains on Copy report button after copy success');
      assert.equal(liveRegion2.textContent?.trim(), 'Copied report', 'live region announces Copied report');

      // Copy failure (clipboard rejects + execCommand returns false)
      Object.defineProperty(navigator, 'clipboard', {
        value: {
          writeText: async () => {
            throw new Error('denied');
          },
        },
        configurable: true,
      });
      document.execCommand = () => false;
      copyBtn.focus();
      await act(async () => copyBtn.click());
      assert.equal(document.activeElement, copyBtn, 'focus remains on Copy report button after copy failure');
      assert.ok(
        liveRegion2.textContent?.includes('Could not copy report'),
        'live region announces copy failure'
      );
    } finally {
      globalThis.fetch = originalFetch;
      Object.defineProperty(navigator, 'clipboard', {
        value: originalClipboard,
        configurable: true,
      });
      document.execCommand = originalExecCommand;
      await view.unmount();
    }
  });

  it('replaces the live-region DOM node on consecutive identical hide and unhide announcements', async () => {
    // 1. App persistent live region: hide venue A -> unhide via HiddenPlacesModal -> hide venue A again
    //    (feedStatus still holds `Hidden "<name>"`, so the second hide sets the identical string).
    const view = mount(<App />);
    await view.render();

    try {
      const appStatusRegion = view.container.querySelector(
        '.sr-only[role="status"][aria-live="polite"][aria-atomic="true"]'
      )!;
      assert.ok(appStatusRegion, 'App persistent live region is mounted');

      const firstCard = view.container.querySelector<HTMLElement>('main article')!;
      const venueName = firstCard.querySelector('h2')!.textContent!.trim();
      const firstHideBtn = firstCard.querySelector<HTMLButtonElement>('button[aria-label^="Hide "]')!;

      await act(async () => {
        firstHideBtn.click();
      });
      const firstHideNode = appStatusRegion.querySelector('span');
      assert.ok(firstHideNode, 'first hide renders a keyed span inside the persistent live region');
      assert.equal(firstHideNode.textContent, `Hidden "${venueName}"`);

      // Restore the venue via HiddenPlacesModal (without dismissing UndoToast or changing App feedStatus)
      const hiddenTrigger = view.container.querySelector<HTMLButtonElement>(
        'header button[aria-label*="hidden"]'
      )!;
      await act(async () => {
        hiddenTrigger.click();
      });
      const modalUnhideBtn = view.container.querySelector<HTMLButtonElement>(
        `[role="dialog"] button[aria-label="Unhide ${venueName}"]`
      )!;
      await act(async () => {
        modalUnhideBtn.click();
      });
      assert.equal(
        view.container.querySelector('[role="dialog"]'),
        null,
        'HiddenPlacesModal auto-closes after unhiding the only hidden venue'
      );

      // Hide the same venue again -> identical text, must mount a new keyed span
      const secondHideBtn = view.container.querySelector<HTMLButtonElement>(
        `main article button[aria-label="Hide ${venueName}"]`
      )!;
      await act(async () => {
        secondHideBtn.click();
      });
      const secondHideNode = appStatusRegion.querySelector('span');
      assert.ok(secondHideNode, 'second hide renders a keyed span inside the persistent live region');
      assert.equal(secondHideNode.textContent, `Hidden "${venueName}"`);
      assert.notEqual(
        secondHideNode,
        firstHideNode,
        'consecutive identical hide message replaces the live-region child node so screen readers announce it'
      );
    } finally {
      await view.unmount();
    }

    // 2. HiddenPlacesModal persistent live region: unhide two same-named chain branches in a row
    const baseVenue = VENUES[0];
    const duplicateBranchA = { ...baseVenue, id: 'dup-branch-a', name: "Joe's Pizza" };
    const duplicateBranchB = { ...baseVenue, id: 'dup-branch-b', name: "Joe's Pizza" };

    function DuplicateModalHarness() {
      const [hidden, setHidden] = useState([duplicateBranchA, duplicateBranchB]);
      return (
        <HiddenPlacesModal
          isOpen
          onClose={() => {}}
          hiddenVenues={hidden}
          onUnhide={(id) => setHidden((prev) => prev.filter((v) => v.id !== id))}
          onRestoreAll={() => setHidden([])}
        />
      );
    }

    const modalView = mount(<DuplicateModalHarness />);
    await modalView.render();

    try {
      const dialog = modalView.container.querySelector<HTMLElement>('[role="dialog"]')!;
      const modalLiveRegion = dialog.querySelector(
        '[role="status"][aria-live="polite"][aria-atomic="true"]'
      )!;
      const unhideButtons = () =>
        Array.from(
          dialog.querySelectorAll<HTMLButtonElement>('button[aria-label="Unhide Joe\'s Pizza"]')
        );
      assert.equal(unhideButtons().length, 2, 'both same-named branches render in HiddenPlacesModal');

      await act(async () => {
        unhideButtons()[0].click();
      });
      const firstUnhideNode = modalLiveRegion.querySelector('span');
      assert.ok(firstUnhideNode, 'first unhide renders a keyed span inside modal live region');
      assert.equal(firstUnhideNode.textContent, "Restored Joe's Pizza to feed");

      await act(async () => {
        unhideButtons()[0].click();
      });
      const secondUnhideNode = modalLiveRegion.querySelector('span');
      assert.ok(secondUnhideNode, 'second unhide renders a keyed span inside modal live region');
      assert.equal(secondUnhideNode.textContent, "Restored Joe's Pizza to feed");
      assert.notEqual(
        secondUnhideNode,
        firstUnhideNode,
        'unhiding a second same-named venue replaces the modal live-region child node'
      );
    } finally {
      await modalView.unmount();
    }
  });

  it('clears submittedIssue on close so reopening ImproveModal never focuses stale Done button', async () => {
    const originalFetch = globalThis.fetch;
    globalThis.fetch = (async () =>
      new Response(
        JSON.stringify({ ok: true, issue: { identifier: 'JER-998', url: 'https://linear.app/jer/issue/JER-998' } }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      )) as typeof fetch;

    const trigger = document.createElement('button');
    trigger.type = 'button';
    trigger.textContent = 'Open Improve';
    document.body.appendChild(trigger);

    const view = mount(
      <ImproveModal isOpen onClose={() => {}} surface="header" itemId="global" />
    );

    try {
      trigger.focus();
      await view.render();

      const dialog = document.querySelector<HTMLElement>('[role="dialog"]')!;
      const textarea = dialog.querySelector<HTMLTextAreaElement>('textarea')!;
      await act(async () => setInputValue(textarea, 'Test reopen after submit'));

      const submitBtn = dialog.querySelector<HTMLButtonElement>('button[type="submit"]')!;
      await act(async () => submitBtn.click());
      assert.equal(document.activeElement?.textContent?.trim(), 'Done');

      // Close the modal
      await view.render(
        <ImproveModal isOpen={false} onClose={() => {}} surface="header" itemId="global" />
      );
      assert.equal(document.querySelector('[role="dialog"]'), null, 'dialog unmounts on close');

      // Reopen the modal: stale Done button must not render or capture focus
      trigger.focus();
      let rafCallback: FrameRequestCallback | null = null;
      const originalRaf = window.requestAnimationFrame;
      window.requestAnimationFrame = ((cb: FrameRequestCallback) => {
        rafCallback = cb;
        return 1;
      }) as typeof window.requestAnimationFrame;

      try {
        await view.render(
          <ImproveModal isOpen onClose={() => {}} surface="header" itemId="global" />
        );

        const reopenedDialog = document.querySelector<HTMLElement>('[role="dialog"]')!;
        const doneButtons = Array.from(reopenedDialog.querySelectorAll('button')).filter(
          (b) => b.textContent?.trim() === 'Done'
        );
        assert.equal(doneButtons.length, 0, 'stale Done button does not render when reopening');
        const reopenedTextarea = reopenedDialog.querySelector<HTMLTextAreaElement>('textarea');
        assert.ok(reopenedTextarea, 'feedback form textarea renders immediately on reopen');

        // Run useDialogA11y's animation frame and verify focus moves to textarea (not body)
        assert.ok(rafCallback, 'useDialogA11y scheduled initial focus animation frame');
        await act(async () => {
          rafCallback!(0);
        });
        assert.equal(
          document.activeElement,
          reopenedTextarea,
          'reopening after submit focuses the textarea without dropping focus to body'
        );
      } finally {
        window.requestAnimationFrame = originalRaf;
      }
    } finally {
      globalThis.fetch = originalFetch;
      await view.unmount();
      trigger.remove();
    }
  });

  it('restores focus to prior venue link or main#main-content when dismissing UndoToast from inside, and keeps focus on venue card on outside Escape', async () => {
    const view = mount(<App />);
    await view.render();

    try {
      const getCards = () => Array.from(view.container.querySelectorAll<HTMLElement>('main article'));
      const hideFirstVenue = async () => {
        const hideBtn = getCards()[0].querySelector<HTMLButtonElement>('button[aria-label^="Hide "]')!;
        hideBtn.focus();
        await act(async () => {
          hideBtn.click();
        });
      };
      const getUndoBtn = () =>
        Array.from(view.container.querySelectorAll<HTMLButtonElement>('button')).find(
          (b) => b.textContent?.trim() === 'Undo'
        );
      const getDismissBtn = () =>
        view.container.querySelector<HTMLButtonElement>('button[aria-label="Dismiss notification"]');

      // 1. Dismiss notification button click restores focus to previously focused venue link
      await hideFirstVenue();
      const cardLink1 = document.activeElement as HTMLAnchorElement;
      assert.ok(cardLink1.hasAttribute('data-venue-primary-link'), 'focus starts on next venue primary link');
      const dismissBtn1 = getDismissBtn()!;
      await act(async () => {
        dismissBtn1.focus();
        dismissBtn1.click();
      });
      assert.equal(getDismissBtn(), null, 'UndoToast unmounts on Dismiss click');
      assert.equal(document.activeElement, cardLink1, 'Dismiss click restores focus to prior venue link');

      // 2. Escape on Undo button restores focus to previously focused venue link
      await hideFirstVenue();
      const cardLink2 = document.activeElement as HTMLAnchorElement;
      assert.ok(cardLink2.hasAttribute('data-venue-primary-link'));
      const undoBtn2 = getUndoBtn()!;
      await act(async () => {
        undoBtn2.focus();
        window.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
      });
      assert.equal(getDismissBtn(), null, 'UndoToast unmounts on Escape from Undo');
      assert.equal(document.activeElement, cardLink2, 'Escape on Undo restores focus to prior venue link');

      // 3. Escape on Dismiss notification after moving from Undo preserves prior venue link
      await hideFirstVenue();
      const cardLink3 = document.activeElement as HTMLAnchorElement;
      assert.ok(cardLink3.hasAttribute('data-venue-primary-link'));
      const undoBtn3 = getUndoBtn()!;
      const dismissBtn3 = getDismissBtn()!;
      await act(async () => {
        undoBtn3.focus();
        dismissBtn3.focus();
        window.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
      });
      assert.equal(getDismissBtn(), null, 'UndoToast unmounts on Escape from Dismiss');
      assert.equal(
        document.activeElement,
        cardLink3,
        'Escape on Dismiss after tabbing from Undo restores focus to prior venue link'
      );

      // 4. Direct focus/dismiss without outside relatedTarget falls back to main#main-content
      await hideFirstVenue();
      const dismissBtn4 = getDismissBtn()!;
      await act(async () => {
        (document.activeElement as HTMLElement)?.blur();
        dismissBtn4.focus();
        dismissBtn4.click();
      });
      assert.equal(getDismissBtn(), null, 'UndoToast unmounts on direct Dismiss click');
      assert.equal(
        document.activeElement?.id,
        'main-content',
        'falls back to main#main-content when no outside prior focus exists'
      );

      // 5. Escape while focused on a venue card dismisses UndoToast without moving focus
      await hideFirstVenue();
      const cardLink5 = document.activeElement as HTMLAnchorElement;
      assert.ok(cardLink5.hasAttribute('data-venue-primary-link'));
      await act(async () => {
        window.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
      });
      assert.equal(getDismissBtn(), null, 'UndoToast unmounts on Escape from venue card');
      assert.equal(
        document.activeElement,
        cardLink5,
        'Escape from venue card dismisses UndoToast without moving focus'
      );
    } finally {
      await view.unmount();
    }
  });

  it('exposes role="status" and aria-atomic="true" on feed results summary and updates full text across filtering, pagination, and zero-result states', async () => {
    const view = mount(<App />);
    await view.render();

    const setSelectValue = (el: HTMLSelectElement, value: string) => {
      const setter = Object.getOwnPropertyDescriptor(window.HTMLSelectElement.prototype, 'value')!.set!;
      setter.call(el, value);
      el.dispatchEvent(new window.Event('change', { bubbles: true }));
    };

    try {
      const summary = view.container.querySelector<HTMLSpanElement>('main span[role="status"]');
      assert.ok(summary, 'feed results summary renders with role="status"');
      assert.equal(summary.getAttribute('aria-live'), 'polite', 'feed results summary uses aria-live="polite"');
      assert.equal(summary.getAttribute('aria-atomic'), 'true', 'feed results summary uses aria-atomic="true"');

      const totalCount = VENUES.length;
      const initialVisible = Math.min(40, totalCount);
      assert.equal(
        summary.textContent?.trim(),
        `Showing ${initialVisible} of ${totalCount} spots sorted by highest reward`,
        'initial summary shows default visible and total venue counts'
      );

      // Pagination: Load 40 More Spots updates the summary counts
      if (totalCount > 40) {
        const loadMoreBtn = Array.from(view.container.querySelectorAll<HTMLButtonElement>('main button')).find((b) =>
          b.textContent?.includes('Load 40 More Spots')
        );
        assert.ok(loadMoreBtn, 'Load 40 More Spots button renders when feed exceeds 40 venues');
        await act(async () => {
          loadMoreBtn.click();
        });
        assert.equal(
          summary.textContent?.trim(),
          `Showing ${Math.min(80, totalCount)} of ${totalCount} spots sorted by highest reward`,
          'pagination updates visible count in feed results summary'
        );
      }

      // Rewards platform filtering: updates counts and platform sort description
      const programSelect = view.container.querySelector<HTMLSelectElement>('select[aria-label="Rewards Program"]')!;
      assert.ok(programSelect, 'Rewards Program select renders');
      await act(async () => {
        setSelectValue(programSelect, 'inKind');
      });
      const inKindTotal = VENUES.filter((v) => v.inKind?.available).length;
      assert.equal(
        summary.textContent?.trim(),
        `Showing ${Math.min(40, inKindTotal)} of ${inKindTotal} spots sorted by highest inKind reward`,
        'rewards platform filter updates summary counts and sort label'
      );

      // Reset platform back to All before search filtering
      await act(async () => {
        setSelectValue(programSelect, 'all');
      });

      // Search filtering: narrows to matching venue(s)
      const uniqueVenue = VENUES.find((v) => VENUES.filter((o) => o.name === v.name).length === 1)!;
      const searchInput = view.container.querySelector<HTMLInputElement>(
        'input[aria-label="Search spot, dish, or neighborhood"]'
      )!;
      assert.ok(searchInput, 'search input renders');
      await act(async () => {
        setInputValue(searchInput, uniqueVenue.name);
      });
      const matchedCount = view.container.querySelectorAll('main article').length;
      assert.ok(matchedCount >= 1 && matchedCount < totalCount, 'search narrows visible venue cards');
      assert.equal(
        summary.textContent?.trim(),
        `Showing ${matchedCount} of ${matchedCount} spots sorted by highest reward`,
        'search filter updates full summary text'
      );

      // Zero-result state: announces 0 of 0 spots cleanly
      await act(async () => {
        setInputValue(searchInput, 'zzzz-no-venue-matches-this-query');
      });
      assert.equal(
        summary.textContent?.trim(),
        'Showing 0 of 0 spots sorted by highest reward',
        'zero-result search updates full summary text to 0 of 0 spots'
      );
    } finally {
      await view.unmount();
    }
  });

  it('keeps all four modals open on inside-to-backdrop drag while preserving direct backdrop click, close button, Escape, and focus restoration', async () => {
    const dragInsideToBackdrop = (inside: HTMLElement, backdrop: HTMLElement) => {
      inside.dispatchEvent(new window.MouseEvent('mousedown', { bubbles: true, button: 0 }));
      backdrop.dispatchEvent(new window.MouseEvent('mouseup', { bubbles: true, button: 0 }));
      backdrop.dispatchEvent(new window.MouseEvent('click', { bubbles: true, button: 0 }));
    };

    const clickBackdrop = (backdrop: HTMLElement, button = 0) => {
      backdrop.dispatchEvent(new window.MouseEvent('mousedown', { bubbles: true, button }));
      backdrop.dispatchEvent(new window.MouseEvent('mouseup', { bubbles: true, button }));
      backdrop.dispatchEvent(new window.MouseEvent('click', { bubbles: true, button }));
    };

    type ModalCase = {
      name: string;
      closeButtonSelector: string;
      insideSelector: string;
      renderModal: (isOpen: boolean, onClose: () => void) => React.ReactElement;
    };

    const sampleVenue = VENUES[0];
    const cases: ModalCase[] = [
      {
        name: 'ImproveModal',
        closeButtonSelector: 'button[aria-label="Close feedback modal"]',
        insideSelector: '#improve-note-input',
        renderModal: (isOpen, onClose) => (
          <ImproveModal isOpen={isOpen} onClose={onClose} surface="header" itemId="global" />
        ),
      },
      {
        name: 'VenueDetailModal',
        closeButtonSelector: 'button[aria-label="Close details"]',
        insideSelector: '#venue-detail-title',
        renderModal: (isOpen, onClose) => (
          <VenueDetailModal
            venue={isOpen ? sampleVenue : null}
            userCards={USER_CARDS}
            isRentDay={false}
            onClose={onClose}
          />
        ),
      },
      {
        name: 'WalletModal',
        closeButtonSelector: 'button[aria-label="Close card wallet dialog"]',
        insideSelector: '#wallet-modal-title',
        renderModal: (isOpen, onClose) => (
          <WalletModal
            isOpen={isOpen}
            onClose={onClose}
            cards={USER_CARDS}
            valuations={DEFAULT_POINT_VALUATIONS}
            onToggleCard={() => {}}
            onUpdateCardMultiplier={() => {}}
            onAddCustomCard={() => {}}
            onDeleteCustomCard={() => {}}
            onUpdateValuations={() => {}}
          />
        ),
      },
      {
        name: 'HiddenPlacesModal',
        closeButtonSelector: 'button[aria-label="Close hidden places dialog"]',
        insideSelector: '#hidden-places-title',
        renderModal: (isOpen, onClose) => (
          <HiddenPlacesModal
            isOpen={isOpen}
            onClose={onClose}
            hiddenVenues={[sampleVenue]}
            onUnhide={() => {}}
            onRestoreAll={() => {}}
          />
        ),
      },
    ];

    for (const modalCase of cases) {
      function Harness() {
        const [isOpen, setIsOpen] = useState(false);
        return (
          <div>
            <button type="button" data-open-trigger onClick={() => setIsOpen(true)}>
              Open {modalCase.name}
            </button>
            {modalCase.renderModal(isOpen, () => setIsOpen(false))}
          </div>
        );
      }

      const view = mount(<Harness />);
      await view.render();

      try {
        const trigger = view.container.querySelector<HTMLButtonElement>('button[data-open-trigger]')!;
        const openModal = async () => {
          trigger.focus();
          await act(async () => {
            trigger.click();
          });
          const dialog = document.querySelector<HTMLElement>('[role="dialog"]');
          assert.ok(dialog, `${modalCase.name} opens`);
          return dialog;
        };

        // 1. Inside-to-backdrop drag must NOT close the modal
        let dialog = await openModal();
        const insideEl = dialog.querySelector<HTMLElement>(modalCase.insideSelector)!;
        assert.ok(insideEl, `${modalCase.name} renders inner element`);
        await act(async () => {
          dragInsideToBackdrop(insideEl, dialog);
        });
        assert.ok(
          document.querySelector('[role="dialog"]'),
          `${modalCase.name} stays open after dragging from inside onto the backdrop`
        );

        // 2. Non-primary (right-click) on backdrop must NOT close or arm a later click
        await act(async () => {
          clickBackdrop(dialog, 2);
        });
        assert.ok(
          document.querySelector('[role="dialog"]'),
          `${modalCase.name} stays open after right-click on backdrop`
        );

        // 3. Direct primary click on backdrop closes modal and restores focus to trigger
        const closeBtnBeforeBackdrop = dialog.querySelector<HTMLButtonElement>(modalCase.closeButtonSelector)!;
        closeBtnBeforeBackdrop.focus();
        await act(async () => {
          clickBackdrop(dialog, 0);
        });
        assert.equal(
          document.querySelector('[role="dialog"]'),
          null,
          `${modalCase.name} closes on direct primary backdrop click`
        );
        assert.equal(
          document.activeElement,
          trigger,
          `${modalCase.name} restores focus to trigger after direct backdrop click`
        );

        // 4. Close button still closes modal and restores focus
        dialog = await openModal();
        const closeBtn = dialog.querySelector<HTMLButtonElement>(modalCase.closeButtonSelector)!;
        closeBtn.focus();
        await act(async () => {
          closeBtn.click();
        });
        assert.equal(
          document.querySelector('[role="dialog"]'),
          null,
          `${modalCase.name} closes on close button click`
        );
        assert.equal(
          document.activeElement,
          trigger,
          `${modalCase.name} restores focus to trigger after close button click`
        );

        // 5. Escape closes modal, restores focus, and resets any armed backdrop pointer state
        dialog = await openModal();
        const closeBtnBeforeEsc = dialog.querySelector<HTMLButtonElement>(modalCase.closeButtonSelector)!;
        closeBtnBeforeEsc.focus();
        await act(async () => {
          dialog.dispatchEvent(new window.MouseEvent('mousedown', { bubbles: true, button: 0 }));
          window.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'Escape' }));
        });
        assert.equal(
          document.querySelector('[role="dialog"]'),
          null,
          `${modalCase.name} closes on Escape`
        );
        assert.equal(
          document.activeElement,
          trigger,
          `${modalCase.name} restores focus to trigger after Escape`
        );

        // Reopen and dispatch a bare click on backdrop (no fresh mousedown): must stay open
        dialog = await openModal();
        await act(async () => {
          dialog.dispatchEvent(new window.MouseEvent('click', { bubbles: true, button: 0 }));
        });
        assert.ok(
          document.querySelector('[role="dialog"]'),
          `${modalCase.name} resets armed backdrop state across close/reopen`
        );
      } finally {
        await view.unmount();
      }
    }
  });

  it('skips disabled, hidden, aria-hidden, and inert triggers when closing a dialog and falls back safely', async () => {
    function Harness({ withFallback }: { withFallback: boolean }) {
      const [isOpen, setIsOpen] = useState(false);
      const fallbackRef = useRef<HTMLButtonElement>(null);
      const dialogRef = useRef<HTMLDivElement>(null);
      const closeBtnRef = useRef<HTMLButtonElement>(null);

      useDialogA11y({
        isOpen,
        onClose: () => setIsOpen(false),
        containerRef: dialogRef,
        initialFocusRef: closeBtnRef,
        fallbackFocusRef: withFallback ? fallbackRef : undefined,
      });

      return (
        <div>
          <header>
            <button type="button" id="header-fallback-btn">
              Header Action
            </button>
          </header>
          <main id="main-content" tabIndex={-1}>
            <div id="trigger-wrapper">
              <button type="button" id="dialog-trigger" onClick={() => setIsOpen(true)}>
                Open Dialog
              </button>
            </div>
            {withFallback && (
              <button type="button" id="dialog-fallback-btn" ref={fallbackRef}>
                Fallback Button
              </button>
            )}
          </main>
          {isOpen && (
            <div ref={dialogRef} role="dialog" aria-modal="true" tabIndex={-1}>
              <button type="button" ref={closeBtnRef} id="dialog-close-btn" onClick={() => setIsOpen(false)}>
                Close
              </button>
            </div>
          )}
        </div>
      );
    }

    const view = mount(<Harness withFallback />);
    await view.render();

    try {
      const triggerWrapper = view.container.querySelector<HTMLDivElement>('#trigger-wrapper')!;
      const trigger = view.container.querySelector<HTMLButtonElement>('#dialog-trigger')!;
      const fallback = view.container.querySelector<HTMLButtonElement>('#dialog-fallback-btn')!;

      const openAndCloseWithMutation = async (mutate: () => void, cleanup: () => void, label: string) => {
        trigger.focus();
        await act(async () => {
          trigger.click();
        });
        const closeBtn = view.container.querySelector<HTMLButtonElement>('#dialog-close-btn')!;
        closeBtn.focus();
        mutate();
        await act(async () => {
          window.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'Escape' }));
        });
        assert.equal(document.activeElement, fallback, `skips ${label} trigger and focuses fallbackRef`);
        cleanup();
      };

      await openAndCloseWithMutation(
        () => {
          trigger.disabled = true;
        },
        () => {
          trigger.disabled = false;
        },
        'disabled'
      );

      await openAndCloseWithMutation(
        () => {
          trigger.hidden = true;
        },
        () => {
          trigger.hidden = false;
        },
        'hidden'
      );

      await openAndCloseWithMutation(
        () => {
          trigger.setAttribute('aria-hidden', 'true');
        },
        () => {
          trigger.removeAttribute('aria-hidden');
        },
        'aria-hidden'
      );

      await openAndCloseWithMutation(
        () => {
          triggerWrapper.setAttribute('inert', '');
        },
        () => {
          triggerWrapper.removeAttribute('inert');
        },
        'inert ancestor'
      );

      // When both trigger and fallback are inert/unfocusable, falls back to main#main-content
      const main = view.container.querySelector<HTMLElement>('main#main-content')!;
      trigger.focus();
      await act(async () => {
        trigger.click();
      });
      const closeBtn = view.container.querySelector<HTMLButtonElement>('#dialog-close-btn')!;
      closeBtn.focus();
      triggerWrapper.setAttribute('inert', '');
      fallback.hidden = true;
      await act(async () => {
        closeBtn.click();
      });
      assert.equal(document.activeElement, main, 'falls back to main#main-content when trigger and fallback are unfocusable');
      triggerWrapper.removeAttribute('inert');
      fallback.hidden = false;

      // When trigger, fallback, and main are all unfocusable, falls back to first focusable header control
      const headerBtn = view.container.querySelector<HTMLButtonElement>('#header-fallback-btn')!;
      trigger.focus();
      await act(async () => {
        trigger.click();
      });
      const closeBtn2 = view.container.querySelector<HTMLButtonElement>('#dialog-close-btn')!;
      closeBtn2.focus();
      main.setAttribute('inert', '');
      await act(async () => {
        closeBtn2.click();
      });
      assert.equal(document.activeElement, headerBtn, 'falls back to header focusable control when main is inert');
      main.removeAttribute('inert');
    } finally {
      await view.unmount();
    }
  });

  it('focuses the first restored venue in visibleVenues sorted order on bulk unhide even when idsToUnhide[0] ranks lower or past the 40-item slice', async () => {
    const selectSingleCuisine = async (container: HTMLElement, cuisine: string) => {
      const triggers = container.querySelectorAll<HTMLButtonElement>('button[aria-haspopup="dialog"]');
      const cuisinesTrigger = triggers[1];
      assert.ok(cuisinesTrigger, 'cuisines filter popover trigger should exist');
      if (!container.querySelector('[role="dialog"][aria-label="Filter cuisines"]')) {
        await act(async () => {
          cuisinesTrigger.click();
        });
      }
      const dialog = container.querySelector('[role="dialog"][aria-label="Filter cuisines"]')!;
      const clearBtn = Array.from(dialog.querySelectorAll<HTMLButtonElement>('button')).find(
        (b) => b.textContent?.trim() === 'Clear'
      );
      if (clearBtn && !clearBtn.disabled) {
        await act(async () => {
          clearBtn.click();
        });
      }
      const targetLabel = Array.from(dialog.querySelectorAll('label')).find(
        (l) => l.querySelector('span')?.textContent?.trim() === cuisine
      );
      const checkbox = targetLabel?.querySelector<HTMLInputElement>('input[type="checkbox"]');
      assert.ok(checkbox, `${cuisine} option renders in Cuisines popover`);
      await act(async () => {
        checkbox.click();
      });
    };

    // 1. Probe sorted visibleVenues order for a cuisine whose VENUES catalog-first ID is NOT first in sorted order
    let targetCuisine = '';
    let catalogIds: string[] = [];
    let sortedFirstId = '';
    let defaultTop40Ids: string[] = [];

    const probe = mount(<App />);
    await probe.render();
    try {
      defaultTop40Ids = Array.from(
        probe.container.querySelectorAll<HTMLElement>('main article [data-venue-primary-link]')
      ).map((el) => el.getAttribute('data-venue-primary-link')!);

      const cuisinesTrigger = probe.container.querySelectorAll<HTMLButtonElement>('button[aria-haspopup="dialog"]')[1];
      assert.ok(cuisinesTrigger, 'cuisines filter popover trigger should exist');
      await act(async () => {
        cuisinesTrigger.click();
      });
      const candidateCuisines = Array.from(
        probe.container.querySelectorAll('[role="dialog"][aria-label="Filter cuisines"] label span')
      )
        .map((span) => span.textContent?.trim() ?? '')
        .filter((v) => v.length > 0 && !/^\d+$/.test(v));

      for (const cuisine of candidateCuisines) {
        const matchingInCatalog = VENUES.filter((v) => v.cuisine === cuisine).map((v) => v.id);
        if (matchingInCatalog.length < 2) continue;
        await selectSingleCuisine(probe.container, cuisine);
        const renderedIds = Array.from(
          probe.container.querySelectorAll<HTMLElement>('main article [data-venue-primary-link]')
        ).map((el) => el.getAttribute('data-venue-primary-link')!);
        if (renderedIds.length > 0 && matchingInCatalog[0] !== renderedIds[0]) {
          targetCuisine = cuisine;
          catalogIds = matchingInCatalog;
          sortedFirstId = renderedIds[0];
          break;
        }
      }
    } finally {
      await probe.unmount();
    }

    assert.ok(targetCuisine, 'found a cuisine where catalog order differs from sorted feed order');
    assert.notEqual(catalogIds[0], sortedFirstId, 'catalog-first venue ranks lower than sorted-first venue');

    // Hide all venues in targetCuisine so EmptyStateRecovery triggers bulk unhide
    localStorage.setItem('dining_arbitrage_hidden_venues_v1', JSON.stringify(catalogIds));
    const view = mount(<App />);
    await view.render();
    try {
      await selectSingleCuisine(view.container, targetCuisine);

      const unhideMatchingBtn = Array.from(
        view.container.querySelectorAll<HTMLButtonElement>('main button')
      ).find((b) => b.textContent?.includes(`Unhide ${catalogIds.length} matching`));
      assert.ok(unhideMatchingBtn, 'Unhide matching spots button renders in EmptyStateRecovery');

      // Verify heading reflects hidden matches
      assert.ok(
        view.container.textContent?.includes(`${catalogIds.length} matching spots are hidden`),
        'EmptyStateRecovery heading shows plural hidden match count'
      );

      unhideMatchingBtn.focus();
      await act(async () => {
        unhideMatchingBtn.click();
      });

      assert.equal(
        (document.activeElement as HTMLElement)?.getAttribute('data-venue-primary-link'),
        sortedFirstId,
        'bulk unhide focuses the first restored venue in sorted visibleVenues order rather than catalog-order idsToUnhide[0]'
      );
    } finally {
      await view.unmount();
    }

    // 2. When the only restored venue ranks past the 40-item slice, first-of falls back to first visible venue
    const top40Set = new Set(defaultTop40Ids);
    const pastSliceVenue = VENUES.find((v) => !top40Set.has(v.id));
    if (pastSliceVenue) {
      localStorage.clear();
      localStorage.setItem('dining_arbitrage_hidden_venues_v1', JSON.stringify([pastSliceVenue.id]));
      const sliceView = mount(<App />);
      await sliceView.render();
      try {
        const hiddenTrigger = sliceView.container.querySelector<HTMLButtonElement>(
          'header button[aria-label*="hidden"]'
        )!;
        await act(async () => {
          hiddenTrigger.click();
        });
        const restoreAllBtn = Array.from(
          sliceView.container.querySelectorAll<HTMLButtonElement>('[role="dialog"] button')
        ).find((b) => b.textContent?.includes('Unhide All Places'))!;
        assert.ok(restoreAllBtn, 'Unhide All Places button renders');
        restoreAllBtn.focus();
        await act(async () => {
          restoreAllBtn.click();
        });
        assert.notEqual(document.activeElement, document.body, 'past-slice restore never drops focus to body');
        assert.equal(
          (document.activeElement as HTMLElement)?.getAttribute('data-venue-primary-link'),
          defaultTop40Ids[0],
          'falls back to first visible venue when restored IDs are outside the 40-item slice'
        );
      } finally {
        await sliceView.unmount();
      }
    }
  });

  it('renders Back to feed fallback button in HiddenPlacesModal when another tab empties hidden storage', async () => {
    localStorage.setItem('dining_arbitrage_hidden_venues_v1', JSON.stringify([VENUES[0].id]));
    const view = mount(<App />);
    await view.render();

    try {
      const hiddenTrigger = view.container.querySelector<HTMLButtonElement>(
        'header button[aria-label*="hidden"]'
      )!;
      hiddenTrigger.focus();
      await act(async () => {
        hiddenTrigger.click();
      });
      assert.ok(view.container.querySelector('[role="dialog"]'), 'HiddenPlacesModal opens');

      // Another tab clears hidden venues in localStorage
      localStorage.setItem('dining_arbitrage_hidden_venues_v1', JSON.stringify([]));
      await act(async () => {
        window.dispatchEvent(
          new window.StorageEvent('storage', { key: 'dining_arbitrage_hidden_venues_v1' })
        );
      });

      const backToFeedBtn = Array.from(
        view.container.querySelectorAll<HTMLButtonElement>('[role="dialog"] button')
      ).find((b) => b.textContent?.trim() === 'Back to feed');
      assert.ok(backToFeedBtn, 'Back to feed fallback button renders when storage empties externally');

      backToFeedBtn.focus();
      await act(async () => {
        backToFeedBtn.click();
      });

      assert.equal(
        view.container.querySelector('[role="dialog"]'),
        null,
        'clicking Back to feed closes HiddenPlacesModal'
      );
      assert.notEqual(document.activeElement, document.body, 'closing via Back to feed never drops focus to body');
    } finally {
      await view.unmount();
    }
  });

  it('makes VenueDetailModal scrollable body keyboard focusable with region semantics, inset focus ring, Tab-trap inclusion, and Escape restoration', async () => {
    const venueWithBooking = VENUES.find((v) => Boolean(v.bookingUrl)) ?? VENUES[0];

    function Harness() {
      const [isOpen, setIsOpen] = useState(false);
      return (
        <div>
          <button type="button" data-open-venue onClick={() => setIsOpen(true)}>
            Open venue details
          </button>
          <VenueDetailModal
            venue={isOpen ? venueWithBooking : null}
            userCards={USER_CARDS}
            isRentDay={false}
            onClose={() => setIsOpen(false)}
          />
        </div>
      );
    }

    const originalRaf = window.requestAnimationFrame;
    let rafCallback: FrameRequestCallback | null = null;
    window.requestAnimationFrame = ((cb: FrameRequestCallback) => {
      rafCallback = cb;
      return 1;
    }) as typeof window.requestAnimationFrame;

    const view = mount(<Harness />);
    await view.render();

    try {
      const trigger = view.container.querySelector<HTMLButtonElement>('button[data-open-venue]')!;
      trigger.focus();

      await act(async () => {
        trigger.click();
      });

      const dialog = document.querySelector<HTMLElement>('[role="dialog"]')!;
      assert.ok(dialog, 'VenueDetailModal opens');

      const closeBtn = dialog.querySelector<HTMLButtonElement>('button[aria-label="Close details"]')!;
      const headerLinks = Array.from(dialog.querySelectorAll<HTMLAnchorElement>('a'));
      const directionsLink = headerLinks.find(
        (a) => a.getAttribute('aria-label') === `Directions to ${venueWithBooking.name}`
      )!;
      const bookLink = headerLinks.find(
        (a) => new RegExp(`^Book(?: on .+?)? for ${venueWithBooking.name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`).test(a.getAttribute('aria-label') ?? '')
      );
      const scrollRegion = dialog.querySelector<HTMLDivElement>('div[role="region"]')!;

      assert.ok(closeBtn, 'Close details button renders');
      assert.ok(directionsLink, 'Directions header link renders');
      assert.ok(scrollRegion, 'scrollable body renders with role="region"');
      assert.equal(
        scrollRegion.getAttribute('aria-label'),
        `${venueWithBooking.name} reward details`,
        'scrollable body has venue-specific aria-label'
      );
      assert.equal(scrollRegion.getAttribute('tabindex'), '0', 'scrollable body has tabIndex={0}');
      assert.equal(scrollRegion.tabIndex, 0, 'scrollable body tabIndex property is 0');
      assert.ok(scrollRegion.classList.contains('overflow-y-auto'), 'scrollable body keeps overflow-y-auto');
      assert.ok(scrollRegion.classList.contains('focus-visible:outline-hidden'), 'scrollable body sets focus-visible:outline-hidden');
      assert.ok(scrollRegion.classList.contains('focus-visible:ring-2'), 'scrollable body sets focus-visible:ring-2');
      assert.ok(scrollRegion.classList.contains('focus-visible:ring-inset'), 'scrollable body sets focus-visible:ring-inset');
      assert.ok(scrollRegion.classList.contains('focus-visible:ring-emerald-400'), 'scrollable body sets focus-visible:ring-emerald-400');

      // Initial focus still lands on Close details
      assert.ok(rafCallback, 'useDialogA11y scheduled initial focus animation frame');
      await act(async () => {
        rafCallback!(0);
      });
      assert.equal(document.activeElement, closeBtn, 'initial focus lands on Close details');

      // Verify focusable DOM order includes header links, close button, scroll region, and partner portal links.
      // Both querySelectorAll (DOM pre-order) and HTML sequential focus navigation (Tab order for tabindex="0"
      // and native focusables) visit the focusable scrollRegion container before its descendant partnerLinks.
      const focusables = Array.from(
        dialog.querySelectorAll<HTMLElement>(
          'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])'
        )
      );
      const partnerLinks = Array.from(scrollRegion.querySelectorAll<HTMLAnchorElement>('a[href]'));
      assert.ok(partnerLinks.length > 0, 'partner portal links render inside the scrollable reward details region');
      const expectedOrder: HTMLElement[] = bookLink
        ? [directionsLink, bookLink, closeBtn, scrollRegion, ...partnerLinks]
        : [directionsLink, closeBtn, scrollRegion, ...partnerLinks];
      assert.deepEqual(
        focusables,
        expectedOrder,
        'Tab order cycles through header links, Close details, scrollable reward details region, and partner links'
      );

      // Shift+Tab from first focusable (Directions) wraps to last focusable element (final partner link)
      const lastFocusable = expectedOrder[expectedOrder.length - 1];
      assert.equal(
        lastFocusable,
        partnerLinks[partnerLinks.length - 1],
        'last focusable element is the final descendant partner link inside the scroll region'
      );
      directionsLink.focus();
      await act(async () => {
        window.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'Tab', shiftKey: true, bubbles: true, cancelable: true }));
      });
      assert.equal(
        document.activeElement,
        lastFocusable,
        'Shift+Tab from Directions link wraps focus to the last focusable element in the dialog'
      );

      // Tab from last focusable wraps back to Directions
      await act(async () => {
        window.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'Tab', bubbles: true, cancelable: true }));
      });
      assert.equal(
        document.activeElement,
        directionsLink,
        'Tab from last focusable element wraps focus back to Directions link'
      );

      // Escape while focused on the scroll region closes the modal and restores trigger focus
      scrollRegion.focus();
      assert.equal(document.activeElement, scrollRegion, 'scroll region can receive programmatic focus');
      await act(async () => {
        window.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
      });
      assert.equal(document.querySelector('[role="dialog"]'), null, 'Escape closes VenueDetailModal from scroll region');
      assert.equal(document.activeElement, trigger, 'Escape restores focus to the trigger button');
    } finally {
      window.requestAnimationFrame = originalRaf;
      await view.unmount();
    }
  });
});

describe('useLiveAnnouncer and LiveRegionAnnouncer', () => {
  it('mounts a persistent sr-only polite region, replaces the span on repeated identical messages, preserves seq on clear without extra commits, and keeps stable callbacks', async () => {
    let latestAnnouncement: LiveAnnouncement = { text: '', seq: 0 };
    let announceFn: ((text: string) => void) | null = null;
    let clearFn: (() => void) | null = null;
    let commitCount = 0;
    const seenAnnounceRefs: Array<(text: string) => void> = [];
    const seenClearRefs: Array<() => void> = [];

    function Harness({ tick }: { tick: number }) {
      const { announcement, announce, clear } = useLiveAnnouncer();
      latestAnnouncement = announcement;
      announceFn = announce;
      clearFn = clear;
      seenAnnounceRefs.push(announce);
      seenClearRefs.push(clear);

      React.useEffect(() => {
        commitCount += 1;
      });

      return (
        <div data-tick={tick}>
          <LiveRegionAnnouncer announcement={announcement} />
        </div>
      );
    }

    const view = mount(<Harness tick={0} />);
    await view.render();

    try {
      const region = view.container.querySelector<HTMLDivElement>(
        'div.sr-only[role="status"][aria-live="polite"][aria-atomic="true"]'
      );
      assert.ok(region, 'LiveRegionAnnouncer mounts persistent sr-only polite status container');
      assert.equal(region.querySelector('span'), null, 'renders no span when announcement text is empty');
      assert.deepEqual(latestAnnouncement, { text: '', seq: 0 });
      assert.equal(commitCount, 1);

      // Calling clear() when already empty should not commit an extra render or alter seq
      const initialAnnouncementRef = latestAnnouncement;
      await act(async () => {
        clearFn!();
      });
      assert.equal(commitCount, 1, 'clear() on already-empty state does not commit an extra render');
      assert.strictEqual(latestAnnouncement, initialAnnouncementRef, 'empty clear() preserves state object reference');
      assert.deepEqual(latestAnnouncement, { text: '', seq: 0 });

      // First announcement mounts a keyed span with seq 1
      await act(async () => {
        announceFn!('Restored Joe\'s Pizza to feed');
      });
      const firstSpan = region.querySelector('span');
      assert.ok(firstSpan, 'announce() renders a span inside the live region');
      assert.equal(firstSpan.textContent, 'Restored Joe\'s Pizza to feed');
      assert.deepEqual(latestAnnouncement, { text: 'Restored Joe\'s Pizza to feed', seq: 1 });

      // Repeated identical announcement increments seq and replaces the span DOM node
      await act(async () => {
        announceFn!('Restored Joe\'s Pizza to feed');
      });
      const secondSpan = region.querySelector('span');
      assert.ok(secondSpan, 'repeated announce() renders a span');
      assert.equal(secondSpan.textContent, 'Restored Joe\'s Pizza to feed');
      assert.notEqual(
        secondSpan,
        firstSpan,
        'repeated identical announcement mounts a new keyed span node'
      );
      assert.deepEqual(latestAnnouncement, { text: 'Restored Joe\'s Pizza to feed', seq: 2 });

      // Clearing text removes the span while preserving monotonic seq
      await act(async () => {
        clearFn!();
      });
      assert.equal(region.querySelector('span'), null, 'clear() removes span from the live region');
      assert.deepEqual(latestAnnouncement, { text: '', seq: 2 });

      // Calling clear() a second time while empty is a no-op (no extra commit, same state ref, seq preserved)
      const commitCountAfterClear = commitCount;
      const clearedAnnouncementRef = latestAnnouncement;
      await act(async () => {
        clearFn!();
      });
      assert.equal(
        commitCount,
        commitCountAfterClear,
        'repeated clear() on empty text does not commit an extra render'
      );
      assert.strictEqual(
        latestAnnouncement,
        clearedAnnouncementRef,
        'repeated clear() on empty text returns the previous state object unchanged'
      );
      assert.deepEqual(latestAnnouncement, { text: '', seq: 2 });

      // Subsequent announcement continues monotonic seq after clear
      await act(async () => {
        announceFn!('Restored Joe\'s Pizza to feed');
      });
      assert.deepEqual(latestAnnouncement, { text: 'Restored Joe\'s Pizza to feed', seq: 3 });

      // Parent re-render does not change callback identities
      await view.render(<Harness tick={1} />);
      assert.ok(seenAnnounceRefs.length >= 4, 'recorded callback references across multiple renders');
      for (const fn of seenAnnounceRefs) {
        assert.strictEqual(fn, seenAnnounceRefs[0], 'announce callback keeps a stable reference');
      }
      for (const fn of seenClearRefs) {
        assert.strictEqual(fn, seenClearRefs[0], 'clear callback keeps a stable reference');
      }
    } finally {
      await view.unmount();
    }
  });
});

describe('WalletModal Escape guards, focus restoration, close reset, presets, and clamping feedback', () => {
  const pressKey = (el: HTMLElement, key: string) =>
    el.dispatchEvent(new window.KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }));

  function WalletHarness() {
    const [isOpen, setIsOpen] = useState(false);
    const [cards, setCards] = useState(() => USER_CARDS.map((c) => ({ ...c })));
    const [valuations, setValuations] = useState({ ...DEFAULT_POINT_VALUATIONS });
    return (
      <div>
        <button type="button" aria-label="Open wallet" onClick={() => setIsOpen(true)}>Wallet</button>
        <WalletModal
          isOpen={isOpen}
          onClose={() => setIsOpen(false)}
          cards={cards}
          valuations={valuations}
          onToggleCard={(id) => setCards((p) => p.map((c) => (c.id === id ? { ...c, enabled: c.enabled === false } : c)))}
          onUpdateCardMultiplier={(id, diningMultiplier) => setCards((p) => p.map((c) => (c.id === id ? { ...c, diningMultiplier } : c)))}
          onAddCustomCard={(card) => setCards((p) => [...p, card])}
          onDeleteCustomCard={(id) => setCards((p) => p.filter((c) => c.id !== id))}
          onUpdateValuations={setValuations}
        />
      </div>
    );
  }

  it('cancels inline multiplier edit and custom card form on Escape without closing WalletModal and restores focus', async () => {
    const view = mount(<WalletHarness />);
    await view.render();
    try {
      const trigger = view.container.querySelector<HTMLButtonElement>('button[aria-label="Open wallet"]')!;
      trigger.focus();
      await act(async () => trigger.click());

      const firstCard = USER_CARDS[0];
      const editBtn = () => view.container.querySelector<HTMLButtonElement>(`button[aria-label$="edit ${firstCard.name} dining multiplier"]`);
      await act(async () => editBtn()!.click());
      const multInput = view.container.querySelector<HTMLInputElement>(`input[aria-label="Dining multiplier for ${firstCard.name}"]`)!;
      assert.ok(view.container.textContent?.includes('0.5x-20x'), 'inline multiplier range hint renders');

      await act(async () => setInputValue(multInput, '9'));
      await act(async () => { pressKey(multInput, 'Escape'); });
      assert.ok(view.container.querySelector('[role="dialog"]'), 'Escape in inline edit keeps WalletModal open');
      assert.equal(editBtn()!.textContent?.trim(), `${firstCard.diningMultiplier}x`, 'Escape preserves saved multiplier');
      assert.equal(document.activeElement, editBtn(), 'Escape restores focus to card multiplier button');

      // Enter commits and clamps out-of-range value, announces status, and restores focus to trigger button
      await act(async () => editBtn()!.click());
      const multInput2 = view.container.querySelector<HTMLInputElement>(`input[aria-label="Dining multiplier for ${firstCard.name}"]`)!;
      await act(async () => setInputValue(multInput2, '99'));
      await act(async () => { pressKey(multInput2, 'Enter'); });
      assert.equal(editBtn()!.textContent?.trim(), '20x', 'out-of-range multiplier clamps to 20x');
      assert.equal(document.activeElement, editBtn(), 'Enter restores focus to card multiplier button');
      const statusRegion = view.container.querySelector('[role="dialog"] [role="status"][aria-live="polite"]')!;
      assert.ok(statusRegion.textContent?.includes('20x'), 'clamped multiplier is announced in status region');

      // Custom card form Escape closes form, clears draft, keeps modal open, restores focus to + Add Custom Card
      const addCardBtn = () =>
        Array.from(view.container.querySelectorAll<HTMLButtonElement>('[role="dialog"] button')).find((b) => b.textContent?.trim() === '+ Add Custom Card');
      await act(async () => addCardBtn()!.click());
      const nameInput = view.container.querySelector<HTMLInputElement>('#custom-card-name')!;
      await act(async () => setInputValue(nameInput, 'Citi Custom Cash'));
      await act(async () => { pressKey(nameInput, 'Escape'); });
      assert.ok(view.container.querySelector('[role="dialog"]'), 'Escape in custom card form keeps WalletModal open');
      assert.equal(view.container.querySelector('#custom-card-name'), null, 'Escape closes custom card form');
      assert.equal(document.activeElement, addCardBtn(), 'Escape restores focus to + Add Custom Card');

      // Reopen form to confirm draft cleared, then submit and verify focus moves to the new card's multiplier edit button
      await act(async () => addCardBtn()!.click());
      const nameInput2 = view.container.querySelector<HTMLInputElement>('#custom-card-name')!;
      assert.equal(nameInput2.value, '', 'custom card name was cleared on Escape');
      await act(async () => setInputValue(nameInput2, 'Citi Custom Cash'));
      await act(async () => { nameInput2.closest('form')!.dispatchEvent(new window.Event('submit', { bubbles: true, cancelable: true })); });
      assert.ok(view.container.textContent?.includes('Citi Custom Cash'), 'submitted custom card is added');
      assert.equal(
        document.activeElement,
        view.container.querySelector('button[aria-label="3x, edit Citi Custom Cash dining multiplier"]'),
        'submit moves focus to the new custom card multiplier edit button'
      );
    } finally {
      await view.unmount();
    }
  });

  it('reverts Point Values draft on first Escape, closes modal on second Escape, shows preset aria-pressed, and announces clamping', async () => {
    const view = mount(<WalletHarness />);
    await view.render();
    try {
      const trigger = view.container.querySelector<HTMLButtonElement>('button[aria-label="Open wallet"]')!;
      trigger.focus();
      await act(async () => trigger.click());
      await act(async () => { (document.getElementById('wallet-tab-valuations') as HTMLButtonElement).click(); });

      const presetBtn = (label: string) =>
        Array.from(view.container.querySelectorAll<HTMLButtonElement>('[role="dialog"] button')).find((b) => b.textContent?.trim() === label)!;
      assert.equal(presetBtn('Cash 1.0¢').getAttribute('aria-pressed'), 'false');
      assert.equal(presetBtn('Balanced 1.5¢').getAttribute('aria-pressed'), 'false');
      assert.equal(presetBtn('Transfer Max').getAttribute('aria-pressed'), 'false');
      assert.ok(view.container.textContent?.includes('Default'), 'shows Default indicator when default valuations active');
      assert.ok(view.container.textContent?.includes('0.5¢-5.0¢'), 'shows Point Values range hint');

      await act(async () => presetBtn('Balanced 1.5¢').click());
      assert.equal(presetBtn('Balanced 1.5¢').getAttribute('aria-pressed'), 'true', 'matching preset sets aria-pressed=true');

      const amexInput = document.getElementById('cpp-amex-mr') as HTMLInputElement;
      await act(async () => setInputValue(amexInput, '9.5'));
      await act(async () => { pressKey(amexInput, 'Enter'); });
      const statusRegion = view.container.querySelector('[role="dialog"] [role="status"][aria-live="polite"]')!;
      assert.ok(statusRegion.textContent?.includes('5.0¢'), 'clamped cpp value announced in status region');
      assert.equal(presetBtn('Balanced 1.5¢').getAttribute('aria-pressed'), 'false', 'custom edit clears active preset');
      assert.ok(view.container.textContent?.includes('Custom'), 'shows Custom indicator when no preset matches');

      await act(async () => setInputValue(amexInput, 'abc'));
      await act(async () => { pressKey(amexInput, 'Enter'); });
      assert.equal(amexInput.value, '5', 'non-numeric cpp reverts to saved value');
      assert.ok(statusRegion.textContent?.includes('reverted'), 'reverted cpp announced in status region');

      // Dirty draft: first Escape reverts draft and keeps modal open; second Escape closes modal and restores trigger focus
      amexInput.focus();
      await act(async () => setInputValue(amexInput, '3.2'));
      await act(async () => { pressKey(amexInput, 'Escape'); });
      assert.ok(view.container.querySelector('[role="dialog"]'), 'first Escape on dirty draft keeps WalletModal open');
      assert.equal(amexInput.value, '5', 'first Escape reverts dirty cpp draft');
      await act(async () => { pressKey(amexInput, 'Escape'); });
      assert.equal(view.container.querySelector('[role="dialog"]'), null, 'second Escape with no draft closes WalletModal');
      assert.equal(document.activeElement, trigger, 'closing WalletModal restores focus to trigger');
    } finally {
      await view.unmount();
    }
  });

  it('resets local draft state on close so reopening WalletModal lands on My Cards with focus on closeButtonRef', async () => {
    const view = mount(<WalletHarness />);
    await view.render();
    const originalRaf = window.requestAnimationFrame;
    try {
      const trigger = view.container.querySelector<HTMLButtonElement>('button[aria-label="Open wallet"]')!;
      trigger.focus();
      await act(async () => trigger.click());

      const firstCard = USER_CARDS[0];
      const editBtn = view.container.querySelector<HTMLButtonElement>(`button[aria-label$="edit ${firstCard.name} dining multiplier"]`)!;
      await act(async () => editBtn.click());
      await act(async () => { (document.getElementById('wallet-tab-valuations') as HTMLButtonElement).click(); });
      await act(async () => view.container.querySelector<HTMLButtonElement>('button[aria-label="Close card wallet dialog"]')!.click());
      assert.equal(view.container.querySelector('[role="dialog"]'), null, 'WalletModal closed');

      let rafCallback: FrameRequestCallback | null = null;
      window.requestAnimationFrame = ((cb: FrameRequestCallback) => { rafCallback = cb; return 1; }) as typeof window.requestAnimationFrame;
      trigger.focus();
      await act(async () => trigger.click());

      assert.equal(document.getElementById('wallet-tab-cards')?.getAttribute('aria-selected'), 'true', 'reopening lands on My Cards tab');
      assert.equal(view.container.querySelector(`input[aria-label="Dining multiplier for ${firstCard.name}"]`), null, 'stale inline input cleared');
      assert.ok(rafCallback, 'useDialogA11y scheduled initial focus frame');
      await act(async () => { rafCallback!(0); });
      assert.equal(document.activeElement, view.container.querySelector('button[aria-label="Close card wallet dialog"]'), 'reopening focuses closeButtonRef');
    } finally {
      window.requestAnimationFrame = originalRaf;
      await view.unmount();
    }
  });
});
