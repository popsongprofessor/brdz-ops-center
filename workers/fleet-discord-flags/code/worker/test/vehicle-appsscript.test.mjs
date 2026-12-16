// VehicleFlags.gs run in a Node VM against an in-memory spreadsheet (no Google calls).
import { test } from "node:test";
import assert from "node:assert/strict";
import vm from "node:vm";
import fs from "node:fs";

const GS = new URL("../apps-script/VehicleFlags.gs", import.meta.url);
const STANDALONE = new URL("../apps-script/VehicleFlagsStandalone.gs", import.meta.url);

function makeEnv(props, { withStandalone = false, fetchImpl, preset, maxCols = 26 } = {}) {
  const grid = preset ? preset.map((r) => r.slice()) : [];   // grid[r][c], 0-based; "preset" = an existing v1 tab
  let sheetExists = !!preset;
  let maxColumns = maxCols, inserted = 0;
  const formats = new Set();
  const sheet = {
    getLastRow: () => grid.length,
    getLastColumn: () => grid.reduce((m, r) => Math.max(m, r.length), 0),
    getMaxRows: () => 1000, getMaxColumns: () => maxColumns, insertColumnsAfter(_, n) { maxColumns += n; inserted += n; },
    getRange(r, c, nr = 1, nc = 1) {
      return {
        getValues: () => Array.from({ length: nr }, (_, i) => Array.from({ length: nc }, (_, j) => (grid[r - 1 + i] || [])[c - 1 + j] ?? "")),
        setValues(v) { v.forEach((row, i) => row.forEach((x, j) => { (grid[r - 1 + i] = grid[r - 1 + i] || [])[c - 1 + j] = x; })); return this; },
        setNumberFormat(f) { formats.add(`${r}:${f}`); return this; }, setFontWeight() { return this; }, setBackground() { return this; }, setDataValidation() { return this; },
      };
    },
    setFrozenRows() {}, setColumnWidth() {},
    getParent: () => ({ getSpreadsheetTimeZone: () => "Etc/GMT" }),
  };
  const drive = { files: {}, folderId: "FOLDER" };
  const sandbox = {
    JSON, String, Number, Object, Array, Date, Math, Logger: { log() {} },
    PropertiesService: { getScriptProperties: () => ({ getProperty: (k) => props[k] ?? null }) },
    LockService: { getScriptLock: () => ({ waitLock() {}, releaseLock() {} }) },
    SpreadsheetApp: {
      openById: () => ({ getSheetByName: () => (sheetExists ? sheet : null), insertSheet: () => ((sheetExists = true), sheet) }),
      newDataValidation: () => ({ requireValueInList() { return this; }, setAllowInvalid() { return this; }, build() { return {}; } }),
    },
    ContentService: { MimeType: { JSON: "json" }, createTextOutput: (s) => ({ s, setMimeType() { return this; } }) },
    Utilities: {
      formatDate: (d, tz, fmt) => {
        const p = Object.fromEntries(new Intl.DateTimeFormat("en-CA", { timeZone: tz === "Etc/GMT" ? "UTC" : tz, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit", hour12: false }).formatToParts(d).map((x) => [x.type, x.value]));
        return `${p.year}-${p.month}-${p.day}T${p.hour === "24" ? "00" : p.hour}:${p.minute}:${p.second}`;
      },
      base64Encode: (bytes) => Buffer.from(bytes).toString("base64"),
    },
    UrlFetchApp: { fetch: (u) => (fetchImpl ? fetchImpl(u) : { getResponseCode: () => 404 }) },
    DriveApp: {
      getFolderById: (id) => ({ createFile: (blob) => { const id2 = "F" + Object.keys(drive.files).length; drive.files[id2] = { blob, parents: [id] }; return { getId: () => id2, getName: () => blob.name }; } }),
      getFileById: (id) => {
        const f = drive.files[id]; if (!f) throw new Error("no file");
        return { getName: () => f.blob.name, getSize: () => f.blob.bytes.length, getBlob: () => ({ getBytes: () => f.blob.bytes, getContentType: () => f.blob.type }),
          getThumbnail: () => ({ getBytes: () => f.blob.bytes.slice(0, 4), getContentType: () => "image/png" }),
          getParents: () => { const a = f.parents.map((p) => ({ getId: () => p })); let i = 0; return { hasNext: () => i < a.length, next: () => a[i++] }; } };
      },
    },
  };
  vm.createContext(sandbox);
  vm.runInContext(fs.readFileSync(GS, "utf8"), sandbox);
  if (withStandalone) vm.runInContext(fs.readFileSync(STANDALONE, "utf8"), sandbox);
  const out = (r) => (r ? JSON.parse(r.s) : null);
  const post = (obj) => out(sandbox.vfHandlePost_(obj));
  return { grid, sandbox, post, out, drive, formats, sheet, inserted: () => inserted };
}

const WK = "worker-key", DK = "dash-key";
const flag = (o = {}) => ({ flagId: "VFLAG-261210-B7Q2", flaggedAt: "12/10/2026 05:58", station: "DII5", vehicle: "Van 204", issueType: "Brakes", groundable: "Yes",
  flagger: "Alex (@alex, id 1)", messageAuthor: "Sam (@sam, id 2)", messageText: "Brake pedal goes to the floor\n[attachments] https://cdn.discordapp.com/a/1.png",
  messageLink: "https://discord.com/channels/G/1/2", context: "Server channel #dispatch", note: "ground it", attachments: ["https://cdn.discordapp.com/a/1.png"], status: "New", ...o });
const props = { VEHICLE_FLAGS_KEY: WK, VEHICLE_FLAGS_DASH_KEY: DK };

test("append: worker key check, header-name row, plain-text format, dedupe, validation, formula guard", () => {
  const e = makeEnv(props);
  assert.equal(e.post({ action: "appendVehicleFlag", flag: flag() }).error, "forbidden");
  assert.equal(e.post({ action: "appendVehicleFlag", key: DK, flag: flag() }).error, "forbidden", "dashboard key can't append");
  assert.equal(e.post({ action: "appendVehicleFlag", key: WK, flag: {} }).error, "missing flagId");
  assert.equal(e.post({ action: "appendVehicleFlag", key: WK, flag: flag({ vehicle: " " }) }).error, "missing vehicle");
  assert.equal(e.post({ action: "appendVehicleFlag", key: WK, flag: flag({ station: "DII9" }) }).error, "bad station");
  const r1 = e.post({ action: "appendVehicleFlag", key: WK, flag: flag({ note: "=IMPORTXML(1)" }) });
  assert.deepEqual([r1.ok, r1.flagId, r1.row, r1.duplicate], [true, "VFLAG-261210-B7Q2", 2, undefined]);
  const head = e.grid[0], row = e.grid[1];
  const get = (h) => row[head.indexOf(h)];
  assert.deepEqual(head.slice(0, 7), ["Flag ID", "Flagged At", "Station", "Vehicle", "Issue Type", "Groundable", "Status"]);
  assert.equal(get("Flag ID"), "VFLAG-261210-B7Q2"); assert.equal(get("Flagged At"), "12/10/2026 05:58"); assert.equal(get("Station"), "DII5");
  assert.equal(get("Vehicle"), "Van 204"); assert.equal(get("Issue Type"), "Brakes"); assert.equal(get("Groundable"), "Yes"); assert.equal(get("Status"), "In Review"); assert.equal(get("EtaDate"), ""); assert.equal(get("NotesHistory"), "");
  assert.equal(get("Note"), "'=IMPORTXML(1)"); assert.equal(get("Photos"), "https://cdn.discordapp.com/a/1.png");
  assert.ok(e.formats.has("2:@"), "row written as plain text");
  const r2 = e.post({ action: "appendVehicleFlag", key: WK, flag: flag() });
  assert.equal(r2.duplicate, true); assert.equal(e.grid.length, 2, "not added twice");
  // unknown values fall back, never write junk statuses
  e.post({ action: "appendVehicleFlag", key: WK, flag: flag({ flagId: "V2", issueType: "???", groundable: "maybe", status: "Done" }) });
  assert.deepEqual([e.grid[2][4], e.grid[2][5], e.grid[2][6]], ["Other", "Not sure", "In Review"]);
  // no property set => everything refused
  assert.equal(makeEnv({}).post({ action: "appendVehicleFlag", key: "", flag: flag() }).error, "forbidden");
});

test("not-our actions return null so the existing doGet/doPost code carries on", () => {
  const e = makeEnv(props);
  assert.equal(e.sandbox.vfHandlePost_({ type: "vansState" }), null);
  assert.equal(e.sandbox.vfHandlePost_({ action: "toString" }), null);
  assert.equal(e.sandbox.vfHandlePost_(null), null);
  assert.equal(e.sandbox.vfHandleGet_({ parameter: { action: "vans" } }), null);
  assert.equal(e.out(e.sandbox.vfHandleGet_({ parameter: { action: "vehicleFlagsHealth" } })).app, "BRDZ Vehicle Flags");
});

const NOW = Date.UTC(2026, 11, 12, 15, 0);   // Sat 12/12/2026 10:00 AM ET
const withNow = (e, ms = NOW) => { e.sandbox.vfNowMs_ = () => ms; return e; };

test("list / count / update with the dashboard key; open = In Review + In Progress always returned; sorted newest first; groundable counted", () => {
  const e = withNow(makeEnv(props));
  const add = (o) => e.post({ action: "appendVehicleFlag", key: WK, flag: flag(o) });
  add({ flagId: "A", flaggedAt: "12/09/2026 10:00", station: "DII5", vehicle: "Van 101", groundable: "No" });
  add({ flagId: "B", flaggedAt: "12/12/2026 05:58", station: "DII5", vehicle: "Van 204", groundable: "Yes" });
  add({ flagId: "C", flaggedAt: "12/12/2026 06:44", station: "DII4", vehicle: "Van 318", groundable: "Not sure" });
  assert.equal(e.post({ action: "vehicleFlagsList", key: WK }).error, "forbidden", "worker key can't read");
  const l = e.post({ action: "vehicleFlagsList", key: DK, station: "DII5" });
  assert.deepEqual(l.flags.map((f) => f.flagId), ["B", "A"]);
  assert.equal(l.flags[0].groundable, "Yes"); assert.equal(l.flags[0].photos[0].url, "https://cdn.discordapp.com/a/1.png");
  assert.deepEqual(l.statuses, ["In Review", "In Progress", "Resolved", "Dismissed"]);
  assert.deepEqual([l.flags[0].status, l.flags[0].etaDate, l.flags[0].notesHistory], ["In Review", "", []]);
  assert.deepEqual(e.post({ action: "vehicleFlagsList", key: DK }).flags.map((f) => f.flagId), ["C", "B", "A"]);
  let c = e.post({ action: "vehicleFlagsCount", key: DK }).counts;
  // A was flagged 12/09 10:00 ET and is still In Review at 12/12 10:00 ET = 72h exactly + 0: not yet "more than 72h"? it is exactly 72h -> not overdue
  assert.deepEqual(c.DII5, { open: 2, inReview: 2, inProgress: 0, overdue: 0, groundable: 1, new: 2 });
  assert.deepEqual(c.DII4, { open: 1, inReview: 1, inProgress: 0, overdue: 0, groundable: 0, new: 1 });
  withNow(e, NOW + 60000);
  assert.equal(e.post({ action: "vehicleFlagsCount", key: DK }).counts.DII5.overdue, 1, "A is now more than 72h in In Review");

  // update rules
  const upd = (o) => e.post({ action: "vehicleFlagUpdate", key: DK, ...o });
  assert.equal(upd({ id: "B", status: "Bogus" }).error, "Unknown status");
  assert.equal(upd({ id: "B", status: "New", handledBy: "Casey", etaDate: "2026-12-14" }).error, "Unknown status", "New no longer exists");
  assert.equal(upd({ id: "ZZ", status: "Resolved", handledBy: "Casey" }).error, "Not found");
  // v2.1: In Review needs no name and no date. An empty save (no name, no note) records nothing.
  const before = JSON.stringify(e.grid);
  const noop = upd({ id: "B", status: "In Review" });
  assert.equal(noop.ok, true); assert.equal(noop.unchanged, true); assert.equal(JSON.stringify(e.grid), before, "nothing written");
  assert.match(upd({ id: "B", status: "In Progress" }).error, /your name/i, "In Progress needs a name");
  assert.match(upd({ id: "B", status: "Resolved" }).error, /your name/i, "Resolved needs a name");
  assert.match(upd({ id: "B", status: "In Progress", handledBy: "Casey" }).error, /Fix ETA/, "In Progress needs a Fix ETA");
  assert.match(upd({ id: "B", status: "In Progress", handledBy: "Casey", etaDate: "12/14/2026" }).error, /real date/);
  assert.match(upd({ id: "B", status: "In Progress", handledBy: "Casey", etaDate: "2026-02-31" }).error, /real date/);
  assert.equal(e.grid.length, 4, "refused updates wrote nothing"); assert.equal(e.grid[2][e.grid[0].indexOf("NotesHistory")], "");
  const u = upd({ id: "B", status: "In Review", etaDate: "2026-12-14", note: "Looking at it Monday" });    // no name; a date is sent but must be ignored
  assert.equal(u.ok, true); assert.deepEqual([u.flag.status, u.flag.handledBy, u.flag.etaDate], ["In Review", "", ""]); assert.match(u.flag.reviewedAt, /^\d{4}-\d\d-\d\dT/);
  assert.equal(u.flag.notesHistory.length, 1);
  assert.deepEqual(Object.keys(u.flag.notesHistory[0]).filter((k) => u.flag.notesHistory[0][k] !== undefined), ["at", "by", "status", "eta", "note"]);
  assert.deepEqual([u.flag.notesHistory[0].by, u.flag.notesHistory[0].status, u.flag.notesHistory[0].eta, u.flag.notesHistory[0].note], ["", "In Review", "", "Looking at it Monday"]);
  assert.match(u.flag.notesHistory[0].at, /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$/);
  assert.equal(e.grid.length, 4, "updated in place, not appended");
  const u2 = upd({ id: "B", status: "In Progress", handledBy: "Morgan", etaDate: "2026-12-16", note: "At the shop" });
  assert.deepEqual(u2.flag.notesHistory.map((n) => [n.by, n.status, n.eta, n.note]), [["", "In Review", "", "Looking at it Monday"], ["Morgan", "In Progress", "2026-12-16", "At the shop"]]);
  // a note with no new status keeps the status and still needs a name + ETA while open
  assert.match(upd({ id: "B", handledBy: "Morgan", note: "x" }).error, /Fix ETA/);
  const u3 = upd({ id: "B", handledBy: "Morgan", etaDate: "2026-12-16", note: "Parts arrived" });
  assert.equal(u3.flag.status, "In Progress"); assert.equal(u3.flag.notesHistory.length, 3);
  // closing: ETA not required and cleared; the note is appended
  const u4 = upd({ id: "B", status: "Resolved", handledBy: "Morgan", etaDate: "2026-12-30", note: "Fixed, test drive ok" });
  assert.deepEqual([u4.flag.status, u4.flag.etaDate], ["Resolved", ""]); assert.equal(u4.flag.notesHistory.length, 4); assert.equal(u4.flag.notesHistory[3].eta, "");
  assert.equal(upd({ id: "A", status: "Dismissed", handledBy: "Casey" }).ok, true, "Dismissed needs a name but no date");
  c = e.post({ action: "vehicleFlagsCount", key: DK }).counts;
  assert.deepEqual(c.DII5, { open: 0, inReview: 0, inProgress: 0, overdue: 0, groundable: 0, new: 0 });
  assert.equal(e.post({ action: "vehicleFlagsList", key: DK, station: "DII5" }).flags.length, 2, "closed flags stay listed");
});

test("notes history is append-only: earlier entries are never changed, reordered or removed, whatever the caller sends", () => {
  const e = withNow(makeEnv(props));
  e.post({ action: "appendVehicleFlag", key: WK, flag: flag({ flagId: "N1" }) });
  const upd = (o) => e.post({ action: "vehicleFlagUpdate", key: DK, id: "N1", ...o });
  const col = e.grid[0].indexOf("NotesHistory");
  upd({ status: "In Review", handledBy: "Casey", etaDate: "2026-12-14", note: "first" });
  const after1 = e.grid[1][col];
  upd({ status: "In Progress", handledBy: "Morgan", etaDate: "2026-12-16", note: "second" });
  const h2 = JSON.parse(e.grid[1][col]);
  assert.equal(JSON.stringify(h2.slice(0, 1)), after1, "first entry byte-identical after the second save");
  // hostile callers: try to send a whole history / resolutionNotes / notes replacement; none of it is used
  const r = upd({ status: "In Progress", handledBy: "Mallory", etaDate: "2026-12-16", note: "third", notesHistory: [], NotesHistory: "[]", resolutionNotes: "WIPE", deleteNote: 0 });
  assert.equal(r.ok, true);
  const h3 = JSON.parse(e.grid[1][col]);
  assert.deepEqual(h3.map((n) => n.note), ["first", "second", "third"]);
  assert.deepEqual(h3.slice(0, 2), h2, "earlier entries untouched");
  assert.equal(e.grid[1][e.grid[0].indexOf("Resolution Notes")], "", "the legacy column is not written by v2");
  // no action exists to edit or delete a note
  for (const a of ["vehicleFlagNoteUpdate", "vehicleFlagNoteDelete", "vehicleFlagDeleteNote", "vehicleFlagEditNote"]) assert.equal(e.sandbox.vfHandlePost_({ action: a, key: DK }), null);
  // a note that would overflow the cell is refused and nothing is truncated or lost
  const big = "x".repeat(1990); let ok = 0, last;
  for (let i = 0; i < 40; i++) { last = upd({ status: "In Progress", handledBy: "Morgan", etaDate: "2026-12-16", note: big }); if (last.ok) ok++; else break; }
  assert.ok(ok >= 20 && ok < 40, "stopped at the cell limit, got " + ok); assert.match(last.error, /history is full/);
  const hf = JSON.parse(e.grid[1][col]); assert.equal(hf.length, 3 + ok); assert.equal(hf[0].note, "first");
});

test("v1 -> v2 migration: an existing tab keeps every row where it is; New reads as In Review; legacy Resolution Notes become the first history entry", () => {
  const v1head = ["Flag ID", "Flagged At", "Station", "Vehicle", "Issue Type", "Groundable", "Status", "Handled By", "Resolution Notes", "Reviewed At", "Flagger", "Message Author", "Message Text", "Message Link", "Context", "Note", "Photos", "Photo Files"];
  const row = (id, st, hb, rn) => [id, "12/11/2026 14:02", "DII4", "Vandoom", "Mechanical", "No", st, hb, rn, hb ? "2026-12-11T16:00:00" : "", "cliffordstumme (@c, id 31)", "Ella (@e, id 32)", "Please reattempt that one", "https://discord.com/channels/G/1/2", "Server channel #🔴 ASHLEY D Dispatch Chat", "asdfasfd", "", ""];
  const preset = [v1head, row("VFLAG-261211-TAWV", "New", "", ""), row("OLD-IR", "In Review", "Casey", "Scheduled for shop Fri"), row("OLD-RES", "Resolved", "Casey", "Fixed")];
  const e = withNow(makeEnv(props, { preset, maxCols: 18 }));
  const before = JSON.stringify(preset);
  const l = e.post({ action: "vehicleFlagsList", key: DK });
  assert.equal(l.ok, true);
  assert.equal(e.inserted(), 2, "the grid grew by the two new columns");
  assert.deepEqual(e.grid[0].slice(0, 18), v1head, "existing headers did not move"); assert.deepEqual(e.grid[0].slice(18), ["EtaDate", "NotesHistory"]);
  for (let r = 1; r < 4; r++) assert.deepEqual(e.grid[r].slice(0, 18), JSON.parse(before)[r], "row " + r + " untouched by the read migration");
  const tawv = l.flags.find((f) => f.flagId === "VFLAG-261211-TAWV");
  assert.deepEqual([tawv.status, tawv.etaDate, tawv.notesHistory, tawv.flagger, tawv.messageAuthor, tawv.messageText, tawv.note, tawv.context, tawv.vehicle, tawv.station],
    ["In Review", "", [], "cliffordstumme (@c, id 31)", "Ella (@e, id 32)", "Please reattempt that one", "asdfasfd", "Server channel #🔴 ASHLEY D Dispatch Chat", "Vandoom", "DII4"]);
  const ir = l.flags.find((f) => f.flagId === "OLD-IR");
  assert.equal(ir.notesHistory.length, 1); assert.deepEqual([ir.notesHistory[0].by, ir.notesHistory[0].note, ir.notesHistory[0].legacy], ["Casey", "Scheduled for shop Fri", true]); assert.equal(ir.resolutionNotes, "Scheduled for shop Fri");
  // counts treat the legacy New row as open + In Review; the 12/11 flag is more than 72h old? NOW is 12/12 10:00 ET, flagged 12/11 14:02 -> 20h: not overdue
  assert.deepEqual(e.post({ action: "vehicleFlagsCount", key: DK }).counts.DII4, { open: 2, inReview: 2, inProgress: 0, overdue: 0, groundable: 0, new: 2 });
  // first v2 update on a legacy row: the old text is kept as entry #1, the new entry is #2
  const u = e.post({ action: "vehicleFlagUpdate", key: DK, id: "OLD-IR", status: "In Progress", handledBy: "Morgan", etaDate: "2026-12-15", note: "At the shop" });
  assert.deepEqual(u.flag.notesHistory.map((n) => n.note), ["Scheduled for shop Fri", "At the shop"]);
  assert.equal(u.flag.notesHistory[0].legacy, true);
  assert.equal(e.grid[2][8], "Scheduled for shop Fri", "legacy Resolution Notes cell kept as it was");
  // the New row can be updated normally and nothing else moved
  const u2 = e.post({ action: "vehicleFlagUpdate", key: DK, id: "VFLAG-261211-TAWV", handledBy: "Casey", etaDate: "2026-12-14", note: "Will review Monday" });
  assert.deepEqual([u2.ok, u2.flag.status], [true, "In Review"]); assert.equal(e.grid.length, 4);
  assert.deepEqual(e.grid[3].slice(0, 7), preset[3].slice(0, 7));
  // setup: "New" cells become In Review; other status cells are untouched; no data rows added or removed
  const e2 = withNow(makeEnv(props, { preset }));
  e2.sandbox.vehicleFlagsSetup();
  assert.deepEqual(e2.grid.slice(1).map((r) => r[6]), ["In Review", "In Review", "Resolved"]); assert.equal(e2.grid.length, 4);
  assert.deepEqual(e2.grid[1].slice(0, 6), preset[1].slice(0, 6));
});

test("overdue rules: In Review > 72h since flagged (v2.1: nothing else); In Progress past Fix ETA; closed never; Detroit time + DST", () => {
  const e = makeEnv(props), sb = e.sandbox;
  const row = (o) => ({ Status: "In Review", "Flagged At": "12/09/2026 10:00", EtaDate: "", ...o });
  const at = (s) => sb.vfDetroitMs_(s);
  assert.equal(new Date(at("12/09/2026 10:00")).toISOString(), "2026-12-09T15:00:00.000Z", "winter: EST = UTC-5");
  assert.equal(new Date(at("07/04/2026 10:00")).toISOString(), "2026-07-04T14:00:00.000Z", "summer: EDT = UTC-4");
  assert.equal(new Date(at("2026-12-09T10:00:00")).toISOString(), "2026-12-09T15:00:00.000Z");
  assert.equal(new Date(at("03/08/2026 01:30")).toISOString(), "2026-03-08T06:30:00.000Z", "before DST starts (2nd Sunday of March)");
  assert.equal(new Date(at("03/08/2026 12:00")).toISOString(), "2026-03-08T16:00:00.000Z", "after DST starts");
  assert.equal(new Date(at("11/01/2026 12:00")).toISOString(), "2026-11-01T17:00:00.000Z", "after DST ends (1st Sunday of Nov)");
  assert.equal(sb.vfTodayDetroit_(Date.UTC(2026, 11, 13, 3, 30)), "2026-12-12", "10:30pm ET on the 12th is still the 12th");
  const T72 = at("12/09/2026 10:00") + 72 * 3600 * 1000;
  assert.equal(sb.vfOverdue_(row(), T72), false, "exactly 72h is not over");
  assert.equal(sb.vfOverdue_(row(), T72 + 1), true, "72h and a moment is over");
  assert.equal(sb.vfOverdue_(row({ EtaDate: "2026-12-30" }), T72 + 1), true, "the 72h rule applies even when a future Review by is set");
  assert.equal(sb.vfOverdue_(row({ "Flagged At": "12/12/2026 08:00", EtaDate: "2026-12-11" }), Date.UTC(2026, 11, 12, 15, 0)), false, "v2.1: an old Review by date on an In Review flag is ignored (only the 72h rule counts)");
  assert.equal(sb.vfOverdue_(row({ "Flagged At": "12/10/2026 08:00", EtaDate: "2026-12-30" }), Date.UTC(2026, 11, 12, 15, 0)), false, "a future stored date does not matter either: 50h old");
  assert.equal(sb.vfOverdue_(row({ Status: "In Progress", EtaDate: "2026-12-11" }), Date.UTC(2026, 11, 12, 15, 0)), true, "Fix ETA passed");
  assert.equal(sb.vfOverdue_(row({ Status: "In Progress", EtaDate: "2026-12-15" }), Date.UTC(2026, 11, 12, 15, 0)), false, "Fix ETA ahead; In Progress is not subject to the 72h rule");
  assert.equal(sb.vfOverdue_(row({ Status: "In Progress", EtaDate: "" }), Date.UTC(2026, 11, 20, 15, 0)), false);
  assert.equal(sb.vfOverdue_(row({ Status: "Resolved", EtaDate: "2026-12-01" }), Date.UTC(2026, 11, 20, 15, 0)), false);
  assert.equal(sb.vfOverdue_(row({ Status: "Dismissed" }), Date.UTC(2026, 11, 20, 15, 0)), false);
  assert.equal(sb.vfOverdue_(row({ Status: "New" }), T72 + 1), true, "legacy New is In Review");
});

test("date cells (Sheets auto-converted) are read back in the sheet's own zone, not shifted", () => {
  const e = makeEnv(props);
  e.post({ action: "appendVehicleFlag", key: WK, flag: flag() });
  e.grid[1][1] = new Date("2026-12-10T05:58:00Z");     // what getValues() returns for a date cell in an Etc/GMT book
  const f = e.post({ action: "vehicleFlagsList", key: DK }).flags[0];
  assert.equal(f.flaggedAt, "2026-12-10T05:58:00");
});

test("photos: copied to the private Drive folder at flag time, served only if recorded + in folder; failures never fail the flag", () => {
  const png = Buffer.from([137, 80, 78, 71, 1, 2, 3, 4, 5, 6]);
  const fetchImpl = (u) => u.includes("bad")
    ? { getResponseCode: () => 403 }
    : { getResponseCode: () => 200, getBlob: () => { const b = { bytes: png, type: "image/png", name: "", getBytes: () => png, getContentType: () => "image/png", setName(n) { this.name = n; return this; } }; return b; } };
  const e = makeEnv({ ...props, VEHICLE_FLAGS_PHOTO_FOLDER_ID: "FOLDER" }, { fetchImpl });
  const r = e.post({ action: "appendVehicleFlag", key: WK, flag: flag({ attachments: ["https://cdn.discordapp.com/a/1.png", "https://cdn.discordapp.com/bad/2.png", "https://evil.example/x.png"] }) });
  assert.equal(r.ok, true);
  const f = e.post({ action: "vehicleFlagsList", key: DK }).flags[0];
  assert.equal(f.photos.length, 3);
  assert.equal(f.photos[0].fileId, "F0"); assert.equal(f.photos[0].name, "VFLAG-261210-B7Q2-1.png");
  assert.equal(f.photos[1].fileId, ""); assert.equal(f.photos[2].fileId, "", "non-Discord host never fetched");
  const ph = e.post({ action: "vehicleFlagPhoto", key: DK, fileId: "F0", size: "thumb" });
  assert.equal(ph.ok, true); assert.match(ph.dataUrl, /^data:image\/png;base64,/);
  assert.equal(e.post({ action: "vehicleFlagPhoto", key: DK, fileId: "F0", size: "full" }).dataUrl.length > ph.dataUrl.length, true);
  assert.equal(e.post({ action: "vehicleFlagPhoto", key: DK, fileId: "NOPE" }).error, "Not found");
  e.drive.files.F9 = { blob: { name: "x", bytes: png, type: "image/png" }, parents: ["OTHER"] };      // a Drive file that is not a flag photo
  assert.equal(e.post({ action: "vehicleFlagPhoto", key: DK, fileId: "F9" }).error, "Not found");
  assert.equal(e.post({ action: "vehicleFlagPhoto", key: WK, fileId: "F0" }).error, "forbidden");
  // no folder configured => flag still saved, no photo files, photo action explains
  const e2 = makeEnv(props);
  assert.equal(e2.post({ action: "appendVehicleFlag", key: WK, flag: flag() }).ok, true);
  assert.equal(e2.post({ action: "vehicleFlagPhoto", key: DK, fileId: "F0" }).ok, false);
});

test("standalone doGet/doPost wrapper (option B)", () => {
  const e = makeEnv(props, { withStandalone: true });
  const post = (b) => JSON.parse(e.sandbox.doPost({ postData: { contents: typeof b === "string" ? b : JSON.stringify(b) } }).s);
  assert.equal(post("nope").error, "bad json");
  assert.equal(post({ action: "x" }).error, "unknown action");
  assert.equal(post({ action: "appendVehicleFlag", key: WK, flag: flag() }).ok, true);
  assert.equal(JSON.parse(e.sandbox.doGet({ parameter: {} }).s).ok, true);
});

test("no secrets or long hex strings in the Apps Script, dashboard or Worker sources", () => {
  for (const f of ["../apps-script/VehicleFlags.gs", "../src/index.js", "../src/sheets.js", "../scripts/register-command.mjs", "../wrangler.toml"]) {
    const t = fs.readFileSync(new URL(f, import.meta.url), "utf8");
    assert.ok(!/[0-9a-f]{40,}/i.test(t), `${f} has a long hex string`);
    assert.ok(!/brdz-[A-Za-z0-9]{20,}/.test(t), `${f} has a key-looking string`);
  }
});

test("v2.1: In Review is automatic (no name, no date); name + Fix ETA start at In Progress; a nameless note keeps the last handler", () => {
  const e = withNow(makeEnv(props));
  const upd = (o) => e.post({ action: "vehicleFlagUpdate", key: DK, ...o });
  e.post({ action: "appendVehicleFlag", key: WK, flag: flag({ flagId: "R1", flaggedAt: "12/12/2026 08:00" }) });
  // note in In Review with no name is accepted and appended, with an empty author
  let r = upd({ id: "R1", status: "In Review", note: "Seen, checking with the driver" });
  assert.equal(r.ok, true); assert.deepEqual(r.flag.notesHistory.map((n) => [n.by, n.status, n.note]), [["", "In Review", "Seen, checking with the driver"]]);
  // moving to In Progress needs BOTH a name and a Fix ETA
  assert.match(upd({ id: "R1", status: "In Progress", etaDate: "2026-12-16" }).error, /your name/i);
  assert.match(upd({ id: "R1", status: "In Progress", handledBy: "Morgan" }).error, /Fix ETA/);
  r = upd({ id: "R1", status: "In Progress", handledBy: "Morgan", etaDate: "2026-12-16", note: "At the shop" });
  assert.deepEqual([r.flag.status, r.flag.handledBy, r.flag.etaDate], ["In Progress", "Morgan", "2026-12-16"]);
  // back to In Review: no name needed, the Fix ETA is cleared, the last handler stays on the row
  r = upd({ id: "R1", status: "In Review", etaDate: "2026-12-20", note: "Back to review" });
  assert.equal(r.ok, true); assert.deepEqual([r.flag.status, r.flag.handledBy, r.flag.etaDate], ["In Review", "Morgan", ""]);
  assert.equal(r.flag.notesHistory.length, 3); assert.deepEqual(r.flag.notesHistory.map((n) => n.note), ["Seen, checking with the driver", "At the shop", "Back to review"]);
  assert.equal(r.flag.notesHistory[2].by, "", "the entry records that no name was given");
  // a v2 row that carries an old Review by date: still not overdue while under 72h; cleared by the next In Review save
  const col = e.grid[0].indexOf("EtaDate");
  e.grid[1][col] = "2026-12-01";
  assert.equal(e.post({ action: "vehicleFlagsCount", key: DK }).counts.DII5.overdue, 0, "old Review by date ignored for In Review");
  r = upd({ id: "R1", status: "In Review", note: "still reviewing" }); assert.equal(r.flag.etaDate, "");
  // closing still needs a name
  assert.match(upd({ id: "R1", status: "Dismissed", note: "duplicate" }).error, /your name/i);
  assert.equal(upd({ id: "R1", status: "Dismissed", handledBy: "Casey", note: "duplicate" }).ok, true);
  assert.equal(e.out(e.sandbox.vfHandleGet_({ parameter: { action: "vehicleFlagsHealth" } })).version, "2.1.0");
});
