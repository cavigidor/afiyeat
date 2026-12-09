// App side of CP8 notifications: first-launch permission, registration and
// account isolation, tap routing, and the Profile settings card. Capacitor's
// push plugin and Supabase are fakes; nothing is registered or sent.
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';

type Listener = (arg: unknown) => unknown;
const h = vi.hoisted(() => ({
  native: true,
  permission: 'prompt' as 'prompt' | 'granted' | 'denied',
  answer: 'granted' as 'granted' | 'denied',
  requests: 0,
  registers: 0,
  removeAll: 0,
  cleared: 0,
  claimGate: null as Promise<void> | null,
  listeners: new Map<string, Set<(arg: unknown) => unknown>>(),
  rpc: [] as [string, Record<string, unknown>][],
  rpcFail: false,
  deletes: [] as string[],
  session: 'u1' as string | null,
  user: { id: 'u1' } as { id: string } | null,
  authLoading: false,
  consents: [] as string[] | 'missing',
  pushEnabled: null as boolean | null,
  writes: [] as [string, unknown][],
}));

vi.mock('@capacitor/core', () => ({ Capacitor: { isNativePlatform: () => h.native, getPlatform: () => (h.native ? 'ios' : 'web') } }));
vi.mock('@capacitor/push-notifications', () => ({
  PushNotifications: {
    checkPermissions: async () => ({ receive: h.permission }),
    requestPermissions: async () => { h.requests++; h.permission = h.answer; return { receive: h.answer }; },
    register: async () => { h.registers++; },
    removeAllListeners: async () => { h.removeAll++; h.listeners.clear(); },
    removeAllDeliveredNotifications: async () => { h.cleared++; },
    addListener: async (name: string, fn: Listener) => {
      if (!h.listeners.has(name)) h.listeners.set(name, new Set());
      h.listeners.get(name)!.add(fn);
      return { remove: async () => { h.listeners.get(name)?.delete(fn); } };
    },
  },
}));
vi.mock('@capacitor/app', () => ({ App: { addListener: async () => ({ remove: async () => undefined }) } }));
vi.mock('@/contexts/AuthContext', () => ({ useAuth: () => ({ user: h.user, loading: h.authLoading }) }));
// CP10: email/complete accounts register as before (setup gating is tested in socialAuth.privacy).
vi.mock('@/contexts/AccountSetupContext', () => ({ useAccountSetup: () => ({ status: h.user ? 'complete' : 'signed-out' }) }));
vi.mock('@/integrations/supabase/client', () => {
  const table = (name: string) => {
    const q: Record<string, unknown> = {};
    const filters: [string, unknown][] = [];
    const result = () => {
      if (name === 'notification_consents') {
        if (h.consents === 'missing') return { data: null, error: { code: 'PGRST205', message: "Could not find the table 'public.notification_consents' in the schema cache" } };
        return { data: h.consents.map((k) => ({ push_kind: k })), error: null };
      }
      if (name === 'notification_settings') return { data: h.pushEnabled === null ? null : { push_enabled: h.pushEnabled }, error: null };
      return { data: null, error: null };
    };
    Object.assign(q, {
      select: () => q,
      eq: (c: string, v: unknown) => { filters.push([c, v]); return q; },
      in: () => q,
      maybeSingle: async () => result(),
      then: (res: (v: unknown) => void) => res(result()),
      delete: () => { const d = { eq: async (_c: string, v: string) => { h.deletes.push(v); return { error: null }; }, in: async () => ({ error: null }) }; Object.assign(d, { eq: (c: string, v: string) => { h.deletes.push(v); const r = { in: async () => ({ error: null }), then: (res: (v: unknown) => void) => res({ error: null }) }; return r; } }); return d; },
      upsert: async (rows: unknown) => { h.writes.push([name, rows]); return { error: null }; },
      update: () => ({ eq: async () => ({ error: null }) }),
    });
    return q;
  };
  return {
    supabase: {
      from: table,
      rpc: async (fn: string, args: Record<string, unknown>) => {
        if (fn === 'claim_device_token' && h.claimGate) await h.claimGate;
        h.rpc.push([fn, args]);
        if (h.rpcFail) throw new Error('offline');
        return { error: null };
      },
      auth: { getSession: async () => ({ data: { session: h.session ? { user: { id: h.session } } : null } }) },
    },
  };
});

