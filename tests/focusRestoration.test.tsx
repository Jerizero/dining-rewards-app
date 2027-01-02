import './domSetup';
import { describe, it, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import {
  isFocusableRestoreTarget,
  tryFocusElement,
  restoreFocusWithFallback,
} from '../src/utils/focusRestoration';

describe('focusRestoration utility', () => {
  afterEach(() => {
    document.body.innerHTML = '';
  });

  describe('isFocusableRestoreTarget', () => {
    it('accepts connected, enabled, visible elements with a callable focus method', () => {
      const btn = document.createElement('button');
      document.body.appendChild(btn);
      assert.equal(isFocusableRestoreTarget(btn), true);
    });

    it('rejects null, undefined, disconnected elements, document.body, and document.documentElement', () => {
      assert.equal(isFocusableRestoreTarget(null), false);
      assert.equal(isFocusableRestoreTarget(undefined), false);

      const detached = document.createElement('button');
      assert.equal(isFocusableRestoreTarget(detached), false, 'rejects disconnected element');

      assert.equal(isFocusableRestoreTarget(document.body), false, 'rejects document.body');
      assert.equal(
        isFocusableRestoreTarget(document.documentElement),
        false,
        'rejects document.documentElement'
      );
    });

    it('rejects disabled, hidden, aria-hidden="true", and elements without callable focus', () => {
      const disabledBtn = document.createElement('button');
      disabledBtn.disabled = true;
      document.body.appendChild(disabledBtn);
      assert.equal(isFocusableRestoreTarget(disabledBtn), false, 'rejects disabled element');

      const hiddenBtn = document.createElement('button');
      hiddenBtn.hidden = true;
      document.body.appendChild(hiddenBtn);
      assert.equal(isFocusableRestoreTarget(hiddenBtn), false, 'rejects hidden element');

      const ariaHiddenBtn = document.createElement('button');
      ariaHiddenBtn.setAttribute('aria-hidden', 'true');
      document.body.appendChild(ariaHiddenBtn);
      assert.equal(isFocusableRestoreTarget(ariaHiddenBtn), false, 'rejects aria-hidden="true"');

      const noFocusBtn = document.createElement('button');
      Object.defineProperty(noFocusBtn, 'focus', { value: undefined, configurable: true });
      document.body.appendChild(noFocusBtn);
      assert.equal(isFocusableRestoreTarget(noFocusBtn), false, 'rejects non-callable focus');
    });

    it('rejects elements inside [hidden], [aria-hidden="true"], or [inert] ancestors', () => {
      const hiddenAncestor = document.createElement('div');
      hiddenAncestor.hidden = true;
      const btnInHidden = document.createElement('button');
      hiddenAncestor.appendChild(btnInHidden);
      document.body.appendChild(hiddenAncestor);
      assert.equal(isFocusableRestoreTarget(btnInHidden), false, 'rejects [hidden] ancestor');

      const ariaHiddenAncestor = document.createElement('div');
      ariaHiddenAncestor.setAttribute('aria-hidden', 'true');
      const btnInAriaHidden = document.createElement('button');
      ariaHiddenAncestor.appendChild(btnInAriaHidden);
      document.body.appendChild(ariaHiddenAncestor);
      assert.equal(
        isFocusableRestoreTarget(btnInAriaHidden),
        false,
        'rejects [aria-hidden="true"] ancestor'
      );

      const inertAncestor = document.createElement('div');
      inertAncestor.setAttribute('inert', '');
      const btnInInert = document.createElement('button');
      inertAncestor.appendChild(btnInInert);
      document.body.appendChild(inertAncestor);
      assert.equal(isFocusableRestoreTarget(btnInInert), false, 'rejects [inert] ancestor');

      const selfInertBtn = document.createElement('button');
      selfInertBtn.setAttribute('inert', '');
      document.body.appendChild(selfInertBtn);
      assert.equal(isFocusableRestoreTarget(selfInertBtn), false, 'rejects self [inert]');
    });
  });

  describe('tryFocusElement', () => {
    it('focuses a valid target and verifies document.activeElement === el', () => {
      const btn = document.createElement('button');
      document.body.appendChild(btn);

      assert.equal(tryFocusElement(btn), true);
      assert.equal(document.activeElement, btn);
    });

    it('returns false when focus() does not move document.activeElement to el', () => {
      const nonFocusableDiv = document.createElement('div');
      document.body.appendChild(nonFocusableDiv);

      assert.equal(tryFocusElement(nonFocusableDiv), false);
      assert.notEqual(document.activeElement, nonFocusableDiv);
    });

    it('rejects elements inside excludedContainer', () => {
      const container = document.createElement('div');
      const insideBtn = document.createElement('button');
      const outsideBtn = document.createElement('button');
      container.appendChild(insideBtn);
      document.body.appendChild(container);
      document.body.appendChild(outsideBtn);

      assert.equal(tryFocusElement(insideBtn, { excludedContainer: container }), false);
      assert.notEqual(document.activeElement, insideBtn);

      assert.equal(tryFocusElement(outsideBtn, { excludedContainer: container }), true);
      assert.equal(document.activeElement, outsideBtn);
    });

    it('passes { preventScroll: true } to el.focus when preventScroll is true', () => {
      const btn = document.createElement('button');
      document.body.appendChild(btn);

      const receivedArgs: unknown[][] = [];
      const nativeFocus = btn.focus.bind(btn);
      btn.focus = ((...args: [FocusOptions?]) => {
        receivedArgs.push(args);
        nativeFocus(...args);
      }) as HTMLElement['focus'];

      assert.equal(tryFocusElement(btn, { preventScroll: true }), true);
      assert.deepEqual(receivedArgs[0], [{ preventScroll: true }]);

      btn.blur();
      assert.equal(tryFocusElement(btn), true);
      assert.deepEqual(receivedArgs[1], []);
    });
  });

  describe('restoreFocusWithFallback', () => {
    it('tries candidates in order and stops on the first element that receives active focus', () => {
      const disabledBtn = document.createElement('button');
      disabledBtn.disabled = true;
      const nonFocusableDiv = document.createElement('div');
      const firstValid = document.createElement('button');
      const secondValid = document.createElement('button');

      let secondFocusCalls = 0;
      const nativeSecondFocus = secondValid.focus.bind(secondValid);
      secondValid.focus = ((...args: [FocusOptions?]) => {
        secondFocusCalls += 1;
        nativeSecondFocus(...args);
      }) as HTMLElement['focus'];

      document.body.append(disabledBtn, nonFocusableDiv, firstValid, secondValid);

      const restored = restoreFocusWithFallback([
        null,
        disabledBtn,
        nonFocusableDiv,
        firstValid,
        secondValid,
      ]);

      assert.equal(restored, true);
      assert.equal(document.activeElement, firstValid);
      assert.equal(secondFocusCalls, 0, 'stops after first valid target receives focus');
    });

    it('falls back to main[tabindex], main#main-content when fallbackToMain is true', () => {
      const main = document.createElement('main');
      main.id = 'main-content';
      main.tabIndex = -1;
      const hiddenBtn = document.createElement('button');
      hiddenBtn.hidden = true;
      document.body.append(main, hiddenBtn);

      assert.equal(
        restoreFocusWithFallback([hiddenBtn]),
        false,
        'does not fall back to main unless fallbackToMain is true'
      );

      assert.equal(
        restoreFocusWithFallback([hiddenBtn], { fallbackToMain: true }),
        true,
        'falls back to main#main-content when fallbackToMain is true'
      );
      assert.equal(document.activeElement, main);
    });

    it('forwards excludedContainer and preventScroll to candidates and main fallback', () => {
      const notice = document.createElement('div');
      const insideBtn = document.createElement('button');
      notice.appendChild(insideBtn);

      const main = document.createElement('main');
      main.id = 'main-content';
      main.tabIndex = -1;

      const focusArgs: unknown[][] = [];
      const nativeFocus = main.focus.bind(main);
      main.focus = ((...args: [FocusOptions?]) => {
        focusArgs.push(args);
        nativeFocus(...args);
      }) as HTMLElement['focus'];

      document.body.append(notice, main);

      const restored = restoreFocusWithFallback([insideBtn], {
        excludedContainer: notice,
        preventScroll: true,
        fallbackToMain: true,
      });

      assert.equal(restored, true);
      assert.equal(document.activeElement, main);
      assert.deepEqual(focusArgs, [[{ preventScroll: true }]]);
    });
  });
});
