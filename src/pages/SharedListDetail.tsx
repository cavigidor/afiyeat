import { useEffect } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { Navbar } from '@/components/layout/Navbar';
import { ListDetailSkeleton } from '@/components/loading/LoadStates';
import { SharedListDetail } from '@/components/shared/SharedListDetail';
import { useAuth } from '@/contexts/AuthContext';
import { useGoBack } from '@/hooks/useGoBack';
import { SHARED_LISTS_PATH } from '@/lib/navigation';

/**
 * /my-lists/shared/:listId - one shared list, under Lists (the Lists tab
 * stays selected). Reached from Lists -> Shared, Activity, and converting
 * a custom list into a shared one. Back returns to wherever you came from,
 * or to Lists -> Shared when the list was opened directly.
 */
export default function SharedListDetailPage() {
  const { listId } = useParams<{ listId: string }>();
  const { user, loading: authLoading } = useAuth();
  const navigate = useNavigate();
  const goBack = useGoBack(SHARED_LISTS_PATH);

  useEffect(() => {
    if (!authLoading && !user) navigate('/auth');
  }, [user, authLoading, navigate]);

  if (authLoading || !user || !listId) {
    // CP20: the page's frame and the list's shape while the account is checked.
    return (
      <div className="min-h-screen bg-background">
        <Navbar />
        <main className="container px-4 pt-14 sm:px-6 lg:px-8"><ListDetailSkeleton /></main>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-background">
      <Navbar />

      <main className="container px-4 pt-2 sm:px-6 lg:px-8">
        {/* Keyed so moving from one shared list to another starts fresh. */}
        <SharedListDetail
          key={`${user.id}:${listId}`}
          listId={listId}
          onBack={goBack}
          onDeleted={() => navigate(SHARED_LISTS_PATH, { replace: true })}
        />
      </main>
    </div>
  );
}
