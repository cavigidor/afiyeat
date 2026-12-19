import { useEffect, useMemo, useState } from 'react';

export function useListSelection<T extends { id: string }>({
  scope, available, active, all,
}: { scope: string; available: boolean; active: T[]; all: T[] }) {
  const [selecting, setSelecting] = useState(false);
  const [state, setState] = useState<{ scope: string; allStatuses: boolean; ids: Set<string> }>({
    scope, allStatuses: false, ids: new Set(),
  });
  const enabled = selecting && available;
  const allStatuses = enabled && state.scope === scope && state.allStatuses;
  const visible = allStatuses ? all : active;
  const visibleIds = useMemo(() => new Set(visible.map(({ id }) => id)), [visible]);
  const selected = enabled && state.scope === scope ? visible.filter(({ id }) => state.ids.has(id)) : [];
  const ids = new Set(selected.map(({ id }) => id));

  useEffect(() => {
    if (!available) setSelecting(false);
    // Permanently drop items that leave the scope, even if they return on a subsequent refresh.
    setState((current) => {
      if (current.scope !== scope || (!available && (current.ids.size || current.allStatuses))) {
        return { scope, allStatuses: false, ids: new Set() };
      }
      if ([...current.ids].every((id) => visibleIds.has(id))) return current;
      return { ...current, ids: new Set([...current.ids].filter((id) => visibleIds.has(id))) };
    });
  }, [available, scope, visibleIds]);

  const reset = (next = false) => {
    setSelecting(next);
    setState({ scope, allStatuses: false, ids: new Set() });
  };
  return {
    enabled, allStatuses, visible, selected, ids,
    start: () => reset(true), stop: () => reset(),
    /** CP27 (list menu "Export to Google Maps"): select every item that matches the filters, in all statuses. */
    startWithAll: () => { setSelecting(true); setState({ scope, allStatuses: true, ids: new Set(all.map(({ id }) => id)) }); },
    setAllStatuses: (allStatuses: boolean) => setState({ scope, allStatuses, ids: new Set() }),
    selectAll: () => setState({ scope, allStatuses, ids: new Set(visibleIds) }),
    deselectAll: () => setState({ scope, allStatuses, ids: new Set() }),
    toggle: (id: string) => {
      if (!visibleIds.has(id)) return;
      setState((current) => {
        const next = new Set(current.scope === scope ? current.ids : []);
        if (next.has(id)) next.delete(id); else next.add(id);
        return { scope, allStatuses, ids: next };
      });
    },
  };
}
