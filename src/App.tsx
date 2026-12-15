import { lazy, Suspense, useEffect, useState } from "react";
import { configureStatusBar, hideSplashScreen } from "@/lib/native";
import { LaunchReveal, launchRevealEnabled } from "@/components/layout/LaunchReveal";
import { SessionGate } from "@/components/auth/SessionGate";
import { useAuth } from "@/contexts/AuthContext";
import { claimPendingReferral, readPendingReferral, type ReferrerInfo } from "@/lib/passport";
import { InvitedByDialog } from "@/components/passport/InvitedByDialog";
import { Toaster as Sonner } from "@/components/ui/sonner";
import { TooltipProvider } from "@/components/ui/tooltip";
import { QueryClientProvider } from "@tanstack/react-query";
import { BrowserRouter, HashRouter, Routes, Route, Navigate, useLocation } from "react-router-dom";
import { useScreenTransition } from "@/lib/motion/useScreenTransition";
import { AuthProvider } from "@/contexts/AuthContext";
import { PushNotificationManager } from "@/components/shared/PushNotificationManager";
import { NotificationTapRouter } from "@/components/shared/NotificationTapRouter";
import { BottomTabBar } from "@/components/layout/BottomTabBar";
import { PersistentTabs } from "@/components/layout/PersistentTabs";
import { AccountBoundary } from "@/components/layout/AccountBoundary";
import Index from "./pages/Index";
import Auth from "./pages/Auth";
import AuthCallback from "./pages/AuthCallback";
import { AccountSetupProvider, useAccountSetup } from "@/contexts/AccountSetupContext";
import { AccountSetupGate } from "@/components/auth/AccountSetupGate";
import { AppleCredentialWatcher } from "@/components/auth/AppleCredentialWatcher";
import Search from "./pages/Search";
import PublicProfile from "./pages/PublicProfile";
import PublicListDetail from "./pages/PublicListDetail";
import { GuestListPage, GuestPeoplePage, GuestProfilePage } from "./pages/Guest";
import { GuestIntentJanitor } from "@/components/guest/GuestIntentJanitor";
import DiscoverableListPage from "./pages/DiscoverableList";
import { AfiyeatPicksPage, OfficialCollectionPage } from "./pages/AfiyeatPicks";

import MyList from "./pages/MyList";
import CustomListDetail from "./pages/CustomListDetail";
import SharedListDetailPage from "./pages/SharedListDetail";
import Profile from "./pages/Profile";
import Passport from "./pages/Passport";
import Invite from "./pages/Invite";
import PublicRestaurant from "./pages/PublicRestaurant";
import PublicRecipe from "./pages/PublicRecipe";
import { ReferralCapture } from "@/components/sharing/ReferralCapture";
import { NativeLinkRouter } from "@/components/shared/NativeLinkRouter";
import NotFound from "./pages/NotFound";
import RecipesScreen from "./pages/RecipesScreen";
import Achievements from "./pages/Achievements";
import MyPassport from "./pages/MyPassport";
import ShapeAfiyeat from "./pages/ShapeAfiyeat";
import { AchievementWatcher } from "@/components/achievements/AchievementWatcher";
import { RECIPES_PATH } from "@/lib/navigation";
import Terms from "./pages/Terms";
import Privacy from "./pages/Privacy";
import Support from "./pages/Support";
import Moderation from "./pages/Moderation";
import { installForegroundRefresh, queryClient } from "@/lib/queryClient";

// The query cache and CP20 foreground refresh live in lib/queryClient.
installForegroundRefresh();

// Paths PersistentTabs owns (see PersistentTabs.tsx) - their <Route> below
// renders null, so there's nothing worth animating a fade-in for and no
// point remounting the wrapper div when bouncing between them.
const PERSISTENT_TAB_PATHS = new Set(['/explore', '/my-lists', '/activity', '/friends']);

// Restrained fade+slight-rise on every "real" (non-persistent-tab) route
// change, so navigating to a detail screen, profile, etc. feels like a
// deliberate transition rather than an instant, jarring swap - see the
// route-fade-in keyframes in index.css. Kept out of the persistent tabs
// entirely since those already switch instantly (no remount at all) and a
// wrapping animation would just add pointless motion on top of that.
/**
 * CP17: one route, two screens - the guest one without an account, the ordinary one with. Nothing renders
 * until the session is known, so a signed-in person never sees (or fetches) the guest version.
 */
function GuestAware({ guest, member }: { guest: React.ReactNode; member: React.ReactNode }) {
  const { user, loading } = useAuth();
  if (loading) return null;
  return <>{user ? member : guest}</>;
}

