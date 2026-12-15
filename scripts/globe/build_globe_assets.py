#!/usr/bin/env python3
"""
CP22 globe assets: bakes the textures and data the My World globe loads, from public-domain sources.

    python3 -I scripts/globe/build_globe_assets.py vector --ne <natural-earth-dir> --out src/components/globe/assets
    python3 -I scripts/globe/build_globe_assets.py relief --etopo <etopo.tif|.nc> --ne <natural-earth-dir> --out src/components/globe/assets

Inputs (not committed; see docs/release/cp22/GLOBE_DATA.md for versions, URLs and checksums):
  Natural Earth 5.1.2 (public domain), from github.com/nvkelso/natural-earth-vector at tag v5.1.2:
    ne_10m_admin_0_countries.geojson, ne_10m_admin_0_boundary_lines_land.geojson, ne_10m_lakes.geojson,
    ne_10m_rivers_lake_centerlines.geojson
  NOAA ETOPO 2022 (v1), 60 arc-second surface elevation (public domain, U.S. Government work).

Everything is equirectangular (plate carrée): x = (lon + 180) / 360 * W, y = (90 - lat) / 180 * H, the same
mapping the sphere's UVs use, so terrain, country ids and borders line up by construction.

Outputs:
  vector: countries.png   4096x2048, country id per pixel in R (low byte) and G (high byte); 0 = none.
                          Grown up to 3 px into the sea, so a coast never misses its tint where ETOPO's
                          coastline differs slightly from Natural Earth's, and taps just off a small island hit it.
          countries.json  id, ISO codes, name, label point, view radius, pixel area, tiny flag.
          borders.bin     land boundaries as Int16 lon/lat segment pairs (quantised to ~600 m), simplified.
  relief: normal-W.jpg    W x W/2: R/G tangent-space normal x/y (z rebuilt in the shader), B ambient
                          occlusion (+ faint major rivers). Linear data, not colour.
          elevation-W/2.jpg  grey: land elevation (gamma-spread) / sea depth (square root).
          land.png        4096x2048 L: anti-aliased land mask (ETOPO surface > 0, Natural Earth lakes carved out).
"""
import argparse
import json
import math
import os
import struct
import sys

import numpy as np
from PIL import Image, ImageDraw

W_ID, H_ID = 4096, 2048


def load(path):
    with open(path, encoding='utf-8') as f:
        return json.load(f)


def px(lon, lat, w, h):
    return ((lon + 180.0) / 360.0 * w, (90.0 - lat) / 180.0 * h)


def polygons(geom):
    if geom['type'] == 'Polygon':
        return [geom['coordinates']]
    if geom['type'] == 'MultiPolygon':
        return geom['coordinates']
    return []


def ring_area_deg(ring):
    a = 0.0
    for (x1, y1), (x2, y2) in zip(ring, ring[1:] + ring[:1]):
        a += x1 * y2 - x2 * y1
    return abs(a) / 2.0


def gc_deg(lon1, lat1, lon2, lat2):
    p1, p2, dl = math.radians(lat1), math.radians(lat2), math.radians(lon2 - lon1)
    c = math.sin(p1) * math.sin(p2) + math.cos(p1) * math.cos(p2) * math.cos(dl)
    return math.degrees(math.acos(max(-1.0, min(1.0, c))))


def simplify(points, tol):
    """Douglas-Peucker on lon/lat degrees (iterative)."""
    if len(points) < 3:
        return points
    pts = np.asarray(points, dtype=np.float64)
    keep = np.zeros(len(pts), dtype=bool)
    keep[0] = keep[-1] = True
    stack = [(0, len(pts) - 1)]
    while stack:
        a, b = stack.pop()
        if b <= a + 1:
            continue
        seg = pts[b] - pts[a]
        L = math.hypot(*seg)
        d = pts[a + 1:b] - pts[a]
        dist = np.abs(seg[0] * d[:, 1] - seg[1] * d[:, 0]) / L if L > 0 else np.hypot(d[:, 0], d[:, 1])
        i = int(np.argmax(dist))
        if dist[i] > tol:
            m = a + 1 + i
            keep[m] = True
            stack.append((a, m))
            stack.append((m, b))
    return pts[keep].tolist()


