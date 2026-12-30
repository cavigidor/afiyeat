# CP10 owner setup checklist: Apple, Google, backend

One page, in order. **Nothing here has been done.** Each step needs your approval when it's done.
🔑 = needs your own account access (only you can do it). Details and the reasons behind each setting are in
`docs/social-sign-in/OWNER_SETUP.md`. Secrets are listed **by name only**. Type values straight into the
console they belong to, never into a chat, ticket or the repository.

The app shows **no Apple or Google button** until the provider is on **and** the backend SQL (step 8) answers.
So the steps can be done gradually, and nothing appears early.

## Native iPhone app

| # | Step | Where | 🔑 |
|---|---|---|---|
| 1 | Enable **Sign in with Apple** on App ID `com.afiyeat.app` (primary). | Apple Developer → Identifiers | 🔑 |
| 2 | On that App ID's Sign in with Apple **Configure**, set **Server-to-Server Notification Endpoint** to `https://dmlkjpjubneqhbqoxlct.supabase.co/functions/v1/apple-account-events`. Apple only allows this on a primary App ID. Do it after step 11 deploys the function. | Apple Developer → Identifiers | 🔑 |
| 3 | Create a **Sign in with Apple key** (primary App ID `com.afiyeat.app`). Download the `.p8` once and keep it in your password manager. Note its Key ID. | Apple Developer → Keys | 🔑 |
| 4 | Replace the Apple logo in `SocialSignInButtons.tsx` with Apple's own artwork from Apple Design Resources. The download needs you to accept Apple's terms. | Code (I can do it once you send the SVG as a file) | 🔑 |
| 5 | Xcode: confirm signing picks up the `com.apple.developer.applesignin` entitlement, then archive. The archive needs Xcode on your Mac; it wasn't available here. | Xcode | 🔑 |

## Website

| # | Step | Where | 🔑 |
|---|---|---|---|
| 6 | **Services ID** `com.afiyeat.web`, grouped with `com.afiyeat.app`. Domains: `dmlkjpjubneqhbqoxlct.supabase.co`, `afiyeat.com`, `www.afiyeat.com`. Return URLs: the one Lovable shows for Apple, plus `https://afiyeat.com/auth-callback.html` and `https://www.afiyeat.com/auth-callback.html`. | Apple Developer → Identifiers | 🔑 |
| 7 | **Google:** set branding (name, support email, privacy/terms links). Scopes: `openid`, `email`, `profile` only. Create a **Web application** client. JS origins: `https://afiyeat.com`, `https://www.afiyeat.com`. Redirect URI: the one Lovable shows. Keep it in Testing with the testers listed during the trial. Publish and submit brand verification before launch. | Google Cloud → Google Auth Platform | 🔑 |

## Backend (Lovable Cloud / Supabase). Shared by the app and the website

| # | Step | Notes | 🔑 |
|---|---|---|---|
| 8 | **Migrations**, each with its precheck and postcheck, after a backup. Order: `social_sign_in/social_sign_in_account_safety.sql`, then `social_sign_in/apple_account_events.sql`, `apple_maps_cache_access.sql`, `passport_projection_cp10.sql`. The CP9 rows (D1–D6) come first if they aren't applied yet. | `docs/release/cp10/PRODUCTION_OPERATIONS.md` | 🔑 |
| 9 | **Edge Function secrets (names only):** `APPLE_TEAM_ID`, `APPLE_KEY_ID`, `APPLE_PRIVATE_KEY` (the `.p8` contents), `APPLE_CLIENT_IDS` (`com.afiyeat.web,com.afiyeat.app`), `APPLE_WEB_REDIRECT_URIS` (the two website callback URLs). Optional: `APPLE_PLACE_CACHE_HOURS` (defaults to 1; 0 turns the cache off). The existing `APNS_*`, `INTERNAL_PUSH_SECRET`, `ADMIN_PUSH_SECRET`, `APPLE_MAPS_KEY_ID` and `APPLE_MAPS_PRIVATE_KEY` stay as they are. | Lovable → Cloud → Secrets | 🔑 |
| 10 | **Revocation:** comes from the step 9 secrets. Without them, deleting an Apple account still works; the person is told to remove Afiyeat under Settings → Apple Account → Sign in with Apple (TN3194). | - | - |
| 11 | **Deploy Edge Functions:** `delete-account` (Apple revocation, safe discard), `apple-account-events` (new; no JWT, verified against Apple's keys), `apple-maps` (signed-in, visible places only, short cache), `send-push` (CP8/CP9). | Lovable | 🔑 |
| 12 | **Auth providers:** Google with **your own credentials**, from step 7. Apple with your own credentials: Client ID `com.afiyeat.web,com.afiyeat.app` (Services ID first), and Generate secret from the step 3 key. Leave "Allow users without an email" off. **Calendar reminder: the website's Apple secret expires within 6 months.** | Lovable → Cloud → Users → Auth settings | 🔑 |
| 13 | **Redirect allow-list:** `com.afiyeat.app://auth/callback`, `https://afiyeat.com/auth-callback.html`, `https://www.afiyeat.com/auth-callback.html`. Site URL stays `https://afiyeat.com`. | same | 🔑 |
| 14 | **Manual identity linking** on, if offered (Profile › Sign-in methods › Connect needs it). | same / Lovable support | 🔑 |
| 15 | **Hide My Email:** register the sending domain and address under "Sign in with Apple for Email Communication", with SPF passing. Otherwise codes and resets don't reach relay addresses. | Apple Developer → Services | 🔑 |
| 16 | **Check:** `/auth/v1/settings` shows `apple: true`, `google: true`. Then run the iPhone test plan (`docs/social-sign-in/IPHONE_TEST_PLAN.md`) on the authorized test accounts only. | - | 🔑 |

Not authorized in CP10, and not done: provider activation, secrets, deployments, migrations, notification
activation and live push tests.
