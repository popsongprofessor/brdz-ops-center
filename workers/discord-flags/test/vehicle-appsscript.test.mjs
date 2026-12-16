// VehicleFlags.gs run in a Node VM against an in-memory spreadsheet (no Google calls).
import { test } from "node:test";
import assert from "node:assert/strict";
import vm from "node:vm";
import fs from "node:fs";

const GS = new URL("../apps-script/VehicleFlags.gs", import.meta.url);
const STANDALONE = new URL("../apps-script/VehicleFlagsStandalone.gs", import.meta.url);

function makeEnv(props, { withStandalone = false, fetchImpl } = {}) {
  const grid = [];                       // grid[r][c], 0-based
  let sheetExists = false;
  const formats = new Set();
  const sheet = {
    getLastRow: () => grid.length,
    getLastColumn: () => grid.reduce((m, r) => Math.max(m, r.length), 0),
    getMaxRows: () => 1000, getMaxColumns: () => 26,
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
  return { grid, sandbox, post, out, drive, formats, sheet };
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
  assert.equal(get("Vehicle"), "Van 204"); assert.equal(get("Issue Type"), "Brakes"); assert.equal(get("Groundable"), "Yes"); assert.equal(get("Status"), "New");
  assert.equal(get("Note"), "'=IMPORTXML(1)"); assert.equal(get("Photos"), "https://cdn.discordapp.com/a/1.png");
  assert.ok(e.formats.has("2:@"), "row written as plain text");
  const r2 = e.post({ action: "appendVehicleFlag", key: WK, flag: flag() });
  assert.equal(r2.duplicate, true); assert.equal(e.grid.length, 2, "not added twice");
  // unknown values fall back, never write junk statuses
  e.post({ action: "appendVehicleFlag", key: WK, flag: flag({ flagId: "V2", issueType: "???", groundable: "maybe", status: "Done" }) });
  assert.deepEqual([e.grid[2][4], e.grid[2][5], e.grid[2][6]], ["Other", "Not sure", "New"]);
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

test("list / count / update with the dashboard key; New + In Review always returned; sorted newest first; groundable counted", () => {
  const e = makeEnv(props);
  const add = (o) => e.post({ action: "appendVehicleFlag", key: WK, flag: flag(o) });
  add({ flagId: "A", flaggedAt: "12/09/2026 10:00", station: "DII5", vehicle: "Van 101", groundable: "No" });
  add({ flagId: "B", flaggedAt: "12/10/2026 05:58", station: "DII5", vehicle: "Van 204", groundable: "Yes" });
  add({ flagId: "C", flaggedAt: "12/10/2026 06:44", station: "DII4", vehicle: "Van 318", groundable: "Not sure" });
  assert.equal(e.post({ action: "vehicleFlagsList", key: WK }).error, "forbidden", "worker key can't read");
  const l = e.post({ action: "vehicleFlagsList", key: DK, station: "DII5" });
  assert.deepEqual(l.flags.map((f) => f.flagId), ["B", "A"]);
  assert.equal(l.flags[0].groundable, "Yes"); assert.equal(l.flags[0].photos[0].url, "https://cdn.discordapp.com/a/1.png");
  assert.deepEqual(e.post({ action: "vehicleFlagsList", key: DK }).flags.map((f) => f.flagId), ["C", "B", "A"]);
  let c = e.post({ action: "vehicleFlagsCount", key: DK }).counts;
  assert.deepEqual(c.DII5, { new: 2, open: 2, groundable: 1 }); assert.deepEqual(c.DII4, { new: 1, open: 1, groundable: 0 });

  // update rules
  assert.equal(e.post({ action: "vehicleFlagUpdate", key: DK, id: "B", status: "Bogus" }).error, "Unknown status");
  assert.equal(e.post({ action: "vehicleFlagUpdate", key: DK, id: "ZZ", status: "Resolved" }).error, "Not found");
  assert.match(e.post({ action: "vehicleFlagUpdate", key: DK, id: "B", status: "In Review" }).error, /Handled by/, "a decision needs a name");
  const u = e.post({ action: "vehicleFlagUpdate", key: DK, id: "B", status: "In Review", handledBy: "Casey", resolutionNotes: "Scheduled for shop" });
  assert.equal(u.ok, true); assert.equal(u.flag.status, "In Review"); assert.equal(u.flag.handledBy, "Casey"); assert.match(u.flag.reviewedAt, /^\d{4}-\d\d-\d\dT/);
  assert.equal(e.grid.length, 4, "updated in place, not appended");
  // only fields sent change
  const u2 = e.post({ action: "vehicleFlagUpdate", key: DK, id: "B", resolutionNotes: "Booked Fri" });
  assert.equal(u2.flag.status, "In Review"); assert.equal(u2.flag.handledBy, "Casey"); assert.equal(u2.flag.resolutionNotes, "Booked Fri");
  e.post({ action: "vehicleFlagUpdate", key: DK, id: "A", status: "Dismissed", handledBy: "Casey" });
  c = e.post({ action: "vehicleFlagsCount", key: DK }).counts;
  assert.deepEqual(c.DII5, { new: 0, open: 1, groundable: 1 });
  // back to New needs no name; In Review stays open, Resolved/Dismissed leave the open list but remain listed
  assert.equal(e.post({ action: "vehicleFlagUpdate", key: DK, id: "C", status: "New" }).ok, true);
  assert.equal(e.post({ action: "vehicleFlagsList", key: DK, station: "DII5" }).flags.length, 2);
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
