import { useEffect, useState, type ReactNode } from 'react';
import { RotateCw, WifiOff } from 'lucide-react';
import { useAuth } from '@/contexts/AuthContext';
import { Button } from '@/components/ui/button';
import logo from '@/assets/logo.png';

/**
 * CP21B: while the launch session check has stalled or failed, the app shows this recovery screen
 * instead of its routes - never a blank page, never someone's content before their session is known,
 * and never a sign-out. Retry asks again; a late answer to the earlier check is accepted too, and the
 * app appears as soon as one arrives. Navigation listeners above it (links, notification taps) keep
 * working, so the right screen opens once the check succeeds.
 */
export function SessionGate({ children }: { children: ReactNode }) {
  const { sessionCheck } = useAuth();
  const trouble = sessionCheck === 'stalled' || sessionCheck === 'failed';
  // Once recovering, stay on this screen while a retry asks again (no flash of the app behind it).
  const [recovering, setRecovering] = useState(trouble);
  useEffect(() => {
    if (trouble) setRecovering(true);
    else if (sessionCheck === 'ready') setRecovering(false);
  }, [trouble, sessionCheck]);
  if (trouble || (recovering && sessionCheck !== 'ready')) return <SessionRecovery />;
  return <>{children}</>;
}

export function SessionRecovery() {
  const { sessionCheck, retrySessionCheck } = useAuth();
  const offline = typeof navigator !== 'undefined' && navigator.onLine === false;
  const checking = sessionCheck === 'checking';
  return (
    <main
      className="flex min-h-screen flex-col items-center justify-center bg-background px-6 text-center pt-safe pb-safe"
      data-testid="session-recovery"
    >
      <img src={logo} alt="" width={64} height={64} className="h-16 w-16 object-contain" />
      {offline && <WifiOff className="mt-6 h-6 w-6 text-muted-foreground" aria-hidden />}
      <h1 className="type-section mt-4">{offline ? 'You’re offline' : 'Can’t reach Afiyeat right now'}</h1>
      <p className="type-body mt-1 max-w-xs text-muted-foreground">
        {sessionCheck === 'stalled' && !offline ? 'This is taking longer than usual. ' : ''}Check your connection and try again.
      </p>
      <Button className="mt-6 min-h-11 gap-1.5 px-6" onClick={retrySessionCheck} disabled={checking}>
        <RotateCw className="h-4 w-4" aria-hidden />
        {checking ? 'Trying…' : 'Try again'}
      </Button>
    </main>
  );
}
