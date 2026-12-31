import type React from 'react';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';

export interface MountedView {
  container: HTMLDivElement;
  root: Root;
  rerender: (element: React.ReactElement) => Promise<void>;
  unmount: () => Promise<void>;
}

export async function mountElement(element: React.ReactElement): Promise<MountedView> {
  const container = document.createElement('div');
  document.body.appendChild(container);
  const root = createRoot(container);
  let unmounted = false;

  const unmount = async () => {
    if (unmounted) return;
    unmounted = true;
    try {
      await act(async () => root.unmount());
    } finally {
      container.remove();
    }
  };

  try {
    await act(async () => root.render(element));
  } catch (err) {
    await unmount();
    throw err;
  }

  return {
    container,
    root,
    rerender: async (nextElement: React.ReactElement) => {
      await act(async () => root.render(nextElement));
    },
    unmount,
  };
}

export async function withMounted<T>(
  element: React.ReactElement,
  fn: (view: MountedView) => Promise<T> | T
): Promise<T> {
  const view = await mountElement(element);
  try {
    return await fn(view);
  } finally {
    await view.unmount();
  }
}

export function typeIntoInput(el: HTMLInputElement | HTMLTextAreaElement, value: string): void {
  const proto =
    el instanceof window.HTMLTextAreaElement
      ? window.HTMLTextAreaElement.prototype
      : window.HTMLInputElement.prototype;
  const setter = Object.getOwnPropertyDescriptor(proto, 'value')?.set;
  if (!setter) {
    throw new Error('Unable to locate native value setter on input element');
  }
  setter.call(el, value);
  el.dispatchEvent(new window.Event('input', { bubbles: true }));
}

export function getClassTokens(el: Element): string[] {
  return (el.getAttribute('class') ?? '').trim().split(/\s+/).filter(Boolean);
}

export function hasTokens(el: Element, tokens: readonly string[]): boolean {
  const classTokens = getClassTokens(el);
  return tokens.every((token) => classTokens.includes(token));
}

export async function withMockFetch<T>(
  mockFetch: typeof fetch,
  fn: () => Promise<T> | T
): Promise<T> {
  const originalFetch = globalThis.fetch;
  globalThis.fetch = mockFetch;
  try {
    return await fn();
  } finally {
    globalThis.fetch = originalFetch;
  }
}

export interface MemoryStorageOptions {
  initialEntries?: Record<string, string> | Iterable<readonly [string, string]>;
  throwOnSet?: boolean | ((key: string, value: string) => boolean);
}

export function createMemoryStorage(options?: MemoryStorageOptions): Storage {
  const store = new Map<string, string>();
  if (options?.initialEntries) {
    const entries =
      Symbol.iterator in options.initialEntries
        ? (options.initialEntries as Iterable<readonly [string, string]>)
        : Object.entries(options.initialEntries);
    for (const [key, value] of entries) {
      store.set(key, String(value));
    }
  }

  return {
    get length(): number {
      return store.size;
    },
    key(index: number): string | null {
      return Array.from(store.keys())[index] ?? null;
    },
    getItem(key: string): string | null {
      return store.has(key) ? store.get(key)! : null;
    },
    setItem(key: string, value: string): void {
      const shouldThrow =
        typeof options?.throwOnSet === 'function'
          ? options.throwOnSet(key, value)
          : Boolean(options?.throwOnSet);
      if (shouldThrow) {
        const err = new Error('Storage quota exceeded');
        err.name = 'QuotaExceededError';
        throw err;
      }
      store.set(key, String(value));
    },
    removeItem(key: string): void {
      store.delete(key);
    },
    clear(): void {
      store.clear();
    },
  };
}

function isStorageLike(value: MemoryStorageOptions | Storage): value is Storage {
  return typeof (value as Storage).getItem === 'function';
}

export async function withMockLocalStorage<T>(
  fn: (storage: Storage) => Promise<T> | T
): Promise<T>;
export async function withMockLocalStorage<T>(
  optionsOrStorage: MemoryStorageOptions | Storage,
  fn: (storage: Storage) => Promise<T> | T
): Promise<T>;
export async function withMockLocalStorage<T>(
  first: ((storage: Storage) => Promise<T> | T) | MemoryStorageOptions | Storage,
  second?: (storage: Storage) => Promise<T> | T
): Promise<T> {
  const storage =
    typeof first === 'function'
      ? createMemoryStorage()
      : isStorageLike(first)
        ? first
        : createMemoryStorage(first);
  const fn = typeof first === 'function' ? first : second!;
  const originalDescriptor = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');

  Object.defineProperty(globalThis, 'localStorage', {
    value: storage,
    configurable: true,
    writable: true,
  });

  try {
    return await fn(storage);
  } finally {
    if (originalDescriptor) {
      Object.defineProperty(globalThis, 'localStorage', originalDescriptor);
    } else {
      delete (globalThis as Record<string, unknown>).localStorage;
    }
  }
}
