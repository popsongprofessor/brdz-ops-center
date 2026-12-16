# Publish v1.1.0: BRDZ Onboarding (Pipeline only)  ·  prepared 2026-12-11 (ET)

Needs BOTH: (1) Apps Script new version, then (2) Squarespace Block 9. Do them in that order.

| File here | Goes to |
|---|---|
| Code.gs | Apps Script project "BRDZ Onboarding" → Code.gs (replace all) |
| Logic.gs | same project → Logic.gs (replace all) |
| appsscript.json | unchanged from live (copy only if you want parity) |
| onboarding-codeblock.html | Squarespace Operations Center → Block 9 (replace the whole contents). OB_URL is already the live /exec URL. |

1. Apps Script: paste Code.gs + Logic.gs → Save → Deploy → Manage deployments → pencil → Version: New version → Deploy. URL stays the same. Script properties (PIN, QUO_API_KEY, etc.) untouched.
2. Smoke test (POST, same as before): login with the PIN, then action "list" for DII5 must return keys "sections" (3) and "hiddenComplete". Candidates tab gains 3 columns at the far right: briefed_on_training, briefed_on_training_at, briefed_on_training_by (nothing moved/deleted).
3. Squarespace Block 9: replace contents with onboarding-codeblock.html, save. Check #/onboarding shows ONE tile (Pipeline Board) and #/onboarding/board shows the dark line between Background check and Paperwork. Old #/onboarding/flags|intake|offboard must land on the board.
Rollback: ../backup-v1.0.0/ (Code.gs, Logic.gs, onboarding-codeblock.html).

Backend: Apps Script actions "intake" and "offboard" still exist but nothing in the page calls them any more.
