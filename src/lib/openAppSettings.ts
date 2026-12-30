import { isNative } from './native';

// Opens this app's page in the iPhone Settings app.
//
// Previously this called App.openUrl, which @capacitor/app doesn't have, so
// the Location dialog's "Open Settings" button silently did nothing (found
// while reviewing PR #25, fixed in CP8). Capacitor's WebView hands any
// top-level navigation outside the app to UIApplication.open
// (WebViewDelegationHandler.swift), and app-settings: is Apple's URL for
// the app's own Settings page (UIApplication.openSettingsURLString).
// Callers still show the plain-text path in case a future iOS ignores it.
export function openAppSettings(): void {
  if (!isNative()) return;
  window.location.href = 'app-settings:';
}
