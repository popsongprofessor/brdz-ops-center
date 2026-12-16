# Backend patch: Solvable / Solved / Why-not columns for Discord flags (Code.gs, HR tools)

Written 12/10/2026 for Flag for HR Worker v1.1.0. **Not applied.** Code.gs was not touched.
Apply to `/workspace/brdz-hr-tools/apps-script/Code.gs` (current v1.3.0 text) and deploy a new Apps Script version.

## Why it is safe to apply any time
- The Worker already sends `flag.solvableByReporter`, `flag.solvedByReporter`, `flag.whyNotSolved` (values `"Yes"`/`"No"`/`""`).
- The CURRENT backend ignores unknown fields (it writes by header name from a fixed object), so nothing breaks before this patch.
- Until it is applied, the same answers are also appended to the end of the stored **Note** as e.g.
  `[Solvable by reporter: Yes · Solved: No · Why not: …]`, so nothing is lost.
- `hrRead_` auto-appends any header from `HR_TABS` that is missing in the sheet, so the three new columns appear at the right of the
  DiscordFlags tab the first time anything reads it. Existing rows are left blank for these columns.

## 1. `HR_TABS.DiscordFlags` (around line 57): add 3 headers at the END

```diff
   DiscordFlags: ['Flag ID', 'Flagged At', 'Flagger', 'Message Author', 'Message Text', 'Message Link', 'Context', 'Reason',
-    'Status', 'Reviewer', 'Review Notes', 'Reviewed At', 'Note'],
+    'Status', 'Reviewer', 'Review Notes', 'Reviewed At', 'Note',
+    'Solvable By Reporter', 'Solved By Reporter', 'Why Not Solved'],
```

(Append at the end so existing column positions do not move.)

## 2. `hrAppendDiscordFlag_` (around line 404): store the new fields

```diff
   var row = {
     'Flag ID': id, 'Flagged At': f.flaggedAt || f.flaggedAtIso || '', Flagger: f.flagger || '', 'Message Author': f.messageAuthor || '',
     'Message Text': cap(f.messageText), 'Message Link': f.messageLink || '', Context: f.context || '', Reason: f.reason || '',
-    Note: cap(f.note), Status: HR_FLAG_STATUSES.indexOf(f.status) === -1 ? 'New' : f.status, Reviewer: f.reviewer || '', 'Review Notes': f.reviewNotes || ''
+    Note: cap(f.note), Status: HR_FLAG_STATUSES.indexOf(f.status) === -1 ? 'New' : f.status, Reviewer: f.reviewer || '', 'Review Notes': f.reviewNotes || '',
+    'Solvable By Reporter': hrYesNo_(f.solvableByReporter), 'Solved By Reporter': hrYesNo_(f.solvedByReporter), 'Why Not Solved': cap(f.whyNotSolved)
   };
```

Add this helper just above `hrAppendDiscordFlag_` (the doc comment above it should also list the three new fields):

```js
/** 'Yes' / 'No' / '' only (anything else is stored blank). */
function hrYesNo_(v) { v = String(v == null ? '' : v).trim().toLowerCase(); return v === 'yes' ? 'Yes' : v === 'no' ? 'No' : ''; }
```

Also extend the log line (optional):
```diff
-  hrLog_(ctx.who, 'appendDiscordFlag', 'flags', id, 'reason: ' + String(f.reason || '').slice(0, 80));
+  hrLog_(ctx.who, 'appendDiscordFlag', 'flags', id, 'reason: ' + String(f.reason || '').slice(0, 80) +
+    (f.solvableByReporter ? ' · solvable: ' + hrYesNo_(f.solvableByReporter) + (f.solvedByReporter ? ' · solved: ' + hrYesNo_(f.solvedByReporter) : '') : ''));
```

## 3. `hrWriteRow_` (line ~205): allow the long "Why Not Solved" text

`hrWriteRow_` caps most cells at 4000 characters, which is already enough for the 1000-character limit the Discord form enforces,
so **no change is required**. (Only add `|| h === 'Why Not Solved'` to the 45000 list if you ever raise that limit.)

## 4. Nothing needed for `reviewFlag`
`hrReviewFlag_` only changes the fields it is sent, so the new columns are preserved.

## 5. Quick self-checks after deploying (no secrets printed; do not post real flags)
- Open the sheet: DiscordFlags now has `Solvable By Reporter`, `Solved By Reporter`, `Why Not Solved` at the far right.
- Empty-flag check still gives `missing flagId` (key accepted, nothing written).
- Apps Script editor -> Run a small test, or in the unit-test VM: call `hrAppendDiscordFlag_({body:{flag:{flagId:'T-1', solvableByReporter:'yes', solvedByReporter:'No', whyNotSolved:'x'}}, who:'t'})`
  and expect the row to hold `Yes / No / x` (delete the test row afterwards).

## 6. After the backend is live: stop duplicating the answers in the Note
The Worker currently writes the `[Solvable by reporter: …]` line into the note. Once this patch is deployed, set in
`/workspace/brdz-discord-flags/wrangler.toml`:

```toml
APPEND_SOLVABLE_TO_NOTE = "0"
```
and run `npx wrangler deploy`. (New flags then carry the answers only in the three columns; flags saved before then keep the line in their Note.)
The dashboard patch (`codeblock-patch-solvable.md`) already hides that bracket line when the columns are filled, and still shows it for older rows.
