// CP22 globe geometry: the one mapping between longitude/latitude, the unit sphere and the equirectangular
// textures. Three's SphereGeometry puts u = 0 at -x and runs east with phi = u * 2π, and v = 1 at the
// north pole, so a texture pixel at (lon, lat) sits exactly where lonLatToVec puts it.

export interface CountryMeta {
  /** Index in the country-ID texture (1..N). */
  id: number;
  a3: string;
  a2: string | null;
  /** Natural Earth's names; the app's own name is used where the app recognises the country. */
  name: string;
  long: string;
  admin: string;
  sov: string;
  type: string;
  /** Label point (degrees) the camera turns to. */
  lon: number;
  lat: number;
  /** Angular radius (degrees) of the part holding the label point: how far to zoom out to see it. */
  r: number;
  /** Pixels the country covers in the 4096×2048 ID texture (before growing into the sea). */
  px: number;
}

export interface CountryAtlas {
  width: number;
  height: number;
  countries: CountryMeta[];
}

/** Too small to find by tapping at globe scale: shown as a marker when highlighted, always searchable. */
export const TINY_PX = 40;

const D = Math.PI / 180;

export function lonLatToVec(lon: number, lat: number, r = 1): [number, number, number] {
  const phi = (lon + 180) * D;
  const c = Math.cos(lat * D);
  return [-Math.cos(phi) * c * r, Math.sin(lat * D) * r, Math.sin(phi) * c * r];
}

export function vecToLonLat(x: number, y: number, z: number): [number, number] {
  const len = Math.hypot(x, y, z) || 1;
  const lat = Math.asin(Math.max(-1, Math.min(1, y / len))) / D;
  let lon = Math.atan2(z, -x) / D - 180;
  if (lon < -180) lon += 360;
  if (lon >= 180) lon -= 360;
  return [lon, lat];
}

/** Pixel (column, row from the top) of a point in a W×H equirectangular image. */
export function lonLatToPixel(lon: number, lat: number, w: number, h: number): [number, number] {
  const x = Math.min(w - 1, Math.max(0, Math.floor(((lon + 180) / 360) * w)));
  const y = Math.min(h - 1, Math.max(0, Math.floor(((90 - lat) / 180) * h)));
  return [x, y];
}

/** Country id at a point, from the decoded ID texture (R + G·256 per pixel). */
export function idAt(ids: Uint16Array, w: number, h: number, lon: number, lat: number): number {
  const [x, y] = lonLatToPixel(lon, lat, w, h);
  return ids[y * w + x];
}

/** Great-circle angle between two points, degrees. */
export function angleBetween(lon1: number, lat1: number, lon2: number, lat2: number): number {
  const c = Math.sin(lat1 * D) * Math.sin(lat2 * D) + Math.cos(lat1 * D) * Math.cos(lat2 * D) * Math.cos((lon2 - lon1) * D);
  return Math.acos(Math.max(-1, Math.min(1, c))) / D;
}

/** Decode borders.bin: Int16 (lon, lat, lon, lat) per segment, quantised to ±180 / ±90. */
export function decodeBorders(buf: ArrayBuffer): Float32Array {
  const q = new Int16Array(buf);
  const out = new Float32Array(q.length);
  for (let i = 0; i < q.length; i += 2) {
    out[i] = (q[i] * 180) / 32767;
    out[i + 1] = (q[i + 1] * 90) / 32767;
  }
  return out;
}
