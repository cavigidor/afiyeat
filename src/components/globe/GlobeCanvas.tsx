// CP22: the globe as a React component. Loaded on demand (it carries Three.js and the geographic assets),
// created once per mount and updated in place: changing category, colour, selection, data or terrain
// quality never recreates the renderer or moves the camera.
//
// Reliability (CP22B):
// - follows the app's single activity signal (TanStack Query's focus manager, which on iPhone is fed by
//   Capacitor's appStateChange - lib/queryClient.ts): no drawing while the app is inactive;
// - a failed start at high quality is retried once at standard quality;
// - a lost WebGL context is rebuilt on a fresh one, at most twice per visit and at standard quality;
//   after that the accessible country list takes over;
// - the camera is remembered for the signed-in account only.
import { forwardRef, useEffect, useImperativeHandle, useRef, useState } from 'react';
import { focusManager } from '@tanstack/react-query';
import { GlobeRenderer, GlobeUnavailableError, webgl2Available, type GlobeMarker, type GlobeQuality, type GlobeSelection, type GlobeStats, type GlobeView } from './GlobeRenderer';
import { countContextRestore, MAX_CONTEXT_RECOVERIES, rememberedView, rememberView, session, TERRAIN } from './globeSession';
import type { CountryAtlas, CountryMeta } from './geo';
import atlasJson from './assets/countries.json';
import landUrl from './assets/land.png?url';
import countriesUrl from './assets/countries.png?url';
import bordersUrl from './assets/borders.bin?url';
import adminUrl from './assets/admin1.png?url';

const GLOBE_ATLAS = atlasJson as CountryAtlas;

export interface GlobeHandle {
  flyTo: (a3: string) => void;
  /** CP26: turn to a place (a region's centre) and zoom so radius r (degrees) is in view. */
  flyToPoint: (lon: number, lat: number, r: number) => void;
  reset: () => void;
  goTo: (view: GlobeView) => void;
  zoomBy: (f: number) => void;
  stats: () => GlobeStats | null;
  view: () => GlobeView | null;
  /** For the demo preview and acceptance checks: simulate losing the WebGL context. */
  loseContext: () => boolean;
}

export type GlobeStatus = 'loading' | 'ready' | 'failed' | 'lost';

export interface GlobeCanvasProps {
  highlights: string[];
  color: string;
  selected: string | null;
  /** CP26: subdivisions highlighted (Tuscany's provinces, Gironde...), and markers for tiny ones. */
  regionHighlights?: number[];
  regionMarkers?: GlobeMarker[];
  /** CP26.1: highlighted subdivisions that approximate a place's area (drawn hatched). */
  regionApproximate?: number[];
  /** CP26.2: origins shown together with places visited - a second layer in its own colour. */
  origin?: { countries: string[]; admin: number[]; color: string } | null;
  /** CP26: a selection of several countries or of subdivisions; overrides `selected` when given. */
  selection?: GlobeSelection | null;
  inline: boolean;
  quality: GlobeQuality;
  /** The signed-in account: the remembered camera belongs to it alone. */
  account: string | null;
  onSelect: (country: CountryMeta | null, at?: { admin: number; lon: number; lat: number }) => void;
  onStatus: (status: GlobeStatus) => void;
  /** The tier actually in use (a failed high-quality start falls back to standard). */
  onQuality?: (quality: GlobeQuality) => void;
  reduceMotion: () => boolean;
}

