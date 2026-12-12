/**
 * CP16A design preview: the proposed designs exist only in the demo preview, and production renders as
 * before - no design attribute, no preview module or fonts, Poppins on sign-in and sign-up, today's radii
 * and shadows. Also checks the proposed palette's contrast and the fonts' licences and coverage.
 */
import { readFileSync, readdirSync, statSync } from 'node:fs';
import path from 'node:path';
import { act, render, renderHook } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { useDesign, useNewDesign } from '@/design/design';
import { useAuthTypography } from '@/design/useAuthTypography';

const root = path.resolve(__dirname, '..');
const read = (p: string) => readFileSync(path.join(root, p), 'utf8');
const walk = (dir: string): string[] => readdirSync(dir).flatMap((e) => {
  const p = path.join(dir, e);
  return statSync(p).isDirectory() ? walk(p) : [p];
});

afterEach(() => {
  delete document.documentElement.dataset.design;
  document.documentElement.className = '';
});

describe('which design is showing', () => {
  it('is "current" unless the preview sets one, and follows changes', async () => {
    const { result } = renderHook(() => [useDesign(), useNewDesign()] as const);
    expect(result.current).toEqual(['current', false]);
    await act(async () => { document.documentElement.dataset.design = 'host'; await Promise.resolve(); });
    expect(result.current).toEqual(['host', true]);
    await act(async () => { document.documentElement.dataset.design = 'something-else'; await Promise.resolve(); });
    expect(result.current).toEqual(['current', false]);
  });
});

