import { Capacitor } from '@capacitor/core';
import { supabase } from '@/integrations/supabase/client';
import { getPushPermission, isNative, type PushPermission } from '@/lib/native';

/**
 * Notification permission and this device's registration.
 *
 * From draft PR #25 (PM decision 2026-11-18), with the CP8 account-isolation
 * changes:
 *  - On the very first launch, show Apple's own notification dialog, once.
 *    No Afiyeat screen before it, no category popup. Never asked again: after
 *    Don't Allow, Profile > Notifications points to iPhone Settings.
 *  - A device whose permission isn't granted must not keep a token on the
 *    server, so nothing (daily or social) is sent to it.
 *  - A token belongs to one account at a time. Signing out releases it
 *    (release_device_token, which works without a session, so it is retried
 *    on the next launch if the phone was offline); signing in claims it for
 *    the new account (claim_device_token).
 *  - Allowing notifications is NOT consent to the daily engagement pushes;
 *    see lib/notificationPreferences.ts.
 */

const ASKED_KEY = 'afiyeat.push_permission_asked';
const TOKEN_KEY = 'afiyeat.push_device_token';
/** A token that still has to be released from the server (sign-out while offline). */
const RELEASE_KEY = 'afiyeat.push_token_to_release';

function readStorage(key: string): string | null {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

function writeStorage(key: string, value: string | null): void {
  try {
    if (value === null) localStorage.removeItem(key);
    else localStorage.setItem(key, value);
  } catch {
    /* storage unavailable: worst case we re-check next launch */
  }
}

/** The token this device last registered, kept across launches. */
export function getRememberedDeviceToken(): string | null {
  return readStorage(TOKEN_KEY);
}

async function requestPermission(): Promise<PushPermission> {
  writeStorage(ASKED_KEY, new Date().toISOString());
  try {
    const { PushNotifications } = await import('@capacitor/push-notifications');
    const { receive } = await PushNotifications.requestPermissions();
    return receive === 'granted' ? 'granted' : receive === 'denied' ? 'denied' : 'not-asked';
  } catch (err) {
    console.error('Notification permission request failed:', err);
    return getPushPermission();
  }
}

/**
 * First launch only: shows Apple's notification dialog. Does nothing if iOS
 * already has an answer (Allow or Don't Allow), or if this install has asked
 * before. Returns the permission afterwards.
 */
export async function askForPushPermissionOnFirstLaunch(): Promise<PushPermission> {
  if (!isNative()) return 'unsupported';
  const current = await getPushPermission();
  // Recorded before the dialog shows, so a crash while it's up can't lead to a second ask.
  if (current !== 'not-asked' || readStorage(ASKED_KEY)) return current;
  return requestPermission();
}

/**
 * Shows Apple's dialog from Profile > Notifications, but only if iOS has
 * never had an answer (for example the first-launch ask didn't happen).
 * After Don't Allow, iOS won't show it again; the card offers Settings.
 */
export async function askForPushPermissionFromSettings(): Promise<PushPermission> {
  if (!isNative()) return 'unsupported';
  const current = await getPushPermission();
  if (current !== 'not-asked') return current;
  return requestPermission();
}

/**
 * Removes a token from the server without needing a session. Returns true
 * when the server confirmed (or there was nothing to remove); otherwise the
 * token is kept and retried on the next launch.
 */
async function release(token: string): Promise<boolean> {
  try {
    const { error } = await supabase.rpc('release_device_token' as never, { p_token: token } as never);
    if (!error) return true;
    // Before the CP8 migration the function doesn't exist: fall back to the
    // owner delete, which works only while still signed in.
    const { error: deleteError } = await supabase.from('device_tokens').delete().eq('token', token);
    return !deleteError;
  } catch {
    return false;
  }
}

/** Retries a release left over from a sign-out that couldn't reach the server. */
export async function releasePendingToken(): Promise<void> {
  const pending = readStorage(RELEASE_KEY);
  if (pending && (await release(pending))) writeStorage(RELEASE_KEY, null);
}

/**
 * Sign-out, account deletion, or permission withdrawn: this phone stops
 * receiving anything for the account that was signed in. Call BEFORE the
 * session ends where possible (so the owner-delete fallback still works).
 */
export async function releaseThisDevice(): Promise<void> {
  const token = getRememberedDeviceToken();
  writeStorage(TOKEN_KEY, null);
  if (!token) return;
  if (!(await release(token))) writeStorage(RELEASE_KEY, token);
  else if (readStorage(RELEASE_KEY) === token) writeStorage(RELEASE_KEY, null);
}

/** Forget everything about this device's registration (after account deletion). */
export function forgetDeviceRegistration(): void {
  writeStorage(TOKEN_KEY, null);
  writeStorage(RELEASE_KEY, null);
}

type Handle = { remove: () => Promise<void> };
let registrationHandles: Handle[] = [];
let registeringFor: string | null = null;

async function dropRegistrationListeners(): Promise<void> {
  const handles = registrationHandles;
  registrationHandles = [];
  await Promise.all(handles.map((h) => h.remove().catch(() => undefined)));
}

/**
 * Brings this device's server registration in line with the current iOS
 * permission and signed-in account. Call on launch, on sign-in/account
 * switch and whenever the app returns to the foreground.
 *
 *  - permission granted and signed in -> register and claim the token for
 *    this account (claim_device_token moves it off any previous account)
 *  - permission not granted -> release this device's token
 *  - signed out -> nothing to claim; a pending release is retried
 *
 * Only this module's own 'registration' listeners are replaced. The tap
 * listener (NotificationTapRouter) is never removed here, so deep links
 * keep working through every sync.
 */
export async function syncPushRegistration(userId: string | null): Promise<PushPermission> {
  if (!isNative()) return 'unsupported';
  await releasePendingToken();
  const permission = await getPushPermission();

  if (permission !== 'granted') {
    await releaseThisDevice();
    return permission;
  }
  if (!userId) return permission;

  const platform = Capacitor.getPlatform() === 'android' ? 'android' : 'ios';
  try {
    const { PushNotifications } = await import('@capacitor/push-notifications');
    await dropRegistrationListeners();
    registeringFor = userId;
    // Listeners first (a fast 'registration' event can otherwise be missed).
    registrationHandles.push(
      await PushNotifications.addListener('registration', async ({ value }) => {
        // A token that arrives after the account changed must not be claimed
        // for the wrong account; the next sync claims it for the right one.
        if (registeringFor !== userId) return;
        const { data } = await supabase.auth.getSession();
        if (data.session?.user.id !== userId) return;
        const previous = getRememberedDeviceToken();
        const { error } = await supabase.rpc('claim_device_token', { p_token: value, p_platform: platform });
        if (error) {
          console.error('Failed to save device token:', error.message);
          return;
        }
        writeStorage(TOKEN_KEY, value);
        // APNs gave this phone a new token: the old one must not keep working.
        if (previous && previous !== value && !(await release(previous))) writeStorage(RELEASE_KEY, previous);
      }),
      await PushNotifications.addListener('registrationError', (err) => {
        console.error('Push registration error:', err.error);
      }),
    );
    await PushNotifications.register();
  } catch (err) {
    console.error('Push registration failed:', err);
  }
  return permission;
}

/** Test hook. */
export function resetPushPermissionStateForTests(): void {
  registrationHandles = [];
  registeringFor = null;
}

/** Opens Afiyeat's page in the iPhone Settings app (Notifications is on it). */
export { openAppSettings as openIPhoneSettings } from '@/lib/openAppSettings';
