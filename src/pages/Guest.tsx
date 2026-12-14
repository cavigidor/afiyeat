// CP17: the screens someone without an account can open: find people, a profile, a list.
// Everything here reads the guest_* functions only (src/lib/guest.ts). Signed-in people never get
// these screens - the routes hand them the ordinary ones (see GuestAwareProfile / GuestAwareList).
import { useEffect, useState, type FormEvent } from 'react';
import { Link, useParams, useSearchParams } from 'react-router-dom';
import { useInfiniteQuery, useQuery } from '@tanstack/react-query';
import { ChevronLeft, Search, UserPlus } from 'lucide-react';
import { Navbar } from '@/components/layout/Navbar';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Spinner } from '@/components/ui/spinner';
import { useProposedLoading } from '@/lib/loadingStyle';
import { LoadFailure, RowsSkeleton } from '@/components/loading/LoadStates';
import { AnimalAvatar } from '@/components/shared/AnimalAvatar';
import { ListGlyph } from '@/components/lists/v2/ListGlyph';
import { GuestBrowseBar, GuestFooter, GuestSignInInvite, GuestUnavailable } from '@/components/guest/GuestChrome';
import { useGuestAuthPrompt } from '@/components/guest/GuestAuthPrompt';
import { useGoBack } from '@/hooks/useGoBack';
import { presetByKey } from '@/lib/quickSave';
import {
  fetchGuestList,
  fetchGuestProfile,
  GUEST_HOME,
  GUEST_PAGE_SIZE,
  GuestUnavailableError,
  guestKeys,
  guestSearchQuery,
  personName,
  searchGuestPeople,
  type GuestPerson,
} from '@/lib/guest';

const noRetryWhenUnavailable = (n: number, e: unknown) => !(e instanceof GuestUnavailableError) && n < 2;

function Shell({ children, back }: { children: React.ReactNode; back?: string }) {
  const goBack = useGoBack(back ?? GUEST_HOME);
  return (
    <div className="min-h-screen bg-background">
      <Navbar />
      <main className="container max-w-2xl space-y-4 px-4 pt-4 pb-24 sm:px-6 sm:py-8">
        <Button variant="ghost" size="sm" className="-ml-2 gap-1 px-2" onClick={goBack}>
          <ChevronLeft className="h-5 w-5" />
          Back
        </Button>
        {children}
      </main>
    </div>
  );
}

function PersonRow({ person }: { person: GuestPerson }) {
  return (
    <li>
      <Link to={`/u/${person.user_id}`} className="flex min-h-[60px] items-center gap-3 border-b border-border/70 py-2 active-press">
        <AnimalAvatar emoji={person.avatar_emoji} color={person.avatar_color} className="h-10 w-10 shrink-0" emojiClassName="text-lg" />
        <span className="min-w-0 flex-1">
          <span className="type-item-name block truncate">{personName(person)}</span>
          <span className="type-meta block truncate">@{person.username}</span>
        </span>
      </Link>
    </li>
  );
}

const NotAvailable = ({ what }: { what: string }) => (
  <div className="px-2 py-12 text-center" data-testid="guest-not-available">
    <p className="type-section">This {what} isn’t available without an account</p>
    <p className="type-body mt-1 text-muted-foreground">It may be private, or its owner hasn’t shared it with people who aren’t signed in.</p>
    <GuestBrowseBar className="mx-auto mt-6 max-w-sm text-left" showSearch={false} />
  </div>
);

/** /people?q=: find people who chose to be visible without an account. */
export function GuestPeoplePage() {
  const proposed = useProposedLoading();
  const [params, setParams] = useSearchParams();
  const initial = params.get('q') ?? '';
  const [text, setText] = useState(initial);
  useEffect(() => setText(initial), [initial]);
  const query = guestSearchQuery(initial);
  const results = useInfiniteQuery({
    queryKey: guestKeys.search(query ?? '', GUEST_PAGE_SIZE),
    queryFn: ({ pageParam }) => searchGuestPeople(query!, GUEST_PAGE_SIZE, pageParam),
    initialPageParam: 0,
    getNextPageParam: (last, pages) => (last.length === GUEST_PAGE_SIZE ? pages.length * GUEST_PAGE_SIZE : undefined),
    enabled: !!query,
    staleTime: 30_000,
    retry: noRetryWhenUnavailable,
  });
  const people = results.data?.pages.flat() ?? [];
  const submit = (e: FormEvent) => {
    e.preventDefault();
    setParams(text.trim() ? { q: text.trim() } : {}, { replace: true });
  };

  return (
    <Shell>
      <h1 className="type-page-title">Find people</h1>
      <form role="search" onSubmit={submit} className="relative">
        <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" aria-hidden />
        <Input type="search" autoFocus value={text} onChange={(e) => setText(e.target.value)} placeholder="Name or username" aria-label="Find people" className="pl-9" enterKeyHint="search" />
      </form>
      {!query ? (
        <p className="type-meta px-1">Type at least 2 letters. Only people who share their profile publicly appear here.</p>
      ) : results.isLoading ? (
        (proposed ? <RowsSkeleton rows={4} /> : <div className="flex justify-center py-10"><Spinner className="h-6 w-6 animate-spin text-muted-foreground" /></div>)
      ) : results.error instanceof GuestUnavailableError ? (
        <GuestUnavailable />
      ) : results.isError ? (
        <div className="px-2 py-10 text-center">
          <p className="mb-3 text-muted-foreground">Couldn’t search right now.</p>
          <Button variant="outline" onClick={() => void results.refetch()}>Try again</Button>
        </div>
      ) : people.length === 0 ? (
        <p className="px-2 py-10 text-center text-muted-foreground">No one found.</p>
      ) : (
        <>
          <ul className="border-t border-border/70" data-testid="guest-people">
            {people.map((p) => <PersonRow key={p.user_id} person={p} />)}
          </ul>
          {results.hasNextPage && (
            <Button variant="secondary" className="w-full" disabled={results.isFetchingNextPage} onClick={() => void results.fetchNextPage()}>
              {results.isFetchingNextPage ? 'Loading…' : 'Show more'}
            </Button>
          )}
        </>
      )}
      <GuestBrowseBar showSearch={false} className="pt-2" />
      <GuestFooter />
    </Shell>
  );
}

