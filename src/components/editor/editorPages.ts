// CP15.1: editor state helpers (kept out of the component files).
import { createContext, useContext } from 'react';

export const PageCtx = createContext<{ open: (id: string) => void; close: () => void } | null>(null);
/** Open or close a subpage from anywhere inside the editor. */
export const useEditorPages = () => {
  const ctx = useContext(PageCtx);
  if (!ctx) throw new Error('useEditorPages outside EditorShell');
  return ctx;
};


/** Stable snapshot compare for "has anything changed" (key order doesn't matter). */
export const snapshot = (v: unknown): string => JSON.stringify(v, (_k, x) => {
  if (x instanceof File) return `${x.name}:${x.size}`;
  if (x && typeof x === 'object' && !Array.isArray(x)) {
    return Object.fromEntries(Object.keys(x as Record<string, unknown>).sort().map((k) => [k, (x as Record<string, unknown>)[k]]));
  }
  return x;
});

export const photoSummary = (n: number) => (n === 0 ? undefined : `${n} photo${n === 1 ? '' : 's'}`);
export const notesSummary = (s: string) => s.trim().replace(/\s+/g, ' ') || undefined;
export const PRICE_LABELS = ['<$30', '<$50', '<$100', '$100+'];
