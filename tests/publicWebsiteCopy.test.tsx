/**
 * Public website copy and metadata (CP16/CP19 follow-up, 29 Dec 2026).
 *
 * Afiyeat is positioned as a general lifestyle app: concise copy, the CP16 green/paper palette and Host
 * Grotesk, every preset represented. Public pages and metadata must not fall back to the old food-only
 * marketing ("restaurant tracker", "food journey", "foodlover123"...), the old food illustration used as
 * the link-preview image, or decorative gradients.
 */
import { readFileSync, statSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { ALL_PRESETS, presetsForHomepage } from '@/lib/listPresets';

const read = (p: string) => readFileSync(p, 'utf8');
const PUBLIC_SOURCES = ['index.html', 'public/llms.txt', 'public/sitemap.xml', 'src/pages/Index.tsx', 'src/pages/Auth.tsx'];
const FOOD_MARKETING =
  /restaurant tracker|recipe sharing|food journey|food ?lover|foodie|food spots|where to eat|dining out|hungry|culinary|Your food journey|Track (your favorite )?restaurants|bon app[eé]tit/i;

describe('public website copy', () => {
  it.each(PUBLIC_SOURCES)('%s has no food-only marketing language', (file) => {
    expect(read(file)).not.toMatch(FOOD_MARKETING);
  });

  it('metadata leads with lifestyle positioning, not restaurants', () => {
    const html = read('index.html');
    const desc = html.match(/<meta name="description" content="([^"]+)"/)?.[1] ?? '';
    expect(desc).toMatch(/^Discover new favorites and keep track of what you love/);
    expect(desc).not.toMatch(/restaurant/i);
    for (const tag of ['og:description', 'twitter:description']) {
      expect(html).toContain(`${tag}" content="${desc}"`);
    }
    expect(read('src/pages/Index.tsx')).toContain(`description="${desc}"`);
    expect(html).toMatch(/"applicationCategory": "LifestyleApplication"/);
  });

  it('the link-preview image is the self-hosted 1200x630 card, not the old illustration', () => {
    const html = read('index.html');
    expect(html).not.toMatch(/social-images\/|afiyet_olsun\.webp/);
    expect(html).toContain('<meta property="og:image" content="https://afiyeat.com/og-image.png" />');
    expect(html).toContain('<meta name="twitter:image" content="https://afiyeat.com/og-image.png" />');
    expect(html).toContain('<meta property="og:image:width" content="1200" />');
    expect(html).toContain('<meta property="og:image:height" content="630" />');
    const png = readFileSync('public/og-image.png');
    expect(png.subarray(1, 4).toString()).toBe('PNG');
    expect(png.readUInt32BE(16)).toBe(1200);
    expect(png.readUInt32BE(20)).toBe(630);
    expect(statSync('public/og-image.png').size).toBeLessThan(400_000);
  });

  it('sign-in is two tabs, plain background, neutral copy', () => {
    const auth = read('src/pages/Auth.tsx');
    expect(auth).not.toMatch(/value="about"/);
    expect(auth).toMatch(/grid w-full grid-cols-2/);
    expect(auth).not.toMatch(/bg-gradient-/);
    expect(auth).toContain('Discover new favorites. Keep track of what you love.');
  });

  it('the homepage keeps every preset and the approved headline', () => {
    const index = read('src/pages/Index.tsx');
    expect(index).toContain('Make more out of your everyday life.');
    expect(index).toMatch(/HOME_PRESETS\.map/);
    expect(index).not.toMatch(/bg-gradient-|Download on the App Store|apps\.apple\.com/);
  });

  it('the homepage lists every preset exactly once, not leading with food and drink', () => {
    const order = presetsForHomepage().map((p) => p.key);
    expect([...order].sort()).toEqual(ALL_PRESETS.map((p) => p.key).sort());
    const food = new Set(['restaurants', 'drinks', 'coffee_beans', 'coffee_shops', 'wines', 'beers', 'bars_nightlife']);
    // First desktop row (7 tiles): at most two food or drink presets. First two phone rows (4 tiles): none.
    expect(order.slice(0, 7).filter((k) => food.has(k)).length).toBeLessThanOrEqual(2);
    expect(order.slice(0, 4).filter((k) => food.has(k))).toEqual([]);
    // Tastings come last.
    expect(order.slice(-4).every((k) => ALL_PRESETS.find((p) => p.key === k)!.layout === 'tasting')).toBe(true);
  });
});
