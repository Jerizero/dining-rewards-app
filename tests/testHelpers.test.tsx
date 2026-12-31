import './domSetup';
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import React, { act, useState } from 'react';
import { FilterBar } from '../src/components/FilterBar';
import {
  createMemoryStorage,
  getClassTokens,
  hasTokens,
  mountElement,
  typeIntoInput,
  withMockFetch,
  withMockLocalStorage,
  withMounted,
} from './testDom';
import { createCards, createFilterBarProps, createVenue } from './testFixtures';

describe('testDom helpers', () => {
  it('mountElement mounts, rerenders, and unmounts idempotently', async () => {
    const view = await mountElement(<div data-testid="greeting">hello</div>);
    assert.equal(view.container.isConnected, true);
    assert.equal(view.container.querySelector('[data-testid="greeting"]')?.textContent, 'hello');

    await view.rerender(<div data-testid="greeting">updated</div>);
    assert.equal(view.container.querySelector('[data-testid="greeting"]')?.textContent, 'updated');

    await view.unmount();
    assert.equal(view.container.isConnected, false);
    // Calling unmount a second time should be a safe no-op.
    await view.unmount();
    assert.equal(view.container.isConnected, false);
  });

  it('mountElement cleans up container if initial render throws', async () => {
    const beforeCount = document.body.children.length;
    const origError = console.error;
    console.error = () => {};
    function Boom(): React.ReactElement {
      throw new Error('render boom');
    }
    try {
      await assert.rejects(() => mountElement(<Boom />), /render boom/);
      assert.equal(document.body.children.length, beforeCount);
    } finally {
      console.error = origError;
    }
  });

  it('withMounted returns callback result and always cleans up DOM on success or throw', async () => {
    let capturedContainer: HTMLDivElement | undefined;
    const result = await withMounted(<span>inside</span>, ({ container }) => {
      capturedContainer = container;
      assert.equal(container.isConnected, true);
      return container.textContent;
    });
    assert.equal(result, 'inside');
    assert.equal((capturedContainer as HTMLDivElement | undefined)?.isConnected, false);

    let thrownContainer: HTMLDivElement | undefined;
    await assert.rejects(
      () =>
        withMounted(<span>will-fail</span>, ({ container }) => {
          thrownContainer = container;
          throw new Error('callback boom');
        }),
      /callback boom/
    );
    assert.equal((thrownContainer as HTMLDivElement | undefined)?.isConnected, false);
  });

  it('typeIntoInput updates controlled input and textarea elements', async () => {
    function ControlledForm() {
      const [inputVal, setInputVal] = useState('');
      const [areaVal, setAreaVal] = useState('');
      return (
        <div>
          <input value={inputVal} onChange={(e) => setInputVal(e.target.value)} />
          <textarea value={areaVal} onChange={(e) => setAreaVal(e.target.value)} />
          <output data-testid="out">{`${inputVal}|${areaVal}`}</output>
        </div>
      );
    }

    await withMounted(<ControlledForm />, async ({ container }) => {
      const input = container.querySelector('input')!;
      const textarea = container.querySelector('textarea')!;

      await act(async () => {
        typeIntoInput(input, 'Swagat');
        typeIntoInput(textarea, 'Great rewards');
      });

      assert.equal(container.querySelector('[data-testid="out"]')?.textContent, 'Swagat|Great rewards');
    });
  });

  it('getClassTokens and hasTokens parse class attributes accurately', () => {
    const el = document.createElement('div');
    assert.deepEqual(getClassTokens(el), []);
    assert.equal(hasTokens(el, ['flex']), false);

    el.setAttribute('class', '  flex   items-center\tgap-2  ');
    assert.deepEqual(getClassTokens(el), ['flex', 'items-center', 'gap-2']);
    assert.equal(hasTokens(el, ['flex', 'gap-2']), true);
    assert.equal(hasTokens(el, ['flex', 'hidden']), false);
  });

  it('withMockFetch installs mock fetch and restores original fetch even on rejection', async () => {
    const originalFetch = globalThis.fetch;
    const fakeFetch = (async () => ({ ok: true })) as unknown as typeof fetch;

    const ok = await withMockFetch(fakeFetch, async () => {
      assert.equal(globalThis.fetch, fakeFetch);
      const res = await globalThis.fetch('/api/test');
      return res.ok;
    });
    assert.equal(ok, true);
    assert.equal(globalThis.fetch, originalFetch);

    await assert.rejects(
      () =>
        withMockFetch(fakeFetch, async () => {
          assert.equal(globalThis.fetch, fakeFetch);
          throw new Error('fetch boom');
        }),
      /fetch boom/
    );
    assert.equal(globalThis.fetch, originalFetch);
  });

  it('createMemoryStorage supports default read/write, initial entries, and throwOnSet QuotaExceededError', () => {
    const storage = createMemoryStorage();
    assert.equal(storage.length, 0);
    assert.equal(storage.getItem('missing'), null);
    assert.equal(storage.key(0), null);

    storage.setItem('a', '1');
    storage.setItem('b', '2');
    assert.equal(storage.length, 2);
    assert.equal(storage.getItem('a'), '1');
    assert.equal(storage.key(0), 'a');
    assert.equal(storage.key(1), 'b');

    storage.removeItem('a');
    assert.equal(storage.getItem('a'), null);
    assert.equal(storage.length, 1);

    storage.clear();
    assert.equal(storage.length, 0);

    const fromRecord = createMemoryStorage({
      initialEntries: { foo: 'bar', baz: 'qux' },
    });
    assert.equal(fromRecord.getItem('foo'), 'bar');
    assert.equal(fromRecord.getItem('baz'), 'qux');
    assert.equal(fromRecord.length, 2);

    const fromIterable = createMemoryStorage({
      initialEntries: [['k1', 'v1'], ['k2', 'v2']],
    });
    assert.equal(fromIterable.getItem('k1'), 'v1');
    assert.equal(fromIterable.getItem('k2'), 'v2');

    const throwingStorage = createMemoryStorage({ throwOnSet: true });
    assert.throws(
      () => throwingStorage.setItem('k', 'v'),
      (err: unknown) => err instanceof Error && err.name === 'QuotaExceededError'
    );

    const selectiveThrowing = createMemoryStorage({
      throwOnSet: (key) => key === 'blocked',
    });
    selectiveThrowing.setItem('ok', '1');
    assert.equal(selectiveThrowing.getItem('ok'), '1');
    assert.throws(
      () => selectiveThrowing.setItem('blocked', '2'),
      (err: unknown) => err instanceof Error && err.name === 'QuotaExceededError'
    );
  });

  it('withMockLocalStorage installs mock storage with options and restores descriptor on return or throw', async () => {
    const originalDescriptor = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');

    const value = await withMockLocalStorage(
      { initialEntries: { seeded: 'yes' } },
      (storage) => {
        assert.equal(globalThis.localStorage, storage);
        assert.equal(globalThis.localStorage.getItem('seeded'), 'yes');
        globalThis.localStorage.setItem('written', '123');
        return globalThis.localStorage.getItem('written');
      }
    );
    assert.equal(value, '123');
    assert.deepEqual(
      Object.getOwnPropertyDescriptor(globalThis, 'localStorage'),
      originalDescriptor
    );

    await assert.rejects(
      () =>
        withMockLocalStorage({ throwOnSet: true }, () => {
          globalThis.localStorage.setItem('fail', 'now');
        }),
      (err: unknown) => err instanceof Error && err.name === 'QuotaExceededError'
    );
    assert.deepEqual(
      Object.getOwnPropertyDescriptor(globalThis, 'localStorage'),
      originalDescriptor
    );

    const customStorage = createMemoryStorage({ initialEntries: { custom: 'ok' } });
    await withMockLocalStorage(customStorage, (storage) => {
      assert.equal(storage, customStorage);
      assert.equal(globalThis.localStorage.getItem('custom'), 'ok');
    });
    assert.deepEqual(
      Object.getOwnPropertyDescriptor(globalThis, 'localStorage'),
      originalDescriptor
    );

    const defaultResult = await withMockLocalStorage((storage) => {
      assert.equal(globalThis.localStorage, storage);
      assert.equal(storage.length, 0);
      storage.setItem('oneArg', 'works');
      return globalThis.localStorage.getItem('oneArg');
    });
    assert.equal(defaultResult, 'works');
    assert.deepEqual(
      Object.getOwnPropertyDescriptor(globalThis, 'localStorage'),
      originalDescriptor
    );
  });

  it('withMockLocalStorage deletes temporary localStorage property when none existed beforehand', async () => {
    const originalDescriptor = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
    try {
      delete (globalThis as Record<string, unknown>).localStorage;
      assert.equal(Object.getOwnPropertyDescriptor(globalThis, 'localStorage'), undefined);

      await withMockLocalStorage((storage) => {
        storage.setItem('temp', '1');
        assert.equal(globalThis.localStorage.getItem('temp'), '1');
      });

      assert.equal(Object.getOwnPropertyDescriptor(globalThis, 'localStorage'), undefined);
    } finally {
      if (originalDescriptor) {
        Object.defineProperty(globalThis, 'localStorage', originalDescriptor);
      }
    }
  });
});