import {
  askForPushPermissionOnFirstLaunch,
  getRememberedDeviceToken,
  releaseThisDevice,
  resetPushPermissionStateForTests,
  syncPushRegistration,
} from '@/lib/pushPermission';
import { NotificationTapRouter } from '@/components/shared/NotificationTapRouter';
import { NotificationSettingsCard } from '@/components/shared/NotificationSettingsCard';
import { recipientTag } from '@/lib/pushRoutes';

const TOKEN = 'f'.repeat(64);
const emit = async (name: string, arg: unknown) => {
  for (const fn of [...(h.listeners.get(name) ?? [])]) await fn(arg);
};

beforeEach(() => {
  localStorage.clear();
  resetPushPermissionStateForTests();
  Object.assign(h, {
    native: true, permission: 'prompt', answer: 'granted', requests: 0, registers: 0, removeAll: 0, cleared: 0, claimGate: null,
    rpcFail: false, session: 'u1', user: { id: 'u1' }, authLoading: false, consents: [], pushEnabled: null,
  });
  h.listeners.clear(); h.rpc.length = 0; h.deletes.length = 0; h.writes.length = 0;
});

describe('first-launch permission', () => {
  it("shows Apple's dialog once, and never again after Allow or Don't Allow", async () => {
    h.answer = 'denied';
    expect(await askForPushPermissionOnFirstLaunch()).toBe('denied');
    expect(await askForPushPermissionOnFirstLaunch()).toBe('denied');
    expect(h.requests).toBe(1);
  });

  it('does not ask again on a new launch even if iOS still reports "not asked"', async () => {
    await askForPushPermissionOnFirstLaunch();
    h.permission = 'prompt';
    await askForPushPermissionOnFirstLaunch();
    expect(h.requests).toBe(1);
  });

  it('never asks on the web', async () => {
    h.native = false;
    expect(await askForPushPermissionOnFirstLaunch()).toBe('unsupported');
    expect(h.requests).toBe(0);
  });
});

describe('registration and account isolation', () => {
  it('granted + signed in: registers and claims the token for this account', async () => {
    h.permission = 'granted';
    await syncPushRegistration('u1');
    expect(h.registers).toBe(1);
    await emit('registration', { value: TOKEN });
    expect(h.rpc).toContainEqual(['claim_device_token', { p_token: TOKEN, p_platform: 'ios' }]);
    expect(getRememberedDeviceToken()).toBe(TOKEN);
  });

  it('never clears other listeners: the tap listener survives every sync', async () => {
    h.permission = 'granted';
    const tap = vi.fn();
    const { PushNotifications } = await import('@capacitor/push-notifications');
    await PushNotifications.addListener('pushNotificationActionPerformed', tap);
    await syncPushRegistration('u1');
    await syncPushRegistration('u1');
    expect(h.removeAll).toBe(0);
    expect(h.listeners.get('pushNotificationActionPerformed')?.size).toBe(1);
    expect(h.listeners.get('registration')?.size).toBe(1); // replaced, not stacked
  });

  it("Don't Allow (or permission turned off later): this device's token is released", async () => {
    h.permission = 'granted';
    await syncPushRegistration('u1');
    await emit('registration', { value: TOKEN });
    h.permission = 'denied';
    await syncPushRegistration('u1');
    expect(h.rpc).toContainEqual(['release_device_token', { p_token: TOKEN, p_user_id: 'u1' }]);
    expect(getRememberedDeviceToken()).toBeNull();
  });

  it('a token arriving after the account changed is not claimed for the wrong account', async () => {
    h.permission = 'granted';
    await syncPushRegistration('u1');
    h.session = 'u2'; // switched before APNs answered
    await emit('registration', { value: TOKEN });
    expect(h.rpc.filter(([fn]) => fn === 'claim_device_token')).toEqual([]);
  });

  it('switching accounts claims the token for the new account', async () => {
    h.permission = 'granted';
    await syncPushRegistration('u1');
    await emit('registration', { value: TOKEN });
    h.session = 'u2';
    await syncPushRegistration('u2');
    await emit('registration', { value: TOKEN });
    expect(h.rpc.filter(([fn]) => fn === 'claim_device_token')).toHaveLength(2);
  });

  it('a new APNs token releases the old one', async () => {
    h.permission = 'granted';
    await syncPushRegistration('u1');
    await emit('registration', { value: TOKEN });
    await emit('registration', { value: 'e'.repeat(64) });
    expect(h.rpc).toContainEqual(['release_device_token', { p_token: TOKEN, p_user_id: 'u1' }]);
  });

  it('sign-out while offline: the release (token + account) is retried on the next launch', async () => {
    localStorage.setItem('afiyeat.push_device_token', TOKEN);
    localStorage.setItem('afiyeat.push_device_token_owner', 'u1');
    h.rpcFail = true;
    await releaseThisDevice();
    expect(JSON.parse(localStorage.getItem('afiyeat.push_tokens_to_release')!)).toEqual([{ token: TOKEN, userId: 'u1' }]);
    h.rpcFail = false;
    h.permission = 'granted';
    await syncPushRegistration(null);
    expect(h.rpc.filter(([fn, a]) => fn === 'release_device_token' && a.p_token === TOKEN && a.p_user_id === 'u1')).toHaveLength(2);
    expect(localStorage.getItem('afiyeat.push_tokens_to_release')).toBeNull();
  });

  it('CP9: a pending release always runs before a new claim in the same sync', async () => {
    localStorage.setItem('afiyeat.push_tokens_to_release', JSON.stringify([{ token: TOKEN, userId: 'old' }]));
    h.permission = 'granted';
    h.session = 'u2';
    await syncPushRegistration('u2');
    await emit('registration', { value: TOKEN });
    const order = h.rpc.map(([fn, a]) => `${fn}:${a.p_user_id ?? 'me'}`);
    expect(order).toEqual(['release_device_token:old', 'claim_device_token:me']);
  });

  it('CP9: signing out while a claim is in flight waits for it, then releases what it claimed', async () => {
    h.permission = 'granted';
    await syncPushRegistration('u1');
    let open!: () => void;
    h.claimGate = new Promise((r) => { open = r; });
    const registering = emit('registration', { value: TOKEN });
    await new Promise((r) => setTimeout(r, 5));
    h.session = null; // signed out mid-claim
    const signingOut = releaseThisDevice();
    open();
    await registering;
    await signingOut;
    const calls = h.rpc.map(([fn]) => fn);
    expect(calls).toEqual(['claim_device_token', 'release_device_token']);
    expect(h.rpc[1][1]).toEqual({ p_token: TOKEN, p_user_id: 'u1' });
    expect(getRememberedDeviceToken()).toBeNull();
  });

  it('CP9: signing out clears notifications already shown for that account', async () => {
    localStorage.setItem('afiyeat.push_device_token', TOKEN);
    localStorage.setItem('afiyeat.push_device_token_owner', 'u1');
    await releaseThisDevice();
    expect(h.cleared).toBe(1);
  });
});

