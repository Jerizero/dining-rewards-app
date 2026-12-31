import './domSetup';
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import React, { act, useRef } from 'react';
import { createRoot } from 'react-dom/client';
import { ModalDialog } from '../src/components/ModalDialog';
import { WalletModal } from '../src/components/WalletModal';
import { USER_CARDS } from '../src/data/venues';
import { DEFAULT_POINT_VALUATIONS } from '../src/utils/calculator';

describe('ModalDialog shared shell', () => {
  it('handles backdrop click, Escape dismissal, and Tab / Shift+Tab focus trapping', async () => {
    let closeCalls = 0;
    const container = document.createElement('div');
    document.body.appendChild(container);
    const root = createRoot(container);
    try {
      await act(async () => root.render(
        <ModalDialog isOpen onClose={() => { closeCalls += 1; }} titleId="test-modal-title" title="Test Dialog" subtitle="Subtitle text" closeLabel="Close test dialog">
          <div><button type="button">Action One</button><button type="button">Action Two</button></div>
        </ModalDialog>
      ));
      const dialog = container.querySelector<HTMLElement>('[role="dialog"]')!;
      assert.equal(dialog.getAttribute('aria-modal'), 'true');
      assert.equal(dialog.getAttribute('aria-labelledby'), 'test-modal-title');
      await act(async () => { (dialog.firstElementChild as HTMLElement).click(); });
      assert.equal(closeCalls, 0, 'panel click does not dismiss');
      await act(async () => {
        (dialog.firstElementChild as HTMLElement).dispatchEvent(new window.MouseEvent('mousedown', { bubbles: true, button: 0 }));
        dialog.dispatchEvent(new window.MouseEvent('click', { bubbles: true, button: 0 }));
      });
      assert.equal(closeCalls, 0, 'drag from panel to backdrop does not dismiss');
      await act(async () => {
        dialog.dispatchEvent(new window.MouseEvent('mousedown', { bubbles: true, button: 0 }));
        dialog.dispatchEvent(new window.MouseEvent('click', { bubbles: true, button: 0 }));
      });
      assert.equal(closeCalls, 1, 'backdrop click dismisses');
      const closeBtn = dialog.querySelector<HTMLButtonElement>('button[aria-label="Close test dialog"]')!;
      const lastBtn = Array.from(dialog.querySelectorAll<HTMLButtonElement>('button')).at(-1)!;
      lastBtn.focus();
      await act(async () => { window.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'Tab', bubbles: true })); });
      assert.equal(document.activeElement, closeBtn, 'Tab wraps to close button');
      await act(async () => { window.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'Tab', shiftKey: true, bubbles: true })); });
      assert.equal(document.activeElement, lastBtn, 'Shift+Tab wraps to last button');
      await act(async () => { window.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'Escape', bubbles: true })); });
      assert.equal(closeCalls, 2, 'Escape dismisses');
    } finally { await act(async () => root.unmount()); container.remove(); }
  });

  it('mounts into document.body with portal and respects initialFocusRef vs default close focus', async () => {
    const origRaf = window.requestAnimationFrame;
    const rafQueue: FrameRequestCallback[] = [];
    window.requestAnimationFrame = ((cb: FrameRequestCallback) => rafQueue.push(cb)) as typeof window.requestAnimationFrame;
    function PortalHarness() {
      const inputRef = useRef<HTMLInputElement>(null);
      return <ModalDialog isOpen portal surface="slate" initialFocusRef={inputRef} onClose={() => {}} titleId="portal-title" title="Portal Modal" closeLabel="Close portal modal"><input ref={inputRef} aria-label="Preferred input" /></ModalDialog>;
    }
    const container = document.createElement('div');
    document.body.appendChild(container);
    const root = createRoot(container);
    try {
      await act(async () => root.render(<PortalHarness />));
      assert.equal(container.querySelector('[role="dialog"]'), null, 'portal dialog mounts outside container');
      const dialog = document.body.querySelector<HTMLElement>('[role="dialog"][aria-labelledby="portal-title"]')!;
      assert.equal(dialog.parentElement, document.body, 'portal dialog mounts into document.body');
      assert.ok(dialog.firstElementChild?.className.includes('bg-[#141923]'), 'slate surface preserves panel token');
      await act(async () => { rafQueue.splice(0).forEach((cb) => cb(0)); });
      assert.equal((document.activeElement as HTMLElement)?.getAttribute('aria-label'), 'Preferred input');
      await act(async () => root.render(
        <WalletModal
          isOpen
          onClose={() => {}}
          cards={USER_CARDS}
          valuations={DEFAULT_POINT_VALUATIONS}
          onToggleCard={() => {}}
          onUpdateCardMultiplier={() => {}}
          onAddCustomCard={() => {}}
          onDeleteCustomCard={() => {}}
          onUpdateValuations={() => {}}
        />
      ));
      await act(async () => { rafQueue.splice(0).forEach((cb) => cb(0)); });
      assert.equal((document.activeElement as HTMLElement)?.getAttribute('aria-label'), 'Close card wallet dialog');
    } finally { window.requestAnimationFrame = origRaf; await act(async () => root.unmount()); container.remove(); }
  });

  it('falls back to the close button when initialFocusRef is unmounted or disabled, and restores focus/overflow when unmounted on close', async () => {
    const origRaf = window.requestAnimationFrame;
    const rafQueue: FrameRequestCallback[] = [];
    window.requestAnimationFrame = ((cb: FrameRequestCallback) => rafQueue.push(cb)) as typeof window.requestAnimationFrame;
    function UnmountedOrDisabledRefHarness({ mode }: { mode: 'unmounted' | 'disabled' | 'closed' }) {
      const missingRef = useRef<HTMLTextAreaElement>(null);
      if (mode === 'closed') return null;
      return (
        <ModalDialog isOpen initialFocusRef={missingRef} onClose={() => {}} titleId="fallback-title" title="Fallback Modal" closeLabel="Close fallback modal">
          {mode === 'disabled' ? <textarea ref={missingRef} disabled aria-label="Disabled textarea" /> : <p>Submitted state without textarea</p>}
        </ModalDialog>
      );
    }
    const trigger = document.createElement('button');
    trigger.textContent = 'Open';
    document.body.appendChild(trigger);
    const container = document.createElement('div');
    document.body.appendChild(container);
    const root = createRoot(container);
    try {
      trigger.focus();
      await act(async () => root.render(<UnmountedOrDisabledRefHarness mode="unmounted" />));
      assert.equal(document.body.style.overflow, 'hidden');
      await act(async () => { rafQueue.splice(0).forEach((cb) => cb(0)); });
      assert.equal((document.activeElement as HTMLElement)?.getAttribute('aria-label'), 'Close fallback modal', 'falls back to close button when initialFocusRef is unmounted');

      await act(async () => root.render(<UnmountedOrDisabledRefHarness mode="closed" />));
      assert.equal(document.body.style.overflow, '', 'restores body overflow when ModalDialog unmounts on close');
      assert.equal(document.activeElement, trigger, 'restores focus to trigger when ModalDialog unmounts on close');

      await act(async () => root.render(<UnmountedOrDisabledRefHarness mode="disabled" />));
      await act(async () => { rafQueue.splice(0).forEach((cb) => cb(0)); });
      assert.equal((document.activeElement as HTMLElement)?.getAttribute('aria-label'), 'Close fallback modal', 'falls back to close button when initialFocusRef is disabled');
    } finally {
      window.requestAnimationFrame = origRaf;
      await act(async () => root.unmount());
      container.remove();
      trigger.remove();
    }
  });
});
