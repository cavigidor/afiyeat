// CP22 globe renderer: a reusable Three.js/WebGL topographic globe. One sphere, one material (relief,
// sea, country tint and selection in a single pass), vector borders and small markers for countries too
// small to see. It draws only when something changes, pauses while hidden, lowers its render resolution
// if frames run long, survives WebGL context loss, and frees everything on dispose().
//
// Changing the highlighted countries, their colour or the selection writes a few bytes into a 512×1 data
// texture: no geometry is rebuilt, no texture reloaded, and the camera doesn't move.
import {
  BufferAttribute,
  BufferGeometry,
  ClampToEdgeWrapping,
  DataTexture,
  GLSL3,
  LinearFilter,
  LinearMipmapLinearFilter,
  LineSegments,
  Matrix4,
  Mesh,
  NearestFilter,
  NoColorSpace,
  PerspectiveCamera,
  Points,
  RedFormat,
  RepeatWrapping,
  RGBAFormat,
  RGFormat,
  Scene,
  ShaderMaterial,
  SphereGeometry,
  Texture,
  UnsignedByteType,
  Vector3,
  WebGLRenderer,
} from 'three';
import { angleBetween, decodeBorders, idAt, lonLatToVec, TINY_PX, vecToLonLat, type CountryAtlas, type CountryMeta } from './geo';
import { GLOBE_FRAGMENT, GLOBE_VERTEX, LINE_FRAGMENT, LINE_VERTEX, MARKER_FRAGMENT, MARKER_VERTEX } from './globeShader';

/** One terrain quality tier: the relief and elevation maps (coasts and boundaries are shared, full detail). */
export interface TerrainAssets {
  quality: GlobeQuality;
  /** RGB: tangent-space normal x/y and occlusion. */
  normal: string;
  /** Grey: land elevation / sea depth. */
  elevation: string;
}
export type GlobeQuality = 'standard' | 'high';

export interface GlobeAssets {
  terrain: TerrainAssets;
  land: string;
  countries: string;
  borders: string;
  atlas: CountryAtlas;
  /** CP26: subdivision id texture (states, provinces...), loaded only when a region is shown. */
  admin?: string;
}

/** CP26: what is selected - a country, a subdivision area, or several (a multi-country region). */
export interface GlobeSelection {
  countries: string[];
  admin: number[];
  /** Where to put a marker for a selection too small (or without a boundary) to see. */
  marker?: { lon: number; lat: number } | null;
}

/** CP26: a small area to mark when highlighted (too small to see at globe scale). */
export interface GlobeMarker { lon: number; lat: number }

export interface GlobeView { lon: number; lat: number; distance: number }

export interface GlobeStats {
  initMs: number;
  firstFrameMs: number;
  frames: number;
  /** Rolling median frame time while moving (ms); 0 when idle. */
  frameMs: number;
  /** Median JavaScript time spent per frame (CPU side: camera, uniforms, draw submission). */
  cpuMs: number;
  /** Last fling: samples used and start speed (degrees per second). */
  fling: { samples: number; speed: number; sinceLastMoveMs: number };
  fps: number;
  pixelRatio: number;
  maxPixelRatio: number;
  drawCalls: number;
  triangles: number;
  textureBytes: number;
  /** Decoded image data still held in JavaScript/WebKit memory (released after each upload). */
  decodedImageBytes: number;
  /** Country-ID lookup kept for picking (Uint16 per pixel). */
  pickBytes: number;
  quality: GlobeQuality | null;
  /** Time to load and swap a terrain tier (ms), when it last changed. */
  qualitySwitchMs: number;
  geometryBytes: number;
  contextLost: boolean;
  contextRestores: number;
}

export interface GlobeOptions {
  reduceMotion?: () => boolean;
  /** A country was tapped (null: the sea or nothing), with the subdivision there (CP26; 0 if unknown). */
  onSelect?: (country: CountryMeta | null, at?: { admin: number; lon: number; lat: number }) => void;
  /** Camera moved (for preserving the view across remounts). */
  onViewChange?: (view: GlobeView) => void;
  /** The WebGL context was lost: dispose() this renderer and build a new one. */
  onContextLost?: (lost: boolean) => void;
  initialView?: GlobeView;
  /** Inline on a scrolling page: vertical drags scroll the page and plain wheel doesn't zoom. */
  inline?: boolean;
  maxPixelRatio?: number;
}

export class GlobeUnavailableError extends Error {}

const D = Math.PI / 180;
/** Rows of 512 in the subdivision palettes: room for 5,120 subdivision ids. */
const ADM_ROWS = 10;
// Closest zoom: about two screen pixels per texel of the 4096-wide relief - closer only magnifies blur.
export const MIN_DISTANCE = 1.45;
export const MAX_DISTANCE = 5.6;
// Whole globe in view with a little air around it (30° field: the globe spans ~84% of the height).
export const DEFAULT_VIEW: GlobeView = { lon: 42, lat: 30, distance: 4.6 };
const FOV = 30;
const TAP_SLOP_PX = 8;
const TAP_MAX_MS = 450;
const INERTIA_MS = 380;
const FLY_MS = 700;

const clamp = (v: number, a: number, b: number) => Math.min(b, Math.max(a, v));
const wrapLon = (lon: number) => ((((lon + 180) % 360) + 360) % 360) - 180;
const ease = (t: number) => (t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2);

function hexToRgb255(hex: string): [number, number, number] {
  const n = parseInt(hex.replace('#', ''), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}
const rgb = (hex: string) => hexToRgb255(hex).map((c) => c / 255) as [number, number, number];

/** Linear-light colours for the material (sRGB hex in, display colour out; the renderer writes as-is). */
const COLORS = {
  seaDeep: rgb('#335C55'),
  seaShallow: rgb('#5B8D7F'),
  landLow: rgb('#E5DABF'),
  landHigh: rgb('#EEE9DB'),
  peak: rgb('#EAEAE4'),
  ink: rgb('#3A3428'),
  key: rgb('#F7EAD4'),
  sky: rgb('#9CBDB4'),
  ground: rgb('#7C8A80'),
};

function loadImage(url: string, signal: AbortSignal): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.decoding = 'async';
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error(`Couldn’t load ${url}`));
    signal.addEventListener('abort', () => {
      releaseImage(img);
      reject(new DOMException('Cancelled', 'AbortError'));
    }, { once: true });
    img.src = url;
  });
}

/**
 * Cheap check without creating a context (each probe context counts towards the browser's limit, so
 * probing on every mount could itself exhaust it). The renderer reports a real failure if creation fails.
 */
