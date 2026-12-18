// CP22 globe surface: one matte material that paints the terrain, the sea, completed countries and the
// selection in a single pass. The light stays fixed to the viewer (a studio light, upper left), so the
// relief reads the same however the globe is turned.
//
// Inputs (all equirectangular, see scripts/globe/build_globe_assets.py):
//   tNormal  RGB: tangent-space normal x/y, ambient occlusion (4096: the fine relief)
//   tElev    R: land elevation / sea depth (2048: drives colour only)
//   tLand    anti-aliased land mask (lakes are water)
//   tIds     country id per pixel, R + G·256 (fetched exactly, never filtered)
//   tPalette 1 texel per id: RGB highlight colour, A strength (0 = not highlighted)
//   tAdm     CP26: subdivision id per pixel (states, provinces...), same layout as tIds; loaded only when a
//            region is highlighted or selected (uAdmReady)
//   tAdmPalette / tAdmSel  1 texel per subdivision id (512 per row): highlight, and selection (R) /
//                          approximate area (G, drawn hatched)
//   tSel     1 texel per country id: selection (a multi-country region selects several countries)
// Highlighting only changes the colour under the light: elevation, normals, shadows and coastlines are
// untouched, so mountains stay visible inside highlighted countries.

export const GLOBE_VERTEX = /* glsl */ `
out vec2 vUv;
out vec3 vN;
out vec3 vEast;
out vec3 vNorth;
out vec3 vView;
void main() {
  vUv = uv;
  vec3 n = normalize(position);
  vec3 east = normalize(vec3(n.z, 0.0, -n.x) + vec3(1e-5, 0.0, 0.0));
  vec3 north = cross(n, east);
  vN = normalize(normalMatrix * n);
  vEast = normalize(normalMatrix * east);
  vNorth = normalize(normalMatrix * north);
  vec4 mv = modelViewMatrix * vec4(position, 1.0);
  vView = -mv.xyz;
  gl_Position = projectionMatrix * mv;
}
`;

