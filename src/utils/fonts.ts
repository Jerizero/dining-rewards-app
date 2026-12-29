export const ASYNC_FONT_LINK_SELECTOR = 'link[rel="stylesheet"][data-async-fonts]';

export interface AsyncFontLink {
  media: string;
  readonly sheet: unknown;
  addEventListener(
    type: 'load',
    listener: () => void,
    options?: { once?: boolean }
  ): void;
}

export interface AsyncFontRoot {
  querySelectorAll(selector: string): Iterable<unknown> | ArrayLike<unknown>;
}

const boundFontLinks = new WeakSet<object>();

function isAsyncFontLink(node: unknown): node is AsyncFontLink {
  if (typeof node !== 'object' || node === null) {
    return false;
  }
  const candidate = node as Record<string, unknown>;
  return (
    typeof candidate.media === 'string' &&
    'sheet' in candidate &&
    typeof candidate.addEventListener === 'function'
  );
}

/**
 * Promotes deferred Google Fonts stylesheets (declared with `media="print"` and
 * `data-async-fonts`) to `media="all"` without using inline `onload` handlers,
 * keeping full compatibility with `script-src 'self'` CSP.
 */
export function activateAsyncFontStylesheets(
  root: AsyncFontRoot | null = typeof document !== 'undefined' ? document : null
): void {
  if (!root) {
    return;
  }

  const nodes = Array.from(root.querySelectorAll(ASYNC_FONT_LINK_SELECTOR));
  for (const node of nodes) {
    if (!isAsyncFontLink(node)) {
      continue;
    }

    if (node.media === 'all') {
      continue;
    }

    if (node.sheet) {
      node.media = 'all';
      continue;
    }

    if (boundFontLinks.has(node)) {
      continue;
    }

    boundFontLinks.add(node);
    node.addEventListener(
      'load',
      () => {
        node.media = 'all';
      },
      { once: true }
    );
  }
}