describe('testFixtures helpers', () => {
  it('createVenue returns isolated default venues and merges overrides', () => {
    const first = createVenue();
    const second = createVenue({ id: 'v-custom', name: 'Balthazar', cuisine: 'French' });

    assert.ok(first.tags);
    first.tags.push('mutated');
    assert.equal(second.id, 'v-custom');
    assert.equal(second.name, 'Balthazar');
    assert.equal(second.cuisine, 'French');
    assert.deepEqual(second.tags, []);
  });

  it('createCards returns cloned defaults and supports id or index overrides', () => {
    const defaults = createCards();
    assert.equal(defaults.length, 2);
    assert.equal(defaults[0].id, 'amex-gold');
    assert.equal(defaults[1].id, 'bilt');

    defaults[0].enabled = false;
    assert.equal(createCards()[0].enabled, true);

    const custom = createCards([{ id: 'bilt', enabled: false }, { name: 'Custom Card', diningMultiplier: 5 }]);
    assert.equal(custom[0].id, 'bilt');
    assert.equal(custom[0].enabled, false);
    assert.equal(custom[0].rentDayMultiplier, 6);
    assert.equal(custom[1].name, 'Custom Card');
    assert.equal(custom[1].diningMultiplier, 5);
  });

  it('createFilterBarProps renders FilterBar cleanly with defaults and overrides', async () => {
    let lastQuery = '';
    const props = createFilterBarProps({
      searchQuery: 'ramen',
      onSearchChange: (q) => {
        lastQuery = q;
      },
    });

    await withMounted(<FilterBar {...props} />, async ({ container }) => {
      const input = container.querySelector<HTMLInputElement>('input[type="search"], input[type="text"], input')!;
      assert.equal(input.value, 'ramen');
      await act(async () => {
        typeIntoInput(input, 'sushi');
      });
      assert.equal(lastQuery, 'sushi');
    });
  });
});
