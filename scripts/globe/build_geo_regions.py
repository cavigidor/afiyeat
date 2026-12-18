#!/usr/bin/env python3
"""
CP26 regional globe data: an ID texture of first-level subdivisions (states, provinces, departments...) and
their metadata, so My World can highlight Tuscany, California or Gironde exactly - not a whole country.

    python3 -I scripts/globe/build_geo_regions.py --ne <natural-earth-dir> --gb <geoboundaries-dir> \
        --out src/components/globe/assets

Inputs (not committed; versions, URLs, licences and checksums in docs/release/cp26/GEO_DATA.md):
  Natural Earth 5.1.2 (public domain): ne_10m_admin_1_states_provinces.geojson
  geoBoundaries gbOpen (ODbL 1.0, attribution): geoBoundaries-ETH-ADM3_simplified.geojson, for the
    Yirgachefe woreda only (Natural Earth has no third-level areas).

Outputs:
  admin1.png   4096x2048, subdivision id per pixel in R (low byte) and G (high byte); 0 = none. Same
               equirectangular mapping as countries.png. Grown up to 3 px into unassigned pixels, like
               countries.png, so coasts tint and tap.
  admin1.json  [id, adm0_a3, iso_3166_2, name, name_en, alt names, region group, geonunit, type,
               label lon, label lat, view radius, pixel area, covered ids] per area. An extra area drawn on
               top of a subdivision (Yirgachefe inside SNNPR) is listed in that subdivision's covered ids,
               so highlighting the subdivision also highlights the extra area's pixels.
"""
import argparse
import json
import math
import os

import numpy as np
from PIL import Image, ImageDraw

W, H = 4096, 2048

# Extra areas below the first level, each from an independently licensed dataset: (file, name property,
# value, id used in the app, display name).
EXTRAS = [
    ('geoBoundaries-ETH-ADM3_simplified.geojson', 'shapeName', 'Yirgachefe', 'ETH-ADM3-Yirgachefe', 'Yirgachefe'),
]


def load(path):
    with open(path, encoding='utf-8') as f:
        return json.load(f)


def px(lon, lat):
    return ((lon + 180.0) / 360.0 * W, (90.0 - lat) / 180.0 * H)


def polygons(geom):
    if geom['type'] == 'Polygon':
        return [geom['coordinates']]
    if geom['type'] == 'MultiPolygon':
        return geom['coordinates']
    return []


def ring_area(ring):
    a = 0.0
    for (x1, y1), (x2, y2) in zip(ring, ring[1:] + ring[:1]):
        a += x1 * y2 - x2 * y1
    return abs(a) / 2.0


def gc_deg(lon1, lat1, lon2, lat2):
    p1, p2, dl = math.radians(lat1), math.radians(lat2), math.radians(lon2 - lon1)
    c = math.sin(p1) * math.sin(p2) + math.cos(p1) * math.cos(p2) * math.cos(dl)
    return math.degrees(math.acos(max(-1.0, min(1.0, c))))


def area_of(polys):
    return sum(ring_area(p[0]) * math.cos(math.radians(sum(y for _, y in p[0]) / len(p[0]))) for p in polys)


def draw(draw_, polys, value):
    for poly in polys:
        draw_.polygon([px(x, y) for x, y in poly[0]], fill=value)
        for hole in poly[1:]:
            draw_.polygon([px(x, y) for x, y in hole], fill=0)


