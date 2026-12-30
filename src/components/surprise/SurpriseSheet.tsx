import { useSelectionMotion } from '@/lib/motion/selection';
import { useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Dices, RotateCcw } from 'lucide-react';
import { Sheet, SheetContent, SheetDescription, SheetTitle } from '@/components/ui/sheet';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Button } from '@/components/ui/button';
import { Spinner } from '@/components/ui/spinner';
import { ListGlyph } from '@/components/lists/v2/ListGlyph';
import { useAuth } from '@/contexts/AuthContext';
import { useSurpriseRecords } from '@/hooks/useAchievements';
import { cn } from '@/lib/utils';
import {
  ANYTHING, eligibleCopies, listChoices, prefersReducedMotion, pickSurprise, presetChoices, sameScope, scopeCandidates,
  type SurpriseCandidate, type SurpriseScope,
} from '@/lib/surprise';

const SHUFFLE_MS = 650;
const SHUFFLE_STEP_MS = 80;

interface Props {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Opened from a list: only that list, no choice of scope. (custom_lists id, or MY_RESTAURANTS.) */
  listId?: string;
  listName?: string;
}

/**
 * Surprise Me (CP14): choose what you're in the mood for, tap, and get one thing you've saved and still
 * want to do. Reads only your own records (the same read as Achievements); never copies or changes them.
 */
export function SurpriseSheet({ open, onOpenChange, listId, listName }: Props) {
  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent side="bottom" className="flex max-h-[92dvh] flex-col rounded-t-3xl px-4 pt-3 sm:mx-auto sm:max-w-lg" onOpenAutoFocus={(e) => e.preventDefault()}>
        <div className="mx-auto mb-3 h-1.5 w-10 shrink-0 rounded-full bg-muted" aria-hidden />
        {open && <SurpriseBody listId={listId} listName={listName} onClose={() => onOpenChange(false)} />}
      </SheetContent>
    </Sheet>
  );
}

