import { useEffect, useMemo, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { PERMISSION_GATE } from '@/lib/queryClient';
import { useQuery } from '@/lib/screenQuery';
import { Bookmark, BookmarkPlus, Plus, Star } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { RowsSkeleton, StaleNotice } from '@/components/loading/LoadStates';
import { useAuth } from '@/contexts/AuthContext';
import { supabase } from '@/integrations/supabase/client';
import { ExploreListCard } from './ExploreListCard';
import { AfiyeatPicksForPreset, useOfficialCollections } from '@/components/picks/OfficialCollections';
import { OFFICIAL_NAME } from '@/lib/officialCollections';
import { fetchCommunityLists, uniqueLists } from '@/lib/communityLists';
import { presetForIcon } from '@/lib/listPresets';
import type { ExploreFilter } from '@/lib/exploreFilters';
import { savedForFilter, type SavedEntry } from '@/lib/mySaved';
import { savedPath } from '@/lib/exploreItems';
import type { QuickSaveItem } from '@/lib/quickSave';

/** How many community lists one search looks through before keeping this preset's. */
const COMMUNITY_SCAN = 100;

interface ListDiscoveryProps {
  filter: ExploreFilter;
  query: string;
  saved: SavedEntry[];
  savedLoading: boolean;
  /** CP20.1: your saved places couldn't be read - say so instead of "you haven't saved any". */
  savedFailed?: boolean;
  onRetrySaved?: () => void;
  /** Save something into a list without leaving Explore (CP4). */
  onQuickSave?: (item: QuickSaveItem) => void;
}

/**
 * Explore for presets that aren't places on a map (Movies, Books, Wines, Concerts...): a searchable list
 * in two clearly separate parts. "Yours" is the viewer's own items in lists of this preset. "Shared on
 * Afiyeat" is lists other people chose to make visible - the server decides what each viewer may see
 * (get_explore_lists: visibility, private accounts, blocks, moderation), and anonymous lists carry no
 * owner at all. There is no outside catalogue behind any of these presets yet, and nothing is invented
 * to fill the space: an empty preset says so and offers to add one.
 */
export function ListDiscovery({ filter, query, saved, savedLoading, savedFailed = false, onRetrySaved, onQuickSave }: ListDiscoveryProps) {
  const { user } = useAuth();
  const navigate = useNavigate();
  const preset = filter.preset!;
  const [term, setTerm] = useState(query.trim());
  useEffect(() => {
    const id = setTimeout(() => setTerm(query.trim()), 300);
    return () => clearTimeout(id);
  }, [query]);

  const mine = useMemo(() => {
    const t = term.toLowerCase();
    return savedForFilter(saved, filter.id).filter((e) => !t || e.name.toLowerCase().includes(t) || e.listName.toLowerCase().includes(t));
  }, [saved, filter.id, term]);

  const community = useQuery({
    // Per viewer (what each person may see differs), and re-checked whenever it's shown: a list made
    // private or withdrawn since must disappear, not linger from an earlier answer.
    queryKey: ['explore-community-lists', user?.id, term],
    queryFn: () => fetchCommunityLists({ mode: 'all', query: term, limit: COMMUNITY_SCAN }),
    enabled: !!user,
    ...PERMISSION_GATE,
  });
  const shared = useMemo(
    () =>
      uniqueLists(community.data?.lists ?? []).filter(
        (l) => presetForIcon(l.list_icon)?.key === preset.key && !(l.user_id && l.user_id === user?.id),
      ),
    [community.data, preset.key, user?.id],
  );

  // Where "Add" goes: the viewer's own list of this kind, or a new one made from this preset.
  const ownLists = useQuery({
    queryKey: ['explore-own-lists', user?.id],
    queryFn: async () => {
      const { data, error } = await supabase.from('custom_lists').select('id, icon').eq('user_id', user!.id).order('created_at', { ascending: false });
      if (error) throw error;
      return data ?? [];
    },
    enabled: !!user,
  });
  const ownListId = (ownLists.data ?? []).find((l) => presetForIcon(l.icon)?.key === preset.key)?.id ?? null;
  const addPath = ownListId ? `/my-lists/${ownListId}` : `/my-lists?create=${preset.key}`;
  const addLabel = `Add ${/^[aeiou]/i.test(preset.itemNoun.one) ? 'an' : 'a'} ${preset.itemNoun.one}`;

  const loading = savedLoading || community.isLoading;
  // Only a genuinely empty answer is "nothing": a failed read on either side never is.
  const nothing = !loading && !savedFailed && !community.isError && mine.length === 0 && shared.length === 0;

  // Nothing to discover for "Interstellar"? Offer to add exactly what was typed.
  const typed = query.trim();
  const exactlyMine = mine.some((e) => e.name.trim().toLowerCase() === typed.toLowerCase());
  const offerAdd = !!onQuickSave && typed.length >= 2 && !exactlyMine;
  const addTyped = () =>
    onQuickSave?.({ name: typed, appleId: null, address: null, latitude: null, longitude: null, category: null, presetKey: preset.key });
  const addTypedButton = offerAdd && (
    <Button variant="outline" className="h-11 w-full justify-start rounded-xl" onClick={addTyped}>
      <Plus className="mr-2 h-4 w-4 text-primary" />
      <span className="truncate">Add “{typed}”</span>
      <span className="ml-auto pl-2 text-xs text-muted-foreground">to {preset.label}</span>
    </Button>
  );

  // CP15: when Afiyeat Picks for this preset are shown above, the empty state mustn't say there's nothing.
  const picks = useOfficialCollections(preset.key);
  const picksShown = !term && (picks.data?.length ?? 0) > 0;

  return (
    <div className="space-y-6 pb-4" data-testid="list-discovery">
      {addTypedButton}
      {/* CP11: official collections for this preset, kept apart from "Yours" and the community. */}
      {!term && <AfiyeatPicksForPreset preset={preset.key} />}
      {nothing ? (
        <div className="rounded-2xl border bg-card px-6 py-10 text-center">
          <div className="text-4xl" aria-hidden>{preset.icon}</div>
          <h2 className="mt-3 text-base font-semibold">
            {term ? `No ${preset.itemNoun.many} match “${term}”` : picksShown ? `Nothing else to explore yet` : `No ${preset.label.toLowerCase()} to explore yet`}
          </h2>
          <p className="mx-auto mt-1 max-w-xs text-sm text-muted-foreground">
            {picksShown
              ? `Start with ${OFFICIAL_NAME} above. ${preset.label} you save, and lists people share, will show up here too.`
              : `${preset.label} you save, and lists people share on Afiyeat, will show up here.`}
          </p>
          {!offerAdd && (
            <Button className="mt-4 rounded-full" onClick={() => navigate(addPath)}>
              <Plus className="mr-1 h-4 w-4" />
              {addLabel}
            </Button>
          )}
        </div>
      ) : (
        <>
          <section aria-label={`Your ${preset.itemNoun.many}`} className="space-y-2">
            <div className="flex items-baseline justify-between gap-2">
              <h2 className="text-base font-semibold">Yours</h2>
              <Link to={addPath} className="text-sm font-medium text-primary">{addLabel}</Link>
            </div>
            {savedLoading ? (
              <RowsSkeleton rows={2} thumb={false} />
            ) : savedFailed ? (
              <StaleNotice message="Couldn’t load your saved places." onRetry={() => onRetrySaved?.()} />
            ) : mine.length === 0 ? (
              <p className="text-sm text-muted-foreground">
                {term ? `None of your ${preset.itemNoun.many} match.` : `You haven't saved any ${preset.itemNoun.many} yet.`}
              </p>
            ) : (
              <ul className="divide-y rounded-2xl border bg-card">
                {mine.slice(0, 50).map((e) => (
                  <li key={e.key} className="flex items-center">
                    <Link to={savedPath(e)} className="flex min-w-0 flex-1 items-center gap-3 px-3.5 py-3 active-press">
                      <Bookmark className="h-4 w-4 shrink-0 fill-primary/20 text-primary" aria-label="Saved by you" />
                      <span className="min-w-0 flex-1">
                        <span className="block truncate font-medium">{e.name}</span>
                        <span className="block truncate text-xs text-muted-foreground">
                          {[e.listName, e.status].filter(Boolean).join(' · ')}
                        </span>
                      </span>
                      {e.rating && (
                        <span className="flex shrink-0 items-center gap-1 text-xs text-muted-foreground" title="Your rating">
                          <Star className="h-3.5 w-3.5 fill-accent text-accent" />
                          {e.rating.value}/{e.rating.outOf}
                        </span>
                      )}
                    </Link>
                    {onQuickSave && (
                      <button
                        type="button"
                        aria-label={`Add ${e.name} to another list`}
                        className="mr-1.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-primary active-press"
                        onClick={() => onQuickSave({ name: e.name, appleId: e.appleId, address: e.address, latitude: e.latitude, longitude: e.longitude, category: null, presetKey: e.presetKey ?? preset.key })}
                      >
                        <BookmarkPlus className="h-5 w-5" />
                      </button>
                    )}
                  </li>
                ))}
              </ul>
            )}
          </section>

          <section aria-label="Shared on Afiyeat" className="space-y-2">
            <div>
              <h2 className="text-base font-semibold">Shared on Afiyeat</h2>
              <p className="text-xs text-muted-foreground">{preset.label} lists people chose to share</p>
            </div>
            {community.isLoading ? (
              <RowsSkeleton rows={2} thumb={false} />
            ) : community.isError ? (
              <div className="flex items-center justify-between gap-3 rounded-xl border bg-card p-3 text-sm">
                <span className="text-muted-foreground">Couldn't load shared lists.</span>
                <Button size="sm" variant="outline" onClick={() => void community.refetch()}>Try again</Button>
              </div>
            ) : shared.length === 0 ? (
              <p className="text-sm text-muted-foreground">No one has shared a {preset.label.toLowerCase()} list{term ? ' that matches' : ''} yet.</p>
            ) : (
              <div className="grid gap-3 sm:grid-cols-2">
                {shared.map((l) => (
                  <ExploreListCard key={l.list_id ?? l.discovery_token ?? l.list_name} list={l} />
                ))}
              </div>
            )}
          </section>
        </>
      )}
    </div>
  );
}
