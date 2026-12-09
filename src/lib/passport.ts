import { supabase } from '@/integrations/supabase/client';
import { SITE_URL } from '@/lib/site';
import { HOME_PATH } from '@/lib/navigation';

/**
 * Afiyeat Passport - referral codes, milestones and invite links.
 *
 * Every rule that decides whether a referral counts lives in the database
 * (see the 20260920140000 migration). This module reads and presents;
 * it cannot award anything, which is the point - the client is not
 * trusted with reward logic.
 */

// ---------------------------------------------------------------------
// Milestones
// ---------------------------------------------------------------------

export interface Milestone {
  threshold: number;
  id: string;
  name: string;
  blurb: string;
  /** Feature flags unlocked at this level, checked via hasPerk(). */
  perks: string[];
}

/**
 * The single place milestone numbers and rewards are defined. Changing a
 * threshold here changes the badge, the progress bar and the perk checks
 * together - nothing else hardcodes these numbers.
 *
 * Perks are deliberately cosmetic or additive (badges, accents, early
 * access). None of them removes or gates functionality that a user who
 * never invites anyone would otherwise have: a referral programme that
 * degrades the app for non-participants is a worse app with a growth
 * feature bolted on.
 */
export const MILESTONES: Milestone[] = [
  {
    threshold: 1,
    id: 'table_for_two',
    name: 'Table for Two',
    blurb: 'Your first friend joined you on Afiyeat.',
    perks: ['badge_table_for_two'],
  },
  {
    threshold: 3,
    id: 'local_foodie',
    name: 'Local Foodie',
    blurb: 'Three friends are building their food maps because of you.',
    perks: ['badge_local_foodie', 'profile_accent'],
  },
  {
    threshold: 5,
    id: 'insider',
    name: 'Afiyeat Insider',
    blurb: 'Five friends in. You get early access to new features.',
    perks: ['badge_insider', 'profile_accent', 'early_access'],
  },
  {
    threshold: 10,
    id: 'ambassador',
    name: 'Afiyeat Ambassador',
    blurb: 'Ten friends. Permanent Ambassador status on your profile.',
    perks: ['badge_ambassador', 'profile_frame', 'profile_accent', 'early_access'],
  },
  {
    threshold: 25,
    id: 'founding_foodie',
    name: 'Founding Foodie',
    blurb: 'The highest launch-era recognition on Afiyeat.',
    perks: [
      'badge_founding_foodie',
      'profile_frame',
      'profile_accent',
      'early_access',
      'founding_status',
    ],
  },
];

/** The highest milestone reached at this count, or null below the first. */
export function currentMilestone(qualifiedCount: number): Milestone | null {
  let reached: Milestone | null = null;
  for (const milestone of MILESTONES) {
    if (qualifiedCount >= milestone.threshold) reached = milestone;
  }
  return reached;
}

/** The next milestone to aim for, or null once they're all reached. */
export function nextMilestone(qualifiedCount: number): Milestone | null {
  return MILESTONES.find((m) => qualifiedCount < m.threshold) ?? null;
}

/** Whether a given perk is unlocked at this count. */
export function hasPerk(qualifiedCount: number, perk: string): boolean {
  const milestone = currentMilestone(qualifiedCount);
  return milestone ? milestone.perks.includes(perk) : false;
}

// ---------------------------------------------------------------------
// Data
// ---------------------------------------------------------------------

export interface PassportSummary {
  referralCode: string | null;
  qualifiedCount: number;
  pendingCount: number;
  stampCount: number;
}

export async function fetchPassportSummary(): Promise<PassportSummary> {
  const { data, error } = await supabase.rpc('get_passport_summary');
  if (error || !data || typeof data !== 'object' || !('ok' in data) || !data.ok) {
    if (error) console.error('fetchPassportSummary failed:', error);
    return { referralCode: null, qualifiedCount: 0, pendingCount: 0, stampCount: 0 };
  }
  const row = data as Record<string, unknown>;
  return {
    referralCode: (row.referral_code as string) ?? null,
    qualifiedCount: Number(row.qualified_count ?? 0),
    pendingCount: Number(row.pending_count ?? 0),
    stampCount: Number(row.stamp_count ?? 0),
  };
}

// ---------------------------------------------------------------------
// Links and attribution
// ---------------------------------------------------------------------

/** Where a referral link was tapped, for attribution analytics. */
export type ReferralSource =
  | 'invite_link'
  | 'restaurant'
  | 'custom_list'
  | 'recipe'
  | 'profile'
  | 'shared_list'
  | 'other';

/** The plain invite link, for the Passport screen's Copy/Share buttons. */
export function inviteUrl(code: string): string {
  return `${SITE_URL}/invite/${code}`;
}

