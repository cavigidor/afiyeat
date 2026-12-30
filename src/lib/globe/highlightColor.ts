// My World (CP22): the colour completed countries are painted in. An appearance preference only: it is
// saved on this device, and it never touches statistics, completion or badges.
import { useCallback, useSyncExternalStore } from 'react';

export interface HighlightSwatch { id: string; label: string; hex: string }

export const HIGHLIGHT_SWATCHES: readonly HighlightSwatch[] = [
  { id: 'terracotta', label: 'Terracotta', hex: '#C77549' },
  { id: 'forest', label: 'Forest green', hex: '#3F7A55' },
  { id: 'ochre', label: 'Golden ochre', hex: '#C9962E' },
  { id: 'blue', label: 'Muted blue', hex: '#4F78A6' },
  { id: 'rose', label: 'Rose', hex: '#C46A7E' },
  { id: 'lavender', label: 'Lavender', hex: '#8A79B8' },
];
export const DEFAULT_HIGHLIGHT = HIGHLIGHT_SWATCHES[0].hex;
export const HIGHLIGHT_KEY = 'afiyeat-globe-highlight';

const HEX = /^#[0-9a-f]{6}$/i;

/** Hex to linear-free sRGB 0..1. */
export function hexToRgb(hex: string): [number, number, number] {
  const n = parseInt(hex.slice(1), 16);
  return [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255];
}

function relLum([r, g, b]: [number, number, number]) {
  const f = (c: number) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
  return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b);
}
export function contrast(a: string, b: string) {
  const [x, y] = [relLum(hexToRgb(a)), relLum(hexToRgb(b))].sort((p, q) => q - p);
  return (x + 0.05) / (y + 0.05);
}

/** The land and sea the highlight has to stand out against (globe material colours). */
export const LAND_HEX = '#E9DDC2';
export const SEA_HEX = '#2C5A55';

/**
 * A custom colour is accepted only if it stays distinguishable from the sandstone land (and isn't lost in
 * the sea): very pale or sea-like colours are nudged darker/lighter until they are.
 */
export function usableHighlight(hex: string): string {
  if (!HEX.test(hex)) return DEFAULT_HIGHLIGHT;
  let [r, g, b] = hexToRgb(hex);
  const toHex = () => `#${[r, g, b].map((c) => Math.round(Math.min(1, Math.max(0, c)) * 255).toString(16).padStart(2, '0')).join('')}`;
  for (let i = 0; i < 24 && contrast(toHex(), LAND_HEX) < 1.6; i += 1) { r *= 0.92; g *= 0.92; b *= 0.92; }
  return toHex().toUpperCase();
}

const listeners = new Set<() => void>();
let memory: string | null = null; // when storage isn't available (private browsing): this session only
function read(): string {
  try {
    const v = localStorage.getItem(HIGHLIGHT_KEY);
    return v && HEX.test(v) ? v.toUpperCase() : DEFAULT_HIGHLIGHT;
  } catch {
    return memory ?? DEFAULT_HIGHLIGHT;
  }
}

export function setHighlightColor(hex: string | null) {
  memory = hex === null ? null : usableHighlight(hex);
  try {
    if (hex === null || hex.toUpperCase() === DEFAULT_HIGHLIGHT) localStorage.removeItem(HIGHLIGHT_KEY);
    else localStorage.setItem(HIGHLIGHT_KEY, usableHighlight(hex));
  } catch { /* private mode: applies for this session only */ }
  listeners.forEach((l) => l());
}

/** The saved highlight colour, live. */
export function useHighlightColor(): [string, (hex: string | null) => void] {
  const value = useSyncExternalStore(
    (l) => { listeners.add(l); return () => listeners.delete(l); },
    read,
    () => DEFAULT_HIGHLIGHT,
  );
  return [value, useCallback((hex: string | null) => setHighlightColor(hex), [])];
}

function hue(hex: string): number {
  const [r, g, b] = hexToRgb(hex);
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  if (max === min) return 0;
  const d = max - min;
  const h = max === r ? ((g - b) / d) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
  return (h * 60 + 360) % 360;
}

/**
 * CP26.2: the colour origins are painted in when they share the globe with places visited - the swatch
 * whose hue is furthest from the chosen highlight, so the two layers never look alike.
 */
export function originColorFor(highlight: string): string {
  const h = hue(highlight);
  const dist = (x: string) => { const d = Math.abs(hue(x) - h) % 360; return Math.min(d, 360 - d); };
  return [...HIGHLIGHT_SWATCHES].sort((a, b) => dist(b.hex) - dist(a.hex))[0].hex;
}
