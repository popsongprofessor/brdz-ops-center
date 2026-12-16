# BRDZ "Flag for HR" Cloudflare Worker: deployment notes

## v1.1.0 (deployed 2026-12-10, ~11 PM ET): new reasons + "Solvable by reporter?" flow
- **Current Worker version id: `22611b33-2d30-4868-8eeb-4a766e0f9271`** (previous: 0954de2a-89f8-483e-9718-e1f9bd1ab275).
- Reasons, in order: Behavior, Attendance or scheduling, Complaint, Policy question, Benefit question, For information only, Other.
  Removed from the form: Safety concern, Conduct or harassment. Old keys `conduct` ("Behavior") and `safety` ("Safety concern") are still understood for forms opened before the deploy.
- Form 1: Reason, "Solvable by reporter?" (Yes/No, required), Note (optional). Solvable = No -> sent. Solvable = Yes -> ephemeral
  "Solved by reporter?" message with Yes / No buttons. Yes -> sent. No -> form 2 "Why wasn't this solved by the reporter?" (required) -> sent.
  Final confirmation unchanged: "Sent to HR for review (FLAG-...)". The button message is replaced on submit so it can't be clicked twice.
- KV keys (namespace FLAGS): `flag:<interactionId>` snapshot (1 h), `pend:<interactionId>` pending answers (15 min), `done:<interactionId>` flag id after a button-flow send (1 h).
- New var `APPEND_SOLVABLE_TO_NOTE = "1"`: also writes `[Solvable by reporter: Yes · Solved: No · Why not: ...]` at the end of the Note until the sheet backend has columns.
  Set to "0" and redeploy after applying backend-patch-solvable.md.
- New fields sent to the sheet in `flag`: `solvableByReporter`, `solvedByReporter`, `whyNotSolved` ("Yes"/"No"/""). The current backend ignores them (safe).
- Command registration unchanged (name/type/contexts same), so scripts/register-command.mjs was NOT re-run.
- Patch files (not applied): backend-patch-solvable.md (Code.gs), codeblock-patch-solvable.md (dashboard).
- Tests: `npm test` 26/26 pass (mocked KV and fetch). Post-deploy: GET / -> 200; unsigned and fake-signature POST /interactions -> 401; secrets DISCORD_PUBLIC_KEY and SHEET_SHARED_KEY still present.
- Backups: src/index.js.bak, test/flags.test.mjs.bak, wrangler.toml.v1.1.bak, DEPLOYED.md.bak, CONTRACT.md.bak.

Cloudflare account: Brdzstummec@gmail.com's Account (ID d8b26a1530f73025f73e91e9ca0baa29), wrangler 4.171.1, OAuth login on the box.

## Done
- KV namespace **FLAGS** created. id = `db20a86bb68a40299700596f0f1c3cb2` (put in wrangler.toml under `[[kv_namespaces]]`).
- wrangler.toml: added `account_id`; set `SHEET_WEBAPP_URL` to the HR web app
  https://script.google.com/macros/s/AKfycbzjoLNOBGM5tiRp1xvzSoYh4blPQwnDGWFsE68QMEoVQ_RdlQUuPnamwOA0trKDLoxwxQ/exec (live backend reports version 1.2.1).
  Previous wrangler.toml saved as wrangler.toml.bak.
- workers.dev subdomain: `npx wrangler deploy` run in agent mode (`CLAUDECODE=1`) auto-registered the account's
  workers.dev subdomain **brdz-discord-flags** (log: "Success! It may take a few minutes for DNS records to update.").
- Local unit tests: 13/13 pass.
- Backend key check (no row written): POST appendDiscordFlag with a wrong key -> `{"ok":false,"error":"forbidden"}`;
  with the DISCORD_FLAGS_KEY from /workspace/brdz-hr-tools/SECRETS.md and an empty flag -> `{"ok":false,"error":"missing flagId"}`
  (key accepted, nothing written). So the stored key matches the Apps Script script property.

## DEPLOYED (2026-12-08 6:10 PM ET)
Cloudflare email verified; deploy succeeded.
- Worker URL: https://brdz-discord-flags.brdz-discord-flags.workers.dev
- Interactions Endpoint URL (put in Discord Developer Portal -> General Information):
  https://brdz-discord-flags.brdz-discord-flags.workers.dev/interactions
