import { expect, it, vi } from 'vitest';
import { movePersonalItem } from '@/lib/movePersonalItem';

const query = vi.hoisted(() => ({
  update: vi.fn(), eq: vi.fn(),
  select: vi.fn(), maybeSingle: vi.fn(),
}));
vi.mock('@/integrations/supabase/client', () => ({ supabase: { from: () => query } }));

const row = { id: 'a', status_id: 'done' };
it.each([
  [null, null, false],
  [{ ...row, id: 'b' }, null, false],
  [{ ...row, status_id: 'want' }, null, false],
  [row, new Error(), false],
  [row, null, true],
] as const)('requires confirmation of the requested status and record (%#)', async (data, error, confirmed) => {
  query.update.mockReturnThis();
  query.eq.mockReturnThis();
  query.select.mockReturnThis();
  query.maybeSingle.mockResolvedValueOnce({ data, error });
  expect(await movePersonalItem({ id: 'a', list_id: 'mine' }, 'done')).toBe(confirmed);
  expect(query.eq).toHaveBeenCalledWith('list_id', 'mine');
  expect(query.eq).toHaveBeenCalledWith('id', 'a');
  expect(query.select).toHaveBeenCalledWith('id,status_id');
});