def label_and_radius(polys, lon, lat):
    best = None
    for poly in polys:
        ring = poly[0]
        xs = [x for x, _ in ring]
        ys = [y for _, y in ring]
        inside = min(xs) <= lon <= max(xs) and min(ys) <= lat <= max(ys)
        score = (1 if inside else 0, ring_area(ring))
        if best is None or score > best[0]:
            best = (score, ring)
    ring = best[1]
    step = max(1, len(ring) // 400)
    return max(gc_deg(lon, lat, x, y) for x, y in ring[::step])


def centroid(polys):
    ring = max((p[0] for p in polys), key=ring_area)
    return sum(x for x, _ in ring) / len(ring), sum(y for _, y in ring) / len(ring)


def main():
    from scipy import ndimage

    ap = argparse.ArgumentParser()
    ap.add_argument('--ne', required=True)
    ap.add_argument('--gb', required=True)
    ap.add_argument('--out', required=True)
    a = ap.parse_args()

    feats = load(os.path.join(a.ne, 'ne_10m_admin_1_states_provinces.geojson'))['features']
    # Stable ids: sorted by adm1_code, 1..N.
    feats.sort(key=lambda f: (f['properties']['adm1_code'] or '', f['properties']['name'] or ''))
    meta = []
    for i, f in enumerate(feats, start=1):
        polys = polygons(f['geometry'])
        meta.append({'id': i, 'p': f['properties'], 'polys': polys, 'area': area_of(polys)})

    img = Image.new('I', (W, H), 0)
    d = ImageDraw.Draw(img)
    for m in sorted(meta, key=lambda m: -m['area']):
        draw(d, m['polys'], m['id'])
    ids = np.array(img, dtype=np.int32)

    counts = np.bincount(ids.ravel(), minlength=len(meta) + 1)
    for m in meta:
        if counts[m['id']] == 0:
            for poly in m['polys']:
                ring = poly[0]
                x, y = px(sum(x for x, _ in ring) / len(ring), sum(y for _, y in ring) / len(ring))
                ids[min(H - 1, int(y)), min(W - 1, int(x))] = m['id']

    # Extra areas drawn on top; the subdivision they sit in "covers" them.
    extras = []
    covered = {}
    for file, prop, value, code, name in EXTRAS:
        gb = load(os.path.join(a.gb, file))['features']
        f = next(f for f in gb if f['properties'].get(prop) == value)
        polys = polygons(f['geometry'])
        eid = len(meta) + len(extras) + 1
        layer = Image.new('L', (W, H), 0)
        draw(ImageDraw.Draw(layer), polys, 255)
        mask = np.array(layer) > 0
        if not mask.any():
            cx, cy = centroid(polys)
            x, y = px(cx, cy)
            mask[min(H - 1, int(y)), min(W - 1, int(x))] = True
        under = ids[mask]
        under = under[under > 0]
        parent = int(np.bincount(under).argmax()) if under.size else 0
        ids[mask] = eid
        if parent:
            covered.setdefault(parent, []).append(eid)
        extras.append({'id': eid, 'code': code, 'name': name, 'polys': polys, 'parent': parent, 'iso': f['properties'].get('shapeGroup')})

    area_px = np.bincount(ids.ravel(), minlength=len(meta) + len(extras) + 1)
    unassigned = ids == 0
    dist, (iy, ix) = ndimage.distance_transform_edt(unassigned, return_indices=True)
    ids = np.where(unassigned & (dist <= 3.0), ids[iy, ix], ids)

    rgb = np.zeros((H, W, 3), dtype=np.uint8)
    rgb[..., 0] = ids & 0xFF
    rgb[..., 1] = (ids >> 8) & 0xFF
    Image.fromarray(rgb, 'RGB').save(os.path.join(a.out, 'admin1.png'), optimize=True)

    rows = []
    for m in meta:
        p = m['p']
        lon, lat = float(p['longitude']), float(p['latitude'])
        alts = [s.strip() for s in (p.get('name_alt') or '').split('|') if s.strip()]
        rows.append([
            m['id'], p['adm0_a3'], p['iso_3166_2'] or '', p['name'] or '', p.get('name_en') or '', alts,
            p.get('region') or '', p.get('geonunit') or '', p.get('type_en') or '',
            round(lon, 3), round(lat, 3), round(min(label_and_radius(m['polys'], lon, lat), 40.0), 2),
            int(area_px[m['id']]), covered.get(m['id'], []),
        ])
    for e in extras:
        lon, lat = centroid(e['polys'])
        parent = rows[e['parent'] - 1] if e['parent'] else None
        rows.append([
            e['id'], parent[1] if parent else '', e['code'], e['name'], e['name'], [], '', '', 'Extra area',
            round(lon, 3), round(lat, 3), round(label_and_radius(e['polys'], lon, lat), 2), int(area_px[e['id']]), [],
        ])
    with open(os.path.join(a.out, 'admin1.json'), 'w', encoding='utf-8') as f:
        json.dump({
            'source': 'Natural Earth 5.1.2 ne_10m_admin_1_states_provinces; geoBoundaries gbOpen ETH ADM3 (Yirgachefe)',
            'width': W, 'height': H,
            'columns': ['id', 'a3', 'iso', 'name', 'nameEn', 'alts', 'region', 'geonunit', 'type', 'lon', 'lat', 'r', 'px', 'covers'],
            'rows': rows,
        }, f, ensure_ascii=False, separators=(',', ':'))
    print(f'regions: {len(meta)} subdivisions + {len(extras)} extra areas; covered {covered}')


if __name__ == '__main__':
    main()
