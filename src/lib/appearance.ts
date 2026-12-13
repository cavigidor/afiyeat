// CP16B: follow the device's appearance (light / dark) and, on iPhone, its text size.
//
// Appearance: WKWebView (and every browser) reports the system setting through
// `prefers-color-scheme`, and fires a change event when it flips - including while the app is open.
// We mirror it onto <html class="dark"> (Tailwind's dark variant and the .dark tokens in index.css),
// the theme-color meta tag and, in the native app, the status bar text colour.
//
// Text size: iOS WebKit exposes Dynamic Type through the `-apple-system-body` system font. We read the
// body size it resolves to and scale the root font size by it (17 pt is iOS's default body size), so
// everything sized in rem grows with the setting. Browsers that don't know the keyword (desktop
// Chrome/Firefox) are left at 100% - their own zoom still works. The scale is capped at 130%, the size
// the layouts were tested at; beyond that, iOS's own zoom gestures remain available. This has to be
// confirmed on an iPhone: it can't be exercised from a desktop browser.

import { isNative } from '@/lib/native';

export const LIGHT_BACKGROUND = '#FCFAF5';
export const DARK_BACKGROUND = '#121412';
export const MAX_TEXT_SCALE = 1.3;
const IOS_DEFAULT_BODY_PX = 17;

const darkQuery = () => (typeof window !== 'undefined' && window.matchMedia ? window.matchMedia('(prefers-color-scheme: dark)') : null);

export function systemPrefersDark(): boolean {
  return darkQuery()?.matches ?? false;
}

export function applyAppearance(dark: boolean, root: HTMLElement = document.documentElement): void {
  root.classList.toggle('dark', dark);
  const meta = document.querySelector('meta[name="theme-color"]');
  if (meta) meta.setAttribute('content', dark ? DARK_BACKGROUND : LIGHT_BACKGROUND);
  void setStatusBar(dark);
}

async function setStatusBar(dark: boolean): Promise<void> {
  if (!isNative()) return;
  try {
    const { StatusBar, Style } = await import('@capacitor/status-bar');
    // Style.Dark = light glyphs for a dark background; Style.Light = dark glyphs for a light one.
    await StatusBar.setStyle({ style: dark ? Style.Dark : Style.Light });
  } catch (err) {
    console.error('status bar style failed:', err);
  }
}

/** The Dynamic Type scale (1 = iOS default), or 1 where the platform doesn't expose it. */
export function dynamicTypeScale(): number {
  try {
    if (typeof CSS === 'undefined' || !CSS.supports('font', '-apple-system-body')) return 1;
    const probe = document.createElement('span');
    probe.style.font = '-apple-system-body';
    probe.style.position = 'absolute';
    probe.style.visibility = 'hidden';
    document.body.appendChild(probe);
    const px = parseFloat(getComputedStyle(probe).fontSize);
    probe.remove();
    if (!Number.isFinite(px) || px <= 0) return 1;
    return Math.min(MAX_TEXT_SCALE, Math.max(1, px / IOS_DEFAULT_BODY_PX));
  } catch {
    return 1;
  }
}

export function applyTextScale(scale: number, root: HTMLElement = document.documentElement): void {
  root.style.fontSize = scale === 1 ? '' : `${scale * 100}%`;
  root.dataset.textScale = String(scale);
}

let started = false;

/** Call once at startup. Safe to call again (no duplicate listeners). */
export function startAppearance(): void {
  if (started || typeof window === 'undefined') return;
  started = true;
  const query = darkQuery();
  applyAppearance(query?.matches ?? false);
  query?.addEventListener?.('change', (e) => applyAppearance(e.matches));
  const refreshText = () => applyTextScale(dynamicTypeScale());
  if (document.body) refreshText(); else window.addEventListener('DOMContentLoaded', refreshText, { once: true });
  // Coming back from the background (where the user may have changed Settings): re-read both.
  const refresh = () => { applyAppearance(systemPrefersDark()); refreshText(); };
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') refresh(); });
  if (isNative()) {
    void import('@capacitor/app').then(({ App }) => App.addListener('appStateChange', ({ isActive }) => { if (isActive) refresh(); })).catch(() => undefined);
  }
}

/** Tests only. */
export function __resetAppearanceForTests(): void { started = false; }
