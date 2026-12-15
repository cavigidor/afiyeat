// CP22: the globe as a React component. Loaded on demand (it carries Three.js and the geographic assets),
// created once per mount and updated in place: changing category, colour or selection never recreates the
// renderer, reloads assets or moves the camera.
import { forwardRef, useEffect, useImperativeHandle, useRef, useState } from 'react';
import { GlobeRenderer, GlobeUnavailableError, webgl2Available, type GlobeStats, type GlobeView } from './GlobeRenderer';
import type { CountryAtlas, CountryMeta } from './geo';
import atlasJson from './assets/countries.json';
import normalUrl from './assets/normal-4096.jpg?url';
import elevationUrl from './assets/elevation-2048.jpg?url';
import landUrl from './assets/land.png?url';
import countriesUrl from './assets/countries.png?url';
import bordersUrl from './assets/borders.bin?url';

const GLOBE_ATLAS = atlasJson as CountryAtlas;

export interface GlobeHandle {
  flyTo: (a3: string) => void;
  reset: () => void;
  goTo: (view: GlobeView) => void;
  zoomBy: (f: number) => void;
  stats: () => GlobeStats | null;
  view: () => GlobeView | null;
  /** For tests and the preview: simulate losing and regaining the WebGL context. */
  loseContext: () => boolean;
}

export interface GlobeCanvasProps {
  highlights: string[];
  color: string;
  selected: string | null;
  inline: boolean;
  onSelect: (country: CountryMeta | null) => void;
  onStatus: (status: 'loading' | 'ready' | 'failed' | 'lost') => void;
  reduceMotion: () => boolean;
  /** Forces the fallback (preview / tests). */
  forceFail?: boolean;
}

// The camera survives the component being unmounted and mounted again (leaving My Passport and coming back).
let lastView: GlobeView | undefined;
let contextRestores = 0;

export const GlobeCanvas = forwardRef<GlobeHandle, GlobeCanvasProps>(function GlobeCanvas(props, ref) {
  const host = useRef<HTMLDivElement>(null);
  const globe = useRef<GlobeRenderer | null>(null);
  const latest = useRef(props);
  latest.current = props;
  const [ready, setReady] = useState(false);
  // Bumped after a lost WebGL context: the globe is rebuilt on a fresh one (same view, cached images).
  const [generation, setGeneration] = useState(0);

  useImperativeHandle(ref, () => ({
    flyTo: (a3) => globe.current?.flyTo(a3),
    reset: () => globe.current?.reset(),
    goTo: (v) => globe.current?.goTo(v),
    zoomBy: (f) => globe.current?.zoomBy(f),
    stats: () => (globe.current ? { ...globe.current.stats, contextRestores } : null),
    view: () => globe.current?.getView() ?? null,
    loseContext: () => {
      const gl = globe.current?.canvas.getContext('webgl2');
      const ext = gl?.getExtension('WEBGL_lose_context');
      if (!ext) return false;
      ext.loseContext();
      return true;
    },
  }), []);

  useEffect(() => {
    const el = host.current;
    if (!el) return;
    let cancelled = false;
    latest.current.onStatus('loading');
    if (latest.current.forceFail || !webgl2Available()) {
      latest.current.onStatus('failed');
      return;
    }
    let g: GlobeRenderer;
    try {
      g = new GlobeRenderer(el, {
        inline: latest.current.inline,
        initialView: lastView,
        reduceMotion: () => latest.current.reduceMotion(),
        onSelect: (c) => latest.current.onSelect(c),
        onViewChange: (v) => { lastView = v; },
        onContextLost: () => {
          latest.current.onStatus('lost');
          window.setTimeout(() => { if (!cancelled) { contextRestores += 1; setReady(false); setGeneration((n) => n + 1); } }, 250);
        },
      });
    } catch (e) {
      if (!(e instanceof GlobeUnavailableError)) console.error(e);
      latest.current.onStatus('failed');
      return;
    }
    globe.current = g;
    g.init({ normal: normalUrl, elevation: elevationUrl, land: landUrl, countries: countriesUrl, borders: bordersUrl, atlas: GLOBE_ATLAS })
      .then(() => {
        if (cancelled) return;
        const p = latest.current;
        g.setHighlights(p.highlights, p.color);
        g.select(p.selected);
        setReady(true);
        p.onStatus('ready');
      })
      .catch((e) => {
        console.error('Globe failed to start', e);
        if (!cancelled) latest.current.onStatus('failed');
      });
    return () => {
      cancelled = true;
      g.dispose();
      globe.current = null;
    };
  }, [generation]);

  useEffect(() => { if (ready) globe.current?.setHighlights(props.highlights, props.color); }, [ready, props.highlights, props.color]);
  useEffect(() => { if (ready) globe.current?.select(props.selected); }, [ready, props.selected]);
  useEffect(() => { globe.current?.setInline(props.inline); }, [props.inline]);

  return <div ref={host} className="absolute inset-0" />;
});

export default GlobeCanvas;