/**
 * Adds referral attribution to a content URL.
 *
 * Content links stay content links - the recipient lands on the actual
 * recipe or list, and the referral rides along as a query parameter. That
 * ordering matters: a link that dumps someone on a signup wall when we
 * know exactly which dish they were sent is a worse experience and a
 * worse conversion rate. The content does the selling.
 */
export function withReferral(url: string, code: string | null, source: ReferralSource): string {
  if (!code) return url;
  const parsed = new URL(url, SITE_URL);
  parsed.searchParams.set('ref', code);
  parsed.searchParams.set('ref_src', source);
  return parsed.toString();
}

const PENDING_REFERRAL_KEY = 'afiyeat.pending_referral';
// An invite someone opened a month ago and never acted on shouldn't be
// credited to whoever sent it, if they finally sign up on their own later.
const PENDING_REFERRAL_TTL_MS = 30 * 24 * 60 * 60 * 1000;

export interface PendingReferral {
  code: string;
  source: ReferralSource;
  contentType?: string;
  contentId?: string;
  /** Where to send them back to after signup. */
  returnTo?: string;
  /** When the link was opened; set automatically. */
  storedAt?: number;
}

/**
 * Referral codes are 7 characters from an unambiguous alphabet (see
 * generate_referral_code). Anything else arriving in a URL is ignored
 * rather than stored and sent to the database.
 */
export function isPlausibleReferralCode(code: string | null | undefined): code is string {
  return !!code && /^[A-Z0-9]{4,12}$/i.test(code);
}

/**
 * Remembers an invite across the signup flow.
 *
 * Someone arriving on a shared recipe has to pass through sign-up before
 * we know who they are, so the code is parked here and claimed once they
 * have an account. Stored rather than passed through the URL so it
 * survives the verification step.
 *
 * First touch wins: if someone opens links from two different friends
 * before signing up, the one who reached them first gets the credit, and
 * a later link doesn't quietly reassign it.
 */
export function storePendingReferral(pending: PendingReferral): void {
  if (!isPlausibleReferralCode(pending.code)) return;
  if (readPendingReferral()) return;
  try {
    localStorage.setItem(
      PENDING_REFERRAL_KEY,
      JSON.stringify({ ...pending, code: pending.code.toUpperCase(), storedAt: Date.now() }),
    );
  } catch {
    // Private browsing or a full quota - referral attribution is not
    // worth breaking signup over.
  }
}

export function readPendingReferral(): PendingReferral | null {
  try {
    const raw = localStorage.getItem(PENDING_REFERRAL_KEY);
    if (!raw) return null;
    const pending = JSON.parse(raw) as PendingReferral;
    if (!pending.storedAt || Date.now() - pending.storedAt > PENDING_REFERRAL_TTL_MS) {
      localStorage.removeItem(PENDING_REFERRAL_KEY);
      return null;
    }
    return pending;
  } catch {
    return null;
  }
}

// ---------------------------------------------------------------------
// Returning a new user to what they were looking at
// ---------------------------------------------------------------------

const RETURN_TO_KEY = 'afiyeat.return_to';
const RETURN_TO_TTL_MS = 24 * 60 * 60 * 1000;

/**
 * Only same-app paths are accepted. The path arrives from a URL, and
 * without this check "?next=//evil.example" would turn our own sign-in
 * screen into a redirect to someone else's site - a classic phishing aid.
 */
export function isSafeInternalPath(path: string | null | undefined): path is string {
  return !!path && path.startsWith('/') && !path.startsWith('//') && !path.includes('\\');
}

/**
 * Remembers which piece of content someone was looking at when they chose
 * to sign up, so they land back on it afterwards instead of on a generic
 * home screen. The dish or place they were sent is the whole reason
 * they're joining - losing it at the finish line is the worst moment to.
 */
export function setReturnTo(path: string): void {
  if (!isSafeInternalPath(path)) return;
  try {
    localStorage.setItem(RETURN_TO_KEY, JSON.stringify({ path, at: Date.now() }));
  } catch {
    /* not worth failing over */
  }
}

export function peekReturnTo(): string | null {
  try {
    const raw = localStorage.getItem(RETURN_TO_KEY);
    if (!raw) return null;
    const { path, at } = JSON.parse(raw) as { path: string; at: number };
    if (!isSafeInternalPath(path) || Date.now() - at > RETURN_TO_TTL_MS) {
      localStorage.removeItem(RETURN_TO_KEY);
      return null;
    }
    return path;
  } catch {
    return null;
  }
}

export function clearReturnTo(): void {
  try {
    localStorage.removeItem(RETURN_TO_KEY);
  } catch {
    /* nothing to clean up */
  }
}

/**
 * Where to go once signed in: back to the shared content if there is one,
 * otherwise home. Read without clearing, because the sign-in screen can
 * navigate from more than one place in quick succession and both must
 * agree; ReferralCapture clears it once the user actually arrives.
 */
export function postAuthDestination(fallback = HOME_PATH): string {
  return peekReturnTo() ?? fallback;
}

