# CP16A design audit

Branch `cp16/visual-identity-preview` from `efbe7ea` (CP15.1 safety review, build 2026121001).
Evidence: the demo build at efbe7ea, captured at 390×844, 320×568, 430×932 and 1280×800
(`screens/`), plus a source sweep of `src/` (counts below are `.tsx` occurrences at efbe7ea).

Priorities: **P1** visibly hurts trust or usability on most screens · **P2** noticeable, local ·
**P3** polish. "Preview" = already addressed behind the CP16A preview switch; "CP16B" = planned.

## 1. What the references say, and what we took from them

| Reference | Read? | Useful for us | Not useful / caution |
|---|---|---|---|
| MIT Sloan EdTech, *AI detectors don't work* | Yes | Detection tools are unreliable and produce false positives, so "looks AI-generated" can't be measured or certified. We treat the other articles as craft heuristics, not detection rules. | Text-focused; says nothing about UI. |
| scalr.sg, *20 signs a website was built by AI* | Yes | The most concrete list: purple/blue gradients, emoji-led feature grids, identical card grids, generic hero copy, "Inter everywhere", no real photography, rounded-everything, glassmorphism, filler microcopy. | Several "signs" are style preferences (e.g. any gradient); some are about marketing sites, not apps. |
| create-products.com, *7 signs your product looks AI-made* | Yes | Same family of patterns: default component-kit look, uniform spacing, interchangeable copy, decoration without purpose. | Diagnoses only; offers no fixes. |
| clouddigital.solutions, *15 signs* | Yes | Overuse of shadows/blur, icon-in-a-tinted-square feature cards, centred everything, buzzword copy. | Nothing on typography. |
| Business Insider (link in brief) | **No — the fetch tool refused the site (blocked)** | — | Not evaluated. If it matters, paste the text and I'll add it. |

Synthesis applied to Afiyeat: the app's problem isn't one "AI tell", it's that every default of the
starter kit is still switched on at once — saturated brand colour on every control, a card around
every group, rounded-2xl/3xl and shadows everywhere, frosted bars, a geometric display face used for
everything, pills for plain facts, and copy that explains what the UI already shows. The fix is
subtraction plus a deliberate system, not a re-skin.

## 2. Cross-cutting findings

| # | Finding | Where | Why it hurts | Fix | Pri | Status |
|---|---|---|---|---|---|---|
| X1 | Red/orange primary (`--primary 10 75% 45%`) on every filled button, active tab, FAB, chip, rating and avatar | `src/index.css`, used app-wide | Nothing stands out because everything does; red reads as "error/destructive" on iOS; clashes with mustard accent (30 uses in 10 files) | Forest primary reserved for main action, selected nav, completion; ink for selection chips; separate semantic colours | P1 | Preview |
| X2 | Poppins for everything | `index.css` `--font-sans` | Geometric display face: wide, low x-height, tiring in dense lists; most-cited "template" font after Inter | Host Grotesk (or Satoshi); Poppins kept only for logo/sign-in/sign-up | P1 | Preview |
| X3 | Cards in cards; a border + shadow + radius on every group | 232 `rounded-2xl/3xl/full`, 62 `shadow*` in 44 files | Visual noise, wasted width at 320 pt, everything looks equally important | Open sections separated by spacing and hairlines; cards only for photos, sheets, menus | P1 | Preview (Lists hub, Achievements, Passport, Picks); CP16B rest |
| X4 | Frosted glass header/tab bar (`backdrop-blur`, 8 files) | `Navbar`, `BottomTabBar`, list headers, `QuickAdd`, `Explore` | Content ghosts behind controls; lower contrast; costly on old iPhones | Solid surface + 1 px hairline | P2 | Preview (tab bar, header) |
| X5 | Dark palette exists in `.dark` but nothing ever enables it | `index.css` | iOS dark-mode users get a bright white app at night | Real dark palette (not inversion) following the system setting | P1 | Preview palette; CP16B wiring |
| X6 | Gradients (31 uses, 10 files): Picks hero, list cards, recipe cards, auth, homepage | `OfficialCollections`, `CustomListItemCard`, `RecipeCard`, `Index`, … | Main "generated" tell; competes with photos | Flat brand colours / photography | P2 | Preview (Picks); CP16B rest (auth excluded) |
| X7 | Pills for non-interactive facts ("Everyone", "Just you two", "OFFICIAL AFIYEAT", "To Go") | `CustomListDetail`, `SharedListDetail`, `OfficialCollections`, `RestaurantCard` | Look tappable; uppercase pills shout | Plain meta text with icon (+ sr-only label) | P2 | Preview (list headers, Picks); CP16B restaurants |
| X8 | Too many sizes and weights: 50 `font-bold`, 25 arbitrary `text-[Npx]`, 8 `uppercase`, 8 `tracking-wide` | 18 files | No hierarchy; tiny 10–11 px text fails Dynamic Type | 10-step type scale (DESIGN_TOKENS §5), weights 400/500/600 only | P1 | Preview (classes + screens shown); CP16B sweep |
| X9 | Touch targets under 44 pt: icon buttons 40×40 (`size="icon"`), tile "…" 32×32, back arrows 32×32, chips 32–36 high | `button.tsx`, `ListTile`, `Achievements`, `MyPassport`, chips | Missed taps, Apple HIG | 44 pt minimum; icon buttons h-11; chip touch area extended | P1 | Preview (measured: see VISUAL_TESTS.md) |
| X10 | Double header: logo bar *and* page title, plus avatar menu duplicating the Profile tab | `Navbar` on every tab | 100 pt of chrome on a 568 pt screen | Short solid header; CP16B: drop avatar where Profile tab exists | P2 | Preview (shorter); CP16B (avatar) |
| X11 | Status segments stack the count under the label | `ListControls.StatusSegments` | Two-line segments, 64 pt tall, wrap at 320 pt | One line, inline count | P2 | Preview |
| X12 | Pin colours mix navy, gold and red | `Explore.tsx` | Reads as three unrelated systems | Primary for saved, star-gold for community, neutral for others | P3 | Preview |
| X13 | Explanatory filler copy (Passport tagline, Picks intro, import instruction box) | `MyPassport`, `AfiyeatPicks`, `ImportListSheet` | Pushes content down; duplicates the UI | Remove filler; keep privacy/safety/confirmation text | P3 | Preview (Passport, Picks); CP16B import |
| X14 | Animations on almost every mount (`animate-in`, 60 uses) | app-wide | Busy, slows perceived speed | Keep for sheets/menus; drop for content | P3 | CP20 (deferred) |
| X15 | `tailwind.config.ts` radius keys pointed at `var(--shadow-xl/2xl)` | config | Silently ignored (harmless) but confusing | Fixed: radii are now CSS vars with identical production values | P3 | Done (no visual change) |

