import { useEffect } from 'react';

/**
 * CP16: sign-in, sign-up, account setup and (until CP19) the public homepage keep their typography
 * (Poppins), while the app uses Host Grotesk. While a screen using this is mounted, <html> carries
 * `auth-typography`, which points --font-sans back at --font-auth (index.css) - so dialogs and menus
 * opened from it (rendered outside the page) keep it too.
 */
export function useAuthTypography(): void {
  useEffect(() => {
    const root = document.documentElement;
    root.classList.add('auth-typography');
    return () => root.classList.remove('auth-typography');
  }, []);
}
