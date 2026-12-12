// CP16A design preview - DEMO BUILD ONLY.
//
// main.tsx imports this only when VITE_DEMO === '1' (npm run build:demo / the design preview launcher);
// the production build never includes it (checked by tests/designPreview.test.ts and by grepping dist/).
//
// It applies the chosen design before the first render (so there's no flash of the wrong design or font),
// and adds a small floating switcher: design (Current / Host Grotesk / Satoshi), light or dark, and text
// size (to try larger accessibility text). The same choice can be set in the URL for screenshots:
//   #/my-lists?design=host&theme=dark&text=1.3&switcher=0
import './tokens.css';
import { createRoot } from 'react-dom/client';
import { useEffect, useState } from 'react';
import { DESIGNS, type DesignId } from './design';

const KEY = 'afiyeat-design-preview-v1';
type Theme = 'light' | 'dark';
interface Choice { design: DesignId; theme: Theme; text: number; switcher: boolean; editorial: boolean }

const DEFAULT: Choice = { design: 'current', theme: 'light', text: 1, switcher: true, editorial: false };
const TEXT_SIZES = [1, 1.15, 1.3];

function readChoice(): Choice {
  let saved: Partial<Choice> = {};
  try { saved = JSON.parse(localStorage.getItem(KEY) || '{}'); } catch { /* fresh */ }
  // URL parameters (after the hash route) win, for repeatable screenshots.
  const q = new URLSearchParams(location.hash.split('?')[1] ?? location.search);
  const design = (q.get('design') ?? saved.design ?? DEFAULT.design) as DesignId;
  const theme = (q.get('theme') ?? saved.theme ?? DEFAULT.theme) as Theme;
  const text = Number(q.get('text') ?? saved.text ?? DEFAULT.text) || 1;
  const switcher = q.get('switcher') ? q.get('switcher') !== '0' : saved.switcher ?? true;
  const editorial = q.get('editorial') ? q.get('editorial') === '1' : saved.editorial ?? false;
  return {
    design: DESIGNS.some((d) => d.id === design) ? design : DEFAULT.design,
    theme: theme === 'dark' ? 'dark' : 'light',
    text, switcher, editorial,
  };
}

function apply(c: Choice) {
  const root = document.documentElement;
  if (c.design === 'current') delete root.dataset.design; else root.dataset.design = c.design;
  root.classList.toggle('dark', c.theme === 'dark');
  root.style.fontSize = c.text === 1 ? '' : `${16 * c.text}px`;
  root.dataset.editorial = c.editorial ? 'on' : 'off';
  try { localStorage.setItem(KEY, JSON.stringify(c)); } catch { /* private mode */ }
}

/** Is the chosen typeface really loaded (Satoshi must be supplied by the owner)? */
async function fontReady(design: DesignId): Promise<boolean> {
  const family = design === 'host' ? 'Host Grotesk Variable' : design === 'satoshi' ? 'Satoshi Variable' : 'Poppins';
  try {
    await Promise.all(['400', '500', '600'].map((w) => document.fonts.load(`${w} 16px "${family}"`, 'Afiyeat ğşİ')));
    return document.fonts.check(`500 16px "${family}"`, 'Afiyeat');
  } catch {
    return false;
  }
}

/** Applies the saved choice and waits (briefly) for its font, so the first paint is already right. */
export async function startDesignPreview(): Promise<void> {
  const choice = readChoice();
  apply(choice);
  await Promise.race([fontReady(choice.design), new Promise((r) => setTimeout(r, 1500))]);
  const host = document.createElement('div');
  host.id = 'design-preview-switcher';
  document.body.appendChild(host);
  createRoot(host).render(<Switcher initial={choice} />);
}

