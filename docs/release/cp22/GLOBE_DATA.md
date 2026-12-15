# CP22 globe — geographic data, assets and licences

Everything the My World globe draws comes from two public-domain sources. It is baked into six small
files in `src/components/globe/assets/` and loaded only when the globe opens. Nothing is fetched at
runtime from any map service: there are no tiles, CDN, API keys or subscriptions, and no Apple Maps data.

## Sources

| Data | Source | Version | Licence |
|---|---|---|---|
| Elevation and bathymetry | NOAA NCEI **ETOPO 2022** global relief model, 60 arc-second **surface** elevation GeoTIFF (`ETOPO_2022_v1_60s_N90W180_surface.tif`), from https://www.ncei.noaa.gov/products/etopo-global-relief-model | v1 (2022) | Public domain (U.S. Government work). Cite as: NOAA National Centers for Environmental Information. 2022: ETOPO 2022 15 Arc-Second Global Relief Model. NOAA NCEI. https://doi.org/10.25921/fd45-gt74 |
| Country boundaries, land borders, lakes, rivers | **Natural Earth** 1:10m: `ne_10m_admin_0_countries`, `ne_10m_admin_0_boundary_lines_land`, `ne_10m_lakes`, `ne_10m_rivers_lake_centerlines` (GeoJSON), from https://github.com/nvkelso/natural-earth-vector at tag `v5.1.2` | 5.1.2 | Public domain (https://www.naturalearthdata.com/about/terms-of-use/) |

### Input checksums (SHA-256)

- `ETOPO_2022_v1_60s_N90W180_surface.tif`, 465,969,062 bytes:
  `9d27d4b8ea8e76977e2988bca667d7c8fa68b927355feffcddd6b4875a7fd08e`
  - float32, 21600×10800, cell-registered.
  - Elevations from −10,752 m to 8,157 m, with no missing values.
  - Kept outside the repository, in the owner's AfiyeatTrial folder.
- Transport form used for the bake, `etopo2022_60s_surface_2x2mean_int16.npy`:
  `e693dc9f43643623f642405954b0478c685d232797c0275b6d275fdb1db7b2b4`
  - The GeoTIFF area-averaged 2×2 to 2 arc-minutes (10800×5400) and rounded to whole metres.
  - This is still about 2.5× finer than the 4096-wide textures made from it.
- `ne_10m_admin_0_countries.geojson`: `239eec57ac17f100a11e2536cffc56752c318b50ae765b0918ff7aab4ce8f255`
- `ne_10m_lakes.geojson`: `2d036f53dedec578001c5c30c2959ee7d4eebc1306900fa4367c49929ec8f2d9`
- `ne_10m_rivers_lake_centerlines.geojson`: `bb854a900ecbd3b408df46d5e16e3e0f974ba55993f9d8b5c26e855273c0905a`
- `ne_10m_admin_0_boundary_lines_land.geojson`: downloaded from the same `v5.1.2` tag. Its checksum wasn't recorded at download; re-download it from the tag to reproduce.

## Generated assets (committed)

| File | Size | Contents |
|---|---|---|
| `normal-4096.jpg` | 1.37 MB | 4096×2048. R/G: tangent-space surface normal (relief ×16 on land, gentle sea floor). B: ambient occlusion at two scales, a coastal contact shadow, and faint major rivers (scalerank ≤ 5). |
| `elevation-2048.jpg` | 0.41 MB | 2048×1024, grey. Land elevation (0–6500 m, γ 0.55) or sea depth (0–6000 m, square root). Drives colour only. |
| `land.png` | 0.12 MB | 4096×2048 anti-aliased land mask: ETOPO surface above 0 m, with Natural Earth lakes (scalerank ≤ 6) carved out. |
| `countries.png` | 0.14 MB | 4096×2048 country ID (R + G·256; 0 = none). Natural Earth polygons drawn largest first, so enclaves stay on top. Countries too small to cover a pixel centre get their own pixel. IDs extend up to 3 px into the sea so coasts and small islands always tint and tap. |
| `countries.json` | 45 KB | 258 Natural Earth admin-0 features: ID, ADM0_A3, ISO A2, names, label point, view radius, pixel area. 69 are "tiny" (< 40 px): shown as markers when highlighted, and always reachable through search and the country list. |
| `borders.bin` | 126 KB | 16,079 land-boundary segments as Int16 lon/lat (about 600 m quantisation), simplified to 0.02°. |

Total: about 2.2 MB, loaded only with the globe.

**CP22B quality tiers.** Both tiers come from the same ETOPO data, baked with `--size 2048` and `--size 4096`. Only one tier is ever loaded, and both share the 4096 land and country-ID masks, so coastlines and boundaries are identical.

| Tier | Files | Download | GPU textures (with mipmaps) |
|---|---|---|---|
| Standard (phones and the iPhone app by default) | `normal-2048.jpg` 336 KB + `elevation-1024.jpg` 125 KB | ≈ 0.85 MB including the shared files | ≈ 38 MB |
| High (computers by default) | `normal-4096.jpg` 1.37 MB + `elevation-2048.jpg` 412 KB | ≈ 2.2 MB including the shared files | ≈ 72 MB |

The CPU-side picking lookup is 16 MB (Uint16 per ID pixel). Decoded images are released after upload in both tiers.

### Rebuilding

```bash
# Natural Earth 5.1.2 GeoJSON files in $NE, the ETOPO file (.tif, .nc or the .npy above) in $ETOPO
python3 -I scripts/globe/build_globe_assets.py vector --ne $NE --out src/components/globe/assets
python3 -I scripts/globe/build_globe_assets.py relief --ne $NE --etopo $ETOPO --size 4096 --out src/components/globe/assets
```

The relief stage reads a GeoTIFF with `tifffile`, a netCDF with `netCDF4`, or the `.npy` with numpy. It also needs Pillow and SciPy. `GLOBE_RELIEF_EXAGGERATION` (default 16) sets the vertical exaggeration of the normals.

## Country mapping

`src/lib/globe/countryCodes.ts` maps each of the 197 countries Afiyeat recognises (`achievements/normalize.ts`) to exactly one Natural Earth feature. Tests check that the mapping is one-to-one and complete.

- **Display names:** the app's names are always shown ("Türkiye", "DR Congo", "Vatican City").
- **Territories:** Natural Earth features the app doesn't count can still be tapped and searched, and say so. Examples: Greenland, Puerto Rico, Hong Kong, Western Sahara.
- **Boundaries are Natural Earth's default de facto view.** Somaliland, Northern Cyprus and Kosovo are separate features. Somalia, Cyprus and Kosovo highlight only their own features.

## Dependencies added

| Package | Version | Licence | Where |
|---|---|---|---|
| `three` | 0.187.0 (exact) | MIT | Globe renderer, in a lazily loaded chunk. Demo build: 551 KB min / 140 KB gzip. |
| `@types/three` | 0.187.0 (exact) | MIT | Dev only |
| `fast-png` | 6.4.0 (exact) | MIT | Dev only (tests decode the ID texture) |

Globe.GL was evaluated and not used. Bundled the same way, Globe.GL measured 2,086 KB minified (588 KB gzip). The Three.js parts the globe uses measured 543 KB (135 KB gzip). Its polygon layers also cover the terrain. The owner approved using Three.js directly on 2026-12-15.
