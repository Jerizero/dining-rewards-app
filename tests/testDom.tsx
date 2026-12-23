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
