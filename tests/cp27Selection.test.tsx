/** CP27: the list menu's "Export to Google Maps" selects every item matching the filters, in all statuses, for review. */
import { act, renderHook } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { useListSelection } from '@/hooks/useListSelection';

const active = [{ id: 'a' }];
const all = [{ id: 'a' }, { id: 'b' }, { id: 'c' }];

describe('startWithAll', () => {
  it('turns selection on with every filtered item, all statuses; each can still be unticked', () => {
    const { result } = renderHook(() => useListSelection({ scope: 's', available: true, active, all }));
    act(() => result.current.startWithAll());
    expect(result.current.enabled).toBe(true);
    expect(result.current.allStatuses).toBe(true);
    expect(result.current.selected.map((i) => i.id)).toEqual(['a', 'b', 'c']);
    act(() => result.current.toggle('b'));
    expect(result.current.selected.map((i) => i.id)).toEqual(['a', 'c']);
    act(() => result.current.deselectAll());
    expect(result.current.selected).toEqual([]);
  });

  it('a filter change (new scope) drops the selection, as before', () => {
    const { result, rerender } = renderHook(({ scope }) => useListSelection({ scope, available: true, active, all }), { initialProps: { scope: 's1' } });
    act(() => result.current.startWithAll());
    rerender({ scope: 's2' });
    expect(result.current.selected).toEqual([]);
  });
});
