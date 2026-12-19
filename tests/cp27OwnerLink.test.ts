/**
 * CP27: keeping an imported place's own Google Maps link in a "Google Maps" detail - the list's existing
 * owner-only details (no new table or column), never overwriting anything. Same in-memory stand-in for the
 * database as the CP26 applyGeo tests.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';

type Row = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any
const h = vi.hoisted(() => ({
  tables: {} as Record<string, Row[]>,
  clock: 0,
  /** Runs once, right before the next write reaches the "database": the person's concurrent save. */
  beforeWrite: null as null | (() => void),
  /** Runs right after the next write: e.g. the person hides the field. */
  afterWrite: null as null | (() => void),
  pk: { custom_list_item_owner_values: 'item_id', restaurant_owner_values: 'restaurant_id', custom_list_owner_settings: 'list_id' } as Record<string, string>,
}));
const stamp = () => `2026-12-18T16:00:00.${String(++h.clock).padStart(6, '0')}+00:00`;

vi.mock('@/integrations/supabase/client', () => {
  const from = (table: string) => {
    const rows = () => (h.tables[table] ??= []);
    const filters: [string, unknown][] = [];
    const match = (r: Row) => filters.every(([c, v]) => r[c] === v);
    const pick = (r: Row, cols: string) => Object.fromEntries(cols.split(',').map((c) => [c.trim(), r[c.trim()]]));
    const write = () => { const f = h.beforeWrite; h.beforeWrite = null; f?.(); };
    const after = () => { const f = h.afterWrite; h.afterWrite = null; f?.(); };
    const q = {
      select: (cols: string) => ({
        eq(c: string, v: unknown) { filters.push([c, v]); return this; },
        maybeSingle: async () => ({ data: rows().filter(match).map((r) => pick(r, cols))[0] ?? null, error: null }),
      }),
      insert: (row: Row) => ({
        select: (cols: string) => ({
          maybeSingle: async () => {
            write();
            if (rows().some((r) => r[h.pk[table]] === row[h.pk[table]])) return { data: null, error: { code: '23505', message: 'duplicate key' } };
            const r = { ...row, updated_at: stamp() };
            rows().push(r);
            const data = pick(r, cols);
            after();
            return { data, error: null };
          },
        }),
      }),
      update: (patch: Row) => {
        const b = {
          eq(c: string, v: unknown) { filters.push([c, v]); return b; },
          select: async (cols: string) => {
            write();
            const hit = rows().filter(match);
            for (const r of hit) Object.assign(r, patch, { updated_at: stamp() });
            const data = hit.map((r) => pick(r, cols));
            after();
            return { data, error: null };
          },
          then: (res: (v: unknown) => void) => {
            const hit = rows().filter(match);
            for (const r of hit) Object.assign(r, patch, { updated_at: stamp() });
            res({ data: null, error: null });
          },
        };
        return b;
      },
      delete: () => {
        const b = {
          eq(c: string, v: unknown) { filters.push([c, v]); return b; },
          then: (res: (v: unknown) => void) => { h.tables[table] = rows().filter((r) => !match(r)); res({ data: null, error: null }); },
        };
        return b;
      },
    };
    return q;
  };
  return { supabase: { from } };
});

import { ensureGoogleMapsField, GOOGLE_MAPS_FIELD, writeEmptyOwnerText } from '@/lib/geo/applyGeo';

const U = 'u1';
const target = { kind: 'item' as const, listId: 'L1', itemId: 'I1', key: GOOGLE_MAPS_FIELD.key };
const LINK = 'https://www.google.com/maps/search/?api=1&query=Aba&query_place_id=ChIJN1t_tDeuEmsRUsoyG83frY4';
const valuesOf = (id: string) => h.tables.custom_list_item_owner_values?.find((r) => r.item_id === id)?.values ?? null;
const fieldsOf = () => h.tables.custom_list_owner_settings?.find((r) => r.list_id === 'L1')?.fields ?? null;
const CUISINE = { key: 'c_cuisine', label: 'Cuisine', type: 'text' };

beforeEach(() => {
  h.tables = {}; h.clock = 0; h.beforeWrite = null; h.afterWrite = null;
});

