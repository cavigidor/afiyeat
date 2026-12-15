// CP23A interactive motion preview (demo builds only; other builds resolve this to a stub). The real app,
// its real screens and components, on the demo's invented data - with a panel to switch Current /
// Proposed motion, Reduce Motion, slow playback (inspection only) and appearance, and shortcuts to the
// representative flows. Nothing here exists in production.
import { useEffect, useState } from 'react';
import { applyAppearance } from '@/lib/appearance';
import { useNavigate } from 'react-router-dom';
import { UnlockCelebration } from '@/components/achievements/UnlockCelebration';
import { BADGES } from '@/lib/achievements/definitions';
import { FRIEND } from '../fixtures';
import { K } from './flag';

const get = (k: string) => { try { return localStorage.getItem(k); } catch { return null; } };
const set = (k: string, v: string | null) => { try { if (v === null) localStorage.removeItem(k); else localStorage.setItem(k, v); } catch { /* memory only */ } };
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

function firstListId(name?: string): string | null {
  try {
    const db = JSON.parse(get('afiyeat-demo-db-v1') ?? '{}');
    const lists = (db.custom_lists ?? []) as Array<{ id: string; name: string }>;
    return (name ? lists.find((l) => l.name === name) : null)?.id ?? lists[0]?.id ?? null;
  } catch { return null; }
}

export default function MotionPreview() {
  const navigate = useNavigate();
  const [open, setOpen] = useState(true);
  const [mode, setMode] = useState(document.documentElement.dataset.motion ?? 'proposed');
  const [reduce, setReduce] = useState(get(K.reduce) === '1');
  const [slow, setSlow] = useState(get(K.slow) === '1');
  const [dark, setDark] = useState(document.documentElement.classList.contains('dark'));
  const [celebrate, setCelebrate] = useState(false);

  const chooseMode = (m: 'current' | 'proposed') => {
    if (m === mode) return;
    set(K.mode, m);
    setMode(m);
    location.reload(); // every screen picks the mode up from the start (same screen, same data)
  };
  const toggleReduce = () => {
    const v = !reduce;
    set(K.reduce, v ? '1' : null);
    if (v) document.documentElement.dataset.reduceMotion = '1'; else delete document.documentElement.dataset.reduceMotion;
    setReduce(v);
  };
  const toggleSlow = () => {
    const v = !slow;
    set(K.slow, v ? '1' : null);
    document.documentElement.style.setProperty('--m-speed', v ? '5' : '1');
    setSlow(v);
  };
  const toggleDark = (v: boolean) => { set(K.dark, v ? '1' : null); applyAppearance(v); setDark(v); };
  // The app mirrors the system appearance at start-up; re-apply the preview's own choice after it.
  useEffect(() => { if (localStorage.getItem(K.dark) === '1') { applyAppearance(true); setDark(true); } }, []);
  const path = async (...steps: string[]) => { for (const s of steps) { navigate(s); await sleep(450); } };

  const SHORTCUTS: Array<[string, () => void]> = [
    ['Lists → a list', () => void path('/my-lists', `/my-lists/${firstListId('Coffee Beans') ?? ''}`)],
    ['Profile → My Passport', () => void path('/profile', '/my-passport')],
    ['Profile → Achievements', () => void path('/profile', '/achievements')],
    ['Search → a profile', () => void path('/search', `/u/${FRIEND}`)],
    ['Picks → a collection', () => void path('/picks', '/picks/demo-pick-coffee')],
    ['Explore (tab)', () => navigate('/explore')],
    ['Back', () => navigate(-1)],
    ['Achievement celebration', () => setCelebrate(true)],
  ];

  const btn = (on: boolean): React.CSSProperties => ({ font: 'inherit', borderRadius: 8, padding: '6px 8px', border: '1px solid #555', background: on ? '#fff' : 'transparent', color: on ? '#111' : '#eee' });
  const row: React.CSSProperties = { display: 'flex', flexWrap: 'wrap', gap: 4 };
  return (
    <>
      {celebrate && <UnlockCelebration badge={BADGES[0]} tier={2} onDismiss={() => setCelebrate(false)} />}
      <div
        id="cp23-motion-preview"
        style={{ position: 'fixed', right: 8, bottom: 'calc(env(safe-area-inset-bottom) + 76px)', zIndex: 70, maxWidth: 300, maxHeight: '62vh', overflowY: 'auto', background: 'rgba(24,24,22,.94)', color: '#eee', borderRadius: 14, padding: 10, font: '12px/1.35 system-ui, sans-serif', boxShadow: '0 6px 24px rgba(0,0,0,.3)' }}
      >
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
          <strong>Motion preview · demo data</strong>
          <button type="button" style={btn(false)} onClick={() => setOpen(!open)}>{open ? 'Hide' : 'Show'}</button>
        </div>
        {open && (
          <div style={{ display: 'grid', gap: 6, marginTop: 8 }}>
            <div style={row}>
              <button type="button" style={btn(mode === 'current')} onClick={() => chooseMode('current')}>Current</button>
              <button type="button" style={btn(mode === 'proposed')} onClick={() => chooseMode('proposed')}>Proposed</button>
            </div>
            <div style={row}>
              <button type="button" style={btn(reduce)} onClick={toggleReduce}>Reduce Motion</button>
              <button type="button" style={btn(slow)} onClick={toggleSlow}>Slow ×5 (inspect)</button>
              <button type="button" style={btn(!dark)} onClick={() => toggleDark(false)}>Light</button>
              <button type="button" style={btn(dark)} onClick={() => toggleDark(true)}>Dark</button>
            </div>
            <div style={row}>{SHORTCUTS.map(([l, f]) => <button key={l} type="button" style={btn(false)} onClick={f}>{l}</button>)}</div>
            <p style={{ margin: 0, color: '#bbb' }}>
              Also try: bottom tabs; Explore chips; Lists Mine / Shared; a list's status segments, Grid / Rows (view menu) and an item (sheet, status → done); + to add (editor, More details, Save); Surprise me on Lists; My Passport → My World tabs and Globe appearance.
              {reduce && mode === 'current' && ' Reduce Motion here simulates the setting for the proposed system and the app’s own safety net.'}
              {slow && ' Slow playback is for inspection only.'}
            </p>
          </div>
        )}
      </div>
    </>
  );
}
