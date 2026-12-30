// Exercise the actual App provider order, router and guards with synthetic native events.
// Replace destination bodies and background services so there is no network or push registration.
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, expect, it, vi } from 'vitest';
import App from '@/App';
import { recipientTag } from '@/lib/pushRoutes';

const h = vi.hoisted(() => ({
  session: vi.fn(), url: '', tap: null as null | ((n: unknown) => void),
}));
vi.mock('@/lib/native', async (original) => ({
  ...await original<typeof import('@/lib/native')>(), isNative: () => true,
  configureStatusBar: vi.fn(), hideSplashScreen: vi.fn(),
}));
vi.mock('@capacitor/app', () => ({ App: {
  getLaunchUrl: async () => ({ url: h.url }), addListener: async () => ({ remove: vi.fn() }),
} }));
vi.mock('@capacitor/push-notifications', () => ({ PushNotifications: {
  addListener: async (_: string, fn: typeof h.tap) => { h.tap = fn; return { remove: vi.fn() }; },
} }));
vi.mock('@/integrations/supabase/client', () => ({ supabase: {
  rpc: vi.fn(),
  auth: { getSession: h.session, onAuthStateChange: () => ({ data: { subscription: { unsubscribe: vi.fn() } } }) },
  from: () => ({ select: () => ({ eq: () => ({
    maybeSingle: async () => ({ data: null }), limit: async () => ({ data: [] }),
  }) }) }),
} }));
vi.mock("@/components/ui/sonner", () => ({ Toaster: () => null }));
vi.mock('@/components/shared/PushNotificationManager', () => ({ PushNotificationManager: () => null }));
vi.mock('@/components/auth/AppleCredentialWatcher', () => ({ AppleCredentialWatcher: () => null }));
vi.mock('@/components/achievements/AchievementWatcher', () => ({ AchievementWatcher: () => null }));
vi.mock('@/components/layout/BottomTabBar', () => ({ BottomTabBar: () => null }));
vi.mock('@/pages/Explore', () => ({ default: () => <p>Explore screen</p> }));
vi.mock('@/pages/Activity', () => ({ default: () => <p>Activity screen</p> }));
vi.mock('@/pages/PublicProfile', () => ({ default: () => <p>Member profile</p> }));
vi.mock('@/pages/AfiyeatPicks', () => ({ AfiyeatPicksPage: () => <p>Guest picks</p>, OfficialCollectionPage: () => null }));

const me = { user: { id: 'owner', app_metadata: { provider: 'email' } } };
beforeEach(() => {
  history.replaceState(null, '', '/');
  h.url = '';
  h.tap = null;
  h.session.mockReset();
  localStorage.clear();
  window.scrollTo = vi.fn();
  vi.stubGlobal('ResizeObserver', class { observe() {} unobserve() {} disconnect() {} });
});

it.each([[me, 'Explore screen'], [null, 'Guest picks']] as const)('cold native root after session resolution %j', async (session, text) => {
  h.session.mockResolvedValue({ data: { session } });
  render(<App />);
  expect(await screen.findByText(text)).toBeTruthy();
});

it('holds an expired session without opening private tabs until a retry resolves', async () => {
  h.session.mockResolvedValueOnce({ data: { session: { ...me, expires_at: 1 } } })
    .mockResolvedValue({ data: { session: null } });
  render(<App />);
  await screen.findByTestId('session-recovery');
  expect(screen.queryByText('Explore screen')).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: /try again/i }));
  expect(await screen.findByText('Guest picks')).toBeTruthy();
});

it('opens a cold universal link after a failed refresh and retry', async () => {
  h.url = 'https://afiyeat.com/u/11111111-1111-4111-8111-111111111111';
  h.session.mockRejectedValueOnce(Error('offline')).mockResolvedValue({ data: { session: me } });
  render(<App />);
  await screen.findByTestId('session-recovery');
  await waitFor(() => expect(location.pathname).toContain('/u/'));
  expect(screen.queryByText('Member profile')).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: /try again/i }));
  expect(await screen.findByText('Member profile')).toBeTruthy();
});

it('holds a recipient-matched tap through session recovery', async () => {
  h.session.mockResolvedValueOnce({ error: Error('offline') }).mockResolvedValue({ data: { session: me } });
  render(<App />);
  await screen.findByTestId('session-recovery');
  await waitFor(() => expect(h.tap).toBeTruthy());
  const rcpt = await recipientTag('owner');
  act(() => h.tap!({ notification: { data: { type: 'follow_request', rcpt } } }));
  expect(screen.queryByText('Activity screen')).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: /try again/i }));
  expect(await screen.findByText('Activity screen')).toBeTruthy();
});

it('requires setup before showing a deep-linked profile to a new social user', async () => {
  history.replaceState(null, '', '/u/other');
  h.session.mockResolvedValue({ data: { session: { user: { id: 'new', app_metadata: { provider: 'apple' } } } } });
  render(<App />);
  expect(await screen.findByText('Finish setting up your account')).toBeTruthy();
  expect(screen.queryByText('Member profile')).toBeNull();
});
