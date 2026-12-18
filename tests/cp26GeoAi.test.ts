/**
 * CP26.1: AI-assisted suggestions for items that name no place outright. The model's answer becomes a
 * suggestion only with evidence from the item itself, no doubt, an exact catalog place of the right kind -
 * and never over a value the person chose. The function stays off (VITE_GEO_AI unset) and is not deployed.
 */
import { describe, expect, it } from 'vitest';
import admin1 from '@/components/globe/assets/admin1.json';
import { buildCatalog, type Admin1Data } from '@/lib/geo/catalog';
import { judgeAiAnswer } from '@/lib/geo/aiValidate';
import { AI_GEO_ENABLED, aiPayload, aiSuggest } from '@/lib/geo/aiSuggest';
import { suggestPlace } from '@/lib/geo/classify';

const cat = buildCatalog(admin1 as unknown as Admin1Data);
const sure = (place: string, evidence: string) => ({ place, confidence: 'high', evidence, alternatives: [] });
const judge = (field: Parameters<typeof judgeAiAnswer>[1], name: string, answer: Parameters<typeof judgeAiAnswer>[3], details?: Record<string, string>) =>
  judgeAiAnswer(cat, field, { name, details }, answer);

describe('accepts a confident, evidenced, exact answer', () => {
  it.each([
    ['cuisine', 'Pho Saigon Noodle House', sure('Vietnam', 'Pho'), 'Vietnam'],
    ['wine', 'Opus One 2018', sure('Napa Valley, United States', 'Opus One'), 'Napa Valley, United States'],
    ['wine', 'Opus One 2018', sure('Napa Valley, USA', 'Opus One'), 'Napa Valley, United States'],
    ['travel', 'Machu Picchu', sure('Peru', 'Machu Picchu'), 'Peru'],
    ['cuisine', 'Shawarma Spot', sure('Middle East', 'Shawarma'), 'Middle East'],
  ] as const)('%s “%s”', (field, name, answer, label) => {
    const v = judge(field, name, answer);
    expect(v.ok && v.place.label).toBe(label);
  });

  it('helps exactly where the rules found nothing to cite', () => {
    expect(suggestPlace(cat, { preset: 'restaurants', name: 'Pho Saigon Noodle House', values: {} })).toBeNull();
    expect(suggestPlace(cat, { preset: 'restaurants', name: 'Shawarma Spot', values: {} })).toBeNull();
  });

  it('a wine’s estate in the producer field counts as evidence', () => {
    const v = judge('wine', '2016 Grand Vin', sure('Bordeaux, France', 'Château Latour'), { producer: 'Château Latour', wineName: '', vineyard: '' });
    expect(v.ok && v.place.label).toBe('Bordeaux, France');
  });
});

describe('abstains', () => {
  it.each([
    ['not confident', 'cuisine', 'Dumpling House', { place: 'China', confidence: 'low', evidence: 'Dumpling', alternatives: [] }, 'not-confident'],
    ['alternatives were considered', 'cuisine', 'Dumpling House', { ...sure('China', 'Dumpling'), alternatives: ['Japan', 'Nepal'] }, 'alternatives'],
    ['no evidence', 'coffee', 'Hair Bender', { place: 'Ethiopia', confidence: 'high', evidence: '', alternatives: [] }, 'no-evidence'],
    ['evidence not in the item (invented)', 'coffee', 'Hair Bender', sure('Ethiopia', 'Yirgacheffe'), 'evidence-not-in-item'],
    ['a grape is not a place', 'wine', 'Pinot Noir 2020', sure('Burgundy, France', 'Pinot Noir'), 'generic-evidence'],
    ['a product word is not a place', 'coffee', 'Dark Roast Espresso', sure('Brazil', 'Dark Roast Espresso'), 'generic-evidence'],
    ['a venue word is not a place', 'cuisine', 'The Bistro', sure('France', 'Bistro'), 'generic-evidence'],
    ['outside the catalog', 'travel', 'Atlantis Resort', sure('Atlantis', 'Atlantis'), 'not-in-catalog'],
    ['no fuzzy matching', 'wine', 'Opus One', sure('Napa Vally, United States', 'Opus One'), 'not-in-catalog'],
    ['a multi-country region is never where you went', 'travel', 'Fjords cruise', sure('Scandinavia', 'Fjords'), 'wrong-kind'],
    ['a wine region is not a coffee origin', 'coffee', 'Bordeaux Blend Beans', sure('Bordeaux, France', 'Bordeaux'), 'wrong-kind'],
    ['nothing at all', 'wine', 'Red', { place: null, confidence: 'low' }, 'no-answer'],
  ] as const)('%s', (_why, field, name, answer, reason) => {
    expect(judge(field, name, answer)).toEqual({ ok: false, reason });
  });
});

describe('privacy and switches', () => {
  it('sends only the kind and the name (and a wine’s producer, label and vineyard)', () => {
    expect(aiPayload({ preset: 'coffee_beans', name: ' Hair  Bender ', values: { c_roaster: 'Stumptown, Portland', c_notes: 'secret' } }))
      .toEqual({ preset: 'coffee_beans', name: 'Hair Bender' });
    expect(Object.keys(aiPayload({ preset: 'wines', name: 'Grand Vin', values: { c_producer: 'X', c_notes: 'n', c_rating: 5 } })!.details!).sort())
      .toEqual(['producer', 'vineyard', 'wineName']);
    expect(aiPayload({ preset: 'movies', name: 'Up', values: {} })).toBeNull();
  });

  it('is off in this build: nothing is sent and no suggestion comes back', async () => {
    expect(AI_GEO_ENABLED).toBe(false);
    expect(await aiSuggest(cat, { preset: 'restaurants', name: 'Pho Saigon', values: {} })).toBeNull();
  });
});