const mipBytes = (w: number, h: number, bpp: number) => Math.round((w * h * bpp * 4) / 3);

/** Let the browser drop an image's decoded pixels (WebKit frees them once nothing can draw it). */
function releaseImage(img: HTMLImageElement) {
  img.onload = null;
  img.onerror = null;
  img.removeAttribute('src');
}

/** An id image (R + G·256 per pixel) as a Uint16 lookup, for picking. */
function decodeIdImage(img: HTMLImageElement): Uint16Array | null {
  const w = img.width;
  const h = img.height;
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d', { willReadFrequently: true });
  if (!ctx) return null;
  ctx.drawImage(img, 0, 0);
  const rgba = ctx.getImageData(0, 0, w, h).data;
  const ids = new Uint16Array(w * h);
  for (let i = 0, j = 0; i < ids.length; i += 1, j += 4) ids[i] = rgba[j] | (rgba[j + 1] << 8);
  c.width = c.height = 0;
  return ids;
}

export function webgl2Available(): boolean {
  return typeof window !== 'undefined' && 'WebGL2RenderingContext' in window;
}

export class GlobeRenderer {
  readonly canvas: HTMLCanvasElement;
  private renderer: WebGLRenderer;
  private scene = new Scene();
  private camera = new PerspectiveCamera(FOV, 1, 0.05, 20);
  private globe!: Mesh<SphereGeometry, ShaderMaterial>;
  private borders!: LineSegments<BufferGeometry, ShaderMaterial>;
  private markers: Points<BufferGeometry, ShaderMaterial> | null = null;
  private palette = new DataTexture(new Uint8Array(512 * 1 * 4), 512, 1, RGBAFormat, UnsignedByteType);
  private textures: Texture[] = [];
  private atlas: CountryAtlas | null = null;
  private byId = new Map<number, CountryMeta>();
  private byA3 = new Map<string, CountryMeta>();
  private idImage: HTMLImageElement | null = null;
  private idPixels: Uint16Array | null = null;
  private highlighted = new Set<number>();
  private highlightRgb: [number, number, number] = [199, 117, 73];
  // CP26.2: a second layer (origins, when shown with places visited), drawn in its own colour. Places in
  // both layers take the first layer's colour.
  private originHighlighted = new Set<number>();
  private originAdmin = new Set<number>();
  private originRgb: [number, number, number] = [110, 89, 168];
  private selectedId = 0;
  // CP26: subdivisions (regions) - highlight and selection palettes, the lazily loaded id texture and its
  // picking lookup, and markers for highlighted areas too small to see.
  private selPalette = new DataTexture(new Uint8Array(512 * 4), 512, 1, RGBAFormat, UnsignedByteType);
  private admPalette = new DataTexture(new Uint8Array(512 * ADM_ROWS * 4), 512, ADM_ROWS, RGBAFormat, UnsignedByteType);
  private admSel = new DataTexture(new Uint8Array(512 * ADM_ROWS * 4), 512, ADM_ROWS, RGBAFormat, UnsignedByteType);
  private admBlank = new DataTexture(new Uint8Array(4), 1, 1, RGBAFormat, UnsignedByteType);
  private admUrl: string | null = null;
  private admLoad: Promise<void> | null = null;
  private admPixels: Uint16Array | null = null;
  private admSize = { w: 0, h: 0 };
  private highlightedAdmin = new Set<number>();
  /** Highlighted subdivisions that only approximate the place they stand for: drawn hatched. */
  private approxAdmin = new Set<number>();
  private selectedCountries = new Set<number>();
  private selectedAdmin = new Set<number>();
  private regionMarkers: GlobeMarker[] = [];
  private selectionMarker: GlobeMarker | null = null;

  private view: GlobeView;
  private velocity = { lon: 0, lat: 0 };
  private fly: { from: GlobeView; to: GlobeView; start: number; ms: number } | null = null;
  private raf = 0;
  private lastFrame = 0;
  private frameTimes: number[] = [];
  private visible = true;
  private appActive = true;
  private pageVisible = typeof document === 'undefined' || document.visibilityState !== 'hidden';
  private disposed = false;
  private lost = false;
  private width = 1;
  private height = 1;
  private pixelRatio: number;
  private maxPixelRatio: number;
  private cleanups: Array<() => void> = [];
  private pointers = new Map<number, { x: number; y: number }>();
  private gesture: { startX: number; startY: number; startT: number; moved: boolean; wasMoving: boolean; pinch0: number; dist0: number; samples: Array<{ t: number; x: number; y: number }> } | null = null;
  readonly stats: GlobeStats;
  private t0 = performance.now();
  private inline: boolean;
  private shaderFailed = false;

  constructor(private container: HTMLElement, private opts: GlobeOptions = {}) {
    this.view = { ...(opts.initialView ?? DEFAULT_VIEW) };
    this.inline = opts.inline ?? true;
    this.maxPixelRatio = opts.maxPixelRatio ?? Math.min(2, window.devicePixelRatio || 1);
    this.pixelRatio = this.maxPixelRatio;
    this.canvas = document.createElement('canvas');
    this.canvas.style.cssText = 'display:block;width:100%;height:100%;outline:none;-webkit-tap-highlight-color:transparent;';
    this.canvas.setAttribute('data-testid', 'globe-canvas');
    this.setInline(this.inline);
    try {
      this.renderer = new WebGLRenderer({ canvas: this.canvas, antialias: true, alpha: true, powerPreference: 'high-performance', preserveDrawingBuffer: false });
    } catch (e) {
      throw new GlobeUnavailableError(e instanceof Error ? e.message : 'WebGL unavailable');
    }
    if (!this.renderer.capabilities.isWebGL2) throw new GlobeUnavailableError('WebGL 2 unavailable');
    this.renderer.setClearColor(0x000000, 0);
    // A shader the device can't compile is a failure (the list fallback), never a blank globe.
    this.renderer.debug.onShaderError = () => { this.shaderFailed = true; };
    this.renderer.outputColorSpace = 'srgb-linear';
    this.stats = {
      initMs: 0, firstFrameMs: 0, frames: 0, frameMs: 0, cpuMs: 0, fling: { samples: 0, speed: 0, sinceLastMoveMs: 0 }, fps: 0, pixelRatio: this.pixelRatio, maxPixelRatio: this.maxPixelRatio,
      drawCalls: 0, triangles: 0, textureBytes: 0, decodedImageBytes: 0, pickBytes: 0, quality: null, qualitySwitchMs: 0, geometryBytes: 0, contextLost: false, contextRestores: 0,
    };
    container.appendChild(this.canvas);
    this.listen();
  }

