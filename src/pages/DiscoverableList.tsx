import { useEffect, useState } from 'react';
import { PERMISSION_GATE } from '@/lib/queryClient';
import { useNavigate, useParams } from 'react-router-dom';
import { useQuery } from '@/lib/screenQuery';
import { ArrowLeft, EyeOff, Flag } from 'lucide-react';
import { Navbar } from '@/components/layout/Navbar';
import { Button } from '@/components/ui/button';
import { RowsSkeleton } from '@/components/loading/LoadStates';
import { ReportDialog } from '@/components/moderation/ReportDialog';
import { useAuth } from '@/contexts/AuthContext';
import { useGoBack } from '@/hooks/useGoBack';
import { fetchDiscoverableList, reportDiscoverableList } from '@/lib/communityLists';
import { DiscoverableListView } from '@/components/lists/DiscoverableListView';
import type { SubmitReportResult } from '@/lib/moderation';
import { QuickSaveSheet } from '@/components/explore/QuickSaveSheet';
import { presetForIcon } from '@/lib/listPresets';
import type { QuickSaveItem } from '@/lib/quickSave';

export default function DiscoverableListPage() {
  const { token } = useParams<{ token: string }>();
  const { user, loading: authLoading } = useAuth();
  const navigate = useNavigate();
  const goBack = useGoBack('/my-lists?tab=discover');
  const [reportOpen, setReportOpen] = useState(false);
  const [saving, setSaving] = useState<QuickSaveItem | null>(null);

  useEffect(() => {
    if (!authLoading && !user) navigate('/auth');
  }, [user, authLoading, navigate]);

  const { data: list, isLoading, isError, refetch } = useQuery({
    ...PERMISSION_GATE, // CP20.1: re-checked on every visit, never kept after
    // Per viewer: whether it's "your list" (and so what is shown) depends on who is asking.
    queryKey: ['discoverable-list', user?.id, token],
    queryFn: () => fetchDiscoverableList(token!),
    enabled: !!user && !!token,
    // Re-check on every visit: the owner can withdraw a list at any time.
  });

  useEffect(() => {
    if (!list) { setSaving(null); setReportOpen(false); }
  }, [list]);

  const submitReport = async (reason: string, description: string): Promise<SubmitReportResult> => {
    try {
      const result = await reportDiscoverableList(token!, reason, description);
      if (result === 'reported') return { ok: true };
      if (result === 'already_reported') return { ok: false, reason: 'duplicate', message: "You've already reported this list." };
      if (result === 'own_list') return { ok: false, reason: 'self', message: "This is your list." };
      return { ok: false, reason: 'error', message: "This list isn't available any more." };
    } catch {
      return { ok: false, reason: 'error', message: "Couldn't send the report. Please try again." };
    }
  };

  return (
    <div className="min-h-screen bg-background">
      <Navbar />
      <main className="container max-w-2xl py-4 sm:py-8 px-4 sm:px-6 space-y-4">
        <div className="flex items-center justify-between gap-2">
          <Button variant="ghost" size="sm" className="-ml-2" onClick={goBack}>
            <ArrowLeft className="h-4 w-4 mr-1.5" />
            Back
          </Button>
          {list && !list.is_owner && (
            <Button variant="ghost" size="sm" className="text-muted-foreground" onClick={() => setReportOpen(true)}>
              <Flag className="h-4 w-4 mr-1.5" />
              Report
            </Button>
          )}
        </div>

        {authLoading || isLoading ? (
          <RowsSkeleton />
        ) : isError ? (
          <div className="rounded-xl bg-card px-6 py-12 text-center">
            <p className="mb-3 text-muted-foreground">Couldn't load this list.</p>
            <Button size="sm" variant="outline" onClick={() => void refetch()}>
              Try again
            </Button>
          </div>
        ) : !list ? (
          <div className="rounded-xl bg-card px-6 py-16 text-center">
            <EyeOff className="mx-auto mb-4 h-10 w-10 text-muted-foreground/50" />
            <h1 className="type-section mb-2">This list isn't available</h1>
            <p className="text-muted-foreground">Its owner may have made it private, or it was removed.</p>
          </div>
        ) : (
          <>
            {list.is_owner && (
              <p className="rounded-xl border border-primary/30 bg-primary/5 px-4 py-3 text-sm">
                This is your list, exactly as other people see it. Change who can see it from the list's settings.
              </p>
            )}
            <DiscoverableListView
              list={list}
              onSave={list.is_owner ? undefined : ({ name }) =>
                // The list's preset (from its icon) is the item's; an icon-less older list asks.
                setSaving({ name, appleId: null, address: null, latitude: null, longitude: null, category: null, presetKey: presetForIcon(list.icon)?.key ?? null })}
            />
          </>
        )}
      </main>

      <QuickSaveSheet item={saving} onClose={() => setSaving(null)} />

      <ReportDialog
        open={reportOpen}
        onOpenChange={setReportOpen}
        subjectLabel="this list"
        submit={(reason, description) => submitReport(reason, description)}
      />
    </div>
  );
}
