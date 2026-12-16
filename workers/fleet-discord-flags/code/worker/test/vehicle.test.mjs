// Flag Vehicle Issue (Fleet): Worker tests. Mirrors test/flags.test.mjs (same harness shape) and also proves the HR command is untouched.
import { test } from "node:test";
import assert from "node:assert/strict";
import { webcrypto, generateKeyPairSync, sign } from "node:crypto";
import fs from "node:fs";
import worker, { ISSUE_TYPES, GROUNDABLE, readModal, buildVehicleFlag, buildVehicleModal, VEHICLE_COMMAND_NAME, COMMAND_NAME } from "../src/index.js";

if (!globalThis.crypto) globalThis.crypto = webcrypto;

const { publicKey, privateKey } = generateKeyPairSync("ed25519");
const pubHex = publicKey.export({ format: "der", type: "spki" }).subarray(-32).toString("hex");
function signed(obj) {
  const body = JSON.stringify(obj);
  const ts = String(Math.floor(Date.now() / 1000));
  return new Request("https://w.example/interactions", {
    method: "POST",
    headers: { "x-signature-ed25519": sign(null, Buffer.from(ts + body), privateKey).toString("hex"), "x-signature-timestamp": ts, "content-type": "application/json" },
    body,
  });
}

const calls = { hr: [], fleet: [], discordEdits: [] };
let fleetBehavior = () => ({ ok: true, flagId: "x", row: 2 });
globalThis.fetch = async (url, opts = {}) => {
  const u = new URL(String(url));
  if (u.host === "script.google.com") {
    const body = JSON.parse(opts.body);
    const bucket = u.pathname.includes("FLEET") ? calls.fleet : calls.hr;
    bucket.push({ url: String(url), opts, body });
    const r = bucket === calls.fleet ? fleetBehavior(body, calls.fleet.length) : { ok: true, flagId: body.flag.flagId, row: 2 };
    return new Response(typeof r === "string" ? r : JSON.stringify(r), { status: 200 });
  }
  if (u.host === "discord.com" && u.pathname.includes("/messages/@original")) {
    calls.discordEdits.push({ method: opts.method, path: u.pathname, body: JSON.parse(opts.body) });
    return new Response("{}", { status: 200 });
  }
  throw new Error("Unexpected fetch " + url);
};

const kv = new Map();
const env = {
  DISCORD_PUBLIC_KEY: pubHex,
  SHEET_WEBAPP_URL: "https://script.google.com/macros/s/HR/exec",
  SHEET_SHARED_KEY: "hr-key",
  FLEET_WEBAPP_URL: "https://script.google.com/macros/s/FLEET/exec",
  FLEET_SHARED_KEY: "fleet-key",
  ALLOWED_USER_IDS: "",
  TIMEZONE: "America/Detroit",
  FLAGS: { get: async (k) => kv.get(k) ?? null, put: async (k, v) => void kv.set(k, v), delete: async (k) => void kv.delete(k) },
};
const pending = [];
const ctx = { waitUntil: (p) => pending.push(p) };
const settle = async () => { await Promise.all(pending.splice(0)); };
const call = (req, e = env) => worker.fetch(req, e, ctx);

const flagger = { id: "1111", username: "alex123", global_name: "Alex Smith" };
const author = { id: "2222", username: "pat", global_name: "Pat Jones" };
const message = {
  id: "999", content: "Van 204 brake pedal goes to the floor", timestamp: "2026-12-10T19:00:00.000000+00:00", author,
  attachments: [{ url: "https://cdn.discordapp.com/a/1.png?ex=1" }, { url: "https://cdn.discordapp.com/a/2.jpg" }],
};
function vcommand(extra = {}) {
  return {
    type: 2, id: "v1", application_id: "APP", token: "TOK", channel_id: "555", guild_id: "G1",
    context: 0, member: { user: flagger }, channel: { id: "555", type: 0, name: "dispatch" },
    data: { type: 3, name: VEHICLE_COMMAND_NAME, target_id: "999", resolved: { messages: { 999: message } } },
    ...extra,
  };
}
const field = (custom_id, v, select) => ({ type: 18, component: select ? { type: 3, custom_id, values: [v] } : { type: 4, custom_id, value: v } });
function vsubmit(o = {}, key = "v1") {
  const f = { vehicle: "Van 204", issue: "brakes", groundable: "yes", station: "DII5", note: "pedal to the floor", ...o };
  return {
    type: 5, id: "v2", application_id: "APP", token: "TOK", user: flagger,
    data: { custom_id: `vflag:${key}`, components: [field("vehicle", f.vehicle), field("issue", f.issue, 1), field("groundable", f.groundable, 1), field("station", f.station, 1), field("note", f.note)] },
  };
}

