import { Capacitor } from '@capacitor/core';

export const isNative = (): boolean => Capacitor.isNativePlatform();

// There is intentionally no "request permissions at startup" helper here any
// more. The app used to ask for location on every cold launch, before the
// user had done anything that needed it. Every permission is now requested
// at the moment its feature is used:
//   - location: opening a map, tapping Near Me, searching for a place, or
//     opening Explore (see useLocationPermission / getCurrentPosition)
//   - camera/photos: choosing to add a photo (the Camera plugin prompts
//     itself inside capturePhoto)
//   - notifications: Apple's dialog once on first launch (lib/pushPermission.ts),
//     the one deliberate exception (PM decision 2026-11-18)
// Screens that merely benefit from location, rather than being about it,
// use getCurrentPositionIfGranted() below, which never prompts.

/**
 * Dismisses the native splash screen. Call this once the first real screen
 * has something to show, not on a timer.
 *
 * capacitor.config.ts sets `launchAutoHide: false`, so the splash stays up
 * until something asks it to go away - this is the only thing that does.
 *
 * Doing it this way is also what makes the launch feel like an app rather
 * than a page load: the splash hands over directly to populated content,
 * instead of uncovering an empty shell that then fills in.
 */
export async function hideSplashScreen(): Promise<void> {
  // Demo only (CP21A launch preview): the simulated native launch screen listens for this.
  if (import.meta.env.VITE_DEMO === '1') window.dispatchEvent(new Event('afiyeat-demo-splash-hide'));
  if (!isNative()) return;
  try {
    const { SplashScreen } = await import('@capacitor/splash-screen');
    await SplashScreen.hide();
  } catch (err) {
    console.error('hideSplashScreen failed:', err);
  }
}

/**
 * Matches the status bar to the app's own surface.
 *
 * The plugin was installed but never called, leaving the status bar in
 * whatever state iOS defaulted to. Style.Light means "content for a light
 * background" (dark glyphs), which is what the warm off-white background
 * needs; the layout already reserves room for it via the pt-safe utility.
 */
export async function configureStatusBar(): Promise<void> {
  if (!isNative()) return;
  try {
    const { StatusBar, Style } = await import('@capacitor/status-bar');
    // CP16: dark glyphs on the light background, light glyphs in dark mode (kept in step by
    // src/lib/appearance.ts when the system appearance changes).
    const dark = document.documentElement.classList.contains('dark');
    await StatusBar.setStyle({ style: dark ? Style.Dark : Style.Light });
  } catch (err) {
    // Not fatal, and not available on every platform - the app is
    // perfectly usable with a default status bar.
    console.error('configureStatusBar failed:', err);
  }
}

export interface Coords {
  latitude: number;
  longitude: number;
}

export type PushPermission = 'granted' | 'denied' | 'not-asked' | 'unsupported';

/** This device's notification permission, without ever prompting. */
export async function getPushPermission(): Promise<PushPermission> {
  if (import.meta.env.VITE_DEMO === '1') {
    // Demo preview only: lets screenshots show each iPhone permission state.
    const demo = (() => { try { return localStorage.getItem('afiyeat-demo-push-permission'); } catch { return null; } })();
    if (demo === 'granted' || demo === 'denied' || demo === 'not-asked') return demo;
  }
  if (!isNative()) return 'unsupported';
  try {
    const { PushNotifications } = await import('@capacitor/push-notifications');
    const { receive } = await PushNotifications.checkPermissions();
    if (receive === 'granted') return 'granted';
    if (receive === 'denied') return 'denied';
    return 'not-asked';
  } catch {
    return 'unsupported';
  }
}

export type GalleryPick =
  | { status: 'picked'; files: File[] }
  | { status: 'cancelled' }
  | { status: 'unavailable' };

/**
 * Opens the iPhone's own photo picker with a hard cap on how many photos
 * can be selected (iOS greys out the rest and shows "Select up to N").
 *
 * With a plain <input type="file" multiple>, iOS lets people select any
 * number of photos and converts every one of them before the app even sees
 * them, so picking 12 photos meant a long wait just to be told "max 5".
 * Here the picker itself stops at `limit`, and photos come back already
 * resized to 1600px JPEGs, so they're quick to hand over.
 *
 * Uses Camera.pickImages: deprecated in @capacitor/camera 8 in favour of
 * chooseFromGallery, but pickImages is the one that uses Apple's standard
 * picker (PHPicker, no photo-library permission prompt) and resizes
 * natively. Revisit when upgrading the plugin.
 *
 * 'unavailable' means the native picker couldn't be used (web, or the
 * plugin failed); callers fall back to the file input.
 */
export async function pickGalleryPhotos(limit: number): Promise<GalleryPick> {
  if (!isNative() || limit <= 0) return { status: 'unavailable' };
  try {
    const { Camera } = await import('@capacitor/camera');
    const { photos } = await Camera.pickImages({
      limit,
      quality: 82,
      width: 1600,
      height: 1600,
      correctOrientation: true,
    });
    const files: File[] = [];
    // Older Android ignores `limit`; the caller's own count check still
    // rejects an over-limit selection with the error message.
    for (const [i, photo] of photos.entries()) {
      const blob = await (await fetch(photo.webPath)).blob();
      const ext = photo.format || 'jpeg';
      files.push(
        new File([blob], `photo_${Date.now()}_${i}.${ext === 'jpeg' ? 'jpg' : ext}`, {
          type: blob.type || `image/${ext}`,
        }),
      );
    }
    return { status: 'picked', files };
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    if (/cancel/i.test(message)) return { status: 'cancelled' };
    console.warn('pickGalleryPhotos failed, falling back to file input:', err);
    return { status: 'unavailable' };
  }
}

