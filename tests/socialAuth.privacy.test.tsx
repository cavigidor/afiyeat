import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render, waitFor } from '@testing-library/react';

const m = vi.hoisted(() => ({
  setup: 'needed' as string,
  user: { id: 'u1', identities: [] as Array<Record<string, unknown>> } as Record<string, unknown> | null,
  rpc: vi.fn(async () => ({ error: null })),
  update: vi.fn(),
  init: vi.fn(async (onToken: (t: string) => Promise<void>) => { await onToken('device-token'); }),
  signOut: vi.fn(async () => undefined),
  credentialState: vi.fn(async (_options?: unknown) => ({ state: 'authorized' })),
  resume: [] as Array<() => void>,
  native: true,
  ask: vi.fn(async (..._a: unknown[]) => 'granted'),
  sync: vi.fn(async (..._a: unknown[]) => 'granted'),
  release: vi.fn(async (..._a: unknown[]) => undefined),
}));

vi.mock('@/contexts/AuthContext', () => ({ useAuth: () => ({ user: m.user, signOut: m.signOut }) }));
vi.mock('@/contexts/AccountSetupContext', () => ({ useAccountSetup: () => ({ status: m.setup }) }));
vi.mock('@/lib/native', () => ({ isNative: () => m.native, getPushPermission: async () => 'granted' }));
// CP10: the CP8/CP9 registration module, observed rather than run.
vi.mock('@/lib/pushPermission', () => ({
  askForPushPermissionOnFirstLaunch: (...a: unknown[]) => m.ask(...a),
  syncPushRegistration: (...a: unknown[]) => m.sync(...a),
  releaseThisDevice: (...a: unknown[]) => m.release(...a),
  getRememberedDeviceToken: () => null,
}));
vi.mock('@capacitor/core', async (orig) => ({ ...(await orig<object>()), Capacitor: { getPlatform: () => 'ios' } }));
vi.mock('@capacitor/app', () => ({
  App: { addListener: (_e: string, cb: () => void) => { m.resume.push(cb); return Promise.resolve({ remove: vi.fn() }); } },
}));
vi.mock('@/integrations/supabase/client', () => ({
  supabase: {
    rpc: (...args: unknown[]) => m.rpc(...(args as [])),
    from: () => ({ update: (v: unknown) => { m.update(v); return { eq: async () => ({ error: null }) }; } }),
  },
}));
vi.mock('@/lib/socialAuth/nativeAuth', async (orig) => ({
  ...(await orig<object>()),
  AfiyeatAuth: { getAppleCredentialState: (o: unknown) => m.credentialState(o as never) },
}));
vi.mock('sonner', () => ({ toast: Object.assign(vi.fn(), { error: vi.fn(), success: vi.fn() }) }));

import { PushNotificationManager } from '@/components/shared/PushNotificationManager';
import { AppleCredentialWatcher } from '@/components/auth/AppleCredentialWatcher';

beforeEach(() => {
  vi.clearAllMocks();
  m.setup = 'needed';
  m.native = true;
  m.user = { id: 'u1', identities: [] };
  m.resume = [];
});

describe('nothing is registered or written before setup is finished (CP8/CP9 manager)', () => {
  it('a new Apple/Google account in setup: the first-launch iOS dialog still shows, but no token is claimed and no timezone written', async () => {
    render(<PushNotificationManager />);
    await waitFor(() => expect(m.ask).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(m.sync).toHaveBeenCalled());
    expect(m.sync.mock.calls.every((c) => c[0] === null)).toBe(true); // syncs as "nobody signed in": never claims
    expect(m.update).not.toHaveBeenCalled();
  });

  it('claims for the account and writes the timezone once setup is complete (as for every email account)', async () => {
    m.setup = 'complete';
    render(<PushNotificationManager />);
    await waitFor(() => expect(m.sync).toHaveBeenCalledWith('u1'));
    expect(m.update).toHaveBeenCalledWith({ timezone: expect.any(String) });
  });

  it('finishing setup then starts registration for that account', async () => {
    const view = render(<PushNotificationManager />);
    await waitFor(() => expect(m.sync).toHaveBeenCalledWith(null));
    m.setup = 'complete';
    view.rerender(<PushNotificationManager />);
    await waitFor(() => expect(m.sync).toHaveBeenCalledWith('u1'));
  });
});

describe('Sign in with Apple turned off in Settings (TN3194)', () => {
  const appleUser = { id: 'u1', identities: [{ provider: 'apple', id: 'apple-sub', identity_data: { sub: 'apple-sub' } }] };

  it('signs out when Apple reports the credential revoked, on launch or on return to the app', async () => {
    m.user = appleUser;
    render(<AppleCredentialWatcher />);
    await waitFor(() => expect(m.credentialState).toHaveBeenCalledWith({ user: 'apple-sub' }));
    expect(m.signOut).not.toHaveBeenCalled();
    m.credentialState.mockResolvedValueOnce({ state: 'revoked' });
    m.resume.forEach((cb) => cb());
    await waitFor(() => expect(m.signOut).toHaveBeenCalledTimes(1));
  });

  it('"not found" (a different Apple Account on this iPhone) does not sign out', async () => {
    m.user = appleUser;
    m.credentialState.mockResolvedValue({ state: 'notFound' });
    render(<AppleCredentialWatcher />);
    await waitFor(() => expect(m.credentialState).toHaveBeenCalled());
    expect(m.signOut).not.toHaveBeenCalled();
  });

  it('does nothing for accounts without Apple, or on the website', async () => {
    render(<AppleCredentialWatcher />);
    m.user = appleUser;
    m.native = false;
    render(<AppleCredentialWatcher />);
    await new Promise((r) => setTimeout(r, 20));
    expect(m.credentialState).not.toHaveBeenCalled();
  });
});