test("registered commands: HR kept, Flag Vehicle Issue added", () => {
  const src = fs.readFileSync(new URL("../scripts/register-command.mjs", import.meta.url), "utf8");
  assert.ok(src.includes('name: "Flag for HR"') && src.includes('name: "Flag Vehicle Issue"'));
  assert.equal(COMMAND_NAME, "Flag for HR");
  assert.equal(VEHICLE_COMMAND_NAME, "Flag Vehicle Issue");
});

test("Flag Vehicle Issue -> modal: 5 fields, 10 issue types, groundable Yes/No/Not sure, DII4/DII5, optional note", async () => {
  const out = await (await call(signed(vcommand()))).json();
  assert.equal(out.type, 9);
  assert.equal(out.data.custom_id, "vflag:v1");
  assert.ok(out.data.title.length <= 45);
  const rows = out.data.components;
  assert.equal(rows.length, 5);
  const [veh, issue, gnd, station, note] = rows.map((r) => r.component);
  assert.equal(veh.type, 4); assert.equal(veh.custom_id, "vehicle"); assert.equal(veh.required, true);
  assert.deepEqual(issue.options.map((o) => o.label), [
    "Mechanical", "Brakes", "Tires or wheels", "Warning light", "Body damage or accident", "Lights or mirrors",
    "Fluids or leak", "Interior or cleanliness", "Missing equipment", "Other",
  ]);
  assert.equal(rows[2].label, "Is this groundable for this reason?");
  assert.deepEqual(gnd.options.map((o) => o.label), ["Yes", "No", "Not sure"]);
  assert.deepEqual(station.options.map((o) => o.label), ["DII4", "DII5"]);
  for (const c of [issue, gnd, station]) assert.equal(c.required, true);
  assert.equal(note.required, false);
  for (const r of rows) { assert.ok(r.label.length <= 45); assert.ok(!r.description || r.description.length <= 100); }
  assert.ok(kv.has("vflag:v1"), "snapshot held in KV");
  assert.ok(!kv.has("flag:v1"), "HR key space untouched");
  assert.equal(JSON.parse(kv.get("vflag:v1")).content, "Van 204 brake pedal goes to the floor");
});

test("submit -> Fleet sheet POST (own URL + key), VFLAG id, all automatic fields, private confirmation", async () => {
  calls.fleet.length = 0; calls.hr.length = 0; calls.discordEdits.length = 0;
  const out = await (await call(signed(vsubmit()))).json();
  assert.deepEqual(out, { type: 5, data: { flags: 64 } });
  await settle();
  assert.equal(calls.hr.length, 0, "HR sheet not touched");
  assert.equal(calls.fleet.length, 1);
  const { body, url, opts } = calls.fleet[0];
  assert.equal(url, env.FLEET_WEBAPP_URL);
  assert.equal(opts.method, "POST");
  assert.equal(body.key, "fleet-key");
  assert.equal(body.action, "appendVehicleFlag");
  assert.equal(body.tab, "VehicleFlags");
  const f = body.flag;
  assert.match(f.flagId, /^VFLAG-\d{6}-[A-Z0-9]{4}$/);
  assert.match(f.flaggedAt, /^\d\d\/\d\d\/\d{4} \d\d:\d\d$/);
  assert.equal(f.flagger, "Alex Smith (@alex123, id 1111)");
  assert.equal(f.messageAuthor, "Pat Jones (@pat, id 2222)");
  assert.ok(f.messageText.startsWith("Van 204 brake pedal goes to the floor"));
  assert.deepEqual(f.attachments, ["https://cdn.discordapp.com/a/1.png?ex=1", "https://cdn.discordapp.com/a/2.jpg"]);
  assert.ok(f.messageText.includes("[attachments] https://cdn.discordapp.com/a/1.png?ex=1 https://cdn.discordapp.com/a/2.jpg"));
  assert.equal(f.messageLink, "https://discord.com/channels/G1/555/999");
  assert.equal(f.context, "Server channel #dispatch");
  assert.equal(f.messageSentAt, "2026-12-10T19:00:00.000000+00:00");
  assert.equal(f.vehicle, "Van 204");
  assert.equal(f.issueType, "Brakes");
  assert.equal(f.groundable, "Yes");
  assert.equal(f.station, "DII5");
  assert.equal(f.note, "pedal to the floor");
  assert.equal(f.status, "In Review");
  assert.equal(f.handledBy, ""); assert.equal(f.resolutionNotes, "");
  assert.equal(calls.discordEdits.length, 1);
  assert.equal(calls.discordEdits[0].path, "/api/v10/webhooks/APP/TOK/messages/@original");
  assert.equal(calls.discordEdits[0].body.content,
    `✅ Sent to Fleet for review (${f.flagId}). Only you and Fleet can see this; the other person isn't notified.`);
  assert.ok(!kv.has("vflag:v1"), "snapshot cleaned up");
});