  private initLoad = new AbortController();
  private terrainLoad?: AbortController;
  private waiting = new Set<() => void>();

  private wake() {
    for (const resume of this.waiting) resume();
    this.waiting.clear();
  }

  private get drawable() {
    return this.appActive && this.pageVisible && this.visible && !this.disposed && !this.lost;
  }

  private async waitUntilActive(signal: AbortSignal) {
    while (!this.drawable && !signal.aborted) {
      await new Promise<void>((resolve) => this.waiting.add(resolve));
    }
  }

  /** Load the assets and build the scene. Resolves after the first frame is drawn. */
  async init(assets: GlobeAssets): Promise<void> {
    const { signal } = this.initLoad;
    const [normal, elevation, land, ids, borders] = await Promise.all([
      loadImage(assets.terrain.normal, signal),
      loadImage(assets.terrain.elevation, signal),
      loadImage(assets.land, signal),
      loadImage(assets.countries, signal),
      fetch(assets.borders, { signal }).then((r) => {
        if (!r.ok) throw new Error('Couldn’t load borders');
        return r.arrayBuffer();
      }),
    ]).catch((error) => { this.initLoad.abort(); throw error; });
    await this.waitUntilActive(signal);
    if (signal.aborted) return;
    this.atlas = assets.atlas;
    this.admUrl = assets.admin ?? null;
    for (const c of assets.atlas.countries) { this.byId.set(c.id, c); this.byA3.set(c.a3, c); }
    this.idImage = ids;
    // The picking lookup is decoded from the ID image once, now; the texture then releases the image.
    this.decodedIds();
    this.idImage = null;

    const tNormal = this.texture(normal, { mips: true });
    const tElev = this.texture(elevation, { mips: true, format: RedFormat });
    const tLand = this.texture(land, { mips: true, format: RedFormat });
    const tIds = this.texture(ids, { nearest: true, format: RGFormat });
    this.terrainTextures = [tNormal, tElev];
    this.palette.magFilter = NearestFilter;
    this.palette.minFilter = NearestFilter;
    this.palette.needsUpdate = true;
    for (const t of [this.selPalette, this.admPalette, this.admSel, this.admBlank]) {
      t.magFilter = NearestFilter;
      t.minFilter = NearestFilter;
      t.needsUpdate = true;
    }
    this.stats.quality = assets.terrain.quality;
    this.sharedTextureBytes = mipBytes(land.width, land.height, 1) + ids.width * ids.height * 2 + 512 * 4;
    this.stats.textureBytes = this.sharedTextureBytes + this.terrainBytes(normal, elevation);
    this.stats.pickBytes = this.idPixels?.byteLength ?? 0;

    const material = new ShaderMaterial({
      glslVersion: GLSL3,
      vertexShader: GLOBE_VERTEX,
      fragmentShader: GLOBE_FRAGMENT,
      uniforms: {
        tNormal: { value: tNormal },
        tElev: { value: tElev },
        tLand: { value: tLand },
        tIds: { value: tIds },
        tPalette: { value: this.palette },
        tAdm: { value: this.admBlank },
        tAdmPalette: { value: this.admPalette },
        tAdmSel: { value: this.admSel },
        tSel: { value: this.selPalette },
        uAdmReady: { value: 0 },
        uAnySelected: { value: 0 },
        uIdSize: { value: [ids.width, ids.height] },
        // Shadow reach in UV units (~1.5 land-mask texels per step: tens of km, read as a lip at globe scale).
        uShadowTexel: { value: [1.6 / land.width, 1.6 / land.height] },
        uSelected: { value: 0 },
        uSelectionTime: { value: 1 },
        uLightDir: { value: new Vector3(-0.62, 0.58, 0.62).normalize() },
        uRelief: { value: 1 },
        uHighlight: { value: 1 },
        uSeaDeep: { value: COLORS.seaDeep },
        uSeaShallow: { value: COLORS.seaShallow },
        uLandLow: { value: COLORS.landLow },
        uLandHigh: { value: COLORS.landHigh },
        uPeak: { value: COLORS.peak },
        uInk: { value: COLORS.ink },
        uKey: { value: COLORS.key },
        uSky: { value: COLORS.sky },
        uGround: { value: COLORS.ground },
      },
    });
    const geometry = new SphereGeometry(1, 160, 80);
    this.globe = new Mesh(geometry, material);
    this.scene.add(this.globe);

    // Borders: land boundaries as lines just above the surface (crisp at any zoom, ~16k segments).
    const ll = decodeBorders(borders);
    const pos = new Float32Array((ll.length / 2) * 3);
    for (let i = 0, j = 0; i < ll.length; i += 2, j += 3) {
      const [x, y, z] = lonLatToVec(ll[i], ll[i + 1], 1.0008);
      pos[j] = x; pos[j + 1] = y; pos[j + 2] = z;
    }
    const bg = new BufferGeometry();
    bg.setAttribute('position', new BufferAttribute(pos, 3));
    this.borders = new LineSegments(bg, new ShaderMaterial({
      glslVersion: GLSL3, vertexShader: LINE_VERTEX, fragmentShader: LINE_FRAGMENT, transparent: true, depthWrite: false,
      uniforms: { uColor: { value: rgb('#5B5143') }, uOpacity: { value: 0.32 } },
    }));
    this.globe.add(this.borders);
    this.stats.geometryBytes = geometry.attributes.position.array.byteLength * 2 + geometry.attributes.uv.array.byteLength + (geometry.index?.array.byteLength ?? 0) + pos.byteLength;

    this.resize();
    this.applyView();
    this.stats.initMs = Math.round(performance.now() - this.t0);
    // Compile up front (and find out now if the device can't), then draw the first frame.
    this.renderer.compile(this.scene, this.camera);
    if (this.shaderFailed) throw new GlobeUnavailableError('Globe shaders could not be compiled');
    await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
    await this.waitUntilActive(signal);
    if (signal.aborted) return;
    this.render(performance.now());
    this.stats.firstFrameMs = Math.round(performance.now() - this.t0);
    if (this.highlightedAdmin.size || this.originAdmin.size || this.selectedAdmin.size) void this.ensureAdmin();
    if (this.shaderFailed) throw new GlobeUnavailableError('Globe shaders could not be compiled');
  }

  // ---- textures and quality tiers ------------------------------------------------------------------

  private terrainTextures: Texture[] = [];
  private sharedTextureBytes = 0;
  private terrainBytes(normal: { width: number; height: number }, elevation: { width: number; height: number }) {
    return mipBytes(normal.width, normal.height, 4) + mipBytes(elevation.width, elevation.height, 1);
  }