export const GLOBE_FRAGMENT = /* glsl */ `
precision highp float;
precision highp usampler2D;
in vec2 vUv;
in vec3 vN;
in vec3 vEast;
in vec3 vNorth;
in vec3 vView;
out vec4 fragColor;

uniform sampler2D tNormal;
uniform sampler2D tElev;
uniform sampler2D tLand;
uniform sampler2D tIds;
uniform sampler2D tPalette;
uniform sampler2D tAdm;
uniform sampler2D tAdmPalette;
uniform sampler2D tAdmSel;
uniform sampler2D tSel;
uniform float uAdmReady;
uniform float uAnySelected;
uniform vec2 uIdSize;
uniform vec2 uShadowTexel;
uniform float uSelected;
uniform float uSelectionTime;
uniform vec3 uLightDir;
uniform float uRelief;
uniform float uHighlight;
uniform vec3 uSeaDeep;
uniform vec3 uSeaShallow;
uniform vec3 uLandLow;
uniform vec3 uLandHigh;
uniform vec3 uPeak;
uniform vec3 uInk;
uniform vec3 uKey;
uniform vec3 uSky;
uniform vec3 uGround;

float idAtTexel(vec2 p) {
  p.x = mod(p.x, uIdSize.x);
  p.y = clamp(p.y, 0.0, uIdSize.y - 1.0);
  vec4 c = texelFetch(tIds, ivec2(p), 0);
  return floor(c.r * 255.0 + 0.5) + 256.0 * floor(c.g * 255.0 + 0.5);
}
float idAt(vec2 uv) { return idAtTexel(floor(uv * uIdSize)); }
vec4 paletteAt(float id) {
  return texelFetch(tPalette, ivec2(int(mod(id, 512.0)), int(id / 512.0)), 0);
}
float admAtTexel(vec2 p) {
  if (uAdmReady < 0.5) return 0.0;
  p.x = mod(p.x, uIdSize.x);
  p.y = clamp(p.y, 0.0, uIdSize.y - 1.0);
  vec4 c = texelFetch(tAdm, ivec2(p), 0);
  return floor(c.r * 255.0 + 0.5) + 256.0 * floor(c.g * 255.0 + 0.5);
}
float admAt(vec2 uv) { return admAtTexel(floor(uv * uIdSize)); }
vec4 admPaletteAt(float id) {
  return texelFetch(tAdmPalette, ivec2(int(mod(id, 512.0)), int(id / 512.0)), 0);
}
float selAt(float id, float adm) {
  float c = texelFetch(tSel, ivec2(int(mod(id, 512.0)), 0), 0).r;
  float a = uAdmReady > 0.5 ? texelFetch(tAdmSel, ivec2(int(mod(adm, 512.0)), int(adm / 512.0)), 0).r : 0.0;
  return max(c, a);
}
float selAtUv(vec2 uv) { return selAt(idAt(uv), admAt(uv)); }
// CP26.1: 1 where a highlighted subdivision stands in for an approximate area (Bordeaux shown as Gironde).
float approxAt(float adm) {
  return uAdmReady > 0.5 ? texelFetch(tAdmSel, ivec2(int(mod(adm, 512.0)), int(adm / 512.0)), 0).g : 0.0;
}

void main() {
  vec3 nrm = texture(tNormal, vUv).rgb;
  float height = texture(tElev, vUv).r;
  // The land mask, sharpened around its midpoint: smooth coastlines at any zoom, never texel blocks.
  float landRaw = texture(tLand, vUv).r;
  float landAa = clamp(fwidth(landRaw) * 0.75, 0.02, 0.5);
  float land = smoothstep(0.5 - landAa, 0.5 + landAa, landRaw);

  // Surface normal from the relief texture, in view space.
  vec2 nxy = (nrm.rg * 2.0 - 1.0) * uRelief * mix(0.35, 1.0, land);
  float nz = sqrt(max(0.0, 1.0 - dot(nxy, nxy)));
  vec3 N = normalize(vEast * nxy.x + vNorth * nxy.y + normalize(vN) * nz);

  // Sandstone land, paler and cooler with height; teal sea, darker with depth.
  float elev = height * land;
  vec3 landCol = mix(uLandLow, uLandHigh, smoothstep(0.12, 0.6, elev));
  landCol = mix(landCol, uPeak, smoothstep(0.66, 0.92, elev));
  float depth = height * (1.0 - land);
  vec3 seaCol = mix(uSeaShallow, uSeaDeep, smoothstep(0.02, 0.45, depth));

  // Land stands slightly proud of the sea: where land lies towards the light, the sea beside it falls
  // into a soft shadow (three taps of the land mask along the light's direction on the surface).
  vec3 Lv = normalize(uLightDir);
  vec2 toLight = vec2(dot(Lv, normalize(vEast)), dot(Lv, normalize(vNorth)));
  float tl = length(toLight);
  float shade = 0.0;
  if (tl > 0.05) {
    vec2 st = (toLight / tl) * uShadowTexel;
    shade = max(max(texture(tLand, vUv + st).r * 1.0, texture(tLand, vUv + st * 2.2).r * 0.7), texture(tLand, vUv + st * 3.6).r * 0.45);
  }
  seaCol *= 1.0 - 0.32 * shade * (1.0 - land);
  vec3 base = mix(seaCol, landCol, land);

  // Completed countries: four exact taps half a texel apart give a smooth, anti-aliased edge that follows
  // the country's real boundary; the tint keeps the land's own light-and-dark variation.
  // Bilinear over the four nearest id texels, then sharpened: boundaries come out as smooth lines (not
  // texel steps) that follow the country's real shape.
  vec2 pt = vUv * uIdSize - 0.5;
  vec2 b0 = floor(pt);
  vec2 fr = pt - b0;
  float id0 = idAtTexel(b0);
  float id1 = idAtTexel(b0 + vec2(1.0, 0.0));
  float id2 = idAtTexel(b0 + vec2(0.0, 1.0));
  float id3 = idAtTexel(b0 + vec2(1.0, 1.0));
  vec4 k = vec4((1.0 - fr.x) * (1.0 - fr.y), fr.x * (1.0 - fr.y), (1.0 - fr.x) * fr.y, fr.x * fr.y);
  vec4 p0 = paletteAt(id0), p1 = paletteAt(id1), p2 = paletteAt(id2), p3 = paletteAt(id3);
  // CP26: a highlighted subdivision (Tuscany) tints exactly its own pixels; a country or a multi-country
  // region tints whole countries. A texel tinted by both counts once (the larger weight), never twice.
  float a0 = admAtTexel(b0), a1 = admAtTexel(b0 + vec2(1.0, 0.0)), a2 = admAtTexel(b0 + vec2(0.0, 1.0)), a3 = admAtTexel(b0 + vec2(1.0, 1.0));
  vec4 q0 = admPaletteAt(a0), q1 = admPaletteAt(a1), q2 = admPaletteAt(a2), q3 = admPaletteAt(a3);
  if (uAdmReady < 0.5) { q0 = vec4(0.0); q1 = vec4(0.0); q2 = vec4(0.0); q3 = vec4(0.0); }
  // Approximate areas are hatched, so the globe itself shows the shading is not the region's own boundary.
  // Only where the subdivision's tint is the one shown (a completed country over it is exact).
  vec4 ap = vec4(
    p0.a >= q0.a ? 0.0 : approxAt(a0), p1.a >= q1.a ? 0.0 : approxAt(a1),
    p2.a >= q2.a ? 0.0 : approxAt(a2), p3.a >= q3.a ? 0.0 : approxAt(a3));
  float approx = dot(k, ap);
  p0 = p0.a >= q0.a ? p0 : q0; p1 = p1.a >= q1.a ? p1 : q1; p2 = p2.a >= q2.a ? p2 : q2; p3 = p3.a >= q3.a ? p3 : q3;
  float wRaw = dot(k, vec4(p0.a, p1.a, p2.a, p3.a));
  vec3 tint = wRaw > 0.0 ? (p0.rgb * p0.a * k.x + p1.rgb * p1.a * k.y + p2.rgb * p2.a * k.z + p3.rgb * p3.a * k.w) / wRaw : vec3(0.0);
  float aa = clamp(fwidth(pt.x) * 0.5, 0.02, 0.5);
  float w = smoothstep(0.5 - aa, 0.5 + aa, wRaw);
  float landLum = dot(landCol, vec3(0.299, 0.587, 0.114));
  vec3 tinted = mix(tint * (0.8 + 0.6 * (landLum - 0.8)) * 1.1, landCol, 0.12);
  tinted = mix(tinted, tinted + 0.10, smoothstep(0.55, 0.95, elev));
  float hatch = step(0.5, fract((gl_FragCoord.x + gl_FragCoord.y) / 12.0));
  base = mix(base, tinted, w * land * uHighlight * (1.0 - 0.6 * approx * hatch));

  // Selection: a gentle lift inside and a fine ink outline at its edge - unlike the completed tint.
  float sRaw = dot(k, vec4(selAt(id0, a0), selAt(id1, a1), selAt(id2, a2), selAt(id3, a3)));
  float s = smoothstep(0.5 - aa, 0.5 + aa, sRaw);
  if (uAnySelected > 0.0) {
    vec2 o = 1.5 / uIdSize;
    float ring = 0.0;
    ring += step(0.5, selAtUv(vUv + vec2(o.x, 0.0)));
    ring += step(0.5, selAtUv(vUv - vec2(o.x, 0.0)));
    ring += step(0.5, selAtUv(vUv + vec2(0.0, o.y)));
    ring += step(0.5, selAtUv(vUv - vec2(0.0, o.y)));
    // A fine line where the smoothed selection crosses its midpoint.
    float edge = 1.0 - smoothstep(0.0, aa * 2.0 + 0.08, abs(sRaw - 0.5));
    edge *= step(0.5, ring) * step(ring, 3.5) + step(0.01, sRaw) * step(sRaw, 0.99);
    edge = clamp(edge, 0.0, 1.0);
    base = mix(base, base * 1.07 + 0.035, s * land * uSelectionTime);
    base = mix(base, uInk, edge * land * 0.75 * uSelectionTime);
  }

  // Matte studio lighting: soft key light from the upper left, sky/ground fill, baked occlusion.
  vec3 L = normalize(uLightDir);
  float ao = mix(1.0, nrm.b, 0.9);
  float diff = max(dot(N, L), 0.0);
  float wrap = max((dot(N, L) + 0.35) / 1.35, 0.0);
  vec3 ambient = mix(uGround, uSky, N.y * 0.5 + 0.5);
  // Shadowed land takes on the cool, teal-grey fill of the room; the lit side stays warm ivory.
  vec3 fill = ambient * mix(0.5, 0.72, 1.0 - land);
  vec3 col = base * (fill * ao + uKey * 0.9 * mix(wrap, diff, 0.85) * mix(0.5, 1.0, ao));

  // The globe's own form: the limb falls away softly, as on a matte object.
  vec3 V = normalize(vView);
  float facing = max(dot(normalize(vN), V), 0.0);
  col *= mix(0.74, 1.0, smoothstep(0.0, 0.6, facing));
  fragColor = vec4(col, 1.0);
}
`;