export async function capturePhoto(): Promise<File | null> {
  if (!isNative()) return null;
  try {
    const { Camera, CameraResultType, CameraSource } = await import('@capacitor/camera');
    const photo = await Camera.getPhoto({
      quality: 80,
      resultType: CameraResultType.Uri,
      source: CameraSource.Prompt,
    });
    if (!photo.webPath) return null;
    const blob = await (await fetch(photo.webPath)).blob();
    const ext = photo.format || 'jpg';
    return new File([blob], `photo_${Date.now()}.${ext}`, {
      type: blob.type || `image/${ext}`,
    });
  } catch (err) {
    console.warn('capturePhoto cancelled/failed:', err);
    return null;
  }
}

/**
 * The user's position if they've already allowed location, otherwise null.
 * Never shows a permission prompt.
 *
 * For screens that merely benefit from location rather than being about
 * it - picking a default news city, say. Asking there would put a system
 * dialog in front of someone on their very first screen, for a convenience
 * they never asked for.
 */
export async function getCurrentPositionIfGranted(): Promise<Coords | null> {
  try {
    if (!isNative()) {
      // Browsers without the Permissions API would prompt on
      // getCurrentPosition, so treat "can't tell" as "not granted".
      if (!navigator.permissions?.query) return null;
      const status = await navigator.permissions.query({ name: 'geolocation' as PermissionName });
      if (status.state !== 'granted') return null;
      return await getCurrentPosition();
    }
    const { Geolocation } = await import('@capacitor/geolocation');
    const perm = await Geolocation.checkPermissions();
    if (perm.location !== 'granted' && perm.coarseLocation !== 'granted') return null;
    const pos = await Geolocation.getCurrentPosition({ enableHighAccuracy: false, timeout: 10000 });
    return { latitude: pos.coords.latitude, longitude: pos.coords.longitude };
  } catch {
    return null;
  }
}

export async function getCurrentPosition(): Promise<Coords> {
  if (!isNative()) {
    return new Promise<Coords>((resolve, reject) => {
      navigator.geolocation.getCurrentPosition(
        (pos) =>
          resolve({ latitude: pos.coords.latitude, longitude: pos.coords.longitude }),
        reject,
        { enableHighAccuracy: true, timeout: 10000 },
      );
    });
  }
  const { Geolocation } = await import('@capacitor/geolocation');
  const perm = await Geolocation.requestPermissions();
  if (perm.location !== 'granted' && perm.coarseLocation !== 'granted') {
    throw new Error('Location permission denied');
  }
  const pos = await Geolocation.getCurrentPosition({ enableHighAccuracy: true });
  return { latitude: pos.coords.latitude, longitude: pos.coords.longitude };
}

/**
 * Follows the device's location while a map shows it (CP25 Explore), but only when location is already
 * allowed: it never asks. Returns a stop function, or null when location isn't allowed (or can't be
 * watched). Low accuracy is enough for a "you are here" dot and is lighter on the battery.
 *
 * CP25 correction: `onLost` is called (once) if permission is withdrawn while watching - the website's
 * permission status changes, or the device reports a permission error - so the caller can drop the dot.
 * The watch stops itself then. Nothing is called after `stop()`.
 */
export async function watchPositionIfGranted(onCoords: (coords: Coords) => void, onLost?: () => void): Promise<(() => void) | null> {
  let stopped = false;
  let lost = false;
  const loseOnce = (stop: () => void) => {
    if (stopped || lost) return;
    lost = true;
    stop();
    onLost?.();
  };
  const isPermissionError = (e: unknown) => {
    const err = e as { code?: unknown; message?: unknown } | null;
    return err?.code === 1 || err?.code === 'OS-PLUG-GLOC-0003' || /denied|permission|not authori[sz]ed/i.test(String(err?.message ?? ''));
  };
  try {
    if (!isNative()) {
      if (!navigator.permissions?.query || !navigator.geolocation?.watchPosition) return null;
      const status = await navigator.permissions.query({ name: 'geolocation' as PermissionName });
      if (status.state !== 'granted') return null;
      let id: number | null = null;
      const onChange = () => { if (status.state !== 'granted') loseOnce(stop); };
      const stop = () => {
        if (stopped) return;
        stopped = true;
        status.removeEventListener?.('change', onChange);
        if (id !== null) navigator.geolocation.clearWatch(id);
      };
      status.addEventListener?.('change', onChange);
      id = navigator.geolocation.watchPosition(
        (pos) => { if (!stopped && !lost) onCoords({ latitude: pos.coords.latitude, longitude: pos.coords.longitude }); },
        (err) => { if (isPermissionError(err)) loseOnce(stop); /* otherwise keep the last known dot */ },
        { enableHighAccuracy: false, maximumAge: 30_000, timeout: 20_000 },
      );
      if (stopped) navigator.geolocation.clearWatch(id); // lost before the id came back
      return stop;
    }
    const { Geolocation } = await import('@capacitor/geolocation');
    const perm = await Geolocation.checkPermissions();
    if (perm.location !== 'granted' && perm.coarseLocation !== 'granted') return null;
    let id: string | null = null;
    const stop = () => {
      if (stopped) return;
      stopped = true;
      if (id) void Geolocation.clearWatch({ id });
    };
    id = await Geolocation.watchPosition({ enableHighAccuracy: false, maximumAge: 30_000, timeout: 20_000 }, (pos, err) => {
      if (stopped || lost) return;
      if (err && isPermissionError(err)) { loseOnce(stop); return; }
      if (pos) onCoords({ latitude: pos.coords.latitude, longitude: pos.coords.longitude });
    });
    if (stopped) void Geolocation.clearWatch({ id });
    return stop;
  } catch {
    return null;
  }
}
