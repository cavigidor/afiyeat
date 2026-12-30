import { useQuery } from '@/lib/screenQuery';
import { PERMISSION_GATE } from '@/lib/queryClient';
import { useState } from 'react';
import { CalendarCheck, MessageCircle, Send } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Textarea } from '@/components/ui/textarea';
import { Spinner } from '@/components/ui/spinner';
import { AnimalAvatar } from '@/components/shared/AnimalAvatar';
import { supabase } from '@/integrations/supabase/client';
import { blockedByContentFilter } from '@/lib/contentFilter';

export interface MemberProfile {
  user_id: string;
  display_name: string | null;
  username: string | null;
  avatar_emoji: string | null;
  avatar_color: string | null;
}

interface Comment { id: string; user_id: string; comment: string; created_at: string }

const nameOf = (userId: string, me: string, profiles: Record<string, MemberProfile>) =>
  userId === me ? 'You' : profiles[userId]?.display_name || profiles[userId]?.username || 'Partner';

/**
 * CP15.1: what only shared-list items have, shown inside the Lists V2 item sheet - who added it, when it
 * was visited, and the two members' comment thread (moved here unchanged from SharedItemDetailDialog,
 * so it never appears on personal lists).
 */
export function SharedItemExtras({ itemId, listId, addedBy, visitedAt, currentUserId, profiles, draftStore }: {
  draftStore?: Map<string, { name?: string; notes?: string; comment?: string }>;
  itemId: string;
  listId: string;
  addedBy: string;
  visitedAt: string | null;
  currentUserId: string;
  profiles: Record<string, MemberProfile>;
}) {
  const [draft, setText] = useState(() => draftStore?.get(itemId)?.comment ?? '');
  const setDraft = (comment: string) => {
    draftStore?.set(itemId, { ...draftStore.get(itemId), comment });
    setText(comment);
  };
  const [posting, setPosting] = useState(false);
  const adder = profiles[addedBy];
  const { data: comments = [], isLoading: loading, isError, refetch: load } = useQuery({
    ...PERMISSION_GATE,
    queryKey: ['shared-comments', currentUserId, listId, itemId],
    queryFn: async (): Promise<Comment[]> => {
      const { data, error } = await supabase.from('shared_list_item_comments').select('id, user_id, comment, created_at')
        .eq('item_id', itemId).order('created_at', { ascending: true });
      if (error) throw error;
      return data ?? [];
    },
  });

  const post = async () => {
    const text = draft.trim();
    if (!text || blockedByContentFilter(text)) return;
    setPosting(true);
    const { error } = await supabase.from('shared_list_item_comments').insert({ item_id: itemId, list_id: listId, user_id: currentUserId, comment: text });
    setPosting(false);
    if (error) { toast.error('Couldn’t post your comment. Try again.'); return; }
    setDraft('');
    void load();
  };
  const when = (iso: string) => {
    const d = new Date(iso);
    return d.toDateString() === new Date().toDateString()
      ? d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })
      : d.toLocaleDateString([], { month: 'short', day: 'numeric' });
  };

  return (
    <div className="mt-3 space-y-3">
      <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-sm text-muted-foreground" data-testid="shared-item-meta">
        <span className="inline-flex items-center gap-1.5">
          <AnimalAvatar emoji={adder?.avatar_emoji} color={adder?.avatar_color} className="h-5 w-5" emojiClassName="text-[10px]" />
          Added by {nameOf(addedBy, currentUserId, profiles)}
        </span>
        {visitedAt && (
          <span className="inline-flex items-center gap-1.5">
            <CalendarCheck className="h-4 w-4" />
            Visited {new Date(visitedAt).toLocaleDateString([], { month: 'short', day: 'numeric', year: 'numeric' })}
          </span>
        )}
      </div>

      <section aria-label="Comments" className="rounded-2xl border bg-card p-3">
        <h3 className="flex items-center gap-1.5 text-sm font-semibold text-muted-foreground">
          <MessageCircle className="h-4 w-4" />Comments {comments.length > 0 && `(${comments.length})`}
        </h3>
        {loading ? (
          <div className="flex justify-center py-3"><Spinner className="h-5 w-5 animate-spin text-muted-foreground" /></div>
        ) : isError ? (
          <Button variant="ghost" onClick={() => void load()}>Retry comments</Button>
        ) : comments.length === 0 ? (
          <p className="mt-2 text-sm text-muted-foreground">No comments yet - say something!</p>
        ) : (
          <ul className="mt-2 space-y-2.5">
            {comments.map((c) => (
              <li key={c.id} className="flex gap-2.5">
                <AnimalAvatar emoji={profiles[c.user_id]?.avatar_emoji} color={profiles[c.user_id]?.avatar_color} className="h-7 w-7 shrink-0" emojiClassName="text-xs" />
                <div className="min-w-0 flex-1">
                  <div className="flex items-baseline gap-2">
                    <span className="text-sm font-medium">{nameOf(c.user_id, currentUserId, profiles)}</span>
                    <span className="text-xs text-muted-foreground">{when(c.created_at)}</span>
                  </div>
                  <p className="whitespace-pre-wrap break-words text-sm">{c.comment}</p>
                </div>
              </li>
            ))}
          </ul>
        )}
        <div className="mt-3 flex gap-2">
          <Textarea placeholder="Add a comment…" aria-label="Add a comment" rows={1} className="min-h-[44px] resize-none" value={draft}
            onChange={(e) => setDraft(e.target.value)}
            onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); void post(); } }} />
          <Button size="icon" className="h-11 w-11 shrink-0" aria-label="Post comment" disabled={posting || !draft.trim()} onClick={() => void post()}>
            {posting ? <Spinner className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4" />}
          </Button>
        </div>
      </section>
    </div>
  );
}