  /**
   * A GPU texture from a decoded image. Single- and two-channel data go up as R8 / RG8 (a quarter / half
   * of RGBA). Once uploaded, the decoded image is released: the GPU copy is all that's needed (a lost
   * context rebuilds the globe from the files, which the browser has cached).
   */
  private texture(img: HTMLImageElement, opts: { nearest?: boolean; mips?: boolean; format?: typeof RedFormat | typeof RGFormat }) {
    const t = new Texture(img);
    if (opts.format) t.format = opts.format;
    t.colorSpace = NoColorSpace;
    t.wrapS = RepeatWrapping;
    t.wrapT = ClampToEdgeWrapping;
    t.magFilter = opts.nearest ? NearestFilter : LinearFilter;
    t.minFilter = opts.nearest ? NearestFilter : opts.mips ? LinearMipmapLinearFilter : LinearFilter;
    t.generateMipmaps = !!opts.mips && !opts.nearest;
    t.anisotropy = opts.nearest ? 1 : Math.min(4, this.renderer.capabilities.getMaxAnisotropy());
    t.needsUpdate = true;
    this.decodedBytes += img.width * img.height * 4;
    this.stats.decodedImageBytes = this.decodedBytes;
    t.onUpdate = () => {
      this.decodedBytes -= img.width * img.height * 4;
      this.stats.decodedImageBytes = Math.max(0, this.decodedBytes);
      t.onUpdate = null;
      releaseImage(img);
    };
    this.textures.push(t);
    return t;
  }
  private decodedBytes = 0;

  /**
   * Switch terrain detail without rebuilding anything else: the new tier's maps are loaded, swapped in,
   * and the previous tier's GPU textures and images are released. Camera, highlights and selection stay.
   */
  async setTerrain(terrain: TerrainAssets): Promise<void> {
    // Even a request for the current tier supersedes a pending replacement.
    this.cancelTerrain();
    if (this.disposed || this.lost || !this.globe || this.stats.quality === terrain.quality) return;
    const load = this.terrainLoad = new AbortController();
    const { signal } = load;
    await this.waitUntilActive(signal);
    if (signal.aborted) return;
    const t0 = performance.now();
    const [normal, elevation] = await Promise.all([loadImage(terrain.normal, signal), loadImage(terrain.elevation, signal)])
      .catch((error) => { load.abort(); throw error; });
    await this.waitUntilActive(signal);
    if (signal.aborted) return;
    this.terrainLoad = undefined;
    const old = this.terrainTextures;
    const tNormal = this.texture(normal, { mips: true });
    const tElev = this.texture(elevation, { mips: true, format: RedFormat });
    this.terrainTextures = [tNormal, tElev];
    const u = this.globe.material.uniforms;
    u.tNormal.value = tNormal;
    u.tElev.value = tElev;
    this.stats.textureBytes = this.sharedTextureBytes + this.terrainBytes(normal, elevation);
    this.stats.quality = terrain.quality;
    // Draw with the new tier first (uploads it), then free the old one.
    this.render(performance.now());
    for (const t of old) {
      t.dispose();
      this.textures = this.textures.filter((x) => x !== t);
    }
    this.stats.qualitySwitchMs = Math.round(performance.now() - t0);
    this.invalidate();
  }

  cancelTerrain() {
    this.terrainLoad?.abort();
    this.terrainLoad = undefined;
    this.wake();
  }

  // ---- public API -----------------------------------------------------------------------------------

  country(a3: string) { return this.byA3.get(a3) ?? null; }
  countries() { return this.atlas?.countries ?? []; }
  getView(): GlobeView { return { ...this.view }; }

  /** Countries painted as completed, and in which colour. Cheap: palette only. */
  setHighlights(a3s: Iterable<string>, hex: string) {
    this.highlighted = new Set([...a3s].map((a) => this.byA3.get(a)?.id ?? 0).filter(Boolean));
    this.highlightRgb = hexToRgb255(hex);
    this.writeAdminPalette();
    this.writePalette();
  }

  /** CP26.2: the second layer (countries and subdivisions) and its colour; empty clears it. Palette only. */
  setOriginLayer(a3s: Iterable<string>, admin: Iterable<number>, hex: string) {
    this.originHighlighted = new Set([...a3s].map((a) => this.byA3.get(a)?.id ?? 0).filter(Boolean));
    this.originAdmin = new Set(admin);
    this.originRgb = hexToRgb255(hex);
    if (this.originAdmin.size) void this.ensureAdmin();
    this.writeAdminPalette();
    this.writePalette();
  }

  setHighlightColor(hex: string) {
    this.highlightRgb = hexToRgb255(hex);
    this.writeAdminPalette();
    this.writePalette();
  }

  select(a3: string | null) {
    this.setSelection(a3 ? { countries: [a3], admin: [] } : null);
  }

  /** CP26: select a country, a subdivision area, or several countries (a multi-country region). */
  setSelection(sel: GlobeSelection | null) {
    this.selectedCountries = new Set((sel?.countries ?? []).map((a) => this.byA3.get(a)?.id ?? 0).filter(Boolean));
    this.selectedAdmin = new Set(sel?.admin ?? []);
    this.selectedId = this.selectedCountries.size === 1 && !this.selectedAdmin.size ? [...this.selectedCountries][0] : 0;
    this.selectionMarker = sel?.marker ?? null;
    if (this.selectedAdmin.size) void this.ensureAdmin();
    this.writeSelection();
    this.rebuildMarkers();
    this.invalidate();
  }

  /** CP26: subdivisions painted as completed (Tuscany, Gironde), with markers for areas too small to see.
   *  Those in `approximate` stand in for a place without its own boundary and are drawn hatched. */
  setRegionHighlights(admin: Iterable<number>, markers: GlobeMarker[] = [], approximate: Iterable<number> = []) {
    this.highlightedAdmin = new Set(admin);
    this.approxAdmin = new Set(approximate);
    this.regionMarkers = markers;
    if (this.highlightedAdmin.size) void this.ensureAdmin();
    this.writeAdminPalette();
    this.rebuildMarkers();
    this.invalidate();
  }

  /** Turn to a point and zoom so an area of angular radius r (degrees) is in view. */
  flyToPoint(lon: number, lat: number, r: number) {
    const halfV = (this.camera.fov / 2) * D;
    const halfMin = Math.min(halfV, Math.atan(Math.tan(halfV) * this.camera.aspect));
    const distance = clamp(1 + (Math.min(Math.max(r, 0.6), 50) * D * 1.35) / Math.tan(halfMin), MIN_DISTANCE, 3.6);
    this.goTo({ lon, lat: clamp(lat, -80, 80), distance });
  }

