# Contract: Worker -> Google Apps Script ("BRDZ HR Tools Data" -> DiscordFlags tab)

No handler for this existed in `/workspace/brdz-hr-tools/` when this was written (folder not present), so this
contract is defined here. If the other worker's script already has a different shape, change only
`src/sheets.js` (one function) or merge `apps-script/DiscordFlags.gs`.

## Request
`POST <SHEET_WEBAPP_URL>` (the Apps Script web app, ends in `/exec`), `Content-Type: text/plain;charset=utf-8`
(so no CORS preflight; Apps Script reads `e.postData.contents`). Redirects are followed.

```json
{
  "key": "<shared key; Worker secret SHEET_SHARED_KEY == Apps Script property DISCORD_FLAGS_KEY>",
  "action": "appendDiscordFlag",
  "tab": "DiscordFlags",
  "flag": {
    "flagId": "FLAG-261208-K3F9",
    "flaggedAt": "12/08/2026 14:05",            // America/Detroit, MM/DD/YYYY HH:mm
    "flaggedAtIso": "2026-12-08T19:05:11.000Z",
    "flagger": "Alex Smith (@alex123, id 1111)",
    "flaggerId": "1111", "flaggerUsername": "alex123",
    "messageAuthor": "Pat Jones (@pat, id 2222)",
    "messageAuthorId": "2222", "messageAuthorUsername": "pat",
    "messageText": "full text...\n[attachments] https://cdn.discordapp.com/...",
    "attachments": ["https://cdn.discordapp.com/..."],
    "messageSentAt": "2026-12-08T19:00:00.000000+00:00",
    "messageLink": "https://discord.com/channels/<guild or @me>/<channel>/<message>",
    "context": "Server channel #dispatch | Group DM | DM | DM with the app | DM or group DM",
    "guildId": null, "channelId": "555", "messageId": "999",
    "reason": "Behavior | Attendance or scheduling | Complaint | Policy question | Benefit question | For information only | Other  (older rows: Conduct or harassment, Safety concern)",
    "note": "optional text (v1.1.0: may end with [Solvable by reporter: Yes · Solved: No · Why not: ...])",
    "solvableByReporter": "Yes | No | \"\" (v1.1.0)",
    "solvedByReporter": "Yes | No | \"\" (only when solvable is Yes)",
    "whyNotSolved": "text, only when solved is No",
    "status": "New",
    "reviewer": "", "reviewNotes": ""
  }
}
```

## Sheet row (tab `DiscordFlags`, header row 1, appended in this column order)
| A | B | C | D | E | F | G | H | I | J | K | L |
|---|---|---|---|---|---|---|---|---|---|---|---|
| Flag ID | Flagged At | Flagger | Message Author | Message Text | Message Link | Context | Reason | Note | Status | Reviewer | Review Notes |

Status values: `New`, `In Review`, `Resolved`, `Dismissed` (dropdown). New flags always arrive as `New`.
Fields not in a column (ids, ISO time, attachments list, channel/guild ids) are in the JSON for future use;
attachment URLs are also appended to Message Text.

## Response (JSON)
- Success: `{ "ok": true, "flagId": "FLAG-...", "row": 7 }`
- Repeat of an already-saved flagId (Worker retries once): `{ "ok": true, "flagId": "...", "duplicate": true, "row": 7 }`
- Failure: `{ "ok": false, "error": "forbidden" | "missing flagId" | "bad json" | "unknown action" | ... }`

The handler checks `key`, takes a script lock, ignores a repeated `flagId`, neutralizes cells starting with
`= + - @` (formula injection), and creates the tab with headers if it does not exist.
