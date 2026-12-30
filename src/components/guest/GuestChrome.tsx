import { useState, type FormEvent } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { Search } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { cn } from '@/lib/utils';
import { rememberGuestIntent } from '@/lib/guest';

/** Remember the page, then go to sign in / create account (CP17: come back here afterwards). */
export function useGuestSignIn() {
  const navigate = useNavigate();
  const location = useLocation();
  return (mode: 'signin' | 'signup') => {
    rememberGuestIntent({ kind: 'account', returnTo: `${location.pathname}${location.search}` });
    navigate(mode === 'signup' ? '/auth?mode=signup' : '/auth');
  };
}

/**
 * CP17: what a guest needs on every browsing screen - find people, and the two ways in.
 * Short and quiet; the content stays first.
 */
export function GuestBrowseBar({ className, showSearch = true }: { className?: string; showSearch?: boolean }) {
  const navigate = useNavigate();
  const signIn = useGuestSignIn();
  const [q, setQ] = useState('');
  const submit = (e: FormEvent) => {
    e.preventDefault();
    navigate(q.trim() ? `/people?q=${encodeURIComponent(q.trim())}` : '/people');
  };
  return (
    <section aria-label="Browsing without an account" className={cn('space-y-3', className)} data-testid="guest-browse-bar">
      {showSearch && (
        <form role="search" onSubmit={submit} className="relative">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" aria-hidden />
          <Input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Find people by name" aria-label="Find people" className="pl-9" enterKeyHint="search" />
        </form>
      )}
      <div className="flex items-center gap-2">
        <Button className="flex-1" onClick={() => signIn('signup')}>Create account</Button>
        <Button variant="secondary" className="flex-1" onClick={() => signIn('signin')}>Sign in</Button>
      </div>
    </section>
  );
}

/** Report and support stay reachable without an account (no account features behind them). */
export function GuestFooter() {
  return (
    <footer className="type-caption flex flex-wrap items-center justify-center gap-x-4 pt-6">
      <Link to="/support" className="inline-flex min-h-11 items-center">Report a concern</Link>
      <Link to="/terms" className="inline-flex min-h-11 min-w-11 items-center justify-center">Terms</Link>
      <Link to="/privacy" className="inline-flex min-h-11 min-w-11 items-center justify-center">Privacy</Link>
    </footer>
  );
}

/** The server doesn't offer guest browsing yet (CP17 proposal not applied). */
export function GuestUnavailable() {
  return (
    <div className="px-2 py-12 text-center" data-testid="guest-unavailable">
      <p className="type-section">Browsing without an account isn’t available yet</p>
      <p className="type-body mt-1 text-muted-foreground">Sign in or create an account to see Afiyeat Picks and people’s lists.</p>
      <GuestBrowseBar className="mx-auto mt-6 max-w-sm" showSearch={false} />
    </div>
  );
}

/**
 * CP17.1: a shared link that isn't open to people without an account. Says the same thing whether the
 * content is protected, gone or never existed, so nothing about it is revealed; signing in comes back here.
 */
export function GuestSignInInvite({ what }: { what: string }) {
  return (
    <div className="px-2 py-12 text-center" data-testid="guest-sign-in-invite">
      <p className="type-section">Sign in to see this {what}</p>
      <p className="type-body mx-auto mt-1 max-w-sm text-muted-foreground">If it was shared with you, you’ll see it after signing in, if its owner allows it.</p>
      <GuestBrowseBar className="mx-auto mt-6 max-w-sm" showSearch={false} />
      <Link to="/picks" className="mt-2 inline-flex min-h-11 items-center type-meta underline-offset-4 hover:underline">Browse Afiyeat Picks</Link>
    </div>
  );
}