  /** CP26: the subdivision id under a point of the canvas (0 when none, or regions aren't loaded). */
  pickAdmin(clientX: number, clientY: number): number {
    const ll = this.lonLatAt(clientX, clientY);
    if (!ll || !this.admPixels) return 0;
    return idAt(this.admPixels, this.admSize.w, this.admSize.h, ll[0], ll[1]);
  }

  /** Loads the subdivision texture once, the first time a region is highlighted or selected. */
  private ensureAdmin(): Promise<void> {
    if (!this.globe) return Promise.resolve(); // init() loads it if a region is waiting
    if (this.admLoad || !this.admUrl || this.disposed) return this.admLoad ?? Promise.resolve();
    const { signal } = this.initLoad;
    this.admLoad = loadImage(this.admUrl, signal)
      .then(async (img) => {
        await this.waitUntilActive(signal);
        if (signal.aborted || !this.globe) return;
        this.admPixels = decodeIdImage(img);
        this.admSize = { w: img.width, h: img.height };
        const t = this.texture(img, { nearest: true, format: RGFormat });
        const u = this.globe.material.uniforms;
        u.tAdm.value = t;
        u.uAdmReady.value = 1;
        this.sharedTextureBytes += img.width * img.height * 2;
        this.stats.textureBytes += img.width * img.height * 2;
        this.stats.pickBytes = (this.idPixels?.byteLength ?? 0) + (this.admPixels?.byteLength ?? 0);
        this.invalidate();
      })
      .catch((e) => {
        if ((e as Error)?.name !== 'AbortError') console.error('Regions failed to load', e);
        this.admLoad = null;
      });
    return this.admLoad;
  }

  /** Turn to (and zoom towards) a country. Reduce Motion: no flight, just go there. */
  flyTo(a3: string) {
    const c = this.byA3.get(a3);
    if (!c) return;
    // Frame the country's extent (its angular radius plus a margin) in the narrower half-field of view.
    const halfV = (this.camera.fov / 2) * D;
    const halfMin = Math.min(halfV, Math.atan(Math.tan(halfV) * this.camera.aspect));
    const distance = clamp(1 + (Math.min(c.r, 50) * D * 1.35) / Math.tan(halfMin), MIN_DISTANCE, 3.6);
    this.goTo({ lon: c.lon, lat: clamp(c.lat, -80, 80), distance });
  }

  reset() { this.goTo({ ...DEFAULT_VIEW }); }

  goTo(to: GlobeView) {
    this.velocity = { lon: 0, lat: 0 };
    if (this.opts.reduceMotion?.()) {
      this.view = { ...to };
      this.fly = null;
      this.applyView();
      this.invalidate();
      return;
    }
    const from = { ...this.view };
    // Take the short way round.
    let dLon = to.lon - from.lon;
    if (dLon > 180) dLon -= 360;
    if (dLon < -180) dLon += 360;
    this.fly = { from, to: { ...to, lon: from.lon + dLon }, start: performance.now(), ms: FLY_MS };
    this.invalidate();
  }

  zoomBy(factor: number) {
    this.fly = null;
    this.view.distance = clamp(1 + (this.view.distance - 1) * factor, MIN_DISTANCE, MAX_DISTANCE);
    this.applyView();
    this.invalidate();
  }

  rotateBy(dLon: number, dLat: number) {
    this.fly = null;
    this.view.lon = wrapLon(this.view.lon + dLon);
    this.view.lat = clamp(this.view.lat + dLat, -80, 80);
    this.applyView();
    this.invalidate();
  }

  /**
   * Inline on a page or expanded. CP26: in both, every touch on the globe belongs to the globe (one finger
   * turns it in any direction, two pinch), so it works without going full screen; the page scrolls from
   * anywhere outside it. Inline, a plain mouse wheel still scrolls the page (trackpad pinch zooms).
   */
  setInline(inline: boolean) {
    this.inline = inline;
    this.canvas.style.touchAction = 'none';
  }

  /** The country under a point of the canvas (CSS pixels), or null. */
  pick(clientX: number, clientY: number): CountryMeta | null {
    const ll = this.lonLatAt(clientX, clientY);
    if (!ll) return null;
    const ids = this.decodedIds();
    if (!ids) return null;
    const id = idAt(ids.data, ids.w, ids.h, ll[0], ll[1]);
    return this.byId.get(id) ?? null;
  }

  /** Longitude/latitude under a point of the canvas, or null off the globe. */
  lonLatAt(clientX: number, clientY: number): [number, number] | null {
    const rect = this.canvas.getBoundingClientRect();
    const nx = ((clientX - rect.left) / rect.width) * 2 - 1;
    const ny = -(((clientY - rect.top) / rect.height) * 2 - 1);
    const origin = this.camera.position.clone();
    const dir = new Vector3(nx, ny, 0.5).unproject(this.camera).sub(origin).normalize();
    // Ray / unit sphere.
    const b = origin.dot(dir);
    const c = origin.lengthSq() - 1;
    const disc = b * b - c;
    if (disc < 0) return null;
    const t = -b - Math.sqrt(disc);
    const hit = origin.add(dir.multiplyScalar(t));
    const local = hit.applyMatrix4(new Matrix4().copy(this.globe.matrixWorld).invert());
    return vecToLonLat(local.x, local.y, local.z);
  }

  /** Whether a country's label point is on the visible side of the globe. */
  facing(a3: string): boolean {
    const c = this.byA3.get(a3);
    return !!c && angleBetween(c.lon, c.lat, this.view.lon, this.view.lat) < 80;
  }

  pause() { this.visible = false; this.cancel(); }
  resume() { this.visible = true; this.wake(); this.resize(); }

  /**
   * The app went inactive or came back (on iPhone: Capacitor's appStateChange, through the app's single
   * activity signal). Inactive: no drawing, and any gesture in progress is dropped safely.
   */
  setActive(active: boolean) {
    this.appActive = active;
    if (active) { this.wake(); this.resize(); return; }
    this.cancelGestures();
    this.cancel();
  }

  /**
   * Drop a gesture that can't finish (the app was interrupted, a system sheet appeared, the window lost
   * focus): no selection, no fling; a flight in progress lands where it was going.
   */
  cancelGestures() {
    this.pointers.clear();
    this.gesture = null;
    this.velocity = { lon: 0, lat: 0 };
    if (this.fly) {
      this.view = { ...this.fly.to, lon: wrapLon(this.fly.to.lon) };
      this.fly = null;
      this.applyView();
    }
  }

