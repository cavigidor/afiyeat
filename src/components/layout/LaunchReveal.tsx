import { useEffect, useRef, useState } from 'react';
import { useAuth } from '@/contexts/AuthContext';
import { hideSplashScreen, isNative } from '@/lib/native';
import { DARK_BACKGROUND, LIGHT_BACKGROUND } from '@/lib/appearance';
import logo from '@/assets/logo.png';

/**
 * CP21 opening experience (app-rendered part; on in the iPhone app since CP21B).
 *
 * Stage 1 is the native launch screen: a plain background in the system appearance (LaunchBackground in
 * ios/App/App/Assets.xcassets). Stage 2 is this overlay, in exactly the same colour, so the hand-over is invisible:
 * the original logo and wordmark fade in (~180 ms) - only if the app isn't ready almost at once.
 * Stage 3: as soon as the session check is done the overlay goes (a ~150 ms fade if the logo was showing,
 * otherwise at once), uncovering Explore or Afiyeat Picks with their CP20 loading states.
 *
 * Never holds the app back: there is no minimum time; ready within SKIP_LOGO_MS means no logo at all.
 * Plays once per cold launch (module scope = one JavaScript start), so tab switches, returning from the
 * background and signing in never replay it. A session check that hangs or fails can't strand anyone:
 * the overlay leaves after MAX_HOLD_MS whatever happens, and a stalled or failed check uncovers the
 * recovery screen (SessionGate) with Retry. Reduce Motion: no fades.
 */
export const SKIP_LOGO_MS = 150;
export const REVEAL_MS = 180;
export const EXIT_MS = 150;
export const MAX_HOLD_MS = 4000;

export type LaunchStage = 'native' | 'blank' | 'logo' | 'leaving' | 'app';

let playedThisLaunch = false;
/** Tests only: a new "cold launch". */
export function __resetLaunchForTests() { playedThisLaunch = false; }

/**
 * Whether the opening reveal runs: in the iPhone app (CP21B), and in the click-through demo's launch
 * preview. Not on the website. VITE_DEMO is a build-time constant, so the demo branch is compiled out
 * of other builds.
 */
export function launchRevealEnabled(): boolean {
  if (isNative()) return true;
  return import.meta.env.VITE_DEMO === '1' ? demoLaunchPreviewOn() : false;
}
function demoLaunchPreviewOn(): boolean {
  try { return localStorage.getItem('afiyeat-demo-launch-preview') === '1'; } catch { return false; }
}

function reducedMotion(): boolean {
  try { return window.matchMedia('(prefers-reduced-motion: reduce)').matches; } catch { return false; }
}
const isDark = () => document.documentElement.classList.contains('dark');

/** Demo only: lets the preview panel show which stage is on screen. */
function report(stage: LaunchStage) {
  if (import.meta.env.VITE_DEMO === '1') window.dispatchEvent(new CustomEvent('afiyeat-launch-stage', { detail: { stage, at: Math.round(performance.now()) } }));
}

export function LaunchReveal() {
  const { sessionCheck } = useAuth();
  const [stage, setStage] = useState<LaunchStage>(() => (playedThisLaunch ? 'app' : 'blank'));
  const [shown, setShown] = useState(false); // logo opacity target
  // Ready to leave: the session is known - or the check stalled or failed, in which case what's
  // uncovered is the recovery screen (SessionGate), never a blank page.
  const ready = sessionCheck !== 'checking';
  const reduce = useRef(reducedMotion());
  const startedHere = useRef(false);

  // Mount: claim this launch, hand over from the native launch screen (same colour), arm the timers.
  useEffect(() => {
    if (stage === 'app') return;
    playedThisLaunch = true;
    startedHere.current = true;
    report('blank');
    // Once this overlay has actually been painted (two frames: rendered, then on screen), the native
    // launch screen can go: the colours match, so nothing visible changes.
    let raf2 = 0;
    const raf = requestAnimationFrame(() => { raf2 = requestAnimationFrame(() => void hideSplashScreen()); });
    const failsafe = window.setTimeout(() => setStage((s) => (s === 'app' ? s : 'app')), MAX_HOLD_MS);
    return () => { cancelAnimationFrame(raf); cancelAnimationFrame(raf2); window.clearTimeout(failsafe); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Not ready almost at once: show the logo (fade in).
  useEffect(() => {
    if (stage !== 'blank' || ready) return;
    const t = window.setTimeout(() => {
      setStage('logo');
      report('logo');
      requestAnimationFrame(() => setShown(true));
    }, SKIP_LOGO_MS);
    return () => window.clearTimeout(t);
  }, [stage, ready]);

  // Ready: leave at once (no logo yet / Reduce Motion) or after a short fade.
  useEffect(() => {
    if (!ready || (stage !== 'blank' && stage !== 'logo')) return;
    if (stage === 'blank' || reduce.current) { setStage('app'); return; }
    setStage('leaving');
    report('leaving');
  }, [ready, stage]);
  useEffect(() => {
    if (stage !== 'leaving') return;
    const t = window.setTimeout(() => setStage('app'), EXIT_MS);
    return () => window.clearTimeout(t);
  }, [stage]);

  useEffect(() => { if (stage === 'app' && startedHere.current) report('app'); }, [stage]);

  if (stage === 'app') return null;
  const fade = !reduce.current;
  return (
    <div
      data-testid="launch-reveal"
      data-stage={stage}
      aria-hidden
      className="fixed inset-0 z-[200] flex items-center justify-center"
      style={{
        backgroundColor: isDark() ? DARK_BACKGROUND : LIGHT_BACKGROUND,
        opacity: stage === 'leaving' ? 0 : 1,
        transition: fade ? `opacity ${EXIT_MS}ms ease-out` : 'none',
        pointerEvents: stage === 'leaving' ? 'none' : 'auto',
      }}
    >
      <div
        className="flex flex-col items-center gap-3"
        style={{ opacity: stage === 'logo' || stage === 'leaving' ? (shown || !fade ? 1 : 0) : 0, transition: fade ? `opacity ${REVEAL_MS}ms ease-out` : 'none' }}
        data-testid="launch-logo"
      >
        <img src={logo} alt="" width={88} height={88} className="h-[88px] w-[88px] object-contain" />
        <span className="font-wordmark text-2xl font-semibold text-foreground">Afiyeat</span>
      </div>
    </div>
  );
}