function Where() {
  const loc = useLocation();
  return <p data-testid="where">{loc.pathname}</p>;
}
const renderTap = () => render(
  <MemoryRouter initialEntries={['/profile']}>
    <NotificationTapRouter />
    <Routes><Route path="*" element={<Where />} /></Routes>
  </MemoryRouter>,
);
const tap = (data: Record<string, unknown>) => act(async () => { await emit('pushNotificationActionPerformed', { notification: { data } }); });

describe('tapping a notification', () => {
  it('daily pushes open Explore; social ones open the person or list', async () => {
    renderTap();
    await waitFor(() => expect(h.listeners.get('pushNotificationActionPerformed')?.size).toBe(1));
    const rcpt = await recipientTag('u1');
    await tap({ type: 'morning_explore', rcpt });
    await waitFor(() => expect(screen.getByTestId('where').textContent).toBe('/explore'));
    await tap({ type: 'new_follower', follower_id: '22222222-2222-4222-8222-222222222222', rcpt });
    await waitFor(() => expect(screen.getByTestId('where').textContent).toBe('/u/22222222-2222-4222-8222-222222222222'));
  });

  it("a push meant for another account opens nothing of it, just Explore", async () => {
    renderTap();
    await waitFor(() => expect(h.listeners.get('pushNotificationActionPerformed')?.size).toBe(1));
    await tap({ type: 'shared_list_activity', list_id: '33333333-3333-4333-8333-333333333333', rcpt: await recipientTag('someone-else') });
    await waitFor(() => expect(screen.getByTestId('where').textContent).toBe('/explore'));
  });

  it('a tap that launched the app waits for sign-in state', async () => {
    h.authLoading = true;
    const view = renderTap();
    await waitFor(() => expect(h.listeners.get('pushNotificationActionPerformed')?.size).toBe(1));
    const rcpt = await recipientTag('u1');
    await tap({ type: 'follow_accepted', following_id: '22222222-2222-4222-8222-222222222222', rcpt });
    expect(screen.getByTestId('where').textContent).toBe('/profile');
    h.authLoading = false;
    view.rerender(
      <MemoryRouter initialEntries={['/profile']}>
        <NotificationTapRouter />
        <Routes><Route path="*" element={<Where />} /></Routes>
      </MemoryRouter>,
    );
    await waitFor(() => expect(screen.getByTestId('where').textContent).toBe('/u/22222222-2222-4222-8222-222222222222'));
  });
});

