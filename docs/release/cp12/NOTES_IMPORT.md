# Import a list (CP12)

**Where to find it:** Lists › + › **Import a list** ("Already have a list in Apple Notes? Bring it into Afiyeat."). You can also open it with `/my-lists?import=1`.

**Steps:** paste or choose a file → review → import → results.

## Supported input
- **Paste:** type or long-press › Paste into the box. The **Paste** button reads the clipboard only when you tap it.
- **Files:** Markdown (`.md`, `.markdown`) or text (`.txt`), up to about 200 KB. The file is read on the phone and never uploaded.
- **Formats:**
  - one item per line
  - bullets: `- * + • ◦ ▪ – — · ● ○ ■`
  - numbered lists: `1.`, `1)`, `(1)`
  - Markdown checklists: `- [ ]`, `- [x]`
  - Unicode checkboxes: `☐ □ ◻️ ⬜` (unticked) and `☑ ☒ ✅ ✔ ✓` (ticked)
  - Markdown headings, a plain title line, sub-headings ending in `:`
  - blank lines, indentation, CRLF line endings, non-breaking spaces
- **Limits:** 100,000 characters and 500 rows. You're told if anything goes over.

## Parsing
- Parsing happens locally, with no AI and no network calls.
- **Nothing is dropped silently.** Every non-blank line becomes a row. Only bare markers (`-` or an empty box) are skipped.
- These rows start **deselected** so you can review them:
  - sub-headings
  - indented detail lines under an item
  - sentence-like lines
- Names keep their punctuation, accents, non-Latin scripts and emoji.
- Markdown emphasis wrapped around a whole name is removed.
- A clear title is suggested as the list name.
- A street address is split off only when it's written out explicitly, as in `Name - 123 Main St` or `Name, 123 Main St`. Nothing is matched to Apple Maps, and imports make no Apple Maps requests.

## List type and destination
- **List type:** you pick one of the 14 presets. A heading such as "Movies to watch" is shown as a *suggestion*, never pre-selected.
- **Destination:** a compatible existing list of that preset (or My Restaurants, for Restaurants), or a **new private list** with the preset's defaults. A new list is named after the heading, and you can rename it. Its settings can be changed later in List settings.
- Older lists are never converted.

## Statuses
- **Items:** go into the destination's wishlist status, using that list's own status names (the same rule as Quick Save).
- **Ticked items:** go into a done status **only if you confirm** "mark as done". The suggestion is the preset's last status, or the single status that clearly means done. If neither exists, you choose.
- **My Restaurants:** confirmed "Been There" items get no invented visit date.

## Duplicates
- A repeat within the paste is flagged and skipped by default.
- An item already in the destination is flagged and **skipped by default**.
- **Same name, different stated address** counts as another branch: it's kept and flagged "check". The save-time duplicate check also recognises different typed addresses, so chain locations aren't refused.
- Existing items are never changed.

## Running, results and retry
- Three items are saved at a time, with a progress count.
- The results show how many were **imported**, how many were **already there and skipped**, and how many **failed**. "Import complete" appears only when nothing failed.
- **Retry** runs only the failed rows.
- A new list is created once, with a fixed id, and reused on retry.
- A failure whose answer was lost and later turns up as "already there" counts as imported.
- Double taps start a single run.
- Closing the sheet, signing out or switching accounts stops the import before its next row and forgets the pasted note.
- Nothing is ever deleted.

## Privacy
- The note stays on the phone until you tap **Import N items**.
- Only the names, the explicitly typed addresses and the chosen statuses are saved.
- Note contents are never logged.
