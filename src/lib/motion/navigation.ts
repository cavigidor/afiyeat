// CP23: which way a navigation goes, so the entering screen can move the right way. Deeper screens push
// in from the right, going back comes in from the left, bottom-tab switches only fade briefly, and
// redirects or first renders don't move at all. Only the entering screen animates: the previous one is
// gone at once, so nothing invisible is ever left on screen to intercept a touch, and screen readers
// never meet two copies of a page.
import type { NavigationType } from 'react-router-dom';
import { enter } from './animate';
import { NAV_OFFSET_PX } from './tokens';

export type NavKind = 'forward' | 'back' | 'tab' | 'none';
export interface NavPoint { key: string; path: string; idx: number | null }

export function classifyNavigation(prev: NavPoint | null, next: NavPoint, type: NavigationType, isTab: (path: string) => boolean): NavKind {
  if (!prev || prev.key === next.key || prev.path === next.path) return 'none';
  if (isTab(prev.path) && isTab(next.path)) return 'tab';
  if (type === 'REPLACE') return 'none';
  if (type === 'POP') {
    if (prev.idx == null || next.idx == null || prev.idx === next.idx) return 'none';
    return next.idx < prev.idx ? 'back' : 'forward';
  }
  // A push to a tab's root from a deeper screen is the tab bar: not a deeper screen.
  return isTab(next.path) && !isTab(prev.path) ? 'tab' : 'forward';
}

// One answer per location, shared by everything that animates for it (routes and persistent tabs).
let last: NavPoint | null = null;
let cached: { key: string; kind: NavKind } | null = null;
export function navKindFor(next: NavPoint, type: NavigationType, isTab: (path: string) => boolean): NavKind {
  if (cached?.key === next.key) return cached.kind;
  const kind = classifyNavigation(last, next, type, isTab);
  last = next;
  cached = { key: next.key, kind };
  return kind;
}
export function __resetNavigationForTests() { last = null; cached = null; }

/** React Router keeps the history position in history.state.idx (Browser and Hash routers). */
export function historyIndex(): number | null {
  const idx = (typeof window !== 'undefined' ? (window.history.state as { idx?: unknown } | null)?.idx : null);
  return typeof idx === 'number' ? idx : null;
}

/**
 * Move a screen in. Its main content moves (the top bar stays, as on iOS); a screen with fixed-position
 * parts inside its content only fades, because a transform would carry those parts with it.
 */
export function enterScreen(container: HTMLElement | null, kind: NavKind) {
  // An empty container (a persistent tab's route renders nothing; the tab panel enters instead) needs nothing.
  if (!container || kind === 'none' || container.childElementCount === 0) return null;
  const target = container.querySelector<HTMLElement>('main') ?? container;
  const hasFixed = !!target.querySelector('.fixed, .sticky.bottom-0, [data-fixed]');
  if (kind === 'tab') return enter(target, { opacity: 0.55 }, { duration: 'tab' });
  const dx = kind === 'back' ? -NAV_OFFSET_PX : NAV_OFFSET_PX;
  return enter(target, hasFixed ? { opacity: 0.4 } : { transform: `translate3d(${dx}px,0,0)`, opacity: 0.4 }, { duration: 'nav' });
}
