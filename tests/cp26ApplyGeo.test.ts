/**
 * CP26 correction: a place accepted through Quick Save or an import never overwrites anything. The write is
 * an insert (no row yet) or an update guarded by the row's updated_at (which the existing triggers bump on
 * every save), so a value the person saves meanwhile - in this field or any other - wins, and a field hidden
 * while writing gets the value taken back. Run against an in-memory stand-in for the database's behaviour
 * (primary keys, the updated_at trigger, PostgREST filters).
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

import { applyGeo } from '@/lib/geo/applyGeo';

const U = 'u1';
const item = { kind: 'item' as const, listId: 'L1', itemId: 'I1', key: 'c_region' };
const restaurant = { kind: 'restaurant' as const, restaurantId: 'R1' };
const valuesOf = (id: string) => h.tables.custom_list_item_owner_values?.find((r) => r.item_id === id)?.values ?? null;
const settings = (fields: Row[]) => [{ list_id: 'L1', fields, updated_at: stamp() }];
const REGION = { key: 'c_region', label: 'Region', type: 'text' };
const PRODUCER = { key: 'c_producer', label: 'Producer', type: 'text' };

beforeEach(() => {
  h.tables = {};
  h.clock = 0;
  h.beforeWrite = null;
  h.afterWrite = null;
  h.tables.custom_list_owner_settings = settings([REGION, PRODUCER]);
});

describe('list items', () => {
  it('fills an empty field, keeping the other details', async () => {
    h.tables.custom_list_item_owner_values = [{ item_id: 'I1', list_id: 'L1', user_id: U, values: { c_producer: 'Antinori' }, updated_at: stamp() }];
    expect(await applyGeo(U, item, 'Tuscany, Italy')).toBe(true);
    expect(valuesOf('I1')).toEqual({ c_producer: 'Antinori', c_region: 'Tuscany, Italy' });
  });

  it('creates the details when there were none', async () => {
    expect(await applyGeo(U, item, 'Tuscany, Italy')).toBe(true);
    expect(valuesOf('I1')).toEqual({ c_region: 'Tuscany, Italy' });
  });

  it('never replaces a value', async () => {
    h.tables.custom_list_item_owner_values = [{ item_id: 'I1', list_id: 'L1', user_id: U, values: { c_region: 'Bolgheri, Italy' }, updated_at: stamp() }];
    expect(await applyGeo(U, item, 'Tuscany, Italy')).toBe(false);
    expect(valuesOf('I1')).toEqual({ c_region: 'Bolgheri, Italy' });
  });

  it('the person enters a place at the same moment (no details yet): theirs wins', async () => {
    h.beforeWrite = () => { h.tables.custom_list_item_owner_values = [{ item_id: 'I1', list_id: 'L1', user_id: U, values: { c_region: 'Maremma, Italy' }, updated_at: stamp() }]; };
    expect(await applyGeo(U, item, 'Tuscany, Italy')).toBe(false);
    expect(valuesOf('I1')).toEqual({ c_region: 'Maremma, Italy' });
  });

  it('the person enters a place at the same moment (details exist): theirs wins', async () => {
    h.tables.custom_list_item_owner_values = [{ item_id: 'I1', list_id: 'L1', user_id: U, values: { c_producer: 'Antinori' }, updated_at: stamp() }];
    h.beforeWrite = () => { Object.assign(h.tables.custom_list_item_owner_values[0], { values: { c_producer: 'Antinori', c_region: 'Maremma, Italy' }, updated_at: stamp() }); };
    expect(await applyGeo(U, item, 'Tuscany, Italy')).toBe(false);
    expect(valuesOf('I1')).toEqual({ c_producer: 'Antinori', c_region: 'Maremma, Italy' });
  });

  it('the person edits another detail at the same moment: their edit is kept, the suggestion skipped', async () => {
    h.tables.custom_list_item_owner_values = [{ item_id: 'I1', list_id: 'L1', user_id: U, values: { c_producer: 'Antinori' }, updated_at: stamp() }];
    h.beforeWrite = () => { Object.assign(h.tables.custom_list_item_owner_values[0], { values: { c_producer: 'Tenuta San Guido' }, updated_at: stamp() }); };
    expect(await applyGeo(U, item, 'Tuscany, Italy')).toBe(false);
    expect(valuesOf('I1')).toEqual({ c_producer: 'Tenuta San Guido' });
  });

  it('a hidden or missing field is never written', async () => {
    h.tables.custom_list_owner_settings = settings([{ ...REGION, hidden: true }, PRODUCER]);
    expect(await applyGeo(U, item, 'Tuscany, Italy')).toBe(false);
    h.tables.custom_list_owner_settings = settings([PRODUCER]);
    expect(await applyGeo(U, item, 'Tuscany, Italy')).toBe(false);
    expect(valuesOf('I1')).toBeNull();
  });

  it('the field is hidden while writing: the value is taken back', async () => {
    h.tables.custom_list_item_owner_values = [{ item_id: 'I1', list_id: 'L1', user_id: U, values: { c_producer: 'Antinori' }, updated_at: stamp() }];
    h.afterWrite = () => { h.tables.custom_list_owner_settings = settings([{ ...REGION, hidden: true }, PRODUCER]); };
    expect(await applyGeo(U, item, 'Tuscany, Italy')).toBe(false);
    expect(valuesOf('I1')).toEqual({ c_producer: 'Antinori' });
    // With no other details, the row the write created is removed again.
    h.tables.custom_list_owner_settings = settings([REGION, PRODUCER]);
    h.afterWrite = () => { h.tables.custom_list_owner_settings = settings([{ ...REGION, hidden: true }, PRODUCER]); };
    expect(await applyGeo(U, { ...item, itemId: 'I2' }, 'Tuscany, Italy')).toBe(false);
    expect(valuesOf('I2')).toBeNull();
  });

  it('the field is hidden while writing and the person saves again right after: their save stays', async () => {
    h.tables.custom_list_item_owner_values = [{ item_id: 'I1', list_id: 'L1', user_id: U, values: {}, updated_at: stamp() }];
    h.afterWrite = () => {
      h.tables.custom_list_owner_settings = settings([{ ...REGION, hidden: true }, PRODUCER]);
      Object.assign(h.tables.custom_list_item_owner_values[0], { values: { c_region: 'Tuscany, Italy', c_producer: 'Mine' }, updated_at: stamp() });
    };
    expect(await applyGeo(U, item, 'Tuscany, Italy')).toBe(false);
    expect(valuesOf('I1')).toEqual({ c_region: 'Tuscany, Italy', c_producer: 'Mine' });
  });
});

describe('My Restaurants cuisine', () => {
  const cuisine = () => h.tables.restaurant_owner_values?.find((r) => r.restaurant_id === 'R1')?.values ?? null;
  it('fills an empty cuisine; never replaces one, including one entered at the same moment', async () => {
    expect(await applyGeo(U, restaurant, 'Türkiye')).toBe(true);
    expect(cuisine()).toEqual({ c_cuisine: 'Türkiye' });
    expect(await applyGeo(U, restaurant, 'Lebanon')).toBe(false);
    expect(cuisine()).toEqual({ c_cuisine: 'Türkiye' });

    h.tables.restaurant_owner_values = [];
    h.beforeWrite = () => { h.tables.restaurant_owner_values = [{ restaurant_id: 'R1', user_id: U, values: { c_cuisine: 'Greek' }, updated_at: stamp() }]; };
    expect(await applyGeo(U, restaurant, 'Türkiye')).toBe(false);
    expect(cuisine()).toEqual({ c_cuisine: 'Greek' });

    h.tables.restaurant_owner_values = [{ restaurant_id: 'R1', user_id: U, values: {}, updated_at: stamp() }];
    h.beforeWrite = () => { Object.assign(h.tables.restaurant_owner_values[0], { values: { c_cuisine: 'Greek' }, updated_at: stamp() }); };
    expect(await applyGeo(U, restaurant, 'Türkiye')).toBe(false);
    expect(cuisine()).toEqual({ c_cuisine: 'Greek' });
  });
});
