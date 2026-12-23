/**
 * CP22B globe reliability (GlobeCanvas around a fake renderer; the real one needs WebGL - see
 * scripts/globe/acceptance.mjs):
 * - follows the app's activity signal, including Capacitor's appStateChange on iPhone;
 * - a failed high-quality start retries once at standard quality, then gives up to the list;
 * - context loss rebuilds at most MAX_CONTEXT_RECOVERIES times, at standard quality, then the list;
 * - changing quality swaps terrain in place (no new renderer), and data/colour changes never rebuild;
 * - unmounting disposes everything and stops listening;
 * - the remembered camera belongs to one account.
 */
import { act, render } from '@testing-library/react';
import { createRef } from 'react';
import { focusManager } from '@tanstack/react-query';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const r = vi.hoisted(() => ({
  instances: [] as Array<{
    opts: Record<string, unknown>; quality: string; disposed: boolean; active: boolean[]; terrain: string[];
    initResolve: () => void; initReject: (e: Error) => void; stats: { quality: string | null };
  }>,
  autoInit: true,
  native: false,
  appListener: null as null | ((s: { isActive: boolean }) => void),
}));

vi.mock('@/components/globe/GlobeRenderer', () => {
  class GlobeUnavailableError extends Error {}
  class FakeRenderer {
    opts: Record<string, unknown>;
    quality = '';
    disposed = false;
    active: boolean[] = [];
    terrain: string[] = [];
    stats = { quality: null as string | null };
    canvas = document.createElement('canvas');
    initResolve!: () => void;
    initReject!: (e: Error) => void;
    constructor(_el: HTMLElement, opts: Record<string, unknown>) { this.opts = opts; r.instances.push(this as never); }
    init(assets: { terrain: { quality: string } }) {
      this.quality = assets.terrain.quality;
      this.stats.quality = this.quality;
      return new Promise<void>((res, rej) => {
        this.initResolve = res;
        this.initReject = rej;
        if (r.autoInit) res();
      });
    }
    setActive(a: boolean) { this.active.push(a); }
    async setTerrain(t: { quality: string }) { this.terrain.push(t.quality); this.stats.quality = t.quality; }
    setHighlights() {}
    select() {}
    // CP26: region highlights and multi-place selection.
    setRegionHighlights() {}
    setOriginLayer() {}
    setSelection() {}
    setInline() {}
    getView() { return { lon: 0, lat: 0, distance: 4 }; }
    dispose() { this.disposed = true; }
  }
  return { GlobeRenderer: FakeRenderer, GlobeUnavailableError, webgl2Available: () => true };
});
vi.mock('@/lib/native', async (orig) => ({ ...(await orig<typeof import('@/lib/native')>()), isNative: () => r.native }));
vi.mock('@capacitor/app', () => ({
  App: { addListener: async (_: string, fn: (s: { isActive: boolean }) => void) => { r.appListener = fn; return { remove: () => { r.appListener = null; } }; } },
}));

import { GlobeCanvas, type GlobeHandle } from '@/components/globe/GlobeCanvas';
import { forgetGlobeView, MAX_CONTEXT_RECOVERIES } from '@/components/globe/globeSession';
import { installForegroundRefresh } from '@/lib/queryClient';

const base = { highlights: ['ITA'], color: '#C77549', selected: null, inline: true, reduceMotion: () => false, onSelect: () => {} };
const flush = () => act(async () => { await Promise.resolve(); await Promise.resolve(); });
const tick = (ms: number) => act(async () => { vi.advanceTimersByTime(ms); await Promise.resolve(); await Promise.resolve(); });

beforeEach(() => {
  r.instances = [];
  r.autoInit = true;
  r.native = false;
  forgetGlobeView();
  focusManager.setFocused(undefined);
  vi.spyOn(console, 'error').mockImplementation(() => {});
});
afterEach(() => { vi.useRealTimers(); vi.restoreAllMocks(); });

