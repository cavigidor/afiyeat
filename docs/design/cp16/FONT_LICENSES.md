# Fonts shipped in Afiyeat (CP16B)

| Font | Where it is used | Licence | Source | Files bundled |
|---|---|---|---|---|
| **Host Grotesk** (variable, wght 300–800) | The app: signed-in screens, public product pages, dialogs | SIL Open Font License 1.1 | Element Type, github.com/Element-Type/HostGrotesk, via `@fontsource-variable/host-grotesk` 5.3.1 | latin and latin-ext, upright and italic (4 woff2 files, about 70 KB) |
| **Poppins** (400/500/600/700) | Sign-in, sign-up, account setup, the public homepage (until CP19), the "Afiyeat" wordmark | SIL Open Font License 1.1 | Indian Type Foundry, via `@fontsource/poppins` | latin only (unchanged from before CP16) |

Licence texts:
- Host Grotesk: `licenses/HostGrotesk-OFL.txt`
- Poppins: `node_modules/@fontsource/poppins/LICENSE`

What the OFL allows and requires:
- It allows the fonts to be used, embedded and bundled in a commercial iOS app and a website.
- It requires the licence and copyright notice to travel with the fonts. This document and
  `licenses/` cover that, and the fontsource packages include it too.
- It forbids selling the fonts on their own.
- It forbids using the reserved names for modified versions. We don't modify them.

**Recommended follow-up:** add a short "Fonts" line to an in-app acknowledgements or legal page
(Host Grotesk and Poppins, SIL OFL 1.1). There is no acknowledgements screen today. The OFL doesn't
require one for embedded use, but it is good practice.

## Not shipped

- **Satoshi** (ITF Free Font License): compared in CP16A only. It was never committed and is not in
  the app. No further comparison is needed.
- **EB Garamond** (OFL): an optional CP16A experiment for Picks titles. It has been removed from the
  dependencies, and Picks headings use Host Grotesk.

`tests/designSystem.test.tsx` fails if either name reappears in `src/`, `public/` or `package.json`.
