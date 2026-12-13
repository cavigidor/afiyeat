import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Bell } from 'lucide-react';
import { toast } from 'sonner';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Switch } from '@/components/ui/switch';
import { Button } from '@/components/ui/button';
import { Spinner } from '@/components/ui/spinner';
import { useAuth } from '@/contexts/AuthContext';
import { getPushPermission, isNative, type PushPermission } from '@/lib/native';
import { askForPushPermissionFromSettings, openIPhoneSettings, syncPushRegistration } from '@/lib/pushPermission';
import {
  ALL_DAILY_PUSH_KINDS,
  DAILY_PUSHES,
  DAILY_PUSH_CONSENT_TEXT,
  fetchDailyPushConsents,
  fetchPushEnabled,
  setDailyPushConsent,
  setPushEnabled,
  type DailyPushConsents,
  type DailyPushKind,
  type PushSetting,
} from '@/lib/notificationPreferences';

const PERMISSION_TEXT: Record<PushPermission, { label: string; tone: 'ok' | 'off' | 'muted' }> = {
  granted: { label: 'Allowed', tone: 'ok' },
  denied: { label: 'Off', tone: 'off' },
  'not-asked': { label: 'Not set up', tone: 'muted' },
  unsupported: { label: 'iPhone app only', tone: 'muted' },
};

/**
 * Profile > Notifications (PR #25 card, reorganised in CP8).
 *
 *  1. This iPhone's permission, with a way to iPhone Settings when it's off.
 *  2. Push notifications: the account-wide switch (on unless turned off).
 *  3. Daily ideas: explicit opt-in next to the consent wording (App Review
 *     4.5.4), off by default for new and existing accounts, then one switch
 *     each for 7 AM, 8 AM and 5 PM.
 * Choices are stored on the account and enforced by the server. Nothing here
 * is needed to use Afiyeat. Until the database has the notification update,
 * only the permission part shows.
 */
