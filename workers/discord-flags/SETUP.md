# BRDZ "Flag for HR": setup (Clifford's personal Discord + free Cloudflare)

What it does: anyone on the team who installs the app can right-click (phone: long-press) **any** message, including in
DMs and group DMs, choose **Apps → Flag for HR**, pick a reason, add an optional note, and Submit. The flag lands as a
row on the **DiscordFlags** tab of **BRDZ HR Tools Data**. Only the person flagging sees a private confirmation; the
other person is never notified.

Keep these private: the **Bot Token**, the **shared key**, and the Cloudflare login. Never paste them into Discord, a
sheet, or this repo.

Values you will collect (write them in a private note):
| Name | Where it comes from | Where it goes |
|---|---|---|
| Application ID | Discord Developer Portal → General Information | `register` script; install link |
| Public Key | Discord Developer Portal → General Information | Worker secret `DISCORD_PUBLIC_KEY` |
| Bot Token | Developer Portal → Bot → Reset Token | **only** the one-time `register` command (not stored in the Worker) |
| Shared key | you make it up: 40+ random letters and numbers | Worker secret `SHEET_SHARED_KEY` **and** Apps Script property `DISCORD_FLAGS_KEY` |
| Apps Script web app URL | Step 2 (ends in `/exec`) | `SHEET_WEBAPP_URL` in `wrangler.toml` |
| Worker URL | printed by `wrangler deploy` | Developer Portal → Interactions Endpoint URL |
| (optional) Allowed user IDs | Discord → Settings → Advanced → Developer Mode on; right-click a person → Copy User ID | `ALLOWED_USER_IDS` in `wrangler.toml` |

You need Node.js (nodejs.org, LTS) on the computer you run these from.

---

## Step 1: Create the Discord app (signed in as Clifford's personal account)
1. Go to **https://discord.com/developers/applications** and sign in with Clifford's personal Discord account.
2. Click **New Application**. Name it **Flag for HR** (or "BRDZ HR Flag"), tick the terms box, **Create**.
3. **General Information** page: copy the **Application ID** and the **Public Key** into your note. Optionally add an app icon. Save.
4. Left menu **Installation**:
   - Under **Installation Contexts**, tick **User Install** (leave **Guild Install** unticked unless you also want server installs).
   - Under **Install Link**, choose **Discord Provided Link**.
   - Under **Default Install Settings → User Install**, **Scopes** must include `applications.commands`. Click **Save Changes**.
5. Left menu **Bot**:
   - Turn **Public Bot** ON (needed so teammates, not just you, can install it). You can restrict who can actually use it with `ALLOWED_USER_IDS`.
   - Click **Reset Token**, confirm, and copy the **Bot Token** into your note. It's shown once.
   - Leave all Privileged Gateway Intents OFF. The app doesn't need them.
6. Don't set the Interactions Endpoint URL yet (Step 4: it needs the deployed Worker).

## Step 2: Add the sheet handler (Google Apps Script)
Skip any part the sheet-build already did; this just needs to end with a deployed web app that accepts the contract in `CONTRACT.md`.
1. Open the Google Sheet **BRDZ HR Tools Data** → **Extensions → Apps Script**.
2. Paste in `apps-script/DiscordFlags.gs`. If the project already has a `doPost`, don't keep two: add the two lines from the "MERGE NOTE" at the top of the existing `doPost` and delete the stand-alone `doPost` from the pasted file.
3. Make up the **shared key** (40+ random letters/numbers). In Apps Script: gear icon **Project Settings → Script properties → Add script property**: name `DISCORD_FLAGS_KEY`, value = the shared key. Save.
4. **Deploy → New deployment** (or **Manage deployments → pencil → Version: New version** if one exists) → type **Web app**, Execute as **Me**, Who has access **Anyone**. Approve the permissions prompt (**Advanced → Go to project → Allow**). Copy the **Web app URL** (ends in `/exec`) into your note.
5. The **DiscordFlags** tab (with headers and a New / In Review / Resolved / Dismissed dropdown) is created automatically on the first flag.

## Step 3: Deploy the Worker (free Cloudflare account)
1. Create a free account at **https://dash.cloudflare.com/sign-up** (no card needed) and verify the email.
2. In a terminal:
   ```
   cd /workspace/brdz-discord-flags      # or wherever this folder lives
   npm install
   npx wrangler login                    # opens the browser; click Allow
   npx wrangler kv namespace create FLAGS
   ```
   It prints an `id = "..."`. Paste it into `wrangler.toml` replacing `REPLACE_WITH_KV_ID`.
