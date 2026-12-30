import { useCallback, useState, type ReactNode } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { Button } from '@/components/ui/button';
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from '@/components/ui/sheet';
import { clearGuestIntent, rememberGuestIntent, type NewGuestIntent } from '@/lib/guest';

type IntentInput =
  | { kind: 'save'; collectionId: string; itemId: string }
  | { kind: 'follow' | 'create_list' | 'account' };

interface PromptRequest {
  /** One short sentence, e.g. "Create an account to save this to your lists." */
  message: string;
  intent: IntentInput;
}

/**
 * CP17: asked when a guest tries something that needs an account (save, follow, create a list...).
 * Create account / Sign in remember where they were (and, for Save, which item), so they come back
 * to it afterwards; Continue browsing just closes and forgets the action.
 */
export function useGuestAuthPrompt(): { ask: (req: PromptRequest) => void; prompt: ReactNode } {
  const [req, setReq] = useState<PromptRequest | null>(null);
  const navigate = useNavigate();
  const location = useLocation();

  const go = (mode: 'signup' | 'signin') => {
    if (!req) return;
    const returnTo = `${location.pathname}${location.search}`;
    rememberGuestIntent({ ...req.intent, returnTo } as NewGuestIntent);
    setReq(null);
    navigate(mode === 'signup' ? '/auth?mode=signup' : '/auth');
  };
  const keepBrowsing = () => {
    clearGuestIntent();
    setReq(null);
  };

  const prompt = (
    <Sheet open={!!req} onOpenChange={(open) => { if (!open) keepBrowsing(); }}>
      <SheetContent side="bottom" className="rounded-t-2xl pb-[calc(1.25rem+env(safe-area-inset-bottom,0px))]" data-testid="guest-auth-prompt">
        <SheetHeader className="text-left">
          <SheetTitle className="type-section pr-8">{req?.message}</SheetTitle>
          <SheetDescription className="type-meta">It’s free. You’ll come back to this page.</SheetDescription>
        </SheetHeader>
        <div className="mt-4 grid gap-2">
          <Button onClick={() => go('signup')}>Create account</Button>
          <Button variant="secondary" onClick={() => go('signin')}>Sign in</Button>
          <Button variant="ghost" className="text-primary" onClick={keepBrowsing}>Continue browsing</Button>
        </div>
      </SheetContent>
    </Sheet>
  );

  const ask = useCallback((r: PromptRequest) => setReq(r), []);
  return { ask, prompt };
}
