import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

function hexToRgb(hex: string): [number, number, number] {
  const normalized = hex.trim().replace(/^#/, '');
  assert.match(normalized, /^[0-9a-fA-F]{6}$/, `Expected 6-digit hex color, got: ${hex}`);
  return [
    parseInt(normalized.slice(0, 2), 16),
    parseInt(normalized.slice(2, 4), 16),
    parseInt(normalized.slice(4, 6), 16),
  ];
}

function relativeLuminance(hex: string): number {
  const [r, g, b] = hexToRgb(hex).map((channel) => {
    const srgb = channel / 255;
    return srgb <= 0.03928 ? srgb / 12.92 : Math.pow((srgb + 0.055) / 1.055, 2.4);
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function contrastRatio(fgHex: string, bgHex: string): number {
  const l1 = relativeLuminance(fgHex);
  const l2 = relativeLuminance(bgHex);
  const lighter = Math.max(l1, l2);
  const darker = Math.min(l1, l2);
  return (lighter + 0.05) / (darker + 0.05);
}

function parseThemeTokens(css: string): Record<string, string> {
  const themeMatch = css.match(/@theme\s*\{([\s\S]*?)\}/);
  assert.ok(themeMatch, 'Expected @theme block in src/index.css');
  const tokens: Record<string, string> = {};
  const tokenRegex = /(--color-[a-z0-9-]+)\s*:\s*(#[0-9a-fA-F]{6})\s*;/g;
  for (const match of themeMatch[1].matchAll(tokenRegex)) {
    tokens[match[1]] = match[2];
  }
  return tokens;
}

const DARK_SURFACES: Record<string, string> = {
  'body base (#0c0c0e)': '#0c0c0e',
  'input / modal recessed (#0B0E14)': '#0B0E14',
  'card / modal footer (#10141D)': '#10141D',
  'venue card / improve modal (#141923)': '#141923',
  'zinc-900 modal (#18181b)': '#18181b',
  'zinc-800/60 over zinc-900 (#212124)': '#212124',
};

const REQUIRED_MUTED_TOKENS = [
  '--color-text-muted',
  '--color-text-muted-neutral',
] as const;

const WCAG_AA_NORMAL_TEXT_RATIO = 4.5;
const WCAG_AA_NON_TEXT_RATIO = 3.0;

const CONTROL_BORDER_SURFACES: Record<string, string> = {
  'header / recessed control (#0B0E14)': '#0B0E14',
  'filter fill / improve modal (#141923)': '#141923',
  'wallet modal zinc-950 (#09090B)': '#09090B',
  'wallet modal zinc-900 (#18181B)': '#18181B',
  'wallet checkbox zinc-800 (#27272A)': '#27272A',
};

const REQUIRED_CONTROL_BORDER_TOKENS = [
  '--color-control-border',
  '--color-control-border-hover',
  '--color-control-checkbox-border',
] as const;

test('semantic muted text tokens in src/index.css meet WCAG 2.2 AA (>= 4.5:1) on every dark surface', () => {
  const cssPath = resolve(process.cwd(), 'src/index.css');
  const css = readFileSync(cssPath, 'utf8');
  const tokens = parseThemeTokens(css);

  for (const tokenName of REQUIRED_MUTED_TOKENS) {
    const fgHex = tokens[tokenName];
    assert.ok(fgHex, `Expected ${tokenName} to be defined in @theme block in src/index.css`);

    for (const [surfaceName, bgHex] of Object.entries(DARK_SURFACES)) {
      const ratio = contrastRatio(fgHex, bgHex);
      assert.ok(
        ratio >= WCAG_AA_NORMAL_TEXT_RATIO,
        `${tokenName} (${fgHex}) on ${surfaceName} (${bgHex}) has contrast ${ratio.toFixed(2)}:1, expected >= ${WCAG_AA_NORMAL_TEXT_RATIO}:1`
      );
    }
  }
});

test('semantic control border tokens in src/index.css meet WCAG 2.2 SC 1.4.11 (>= 3.0:1) on every dark control surface', () => {
  const cssPath = resolve(process.cwd(), 'src/index.css');
  const css = readFileSync(cssPath, 'utf8');
  const tokens = parseThemeTokens(css);

  for (const tokenName of REQUIRED_CONTROL_BORDER_TOKENS) {
    const borderHex = tokens[tokenName];
    assert.ok(borderHex, `Expected ${tokenName} to be defined in @theme block in src/index.css`);

    for (const [surfaceName, bgHex] of Object.entries(CONTROL_BORDER_SURFACES)) {
      const ratio = contrastRatio(borderHex, bgHex);
      assert.ok(
        ratio >= WCAG_AA_NON_TEXT_RATIO,
        `${tokenName} (${borderHex}) on ${surfaceName} (${bgHex}) has contrast ${ratio.toFixed(2)}:1, expected >= ${WCAG_AA_NON_TEXT_RATIO}:1`
      );
    }
  }

  assert.match(css, /\.control-field\s*\{/, 'Expected .control-field utility class in src/index.css');
  assert.match(css, /\.control-toggle\s*\{/, 'Expected .control-toggle utility class in src/index.css');
  assert.match(css, /\.control-checkbox\s*\{/, 'Expected .control-checkbox utility class in src/index.css');
  assert.match(
    css,
    /@media\s*\(\s*forced-colors:\s*active\s*\)\s*\{[\s\S]*border-color:\s*ButtonText;[\s\S]*outline:[\s\S]*Highlight;[\s\S]*\}/,
    'Expected @media (forced-colors: active) rule mapping control borders to ButtonText and focus outlines to Highlight'
  );

  let braceDepth = 0;
  for (const ch of css) {
    if (ch === '{') braceDepth++;
    if (ch === '}') braceDepth--;
    assert.ok(braceDepth >= 0, 'Unexpected extra closing brace in src/index.css');
  }
  assert.equal(braceDepth, 0, 'Unclosed brace in src/index.css');
});

test('primary blue wallet buttons meet WCAG 2.2 SC 1.4.3 (>= 4.5:1) at rest and on hover', () => {
  const WHITE = '#ffffff';
  const BLUE_600 = '#155dfc';
  const BLUE_700 = '#1447e6';
  const BLUE_500 = '#2b7fff';

  const restRatio = contrastRatio(WHITE, BLUE_600);
  const hoverRatio = contrastRatio(WHITE, BLUE_700);
  const failingHoverRatio = contrastRatio(WHITE, BLUE_500);

  assert.ok(
    restRatio >= WCAG_AA_NORMAL_TEXT_RATIO,
    `Expected white on blue-600 (${BLUE_600}) >= ${WCAG_AA_NORMAL_TEXT_RATIO}:1, got ${restRatio.toFixed(2)}:1`
  );
  assert.ok(
    hoverRatio >= WCAG_AA_NORMAL_TEXT_RATIO,
    `Expected white on blue-700 (${BLUE_700}) >= ${WCAG_AA_NORMAL_TEXT_RATIO}:1, got ${hoverRatio.toFixed(2)}:1`
  );
  assert.ok(
    failingHoverRatio < WCAG_AA_NORMAL_TEXT_RATIO,
    `Sanity check: white on blue-500 (${BLUE_500}) should fail AA (${failingHoverRatio.toFixed(2)}:1)`
  );

  for (const relPath of ['src/components/WalletModal.tsx', 'src/components/WalletOnboardingBanner.tsx']) {
    const source = readFileSync(resolve(process.cwd(), relPath), 'utf8');
    assert.doesNotMatch(
      source,
      /hover:bg-blue-500/,
      `${relPath} must not pair text-white with hover:bg-blue-500 (3.76:1 fails WCAG 2.2 SC 1.4.3)`
    );
    assert.match(
      source,
      /bg-blue-600\s+hover:bg-blue-700/,
      `Expected ${relPath} to pair bg-blue-600 with hover:bg-blue-700 for primary blue buttons`
    );
  }
});

test('WalletModal #custom-card-name placeholder meets WCAG 2.2 SC 1.4.3 (>= 4.5:1) on bg-zinc-900', () => {
  const ZINC_900 = '#18181b';
  const ZINC_400 = '#a1a1aa';
  const ZINC_500 = '#71717a';

  const passingRatio = contrastRatio(ZINC_400, ZINC_900);
  const failingRatio = contrastRatio(ZINC_500, ZINC_900);

  assert.ok(
    passingRatio >= WCAG_AA_NORMAL_TEXT_RATIO,
    `Expected zinc-400 (${ZINC_400}) on zinc-900 (${ZINC_900}) >= ${WCAG_AA_NORMAL_TEXT_RATIO}:1, got ${passingRatio.toFixed(2)}:1`
  );
  assert.ok(
    failingRatio < WCAG_AA_NORMAL_TEXT_RATIO,
    `Sanity check: zinc-500 (${ZINC_500}) on zinc-900 (${ZINC_900}) should fail AA (${failingRatio.toFixed(2)}:1)`
  );

  const source = readFileSync(resolve(process.cwd(), 'src/components/WalletModal.tsx'), 'utf8');
  const inputMatch = source.match(/id="custom-card-name"[\s\S]*?\/>/);
  assert.ok(inputMatch, 'Expected #custom-card-name input in src/components/WalletModal.tsx');
  assert.doesNotMatch(
    inputMatch[0],
    /placeholder:text-zinc-500/,
    '#custom-card-name must not use placeholder:text-zinc-500 (3.67:1 fails WCAG 2.2 SC 1.4.3 on bg-zinc-900)'
  );
  assert.match(
    inputMatch[0],
    /placeholder:text-zinc-400/,
    'Expected #custom-card-name to use placeholder:text-zinc-400 (>= 4.5:1 on bg-zinc-900)'
  );
});

test('personal surface tokens meet contrast in dark and light', () => {
  const css = readFileSync(resolve(process.cwd(), 'src/index.css'), 'utf8');
  const blocks = [...css.matchAll(/:root\s*\{([^}]*--paper:[^}]*)\}/g)].map(
    (m) => Object.fromEntries([...m[1].matchAll(/--([a-z-]+):\s*(#[0-9a-f]{6});/g)].map((t) => [t[1], t[2]]))
  );
  assert.equal(blocks.length, 2, 'one dark and one light set');
  for (const t of blocks) {
    for (const text of ['ink', 'ink-soft', 'status-good', 'status-check']) {
      assert.ok(contrastRatio(t[text], t.paper) >= 5.4, `--${text} on ${t.paper}`);
    }
    assert.ok(contrastRatio(t['action-on'], t.action) >= WCAG_AA_NORMAL_TEXT_RATIO, `button label on ${t.action}`);
    for (const edge of ['edge', 'action']) {
      assert.ok(contrastRatio(t[edge], t.paper) >= WCAG_AA_NON_TEXT_RATIO, `--${edge} on ${t.paper}`);
    }
  }
});