const renderCard = () => render(
  <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
    <MemoryRouter><NotificationSettingsCard /></MemoryRouter>
  </QueryClientProvider>,
);
const switchFor = (name: RegExp) => screen.getByRole('switch', { name });

describe('Profile > Notifications', () => {
  it('daily ideas are off by default; push notifications on; permission shown', async () => {
    h.permission = 'granted';
    renderCard();
    await waitFor(() => expect(screen.getByTestId('push-permission-status').textContent).toBe('Allowed'));
    expect(switchFor(/Daily ideas/).getAttribute('aria-checked')).toBe('false');
    expect(switchFor(/Push notifications/).getAttribute('aria-checked')).toBe('true');
    expect(screen.queryByRole('switch', { name: /Good morning fun fact/ })).toBeNull();
  });

  it('opting in records consent for all three, each can be switched off, and all can be withdrawn', async () => {
    h.permission = 'granted';
    renderCard();
    await waitFor(() => switchFor(/Daily ideas/));
    fireEvent.click(switchFor(/Daily ideas/));
    await waitFor(() => expect(h.writes.find(([t]) => t === 'notification_consents')).toBeTruthy());
    const rows = h.writes.find(([t]) => t === 'notification_consents')![1] as { push_kind: string; consent_version: string }[];
    expect(rows.map((r) => r.push_kind)).toEqual(['good_morning_fun_fact', 'morning_explore', 'evening_explore']);
    expect(rows.every((r) => r.consent_version === '2026-11-18')).toBe(true);
    for (const name of [/Good morning fun fact/, /Explore your city/, /Evening exploring/]) {
      expect(switchFor(name).getAttribute('aria-checked')).toBe('true');
    }
    fireEvent.click(switchFor(/Evening exploring/));
    await waitFor(() => expect(switchFor(/Evening exploring/).getAttribute('aria-checked')).toBe('false'));
    expect(h.deletes).toContain('u1');
    fireEvent.click(switchFor(/Daily ideas/));
    await waitFor(() => expect(screen.queryByRole('switch', { name: /Good morning fun fact/ })).toBeNull());
  });

  it('the account-wide switch saves off, and says daily ideas are paused', async () => {
    h.consents = ['good_morning_fun_fact'];
    renderCard();
    await waitFor(() => switchFor(/Push notifications/));
    fireEvent.click(switchFor(/Push notifications/));
    await waitFor(() => expect(h.writes).toContainEqual(['notification_settings', { user_id: 'u1', push_enabled: false }]));
    expect(screen.getByText('Daily ideas are paused while push notifications are off.')).toBeTruthy();
  });

  it("Don't Allow: says Off and links to iPhone Settings", async () => {
    h.permission = 'denied';
    renderCard();
    await waitFor(() => expect(screen.getByTestId('push-permission-status').textContent).toBe('Off'));
    expect(screen.getByRole('button', { name: 'Open iPhone Settings' })).toBeTruthy();
  });

  it('before the database update: on the phone only the permission part shows; on the web nothing', async () => {
    h.consents = 'missing';
    h.permission = 'denied';
    const a = renderCard();
    await waitFor(() => expect(screen.getByTestId('push-permission-status').textContent).toBe('Off'));
    await waitFor(() => expect(screen.queryByRole('switch')).toBeNull());
    a.unmount();
    h.native = false;
    const b = renderCard();
    await act(async () => { await new Promise((r) => setTimeout(r, 30)); });
    expect(b.container.textContent).toBe('');
  });
});

describe('ending up signed out by any route', () => {
  it('an expired or revoked session releases this phone, so the old account stops reaching it', async () => {
    const { PushNotificationManager } = await import('@/components/shared/PushNotificationManager');
    localStorage.setItem('afiyeat.push_permission_asked', 'yes');
    localStorage.setItem('afiyeat.push_device_token', TOKEN);
    localStorage.setItem('afiyeat.push_device_token_owner', 'u1');
    h.permission = 'granted';
    const view = render(<PushNotificationManager />);
    await waitFor(() => expect(h.registers).toBeGreaterThan(0));
    h.user = null;
    h.session = null;
    view.rerender(<PushNotificationManager />);
    await waitFor(() => expect(h.rpc).toContainEqual(['release_device_token', { p_token: TOKEN, p_user_id: 'u1' }]));
    expect(getRememberedDeviceToken()).toBeNull();
  });
});
