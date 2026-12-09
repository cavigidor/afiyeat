// The app and the send-push Edge Function share one definition of where a
// tapped push goes and of the recipient tag, so they can't drift apart.
export { recipientTag, routeForPush } from '../../supabase/functions/send-push/policy';