function AnimatedRoutes() {
  const location = useLocation();
  const fadeKey = PERSISTENT_TAB_PATHS.has(location.pathname) ? 'tab' : location.pathname;
  // CP23: with the proposed motion system, deeper screens enter in the direction of travel (and the
  // route-fade-in above is switched off in CSS); otherwise nothing changes.
  const screen = useScreenTransition('route', fadeKey);

  return (
    <div key={fadeKey} ref={screen} className="route-fade-in">
      <Routes>
        <Route path="/" element={<Index />} />
        <Route path="/auth" element={<Auth />} />
        {/* Finishes a website Sign in with Apple / Continue with Google
            (see public/auth-callback.html and lib/socialAuth). */}
        <Route path="/auth/callback" element={<AuthCallback />} />
        {/* Dashboard.tsx was an earlier, less complete version of this
            same page (no edit-after-mark-visited flow, no duplicate
            check, no type ordering, etc.) that MyList.tsx has since
            fully superseded - redirect rather than maintain two
            divergent copies of the same screen. */}
        <Route path="/dashboard" element={<Navigate to="/my-list" replace />} />
        {/* Home was folded into Explore (CP3); old links and bookmarks land there. */}
        <Route path="/home" element={<Navigate to="/explore" replace />} />
        <Route path="/activity" element={null} />
        <Route path="/friends" element={null} />
        <Route path="/search" element={<Search />} />
        <Route path="/explore" element={null} />
        {/* CP17: without an account these read only what owners opened to guests (src/pages/Guest.tsx). */}
        <Route path="/u/:userId" element={<GuestAware guest={<GuestProfilePage />} member={<PublicProfile />} />} />
        <Route path="/u/:userId/lists/:listId" element={<GuestAware guest={<GuestListPage />} member={<PublicListDetail />} />} />
        <Route path="/people" element={<GuestAware guest={<GuestPeoplePage />} member={<Navigate to="/search" replace />} />} />
        {/* A list shared anonymously: reached by its discovery token, never
            by its id or its owner. Signed-in only. */}
        <Route path="/lists/discover/:token" element={<DiscoverableListPage />} />
        <Route path="/picks" element={<AfiyeatPicksPage />} />
        <Route path="/picks/:listId" element={<OfficialCollectionPage />} />

        {/* Foodie was the app's first tab and, with News switched off,
            was just Recipes. Recipes now lives in Explore -> Food, and Home
            is the starting screen. News and Recipes were top-level routes
            before Foodie existed. All three redirect so old links,
            bookmarks and history entries land in the right place. */}
        <Route path="/news" element={<Navigate to={RECIPES_PATH} replace />} />
        <Route path="/recipes" element={<RecipesScreen />} />
        <Route path="/foodie" element={<Navigate to={RECIPES_PATH} replace />} />
        <Route path="/my-list" element={<MyList />} />
        <Route path="/my-lists" element={null} />
        {/* No blank lists (CP2): an old "new list" link opens the preset picker. */}
        <Route path="/my-lists/new" element={<Navigate to="/my-lists?create=1" replace />} />
        {/* Shared (two-person) lists live under Lists. They used to open
            inside Friends -> Shared Lists; Friends forwards old links. */}
        <Route path="/my-lists/shared/:listId" element={<SharedListDetailPage />} />
        <Route path="/my-lists/:listId" element={<CustomListDetail />} />
        <Route path="/profile" element={<Profile />} />
        <Route path="/passport" element={<Passport />} />
        <Route path="/achievements" element={<Achievements />} />
        <Route path="/my-passport" element={<MyPassport />} />
        <Route path="/shape-afiyeat" element={<ShapeAfiyeat />} />
        {/* Invite links resolve here, park the code and redirect - see
            Invite.tsx. Kept outside PersistentTabs since it's a
            pass-through, not a screen. */}
        <Route path="/invite/:code" element={<Invite />} />
        {/* Single shared restaurant / recipe - what a friend lands on when
            someone sends them one. Both work without an account. */}
        <Route path="/r/:id" element={<PublicRestaurant />} />
        <Route path="/recipe/:id" element={<PublicRecipe />} />
        <Route path="/terms" element={<Terms />} />
        <Route path="/privacy" element={<Privacy />} />
        <Route path="/support" element={<Support />} />
        <Route path="/moderation" element={<Moderation />} />
        <Route path="*" element={<NotFound />} />
      </Routes>
    </div>
  );
}

/**
 * Owns the native launch handover: keeps the splash screen up until the
 * session check has finished, so the splash gives way to a populated
 * screen rather than to an empty shell that then fills in.
 *
 * Lives inside AuthProvider (it needs useAuth) and renders nothing.
 */
/**
 * Claims a parked invite code once the user has an account.
 *
 * Runs on every sign-in rather than only on sign-up, because the signup
 * flow can round-trip through email verification and land back here as a
 * fresh session. Every rule that decides whether the claim is valid -
 * including "is this account actually new" - lives in claim_referral on
 * the server, so calling it redundantly is safe and simply gets rejected.
 */