function SurpriseBody({ listId, listName, onClose }: { listId?: string; listName?: string; onClose: () => void }) {
  const typePills = useSelectionMotion<HTMLDivElement>();
  const navigate = useNavigate();
  const { user } = useAuth();
  const uid = user?.id ?? null;
  const { data, isError, isFetching, dataUpdatedAt, refetch } = useSurpriseRecords();
  const fixed = useMemo<SurpriseScope | null>(() => (listId ? { kind: 'list', listId } : null), [listId]);
  const [scope, setScope] = useState<SurpriseScope>(fixed ?? ANYTHING);
  // The pick belongs to the account it was made for: shown only while that account is signed in.
  const [pick, setPick] = useState<{ uid: string | null; key: string } | null>(null);
  const [rolling, setRolling] = useState<string | null>(null);
  const timer = useRef<ReturnType<typeof setInterval> | null>(null);
  const uidRef = useRef(uid);
  uidRef.current = uid;

  const stop = () => { if (timer.current) clearInterval(timer.current); timer.current = null; };
  useEffect(() => stop, []);
  const clear = () => { stop(); setRolling(null); setPick(null); };

  // Fresh means: read for this account since the sheet opened (or since the account changed). Until then,
  // cached records - possibly from before something was deleted or completed - are not used.
  const [since, setSince] = useState(() => Date.now());
  const firstUid = useRef(uid);
  useEffect(() => {
    if (firstUid.current === uid) return;
    firstUid.current = uid;
    clear();
    setSince(Date.now());
    if (uid) void refetch();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [uid]);
  const choose = (s: SurpriseScope) => { clear(); setScope(s); };

  // A failed read is never used, even when older records are still cached.
  const ready = !!uid && !!data && !isError && dataUpdatedAt >= since;
  const copies = useMemo(() => (ready && data ? eligibleCopies(data) : []), [ready, data]);
  const types = useMemo(() => presetChoices(copies), [copies]);
  const lists = useMemo(() => (data && ready && !fixed ? listChoices(data, copies) : []), [data, ready, fixed, copies]);
  const choices = useMemo(() => (data && ready ? scopeCandidates(data, scope, copies) : []), [data, ready, scope, copies]);
  // Read back from the current records: a pick that's since been deleted or completed is gone.
  const resultKey = pick && pick.uid === uid ? pick.key : null;
  const result: SurpriseCandidate | null = choices.find((c) => c.key === resultKey) ?? null;
  const resultRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (result) resultRef.current?.scrollIntoView?.({ block: 'nearest', behavior: prefersReducedMotion() ? 'auto' : 'smooth' });
  }, [result]);

  const surprise = () => {
    const next = pickSurprise(choices, resultKey);
    if (!next) return;
    stop();
    const owner = uid;
    if (prefersReducedMotion() || choices.length === 1) {
      setRolling(null);
      setPick({ uid: owner, key: next.key });
      return;
    }
    let steps = 0;
    setPick(null);
    timer.current = setInterval(() => {
      // Signed out or switched account meanwhile: this shuffle is abandoned.
      if (uidRef.current !== owner) { stop(); setRolling(null); return; }
      if (++steps * SHUFFLE_STEP_MS >= SHUFFLE_MS) {
        stop();
        setRolling(null);
        setPick({ uid: owner, key: next.key });
        return;
      }
      setRolling(choices[Math.floor(Math.random() * choices.length)].name);
    }, SHUFFLE_STEP_MS);
  };

  const go = (path: string) => { onClose(); navigate(path); };
  const title = fixed ? `Surprise me from ${listName ?? 'this list'}` : 'Surprise me';

  return (
    <div className="flex min-h-0 flex-1 flex-col overflow-y-auto overscroll-contain pb-[max(1rem,env(safe-area-inset-bottom))]">
      <SheetTitle className="text-xl">{title}</SheetTitle>
      <SheetDescription className="mt-1">Something you’ve saved and haven’t done yet.</SheetDescription>

      {isError ? (
        <div className="mt-6 rounded-2xl border p-4 text-sm" role="alert" data-testid="surprise-error">
          <p className="font-medium">Couldn’t load your lists.</p>
          <p className="mt-1 text-muted-foreground">Check your connection and try again.</p>
          <Button variant="outline" className="mt-3 rounded-full" onClick={() => void refetch()} disabled={isFetching}>Try again</Button>
        </div>
      ) : !ready ? (
        <div className="flex justify-center py-10" data-testid="surprise-loading"><Spinner className="h-6 w-6 animate-spin text-primary" /></div>
      ) : (fixed ? choices.length === 0 : copies.length === 0) ? (
        <div className="mt-6 rounded-2xl border border-dashed p-5 text-center" data-testid="surprise-empty">
          <p className="text-3xl" aria-hidden>🎲</p>
          <p className="mt-2 font-medium">{fixed ? 'Nothing left to pick here' : 'Nothing on your wishlist yet'}</p>
          <p className="mt-1 text-sm text-muted-foreground">
            {fixed ? 'Everything in this list is done, or nothing is marked as something you want to do.' : 'Save places, films, books and more as things you want to do, then come back for a surprise.'}
          </p>
          <div className="mt-4 flex justify-center gap-2">
            <Button variant="outline" className="rounded-full" onClick={() => go('/explore')}>Explore</Button>
            <Button variant="outline" className="rounded-full" onClick={() => go('/my-lists')}>My lists</Button>
          </div>
        </div>
      ) : (
        <>
          {!fixed && (
            <section className="mt-5" aria-label="What are you in the mood for?">
              <p className="type-label">What are you in the mood for?</p>
              <div ref={typePills} className="mt-2 flex flex-wrap gap-2" role="radiogroup" aria-label="Type" data-motion-chips="">
                {[{ scope: ANYTHING, label: 'Anything', icon: '✨' }, ...types].map((c) => {
                  const on = sameScope(scope, c.scope);
                  return (
                    <button
                      key={c.label}
                      type="button"
                      role="radio"
                      aria-checked={on}
                      onClick={() => choose(c.scope)}
                      className={cn("relative flex min-h-[40px] items-center gap-1.5 rounded-full border px-3.5 text-[0.9375rem] font-medium transition-colors active-press after:absolute after:inset-x-0 after:-inset-y-0.5 after:content-['']", on ? 'border-primary bg-primary text-primary-foreground' : 'border-transparent bg-muted hover:bg-accent')}
                    >
                      <span aria-hidden>{c.icon}</span>{c.label}
                    </button>
                  );
                })}
              </div>
              {lists.length > 0 && (
                <div className="mt-3">
                  <Select value={scope.kind === 'list' ? scope.listId : ''} onValueChange={(id) => choose({ kind: 'list', listId: id })}>
                    <SelectTrigger className="h-11 rounded-xl" aria-label="Or one of your lists">
                      <SelectValue placeholder="Or one of your lists" />
                    </SelectTrigger>
                    <SelectContent>
                      {lists.map((l) => (
                        <SelectItem key={(l.scope as { listId: string }).listId} value={(l.scope as { listId: string }).listId}>
                          <span className="mr-1.5" aria-hidden>{l.icon}</span>{l.label}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
              )}
              {scope.kind === 'any' && <p className="mt-2 text-xs text-muted-foreground">Anything leaves out drinks, wines, beers and bars. Choose one of those to include it.</p>}
            </section>
          )}

          <div className="mt-5 scroll-mb-40" aria-live="polite" ref={resultRef}>
            {rolling ? (
              <div className="flex min-h-[148px] items-center justify-center rounded-2xl border bg-card p-4 text-center" data-testid="surprise-rolling">
                <p className="truncate text-lg font-semibold text-muted-foreground">{rolling}</p>
              </div>
            ) : result ? (
              <ResultCard result={result} only={choices.length === 1} />
            ) : choices.length === 0 ? (
              <p className="rounded-2xl border border-dashed p-4 text-center text-sm text-muted-foreground" data-testid="surprise-scope-empty">Nothing to pick here yet.</p>
            ) : null}
          </div>

          <div className="mt-4 grid gap-2">
            {result && !rolling ? (
              <>
                <Button className="h-12 rounded-full" onClick={() => go(result.path)}>View item</Button>
                <Button variant="outline" className="h-12 rounded-full" onClick={surprise} disabled={choices.length < 2}>
                  <RotateCcw className="mr-2 h-4 w-4" />Surprise me again
                </Button>
              </>
            ) : (
              <Button className="h-12 rounded-full" onClick={surprise} disabled={!!rolling || choices.length === 0}>
                <Dices className="mr-2 h-5 w-5" />Surprise me
              </Button>
            )}
          </div>
          {!result && !rolling && choices.length > 0 && (
            <p className="mt-2 text-center text-xs text-muted-foreground">From {choices.length} {choices.length === 1 ? 'thing' : 'things'} you want to do</p>
          )}
        </>
      )}
    </div>
  );
}

function ResultCard({ result, only }: { result: SurpriseCandidate; only: boolean }) {
  return (
    <div className="rounded-2xl border bg-card p-4" data-testid="surprise-result" data-motion-reveal="">
      <div className="flex items-start gap-3">
        <ListGlyph icon={result.icon} size="lg" />
        <div className="min-w-0 flex-1">
          <p className="break-words text-lg font-semibold leading-snug">{result.name}</p>
          <p className="mt-0.5 text-sm text-muted-foreground">In {result.listName} · {result.status}</p>
          {result.info && <p className="mt-1 break-words text-sm">{result.info}</p>}
        </div>
      </div>
      {only && <p className="mt-3 text-xs text-muted-foreground" data-testid="surprise-only">It’s the only thing here you still want to do.</p>}
    </div>
  );
}