test("every issue type / groundable value maps to its label; unknowns fall back safely", () => {
  const snap = { flagger: { id: "1", username: "a", displayName: "A" }, author: { id: "2", username: "b", displayName: "B" }, content: "x", attachments: [], channelId: "c", messageId: "m", guildId: null, channelType: 3, channelName: "crew" };
  for (const [k, label] of Object.entries(ISSUE_TYPES)) assert.equal(buildVehicleFlag(snap, { vehicle: "V", issue: k, groundable: "no", station: "DII4" }, env).issueType, label);
  for (const [k, label] of Object.entries(GROUNDABLE)) assert.equal(buildVehicleFlag(snap, { vehicle: "V", issue: "other", groundable: k, station: "DII4" }, env).groundable, label);
  const odd = buildVehicleFlag(snap, { vehicle: "  Van   12 ", issue: "zzz", groundable: "?", station: "dii4" }, env, new Date("2026-12-11T03:30:00Z"));
  assert.equal(odd.issueType, "Other"); assert.equal(odd.groundable, "Not sure"); assert.equal(odd.station, "DII4"); assert.equal(odd.vehicle, "Van 12");
  assert.equal(odd.flaggedAt, "12/10/2026 22:30");   // Detroit
  assert.match(odd.flagId, /^VFLAG-261210-/);
  assert.equal(odd.context, 'Group DM "crew"');
  assert.equal(odd.messageLink, "https://discord.com/channels/@me/c/m");
  assert.throws(() => buildVehicleFlag(snap, { vehicle: "   ", issue: "other", groundable: "no", station: "DII4" }, env), /van number, plate or VIN/);
  assert.throws(() => buildVehicleFlag(snap, { vehicle: "V", issue: "other", groundable: "no", station: "DII9" }, env), /station/);
});

