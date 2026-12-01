import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import type { FontInfo } from './catalog.js';

const require = createRequire(import.meta.url);
const cache = new Map<string, string>();

/** latin + latin-ext so accented names (José, Łukasz, Ngô…) render and extract correctly. */
const SUBSETS: Array<{ subset: string; range: string }> = [
  {
    subset: 'latin',
    range:
      'U+0000-00FF, U+0131, U+0152-0153, U+02BB-02BC, U+02C6, U+02DA, U+02DC, U+0304, U+0308, U+0329, U+2000-206F, U+20AC, U+2122, U+2191, U+2193, U+2212, U+2215, U+FEFF, U+FFFD',
  },
  {
    subset: 'latin-ext',
    range:
      'U+0100-02BA, U+02BD-02C5, U+02C7-02CC, U+02CE-02D7, U+02DD-02FF, U+0304, U+0308, U+0329, U+1D00-1DBF, U+1E00-1E9F, U+1EF2-1EFF, U+2020, U+20A0-20AB, U+20AD-20C0, U+2113, U+2C60-2C7F, U+A720-A7FF',
  },
];

function dataUri(pkg: string, file: string): string | null {
  try {
    const path = require.resolve(`@fontsource/${pkg}/files/${file}`);
    return `data:font/woff2;base64,${readFileSync(path).toString('base64')}`;
  } catch {
    return null;
  }
}

/** @font-face rules with the font files inlined: rendering never touches the network, and Chromium embeds subsets. */
export function fontFaceCss(font: FontInfo): string {
  const cached = cache.get(font.id);
  if (cached) return cached;
  const rules: string[] = [];
  for (const weight of [400, 700]) {
    for (const style of ['normal', 'italic'] as const) {
      for (const { subset, range } of SUBSETS) {
        const uri = dataUri(
          font.pkg,
          `${font.pkg}-${subset}-${weight}-${style}.woff2`,
        );
        if (!uri) continue;
        rules.push(
          `@font-face{font-family:'${font.family}';font-style:${style};font-weight:${weight};font-display:block;src:url(${uri}) format('woff2');unicode-range:${range};}`,
        );
      }
    }
  }
  const css = rules.join('\n');
  cache.set(font.id, css);
  return css;
}