describe('the preview stays out of production', () => {
  it('only main.tsx imports the preview, behind the demo-build check', () => {
    const importers = walk(path.join(root, 'src')).filter((f) => /\.(tsx?|css)$/.test(f))
      .filter((f) => /^\s*(?:@?import\b|.*\bimport\()[^\n]*(?:design\/preview['"]|tokens\.css['"])/m.test(readFileSync(f, 'utf8')))
      .map((f) => path.relative(root, f));
    expect(importers.sort()).toEqual(['src/design/preview.tsx', 'src/main.tsx']); // preview.tsx imports tokens.css
    const main = read('src/main.tsx');
    expect(main).toMatch(/if \(import\.meta\.env\.VITE_DEMO === "1"\) \{\s*import\("@\/design\/preview"\)/);
    // Outside the demo build the module is replaced by an empty stub, so its CSS and fonts aren't emitted.
    expect(read('vite.config.ts')).toContain('find: /^@\\/design\\/preview$/, replacement: path.resolve(__dirname, "./src/design/preview.disabled.ts")');
    expect(read('src/design/preview.disabled.ts')).toMatch(/export function startDesignPreview\(\): void \{\}/);
    expect(read("vite.config.ts")).toMatch(/find: \/\^@\\\/design\\\/preview\$\/, replacement: path\.resolve\(__dirname, "\.\/src\/design\/preview\.disabled\.ts"\)/);
  });

  it('nothing outside the preview sets data-design', () => {
    const setters = walk(path.join(root, 'src')).filter((f) => /\.tsx?$/.test(f))
      .filter((f) => /dataset\.design\s*=/.test(readFileSync(f, 'utf8')))
      .map((f) => path.relative(root, f));
    expect(setters).toEqual(['src/design/preview.tsx']);
  });

  it('Satoshi is never stored where a production build would pick it up', () => {
    expect(walk(path.join(root, 'public')).some((f) => /satoshi/i.test(f))).toBe(false);
    expect(read('.gitignore')).toMatch(/^\.design-preview-fonts\/$/m);
  });
});

describe('production keeps its look', () => {
  it('index.css holds today\'s radii and Tailwind\'s default shadows for the new theme variables', () => {
    const css = read('src/index.css');
    for (const [v, value] of [
      ['--radius', '1rem'], ['--radius-xl', '0.75rem'], ['--radius-2xl', '1rem'], ['--radius-3xl', '1.5rem'],
      ['--elev-sm', '0 1px 2px 0 rgb(0 0 0 / 0.05)'],
      ['--elev', '0 1px 3px 0 rgb(0 0 0 / 0.1), 0 1px 2px -1px rgb(0 0 0 / 0.1)'],
      ['--elev-md', '0 4px 6px -1px rgb(0 0 0 / 0.1), 0 2px 4px -2px rgb(0 0 0 / 0.1)'],
      ['--elev-lg', '0 10px 15px -3px rgb(0 0 0 / 0.1), 0 4px 6px -4px rgb(0 0 0 / 0.1)'],
    ] as const) {
      expect(css, v).toContain(`${v}: ${value};`);
    }
    expect(css).toMatch(/--font-sans: 'Poppins'/);
    expect(read('tailwind.config.ts')).toMatch(/sans: \['var\(--font-sans\)'\]/);
  });

  it('sign-in and sign-up keep Poppins while they are on screen (menus and dialogs included)', () => {
    const { unmount } = render(<Probe />);
    expect(document.documentElement.classList.contains('auth-typography')).toBe(true);
    unmount();
    expect(document.documentElement.classList.contains('auth-typography')).toBe(false);
    expect(read('src/index.css')).toMatch(/html\.auth-typography \{\s*--font-sans: var\(--font-auth\);/);
    expect(read('src/design/tokens.css')).toMatch(/html\[data-design\]\.auth-typography \{\s*--font-sans: var\(--font-auth\);/);
    for (const f of ['src/pages/Auth.tsx', 'src/components/auth/AccountSetupGate.tsx', 'src/pages/AuthCallback.tsx']) {
      expect(read(f), f).toMatch(/useAuthTypography\(\);/);
    }
  });
});

function Probe() { useAuthTypography(); return null; }

describe('the proposed palette', () => {
  const lum = (hex: string) => {
    const [r, g, b] = [0, 2, 4].map((i) => parseInt(hex.slice(i + 1, i + 3), 16) / 255).map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
  };
  const ratio = (a: string, b: string) => { const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05); };
  it.each([
    ['ink on paper', '#191B18', '#FCFAF5', 4.5], ['secondary text on paper', '#5C6058', '#FCFAF5', 4.5], ['secondary text on beige', '#5C6058', '#F3EFE5', 4.5],
    ['paper on forest (buttons)', '#FCFAF5', '#194B38', 4.5], ['forest on beige', '#194B38', '#F3EFE5', 4.5], ['error on paper', '#B42318', '#FCFAF5', 4.5],
    ['warning on its surface', '#8A5300', '#FBF0D9', 4.5], ['success on its surface', '#1F6E43', '#E5F1E8', 4.5], ['field outline (3:1)', '#8E8A7E', '#FCFAF5', 3],
    ['dark: text on background', '#ECE7DC', '#121412', 4.5], ['dark: secondary text', '#A6AA9F', '#121412', 4.5], ['dark: button text on sage', '#0F1F16', '#8FC7A6', 4.5],
    ['dark: error', '#F59A90', '#121412', 4.5], ['dark: field outline (3:1)', '#6C7166', '#121412', 3],
  ])('%s meets WCAG AA', (_n, a, b, need) => {
    expect(ratio(a, b)).toBeGreaterThanOrEqual(need);
  });
});

describe('bundled fonts', () => {
  it('Host Grotesk and EB Garamond are SIL OFL 1.1, with latin-ext (Turkish) subsets', () => {
    for (const pkg of ['@fontsource-variable/host-grotesk', '@fontsource-variable/eb-garamond']) {
      const dir = path.join(root, 'node_modules', pkg);
      expect(JSON.parse(readFileSync(path.join(dir, 'package.json'), 'utf8')).license).toBe('OFL-1.1');
      expect(readFileSync(path.join(dir, 'LICENSE'), 'utf8')).toMatch(/SIL Open Font License, Version 1\.1/);
      expect(readdirSync(path.join(dir, 'files')).some((f) => f.includes('latin-ext'))).toBe(true);
    }
  });
});