export function clearPendingReferral(): void {
  try {
    localStorage.removeItem(PENDING_REFERRAL_KEY);
  } catch {
    /* nothing to clean up */
  }
}

/** The inviter, as claim_referral returns them - name and avatar only. */
export interface ReferrerInfo {
  user_id: string;
  display_name: string | null;
  username: string | null;
  avatar_emoji: string | null;
  avatar_color: string | null;
}

/**
 * Claims a parked referral for the freshly created account.
 *
 * All the validation - unknown code, self-referral, already referred,
 * account too old - happens in the database. Once the server has given
 * an answer, accepted or rejected, the parked code is cleared so a
 * rejected claim isn't retried on every launch. If the request itself
 * failed (offline, timeout, server error) the code is kept, so the next
 * launch can try again; the 30-day expiry on parked codes bounds that.
 */
export async function claimPendingReferral(): Promise<
  { claimed: true; referrerId: string; referrer: ReferrerInfo | null } | { claimed: false; reason: string }
> {
  const pending = readPendingReferral();
  if (!pending) return { claimed: false, reason: 'none' };

  const { data, error } = await supabase.rpc('claim_referral', {
    p_code: pending.code,
    p_source: pending.source,
    p_content_type: pending.contentType ?? null,
    p_content_id: pending.contentId ?? null,
  });

  if (error || !data || typeof data !== 'object') {
    // No answer from the server: keep the code for a later retry.
    if (error) console.error('claimPendingReferral failed:', error);
    return { claimed: false, reason: 'error' };
  }

  clearPendingReferral();
  const row = data as Record<string, unknown>;
  if (!row.ok) return { claimed: false, reason: String(row.reason ?? 'rejected') };
  return {
    claimed: true,
    referrerId: String(row.referrer_id),
    referrer: (row.referrer as ReferrerInfo | null) ?? null,
  };
}

// ---------------------------------------------------------------------
// History and badges
// ---------------------------------------------------------------------

/**
 * Calls an RPC by name without needing it in the generated Database types.
 *
 * Lovable regenerates src/integrations/supabase/types.ts whenever a
 * migration is applied. Hand-adding a function there as well produced two
 * entries for the same function after the next pull, which broke the
 * build once already. Going through this keeps new RPCs independent of
 * that file. Results are validated by the caller rather than trusted.
 */
const untypedRpc = supabase.rpc.bind(supabase) as unknown as (
  fn: string,
  args?: Record<string, unknown>,
) => Promise<{ data: unknown; error: { message: string } | null }>;

export type ReferralStatus = 'signed_up' | 'qualified' | 'rewarded' | 'rejected';

export interface ReferralHistoryEntry {
  status: ReferralStatus;
  signupAt: string | null;
  qualifiedAt: string | null;
  /** Null when the friend has since deleted their account, or a block applies. */
  friend: ReferrerInfo | null;
}

export async function fetchReferralHistory(): Promise<ReferralHistoryEntry[]> {
  const { data, error } = await untypedRpc('get_referral_history');
  if (error || !Array.isArray(data)) {
    if (error) console.error('fetchReferralHistory failed:', error);
    return [];
  }
  return (data as Record<string, unknown>[]).map((row) => ({
    status: String(row.status) as ReferralStatus,
    signupAt: (row.signup_at as string | null) ?? null,
    qualifiedAt: (row.qualified_at as string | null) ?? null,
    friend: row.user_id
      ? {
          user_id: String(row.user_id),
          display_name: (row.display_name as string | null) ?? null,
          username: (row.username as string | null) ?? null,
          avatar_emoji: (row.avatar_emoji as string | null) ?? null,
          avatar_color: (row.avatar_color as string | null) ?? null,
        }
      : null,
  }));
}

/**
 * How many friends this person has brought to Afiyeat, for showing their
 * badge on a profile. Passport stamps are public by design - they exist
 * to be shown - so this works for anyone's profile.
 */
export async function fetchQualifiedReferralCount(userId: string): Promise<number> {
  // CP10: a count only (passport_referral_count), so no one else's stamp
  // ids or times are read. Before that function is applied, fall back to
  // counting the rows this account may read.
  const { data, error } = await supabase.rpc('passport_referral_count' as never, { p_user_id: userId } as never);
  if (!error) return typeof data === 'number' ? data : 0;
  if (!/passport_referral_count|PGRST202|42883/.test(`${(error as { code?: string }).code ?? ''} ${error.message}`)) {
    console.error('fetchQualifiedReferralCount failed:', error);
    return 0;
  }
  const { count, error: countError } = await supabase
    .from('passport_stamps')
    .select('id', { count: 'exact', head: true })
    .eq('user_id', userId)
    .eq('kind', 'referral');
  if (countError) {
    console.error('fetchQualifiedReferralCount failed:', countError);
    return 0;
  }
  return count ?? 0;
}