/** /u/:userId without an account: the name, avatar and the lists the owner chose. */
export function GuestProfilePage() {
  const proposed = useProposedLoading();
  const { userId } = useParams<{ userId: string }>();
  const { ask, prompt } = useGuestAuthPrompt();
  const profile = useInfiniteQuery({
    queryKey: guestKeys.profile(userId ?? '', GUEST_PAGE_SIZE),
    queryFn: ({ pageParam }) => fetchGuestProfile(userId!, GUEST_PAGE_SIZE, pageParam),
    initialPageParam: 0,
    getNextPageParam: (last, pages) => {
      const loaded = pages.reduce((n, p) => n + (p?.lists.length ?? 0), 0);
      return last && last.lists.length === GUEST_PAGE_SIZE && loaded < last.list_count ? loaded : undefined;
    },
    enabled: !!userId,
    staleTime: 30_000,
    retry: noRetryWhenUnavailable,
  });
  const first = profile.data?.pages[0] ?? null;
  const lists = profile.data?.pages.flatMap((p) => p?.lists ?? []) ?? [];

  return (
    <Shell>
      {profile.isLoading ? (
        (proposed ? <RowsSkeleton rows={4} /> : <div className="flex justify-center py-16"><Spinner className="h-6 w-6 animate-spin text-muted-foreground" /></div>)
      ) : profile.error instanceof GuestUnavailableError ? (
        <GuestUnavailable />
      ) : profile.isError ? (
        <div className="px-2 py-12 text-center">
          <p className="mb-3 text-muted-foreground">Couldn’t load this profile.</p>
          <Button variant="outline" onClick={() => void profile.refetch()}>Try again</Button>
        </div>
      ) : !first ? (
        <NotAvailable what="profile" />
      ) : (
        <>
          <header className="flex items-center gap-4">
            <AnimalAvatar emoji={first.avatar_emoji} color={first.avatar_color} className="h-16 w-16 shrink-0" emojiClassName="text-3xl" />
            <div className="min-w-0 flex-1">
              <h1 className="type-title truncate">{personName(first)}</h1>
              <p className="type-meta truncate">@{first.username}</p>
            </div>
            <Button variant="secondary" size="sm" onClick={() => ask({ message: `Create an account to follow ${personName(first)}.`, intent: { kind: 'follow' } })}>
              <UserPlus className="mr-1.5 h-4 w-4" />
              Follow
            </Button>
          </header>
          <section aria-label="Lists" className="space-y-1.5">
            <h2 className="type-label px-1">Lists</h2>
            {lists.length === 0 ? (
              <p className="px-1 py-6 text-muted-foreground">No lists shared yet.</p>
            ) : (
              <ul className="border-t border-border/70" data-testid="guest-lists">
                {lists.map((l) => {
                  const preset = presetByKey(l.preset_key);
                  const noun = l.item_count === 1 ? preset?.itemNoun.one : preset?.itemNoun.many;
                  return (
                    <li key={l.list_id}>
                      <Link to={`/u/${first.user_id}/lists/${l.list_id}`} className="flex min-h-[64px] items-center gap-3 border-b border-border/70 py-2 active-press">
                        <ListGlyph icon={l.icon} color={l.color} />
                        <span className="min-w-0 flex-1">
                          <span className="type-item-name block line-clamp-2 [overflow-wrap:anywhere]">{l.name}</span>
                          <span className="type-meta block truncate">{[`${l.item_count} ${noun ?? 'items'}`, preset?.label].filter(Boolean).join(' · ')}</span>
                        </span>
                      </Link>
                    </li>
                  );
                })}
              </ul>
            )}
            {profile.hasNextPage && (
              <Button variant="secondary" className="w-full" disabled={profile.isFetchingNextPage} onClick={() => void profile.fetchNextPage()}>
                {profile.isFetchingNextPage ? 'Loading…' : 'Show more'}
              </Button>
            )}
          </section>
          <GuestBrowseBar showSearch={false} />
        </>
      )}
      <GuestFooter />
      {prompt}
    </Shell>
  );
}