  /** Force a lower render resolution (quality fallback) or restore it. */
  setPixelRatio(pr: number) {
    this.pixelRatio = clamp(pr, 0.75, this.maxPixelRatio);
    this.stats.pixelRatio = this.pixelRatio;
    this.resize();
    this.invalidate();
  }

  resize() {
    if (!this.drawable) return;
    const w = Math.max(1, this.container.clientWidth);
    const h = Math.max(1, this.container.clientHeight);
    this.width = w;
    this.height = h;
    this.renderer.setPixelRatio(this.pixelRatio);
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h;
    // Frame by the narrower side: in portrait the 30° field is horizontal, so the globe always fits.
    const aspect = w / h;
    this.camera.fov = aspect < 1 ? (2 * Math.atan(Math.tan((FOV / 2) * D) / aspect)) / D : FOV;
    this.camera.updateProjectionMatrix();
    this.invalidate();
  }

  dispose() {
    if (this.disposed) return;
    this.disposed = true;
    this.initLoad.abort();
    this.cancelTerrain();
    this.cancel();
    this.cleanups.forEach((f) => f());
    this.cleanups = [];
    this.globe?.geometry.dispose();
    this.globe?.material.dispose();
    this.borders?.geometry.dispose();
    this.borders?.material.dispose();
    this.markers?.geometry.dispose();
    this.markers?.material.dispose();
    this.textures.forEach((t) => t.dispose());
    this.palette.dispose();
    for (const t of [this.selPalette, this.admPalette, this.admSel, this.admBlank]) t.dispose();
    this.admPixels = null;
    this.renderer.dispose();
    // Release the context now rather than when garbage is collected (browsers cap live contexts).
    if (!this.lost) this.renderer.forceContextLoss();
    this.canvas.remove();
    this.idPixels = null;
    this.idImage = null;
  }

  // ---- internals ------------------------------------------------------------------------------------

  private writePalette() {
    const d = this.palette.image.data as Uint8Array;
    d.fill(0);
    const [or, og, ob] = this.originRgb;
    for (const id of this.originHighlighted) {
      const o = id * 4;
      if (o + 3 >= d.length) continue;
      d[o] = or; d[o + 1] = og; d[o + 2] = ob; d[o + 3] = 255;
    }
    const [r, g, b] = this.highlightRgb;
    for (const id of this.highlighted) {
      const o = id * 4;
      if (o + 3 >= d.length) continue;
      d[o] = r; d[o + 1] = g; d[o + 2] = b; d[o + 3] = 255;
    }
    this.palette.needsUpdate = true;
    this.rebuildMarkers();
    this.invalidate();
  }

  private writeSelection() {
    const c = this.selPalette.image.data as Uint8Array;
    c.fill(0);
    for (const id of this.selectedCountries) if (id * 4 < c.length) c[id * 4] = 255;
    this.selPalette.needsUpdate = true;
    const a = this.admSel.image.data as Uint8Array;
    for (let o = 0; o < a.length; o += 4) a[o] = 0;
    for (const id of this.selectedAdmin) if (id * 4 < a.length) a[id * 4] = 255;
    this.admSel.needsUpdate = true;
    if (this.globe) {
      const u = this.globe.material.uniforms;
      u.uSelected.value = this.selectedId;
      u.uAnySelected.value = this.selectedCountries.size || this.selectedAdmin.size ? 1 : 0;
    }
  }

  private writeAdminPalette() {
    const d = this.admPalette.image.data as Uint8Array;
    d.fill(0);
    const [or, og, ob] = this.originRgb;
    for (const id of this.originAdmin) {
      const o = id * 4;
      if (o + 3 >= d.length) continue;
      d[o] = or; d[o + 1] = og; d[o + 2] = ob; d[o + 3] = 255;
    }
    const [r, g, b] = this.highlightRgb;
    for (const id of this.highlightedAdmin) {
      const o = id * 4;
      if (o + 3 >= d.length) continue;
      d[o] = r; d[o + 1] = g; d[o + 2] = b; d[o + 3] = 255;
    }
    this.admPalette.needsUpdate = true;
    const a = this.admSel.image.data as Uint8Array;
    for (let o = 1; o < a.length; o += 4) a[o] = 0;
    for (const id of this.approxAdmin) if (id * 4 + 1 < a.length) a[id * 4 + 1] = 255;
    this.admSel.needsUpdate = true;
  }

  /** Markers for highlighted or selected countries too small to see (a few points; rebuilt cheaply). */
  private rebuildMarkers() {
    if (!this.globe) return;
    const countryIds = [...new Set([...this.highlighted, ...this.originHighlighted, ...this.selectedCountries])];
    const tinyCountries = countryIds
      .map((id) => this.byId.get(id))
      .filter((c): c is CountryMeta => !!c && c.px < TINY_PX);
    const tiny: Array<{ lon: number; lat: number; highlighted: boolean; selected: boolean; origin?: boolean }> = [
      ...tinyCountries.map((c) => ({
        lon: c.lon, lat: c.lat, highlighted: this.highlighted.has(c.id) || this.originHighlighted.has(c.id),
        origin: !this.highlighted.has(c.id) && this.originHighlighted.has(c.id), selected: this.selectedCountries.has(c.id),
      })),
      ...this.regionMarkers.map((m) => ({ ...m, highlighted: true, selected: false })),
      ...(this.selectionMarker ? [{ ...this.selectionMarker, highlighted: false, selected: true }] : []),
    ];
    if (this.markers) {
      this.globe.remove(this.markers);
      this.markers.geometry.dispose();
      this.markers.material.dispose();
      this.markers = null;
    }
    if (!tiny.length) return;
    const pos = new Float32Array(tiny.length * 3);
    const col = new Float32Array(tiny.length * 3);
    const sel = new Float32Array(tiny.length);
    const hl = this.highlightRgb.map((v) => v / 255);
    const ol = this.originRgb.map((v) => v / 255);
    tiny.forEach((c, i) => {
      pos.set(lonLatToVec(c.lon, c.lat, 1.002), i * 3);
      col.set(c.highlighted ? (c.origin ? ol : hl) : rgb('#8C7F6A'), i * 3);
      sel[i] = c.selected ? 1 : 0;
    });
    const g = new BufferGeometry();
    g.setAttribute('position', new BufferAttribute(pos, 3));
    g.setAttribute('color', new BufferAttribute(col, 3));
    g.setAttribute('selected', new BufferAttribute(sel, 1));
    this.markers = new Points(g, new ShaderMaterial({
      glslVersion: GLSL3, vertexShader: MARKER_VERTEX, fragmentShader: MARKER_FRAGMENT, transparent: true, depthWrite: false, depthTest: false,
      uniforms: { uSize: { value: 7 * this.pixelRatio }, uInk: { value: rgb('#FBF7EE') } },
    }));
    this.markers.renderOrder = 2; // on top; markers on the far side are discarded in the shader
    this.globe.add(this.markers);
  }