## 3. Screen by screen

| Screen | Finding | File | Why | Fix | Pri | Status |
|---|---|---|---|---|---|---|
| Explore (map/list) | Placeholder "Search a place, city or neighborhood" clipped at 390 pt (fits with Host Grotesk at 390, still clips at 320) | `pages/Explore.tsx` | Looks broken | Shorter placeholder, e.g. "Search places or areas" | P2 | CP16B (copy) |
| Explore | Filter chips bordered red/white; selected = filled red | `explore/FilterChips.tsx` | Competes with pins | Beige idle / ink selected, 44 pt touch area | P2 | Preview |
| Search | Back button 40×40 and clear-search button 28×28 | `pages/Search.tsx` | Under 44 pt | h-11 targets | P2 | CP16B |
| Lists hub | 2-column tile grid with coloured icon squares + a big Surprise card + header "+" and FAB (two add actions) | `pages/MyLists.tsx`, `ListGlyph` | Template look, FAB covers last tile, duplicated primary action | Single-column rows with neutral glyph, Surprise as first row, header "New list" text button; FAB remains the one add-item action | P1 | Preview |
| Lists hub | Tile "…" options 32×32 | `MyLists` `ListTile` | Small target | 44×44 | P1 | Preview |
| Personal list (restaurants) | "My Restaurants" still the pre-V2 layout: price slider, dropdowns, large photo cards | `pages/MyList.tsx`, `restaurants/RestaurantCard.tsx` | Inconsistent with every other list | Move onto the V2 list template | P1 | CP16B (structural) |
| Personal list (preset) | Audience pill, title 24 px bold, segments 2-line | `CustomListDetail` | Noise | Meta line, `type-title`, one-line segments | P2 | Preview |
| Shared list | "Just you two" pill; frosted header | `SharedListDetail` | Same | Meta "· Only you two" (aria kept) | P2 | Preview |
| List creation | Preset grid of coloured squares, all emphasised | `lists/v2/NewListSheet.tsx` | Hard to scan | Neutral glyphs, one primary "Create" | P3 | CP16B |
| Customize | Long sheet of toggles in cards | `lists/v2/CustomizeSheet.tsx` | Cards in a sheet | Grouped rows | P3 | CP16B |
| Editors (CP15.1 compact) | Uppercase tracking labels | `editor/CompactEditor.tsx` `FieldLabel` | Shouty, 10–11 px | Sentence-case 13 px label | P2 | Preview. Fit unchanged (see VISUAL_TESTS) |
| Item sheet / detail | Rating badge in red; photo header gradient overlay | `ListItems`, `CustomListItemCard` | Rating ≠ error | Star-gold token; no gradient | P2 | Preview (badge); CP16B (overlay) |
| Activity | Empty state: icon in tinted circle + two filled buttons | `pages/Activity.tsx` | Two primaries | One filled, one ghost; header "Find people" text button | P2 | Preview |
| Profile | Inline form + ~10 stacked cards; "Invite friends" lacks chevron; "Afiyeat Passport" vs "My Passport" naming; "Restaurants" stat label outdated (app is not restaurant-only) | `pages/Profile.tsx` | Long, inconsistent | Grouped settings rows; one name "My Passport"; label "Places" | P1 | Preview (title only); CP16B |
| My Passport | Stat boxes in a card grid; 11 px tagline; cards per section | `pages/MyPassport.tsx` | Cards in cards | Open numbers, hairline rows | P2 | Preview |
| Achievements | Trophy tile + progress inside card inside card | `pages/Achievements.tsx` | Same | Open "9 / 12", thin bar, badge grid without outer card (badge art kept) | P2 | Preview |
| Surprise Me | Gradient-ish dice card on hub | `MyLists`, `surprise/SurpriseSheet.tsx` | Decoration | First row on hub; sheet unchanged | P3 | Preview (entry) |
| Picks | Gradient cover heroes, uppercase "OFFICIAL AFIYEAT" pill, cards per item | `OfficialCollections`, `AfiyeatPicks` | Strongest "generated" look in the app | Flat cover colours, sentence-case verified mark, rows, optional serif titles | P1 | Preview |
| Notifications | Notification items as separate cards | `pages/Activity.tsx` (activity feed) | Density | Rows with unread dot | P3 | CP16B |
| Recipes | Gradient recipe cards | `recipes/RecipeCard.tsx` | Same as X6 | Photo or flat | P3 | CP16B |
| Apple Notes import | Long instruction box in a tinted card | `lists/ImportListSheet.tsx` | Wall of text | 3 numbered short steps | P3 | CP16B |
| Empty states | Mixed: illustration tile vs text-only | various | Inconsistent | Icon + one line + one action | P3 | Preview (Activity, lists) |
| Loading | Skeletons sized for old cards | various | Layout jump on load into rows | Skeletons match rows | P3 | CP16B / CP20 |
| Offline / error | Error text in red card; retry present (good) | inline error blocks in list/Passport pages | Fine functionally | Danger-surface token, keep wording | P3 | Preview tokens |
| Public profile / public list | Same card patterns as signed-in | `pages/PublicProfile.tsx`, `pages/PublicListDetail.tsx` | Consistency | Same tokens | P3 | CP16B |
| Homepage (documentation only) | Gradient hero, two-tone headline "Your food journey, all in one place" (restaurant-only message), icon-in-tinted-square feature grid, pill tags, dual CTA | `pages/Index.tsx` | Most template-like page; message out of date | Redesign in CP19 | — | Deferred (CP19) |

