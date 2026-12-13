import type { CapacitorConfig } from '@capacitor/cli';

const config: CapacitorConfig = {
  appId: 'com.afiyeat.app',
  appName: 'Afiyeat',
  webDir: 'dist',
  // Matches --background in index.css (light mode: paper #FCFAF5). A static colour: in dark mode the
  // web content paints #121412 at once, but this native colour shows only at the very first frame of a
  // cold launch (see docs/design/cp16/NATIVE_VERIFICATION.md). Takes effect at the next native build.
  // Without this, the
  // native window behind the WKWebView is plain white by default, which
  // shows through as a flash on cold launch (before the web bundle has
  // painted) and, on iOS, whenever the webview's own rubber-band bounce
  // exposes the area past the content edges - a strong "this is a website"
  // tell. Keyed under `ios` (rather than only top-level) since that's what
  // actually reaches the native WKWebView + window background color.
  backgroundColor: '#FCFAF5',
  ios: {
    backgroundColor: '#FCFAF5',
  },
  plugins: {
    PushNotifications: {
      presentationOptions: [
        'badge',
        'sound',
        'alert'
      ]
    },
    SplashScreen: {
      launchShowDuration: 1200,
      // Matches the app's own --background token (see backgroundColor
      // above) so there's no white-to-warm color flash between the splash
      // screen and the app painting its first real frame.
      backgroundColor: '#FCFAF5',
      launchAutoHide: false
    }
  }
};

export default config;
