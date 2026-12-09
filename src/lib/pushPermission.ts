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
/** The account the remembered token was claimed for. */
const OWNER_KEY = 'afiyeat.push_device_token_owner';
/** Releases still owed to the server (sign-out while offline): JSON [{ token, userId }]. */
const RELEASE_KEY = 'afiyeat.push_tokens_to_release';

type PendingRelease = { token: string; userId: string };
function readPending(): PendingRelease[] {
  try {
    const v = JSON.parse(readStorage(RELEASE_KEY) ?? '[]');
    return Array.isArray(v) ? v.filter((p) => typeof p?.token === 'string' && typeof p?.userId === 'string') : [];
  } catch {
    return [];
  }
}
function writePending(list: PendingRelease[]): void {
  writeStorage(RELEASE_KEY, list.length ? JSON.stringify(list.slice(-5)) : null);
}

/**
 * Registration and release never overlap (CP9): a claim still in flight when
 * someone signs out finishes first, so the sign-out release sees - and
 * removes - the token it produced.
 */
let queue: Promise<unknown> = Promise.resolve();
function serial<T>(fn: () => Promise<T>): Promise<T> {
  const run = queue.then(fn, fn);
  queue = run.catch(() => undefined);
  return run;
}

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
 * Removes this phone's registration for one account, without needing a
 * session. The server removes it only while the token still belongs to that
 * account, so a late release can never remove a newer registration. Returns
 * true when the server answered (removed, or nothing left to remove).
 */
async function release(token: string, userId: string): Promise<boolean> {
  try {
    const { error } = await supabase.rpc('release_device_token' as never, { p_token: token, p_user_id: userId } as never);
    if (!error) return true;
    // Before the CP8 migration the function doesn't exist: fall back to the
    // owner delete, which works only while still signed in as that account.
    const { error: deleteError } = await supabase.from('device_tokens').delete().eq('token', token).eq('user_id', userId);
    return !deleteError;
  } catch {
    return false;
  }
}

function owe(token: string, userId: string): void {
  writePending([...readPending().filter((p) => !(p.token === token && p.userId === userId)), { token, userId }]);
}

/** Retries releases left over from sign-outs that couldn't reach the server. */
export function releasePendingToken(): Promise<void> {
  return serial(async () => {
    const left: PendingRelease[] = [];
    for (const p of readPending()) if (!(await release(p.token, p.userId))) left.push(p);
    writePending(left);
  });
}

/**
 * Sign-out, account deletion, a lost session or permission withdrawn: this
 * phone stops receiving anything for the account that was signed in, and
 * notifications already shown for it are cleared from Notification Center.
 * What can't be guaranteed: a notification APNs already queued for a phone
 * that is offline can still arrive once (APNs keeps the latest one); tapping
 * it opens only Explore (recipient tag).
 */
export function releaseThisDevice(): Promise<void> {
  return serial(async () => {
    const token = getRememberedDeviceToken();
    const userId = readStorage(OWNER_KEY);
    writeStorage(TOKEN_KEY, null);
    writeStorage(OWNER_KEY, null);
    await clearDeliveredNotifications();
    if (!token || !userId) return;
    if (!(await release(token, userId))) owe(token, userId);
  });
}

async function clearDeliveredNotifications(): Promise<void> {
  if (!isNative()) return;
  try {
    const { PushNotifications } = await import('@capacitor/push-notifications');
    await PushNotifications.removeAllDeliveredNotifications();
  } catch {
    /* nothing shown, or not supported */
  }
}

/** Forget everything about this device's registration (after account deletion). */
export function forgetDeviceRegistration(): void {
  writeStorage(TOKEN_KEY, null);
  writeStorage(OWNER_KEY, null);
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
      await PushNotifications.addListener('registration', ({ value }) => serial(async () => {
        // A token that arrives after the account changed must not be claimed
        // for the wrong account; the next sync claims it for the right one.
        if (registeringFor !== userId) return;
        const { data } = await supabase.auth.getSession();
        if (data.session?.user.id !== userId) return;
        const previous = getRememberedDeviceToken();
        const previousOwner = readStorage(OWNER_KEY);
        const { error } = await supabase.rpc('claim_device_token', { p_token: value, p_platform: platform });
        if (error) {
          console.error('Failed to save device token:', error.message);
          return;
        }
        writeStorage(TOKEN_KEY, value);
        writeStorage(OWNER_KEY, userId);
        // Signed out (or switched) while the claim was in flight: give it straight back.
        const { data: after } = await supabase.auth.getSession();
        if (after.session?.user.id !== userId) {
          writeStorage(TOKEN_KEY, null);
          writeStorage(OWNER_KEY, null);
          if (!(await release(value, userId))) owe(value, userId);
          return;
        }
        // APNs gave this phone a new token: the old one must not keep working.
        if (previous && previous !== value && previousOwner && !(await release(previous, previousOwner))) owe(previous, previousOwner);
      })),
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
  queue = Promise.resolve();
}

/** Opens Afiyeat's page in the iPhone Settings app (Notifications is on it). */
export { openAppSettings as openIPhoneSettings } from '@/lib/openAppSettings';