3. In `wrangler.toml` set `SHEET_WEBAPP_URL` to the Apps Script URL from Step 2. Optionally set `ALLOWED_USER_IDS` (comma-separated; empty = anyone who installs it). `TIMEZONE` is already `America/Detroit`.
4. Add the two secrets (each command asks you to paste the value):
   ```
   npx wrangler secret put DISCORD_PUBLIC_KEY      # the Public Key from Step 1
   npx wrangler secret put SHEET_SHARED_KEY        # the same shared key as Apps Script DISCORD_FLAGS_KEY
   ```
   (If it says the Worker doesn't exist yet, say **Y** to create it.)
5. Deploy: `npx wrangler deploy`. Copy the printed URL, e.g. `https://brdz-discord-flags.<your-subdomain>.workers.dev`. Opening it in a browser should say "BRDZ Flag for HR is running."

## Step 4: Tell Discord where the Worker is
1. Developer Portal → your app → **General Information** → **Interactions Endpoint URL**: enter `https://brdz-discord-flags.<your-subdomain>.workers.dev/interactions` → **Save Changes**.
   Discord sends a test PING; it only saves if the Worker answers correctly (so Step 3 must be done and `DISCORD_PUBLIC_KEY` correct).
2. Register the right-click command (one time, run from the project folder):
   ```
   DISCORD_APP_ID=<Application ID> DISCORD_BOT_TOKEN=<Bot Token> node scripts/register-command.mjs
   ```
   Expect `200` and JSON containing `"name":"Flag for HR"`. (Add `GUILD_INSTALL=1` to the front if you also want server installs.) Commands can take a few minutes to appear.

## Step 5: Install it and try it (Clifford)
1. Open the install link (below) and choose **Add to My Apps**, then **Authorize**.
2. In any DM or group DM, right-click a message → **Apps → Flag for HR** (on mobile: long-press → **Apps**). Pick a reason, Submit.
3. You should see a private "✅ Sent to HR for review" message, and a new row on **DiscordFlags**.

## Install link for teammates
```
https://discord.com/oauth2/authorize?client_id=<APPLICATION_ID>&integration_type=1&scope=applications.commands
```
Replace `<APPLICATION_ID>` with the Application ID. Send teammates that link. They click it → **Add to My Apps** → **Authorize**. It then works for them in every server, DM and group DM. They don't need a bot in any server.
(The same link is shown on Developer Portal → Installation → Install Link.)

## Day to day
- HR reviews on the **DiscordFlags** tab; set **Status** (New / In Review / Resolved / Dismissed), fill **Reviewer** and **Review Notes**.
- Rename the reasons: edit `REASONS` in `src/index.js`, then `npx wrangler deploy`.
- Limit who can flag: set `ALLOWED_USER_IDS` in `wrangler.toml`, redeploy. Everyone else gets a private "ask Clifford to add you."
- Live logs: `npx wrangler tail`.
- Rotate a secret: run its `wrangler secret put` again (and change the Apps Script property if it's the shared key).

## Troubleshooting
| What you see | Fix |
|---|---|
| Portal won't save the Interactions Endpoint URL | The URL must end in `/interactions`; `DISCORD_PUBLIC_KEY` secret must be exactly the Public Key; redeploy; try again. |
| "Flag for HR" doesn't appear under Apps | Re-run the register command; wait a few minutes; fully restart Discord. Check User Install is ticked (Step 1.4). |
| Teammate gets an error on the install link | Developer Portal → Bot → **Public Bot** ON; Installation → User Install ticked and saved. |
| "⚠️ That did NOT reach HR: …HR sheet: forbidden" | `SHEET_SHARED_KEY` (Worker) must equal Apps Script property `DISCORD_FLAGS_KEY`. |
| "⚠️ …script didn't answer properly" | Apps Script → Deploy → Manage deployments → pencil → **New version** → Deploy; access must be **Anyone**; code must contain `doPost`; `SHEET_WEBAPP_URL` must be the `/exec` URL. |
| "You're not set up to use Flag for HR" | Their Discord user ID isn't in `ALLOWED_USER_IDS`. |
| "That form expired" | The form sat open over an hour. Flag the message again. |

---

## Status (2026-12-08 6:10 PM ET)
- Step 3 done: KV `FLAGS` = `db20a86bb68a40299700596f0f1c3cb2`; `SHEET_WEBAPP_URL` filled in wrangler.toml; Worker deployed at
  https://brdz-discord-flags.brdz-discord-flags.workers.dev ; secrets DISCORD_PUBLIC_KEY and SHEET_SHARED_KEY set.
  Checks: GET / returns "BRDZ Flag for HR is running."; POST /interactions with a missing or bad signature returns 401.
- Step 4 next: set Interactions Endpoint URL to https://brdz-discord-flags.brdz-discord-flags.workers.dev/interactions in the
  Discord Developer Portal, then register the command (needs DISCORD_APP_ID + DISCORD_BOT_TOKEN).
- See DEPLOYED.md for details and the key rotation plan.