test("sheet failure: retried once with the same id, then 'did NOT reach Fleet'; snapshot kept; non-JSON answer too", async () => {
  kv.clear(); calls.fleet.length = 0; calls.discordEdits.length = 0;
  await call(signed(vcommand()));
  fleetBehavior = () => ({ ok: false, error: "forbidden" });
  await call(signed(vsubmit()));
  await settle();
  assert.equal(calls.fleet.length, 2);
  assert.equal(calls.fleet[0].body.flag.flagId, calls.fleet[1].body.flag.flagId, "same id on retry (sheet dedupes)");
  assert.match(calls.discordEdits[0].body.content, /^⚠️ That did NOT reach Fleet: Fleet sheet: forbidden\nPlease try again, or tell Fleet directly\.$/);
  assert.ok(kv.has("vflag:v1"), "snapshot kept so they can retry");

  calls.fleet.length = 0; calls.discordEdits.length = 0;
  fleetBehavior = () => "<html>oops</html>";
  await call(signed(vsubmit()));
  await settle();
  assert.match(calls.discordEdits[0].body.content, /did NOT reach Fleet: Fleet sheet script didn't answer properly/);

  calls.fleet.length = 0; calls.discordEdits.length = 0;
  fleetBehavior = (_b, n) => (n === 1 ? { ok: false, error: "busy" } : { ok: true });
  await call(signed(vsubmit()));
  await settle();
  assert.equal(calls.fleet.length, 2);
  assert.match(calls.discordEdits[0].body.content, /Sent to Fleet/);
  fleetBehavior = () => ({ ok: true });
});

test("Fleet URL / key not configured -> clear message to the flagger, HR unaffected", async () => {
  kv.clear(); calls.discordEdits.length = 0; calls.hr.length = 0;
  const e2 = { ...env, FLEET_WEBAPP_URL: "" };
  await call(signed(vcommand()), e2);
  await call(signed(vsubmit()), e2);
  await settle();
  assert.match(calls.discordEdits[0].body.content, /did NOT reach Fleet: FLEET_WEBAPP_URL is not set\./);
  const e3 = { ...env, FLEET_SHARED_KEY: undefined };
  await call(signed(vsubmit()), e3);
  await settle();
  assert.match(calls.discordEdits[1].body.content, /FLEET_SHARED_KEY is not set\./);
});

test("bad form (blank vehicle) is refused with a plain message and nothing is sent", async () => {
  kv.clear(); calls.fleet.length = 0; calls.discordEdits.length = 0;
  await call(signed(vcommand()));
  await call(signed(vsubmit({ vehicle: "   " })));
  await settle();
  assert.equal(calls.fleet.length, 0);
  assert.match(calls.discordEdits[0].body.content, /did NOT reach Fleet: Enter the van number, plate or VIN\./);
});

test("expired form", async () => {
  kv.clear(); calls.discordEdits.length = 0;
  await call(signed(vsubmit({}, "gone")));
  await settle();
  assert.match(calls.discordEdits[0].body.content, /expired.*Flag Vehicle Issue again/);
});

test("allow-list covers the Fleet command and its form, with Fleet wording", async () => {
  kv.clear(); calls.fleet.length = 0;
  const e2 = { ...env, ALLOWED_USER_IDS: "42" };
  const out = await (await call(signed(vcommand()), e2)).json();
  assert.equal(out.type, 4); assert.equal(out.data.flags, 64);
  assert.equal(out.data.content, "You're not set up to use Flag Vehicle Issue. Ask Clifford to add you.");
  const sub = await (await call(signed(vsubmit()), e2)).json();
  assert.match(sub.data.content, /Flag Vehicle Issue/);
  assert.equal(kv.size, 0); assert.equal(calls.fleet.length, 0);
});

test("HR command still works exactly as before alongside the Fleet one (own KV prefix, own sheet, own wording)", async () => {
  kv.clear(); calls.fleet.length = 0; calls.hr.length = 0; calls.discordEdits.length = 0;
  const hr = { type: 2, id: "h1", application_id: "APP", token: "TOK", channel_id: "5", context: 2, user: flagger, channel: { id: "5", type: 1 },
    data: { type: 3, name: "Flag for HR", target_id: "999", resolved: { messages: { 999: message } } } };
  const modal = await (await call(signed(hr))).json();
  assert.equal(modal.data.custom_id, "flag:h1");
  assert.equal(modal.data.components.length, 3, "v1.1.0 HR form: reason, solvable, note");
  assert.equal(modal.data.components[1].label, "Solvable by reporter?");
  assert.ok(kv.has("flag:h1") && !kv.has("vflag:h1"));
  await call(signed({ type: 5, id: "h2", application_id: "APP", token: "TOK", user: flagger, data: { custom_id: "flag:h1", components: [
    { type: 18, component: { type: 3, custom_id: "reason", values: ["complaint"] } },
    { type: 18, component: { type: 3, custom_id: "solvable", values: ["no"] } },
    { type: 18, component: { type: 4, custom_id: "note", value: "n" } } ] } }));
  await settle();
  assert.equal(calls.hr.length, 1); assert.equal(calls.fleet.length, 0);
  assert.equal(calls.hr[0].body.action, "appendDiscordFlag"); assert.equal(calls.hr[0].body.key, "hr-key");
  assert.equal(calls.hr[0].body.flag.reason, "Complaint");
  assert.equal(calls.hr[0].body.flag.solvableByReporter, "No");
  assert.match(calls.hr[0].body.flag.flagId, /^FLAG-\d{6}-/);
  assert.match(calls.discordEdits[0].body.content, /^✅ Sent to HR for review \(FLAG-/);
  const blocked = await (await call(signed(hr), { ...env, ALLOWED_USER_IDS: "42" })).json();
  assert.equal(blocked.data.content, "You're not set up to use Flag for HR. Ask Clifford to add you.");
});

test("readModal reads the Fleet fields; HR shape unchanged", () => {
  assert.deepEqual(readModal([
    field("vehicle", " Van 9 "), field("issue", "tires", 1), field("groundable", "unsure", 1), field("station", "DII4", 1), field("note", " x "),
  ]), { vehicle: "Van 9", issue: "tires", groundable: "unsure", station: "DII4", note: "x" });
  assert.deepEqual(readModal([{ type: 18, component: { custom_id: "reason", values: ["policy"] } }]), { reason: "policy" });
  const m = buildVehicleModal("k", { content: "", author: { displayName: "P" } });
  assert.equal(m.components[0].description.length <= 100, true);
});

test("HR v1.1.0 Solvable/Solved flow still works with the Fleet command installed: solvable = Yes asks, buttons, why form", async () => {
  kv.clear(); calls.fleet.length = 0; calls.hr.length = 0; calls.discordEdits.length = 0;
  const hr = { type: 2, id: "h1", application_id: "APP", token: "TOK", channel_id: "5", context: 2, user: flagger, channel: { id: "5", type: 1 },
    data: { type: 3, name: "Flag for HR", target_id: "999", resolved: { messages: { 999: message } } } };
  await call(signed(hr));
  const ask = await (await call(signed({ type: 5, id: "h2", application_id: "APP", token: "TOK", user: flagger, data: { custom_id: "flag:h1", components: [
    { type: 18, component: { type: 3, custom_id: "reason", values: ["behavior"] } },
    { type: 18, component: { type: 3, custom_id: "solvable", values: ["yes"] } },
    { type: 18, component: { type: 4, custom_id: "note", value: "n" } } ] } }))).json();
  assert.equal(ask.type, 4);
  assert.match(ask.data.content, /Solved by reporter\?/);
  assert.equal(ask.data.components[0].components.length, 2);
  assert.equal(calls.hr.length, 0, "not sent yet");
  assert.ok(kv.has("pend:h1"));
  const why = await (await call(signed({ type: 3, id: "h3", application_id: "APP", token: "TOK3", user: flagger, message: { id: "m1" }, data: { custom_id: "solved:h1:no", component_type: 2 } }))).json();
  assert.equal(why.type, 9); assert.equal(why.data.custom_id, "why:h1");
  const sent = await (await call(signed({ type: 5, id: "h4", application_id: "APP", token: "TOK4", user: flagger, message: { id: "m1" },
    data: { custom_id: "why:h1", components: [{ type: 18, component: { type: 4, custom_id: "why", value: "no time" } }] } }))).json();
  assert.ok(sent.type === 7 || sent.type === 5);
  await settle();
  assert.equal(calls.hr.length, 1); assert.equal(calls.fleet.length, 0);
  const f = calls.hr[0].body.flag;
  assert.deepEqual([f.reason, f.solvableByReporter, f.solvedByReporter, f.whyNotSolved], ["Behavior", "Yes", "No", "no time"]);
  assert.match(calls.discordEdits[0].body.content, /^✅ Sent to HR for review \(FLAG-/);
});

test("a Fleet flag never touches HR pending/done keys, and HR buttons are not treated as Fleet", async () => {
  kv.clear();
  await call(signed(vcommand()));
  await call(signed(vsubmit()));
  await settle();
  assert.deepEqual([...kv.keys()].filter((k) => /^(pend|done|flag):/.test(k)), []);
  const odd = await (await call(signed({ type: 3, id: "b9", application_id: "APP", token: "T", user: flagger, message: { id: "m" }, data: { custom_id: "solved:nope:yes", component_type: 2 } }))).json();
  assert.equal(odd.type, 7);   // HR's own handling of an unknown/expired button
});
