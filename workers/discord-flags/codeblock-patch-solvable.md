# Dashboard patch: show Solvable / Solved / Why-not on Discord flag cards (HR code block)

Written 12/10/2026. **Not applied.** `/workspace/brdz-hr-tools/codeblock/hr-codeblock.html` was not touched.
Puddleglum publishes Squarespace edits; after applying this to the HTML, hand the new block over as for earlier HR versions.

Works in both stages:
- **Before** the backend patch: the answers are only in `f.Note` as a trailing line `[Solvable by reporter: Yes · Solved: No · Why not: …]`.
  The card shows the note unchanged (this line is readable as is) and also pulls the three answers into badges by parsing that line.
- **After** the backend patch (`backend-patch-solvable.md`): the card reads `f['Solvable By Reporter']`, `f['Solved By Reporter']`, `f['Why Not Solved']`
  and hides the bracket line from the displayed note.

## 1. CSS: add after the `.hr-msg.fnote` rule (line ~104)

```css
    .hr-solv { display: flex; flex-wrap: wrap; gap: 6px; margin: 8px 0 0; font-size: 13px; }
    .hr-solv .tag { border-radius: 999px; padding: 3px 10px; background: #F3F4F6; color: #374151; font-weight: 600; }
    .hr-solv .tag.yes { background: #DCFCE7; color: #166534; }
    .hr-solv .tag.no { background: #FEE2E2; color: #991B1B; }
    .hr-msg.fwhy { background: #FEF3C7; }
```

## 2. JS: add helper above `function flagCard` (line ~461)

```js
    /* Solvable / solved answers. Prefers the sheet columns; falls back to the "[Solvable by reporter: …]" line the Worker appends to the note. */
    var SOLV_RE = /\n?\[Solvable by reporter: (Yes|No)(?: · Solved: (Yes|No))?(?: · Why not: ([\s\S]*?))?\]\s*$/;
    function flagSolv(f) {
      var o = { solvable: String(f['Solvable By Reporter'] || ''), solved: String(f['Solved By Reporter'] || ''), why: String(f['Why Not Solved'] || ''), note: String(f.Note || '') };
      var m = o.note.match(SOLV_RE);
      if (m) {
        if (!o.solvable) { o.solvable = m[1] || ''; o.solved = m[2] || ''; o.why = m[3] || ''; }
        o.note = o.note.replace(SOLV_RE, '');       // never show the line twice
      }
      return o;
    }
    function yn(label, v) { return v ? '<span class="tag ' + (v === 'Yes' ? 'yes' : 'no') + '">' + esc(label) + ': ' + esc(v) + '</span>' : ''; }
```

## 3. JS: in `flagCard` (line ~461), compute `var sv = flagSolv(f);` and change the note block

```diff
     function flagCard(f, statuses) {
       var st = f.Status || 'New', link = safeUrl(f['Message Link']);
+      var sv = flagSolv(f);
```

Replace this line:

```diff
-        (f.Note ? '<div class="hr-msg fnote"><span class="k">Flagger’s note</span>' + esc(f.Note) + '</div>' : '') +
+        (sv.solvable ? '<div class="hr-solv">' + yn('Solvable by reporter', sv.solvable) + (sv.solvable === 'Yes' ? yn('Solved by reporter', sv.solved) : '') + '</div>' : '') +
+        (sv.note ? '<div class="hr-msg fnote"><span class="k">Flagger’s note</span>' + esc(sv.note) + '</div>' : '') +
+        (sv.why ? '<div class="hr-msg fwhy"><span class="k">Why wasn’t this solved by the reporter?</span>' + esc(sv.why) + '</div>' : '') +
```

Place the two badge/why lines exactly where the note line was (after the message, before the "Open message in Discord" link).

## 4. Optional: filter chips
No new filter is required. If HR wants one later: add a chip "Not solved by reporter" whose predicate is
`flagSolv(f).solved === 'No'` (same pattern as the existing status chips in `renderFlags`).

## 5. Reason names
The dashboard shows `f.Reason` as stored, so the new reasons (Behavior, Benefit question, For information only) appear automatically.
Old rows keep "Conduct or harassment" / "Safety concern" as written. No list in the code block needs changing.

## 6. Check after publishing
- An old flag (no answers) looks exactly as before.
- A flag with `Solvable: No` shows one red "Solvable by reporter: No" badge and no "Solved" badge.
- A flag with `Solvable: Yes, Solved: Yes` shows two green badges.
- A flag with `Solvable: Yes, Solved: No` shows green + red badges and the yellow "Why wasn’t this solved by the reporter?" box.
