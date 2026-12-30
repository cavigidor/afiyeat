// Shape Afiyeat (CP7): private feedback sent to the Afiyeat team.
//
// Stored in feedback_submissions (db/proposals/private_feedback.sql). People can send but never read
// feedback; the server stamps who and when, trims and validates the message and limits how much one
// account can send. The app sends only the category, the message, the app version and the platform.
import { Capacitor } from '@capacitor/core';
import { supabase } from '@/integrations/supabase/client';
import { isMissingTable } from '@/lib/itemDetails';
import { BUILD_COMMIT } from '@/lib/buildInfo';

export type FeedbackCategory = 'feature' | 'list_type' | 'bug';

export const FEEDBACK_CATEGORIES: { id: FeedbackCategory; label: string; placeholder: string }[] = [
  { id: 'feature', label: 'Suggest a feature', placeholder: 'What would make Afiyeat more useful for you?' },
  { id: 'list_type', label: 'Request a new list type', placeholder: 'What kind of list would you like to create?' },
  { id: 'bug', label: 'Report a bug', placeholder: 'What happened, and what did you expect to happen?' },
];

/** Same limits as the database check; the server is what enforces them. */
export const FEEDBACK_MIN = 3;
export const FEEDBACK_MAX = 2000;

export type SendResult =
  | { status: 'sent' }
  /** The server already has this submission (a retried or double-tapped send): treat as sent. */
  | { status: 'duplicate' }
  | { status: 'rate-limited' }
  | { status: 'invalid' }
  | { status: 'unavailable' }
  | { status: 'failed' };

export function feedbackPlatform(): 'ios' | 'android' | 'web' {
  const p = Capacitor.getPlatform();
  return p === 'ios' || p === 'android' ? p : 'web';
}

/** The installed app's version and build on a phone; the web build's commit otherwise. Never device details. */
export async function feedbackAppVersion(): Promise<string | null> {
  const clean = (v: unknown) => (typeof v === 'string' && /^[0-9A-Za-z.+-]{1,32}$/.test(v) ? v : null);
  if (Capacitor.isNativePlatform()) {
    try {
      const { App } = await import('@capacitor/app');
      const info = await App.getInfo();
      return clean(`${info.version}+${info.build}`) ?? clean(info.version);
    } catch {
      return null;
    }
  }
  return clean(`web+${BUILD_COMMIT}`);
}

export function validMessage(message: string): boolean {
  const n = message.trim().length;
  return n >= FEEDBACK_MIN && n <= FEEDBACK_MAX;
}

interface Untyped {
  from: (t: string) => { insert: (row: Record<string, unknown>) => PromiseLike<{ error: { code?: string; message?: string; hint?: string } | null; status?: number }> };
}

/**
 * Send one submission. `requestId` identifies this submission: reuse it when retrying the same text so
 * the server stores it once however many times the request arrives.
 */
export async function sendFeedback(input: { category: FeedbackCategory; message: string; requestId: string }): Promise<SendResult> {
  if (!validMessage(input.message)) return { status: 'invalid' };
  let res: Awaited<ReturnType<ReturnType<Untyped['from']>['insert']>>;
  try {
    res = await (supabase as unknown as Untyped).from('feedback_submissions').insert({
      category: input.category,
      message: input.message.trim(),
      app_version: await feedbackAppVersion(),
      platform: feedbackPlatform(),
      client_request_id: input.requestId,
    });
  } catch {
    return { status: 'failed' };
  }
  const { error, status } = res;
  if (!error) return { status: 'sent' };
  if (error.code === '23505') return { status: 'duplicate' };
  if (error.hint === 'feedback_rate_limited' || /try again later/i.test(error.message ?? '')) return { status: 'rate-limited' };
  if (error.code === '23514') return { status: 'invalid' };
  if (isMissingTable(error, status)) return { status: 'unavailable' };
  return { status: 'failed' };
}

export function newRequestId(): string {
  return typeof crypto !== 'undefined' && 'randomUUID' in crypto
    ? crypto.randomUUID()
    : 'xxxxxxxx-xxxx-4xxx-8xxx-xxxxxxxxxxxx'.replace(/x/g, () => Math.floor(Math.random() * 16).toString(16));
}
