# Publish v1.1.1: BRDZ Onboarding, Pipeline Board marked "Coming soon" (PIN-gated)  ·  prepared 2026-12-12 (ET)

Only the page (Code Block) changes. **No Apps Script code change and no Apps Script redeploy is needed.**

| File here | Goes to |
|---|---|
| onboarding-codeblock.html | Squarespace Operations Center, Block 9 (Onboarding): replace the whole contents. Also use it for the standalone Operations Center copy (big-red-operations-center.pages.dev) if that copy carries Block 9. OB_URL is already the live /exec URL. |

## What changed vs v1.1.0 (page only)
- The **Pipeline Board** tile on #/onboarding now shows a grey **"Coming soon"** badge next to its name (same grey #9CA3AF as the HR "Soon" badge). The tile is still a normal link, so anyone can click it.
- The PIN gate is unchanged and still checked by Apps Script. The gate now shows **"Coming soon — PIN required."** above the usual explanation.
- The PIN is not in the page (HTML/JS). It is only in Apps Script Script Property `PIN`.
- Nothing else changed: Pipeline layout, dark line, Paperwork steps, profiles, Quo texting.

## PIN
1. Apps Script project "BRDZ Onboarding" → Project Settings → Script Properties → set `PIN` to the value in `/home/box/secrets/brdz_onboarding_pin` (read the file; do not paste the value into chat, docs or commits). Takes effect on the next login immediately; no redeploy needed.
2. Note: sessions are random tokens kept in CacheService for up to 6 h (sliding while in use) and are **not** tied to the PIN. Anyone already signed in with the old PIN stays signed in until their session expires or they press "sign out". If that matters, they can sign out, or wait up to 6 h of inactivity.

## Steps
1. (If the PIN property isn't the new value yet) update Script Property `PIN` as above.
2. Replace Block 9 contents with onboarding-codeblock.html and save.
3. Check: #/onboarding shows the Pipeline Board tile with a "Coming soon" badge → click it → PIN gate ("Coming soon — PIN required.") → wrong PIN shows "Wrong PIN." → the new PIN opens the Pipeline.

Tests (local, mocked backend): backend 45/45, UI 21/21.
Rollback: ../backup-v1.1.0-pre-v1.1.1/onboarding-codeblock.html (v1.1.0 page), or ../publish-v1.1.0/.