def build_vector(ne, out):
    from scipy import ndimage

    feats = load(os.path.join(ne, 'ne_10m_admin_0_countries.geojson'))['features']
    # Stable ids: sorted by ADM0_A3 (then name), 1..N. Two bytes, so more than 255 countries fit.
    feats.sort(key=lambda f: (f['properties']['ADM0_A3'], f['properties']['NAME']))
    meta = []
    for i, f in enumerate(feats, start=1):
        p = f['properties']
        polys = polygons(f['geometry'])
        area = sum(ring_area_deg(poly[0]) * math.cos(math.radians(sum(y for _, y in poly[0]) / len(poly[0]))) for poly in polys)
        meta.append({'f': f, 'id': i, 'area': area, 'polys': polys, 'p': p})

    # Largest first, so countries inside others (Lesotho, San Marino, Vatican City) are drawn on top.
    img = Image.new('I', (W_ID, H_ID), 0)
    draw = ImageDraw.Draw(img)
    for m in sorted(meta, key=lambda m: -m['area']):
        for poly in m['polys']:
            draw.polygon([px(x, y, W_ID, H_ID) for x, y in poly[0]], fill=m['id'])
            for hole in poly[1:]:
                # Holes are lakes or other countries; other countries are drawn afterwards anyway.
                draw.polygon([px(x, y, W_ID, H_ID) for x, y in hole], fill=0)
    ids = np.array(img, dtype=np.int32)

    # A country too small to cover a pixel's centre still gets its own pixel(s) at its polygons' centres.
    counts = np.bincount(ids.ravel(), minlength=len(meta) + 1)
    for m in meta:
        if counts[m['id']] == 0:
            for poly in m['polys']:
                ring = poly[0]
                cx = sum(x for x, _ in ring) / len(ring)
                cy = sum(y for _, y in ring) / len(ring)
                x, y = px(cx, cy, W_ID, H_ID)
                ids[min(H_ID - 1, int(y)), min(W_ID - 1, int(x))] = m['id']
    area_px = np.bincount(ids.ravel(), minlength=len(meta) + 1)

    # Grow into the sea by up to 3 px (nearest country), never over another country.
    sea = ids == 0
    dist, (iy, ix) = ndimage.distance_transform_edt(sea, return_indices=True)
    grown = ids[iy, ix]
    ids = np.where(sea & (dist <= 3.0), grown, ids)

    rgb = np.zeros((H_ID, W_ID, 3), dtype=np.uint8)
    rgb[..., 0] = ids & 0xFF
    rgb[..., 1] = (ids >> 8) & 0xFF
    Image.fromarray(rgb, 'RGB').save(os.path.join(out, 'countries.png'), optimize=True)

    countries = []
    for m in meta:
        p = m['p']
        lon, lat = float(p['LABEL_X']), float(p['LABEL_Y'])
        # View radius: how far the part holding the label point reaches (France's mainland, not Guiana).
        best = None
        for poly in m['polys']:
            ring = poly[0]
            xs = [x for x, _ in ring]
            ys = [y for _, y in ring]
            inside = min(xs) <= lon <= max(xs) and min(ys) <= lat <= max(ys)
            a = ring_area_deg(ring)
            score = (1 if inside else 0, a)
            if best is None or score > best[0]:
                best = (score, ring)
        ring = best[1]
        step = max(1, len(ring) // 400)
        radius = max(gc_deg(lon, lat, x, y) for x, y in ring[::step])
        a2 = p['ISO_A2_EH'] if p['ISO_A2_EH'] not in ('-99', None) else None
        countries.append({
            'id': m['id'], 'a3': p['ADM0_A3'], 'a2': a2, 'name': p['NAME'], 'long': p['NAME_LONG'],
            'admin': p['ADMIN'], 'sov': p['SOV_A3'], 'type': p['TYPE'],
            'lon': round(lon, 3), 'lat': round(lat, 3), 'r': round(min(radius, 60.0), 2),
            'px': int(area_px[m['id']]),
        })
    with open(os.path.join(out, 'countries.json'), 'w', encoding='utf-8') as f:
        json.dump({'source': 'Natural Earth 5.1.2 ne_10m_admin_0_countries', 'width': W_ID, 'height': H_ID, 'countries': countries}, f, ensure_ascii=False, separators=(',', ':'))

    # Borders: land boundaries only (coasts come from the terrain), simplified to ~0.02°.
    lines = load(os.path.join(ne, 'ne_10m_admin_0_boundary_lines_land.geojson'))['features']
    segs = []
    for f in lines:
        g = f['geometry']
        parts = [g['coordinates']] if g['type'] == 'LineString' else g['coordinates']
        for part in parts:
            s = simplify(part, 0.02)
            for (x1, y1), (x2, y2) in zip(s, s[1:]):
                segs.append((x1, y1, x2, y2))
    q = lambda v, s: max(-32767, min(32767, int(round(v * s))))
    with open(os.path.join(out, 'borders.bin'), 'wb') as f:
        for x1, y1, x2, y2 in segs:
            f.write(struct.pack('<4h', q(x1, 32767 / 180), q(y1, 32767 / 90), q(x2, 32767 / 180), q(y2, 32767 / 90)))
    print(f'vector: {len(countries)} countries, {len(segs)} border segments')


def read_etopo(path):
    """ETOPO 2022 surface elevation as float32 (rows north->south), from GeoTIFF, netCDF or .npy.

    .npy: the 60 arc-second GeoTIFF area-averaged 2x2 to 2 arc-minutes and rounded to whole metres
    (int16), the transportable form used for the committed assets; see docs/release/cp22/GLOBE_DATA.md.
    """
    if path.endswith('.npy'):
        return np.load(path).astype(np.float32)
    if path.endswith('.nc'):
        from netCDF4 import Dataset  # noqa: WPS433
        with Dataset(path) as ds:
            z = np.asarray(ds.variables['z'][:], dtype=np.float32)
            lat = np.asarray(ds.variables['lat'][:])
        return z[::-1] if lat[0] < lat[-1] else z
    import tifffile  # noqa: WPS433
    return np.asarray(tifffile.imread(path), dtype=np.float32)


def resample(z, w, h):
    """Area-average to w x h (equirectangular)."""
    H, W = z.shape
    fy, fx = H // h, W // w
    if fy >= 1 and fx >= 1 and H == fy * h and W == fx * w:
        return z.reshape(h, fy, w, fx).mean(axis=(1, 3))
    return np.asarray(Image.fromarray(z).resize((w, h), Image.BILINEAR), dtype=np.float32)


def build_relief(etopo, ne, out, size):
    from scipy import ndimage

    z = read_etopo(etopo)
    print('etopo', z.shape, float(z.min()), float(z.max()))

    # Land mask at 4096: ETOPO surface above sea level, Natural Earth lakes carved out. 4x supersampled.
    zl = resample(z, W_ID * 2, H_ID * 2)
    land = (zl > 0).astype(np.float32)
    lakes = Image.new('L', (W_ID * 2, H_ID * 2), 0)
    d = ImageDraw.Draw(lakes)
    for f in load(os.path.join(ne, 'ne_10m_lakes.geojson'))['features']:
        if (f['properties'].get('scalerank') or 0) > 6:
            continue
        for poly in polygons(f['geometry']):
            d.polygon([px(x, y, W_ID * 2, H_ID * 2) for x, y in poly[0]], fill=255)
    land *= 1.0 - np.asarray(lakes, dtype=np.float32) / 255.0
    land4 = land.reshape(H_ID, 2, W_ID, 2).mean(axis=(1, 3))
    Image.fromarray(np.clip(land4 * 255 + 0.5, 0, 255).astype(np.uint8), 'L').save(os.path.join(out, 'land.png'), optimize=True)

    w, h = size, size // 2
    e = resample(z, w, h)
    land_s = resample(land, w, h) if land.shape != (h, w) else land
    # R channel: on land, elevation (0..6500 m, gamma-spread so lowlands still read); at sea, depth
    # (0..6000 m, square-root so continental shelves stand out from the abyss).
    elev = np.where(land_s > 0.5, (np.clip(e, 0, 6500) / 6500.0) ** 0.55, (np.clip(-e, 0, 6000) / 6000.0) ** 0.5)

    # Normals from the height field, in metres per pixel on the sphere (longitude spacing shrinks with
    # latitude). Relief is exaggerated so mountains read at globe scale; the sea floor is kept gentle.
    R = 6371000.0
    lat = np.radians(90.0 - (np.arange(h) + 0.5) * 180.0 / h)[:, None]
    dx_m = np.maximum(np.cos(lat), 0.02) * 2 * math.pi * R / w
    dy_m = math.pi * R / h
    hgt = np.where(e > 0, e * 1.0, e * 0.06)
    hgt = ndimage.gaussian_filter(hgt, 0.35 * w / 4096 + 0.15)
    gx = (np.roll(hgt, -1, axis=1) - np.roll(hgt, 1, axis=1)) / (2 * dx_m)
    gy = (np.vstack([hgt[1:], hgt[-1:]]) - np.vstack([hgt[:1], hgt[:-1]])) / (2 * dy_m)
    exag = float(os.environ.get('GLOBE_RELIEF_EXAGGERATION', '16'))
    nx, ny = -gx * exag, gy * exag  # +y is north in tangent space
    nz = np.ones_like(nx)
    inv = 1.0 / np.sqrt(nx * nx + ny * ny + nz * nz)
    nx, ny = nx * inv, ny * inv

    # Ambient occlusion: how far a point sits below its surroundings (valleys darker, ridges lighter),
    # at two scales. Direction-free, so it stays right whichever way the globe is turned.
    ao = np.zeros_like(e)
    for sigma, wgt in ((2.0, 0.6), (8.0, 0.4)):
        ao += wgt * (ndimage.gaussian_filter(hgt, sigma) - hgt)
    ao = 1.0 - np.clip(ao / 900.0, 0.0, 0.6)
    # Coastal contact shadow on the sea: the sea right beside land reads as lower than the land.
    sea = land_s <= 0.5
    dist = ndimage.distance_transform_edt(sea)
    ao = np.where(sea, 1.0 - 0.35 * np.exp(-dist / (w / 2048 * 2.5)), ao)
    # Faint major rivers (Natural Earth, scalerank <= 5) etched into the land, as on a relief model.
    rivers = Image.new('L', (w * 2, h * 2), 0)
    rd = ImageDraw.Draw(rivers)
    for f in load(os.path.join(ne, 'ne_10m_rivers_lake_centerlines.geojson'))['features']:
        if (f['properties'].get('scalerank') or 99) > 5:
            continue
        g = f['geometry']
        for part in ([g['coordinates']] if g['type'] == 'LineString' else g['coordinates']):
            if len(part) > 1:
                rd.line([px(x, y, w * 2, h * 2) for x, y in part], fill=255, width=max(1, w // 2048))
    river = np.asarray(rivers.resize((w, h), Image.BOX), dtype=np.float32) / 255.0
    ao = np.where(sea, ao, ao * (1.0 - 0.22 * river))

    # normal.jpg (W x W/2): R, G = tangent-space normal x/y (z rebuilt in the shader), B = occlusion.
    # elevation.jpg (half size, grey): land elevation / sea depth; it only drives colour, so it can be soft.
    to8 = lambda a: np.clip(a * 255 + 0.5, 0, 255).astype(np.uint8)
    rgb = np.stack([to8(nx * 0.5 + 0.5), to8(ny * 0.5 + 0.5), to8(ao)], axis=-1)
    Image.fromarray(rgb, 'RGB').save(os.path.join(out, f'normal-{size}.jpg'), quality=88, subsampling=0, optimize=True)
    el = Image.fromarray(to8(elev), 'L').resize((w // 2, h // 2), Image.BOX)
    el.save(os.path.join(out, f'elevation-{size // 2}.jpg'), quality=90, optimize=True)
    print(f'relief: normal {w}x{h}, elevation {w // 2}x{h // 2}')


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('stage', choices=['vector', 'relief'])
    ap.add_argument('--ne', required=True)
    ap.add_argument('--etopo')
    ap.add_argument('--size', type=int, default=2048)
    ap.add_argument('--out', required=True)
    a = ap.parse_args()
    os.makedirs(a.out, exist_ok=True)
    if a.stage == 'vector':
        build_vector(a.ne, a.out)
    else:
        if not a.etopo:
            sys.exit('--etopo is required for the relief stage')
        build_relief(a.etopo, a.ne, a.out, a.size)


if __name__ == '__main__':
    main()
