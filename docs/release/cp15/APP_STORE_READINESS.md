# App Store readiness — Afiyeat 1.1 (CP1–CP14, CP15 final release candidate)

Nothing has been submitted and App Store Connect hasn't been changed. Each item is either ready to paste or
names who must act. Target: publication by **December 31, 2026, only if the app is actually ready** (backend
steps applied, physical acceptance passed).

| Item | Status | Where |
|---|---|---|
| Name, subtitle, keywords, promotional text, description | **Ready**, refreshed for CP1–CP14 (lists for everything, Apple Notes import, Surprise Me, My Passport, achievements). Describes only what the release build does. **Afiyeat Picks are not advertised** — none are published; add one line only after real collections go live. | `docs/APP_STORE_METADATA.md` |
| Release notes ("What's New") | **Ready**: first-release and 1.1 variants. | same |
| Version / build | 1.1 / **2026120902** (unique: higher than every local build folder found on the Mac — up to 2026120801 — and the preliminary CP15 build 2026120901). Before any upload, check App Store Connect → TestFlight for a higher number. | `project.pbxproj` |
| Screenshots | **Owner**, after physical acceptance sections 1–8 pass: 6.9" iPhone portrait 1320 × 2868 (or 1290 × 2796), from the **real release build** signed in to the review demo account. No demo-preview images, no invented activity, no Picks unless published. | `docs/APP_STORE_METADATA.md` |
| Privacy labels ("App Privacy") | **Ready, unchanged by CP11–CP14:** imported lists are saved as the same Other User Content; My Passport and Surprise Me compute from existing data; Picks hold no user data. Collected: Email, Name, Photos, Other User Content, Customer Support, Device ID, User ID (linked, App Functionality); Precise Location not linked; no tracking. | `docs/APP_PRIVACY_LABELS.md` |
| Privacy manifest | In the project (`PrivacyInfo.xcprivacy`), parses (checked by `verify-native.sh`). | iOS project |
| Privacy policy / support URLs | `https://afiyeat.com/privacy`, `https://afiyeat.com/support`. **Owner:** the website is published from `main`; confirm those pages mention Apple and Google sign-in, notifications and Apple Notes import (processed on the phone) before submitting. The app's own Privacy page already does. | Website |
| Account deletion (5.1.1(v)) | In the app: Profile → Danger Zone. Apple tokens revoked first (TN3194 fallback). Needs checklist 11b; acceptance 14 with dedicated test accounts. | `PRODUCTION_CHECKLIST.md` |
| Sign in with Apple (4.8) | Offered wherever Google is; never Google without Apple; native sheet. | Code; acceptance 13 |
| Apple / Google branding | **Owner (open):** official Apple sign-in artwork not yet supplied — the app uses its own SVG styled per Apple's guidelines. Replace with Apple Design Resources artwork or the system button before submission. Google button follows Google's branding (logo + "Continue with Google"). | checklist 13h |
| User-generated content (1.2) | Terms acceptance (server-recorded), text filter, report, block, moderation queue, auto-hide after repeated reports, 24-hour response. | `docs/APP_REVIEW_NOTES.md` |
| Reviewer access | Two review accounts (owner creates; passwords only in App Store Connect). Notes refreshed for 1.1 (3,768 / 4,000 characters), including Surprise Me, My Passport and Notes import; Picks mentioned only if published. | `docs/APP_REVIEW_NOTES.md` |
| Apple Maps attribution | Maps and place details from Apple Maps; text search results and pickers say "Results from Apple Maps"; Apple-derived place details are shown with a map. Remaining licence questions are listed in `APPLE_MAPS_RETENTION_PLAN.md`. | |
| Age rating | Expected 13+ (answers listed). | `docs/APP_STORE_METADATA.md` |
| Export compliance | `ITSAppUsesNonExemptEncryption = false` in Info.plist. | Info.plist |
| Entitlements | Sign in with Apple, push, Associated Domains in the project (checked by `verify-native.sh`). **Owner:** enable the same on App ID `com.afiyeat.app` (checklist 13a). | |
| **Current SDK requirement** | Since **April 28, 2026**, uploads must be built with **Xcode 26 or later and the iOS 26 SDK**. **Owner:** archive with Xcode 26; `verify-native.sh` prints the Xcode version — confirm it says 26.x before archiving. | Apple Developer News |
| Minimum OS | Uploads must target iOS 13 or later (Afiyeat's deployment target is well above that; printed by `verify-native.sh`). | |

## Before pressing Submit (owner; each a separate approval)
1. Production checklist steps 1–11 and 13 applied and verified; acceptance sections marked [Now], [DB] and [Auth] pass.
2. A TestFlight build (Xcode 26, distribution signing) passes the [Push/TF] lines.
3. Decide whether Apple/Google sign-in are live at submission; if not, remove the SIGN IN provider sentence from the review notes.
4. Replace the Apple sign-in artwork.
5. Upload screenshots, enter privacy answers, review account and notes.
6. Submit (separate approval).
