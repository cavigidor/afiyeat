import { useEffect, useLayoutEffect, useRef, useState, type ComponentType } from 'react';
import { ScreenVisibleContext } from '@/lib/screenQuery';
import { useScreenTransition } from '@/lib/motion/useScreenTransition';
import { useLocation } from 'react-router-dom';
import MyLists from '@/pages/MyLists';
import Friends from '@/pages/Friends';
import Explore from '@/pages/Explore';
import Activity from '@/pages/Activity';

// The bottom-tab destinations (see lib/navigation.ts), plus Friends, which
// is no longer a tab but is reached from Activity ("Find people") and from
// shared-list links, and keeps its search/selected-friend state between
// visits. These are exactly the routes App.tsx renders as `element={null}`
// - this component is what actually renders their content, as siblings
// kept mounted in the DOM rather than as normal <Route> elements that get
// torn down and rebuilt on every switch. You (/profile) is a normal route:
// it holds an edit form that should start fresh each visit.
const TAB_PAGES: Record<string, ComponentType> = {
  '/explore': Explore,
  '/my-lists': MyLists,
  '/activity': Activity,
  '/friends': Friends,
};
const TAB_PATHS = Object.keys(TAB_PAGES);

/**
 * Renders each bottom-tab page into its own always-mounted div, toggling
 * visibility with `display` instead of mounting/unmounting on navigation.
 * This is what makes tab switching feel instant rather than like loading a
 * new page: each tab keeps its own component state, scroll position, open
 * filters, in-flight/cached queries, etc. exactly as the user left them.
 *
 * A tab is only added to the DOM the first time the user actually visits
 * it (not all of them eagerly on app load) - so first paint and initial data
 * fetching stay limited to whichever tab the user actually opens.
 */
export function PersistentTabs() {
  const location = useLocation();
  const activePath = TAB_PATHS.includes(location.pathname) ? location.pathname : null;
  const [visited, setVisited] = useState<Set<string>>(
    () => new Set(activePath ? [activePath] : []),
  );
  const scrollPositions = useRef<Record<string, number>>({});

  useEffect(() => {
    if (activePath && !visited.has(activePath)) {
      setVisited((prev) => new Set(prev).add(activePath));
    }
  }, [activePath, visited]);

  // Save the scroll position of the tab being left, then restore whatever
  // was saved for the tab being entered (0 the first time). Content height
  // of a freshly-shown tab can still be settling (images, async data), so
  // restoring on the next animation frame - rather than synchronously -
  // gives layout a beat to catch up before we scroll into it.
  // CP20.1: record the visible tab's position as it scrolls. Reading it at the moment of switching was
  // too late - hiding the tab has already shortened the page, so the browser had clamped it (often to 0).
  useLayoutEffect(() => {
    if (!activePath) return;
    const path = activePath;
    const onScroll = () => { scrollPositions.current[path] = window.scrollY; };
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => window.removeEventListener('scroll', onScroll);
  }, [activePath]);

  useEffect(() => {

    if (!activePath) return;

    const targetY = scrollPositions.current[activePath] ?? 0;
    const raf = requestAnimationFrame(() => {
      window.scrollTo(0, targetY);
      // Maps (and some other canvas-based widgets used across these
      // tabs) can end up with a stale canvas size if it was last measured
      // while its container was hidden (display:none reports a 0x0 box).
      // A resize event is the standard nudge for it - and any other
      // ResizeObserver/listener-based widget - to re-measure now that the
      // tab is visible again.
      window.dispatchEvent(new Event('resize'));
    });
    return () => cancelAnimationFrame(raf);
  }, [activePath]);

  // CP23: the tab being shown enters the way the navigation went (a brief fade between tabs; from the
  // left when coming back from a deeper screen). No remount and no extra requests: same panel, same state.
  const activePanel = useScreenTransition('tab', activePath);

  // The tab being opened is shown in this very render (not one render later, when `visited` catches up),
  // so it appears - and can enter - at once.
  const shown = activePath && !visited.has(activePath) ? new Set([...visited, activePath]) : visited;
  if (shown.size === 0) return null;

  return (
    <>
      {Array.from(shown).map((path) => {
        const Page = TAB_PAGES[path];
        return (
          <div key={path} ref={path === activePath ? activePanel : undefined} style={{ display: path === activePath ? 'block' : 'none' }}>
            {/* CP20.1: a hidden tab keeps its state, but its queries stop listening until it's shown again. */}
            <ScreenVisibleContext.Provider value={path === activePath}>
              <Page />
            </ScreenVisibleContext.Provider>
          </div>
        );
      })}
    </>
  );
}