export function NotificationSettingsCard() {
  const { user } = useAuth();
  const userId = user?.id;
  const queryClient = useQueryClient();
  const consentKey = ['daily-push-consents', userId];
  const settingKey = ['push-enabled', userId];

  const consents = useQuery({
    queryKey: consentKey,
    queryFn: () => fetchDailyPushConsents(userId!),
    enabled: !!userId,
    staleTime: 60 * 1000,
  });
  const setting = useQuery({
    queryKey: settingKey,
    queryFn: () => fetchPushEnabled(userId!),
    enabled: !!userId,
    staleTime: 60 * 1000,
  });
  const { data: permission = 'unsupported', refetch: refetchPermission } = useQuery({
    queryKey: ['push-permission'],
    queryFn: getPushPermission,
    staleTime: 0,
    refetchOnWindowFocus: true,
  });

  if (!userId) return null;
  const available = consents.data?.status === 'ok' && setting.data?.status === 'ok';
  const unavailable = consents.data?.status === 'unavailable' || setting.data?.status === 'unavailable';
  if (unavailable && !isNative()) return null;

  const consented = consents.data?.status === 'ok' ? consents.data.consented : [];
  const optedIn = consented.length > 0;
  const pushOn = setting.data?.status === 'ok' ? setting.data.enabled : true;
  const timeZone = Intl.DateTimeFormat().resolvedOptions().timeZone;
  const loading = consents.isLoading || setting.isLoading;
  const failed = consents.isError || setting.isError;

  const saveConsent = async (kinds: DailyPushKind[], on: boolean) => {
    const previous = queryClient.getQueryData<DailyPushConsents>(consentKey);
    const next = on ? [...new Set([...consented, ...kinds])] : consented.filter((k) => !kinds.includes(k));
    queryClient.setQueryData<DailyPushConsents>(consentKey, { status: 'ok', consented: next });
    try {
      await setDailyPushConsent(userId, kinds, on);
    } catch {
      queryClient.setQueryData(consentKey, previous);
      toast.error("Couldn't save that. Check your connection and try again.");
    }
  };

  const savePushOn = async (on: boolean) => {
    const previous = queryClient.getQueryData<PushSetting>(settingKey);
    queryClient.setQueryData<PushSetting>(settingKey, { status: 'ok', enabled: on });
    try {
      await setPushEnabled(userId, on);
    } catch {
      queryClient.setQueryData(settingKey, previous);
      toast.error("Couldn't save that. Check your connection and try again.");
    }
  };

  const allowOnThisIPhone = async () => {
    await askForPushPermissionFromSettings();
    await syncPushRegistration(userId);
    void refetchPermission();
  };

  const status = PERMISSION_TEXT[permission];

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <Bell className="h-4 w-4" />
          Notifications
        </CardTitle>
      </CardHeader>
      <CardContent className="space-y-3">
        <div className="space-y-2 rounded-lg bg-muted p-3">
          <div className="flex items-center justify-between gap-3">
            <p className="text-sm font-medium">This iPhone</p>
            <span
              data-testid="push-permission-status"
              className={
                'shrink-0 rounded-full px-2 py-0.5 text-xs font-medium ' +
                (status.tone === 'ok' ? 'bg-primary/10 text-primary' : status.tone === 'off' ? 'bg-destructive/10 text-destructive' : 'bg-background text-muted-foreground')
              }
            >
              {status.label}
            </span>
          </div>
          {permission === 'denied' && (
            <>
              <p className="text-xs text-muted-foreground">
                Nothing from Afiyeat can arrive on this iPhone until you allow it in Settings › Afiyeat › Notifications.
              </p>
              <Button size="sm" variant="outline" onClick={openIPhoneSettings}>
                Open iPhone Settings
              </Button>
            </>
          )}
          {permission === 'not-asked' && (
            <Button size="sm" onClick={() => void allowOnThisIPhone()}>
              Allow notifications
            </Button>
          )}
          {permission === 'unsupported' && (
            <p className="text-xs text-muted-foreground">Notifications arrive in the Afiyeat iPhone app.</p>
          )}
        </div>

        {unavailable ? null : loading ? (
          <div className="flex justify-center py-6">
            <Spinner className="h-5 w-5 animate-spin text-muted-foreground" />
          </div>
        ) : failed || !available ? (
          <div className="flex items-center justify-between gap-3">
            <p className="text-sm text-muted-foreground">Couldn't load your notification settings.</p>
            <Button size="sm" variant="outline" onClick={() => { void consents.refetch(); void setting.refetch(); }}>
              Retry
            </Button>
          </div>
        ) : (
          <>
            <div className="flex items-start justify-between gap-3 border-t border-border/70 pt-3">
              <label htmlFor="push-enabled" className="min-w-0 space-y-1">
                <span className="block text-sm font-medium">Push notifications</span>
                <span className="block text-xs text-muted-foreground">
                  New followers, follow requests and shared-list activity. Turn off to stop every Afiyeat notification to your account.
                </span>
              </label>
              <Switch id="push-enabled" className="mt-0.5 shrink-0" checked={pushOn} onCheckedChange={(on) => void savePushOn(on)} />
            </div>

            <div className="flex items-start justify-between gap-3 border-t border-border/70 pt-3">
              <label htmlFor="daily-push-opt-in" className="min-w-0 space-y-1">
                <span className="block text-sm font-medium">Daily ideas</span>
                <span className="block text-xs text-muted-foreground">{DAILY_PUSH_CONSENT_TEXT}</span>
              </label>
              <Switch
                id="daily-push-opt-in"
                className="mt-0.5 shrink-0"
                checked={optedIn}
                onCheckedChange={(on) => void saveConsent(ALL_DAILY_PUSH_KINDS, on)}
              />
            </div>

            {optedIn && (
              <div className="space-y-2 pl-3">
                {DAILY_PUSHES.map((push) => {
                  const id = `daily-push-${push.kind}`;
                  return (
                    <div key={push.kind} className="flex items-center justify-between gap-3 border-t border-border/70 pt-3">
                      <label htmlFor={id} className="min-w-0 space-y-0.5">
                        <span className="block text-sm font-medium">{push.title}</span>
                        <span className="block text-xs text-muted-foreground">
                          <span className="font-medium text-foreground/80">{push.time}</span> · {push.description}
                        </span>
                      </label>
                      <Switch
                        id={id}
                        className="shrink-0"
                        checked={consented.includes(push.kind)}
                        onCheckedChange={(on) => void saveConsent([push.kind], on)}
                      />
                    </div>
                  );
                })}
              </div>
            )}

            {optedIn && !pushOn && (
              <p className="text-xs text-muted-foreground">Daily ideas are paused while push notifications are off.</p>
            )}
            {optedIn && pushOn && permission === 'denied' && (
              <p className="text-xs text-muted-foreground">
                Saved, but nothing arrives on this iPhone until notifications are allowed in Settings.
              </p>
            )}
            <p className="text-xs text-muted-foreground">
              {timeZone ? `Times follow your time zone (${timeZone}). ` : ''}You can use Afiyeat fully without notifications.
            </p>
          </>
        )}
      </CardContent>
    </Card>
  );
}
