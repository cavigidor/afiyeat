import { createContext, useCallback, useContext, useEffect, useRef, useState, ReactNode } from 'react';
import { User, Session } from '@supabase/supabase-js';
import { supabase } from '@/integrations/supabase/client';
import { releaseThisDevice } from '@/lib/pushPermission';
import { clearSocialAuthLeftovers } from '@/lib/socialAuth/socialAuth';
import { setSignedImageAccount } from '@/lib/storage';
import { clearApplePlaceMemory } from '@/lib/appleMaps';

/**
 * CP21B: where the launch session check stands.
 * - checking: asking (the stored session is read and, if needed, refreshed)
 * - ready: answered - signed in, or genuinely signed out
 * - stalled: no answer after SESSION_STALL_MS (still listening: a late answer is accepted)
 * - failed: the check failed (offline, server unreachable). Not the same as signed out: nothing is
 *   signed out or discarded, and Retry asks again.
 * `loading` stays true until `ready`, so nothing treats a failure as "signed out" and nothing private
 * renders before the session is known.
 */
export type SessionCheck = 'checking' | 'ready' | 'stalled' | 'failed';
export const SESSION_STALL_MS = 4000;

interface AuthContextType {
  user: User | null;
  session: Session | null;
  loading: boolean;
  sessionCheck: SessionCheck;
  retrySessionCheck: () => void;
  signUp: (email: string, password: string, username: string) => Promise<{ error: Error | null }>;
  signIn: (email: string, password: string) => Promise<{ error: Error | null }>;
  signOut: () => Promise<void>;
}

const AuthContext = createContext<AuthContextType | undefined>(undefined);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [session, setSession] = useState<Session | null>(null);
  const [sessionCheck, setSessionCheck] = useState<SessionCheck>('checking');
  // An authoritative answer has been applied (from the check or a later auth event).
  const answered = useRef(false);
  const attempt = useRef(0);
  const live = useRef(true);

  const applySession = useCallback((next: Session | null) => {
    if (!live.current) return;
    if (next?.expires_at != null && next.expires_at * 1000 <= Date.now()) {
      if (!answered.current) setSessionCheck('failed');
      return;
    }
    answered.current = true;
    ++attempt.current;
    setSignedImageAccount(next?.user.id ?? null);
    setSession(next);
    setUser(next?.user ?? null);
    setSessionCheck('ready');
  }, []);

  /** Ask for the session. Handles answers, returned errors, rejections and checks that never finish. */
  const runCheck = useCallback(() => {
    const id = ++attempt.current;
    if (!answered.current) setSessionCheck('checking');
    const stall = window.setTimeout(() => {
      if (live.current && !answered.current && attempt.current === id) setSessionCheck('stalled');
    }, SESSION_STALL_MS);
    let pending: ReturnType<typeof supabase.auth.getSession>;
    try { pending = supabase.auth.getSession(); } catch (err) { pending = Promise.reject(err); }
    pending.then(
      ({ data, error }) => {
        window.clearTimeout(stall);
        if (!live.current || answered.current || attempt.current !== id) return;
        if (error) {
          // e.g. the stored session couldn't be refreshed while offline: not a sign-out.
          console.error('Session check failed:', error);
          if (live.current && attempt.current === id) setSessionCheck('failed');
          return;
        }
        applySession(data?.session ?? null);
      },
      (err) => {
        window.clearTimeout(stall);
        console.error('Session check failed:', err);
        if (live.current && !answered.current && attempt.current === id) setSessionCheck('failed');
      },
    );
  }, [applySession]);

  useEffect(() => {
    live.current = true;
    let subscribed = true;
    let initial = attempt.current;
    const { data: { subscription } } = supabase.auth.onAuthStateChange((event, next) => {
      // The initial event can carry "no session" when restoring the stored one merely failed
      // (offline); only the check decides that. Any real session it carries is accepted.
      if (!subscribed || (event === 'INITIAL_SESSION' && (!next || answered.current || attempt.current !== initial))) return;
      applySession(next);
    });
    if (!answered.current) runCheck();
    initial = attempt.current;
    return () => { subscribed = false; live.current = false; ++attempt.current; subscription.unsubscribe(); };
  }, [applySession, runCheck]);

  const loading = sessionCheck !== 'ready';
  const retrySessionCheck = useCallback(() => { if (!answered.current) runCheck(); }, [runCheck]);

  const signUp = async (email: string, password: string, username: string) => {
    const redirectUrl = `${window.location.origin}/`;
    
    const { error } = await supabase.auth.signUp({
      email,
      password,
      options: {
        emailRedirectTo: redirectUrl,
        data: {
          username,
          display_name: username,
        },
      },
    });
    return { error };
  };

  const signIn = async (email: string, password: string) => {
    const { error } = await supabase.auth.signInWithPassword({
      email,
      password,
    });
    return { error };
  };

  const signOut = async () => {
    // Release this phone's push token first, while still signed in, so the
    // account being signed out stops receiving pushes here. Only this
    // device's token: the account's other devices keep theirs. If the phone
    // is offline the release is retried on the next launch (pushPermission).
    await releaseThisDevice();
    await supabase.auth.signOut();
    // Anything a half-finished Apple/Google sign-in left in this tab.
    clearSocialAuthLeftovers();
    clearApplePlaceMemory();
  };

  return (
    <AuthContext.Provider value={{ user, session, loading, sessionCheck, retrySessionCheck, signUp, signIn, signOut }}>
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const context = useContext(AuthContext);
  if (context === undefined) {
    throw new Error('useAuth must be used within an AuthProvider');
  }
  return context;
}
