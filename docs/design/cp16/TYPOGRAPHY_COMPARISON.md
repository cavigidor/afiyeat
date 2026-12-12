# CP16A typography comparison

Scope: the in-app typeface. **Unchanged:** the Afiyeat logo, sign-in and sign-up typography (Poppins,
locked with the `auth-typography` class even inside portals), and the Apple/Google sign-in buttons.

## Candidates

| | Current: Poppins | **A: Host Grotesk** | B: Satoshi | Picks option: EB Garamond |
|---|---|---|---|---|
| Foundry | Indian Type Foundry (via Google Fonts) | Element Type | Indian Type Foundry (Fontshare) | Georg Duffner / Octavio Pardo |
| Licence | SIL OFL 1.1 | **SIL OFL 1.1** (verified in package + upstream repo `Element-Type/HostGrotesk`) | ITF Free Font License (FFL) — see "Licensing" | SIL OFL 1.1 (verified) |
| Commercial web + iOS app use | Yes | **Yes** (OFL permits use, embedding and bundling in software, commercial included) | Fontshare states free for personal and commercial use; distribution terms need confirming (see below) | Yes |
| Can be committed to the repo / bundled in the app | Yes | **Yes**, with the licence text kept (`licenses/HostGrotesk-OFL.txt`) | **Not committed.** Redistribution inside a public repo is not something I could confirm as allowed | Yes |
| Source in this branch | `@fontsource/poppins` | `@fontsource-variable/host-grotesk` 5.3.1 | Owner's own download, git-ignored | `@fontsource-variable/eb-garamond` 5.3.1 |
| Character | Geometric, wide, round; low contrast; display-like | Contemporary grotesk with slightly warm, narrow-ish proportions; neutral but not system-like | Modern geometric-grotesk hybrid; crisp, slightly technical; very popular in 2023–26 SaaS sites | Classic old-style serif |
| Dense lists at 15–16 pt | Wide, fewer characters per line; heavy at 600 | **Good**: tall x-height, compact width, clear `Il1` | Good; slightly wider than Host | Titles only |
| Distinctive? | Over-familiar from templates | Less common in apps; reads designed without shouting | Increasingly common on startup/AI landing pages — partly the look we're moving away from | Editorial accent |
| Turkish & accents (ğĞşŞıİçÇöÖüÜ é è ê ë à â ä î ï ô û ù ÿ ñ œ æ ß ø å € ₺ ’ – — …) | Yes | **Yes, all present** (latin-ext subset; checked glyph-by-glyph with fontTools) | Not verifiable here (file not available); Fontshare lists Latin-extended | Yes, all present |
| Variable axis | static 400–700 | wght 300–800 | wght 300–900 | wght 400–800 |
| Weights we use | 400/500/600/700 | 400/500/600 | 400/500/600 | 500 |
| Size (latin + latin-ext, upright, woff2) | ~4 static files | **32 KB total** | not measured (file unavailable here) | 156 KB (only loaded if the serif option is adopted) |

## Loading requirements (met in the preview; carried into CP16B)

- Bundled locally by Vite; **no runtime request to Google Fonts, Fontshare or any CDN** (design-compare
  records external requests: none in every run).
- Offline: fonts are part of the app bundle (Capacitor loads them from the device).
- No swap / no layout shift: the preview waits (≤1.5 s, in practice <100 ms locally) for the
  font before the first render, so the fallback is never painted (Satoshi's own `@font-face` uses
  `font-display: block`; the Fontsource files declare `swap`, which never triggers because of the wait).
  Measured CLS at load: 0. CP16B will `<link rel=preload>` the two latin woff2 files and keep the wait.
- System fallbacks: `-apple-system, BlinkMacSystemFont, 'SF Pro Text', 'Helvetica Neue', Arial, sans-serif`.
- Accessibility: the new type scale is rem-based, so a larger root size scales all of it; the preview's
  115%/130% text setting exercises this and was tested at 130%. Hooking the root size to iOS Dynamic
  Type is part of CP16B.
- Login isolation: verified by test and screenshot — sign-in/sign-up stay Poppins in every design.

## Recommendation

**Host Grotesk (Option A)**, with EB Garamond as an *optional* serif for Afiyeat Picks collection
titles only (off by default; toggle "Serif titles on Afiyeat Picks" in the preview).

Why Host Grotesk over Satoshi:
1. **Licence certainty.** OFL is unambiguous for bundling in an iOS app and in a public repo.
   Satoshi's FFL text couldn't be read here (the licence page is rendered by script and the
   download API is blocked from this workspace), and summaries of it mention limits on
   redistribution and font serving — which is exactly what bundling into an app and a repo does.
2. **Better fit for lists.** Narrower width and taller x-height give more of a long place name per line
   at 320 pt (see `screens/long-names__small__*`).
3. **Distinctiveness.** Satoshi has become a signature of the startup/AI landing-page look the brief asks
   us to avoid.

A third sans option was considered (e.g. Instrument Sans, Figtree, Inter). None was meaningfully
different from Host Grotesk for this purpose — Inter would read as "default" — so no third column was
added, as the brief allowed.

## Licensing questions for the owner

1. **Satoshi** — if you'd prefer it, please download it yourself from Fontshare and read the included
   `FFL.txt` (the launcher saves it to `.design-preview-fonts/satoshi/LICENSE-ITF-FFL.txt`). Before
   CP16B we'd need written confirmation (from the licence text or ITF) that the font file may be
   **embedded in a distributed iOS app** and **stored in the app's source repository**. If not, it can't
   ship.
2. **Host Grotesk / EB Garamond** — no questions. Obligations: keep the OFL text with the font
   (done in `docs/design/cp16/licenses/`, and CP16B will add both to the app's Acknowledgements);
   don't sell the fonts on their own; don't use the reserved font names for modified versions.
