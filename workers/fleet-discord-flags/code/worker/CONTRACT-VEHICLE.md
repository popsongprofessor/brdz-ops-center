# Contract: Worker -> Google Apps Script ("BRDZ Ops Center Data" -> VehicleFlags tab)

Second command in the same Discord app and Worker as "Flag for HR" (see CONTRACT.md). Different destination: the
**Ops Center** Apps Script web app and the **VehicleFlags** tab of **BRDZ Ops Center Data**.

## Request
`POST <FLEET_WEBAPP_URL>` (ends in `/exec`), `Content-Type: text/plain;charset=utf-8`, redirects followed.

```json
{
  "key": "<Worker secret FLEET_SHARED_KEY == Apps Script property VEHICLE_FLAGS_KEY>",
  "action": "appendVehicleFlag",
  "tab": "VehicleFlags",
  "flag": {
    "flagId": "VFLAG-261210-B7Q2",              // VFLAG-YYMMDD-XXXX (America/Detroit date, 4 random chars)
    "flaggedAt": "12/10/2026 05:58",            // America/Detroit, MM/DD/YYYY HH:mm
    "flaggedAtIso": "2026-12-10T10:58:11.000Z",
    "flagger": "Alex Smith (@alex123, id 1111)", "flaggerId": "1111", "flaggerUsername": "alex123",
    "messageAuthor": "Pat Jones (@pat, id 2222)", "messageAuthorId": "2222", "messageAuthorUsername": "pat",
    "messageText": "full text...\n[attachments] https://cdn.discordapp.com/...",
    "attachments": ["https://cdn.discordapp.com/..."],
    "messageSentAt": "2026-12-10T10:50:00.000000+00:00",
    "messageLink": "https://discord.com/channels/<guild or @me>/<channel>/<message>",
    "context": "Server channel #dispatch | Group DM | DM | DM with the app | DM or group DM",
    "guildId": null, "channelId": "555", "messageId": "999",
    "vehicle": "Van 204",                       // free text: van number, plate or VIN (trimmed, max 60)
    "issueType": "Mechanical | Brakes | Tires or wheels | Warning light | Body damage or accident | Lights or mirrors | Fluids or leak | Interior or cleanliness | Missing equipment | Other",
    "groundable": "Yes | No | Not sure",        // "Is this groundable for this reason?"
    "station": "DII4 | DII5",
    "note": "optional text",
    "status": "In Review", "handledBy": "", "resolutionNotes": ""
  }
}
```

## Response (JSON)
- `{ "ok": true, "flagId": "VFLAG-...", "row": 7 }`
- Repeat of a saved flagId (the Worker retries once): `{ "ok": true, "flagId": "...", "duplicate": true, "row": 7 }`
- `{ "ok": false, "error": "forbidden" | "missing flagId" | "missing vehicle" | "bad station" | ... }`

The Worker shows the flagger `⚠️ That did NOT reach Fleet: Fleet sheet: <error>` on any `ok:false`, a non-JSON answer, or a thrown error.

## Sheet tab `VehicleFlags` (header row 1; the script reads/writes BY HEADER NAME, so column order can change)
Flag ID | Flagged At | Station | Vehicle | Issue Type | Groundable | Status | Handled By | Resolution Notes | Reviewed At |
Flagger | Message Author | Message Text | Message Link | Context | Note | Photos | Photo Files | EtaDate | NotesHistory

Status values (v2, 12/12/2026) `In Review`, `In Progress`, `Resolved`, `Dismissed` (dropdown). Flags always arrive as `In Review`; an old `New` reads as `In Review`.
`EtaDate` = YYYY-MM-DD, required while In Review ("Review by") or In Progress ("Fix ETA"), cleared when Resolved/Dismissed. `NotesHistory` = JSON array `[{at, by, status, eta, note}]`, append-only (`at` is ISO UTC); the script never edits or removes an entry.
`Resolution Notes` is the v1 free-text column: no longer written; if `NotesHistory` is empty its text is shown as the first (legacy) history entry and is copied into `NotesHistory` on the flag's first v2 update.
The two new columns are appended to an existing tab automatically on first read (no row or column moves).
`Photos` = the Discord attachment URLs, one per line. `Photo Files` = JSON of Drive copies (only if VEHICLE_FLAGS_PHOTO_FOLDER_ID is set).

## Dashboard actions (page -> same web app, key = VEHICLE_FLAGS_DASH_KEY; not used by the Worker)
`vehicleFlagsList {station?}` (each flag now has `etaDate` and `notesHistory`), `vehicleFlagsCount` (per station `{open, inReview, inProgress, overdue, groundable, new}`),
`vehicleFlagUpdate {id, status?, handledBy (required), etaDate (required for In Review / In Progress), note?}`,
`vehicleFlagPhoto {fileId, size}`. See the header of `apps-script/VehicleFlags.gs`.