/**
 * /u/:userId/lists/:listId without an account. A list its owner opened to guests shows here. Any other
 * link (not opened, private, removed, or guest browsing not live yet) invites the visitor to sign in,
 * without saying which (CP17.1: no fallback to the older share preview).
 */
export function GuestListPage() {
  const proposed = useProposedLoading();
  const { userId, listId } = useParams<{ userId: string; listId: string }>();
  const { ask, prompt } = useGuestAuthPrompt();
  const list = useInfiniteQuery({
    queryKey: guestKeys.list(userId ?? '', listId ?? '', GUEST_PAGE_SIZE),
    queryFn: ({ pageParam }) => fetchGuestList(userId!, listId!, GUEST_PAGE_SIZE, pageParam),
    initialPageParam: 0,
    getNextPageParam: (last, pages) => {
      const loaded = pages.reduce((n, p) => n + (p?.items.length ?? 0), 0);
      return last && last.items.length === GUEST_PAGE_SIZE && loaded < last.item_count ? loaded : undefined;
    },
    enabled: !!userId && !!listId,
    staleTime: 30_000,
    retry: noRetryWhenUnavailable,
  });
  const first = list.data?.pages[0] ?? null;
  const items = list.data?.pages.flatMap((p) => p?.items ?? []) ?? [];

  if (list.isLoading) {
    return <Shell>{proposed ? <RowsSkeleton /> : <div className="flex justify-center py-16"><Spinner className="h-6 w-6 animate-spin text-muted-foreground" /></div>}</Shell>;
  }
  // CP20A proposed: when access can't be re-verified (a failed refresh), show the failure, never the
  // guest list that was loaded earlier.
  if (proposed && list.isError && !(list.error instanceof GuestUnavailableError)) {
    return <Shell><LoadFailure what="this list" onRetry={() => void list.refetch()} /><GuestFooter /></Shell>;
  }
  if (!first) return <Shell><GuestSignInInvite what="list" /><GuestFooter /></Shell>;

  const preset = presetByKey(first.preset_key);
  const noun = first.item_count === 1 ? preset?.itemNoun.one : preset?.itemNoun.many;
  return (
    <Shell back={`/u/${first.user_id}`}>
      <header className="space-y-3">
        <div className="flex items-center gap-3">
          <ListGlyph icon={first.icon} color={first.color} size="lg" />
          <div className="min-w-0 flex-1">
            <h1 className="type-title [overflow-wrap:anywhere]">{first.name}</h1>
            <p className="type-meta">{[`${first.item_count} ${noun ?? 'items'}`, preset?.label].filter(Boolean).join(' · ')}</p>
          </div>
        </div>
        <Link to={`/u/${first.owner.user_id}`} className="inline-flex min-h-11 items-center gap-2 active-press">
          <AnimalAvatar emoji={first.owner.avatar_emoji} color={first.owner.avatar_color} className="h-7 w-7 shrink-0" emojiClassName="text-sm" />
          <span className="type-meta">A list by <span className="font-medium text-foreground">{personName(first.owner)}</span></span>
        </Link>
      </header>
      {items.length === 0 ? (
        <p className="px-2 py-10 text-center text-muted-foreground">Nothing here yet.</p>
      ) : (
        <ul className="border-t border-border/70" data-testid="guest-list-items">
          {items.map((item, i) => (
            <li key={`${i}-${item.name}`} className="flex min-h-[56px] items-center gap-3 border-b border-border/70 py-2">
              <span className="min-w-0 flex-1">
                <span className="type-item-name block [overflow-wrap:anywhere]">{item.name}</span>
                {item.categories.length > 0 && <span className="type-meta block truncate">{item.categories.join(' · ')}</span>}
              </span>
            </li>
          ))}
        </ul>
      )}
      {list.hasNextPage && (
        <Button variant="secondary" className="w-full" disabled={list.isFetchingNextPage} onClick={() => void list.fetchNextPage()}>
          {list.isFetchingNextPage ? 'Loading…' : 'Show more'}
        </Button>
      )}
      <Button variant="secondary" className="w-full" onClick={() => ask({ message: 'Create an account to make your own lists.', intent: { kind: 'create_list' } })}>
        Make a list like this
      </Button>
      <GuestBrowseBar showSearch={false} />
      <GuestFooter />
      {prompt}
    </Shell>
  );
}