## 4. Functional issues seen (documented, not fixed here)

- Explore search placeholder truncation; Search page 28–40 pt buttons (above) — copy fix, trivial, left for CP16B to keep CP16A preview-only.
- My Restaurants is not on the Lists V2 template (structural; CP16B or later).
- Dark mode never activates (CP16B wiring).
- Profile naming: "Afiyeat Passport" vs "My Passport".

## 5. Things that are fine and were kept

Preset emojis, achievement badge art, status icons, functional line icons, the CP15.1 compact editor
structure (fixed Cancel/Save, Notes/Photos/Location/Details pages, validation, retry), Apple/Google
sign-in buttons, the logo, sign-in/sign-up typography, and all privacy/confirmation/safety copy.

## 6. CP16B outcome (December 2026)

All P1 and P2 findings above were addressed in CP16B, except where noted below. `CP16B_REPORT.md` has the
detail.

**Addressed**
- **X1–X9 and X11–X13** (colour, typeface, nested cards, frosted bars, dark mode, gradients, pills, type
  sizes, touch targets, status segments, pins, filler copy): done.
- **X10 (double header):** the header is now solid. The logo and the header height were kept unchanged
  on purpose (the logo is not to change). The avatar menu stays, because it holds account navigation
  (Profile, Invite friends, Moderation for admins, Log out).
- **Explore:** the placeholder is now "Search places or areas", and the chips and pins are converted.
- **Lists hub:** grid and rows.
- **Personal and shared lists:** done.
- **My Restaurants:** header, status tabs, controls, rows, cards and details are converted. The structure
  is kept: the price slider and the type and sort menus.
- **Editors:** labels, green selection and input style are converted. The fit is unchanged.
- **Profile:** grouped rows.
- **Passport, Achievements, Picks, Activity, Search, Recipes, Import, Surprise Me, Shape Afiyeat and the
  public pages:** done.

**Not changed**
- **The public homepage (`Index.tsx`)** is CP19. It keeps Poppins and its layout, and only the shared
  colour tokens reach it.
- **"Restaurants" on the Profile stat** is kept, because that number counts My Restaurants only.
  Renaming it to "Places" would misdescribe it.
- **X14 (animations)** belongs to CP20 and CP23.