function Switcher({ initial }: { initial: Choice }) {
  const [c, setC] = useState(initial);
  const [open, setOpen] = useState(false);
  const [fontOk, setFontOk] = useState(true);
  useEffect(() => { apply(c); void fontReady(c.design).then(setFontOk); }, [c]);
  if (!c.switcher) return null;
  const set = (patch: Partial<Choice>) => setC((prev) => ({ ...prev, ...patch }));
  const missing = !fontOk && c.design === 'satoshi';

  // Deliberately plain, fixed styles (not the app's tokens), so the switcher looks the same in every design.
  const panel: React.CSSProperties = {
    position: 'fixed', right: 8, top: 'calc(env(safe-area-inset-top, 0px) + 56px)', zIndex: 2147483000,
    font: '13px/1.3 -apple-system, BlinkMacSystemFont, "Helvetica Neue", Arial, sans-serif', color: '#111',
  };
  const btn = (active: boolean): React.CSSProperties => ({
    minHeight: 36, padding: '6px 10px', borderRadius: 8, border: '1px solid #bbb', cursor: 'pointer',
    background: active ? '#111' : '#fff', color: active ? '#fff' : '#111', font: 'inherit', textAlign: 'left',
  });
  return (
    <div style={panel} data-design-switcher>
      {!open ? (
        <button type="button" onClick={() => setOpen(true)} aria-label="Open design preview switcher"
          style={{ ...btn(false), boxShadow: '0 2px 8px rgba(0,0,0,.25)', fontWeight: 600 }}>
          Aa · {DESIGNS.find((d) => d.id === c.design)?.label}{c.theme === 'dark' ? ' · Dark' : ''}
        </button>
      ) : (
        <div role="dialog" aria-label="Design preview" style={{ width: 236, background: '#fff', border: '1px solid #bbb', borderRadius: 12, padding: 10, boxShadow: '0 6px 24px rgba(0,0,0,.3)', display: 'grid', gap: 8 }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <strong>Design preview</strong>
            <button type="button" onClick={() => setOpen(false)} aria-label="Close" style={{ ...btn(false), minHeight: 32, padding: '2px 10px' }}>Done</button>
          </div>
          <div style={{ color: '#555' }}>Demo data only. Not part of the app.</div>
          <div role="radiogroup" aria-label="Design" style={{ display: 'grid', gap: 4 }}>
            {DESIGNS.map((d) => (
              <button key={d.id} type="button" role="radio" aria-checked={c.design === d.id} onClick={() => set({ design: d.id })} style={btn(c.design === d.id)}>
                <div style={{ fontWeight: 600 }}>{d.label}</div>
                <div style={{ opacity: 0.75, fontSize: 12 }}>{d.note}</div>
              </button>
            ))}
          </div>
          {missing && (
            <div role="alert" style={{ background: '#fff3cd', border: '1px solid #e0c060', borderRadius: 8, padding: 8 }}>
              Satoshi isn’t installed for this preview, so text falls back to the system font. Run the launcher again after adding Satoshi (see docs/design/cp16/README.md).
            </div>
          )}
          <div role="radiogroup" aria-label="Appearance" style={{ display: 'flex', gap: 4 }}>
            {(['light', 'dark'] as const).map((t) => (
              <button key={t} type="button" role="radio" aria-checked={c.theme === t} onClick={() => set({ theme: t })} style={{ ...btn(c.theme === t), flex: 1, textAlign: 'center' }}>
                {t === 'light' ? 'Light' : 'Dark'}
              </button>
            ))}
          </div>
          <div role="radiogroup" aria-label="Text size" style={{ display: 'flex', gap: 4 }}>
            {TEXT_SIZES.map((t) => (
              <button key={t} type="button" role="radio" aria-checked={c.text === t} onClick={() => set({ text: t })} style={{ ...btn(c.text === t), flex: 1, textAlign: 'center' }}>
                {Math.round(t * 100)}%
              </button>
            ))}
          </div>
          {c.design !== 'current' && (
            <label style={{ display: 'flex', alignItems: 'center', gap: 8, minHeight: 32 }}>
              <input type="checkbox" checked={c.editorial} onChange={(e) => set({ editorial: e.target.checked })} />
              Serif titles on Afiyeat Picks
            </label>
          )}
        </div>
      )}
    </div>
  );
}
