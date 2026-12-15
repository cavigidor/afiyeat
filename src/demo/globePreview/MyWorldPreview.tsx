// CP22A interactive preview of My World (demo builds only). The real renderer and the real adapter, fed
// with SYNTHETIC records; the panel switches data distributions, appearance, Reduce Motion and failure
// cases, and shows measured performance. Never in production builds.
import { useEffect, useMemo, useRef, useState } from 'react';
import { toast } from 'sonner';
import { MyWorld } from '@/components/globe/MyWorld';
import type { GlobeHandle } from '@/components/globe/GlobeCanvas';
import { computeWorld, type WorldEntry } from '@/lib/globe/world';
import { syntheticWorldData, type WorldDistribution } from './syntheticWorld';
import { GLOBE_REDUCE_KEY } from './flag';

const DIST_KEY = 'afiyeat-demo-globe-distribution';
const get = (k: string) => { try { return localStorage.getItem(k); } catch { return null; } };
const set = (k: string, v: string | null) => { try { if (v === null) localStorage.removeItem(k); else localStorage.setItem(k, v); } catch { /* memory only */ } };

const DISTRIBUTIONS: Array<[WorldDistribution, string]> = [['empty', 'Empty'], ['limited', 'Limited'], ['substantial', 'Substantial'], ['incomplete', 'Incomplete data']];

export default function MyWorldPreview() {
  const [dist, setDist] = useState<WorldDistribution>(() => (get(DIST_KEY) as WorldDistribution) || 'substantial');
  const [dark, setDark] = useState(() => document.documentElement.classList.contains('dark'));
  const [reduce, setReduce] = useState(() => get(GLOBE_REDUCE_KEY) === '1');
  const [fallback, setFallback] = useState(false);
  const [mounted, setMounted] = useState(true);
  const [open, setOpen] = useState(false);
  const [stats, setStats] = useState('');
  const globe = useRef<GlobeHandle | null>(null);
  const world = useMemo(() => computeWorld(syntheticWorldData(dist)), [dist]);
  // For the acceptance script (scripts/globe/acceptance.mjs): the same handle the section uses.
  useEffect(() => { (window as unknown as { __afiyeatGlobe?: unknown }).__afiyeatGlobe = globe; }, []);

  useEffect(() => { set(DIST_KEY, dist); }, [dist]);
  useEffect(() => { document.documentElement.classList.toggle('dark', dark); }, [dark]);
  useEffect(() => { set(GLOBE_REDUCE_KEY, reduce ? '1' : '0'); }, [reduce]);
  useEffect(() => {
    const t = window.setInterval(() => {
      const s = globe.current?.stats();
      const canvases = document.querySelectorAll('canvas[data-testid=globe-canvas]').length;
      setStats(s
        ? [
          `Init ${s.initMs} ms · first frame ${s.firstFrameMs} ms`,
          s.fps ? `Moving: ${s.fps} fps (median ${s.frameMs} ms, JS ${s.cpuMs} ms)` : 'Idle: not drawing',
          `Pixel ratio ${s.pixelRatio}/${s.maxPixelRatio} · ${s.drawCalls} draws · ${Math.round(s.triangles / 1000)}k tris`,
          `Textures ~${(s.textureBytes / 1048576).toFixed(1)} MB · geometry ${(s.geometryBytes / 1048576).toFixed(1)} MB`,
          `Canvases ${canvases} · frames ${s.frames}${s.contextRestores ? ` · restores ${s.contextRestores}` : ''}`,
        ].join('\n')
        : `Globe not running · canvases ${canvases}`);
    }, 500);
    return () => window.clearInterval(t);
  }, []);

  const onOpenEntry = (e: WorldEntry) => toast(`Synthetic item “${e.name}”`, { description: `With real data this opens ${e.path}` });
  const remountMany = async () => {
    for (let i = 0; i < 10; i += 1) {
      setMounted(false);
      await new Promise((r) => setTimeout(r, 60));
      setMounted(true);
      await new Promise((r) => setTimeout(r, 160));
    }
    toast(`Mounted 10 times: ${document.querySelectorAll('canvas[data-testid=globe-canvas]').length} globe canvas in the page`);
  };

  const btn = (on: boolean): React.CSSProperties => ({ font: 'inherit', borderRadius: 8, padding: '6px 8px', border: '1px solid #555', background: on ? '#fff' : 'transparent', color: on ? '#111' : '#eee' });
  return (
    <>
      {mounted && <MyWorld key={fallback ? 'fb' : 'gl'} world={world} synthetic onOpenEntry={onOpenEntry} forceFallback={fallback} globeRef={globe} />}
      <div
        id="cp22-globe-preview"
        style={{ position: 'fixed', left: 8, bottom: 'calc(env(safe-area-inset-bottom) + 76px)', zIndex: 60, maxWidth: 300, background: 'rgba(24,24,22,.94)', color: '#eee', borderRadius: 14, padding: 10, font: '12px/1.35 system-ui, sans-serif', boxShadow: '0 6px 24px rgba(0,0,0,.3)' }}
      >
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
          <strong>Globe preview · synthetic data</strong>
          <button type="button" style={btn(false)} onClick={() => setOpen(!open)}>{open ? 'Hide' : 'Show'}</button>
        </div>
        {open && (
          <div style={{ display: 'grid', gap: 6, marginTop: 8 }}>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 4 }}>
              {DISTRIBUTIONS.map(([k, l]) => <button key={k} type="button" style={btn(dist === k)} onClick={() => setDist(k)}>{l}</button>)}
            </div>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 4 }}>
              <button type="button" style={btn(!dark)} onClick={() => setDark(false)}>Light</button>
              <button type="button" style={btn(dark)} onClick={() => setDark(true)}>Dark</button>
              <button type="button" style={btn(reduce)} onClick={() => setReduce(!reduce)}>Reduce Motion</button>
            </div>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 4 }}>
              <button type="button" style={btn(fallback)} onClick={() => setFallback(!fallback)}>No WebGL</button>
              <button type="button" style={btn(false)} onClick={() => { if (!globe.current?.loseContext()) toast('Context loss can’t be simulated here'); }}>Lose context</button>
              <button type="button" style={btn(false)} onClick={() => void remountMany()}>Remount ×10</button>
            </div>
            <pre style={{ margin: 0, whiteSpace: 'pre-wrap', font: '11px/1.35 ui-monospace, monospace', color: '#cfd8d2' }} data-testid="globe-stats">{stats}</pre>
          </div>
        )}
      </div>
    </>
  );
}