  private idSize = { w: 0, h: 0 };
  private decodedIds(): { data: Uint16Array; w: number; h: number } | null {
    if (this.idPixels) return { data: this.idPixels, ...this.idSize };
    if (!this.idImage) return null;
    const w = this.idImage.width;
    const h = this.idImage.height;
    this.idSize = { w, h };
    const ids = decodeIdImage(this.idImage);
    if (!ids) return null;
    this.idPixels = ids;
    return { data: this.idPixels, w, h };
  }

  private applyView() {
    if (!this.globe) return;
    const { lon, lat, distance } = this.view;
    // Turn the globe so (lon, lat) faces the camera with north up.
    const f = new Vector3(...lonLatToVec(lon, lat));
    const r = new Vector3(0, 1, 0).cross(f).normalize();
    const u = f.clone().cross(r);
    const m = new Matrix4().set(r.x, r.y, r.z, 0, u.x, u.y, u.z, 0, f.x, f.y, f.z, 0, 0, 0, 0, 1);
    this.globe.quaternion.setFromRotationMatrix(m);
    this.camera.position.set(0, 0, distance);
    this.camera.lookAt(0, 0, 0);
    this.globe.updateMatrixWorld(true);
    // Fine detail matters close up; at full-globe distance a lighter relief and fainter borders read better.
    const near = clamp((MAX_DISTANCE - distance) / (MAX_DISTANCE - MIN_DISTANCE), 0, 1);
    this.globe.material.uniforms.uRelief.value = 0.85 + 0.15 * near;
    this.borders.material.uniforms.uOpacity.value = 0.14 + 0.32 * near;
    this.opts.onViewChange?.(this.getView());
  }

  invalidate() {
    if (this.disposed || this.lost || !this.visible || !this.pageVisible || !this.appActive || this.raf) return;
    this.raf = requestAnimationFrame((t) => { this.raf = 0; this.frame(t); });
  }

  private cancel() {
    if (this.raf) cancelAnimationFrame(this.raf);
    this.raf = 0;
  }

  private frame(now: number) {
    let animating = false;
    if (this.fly) {
      const t = clamp((now - this.fly.start) / this.fly.ms, 0, 1);
      const k = ease(t);
      const { from, to } = this.fly;
      this.view = {
        lon: wrapLon(from.lon + (to.lon - from.lon) * k),
        lat: from.lat + (to.lat - from.lat) * k,
        distance: from.distance + (to.distance - from.distance) * k,
      };
      this.applyView();
      if (t < 1) animating = true; else this.fly = null;
    } else if (!this.gesture && (Math.abs(this.velocity.lon) > 0.003 || Math.abs(this.velocity.lat) > 0.003)) {
      // Real elapsed time (bounded), so the coast lasts the same however slow the frames are.
      const dt = Math.min(250, now - (this.lastFrame || now));
      this.view.lon = wrapLon(this.view.lon + this.velocity.lon * dt);
      this.view.lat = clamp(this.view.lat + this.velocity.lat * dt, -80, 80);
      const k = Math.exp(-dt / INERTIA_MS);
      this.velocity.lon *= k;
      this.velocity.lat *= k;
      this.applyView();
      animating = true;
    } else if (this.velocity.lon || this.velocity.lat) {
      this.velocity = { lon: 0, lat: 0 }; // too slow to see: stop cleanly
    }
    this.render(now);
    if (animating || this.gesture) {
      this.trackFrameTime(now);
      if (animating) this.invalidate();
    } else {
      this.lastFrame = 0;
      this.frameTimes = [];
    }
  }

  private trackFrameTime(now: number) {
    if (this.lastFrame) {
      this.frameTimes.push(now - this.lastFrame);
      if (this.frameTimes.length > 40) this.frameTimes.shift();
      const sorted = [...this.frameTimes].sort((a, b) => a - b);
      const median = sorted[Math.floor(sorted.length / 2)];
      this.stats.frameMs = Math.round(median * 10) / 10;
      this.stats.fps = Math.round(1000 / median);
      // Degrade render resolution only (never the globe itself) when frames are consistently long.
      if (this.frameTimes.length >= 40 && median > 22 && this.pixelRatio > 1) {
        this.setPixelRatio(Math.max(1, this.pixelRatio - 0.25));
        this.frameTimes = [];
      }
    }
    this.lastFrame = now;
  }

  private cpuTimes: number[] = [];
  private render(_now: number) {
    if (!this.drawable || !this.globe) return;
    const c0 = performance.now();
    this.renderer.render(this.scene, this.camera);
    this.cpuTimes.push(performance.now() - c0);
    if (this.cpuTimes.length > 60) this.cpuTimes.shift();
    this.stats.cpuMs = Math.round([...this.cpuTimes].sort((a, b) => a - b)[this.cpuTimes.length >> 1] * 100) / 100;
    this.stats.frames += 1;
    this.stats.drawCalls = this.renderer.info.render.calls;
    this.stats.triangles = this.renderer.info.render.triangles;
  }

  // ---- input and lifecycle ------------------------------------------------------------------------

  private on<K extends keyof HTMLElementEventMap>(el: HTMLElement | Document | Window, type: K | string, fn: (e: never) => void, opts?: AddEventListenerOptions) {
    el.addEventListener(type, fn as EventListener, opts);
    this.cleanups.push(() => el.removeEventListener(type, fn as EventListener, opts));
  }

  private degPerPx() {
    const visible = 2 * (this.view.distance - 1) * Math.tan((this.camera.fov / 2) * D);
    return (visible / this.height) * (180 / Math.PI) * 0.9;
  }

