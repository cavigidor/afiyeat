# CP15.1 — measured editor fit (demo build, real viewport sizes, headless Chromium)

Overflow = how far the editor's content goes past the visible screen (0 = fits, no scrolling). Save = the primary action is on screen without scrolling. Small = touch targets under 44 pt.

Produced by `node scripts/preview/editor-fit.mjs` (`--text 1.3` for 130% text, `--keyboard` for 390×508 = 844 minus the iPhone keyboard). Raw data: `fit-*.json` here.

Quick Add (`shared-add`, `quick-add-place`) has no Save button by design: picking a result or tapping a chip saves.

## Normal text

| Editor | Viewport | Before overflow | Before Save | Before small | After overflow | After Save | After small |
|---|---|---|---|---|---|---|---|
| universal-add-restaurant | 390x844 | 89px | visible | 10 | 0px | visible | 0 |
| universal-add-custom | 390x844 | 0px | visible | 12 | 0px | visible | 0 |
| universal-add-shared | 390x844 | — | — | — | 0px | visible | 0 |
| restaurant-add | 390x844 | 189px | **hidden** | 7 | 0px | visible | 0 |
| restaurant-edit | 390x844 | 329px | **hidden** | 9 | 0px | visible | 0 |
| custom-edit | 390x844 | 95px | **hidden** | 9 | 0px | visible | 0 |
| custom-edit-books | 390x844 | 0px | visible | 9 | 0px | visible | 0 |
| shared-add | 390x844 | 0px | visible | 8 | 0px | n/a (Quick Add) | 0 |
| shared-edit | 390x844 | 0px | visible | 5 | 0px | visible | 0 |
| quick-add-place | 390x844 | 0px | **hidden** | 0 | 0px | n/a (Quick Add) | 0 |
| universal-add-restaurant | 320x568 | 385px | visible | 9 | 147px | visible | 0 |
| universal-add-custom | 320x568 | 263px | visible | 11 | 151px | visible | 0 |
| universal-add-shared | 320x568 | — | — | — | 233px | visible | 0 |
| restaurant-add | 320x568 | 464px | **hidden** | 7 | 19px | visible | 0 |
| restaurant-edit | 320x568 | 616px | **hidden** | 9 | 149px | visible | 0 |
| custom-edit | 320x568 | 354px | **hidden** | 9 | 19px | visible | 0 |
| custom-edit-books | 320x568 | 78px | **hidden** | 9 | 0px | visible | 0 |
| shared-add | 320x568 | 221px | **hidden** | 8 | 0px | n/a (Quick Add) | 0 |
| shared-edit | 320x568 | 68px | **hidden** | 5 | 101px | visible | 0 |
| quick-add-place | 320x568 | 0px | **hidden** | 0 | 0px | n/a (Quick Add) | 0 |

## 130% text

| Editor | Viewport | Before overflow | Before Save | Before small | After overflow | After Save | After small |
|---|---|---|---|---|---|---|---|
| universal-add-restaurant | 390x844 | 428px | visible | 3 | 0px | visible | 0 |
| universal-add-custom | 390x844 | 235px | visible | 6 | 6px | visible | 0 |
| universal-add-shared | 390x844 | — | — | — | 108px | visible | 0 |
| restaurant-add | 390x844 | 501px | **hidden** | 2 | 0px | visible | 0 |
| restaurant-edit | 390x844 | 662px | **hidden** | 4 | 0px | visible | 0 |
| custom-edit | 390x844 | 323px | **hidden** | 3 | 0px | visible | 0 |
| custom-edit-books | 390x844 | 0px | visible | 6 | 0px | visible | 0 |
| shared-add | 390x844 | 157px | **hidden** | 3 | 0px | n/a (Quick Add) | 0 |
| shared-edit | 390x844 | 0px | visible | 1 | 0px | visible | 0 |
| quick-add-place | 390x844 | 0px | **hidden** | 0 | 0px | n/a (Quick Add) | 0 |
| universal-add-restaurant | 320x568 | 772px | visible | 3 | 276px | visible | 0 |
| universal-add-custom | 320x568 | 537px | visible | 6 | 282px | visible | 0 |
| universal-add-shared | 320x568 | — | — | — | 384px | visible | 0 |
| restaurant-add | 320x568 | 780px | **hidden** | 2 | 130px | visible | 0 |
| restaurant-edit | 320x568 | 962px | **hidden** | 4 | 265px | visible | 0 |
| custom-edit | 320x568 | 602px | **hidden** | 3 | 116px | visible | 0 |
| custom-edit-books | 320x568 | 223px | **hidden** | 6 | 0px | visible | 0 |
| shared-add | 320x568 | 456px | **hidden** | 3 | 0px | n/a (Quick Add) | 0 |
| shared-edit | 320x568 | 266px | **hidden** | 1 | 217px | visible | 0 |
| quick-add-place | 320x568 | 0px | **hidden** | 0 | 0px | n/a (Quick Add) | 0 |

## Keyboard open (390×508), after

| Editor | Overflow | Save | Small |
|---|---|---|---|
| universal-add-restaurant | 207px | visible | 0 |
| universal-add-custom | 131px | visible | 0 |
| universal-add-shared | 213px | visible | 0 |
| restaurant-add | 79px | visible | 0 |
| restaurant-edit | 129px | visible | 0 |
| custom-edit | 0px | visible | 0 |
| custom-edit-books | 0px | visible | 0 |
| shared-add | 0px | n/a (Quick Add) | 0 |
| shared-edit | 81px | visible | 0 |
| quick-add-place | 0px | n/a (Quick Add) | 0 |

`universal-add-shared` and `shared-add` didn't exist before CP15.1 (shared lists had no Universal Add form of their own).