function ReferralClaimer() {
  const { user } = useAuth();
  // A new Apple/Google account claims only once it has finished setup, so
  // an account that's abandoned at setup (or removed there because the
  // person meant to use an existing one) never uses up the invite.
  const { status: setupStatus } = useAccountSetup();
  const setupComplete = setupStatus === 'complete';
  // Set only when the server confirmed the referral - so "X invited you"
  // always names the real inviter.
  const [inviter, setInviter] = useState<ReferrerInfo | null>(null);

  useEffect(() => {
    // A welcome meant for one account must not linger into the next.
    setInviter(null);
    if (!user || !setupComplete) return;
    if (!readPendingReferral()) return;
    void claimPendingReferral().then((result) => {
      if (result.claimed && result.referrer) setInviter(result.referrer);
    });
    // Keyed on the account id, not the user object: the object is replaced
    // on every token refresh, which would otherwise close the welcome.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user?.id, setupComplete]);

  return inviter ? <InvitedByDialog inviter={inviter} onClose={() => setInviter(null)} /> : null;
}

function NativeLaunchGate() {
  // CP21: in the iPhone app the opening reveal hands over from the native launch screen itself.
  if (launchRevealEnabled()) return <LaunchReveal />;
  return <SplashUntilReady />;
}

function SplashUntilReady() {
  const { loading } = useAuth();

  // Failsafe: a hung session check must never strand someone on the splash
  // screen indefinitely. Whatever happens, hand over to the UI - a sign-in
  // screen, or even an error, beats staring at a logo forever.
  useEffect(() => {
    const failsafe = window.setTimeout(() => void hideSplashScreen(), 4000);
    return () => window.clearTimeout(failsafe);
  }, []);

  useEffect(() => {
    if (!loading) void hideSplashScreen();
  }, [loading]);

  return null;
}

// CP23A: the demo's `--motion` preview panel. VITE_DEMO is a build-time constant and other builds resolve
// the module to an empty stub, so production contains none of it.
const MotionPreview = import.meta.env.VITE_DEMO === "1" ? lazy(() => import("@/demo/motionPreview/MotionPreview")) : null;
function motionPreviewOn(): boolean {
  if (import.meta.env.VITE_DEMO !== "1") return false;
  try { return localStorage.getItem("afiyeat-demo-motion-preview") === "1"; } catch { return false; }
}

// The demo preview (vite --mode demo) is served as static files, so it routes on the URL hash.
const Router = import.meta.env.VITE_DEMO === "1" ? HashRouter : BrowserRouter;

const App = () => {
  // No permission requests here. Launch used to ask for location on every
  // cold start; each permission is now requested when its feature is used
  // (see the note in lib/native.ts).
  useEffect(() => {
    void configureStatusBar();
  }, []);

  return (
  <QueryClientProvider client={queryClient}>
    <AuthProvider>
      <AccountSetupProvider>
      <NativeLaunchGate />
      <ReferralClaimer />
      <PushNotificationManager />
      <AppleCredentialWatcher />
      <TooltipProvider>
        <Sonner />
        <Router>
          <ReferralCapture />
          {/* CP17: forgets a guest's pending action once it's stale or done with. */}
          <GuestIntentJanitor />
          {/* Opens tapped afiyeat.com links on the right screen (iOS). */}
          <NativeLinkRouter />
          {/* Opens the right screen when a notification is tapped. */}
          <NotificationTapRouter />
          {/* Drops cached data and remounts everything below when the
              signed-in account changes - see AccountBoundary.tsx. */}
          {/* CP21B: a stalled or failed launch session check shows a recovery screen with Retry here,
              instead of the app - never a blank page, never a sign-out. */}
          <SessionGate>
          <AccountBoundary>
            {/* New Apple/Google accounts pick a username and accept the
                Terms here before anything else - see AccountSetupGate. */}
            <AccountSetupGate>
            <BottomTabBar />
            {/* Renders the bottom-tab pages itself, kept mounted across
                switches instead of the normal Route mount/unmount cycle below
                (see PersistentTabs.tsx) - the matching routes for their paths
                render nothing so react-router still matches them instead of
                falling through to the catch-all NotFound. */}
            <PersistentTabs />
            {/* Achievements (CP6): recalculates after list changes and celebrates new tiers once. */}
            <AchievementWatcher />
            <AnimatedRoutes />
            {MotionPreview && motionPreviewOn() && <Suspense fallback={null}><MotionPreview /></Suspense>}
            </AccountSetupGate>
          </AccountBoundary>
          </SessionGate>
        </Router>
      </TooltipProvider>
      </AccountSetupProvider>
    </AuthProvider>
  </QueryClientProvider>
  );
};

export default App;
