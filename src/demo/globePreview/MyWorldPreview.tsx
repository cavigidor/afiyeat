// CP22B demo preview panel for My World (demo builds only; production resolves this to a stub). My World
// itself is the real section on the real My Passport page; with `?globe` the signed-in demo user's
// achievement records are SYNTHETIC data sets (achievementOverride.ts), so the totals, the globe and the
// badges all agree. The panel switches data sets, makes live edits the way real ones arrive (the query is
// invalidated and refetched), simulates the app going inactive, context loss and leaving the page, and
// shows measured performance.
import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { focusManager, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { useAuth } from '@/contexts/AuthContext';
import { achievementsKey } from '@/hooks/useAchievements';
import type { GlobeHandle } from '@/components/globe/GlobeCanvas';
import { GLOBE_REDUCE_KEY } from './flag';
import { addPreviewEdit, DIST_KEY, NO_WEBGL_KEY, previewDistribution, resetPreviewEdits, type PreviewEdit } from './achievementOverride';
import type { WorldDistribution } from './syntheticWorld';

const get = (k: string) => { try { return localStorage.getItem(k); } catch { return null; } };
const set = (k: string, v: string | null) => { try { if (v === null) localStorage.removeItem(k); else localStorage.setItem(k, v); } catch { /* memory only */ } };
const handle = () => (window as unknown as { __afiyeatGlobe?: { current: GlobeHandle | null } }).__afiyeatGlobe?.current ?? null;
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

const DISTRIBUTIONS: Array<[WorldDistribution, string]> = [['empty', 'Empty'], ['limited', 'Limited'], ['substantial', 'Substantial'], ['incomplete', 'Incomplete data'], ['regional', 'Regions (CP26)']];
const EDITS: Array<[string, PreviewEdit]> = [
  ['Visit Nairobi (Kenya)', { kind: 'complete', name: 'Nairobi' }],
  ['Cusco back to Planned (Peru)', { kind: 'uncomplete', name: 'Cusco' }],
  ['Patagonia → Argentina', { kind: 'setValue', name: 'Patagonia', value: 'Argentina' }],
  ['Delete Cairo (Egypt)', { kind: 'delete', name: 'Cairo' }],
  ['Delete one Reykjavík copy', { kind: 'delete', name: 'Reykjavík', which: 'first' }],
  ['Add Ha Long Bay, visited (Vietnam)', { kind: 'add', list: 'syn-travel', name: 'Ha Long Bay', value: 'Vietnam', done: true }],
];

export default function MyWorldPreview() {
  const qc = useQueryClient();
  const { user } = useAuth();
  const navigate = useNavigate();
  const [open, setOpen] = useState(false);
  const [dist, setDist] = useState<WorldDistribution>(previewDistribution);
  const [dark, setDark] = useState(() => document.documentElement.classList.contains('dark'));
  const [reduce, setReduce] = useState(() => get(GLOBE_REDUCE_KEY) === '1');
  const [active, setActive] = useState(true);
  const [stats, setStats] = useState('');
  const refresh = () => qc.invalidateQueries({ queryKey: achievementsKey(user?.id) });

  useEffect(() => { document.documentElement.classList.toggle('dark', dark); }, [dark]);
  useEffect(() => { set(GLOBE_REDUCE_KEY, reduce ? '1' : '0'); }, [reduce]);
  useEffect(() => {
    const onOpen = (e: Event) => {
      const { name, path } = (e as CustomEvent<{ name: string; path: string }>).detail;
      toast(`Synthetic item “${name}”`, { description: `With real data this opens ${path}` });
    };
    window.addEventListener('afiyeat-globe-preview-open', onOpen);
    const t = window.setInterval(() => {
      const s = handle()?.stats();
      const canvases = document.querySelectorAll('canvas[data-testid=globe-canvas]').length;
      setStats(s
        ? [
          `Quality ${s.quality} · init ${s.initMs} ms · first frame ${s.firstFrameMs} ms${s.qualitySwitchMs ? ` · last switch ${s.qualitySwitchMs} ms` : ''}`,
          s.fps ? `Moving: ${s.fps} fps (median ${s.frameMs} ms, JS ${s.cpuMs} ms)` : 'Idle: not drawing',
          `Pixel ratio ${s.pixelRatio}/${s.maxPixelRatio} · ${s.drawCalls} draws · ${Math.round(s.triangles / 1000)}k tris`,
          `GPU textures ~${(s.textureBytes / 1048576).toFixed(0)} MB · decoded images ${(s.decodedImageBytes / 1048576).toFixed(0)} MB · pick ${(s.pickBytes / 1048576).toFixed(0)} MB`,
          `Canvases ${canvases} · frames ${s.frames}${s.contextRestores ? ` · context rebuilds ${s.contextRestores}` : ''}`,
        ].join('\n')
        : `Globe not running · canvases ${canvases}`);
    }, 500);
    return () => { window.clearInterval(t); window.removeEventListener('afiyeat-globe-preview-open', onOpen); };
  }, []);

  const pickDist = (d: WorldDistribution) => { set(DIST_KEY, d); resetPreviewEdits(); setDist(d); void refresh(); };
  const edit = (e: PreviewEdit) => { addPreviewEdit(e); void refresh(); };
  const loseRepeatedly = async () => {
    for (let i = 0; i < 3; i += 1) {
      handle()?.loseContext();
      await sleep(1800);
    }
  };
  const leaveAndReturn = async () => {
    for (let i = 0; i < 10; i += 1) {
      navigate('/profile');
      await sleep(150);
      navigate('/my-passport');
      await sleep(450);
    }
    toast(`Left and came back 10 times: ${document.querySelectorAll('canvas[data-testid=globe-canvas]').length} globe canvas in the page`);
  };

  const btn = (on: boolean): React.CSSProperties => ({ font: 'inherit', borderRadius: 8, padding: '6px 8px', border: '1px solid #555', background: on ? '#fff' : 'transparent', color: on ? '#111' : '#eee' });
  const row: React.CSSProperties = { display: 'flex', flexWrap: 'wrap', gap: 4 };
  return (
    <div
      id="cp22-globe-preview"
      style={{ position: 'fixed', left: 8, bottom: 'calc(env(safe-area-inset-bottom) + 76px)', zIndex: 60, maxWidth: 320, maxHeight: '70vh', overflowY: 'auto', background: 'rgba(24,24,22,.94)', color: '#eee', borderRadius: 14, padding: 10, font: '12px/1.35 system-ui, sans-serif', boxShadow: '0 6px 24px rgba(0,0,0,.3)' }}
    >
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
        <strong>Globe preview · synthetic data</strong>
        <button type="button" style={btn(false)} onClick={() => setOpen(!open)}>{open ? 'Hide' : 'Show'}</button>
      </div>
      {open && (
        <div style={{ display: 'grid', gap: 6, marginTop: 8 }}>
          <div style={row}>{DISTRIBUTIONS.map(([k, l]) => <button key={k} type="button" style={btn(dist === k)} onClick={() => pickDist(k)}>{l}</button>)}</div>
          <div style={row}>{EDITS.map(([l, e]) => <button key={l} type="button" style={btn(false)} onClick={() => edit(e)}>{l}</button>)}</div>
          <div style={row}>
            <button type="button" style={btn(!dark)} onClick={() => setDark(false)}>Light</button>
            <button type="button" style={btn(dark)} onClick={() => setDark(true)}>Dark</button>
            <button type="button" style={btn(reduce)} onClick={() => setReduce(!reduce)}>Reduce Motion</button>
          </div>
          <div style={row}>
            <button type="button" style={btn(!active)} onClick={() => { const a = !active; setActive(a); focusManager.setFocused(a); }}>{active ? 'App → inactive' : 'App → active'}</button>
            <button type="button" style={btn(false)} onClick={() => { if (!handle()?.loseContext()) toast('Context loss can’t be simulated here'); }}>Lose context</button>
            <button type="button" style={btn(false)} onClick={() => void loseRepeatedly()}>Lose ×3</button>
            <button type="button" style={btn(false)} onClick={() => void leaveAndReturn()}>Leave & return ×10</button>
            <button type="button" style={btn(get(NO_WEBGL_KEY) === '1')} onClick={() => { set(NO_WEBGL_KEY, get(NO_WEBGL_KEY) === '1' ? null : '1'); location.reload(); }}>No WebGL</button>
          </div>
          <pre style={{ margin: 0, whiteSpace: 'pre-wrap', font: '11px/1.35 ui-monospace, monospace', color: '#cfd8d2' }} data-testid="globe-stats">{stats}</pre>
        </div>
      )}
    </div>
  );
}
