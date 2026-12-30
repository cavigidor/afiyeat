import { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { ArrowLeft, Bug, CheckCircle2, Lightbulb, ListPlus } from 'lucide-react';
import { Navbar } from '@/components/layout/Navbar';
import { Button } from '@/components/ui/button';
import { Textarea } from '@/components/ui/textarea';
import { useAuth } from '@/contexts/AuthContext';
import { useGoBack } from '@/hooks/useGoBack';
import { cn } from '@/lib/utils';
import {
  FEEDBACK_CATEGORIES, FEEDBACK_MAX, newRequestId, sendFeedback, validMessage, type FeedbackCategory,
} from '@/lib/feedback';

const ICONS: Record<FeedbackCategory, typeof Lightbulb> = { feature: Lightbulb, list_type: ListPlus, bug: Bug };

const ERRORS: Record<string, string> = {
  'rate-limited': 'You’ve sent a lot of feedback recently. Please try again a bit later.',
  invalid: 'Please write a little more (at least 3 characters).',
  unavailable: 'Feedback isn’t available right now. Please try again later.',
  failed: 'Couldn’t send. Check your connection and try again.',
};

/**
 * Shape Afiyeat (CP7): private suggestions, list-type requests and bug reports for the Afiyeat team.
 * Nothing here is public - no votes, comments or replies. Help & Support and in-app reporting of
 * people and posts stay where they were.
 */
export default function ShapeAfiyeat() {
  const { user, loading: authLoading } = useAuth();
  const navigate = useNavigate();
  const goBack = useGoBack('/profile');
  const [category, setCategory] = useState<FeedbackCategory>('feature');
  const [message, setMessage] = useState('');
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [sent, setSent] = useState(false);
  // One id per submission: a second tap or a retry of the same text reuses it, so the server keeps one copy.
  const requestId = useRef(newRequestId());
  const inFlight = useRef(false);

  useEffect(() => {
    if (!authLoading && !user) navigate('/auth');
  }, [user, authLoading, navigate]);

  const current = FEEDBACK_CATEGORIES.find((c) => c.id === category)!;
  const canSend = validMessage(message) && !sending;

  const edit = (next: () => void) => {
    next();
    setError(null);
    requestId.current = newRequestId();
  };

  const submit = async () => {
    if (inFlight.current || !validMessage(message)) return;
    inFlight.current = true;
    setSending(true);
    setError(null);
    const res = await sendFeedback({ category, message, requestId: requestId.current });
    inFlight.current = false;
    setSending(false);
    if (res.status === 'sent' || res.status === 'duplicate') {
      setSent(true);
      setMessage('');
      requestId.current = newRequestId();
    } else {
      setError(ERRORS[res.status]);
    }
  };

  return (
    <div className="min-h-screen bg-background">
      <Navbar />
      <main className="container max-w-2xl space-y-5 px-4 py-4 sm:px-6 sm:py-8">
        <div className="flex items-start gap-2">
          <button type="button" onClick={goBack} aria-label="Back" className="-ml-3 inline-flex h-11 w-11 items-center justify-center rounded-full active-press"><ArrowLeft className="h-5 w-5" /></button>
          <div className="min-w-0">
            <h1 className="type-page-title">Shape Afiyeat</h1>
            <p className="text-sm text-muted-foreground">Help us decide what to build next.</p>
          </div>
        </div>

        {sent ? (
          <section className="rounded-2xl border bg-card px-6 py-10 text-center" aria-live="polite">
            <CheckCircle2 className="mx-auto h-10 w-10 text-primary" />
            <p className="mt-3 text-lg font-semibold">Thanks for helping shape Afiyeat!</p>
            <p className="mt-1 text-sm text-muted-foreground">Only the Afiyeat team reads what you send.</p>
            <div className="mt-5 flex flex-col items-center gap-2">
              <Button className="rounded-full" onClick={() => setSent(false)}>Send something else</Button>
              <Button variant="ghost" className="rounded-full" onClick={goBack}>Done</Button>
            </div>
          </section>
        ) : (
          <form
            className="space-y-4"
            onSubmit={(e) => { e.preventDefault(); void submit(); }}
          >
            <fieldset>
              <legend className="mb-2 text-sm font-medium">What would you like to share?</legend>
              <div role="radiogroup" className="grid gap-2">
                {FEEDBACK_CATEGORIES.map((c) => {
                  const Icon = ICONS[c.id];
                  const on = c.id === category;
                  return (
                    <button
                      key={c.id}
                      type="button"
                      role="radio"
                      aria-checked={on}
                      onClick={() => edit(() => setCategory(c.id))}
                      className={cn(
                        'flex min-h-12 items-center gap-3 rounded-xl border px-3 py-2.5 text-left active-press',
                        on ? 'border-primary bg-primary/5 ring-1 ring-primary' : 'bg-card',
                      )}
                    >
                      <span className={cn('flex h-8 w-8 shrink-0 items-center justify-center rounded-full', on ? 'bg-primary text-primary-foreground' : 'bg-muted text-muted-foreground')}>
                        <Icon className="h-4 w-4" />
                      </span>
                      <span className="min-w-0 flex-1 font-medium">{c.label}</span>
                    </button>
                  );
                })}
              </div>
            </fieldset>

            <div>
              <label htmlFor="feedback-message" className="sr-only">{current.label}</label>
              <Textarea
                id="feedback-message"
                value={message}
                onChange={(e) => edit(() => setMessage(e.target.value))}
                placeholder={current.placeholder}
                maxLength={FEEDBACK_MAX}
                rows={6}
                className="resize-none text-base"
              />
              <div className="mt-1 flex justify-between gap-3 text-xs text-muted-foreground">
                <span>
                  {category === 'bug'
                    ? 'To report a person or post, use Report on it.'
                    : 'Private - only the Afiyeat team sees this.'}
                </span>
                <span className="shrink-0 tabular-nums">{message.length}/{FEEDBACK_MAX}</span>
              </div>
            </div>

            {error && <p role="alert" className="rounded-xl bg-destructive/10 px-3 py-2 text-sm text-destructive">{error}</p>}

            <Button type="submit" className="w-full rounded-full" disabled={!canSend}>
              {sending ? 'Sending…' : 'Submit'}
            </Button>
          </form>
        )}
      </main>
    </div>
  );
}