export const LINE_VERTEX = /* glsl */ `
void main() { gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }
`;
export const LINE_FRAGMENT = /* glsl */ `
precision highp float;
uniform vec3 uColor;
uniform float uOpacity;
out vec4 fragColor;
void main() { fragColor = vec4(uColor, uOpacity); }
`;

/** Small marker for countries too small to see at globe scale (only when highlighted or selected). */
export const MARKER_VERTEX = /* glsl */ `
in vec3 color;
in float selected;
uniform float uSize;
out vec3 vColor;
out float vSelected;
out float vFacing;
void main() {
  vColor = color;
  vSelected = selected;
  vec4 mv = modelViewMatrix * vec4(position, 1.0);
  vFacing = dot(normalize(normalMatrix * normalize(position)), normalize(-mv.xyz));
  gl_PointSize = uSize * (selected > 0.5 ? 1.5 : 1.0);
  gl_Position = projectionMatrix * mv;
}
`;
export const MARKER_FRAGMENT = /* glsl */ `
precision highp float;
in vec3 vColor;
in float vSelected;
in float vFacing;
uniform vec3 uInk;
out vec4 fragColor;
void main() {
  if (vFacing < 0.12) discard;
  float d = length(gl_PointCoord - 0.5) * 2.0;
  if (d > 1.0) discard;
  float a = 1.0 - smoothstep(0.8, 1.0, d);
  vec3 c = mix(vColor, uInk, smoothstep(0.55, 0.7, d));
  fragColor = vec4(c, a * smoothstep(0.05, 0.25, vFacing));
}
`;
