import type { CapacitorConfig } from '@capacitor/cli';

const config: CapacitorConfig = {
  appId: 'com.afiyeat.app',
  appName: 'Afiyeat',
  webDir: 'dist',
  // CP21: no static background colour here. The native window, launch screen, splash, web view and
  // overscroll all use the dynamic LaunchBackground colour asset (paper #FCFAF5 / #121412), set in
  // ios/App/App (Assets.xcassets, LaunchScreen.storyboard, AppDelegate, AfiyeatBridgeViewController),
  // so they follow light and dark mode. A colour here would be light-only.
  plugins: {
    PushNotifications: {
      presentationOptions: [
        'badge',
        'sound',
        'alert'
      ]
    },
    SplashScreen: {
      // The splash re-uses the plain LaunchScreen storyboard (no image). The app hides it on the first
      // frame it has actually painted (LaunchReveal), so its own timer only matters if the page never
      // loads.
      launchShowDuration: 1200,
      launchAutoHide: false
    }
  }
};

export default config;