  private listen() {
    const c = this.canvas;
    c.tabIndex = 0;
    this.on(c, 'pointerdown', (e: PointerEvent) => {
      if (e.pointerType === 'mouse' && e.button !== 0) return;
      this.pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
      try { c.setPointerCapture(e.pointerId); } catch { /* synthetic events */ }
      const wasMoving = !!this.fly || Math.abs(this.velocity.lon) + Math.abs(this.velocity.lat) > 0.004;
      this.fly = null;
      this.velocity = { lon: 0, lat: 0 };
      if (this.pointers.size === 1) {
        this.gesture = { startX: e.clientX, startY: e.clientY, startT: e.timeStamp, moved: false, wasMoving, pinch0: 0, dist0: this.view.distance, samples: [] };
      } else if (this.gesture && this.pointers.size === 2) {
        const [a, b] = [...this.pointers.values()];
        this.gesture.pinch0 = Math.hypot(a.x - b.x, a.y - b.y);
        this.gesture.dist0 = this.view.distance;
        this.gesture.moved = true;
      }
    });
    this.on(c, 'pointermove', (e: PointerEvent) => {
      const prev = this.pointers.get(e.pointerId);
      if (!prev || !this.gesture) return;
      const g = this.gesture;
      if (this.pointers.size >= 2) {
        this.pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
        const [a, b] = [...this.pointers.values()];
        const d = Math.hypot(a.x - b.x, a.y - b.y);
        if (g.pinch0 > 0) {
          this.view.distance = clamp(1 + (g.dist0 - 1) * (g.pinch0 / Math.max(1, d)), MIN_DISTANCE, MAX_DISTANCE);
        }
        // The pinch's midpoint moving turns the globe too (half of each finger's movement).
        const k = this.degPerPx() * 0.5;
        this.view.lon = wrapLon(this.view.lon - (e.clientX - prev.x) * k);
        this.view.lat = clamp(this.view.lat + (e.clientY - prev.y) * k, -80, 80);
        this.applyView();
        this.invalidate();
        return;
      }
      const dx = e.clientX - prev.x;
      const dy = e.clientY - prev.y;
      this.pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (!g.moved && Math.hypot(e.clientX - g.startX, e.clientY - g.startY) < TAP_SLOP_PX) return;
      g.moved = true;
      const k = this.degPerPx();
      this.view.lon = wrapLon(this.view.lon - dx * k);
      this.view.lat = clamp(this.view.lat + dy * k, -80, 80);
      // Input time, not processing time: a busy frame must not turn a fling into a stop.
      // Finger positions with their input times, including moves the browser merged into this event.
      const merged = typeof e.getCoalescedEvents === 'function' ? e.getCoalescedEvents() : [];
      for (const m of merged.length ? merged : [e]) g.samples.push({ t: m.timeStamp, x: m.clientX, y: m.clientY });
      const t = e.timeStamp;
      while (g.samples.length > 2 && t - g.samples[0].t > 120) g.samples.shift();
      this.applyView();
      this.invalidate();
    });
    const end = (e: PointerEvent, cancelled: boolean) => {
      if (!this.pointers.has(e.pointerId)) return;
      this.pointers.delete(e.pointerId);
      const g = this.gesture;
      if (!g) return;
      if (this.pointers.size > 0) return; // still pinching or rotating with the other finger
      this.gesture = null;
      const isTap = !cancelled && !g.moved && !g.wasMoving && e.timeStamp - g.startT < TAP_MAX_MS && e.isPrimary;
      if (isTap) {
        const country = this.pick(e.clientX, e.clientY);
        const ll = this.lonLatAt(e.clientX, e.clientY);
        if (ll) this.opts.onSelect?.(country, { admin: this.pickAdmin(e.clientX, e.clientY), lon: ll[0], lat: ll[1] });
        return;
      }
      // Fling: carry on turning and slow down, unless Reduce Motion is on.
      if (!cancelled && g.samples.length >= 2 && !this.opts.reduceMotion?.()) {
        const a = g.samples[0];
        const b = g.samples[g.samples.length - 1];
        const dt = Math.max(16, b.t - a.t);
        // Only a finger still moving when it lifts flings; one that paused first just stops.
        this.stats.fling = { samples: g.samples.length, speed: 0, sinceLastMoveMs: Math.round(e.timeStamp - b.t) };
        if (e.timeStamp - b.t < 120) {
          const k = this.degPerPx();
          const cap = 0.18; // degrees per ms: a hard flick coasts at most ~70°
          this.velocity = { lon: clamp((-(b.x - a.x) * k) / dt, -cap, cap), lat: clamp(((b.y - a.y) * k) / dt, -cap, cap) };
          this.stats.fling.speed = Math.round(Math.hypot(this.velocity.lon, this.velocity.lat) * 1000);
        }
      }
      this.invalidate();
    };
    this.on(c, 'pointerup', (e: PointerEvent) => end(e, false));
    this.on(c, 'pointercancel', (e: PointerEvent) => end(e, true));
    this.on(c, 'lostpointercapture', (e: PointerEvent) => end(e, true));
    this.on(c, 'wheel', (e: WheelEvent) => {
      // Inline on a page, a plain wheel scrolls the page; trackpad pinch (ctrlKey) and the expanded view zoom.
      if (this.inline && !e.ctrlKey) return;
      e.preventDefault();
      this.zoomBy(Math.exp(e.deltaY * (e.ctrlKey ? 0.01 : 0.0015)));
    }, { passive: false });
    this.on(c, 'keydown', (e: KeyboardEvent) => {
      const step = 12 * Math.min(1, this.view.distance - 1);
      const keys: Record<string, () => void> = {
        ArrowLeft: () => this.rotateBy(-step, 0),
        ArrowRight: () => this.rotateBy(step, 0),
        ArrowUp: () => this.rotateBy(0, step),
        ArrowDown: () => this.rotateBy(0, -step),
        '+': () => this.zoomBy(0.8),
        '=': () => this.zoomBy(0.8),
        '-': () => this.zoomBy(1.25),
        '0': () => this.reset(),
      };
      const f = keys[e.key];
      if (f) { e.preventDefault(); f(); }
    });
    this.on(c, 'webglcontextlost', (e: Event) => {
      e.preventDefault();
      this.lost = true;
      this.initLoad.abort();
      this.cancelTerrain();
      this.stats.contextLost = true;
      this.cancel();
      this.opts.onContextLost?.(true);
    });
    // Recovery is the owner's job (GlobeCanvas): it rebuilds the globe on a fresh context. iOS may never
    // restore a lost context, and a fresh one avoids deleting objects that belonged to the old one.
    this.on(document, 'visibilitychange', () => {
      this.pageVisible = document.visibilityState !== 'hidden';
      if (this.pageVisible) { this.wake(); this.resize(); } else { this.cancelGestures(); this.cancel(); }
    });
    this.on(window, 'blur', () => this.cancelGestures());
    const ro = new ResizeObserver(() => this.resize());
    ro.observe(this.container);
    this.cleanups.push(() => ro.disconnect());
    if ('IntersectionObserver' in window) {
      const io = new IntersectionObserver((entries) => {
        const v = entries.some((x) => x.isIntersecting);
        if (v) this.resume(); else this.pause();
      });
      io.observe(this.container);
      this.cleanups.push(() => io.disconnect());
    }
  }
}