- Secrets set (via stdin, never printed): DISCORD_PUBLIC_KEY, SHEET_SHARED_KEY (= DISCORD_FLAGS_KEY in /workspace/brdz-hr-tools/SECRETS.md).
  Current Worker version: 0954de2a-89f8-483e-9718-e1f9bd1ab275
- Vars: TIMEZONE=America/Detroit, SHEET_WEBAPP_URL (HR /exec), ALLOWED_USER_IDS="" (anyone who installs the app).
- KV FLAGS: db20a86bb68a40299700596f0f1c3cb2
- Checks:
  - GET / -> 200 "BRDZ Flag for HR is running."
  - POST /interactions with no signature -> 401 "Bad request signature"
  - POST /interactions with a fake 64-byte signature -> 401 "Bad request signature"
  - GET /interactions -> 404 (expected; Discord uses POST)
  - Correctly signed Discord PING: not tested (no Discord private key). Discord's portal test does this when saving the endpoint.

## Remaining
- Discord Developer Portal: set Interactions Endpoint URL to the one above and Save (Discord sends a PING; needs DISCORD_PUBLIC_KEY correct).
- Register the "Flag for HR" message command: `DISCORD_APP_ID=... DISCORD_BOT_TOKEN=... node scripts/register-command.mjs` (needs the bot token).
- Give teammates the install link: https://discord.com/oauth2/authorize?client_id=<APPLICATION_ID>&integration_type=1&scope=applications.commands

## Key rotation plan for DISCORD_FLAGS_KEY (not done)
See the report / SETUP.md "Rotate a secret". Summary:
1. Generate a new 48-char random key into a new file on the box (chmod 600), never echo it.
2. Apps Script browser editor (needs browser): Project Settings -> Script Properties -> edit DISCORD_FLAGS_KEY -> save.
   Script properties take effect immediately; no redeploy of the web app is needed.
3. Worker: pipe the new key into `npx wrangler secret put SHEET_SHARED_KEY` (creates a new Worker version, live at once).
4. Update /workspace/brdz-hr-tools/SECRETS.md.
5. Verify with the no-write check: POST appendDiscordFlag with the new key and an empty flag -> "missing flagId"; old key -> "forbidden".
Between steps 2 and 3, flags fail with "HR sheet: forbidden".

## v1.2.0 (deployed 2026-12-11, ~1:28 AM ET): added "Flag Vehicle Issue" (Fleet)
- **Current Worker version id: `e7af8296-90d7-4889-ab65-d2716e5ea0a6`** (previous: `22611b33-2d30-4868-8eeb-4a766e0f9271`).
- Backup: `/workspace/brdz-discord-flags.pre-vehicle-2026-12-11`.
- Applied rebased `/workspace/fleet-discord-flags/code/worker.patch` (keeps HR v1.1.0 Solvable/Solved flow intact).
- Added var `FLEET_WEBAPP_URL` pointing to BRDZ Robot Tools (`…-CGF1j9G/exec`, Version 4) and secret `FLEET_SHARED_KEY` (matches `VEHICLE_FLAGS_KEY`).
- Tests: `npm test` 46/46 pass.
- Registered BOTH global message commands (`DISCORD_APP_ID=1579747318821818370`): **Flag for HR** (`1580009778447650877`) and **Flag Vehicle Issue** (`1580833545713229997`).
- Post-deploy checks: GET `/` → 200; unsigned POST `/interactions` → 401.
- Discord app renamed from **Flag for HR** to **BRDZ Flags** on 2026-12-11 (~8:26 AM ET); Interactions Endpoint URL unchanged.

## Nickname capture (deployed 2026-12-11, ~10:50 PM ET)
- Worker version id: `04fadc11-22ad-41dd-b8a0-533b36bfd033` (previous e7af8296).
- Flagger and Message Author now prefer the server nickname, then global display name, then username; format unchanged: `Name (@username, id 123)`.
- Backups: src/index.js.pre-nick.bak, test/flags.test.mjs.pre-nick.bak. Tests 48/48.
