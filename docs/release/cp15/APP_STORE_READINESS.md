# App Store readiness: Afiyeat 1.1 (CP15)

Nothing has been submitted, and App Store Connect hasn't been changed. Each item below is either ready to
paste or names who has to do it.

| Item | Status | Where |
|---|---|---|
| Description, keywords, promotional text | Ready | `docs/APP_STORE_METADATA.md` |
| Release notes ("What's New") | Ready: two versions, depending on whether 1.0 was ever released | `docs/APP_STORE_METADATA.md` |
| Version and build | 1.1 / 2026120901, committed in the project. Before uploading, check App Store Connect → TestFlight for any higher build number; the next upload must use a larger one. | `project.pbxproj` |
| Screenshots | **Owner:** take them on the release-candidate build, after group A passes. iPhone 6.9" portrait, 1320 × 2868 (or 1290 × 2796). Use the demo review account and no real names. | `docs/APP_STORE_METADATA.md` |
| Privacy labels ("App Privacy") | Ready. Updated for Apple and Google sign-in. Collected: Email, Name, Photos, Other User Content, Customer Support, Device ID, User ID (all linked, App Functionality only). Precise Location is not linked. No tracking. | `docs/APP_PRIVACY_LABELS.md` |
| Privacy manifest | In the project (`PrivacyInfo.xcprivacy`). It parses. | `ios/App/App/PrivacyInfo.xcprivacy` |
| Privacy policy and support links | `https://afiyeat.com/privacy`, `https://afiyeat.com/support`. **Owner:** these pages come from `main` on the website; confirm they describe Apple and Google sign-in and notifications before submitting (the app's own Privacy page does). | Website |
| Account deletion (5.1.1(v)) | In the app: Profile › Danger Zone. For Apple accounts, Apple tokens are revoked before deletion, with TN3194's fallback when that isn't possible. The deletion Edge Function needs step 11b. | `PRODUCTION_CHECKLIST.md` |
| Sign in with Apple (4.8) | Offered wherever Google is. The iPhone app never shows Google without Apple (CP15). The native Apple sheet is used. | Code; `IPHONE_ACCEPTANCE.md` C |
| Apple sign-in button artwork | **Owner:** the official artwork hasn't been supplied yet, so the app uses its own SVG of the Apple logo, styled to Apple's guidelines (black, full width, "Sign in with Apple"). Replace it with Apple Design Resources artwork, or switch to Apple's system button (`ASAuthorizationAppleIDButton`) before submission. This is a branding item, not a code blocker. | `SocialSignInButtons.tsx` |
| User-generated content (1.2) | Terms acceptance (recorded by the server), text filter, report, block, moderation queue, automatic hiding, 24-hour response. Described in the review notes. | `docs/APP_REVIEW_NOTES.md` |
| Review notes and demo accounts | Notes updated for 1.1. **Owner:** create the two review accounts and enter the password only in App Store Connect. | `docs/APP_REVIEW_NOTES.md` |
| Age rating | Expected 13+ (answers listed). | `docs/APP_STORE_METADATA.md` |
| Export compliance | `ITSAppUsesNonExemptEncryption = false` is in Info.plist. | Info.plist |
| Entitlements | Sign in with Apple, push and Associated Domains are in the project. **Owner:** they must also be enabled on App ID `com.afiyeat.app`. | `OWNER_SETUP_CHECKLIST.md` |

## Before you press Submit (owner)
1. The backend steps are applied, and acceptance groups A–C pass.
2. A TestFlight build passes group D.
3. Decide whether Apple and Google sign-in are live at submission. If they aren't, delete the SIGN IN paragraph's provider sentence from the review notes.
4. Replace the Apple artwork (above).
5. Upload the screenshots and fill in the privacy answers.
6. Separate approval: submit.