export const GlobeCanvas = forwardRef<GlobeHandle, GlobeCanvasProps>(function GlobeCanvas(props, ref) {
  const host = useRef<HTMLDivElement>(null);
  const globe = useRef<GlobeRenderer | null>(null);
  const latest = useRef(props);
  latest.current = props;
  const [ready, setReady] = useState(false);
  // Bumped to build a fresh globe (after a lost context, or to retry at standard quality).
  const [generation, setGeneration] = useState(0);
  const recoveries = useRef(0);
  // The tier the current build starts with; later quality changes swap terrain in place.
  const startQuality = useRef<GlobeQuality>(props.quality);
  // The requested quality that had to be given up (failed start or lost context): not retried by itself.
  const gaveUp = useRef<GlobeQuality | null>(null);
  const requested = useRef<GlobeQuality>(props.quality);

  useImperativeHandle(ref, () => ({
    flyTo: (a3) => globe.current?.flyTo(a3),
    flyToPoint: (lon, lat, r) => globe.current?.flyToPoint(lon, lat, r),
    reset: () => globe.current?.reset(),
    goTo: (v) => globe.current?.goTo(v),
    zoomBy: (f) => globe.current?.zoomBy(f),
    stats: () => (globe.current ? { ...globe.current.stats, contextRestores: session.contextRestores } : null),
    view: () => globe.current?.getView() ?? null,
    // Demo preview and acceptance checks only; compiled out of other builds.
    loseContext: import.meta.env.VITE_DEMO === '1'
      ? () => {
        const ext = globe.current?.canvas.getContext('webgl2')?.getExtension('WEBGL_lose_context');
        if (!ext) return false;
        ext.loseContext();
        return true;
      }
      : () => false,
  }), []);

  useEffect(() => {
    const el = host.current;
    if (!el) return;
    // Don't construct a WebGL context (including a recovery) in the background.
    if (!focusManager.isFocused() || document.hidden) {
      const resume = () => {
        if (focusManager.isFocused() && !document.hidden) setGeneration((n) => n + 1);
      };
      const stop = focusManager.subscribe(resume);
      document.addEventListener('visibilitychange', resume);
      return () => { stop(); document.removeEventListener('visibilitychange', resume); };
    }
    let cancelled = false;
    let lost = false;
    const account = latest.current.account;
    latest.current.onStatus('loading');
    if (!webgl2Available()) {
      latest.current.onStatus('failed');
      return;
    }
    const quality = startQuality.current;
    let g: GlobeRenderer;
    try {
      g = new GlobeRenderer(el, {
        inline: latest.current.inline,
        initialView: rememberedView(account),
        reduceMotion: () => latest.current.reduceMotion(),
        onSelect: (c, at) => latest.current.onSelect(c, at),
        onViewChange: (v) => rememberView(account, v),
        onContextLost: () => {
          if (cancelled || lost) return;
          lost = true;
          setReady(false);
          latest.current.onStatus('lost');
          window.setTimeout(() => {
            if (cancelled) return;
            if (recoveries.current >= MAX_CONTEXT_RECOVERIES) { latest.current.onStatus('failed'); return; }
            recoveries.current += 1;
            countContextRestore();
            // A context lost once may be lost for want of memory: come back at standard quality.
            if (startQuality.current === 'high' || latest.current.quality === 'high') gaveUp.current = 'high';
            startQuality.current = 'standard';
            setReady(false);
            setGeneration((n) => n + 1);
          }, 250);
        },
      });
    } catch (e) {
      if (!(e instanceof GlobeUnavailableError)) console.error(e);
      latest.current.onStatus('failed');
      return;
    }
    globe.current = g;
    g.setActive(focusManager.isFocused());
    const unsubscribeFocus = focusManager.subscribe((focused) => g.setActive(focused));
    g.init({ terrain: TERRAIN[quality], land: landUrl, countries: countriesUrl, borders: bordersUrl, atlas: GLOBE_ATLAS, admin: adminUrl })
      .then(() => {
        if (cancelled || lost) return;
        const p = latest.current;
        g.setHighlights(p.highlights, p.color);
        g.setRegionHighlights(p.regionHighlights ?? [], p.regionMarkers ?? [], p.regionApproximate ?? []);
        g.setOriginLayer(p.origin?.countries ?? [], p.origin?.admin ?? [], p.origin?.color ?? p.color);
        if (p.selection !== undefined) g.setSelection(p.selection); else g.select(p.selected);
        setReady(true);
        if (quality === p.quality || gaveUp.current) p.onQuality?.(quality);
        p.onStatus('ready');
      })
      .catch((e) => {
        if (cancelled || lost) return;
        console.error('Globe failed to start', e);
        // Possibly a resource limit: one more try at standard quality, then the list.
        if (quality === 'high') {
          gaveUp.current = 'high';
          startQuality.current = 'standard';
          setGeneration((n) => n + 1);
        } else {
          latest.current.onStatus('failed');
        }
      });
    return () => {
      cancelled = true;
      unsubscribeFocus();
      g.dispose();
      globe.current = null;
    };
  }, [generation, props.account]);

  useEffect(() => { if (ready) globe.current?.setHighlights(props.highlights, props.color); }, [ready, props.highlights, props.color]);
  useEffect(() => { if (ready && props.selection === undefined) globe.current?.select(props.selected); }, [ready, props.selected, props.selection]);
  useEffect(() => { if (ready && props.selection !== undefined) globe.current?.setSelection(props.selection); }, [ready, props.selection]);
  useEffect(() => { if (ready) globe.current?.setOriginLayer(props.origin?.countries ?? [], props.origin?.admin ?? [], props.origin?.color ?? props.color); }, [ready, props.origin, props.color]);
  useEffect(() => { if (ready) globe.current?.setRegionHighlights(props.regionHighlights ?? [], props.regionMarkers ?? [], props.regionApproximate ?? []); }, [ready, props.regionHighlights, props.regionMarkers, props.regionApproximate]);
  useEffect(() => { globe.current?.setInline(props.inline); }, [props.inline]);
  useEffect(() => {
    const changed = requested.current !== props.quality;
    requested.current = props.quality;
    if (changed) gaveUp.current = null; // a new choice may try again what was given up
    const g = globe.current;
    if (!ready || !g || g.stats.quality === props.quality) return;
    if (gaveUp.current === props.quality) return;
    let current = true;
    const report = () => {
      if (!current || g !== globe.current || latest.current.quality !== props.quality || g.stats.contextLost) return;
      if (g.stats.quality) latest.current.onQuality?.(g.stats.quality);
    };
    g.setTerrain(TERRAIN[props.quality]).then(report, report);
    return () => { current = false; g.cancelTerrain?.(); };
  }, [ready, props.quality]);

  return <div ref={host} className="absolute inset-0" />;
});

export default GlobeCanvas;