describe('CP27: the "Google Maps" detail that keeps an imported place\'s link', () => {
  it('a list without details gets settings holding only this field (nothing else added or lost)', async () => {
    expect(await ensureGoogleMapsField(U, 'L1')).toBe(true);
    expect(fieldsOf()).toEqual([GOOGLE_MAPS_FIELD]);
    expect(h.tables.custom_list_owner_settings[0].user_id).toBe(U);
  });

  it('existing details: appended after them, nothing renamed, reordered or removed', async () => {
    h.tables.custom_list_owner_settings = [{ list_id: 'L1', fields: [CUISINE], updated_at: stamp() }];
    expect(await ensureGoogleMapsField(U, 'L1')).toBe(true);
    expect(fieldsOf()).toEqual([CUISINE, GOOGLE_MAPS_FIELD]);
    // Again: already there, nothing changes.
    const before = h.tables.custom_list_owner_settings[0].updated_at;
    expect(await ensureGoogleMapsField(U, 'L1')).toBe(true);
    expect(h.tables.custom_list_owner_settings[0].updated_at).toBe(before);
  });

  it('a field the person hid stays hidden: links are then not kept', async () => {
    h.tables.custom_list_owner_settings = [{ list_id: 'L1', fields: [{ ...GOOGLE_MAPS_FIELD, hidden: true }], updated_at: stamp() }];
    expect(await ensureGoogleMapsField(U, 'L1')).toBe(false);
    expect(fieldsOf()).toEqual([{ ...GOOGLE_MAPS_FIELD, hidden: true }]);
  });

  it('settings changed meanwhile: the guarded update writes nothing; the person\'s change wins', async () => {
    h.tables.custom_list_owner_settings = [{ list_id: 'L1', fields: [CUISINE], updated_at: stamp() }];
    h.beforeWrite = () => { const r = h.tables.custom_list_owner_settings[0]; r.fields = [CUISINE, { key: 'c_area', label: 'Area', type: 'text' }]; r.updated_at = stamp(); };
    expect(await ensureGoogleMapsField(U, 'L1')).toBe(false);
    expect(fieldsOf()).toEqual([CUISINE, { key: 'c_area', label: 'Area', type: 'text' }]);
  });

  it('never more than 30 fields', async () => {
    const many = Array.from({ length: 30 }, (_, i) => ({ key: `c_f${i}`, label: `F${i}`, type: 'text' }));
    h.tables.custom_list_owner_settings = [{ list_id: 'L1', fields: many, updated_at: stamp() }];
    expect(await ensureGoogleMapsField(U, 'L1')).toBe(false);
    expect(fieldsOf()).toHaveLength(30);
  });

  it('the link goes only into an empty field: a value already there is never replaced', async () => {
    h.tables.custom_list_owner_settings = [{ list_id: 'L1', fields: [GOOGLE_MAPS_FIELD], updated_at: stamp() }];
    expect(await writeEmptyOwnerText(U, target, LINK)).toBe(true);
    expect(valuesOf('I1')).toEqual({ c_google_maps: LINK });
    expect(await writeEmptyOwnerText(U, target, 'https://www.google.com/maps/search/?api=1&query=Other')).toBe(false);
    expect(valuesOf('I1')).toEqual({ c_google_maps: LINK });
  });

  it('other details on the item are kept; a save meanwhile wins', async () => {
    h.tables.custom_list_owner_settings = [{ list_id: 'L1', fields: [CUISINE, GOOGLE_MAPS_FIELD], updated_at: stamp() }];
    h.tables.custom_list_item_owner_values = [{ item_id: 'I1', list_id: 'L1', user_id: U, values: { c_cuisine: 'Thai' }, updated_at: stamp() }];
    expect(await writeEmptyOwnerText(U, target, LINK)).toBe(true);
    expect(valuesOf('I1')).toEqual({ c_cuisine: 'Thai', c_google_maps: LINK });

    h.tables.custom_list_item_owner_values = [{ item_id: 'I1', list_id: 'L1', user_id: U, values: { c_cuisine: 'Thai' }, updated_at: stamp() }];
    h.beforeWrite = () => { const r = h.tables.custom_list_item_owner_values[0]; r.values = { c_cuisine: 'Lao' }; r.updated_at = stamp(); };
    expect(await writeEmptyOwnerText(U, target, LINK)).toBe(false);
    expect(valuesOf('I1')).toEqual({ c_cuisine: 'Lao' });
  });

  it('field hidden while writing: the link is taken back', async () => {
    h.tables.custom_list_owner_settings = [{ list_id: 'L1', fields: [GOOGLE_MAPS_FIELD], updated_at: stamp() }];
    h.afterWrite = () => { const r = h.tables.custom_list_owner_settings[0]; r.fields = [{ ...GOOGLE_MAPS_FIELD, hidden: true }]; r.updated_at = stamp(); };
    expect(await writeEmptyOwnerText(U, target, LINK)).toBe(false);
    expect(valuesOf('I1')).toBeNull();
  });

  it('no such field: nothing written', async () => {
    h.tables.custom_list_owner_settings = [{ list_id: 'L1', fields: [CUISINE], updated_at: stamp() }];
    expect(await writeEmptyOwnerText(U, target, LINK)).toBe(false);
    expect(valuesOf('I1')).toBeNull();
  });

  it('within the database limits only: a value over 2,000 characters or details over 16 KB are not written', async () => {
    h.tables.custom_list_owner_settings = [{ list_id: 'L1', fields: [CUISINE, GOOGLE_MAPS_FIELD], updated_at: stamp() }];
    expect(await writeEmptyOwnerText(U, target, `https://www.google.com/maps/search/?api=1&query=${'x'.repeat(2000)}`)).toBe(false);
    expect(valuesOf('I1')).toBeNull();
    h.tables.custom_list_item_owner_values = [{ item_id: 'I1', list_id: 'L1', user_id: U, values: { c_cuisine: 'y'.repeat(15_000) }, updated_at: stamp() }];
    expect(await writeEmptyOwnerText(U, target, LINK + 'x'.repeat(1500))).toBe(false);
    expect(valuesOf('I1')).toEqual({ c_cuisine: 'y'.repeat(15_000) });
  });
});

