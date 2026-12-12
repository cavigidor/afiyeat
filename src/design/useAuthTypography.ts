import { useEffect } from 'react';

/**
 * CP16: sign-in and sign-up keep their typography (Poppins) whatever the app's typeface. While a screen
 * using this is mounted, <html> carries `auth-typography`, which points --font-sans back at --font-auth
 * (index.css) - so dialogs and menus opened from it (rendered outside the page) keep it too.
 * With today's design both are Poppins, so this changes nothing on screen.
 */
export function useAuthTypography(): void {
  useEffect(() => {
    const root = document.documentElement;
    root.classList.add('auth-typography');
    return () => root.classList.remove('auth-typography');
  }, []);
}
