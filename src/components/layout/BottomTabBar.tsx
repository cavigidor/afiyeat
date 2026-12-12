import { useEffect } from 'react';
import { Link } from 'react-router-dom';
import { useAuth } from '@/contexts/AuthContext';
import { cn } from '@/lib/utils';
import { hapticTap } from '@/lib/haptics';
import { PRIMARY_TABS } from '@/lib/navigation';
import { usePendingRequests } from '@/lib/followRequests';
import { useActiveTab } from '@/hooks/useActiveTab';
import { useNewDesign } from '@/design/design';

/**
 * Primary navigation on mobile - a fixed iOS-style bottom tab bar:
 * Explore | Lists | Activity | Profile (see lib/navigation.ts). Only
 * shown once signed in (matches Navbar's own nav links, which are also
 * gated on `user`).
 *
 * Toggles a body class so index.css can pad page content clear of this
 * bar's height + the safe-area inset, without every single page needing
 * its own bottom-padding change.
 */
export function BottomTabBar() {
  const { user } = useAuth();
  // Owned screens select their tab; shared sub-screens (search, people,
  // profiles) keep the tab they were opened from - see resolveActiveTab.
  const activeTab = useActiveTab();
  const newDesign = useNewDesign();
  // The one count that's real today: follow requests waiting on you.
  // There's no read/unread state for anything else, so nothing else badges.
  const { data: pendingRequests = [] } = usePendingRequests(user?.id);

  useEffect(() => {
    if (user) {
      document.body.classList.add('has-bottom-tabs');
    } else {
      document.body.classList.remove('has-bottom-tabs');
    }
    return () => {
      document.body.classList.remove('has-bottom-tabs');
    };
  }, [user]);

  if (!user) return null;

  return (
    <nav
      className={cn(
        'md:hidden fixed bottom-0 left-0 right-0 z-50 pb-safe',
        // CP16A proposed design: solid, with a hairline - no frosted glass over scrolling content.
        newDesign ? 'bg-background border-t border-border' : 'bg-card/95 backdrop-blur supports-[backdrop-filter]:bg-card/80 border-t border-border/40',
      )}
      aria-label="Primary"
    >
      <div className="grid grid-cols-4">
        {PRIMARY_TABS.map((tab) => {
          const active = tab.to === activeTab;
          const Icon = tab.icon;
          const badge = tab.to === '/activity' ? pendingRequests.length : 0;
          return (
            <Link
              key={tab.to}
              to={tab.to}
              aria-current={active ? 'page' : undefined}
              aria-label={badge > 0 ? `${tab.label}, ${badge} new` : tab.label}
              onClick={() => {
                if (!active) void hapticTap();
              }}
              className={cn(
                'active-press flex flex-col items-center justify-center gap-0.5 transition-[color,transform] duration-150 ease-out active:opacity-60',
                newDesign ? 'min-h-[52px] py-1.5 text-[0.6875rem] font-medium' : 'py-2 text-[11px]',
                active ? 'text-primary' : 'text-muted-foreground',
              )}
            >
              <span className="relative">
                <Icon className={cn(newDesign ? 'h-6 w-6' : 'h-5 w-5', active && !newDesign && 'fill-primary/10')} strokeWidth={newDesign ? (active ? 2.1 : 1.6) : undefined} />
                {badge > 0 && (
                  <span
                    aria-hidden
                    className="absolute -right-2 -top-1 flex h-4 min-w-4 items-center justify-center rounded-full bg-primary px-1 text-[10px] font-semibold leading-none text-primary-foreground"
                  >
                    {badge > 9 ? '9+' : badge}
                  </span>
                )}
              </span>
              <span className={cn(active && 'font-medium')}>{tab.label}</span>
            </Link>
          );
        })}
      </div>
    </nav>
  );
}
