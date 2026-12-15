import { createContext, useContext, useEffect, useState, ReactNode } from 'react';
import { User, Session } from '@supabase/supabase-js';
import { supabase } from '@/integrations/supabase/client';
import { releaseThisDevice } from '@/lib/pushPermission';
import { clearSocialAuthLeftovers } from '@/lib/socialAuth/socialAuth';
import { setSignedImageAccount } from '@/lib/storage';
import { clearApplePlaceMemory } from '@/lib/appleMaps';

interface AuthContextType {
  user: User | null;
  session: Session | null;
  loading: boolean;
  signUp: (email: string, password: string, username: string) => Promise<{ error: Error | null }>;
  signIn: (email: string, password: string) => Promise<{ error: Error | null }>;
  signOut: () => Promise<void>;
}

const AuthContext = createContext<AuthContextType | undefined>(undefined);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [session, setSession] = useState<Session | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let resolved = false;
    const { data: { subscription } } = supabase.auth.onAuthStateChange(
      (_event, session) => {
        resolved = true;
        setSignedImageAccount(session?.user.id ?? null);
        setSession(session);
        setUser(session?.user ?? null);
        setLoading(false);
      }
    );

    supabase.auth.getSession().then(({ data: { session } }) => {
      if (resolved) return;
      setSignedImageAccount(session?.user.id ?? null);
      setSession(session);
      setUser(session?.user ?? null);
      setLoading(false);
    }).catch((err) => {
      // CP21: a failed session check must not leave the app loading forever. Continue signed out
      // (browsing still works; signing in again recovers) unless the auth listener answers first.
      console.error('Session check failed:', err);
      if (resolved) return;
      resolved = true;
      setSignedImageAccount(null);
      setSession(null);
      setUser(null);
      setLoading(false);
    });

    return () => { resolved = true; subscription.unsubscribe(); };
  }, []);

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
    <AuthContext.Provider value={{ user, session, loading, signUp, signIn, signOut }}>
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