describe('GlobeCanvas', () => {
  it('stops drawing when the app goes inactive and resumes when it comes back (iPhone: appStateChange)', async () => {
    r.native = true;
    const stop = installForegroundRefresh();
    await flush();
    render(<GlobeCanvas {...base} quality="standard" account="me" onStatus={() => {}} />);
    await flush();
    const g = r.instances[0];
    expect(g.active).toEqual([true]);
    act(() => r.appListener!({ isActive: false })); // the app went to the background
    act(() => r.appListener!({ isActive: true }));
    expect(g.active).toEqual([true, false, true]);
    stop();
  });

  it('defers cold initialization and lost-context construction while inactive', async () => {
    vi.useFakeTimers();
    focusManager.setFocused(false);
    render(<GlobeCanvas {...base} quality="high" account="me" onStatus={() => {}} />);
    expect(r.instances).toHaveLength(0);
    act(() => focusManager.setFocused(true));
    await flush();
    expect(r.instances).toHaveLength(1);
    act(() => { (r.instances[0].opts.onContextLost as () => void)(); focusManager.setFocused(false); });
    await tick(300);
    expect(r.instances).toHaveLength(1);
    act(() => focusManager.setFocused(true));
    await flush();
    expect(r.instances[1].quality).toBe('standard');
  });

  it('a failed high-quality start is retried once at standard quality; a second failure gives the list', async () => {
    r.autoInit = false;
    const status: string[] = [];
    const quality: string[] = [];
    render(<GlobeCanvas {...base} quality="high" account="me" onStatus={(s) => status.push(s)} onQuality={(q) => quality.push(q)} />);
    await flush();
    expect(r.instances[0].quality).toBe('high');
    await act(async () => { r.instances[0].initReject(new Error('out of memory')); });
    await flush();
    expect(r.instances[0].disposed).toBe(true);
    expect(r.instances[1].quality).toBe('standard');
    await act(async () => { r.instances[1].initResolve(); });
    await flush();
    expect(quality).toEqual(['standard']);
    expect(status.at(-1)).toBe('ready');
    expect(r.instances[1].terrain).toEqual([]); // doesn't climb back to high by itself

    r.instances = [];
    const status2: string[] = [];
    render(<GlobeCanvas {...base} quality="standard" account="me" onStatus={(s) => status2.push(s)} />);
    await flush();
    await act(async () => { r.instances[0].initReject(new Error('nope')); });
    await flush();
    expect(r.instances).toHaveLength(1);
    expect(status2.at(-1)).toBe('failed');
  });

  it(`a lost context is rebuilt at standard quality, at most ${MAX_CONTEXT_RECOVERIES} times, then the list`, async () => {
    vi.useFakeTimers();
    const status: string[] = [];
    render(<GlobeCanvas {...base} quality="high" account="me" onStatus={(s) => status.push(s)} />);
    await flush();
    for (let i = 0; i < MAX_CONTEXT_RECOVERIES + 1; i += 1) {
      const g = r.instances[r.instances.length - 1];
      act(() => (g.opts.onContextLost as () => void)());
      await tick(300);
    }
    expect(r.instances).toHaveLength(1 + MAX_CONTEXT_RECOVERIES);
    expect(r.instances.slice(1).map((g) => g.quality)).toEqual(Array(MAX_CONTEXT_RECOVERIES).fill('standard'));
    expect(r.instances.slice(0, -1).every((g) => g.disposed)).toBe(true);
    expect(status.at(-1)).toBe('failed');
  });

  it('after falling back, choosing High again (a new choice) does try it', async () => {
    r.autoInit = false;
    const view = render(<GlobeCanvas {...base} quality="high" account="me" onStatus={() => {}} />);
    await flush();
    await act(async () => { r.instances[0].initReject(new Error('oom')); });
    await flush();
    await act(async () => { r.instances[1].initResolve(); });
    await flush();
    view.rerender(<GlobeCanvas {...base} quality="standard" account="me" onStatus={() => {}} />); // the section caps it
    await flush();
    view.rerender(<GlobeCanvas {...base} quality="high" account="me" onStatus={() => {}} />); // the person picks High
    await flush();
    expect(r.instances).toHaveLength(2);
    expect(r.instances[1].terrain).toEqual(['high']);
  });

  it('quality changes swap terrain in place; highlights and colour never rebuild', async () => {
    const view = render(<GlobeCanvas {...base} quality="standard" account="me" onStatus={() => {}} />);
    await flush();
    view.rerender(<GlobeCanvas {...base} highlights={['ITA', 'JPN']} color="#3F7A55" quality="high" account="me" onStatus={() => {}} />);
    await flush();
    view.rerender(<GlobeCanvas {...base} highlights={['JPN']} quality="standard" account="me" onStatus={() => {}} />);
    await flush();
    expect(r.instances).toHaveLength(1);
    expect(r.instances[0].terrain).toEqual(['high', 'standard']);
  });

  it('unmounting disposes the renderer and stops following the app’s activity', async () => {
    const view = render(<GlobeCanvas {...base} quality="standard" account="me" onStatus={() => {}} />);
    await flush();
    const g = r.instances[0];
    view.unmount();
    expect(g.disposed).toBe(true);
    act(() => focusManager.setFocused(false));
    expect(g.active).toEqual([true]);
  });

  it('the remembered camera belongs to one account only', async () => {
    let v = render(<GlobeCanvas {...base} quality="standard" account="me" onStatus={() => {}} />);
    await flush();
    act(() => (r.instances[0].opts.onViewChange as (x: unknown) => void)({ lon: 12, lat: 42, distance: 1.6 }));
    v.unmount();
    v = render(<GlobeCanvas {...base} quality="standard" account="me" onStatus={() => {}} />);
    await flush();
    expect(r.instances[1].opts.initialView).toEqual({ lon: 12, lat: 42, distance: 1.6 });
    v.unmount();
    v = render(<GlobeCanvas {...base} quality="standard" account="someone-else" onStatus={() => {}} />);
    await flush();
    expect(r.instances[2].opts.initialView).toBeUndefined();
    v.unmount();
    render(<GlobeCanvas {...base} quality="standard" account="me" onStatus={() => {}} />);
    await flush();
    expect(r.instances[3].opts.initialView).toBeUndefined(); // forgotten, not handed back
  });

  it('the demo-only context-loss simulator is compiled out of other builds', async () => {
    const ref = createRef<GlobeHandle>();
    render(<GlobeCanvas ref={ref} {...base} quality="standard" account="me" onStatus={() => {}} />);
    await flush();
    expect(ref.current!.loseContext()).toBe(false); // VITE_DEMO is unset in tests
  });
});
