import { test } from "node:test";
import assert from "node:assert/strict";
import { webcrypto, generateKeyPairSync, sign } from "node:crypto";
import vm from "node:vm";
import fs from "node:fs";
import worker, { REASONS, LEGACY_REASONS, readModal, isAllowed, buildModal, buildWhyModal, buildFlag } from "../src/index.js";

if (!globalThis.crypto) globalThis.crypto = webcrypto;

// ---- test Ed25519 keypair (stands in for Discord's key)
const { publicKey, privateKey } = generateKeyPairSync("ed25519");
const pubHex = publicKey.export({ format: "der", type: "spki" }).subarray(-32).toString("hex");
function signed(obj, { badSig = false, ts = String(Math.floor(Date.now() / 1000)) } = {}) {
  const body = JSON.stringify(obj);
  let sig = sign(null, Buffer.from(ts + body), privateKey).toString("hex");
  if (badSig) sig = "00".repeat(64);
  return new Request("https://w.example/interactions", {
    method: "POST",
    headers: { "x-signature-ed25519": sig, "x-signature-timestamp": ts, "content-type": "application/json" },
    body,
  });
}

// ---- mocked fetch + KV
const calls = { sheet: [], discordEdits: [] };
let sheetBehavior = () => ({ ok: true, flagId: "x", row: 2 });
const realFetch = globalThis.fetch;
globalThis.fetch = async (url, opts = {}) => {
  const u = new URL(String(url));
  if (u.host === "script.google.com") {
    const body = JSON.parse(opts.body);
    calls.sheet.push({ url: String(url), opts, body });
    const r = sheetBehavior(body, calls.sheet.length);
    return new Response(typeof r === "string" ? r : JSON.stringify(r), { status: 200 });
  }
  if (u.host === "discord.com" && u.pathname.includes("/messages/@original")) {
    calls.discordEdits.push({ method: opts.method, path: u.pathname, body: JSON.parse(opts.body) });
    return new Response("{}", { status: 200 });
  }
  throw new Error("Unexpected fetch " + url);
};

const kv = new Map();
const kvTtl = new Map();
const env = {
  DISCORD_PUBLIC_KEY: pubHex,
  SHEET_WEBAPP_URL: "https://script.google.com/macros/s/FAKE/exec",
  SHEET_SHARED_KEY: "test-key",
  ALLOWED_USER_IDS: "",
  TIMEZONE: "America/Detroit",
  FLAGS: { get: async (k) => kv.get(k) ?? null, put: async (k, v, o = {}) => { kv.set(k, v); kvTtl.set(k, o.expirationTtl); }, delete: async (k) => void kv.delete(k) },
};
const pending = [];
const ctx = { waitUntil: (p) => pending.push(p) };
const settle = async () => { await Promise.all(pending.splice(0)); };
const call = (req, e = env) => worker.fetch(req, e, ctx);

const flagger = { id: "1111", username: "alex123", global_name: "Alex Smith" };
const author = { id: "2222", username: "pat", global_name: "Pat Jones" };
const message = {
  id: "999", content: "this is the full text", timestamp: "2026-12-08T19:00:00.000000+00:00", author,
  attachments: [{ url: "https://cdn.discordapp.com/a/1.png" }, { url: "https://cdn.discordapp.com/a/2.pdf" }],
};
function command(extra = {}) {
  return {
    type: 2, id: "int1", application_id: "APP", token: "TOK", channel_id: "555",
    context: 2, user: flagger, channel: { id: "555", type: 3, name: "dispatch crew" },
    data: { type: 3, name: "Flag for HR", target_id: "999", resolved: { messages: { 999: message } } },
    ...extra,
  };
}
function submit(reason = "behavior", note = "rude to a driver", key = "int1", solvable = "no") {
  const comps = [
    { type: 18, component: { type: 3, custom_id: "reason", values: [reason] } },
    { type: 18, component: { type: 4, custom_id: "note", value: note } },
  ];
  if (solvable !== null) comps.splice(1, 0, { type: 18, component: { type: 3, custom_id: "solvable", values: [solvable] } });
  return { type: 5, id: "int2", application_id: "APP", token: "TOK", user: flagger, data: { custom_id: `flag:${key}`, components: comps } };
}
function button(answer, key = "int1", user = flagger) {
  return { type: 3, id: "int3", application_id: "APP", token: "TOK3", user, message: { id: "m1" }, data: { custom_id: `solved:${key}:${answer}`, component_type: 2 } };
}
function whySubmit(why, key = "int1", user = flagger) {
  return {
    type: 5, id: "int4", application_id: "APP", token: "TOK4", user, message: { id: "m1" },
    data: { custom_id: `why:${key}`, components: [{ type: 18, component: { type: 4, custom_id: "why", value: why } }] },
  };
}

test("signature verification: valid accepted, bad/missing/tampered rejected", async () => {
  assert.equal((await call(signed({ type: 1 }))).status, 200);
  assert.equal((await call(signed({ type: 1 }, { badSig: true }))).status, 401);
  const noHeaders = new Request("https://w.example/interactions", { method: "POST", body: "{}" });
  assert.equal((await call(noHeaders)).status, 401);
  // signature made for a different body
  const good = signed({ type: 1 });
  const tampered = new Request(good.url, { method: "POST", headers: good.headers, body: JSON.stringify({ type: 2 }) });
  assert.equal((await call(tampered)).status, 401);
  // wrong public key configured
  const other = generateKeyPairSync("ed25519").publicKey.export({ format: "der", type: "spki" }).subarray(-32).toString("hex");
  assert.equal((await call(signed({ type: 1 }), { ...env, DISCORD_PUBLIC_KEY: other })).status, 401);
});

test("PING gets PONG", async () => {
  const res = await call(signed({ type: 1 }));
  assert.deepEqual(await res.json(), { type: 1 });
});

test("health + 404", async () => {
  assert.equal((await call(new Request("https://w.example/"))).status, 200);
  assert.equal((await call(new Request("https://w.example/nope"))).status, 404);
});

test("command -> modal with 7 reasons, required solvable Yes/No, optional note", async () => {
  const res = await call(signed(command()));
  const out = await res.json();
  assert.equal(out.type, 9);
  assert.equal(out.data.custom_id, "flag:int1");
  assert.equal(out.data.components.length, 3);
  const [reasonRow, solvableRow, noteRow] = out.data.components;
  assert.equal(reasonRow.component.type, 3);
  assert.deepEqual(reasonRow.component.options.map((o) => o.label), Object.values(REASONS));
  assert.deepEqual(reasonRow.component.options.map((o) => o.label), [
    "Behavior", "Attendance or scheduling", "Complaint", "Policy question", "Benefit question", "For information only", "Other",
  ]);
  assert.ok(!Object.values(REASONS).includes("Safety concern"));
  assert.ok(!Object.values(REASONS).includes("Conduct or harassment"));
  assert.equal(solvableRow.label, "Solvable by reporter?");
  assert.equal(solvableRow.component.custom_id, "solvable");
  assert.equal(solvableRow.component.required, true);
  assert.deepEqual(solvableRow.component.options, [{ label: "Yes", value: "yes" }, { label: "No", value: "no" }]);
  for (const r of out.data.components) assert.ok(r.label.length <= 45 && (r.description || "").length <= 100);
  assert.equal(reasonRow.component.required, true);
  assert.equal(noteRow.component.required, false);
  assert.ok(kv.has("flag:int1"), "snapshot stored");
  const snap = JSON.parse(kv.get("flag:int1"));
  assert.equal(snap.content, "this is the full text");
});

test("submit -> sheet POST with full contract; ephemeral confirmation to flagger only", async () => {
  calls.sheet.length = 0; calls.discordEdits.length = 0;
  const res = await call(signed(submit("benefit", "unsafe load")));
  const out = await res.json();
  assert.deepEqual(out, { type: 5, data: { flags: 64 } }, "deferred + ephemeral");
  await settle();

  assert.equal(calls.sheet.length, 1);
  const { body, opts, url } = calls.sheet[0];
  assert.equal(url, env.SHEET_WEBAPP_URL);
  assert.equal(opts.method, "POST");
  assert.equal(body.key, "test-key");
  assert.equal(body.action, "appendDiscordFlag");
  assert.equal(body.tab, "DiscordFlags");
  const f = body.flag;
  assert.match(f.flagId, /^FLAG-\d{6}-[A-Z0-9]{4}$/);
  assert.match(f.flaggedAt, /^\d\d\/\d\d\/\d{4} \d\d:\d\d$/);
  assert.equal(f.flagger, "Alex Smith (@alex123, id 1111)");
  assert.equal(f.flaggerId, "1111");
  assert.equal(f.messageAuthor, "Pat Jones (@pat, id 2222)");
  assert.equal(f.messageAuthorId, "2222");
  assert.ok(f.messageText.startsWith("this is the full text"));
  assert.deepEqual(f.attachments, ["https://cdn.discordapp.com/a/1.png", "https://cdn.discordapp.com/a/2.pdf"]);
  assert.ok(f.messageText.includes("[attachments] https://cdn.discordapp.com/a/1.png https://cdn.discordapp.com/a/2.pdf"));
  assert.equal(f.messageLink, "https://discord.com/channels/@me/555/999");
  assert.equal(f.context, 'Group DM "dispatch crew"');
  assert.equal(f.reason, "Benefit question");
  assert.equal(f.note, "unsafe load\n[Solvable by reporter: No]");
  assert.equal(f.solvableByReporter, "No");
  assert.equal(f.solvedByReporter, "");
  assert.equal(f.whyNotSolved, "");
  assert.equal(f.status, "New");
  assert.equal(f.reviewer, "");

  assert.equal(calls.discordEdits.length, 1);
  assert.equal(calls.discordEdits[0].method, "PATCH");
  assert.equal(calls.discordEdits[0].path, "/api/v10/webhooks/APP/TOK/messages/@original");
  assert.match(calls.discordEdits[0].body.content, /Sent to HR/);
  assert.ok(!kv.has("flag:int1"), "snapshot cleaned up");
});

test("Detroit time zone is used for flaggedAt", async () => {
  const { buildFlag } = await import("../src/index.js");
  const snap = { flagger: { id: "1", username: "a", displayName: "A" }, author: { id: "2", username: "b", displayName: "B" },
    content: "x", attachments: [], channelId: "c", messageId: "m", guildId: "g", channelName: "ops", channelType: 0 };
  // 2026-12-08 03:30 UTC = 12/07/2026 22:30 EST (UTC-5)
  const f = buildFlag(snap, { reason: "other", note: "" }, env, new Date("2026-12-08T03:30:00Z"));
  assert.equal(f.flaggedAt, "12/07/2026 22:30");
  assert.match(f.flagId, /^FLAG-261207-/);
  assert.equal(f.messageLink, "https://discord.com/channels/g/c/m");
  assert.equal(f.context, "Server channel #ops");
});

test("DM contexts are labelled", async () => {
  for (const [ch, ictx, expect] of [[{ id: "5", type: 1 }, 2, "DM"], [{ id: "5", type: 1 }, 1, "DM with the app"], [{ id: "5", type: 3 }, 2, "Group DM"]]) {
    kv.clear(); calls.sheet.length = 0;
    await call(signed(command({ channel: ch, context: ictx, id: "i9" })));
    await call(signed(submit("other", "", "i9")));
    await settle();
    assert.equal(calls.sheet[0].body.flag.context, expect);
  }
});

test("sheet failure: retried once, then flagger is told it did NOT reach HR", async () => {
  kv.clear(); calls.sheet.length = 0; calls.discordEdits.length = 0;
  await call(signed(command()));
  sheetBehavior = () => ({ ok: false, error: "forbidden" });
  await call(signed(submit()));
  await settle();
  assert.equal(calls.sheet.length, 2);
  assert.equal(calls.sheet[0].body.flag.flagId, calls.sheet[1].body.flag.flagId, "same id on retry");
  assert.match(calls.discordEdits[0].body.content, /did NOT reach HR/);
  assert.ok(kv.has("flag:int1"), "snapshot kept so they can retry");

  // non-JSON answer (old/undeployed script)
  calls.sheet.length = 0; calls.discordEdits.length = 0;
  sheetBehavior = () => "<html>oops</html>";
  await call(signed(submit()));
  await settle();
  assert.match(calls.discordEdits[0].body.content, /did NOT reach HR/);

  // first try fails, second succeeds
  calls.sheet.length = 0; calls.discordEdits.length = 0;
  sheetBehavior = (_b, n) => (n === 1 ? { ok: false, error: "busy" } : { ok: true });
  await call(signed(submit()));
  await settle();
  assert.equal(calls.sheet.length, 2);
  assert.match(calls.discordEdits[0].body.content, /Sent to HR/);
  sheetBehavior = () => ({ ok: true });
});

test("expired form", async () => {
  kv.clear(); calls.discordEdits.length = 0;
  await call(signed(submit("behavior", "x", "gone")));
  await settle();
  assert.match(calls.discordEdits[0].body.content, /expired/);
});

test("allow-list: blocked user gets ephemeral refusal and nothing is stored/sent", async () => {
  kv.clear(); calls.sheet.length = 0;
  const e2 = { ...env, ALLOWED_USER_IDS: "42, 43" };
  const out = await (await call(signed(command()), e2)).json();
  assert.equal(out.type, 4);
  assert.equal(out.data.flags, 64);
  assert.match(out.data.content, /not set up/);
  assert.equal(kv.size, 0);
  const ok = await (await call(signed(command({ user: { ...flagger, id: "43" } })), e2)).json();
  assert.equal(ok.type, 9);
  assert.ok(isAllowed("anyone", env)); // empty = anyone
});

test("readModal handles Label and legacy action-row layouts", () => {
  assert.deepEqual(readModal([
    { type: 18, component: { custom_id: "reason", values: ["policy"] } },
    { type: 18, component: { custom_id: "solvable", values: ["yes"] } },
    { type: 18, component: { custom_id: "note", value: " hi " } },
  ]), { reason: "policy", solvable: "yes", note: "hi" });
  assert.deepEqual(readModal([{ type: 18, component: { custom_id: "why", value: " because " } }]), { why: "because" });
  assert.deepEqual(readModal([
    { type: 1, components: [{ custom_id: "reason", value: "other" }] },
    { type: 1, components: [{ custom_id: "note", value: "" }] },
  ]), { reason: "other", note: "" });
});

// ---------------- new in 1.1.0: reasons, solvable question, button flow
const reset = () => { kv.clear(); kvTtl.clear(); calls.sheet.length = 0; calls.discordEdits.length = 0; sheetBehavior = () => ({ ok: true }); };

test("old reason keys still readable (in-flight forms / legacy)", async () => {
  assert.equal(LEGACY_REASONS.safety, "Safety concern");
  reset();
  await call(signed(command()));
  await call(signed(submit("safety", "x", "int1", null))); // old form: no solvable field
  await settle();
  const f = calls.sheet[0].body.flag;
  assert.equal(f.reason, "Safety concern");
  assert.equal(f.note, "x", "no solvable tag when the question wasn't asked");
  assert.equal(f.solvableByReporter, "");
  reset();
  await call(signed(command()));
  await call(signed(submit("conduct", "x", "int1", null)));
  await settle();
  assert.equal(calls.sheet[0].body.flag.reason, "Behavior");
  reset();
  await call(signed(command()));
  await call(signed(submit("bogus", "", "int1", "no")));
  await settle();
  assert.equal(calls.sheet[0].body.flag.reason, "Other");
});

test("every new reason maps to its label", async () => {
  for (const [key, label] of Object.entries(REASONS)) {
    reset();
    await call(signed(command()));
    await call(signed(submit(key, "", "int1", "no")));
    await settle();
    assert.equal(calls.sheet[0].body.flag.reason, label);
  }
});

test("solvable = No: submits immediately, nothing pending", async () => {
  reset();
  await call(signed(command()));
  const out = await (await call(signed(submit("complaint", "n", "int1", "no")))).json();
  assert.deepEqual(out, { type: 5, data: { flags: 64 } });
  await settle();
  assert.equal(calls.sheet.length, 1);
  assert.ok(![...kv.keys()].some((k) => k.startsWith("pend:")));
});

test("solvable = Yes: ephemeral Yes/No buttons, nothing sent yet, pending state has a short TTL", async () => {
  reset();
  await call(signed(command()));
  const out = await (await call(signed(submit("complaint", "my note", "int1", "yes")))).json();
  assert.equal(out.type, 4);
  assert.equal(out.data.flags, 64);
  assert.match(out.data.content, /Solved by reporter\?/);
  const [row] = out.data.components;
  assert.equal(row.type, 1);
  assert.deepEqual(row.components.map((c) => [c.type, c.label, c.custom_id]), [[2, "Yes", "solved:int1:yes"], [2, "No", "solved:int1:no"]]);
  await settle();
  assert.equal(calls.sheet.length, 0, "not sent before the answer");
  assert.ok(kv.has("pend:int1") && kv.has("flag:int1"));
  assert.ok(kvTtl.get("pend:int1") <= 900 && kvTtl.get("pend:int1") > 0);
  assert.deepEqual(JSON.parse(kv.get("pend:int1")).fields, { reason: "complaint", solvable: "yes", note: "my note" });
});

test("Yes button: updates the message (buttons removed) and sends solved=Yes", async () => {
  reset();
  await call(signed(command()));
  await call(signed(submit("complaint", "my note", "int1", "yes")));
  const out = await (await call(signed(button("yes")))).json();
  assert.equal(out.type, 7);
  assert.deepEqual(out.data.components, []);
  await settle();
  assert.equal(calls.sheet.length, 1);
  const f = calls.sheet[0].body.flag;
  assert.equal(f.solvableByReporter, "Yes");
  assert.equal(f.solvedByReporter, "Yes");
  assert.equal(f.whyNotSolved, "");
  assert.equal(f.note, "my note\n[Solvable by reporter: Yes · Solved: Yes]");
  assert.equal(f.reason, "Complaint");
  assert.equal(calls.discordEdits.length, 1);
  assert.equal(calls.discordEdits[0].path, "/api/v10/webhooks/APP/TOK3/messages/@original");
  assert.match(calls.discordEdits[0].body.content, /^✅ Sent to HR for review \(FLAG-/);
  assert.deepEqual(calls.discordEdits[0].body.components, []);
  assert.ok(!kv.has("pend:int1") && !kv.has("flag:int1"));
});

test("No button: opens required 'why' modal; submitting it sends solved=No + reason", async () => {
  reset();
  await call(signed(command()));
  await call(signed(submit("policy", "", "int1", "yes")));
  const out = await (await call(signed(button("no")))).json();
  assert.equal(out.type, 9);
  assert.equal(out.data.custom_id, "why:int1");
  const c = out.data.components[0];
  assert.equal(c.label, "Why wasn't this solved by the reporter?");
  assert.equal(c.component.required, true);
  assert.equal(c.component.style, 2);
  assert.ok(out.data.title.length <= 45 && c.label.length <= 45);
  await settle();
  assert.equal(calls.sheet.length, 0);

  const res = await (await call(signed(whySubmit("Driver wouldn't listen to me")))).json();
  assert.equal(res.type, 7);
  assert.deepEqual(res.data.components, []);
  await settle();
  const f = calls.sheet[0].body.flag;
  assert.equal(f.solvableByReporter, "Yes");
  assert.equal(f.solvedByReporter, "No");
  assert.equal(f.whyNotSolved, "Driver wouldn't listen to me");
  assert.equal(f.note, "[Solvable by reporter: Yes · Solved: No · Why not: Driver wouldn't listen to me]");
  assert.match(calls.discordEdits[0].body.content, /Sent to HR/);
  assert.equal(calls.discordEdits[0].path, "/api/v10/webhooks/APP/TOK4/messages/@original");
});

test("blank 'why' is refused and nothing is sent; buttons come back", async () => {
  reset();
  await call(signed(command()));
  await call(signed(submit("policy", "", "int1", "yes")));
  const res = await (await call(signed(whySubmit("   ")))).json();
  assert.equal(res.type, 7);
  assert.match(res.data.content, /Please say why/);
  assert.equal(res.data.components[0].components.length, 2);
  await settle();
  assert.equal(calls.sheet.length, 0);
  assert.ok(kv.has("pend:int1"));
});

test("double click on Yes: second click is not sent twice", async () => {
  reset();
  await call(signed(command()));
  await call(signed(submit("policy", "", "int1", "yes")));
  // second click while the first is still sending (state written before the first reply goes out)
  kv.set("pend:int1", JSON.stringify({ ...JSON.parse(kv.get("pend:int1")), state: "sending" }));
  const b = await (await call(signed(button("yes")))).json();
  assert.equal(b.type, 7);
  assert.match(b.data.content, /already being sent/);
  assert.deepEqual(b.data.components, []);
  await settle();
  assert.equal(calls.sheet.length, 0, "the in-flight click is the only sender");
  kv.set("pend:int1", JSON.stringify({ ...JSON.parse(kv.get("pend:int1")), state: "asking" }));
  const a = await (await call(signed(button("yes")))).json();
  assert.equal(a.type, 7);
  await settle();
  assert.equal(calls.sheet.length, 1);
  const c = await (await call(signed(button("yes")))).json(); // after it finished
  assert.match(c.data.content, /Already sent to HR \(FLAG-/);
  await settle();
  assert.equal(calls.sheet.length, 1);
});

test("expired pending state (button or why form) is handled gracefully, nothing sent", async () => {
  reset();
  await call(signed(command()));
  await call(signed(submit("policy", "", "int1", "yes")));
  kv.delete("pend:int1"); // TTL ran out
  const b = await (await call(signed(button("yes")))).json();
  assert.equal(b.type, 7);
  assert.match(b.data.content, /expired or was already sent/);
  assert.deepEqual(b.data.components, []);
  const w = await (await call(signed(whySubmit("because")))).json();
  assert.match(w.data.content, /expired/);
  const n = await (await call(signed(button("no")))).json();
  assert.equal(n.type, 7, "No on an expired message doesn't open a form");
  const weird = await (await call(signed(button("maybe")))).json();
  assert.equal(weird.type, 7);
  await settle();
  assert.equal(calls.sheet.length, 0);
});

test("Yes in form 1 but the snapshot expired: ephemeral expired message, no pending state", async () => {
  reset();
  const out = await (await call(signed(submit("policy", "", "gone", "yes")))).json();
  assert.equal(out.type, 4);
  assert.equal(out.data.flags, 64);
  assert.match(out.data.content, /expired/);
  assert.ok(!kv.has("pend:gone"));
});

test("a different user can't continue someone else's flag", async () => {
  reset();
  await call(signed(command()));
  await call(signed(submit("policy", "", "int1", "yes")));
  const other = { id: "9999", username: "x", global_name: "X" };
  const out = await (await call(signed(button("yes", "int1", other)))).json();
  assert.match(out.data.content, /belongs to someone else/);
  await settle();
  assert.equal(calls.sheet.length, 0);
});

test("sheet failure from the Yes button: error shown, buttons restored, retry works", async () => {
  reset();
  await call(signed(command()));
  await call(signed(submit("policy", "", "int1", "yes")));
  sheetBehavior = () => ({ ok: false, error: "busy" });
  await call(signed(button("yes")));
  await settle();
  assert.equal(calls.sheet.length, 2, "retried once");
  assert.match(calls.discordEdits[0].body.content, /did NOT reach HR/);
  assert.equal(calls.discordEdits[0].body.components[0].components.length, 2);
  assert.ok(kv.has("flag:int1") && kv.has("pend:int1"));
  assert.equal(JSON.parse(kv.get("pend:int1")).state, "asking");
  sheetBehavior = () => ({ ok: true });
  calls.sheet.length = 0; calls.discordEdits.length = 0;
  await call(signed(button("yes")));
  await settle();
  assert.equal(calls.sheet.length, 1);
  assert.match(calls.discordEdits[0].body.content, /Sent to HR/);
});

test("APPEND_SOLVABLE_TO_NOTE=0 keeps the note clean but still sends the new fields", async () => {
  const snap = { flagger: { id: "1", username: "a", displayName: "A" }, author: { id: "2", username: "b", displayName: "B" },
    content: "x", attachments: [], channelId: "c", messageId: "m", guildId: "g", channelName: "ops", channelType: 0 };
  const f = buildFlag(snap, { reason: "info", note: "n", solvable: "yes", solved: "no", why: "w" }, { ...env, APPEND_SOLVABLE_TO_NOTE: "0" });
  assert.equal(f.note, "n");
  assert.equal(f.reason, "For information only");
  assert.deepEqual([f.solvableByReporter, f.solvedByReporter, f.whyNotSolved], ["Yes", "No", "w"]);
  // solved/why are ignored when solvable = No
  const g = buildFlag(snap, { reason: "other", note: "", solvable: "no", solved: "no", why: "w" }, env);
  assert.deepEqual([g.solvedByReporter, g.whyNotSolved, g.note], ["", "", "[Solvable by reporter: No]"]);
  assert.ok(buildModal("k", { content: "c", author: { displayName: "A" } }).components.length === 3);
  assert.equal(buildWhyModal("k").custom_id, "why:k");
});

test("no hardcoded secrets or Trello left in source", () => {
  const files = ["src/index.js", "src/sheets.js", "src/discord.js", "src/util.js", "wrangler.toml", "scripts/register-command.mjs", "apps-script/DiscordFlags.gs"];
  for (const f of files) {
    const t = fs.readFileSync(new URL("../" + f, import.meta.url), "utf8");
    assert.ok(!/trello/i.test(t), `${f} mentions trello`);
    assert.ok(!/[0-9a-f]{64}/i.test(t), `${f} has a long hex string`);
  }
});

// ---------------- Apps Script handler, run in a VM with a fake sheet
function makeAppsScript(props = { DISCORD_FLAGS_KEY: "test-key" }) {
  const rows = [];
  let created = false;
  const sheet = {
    getLastRow: () => rows.length + 1,
    getRange: () => ({ getValues: () => rows.map((r) => [r[0]]), setValues() { return this; }, setFontWeight() { return this; }, setBackground() { return this; }, setDataValidation() {} }),
    appendRow: (r) => rows.push([...r]),
    setFrozenRows() {}, setColumnWidth() {}, getMaxRows: () => 1000,
  };
  const sandbox = {
    JSON, String, Number,
    PropertiesService: { getScriptProperties: () => ({ getProperty: (k) => props[k] ?? null }) },
    LockService: { getScriptLock: () => ({ waitLock() {}, releaseLock() {} }) },
    SpreadsheetApp: {
      getActive: () => ({ getSheetByName: () => (created ? sheet : null), insertSheet: () => ((created = true), sheet) }),
      newDataValidation: () => ({ requireValueInList() { return this; }, setAllowInvalid() { return this; }, build() { return {}; } }),
    },
    ContentService: { MimeType: { JSON: "json" }, createTextOutput: (s) => ({ s, setMimeType() { return this; } }) },
  };
  vm.createContext(sandbox);
  vm.runInContext(fs.readFileSync(new URL("../apps-script/DiscordFlags.gs", import.meta.url), "utf8"), sandbox);
  const post = (obj) => JSON.parse(sandbox.doPost({ postData: { contents: typeof obj === "string" ? obj : JSON.stringify(obj) } }).s);
  return { rows, post };
}

test("Apps Script doPost: key check, append in column order, dedupe, formula guard", async () => {
  const { rows, post } = makeAppsScript();
  const flag = { flagId: "FLAG-1", flaggedAt: "12/08/2026 14:05", flagger: "A", messageAuthor: "B", messageText: "=IMPORTXML(1)",
    messageLink: "https://discord.com/channels/@me/1/2", context: "DM", reason: "Other", note: "n", status: "New" };
  assert.equal(post({ key: "wrong", action: "appendDiscordFlag", flag }).error, "forbidden");
  assert.equal(post({ action: "appendDiscordFlag", flag }).error, "forbidden");
  assert.equal(post("not json").error, "bad json");
  assert.equal(post({ key: "test-key", action: "nope" }).error, "unknown action");
  assert.equal(post({ key: "test-key", action: "appendDiscordFlag", flag: {} }).error, "missing flagId");
  const r1 = post({ key: "test-key", action: "appendDiscordFlag", flag });
  assert.equal(r1.ok, true);
  assert.equal(rows.length, 1);
  assert.equal(rows[0].length, 12);
  assert.deepEqual(rows[0].slice(0, 4), ["FLAG-1", "12/08/2026 14:05", "A", "B"]);
  assert.equal(rows[0][4], "'=IMPORTXML(1)");
  assert.equal(rows[0][9], "New");
  const r2 = post({ key: "test-key", action: "appendDiscordFlag", flag });
  assert.equal(r2.duplicate, true);
  assert.equal(rows.length, 1);
  // missing script property => everything refused
  assert.equal(makeAppsScript({}).post({ key: "", action: "appendDiscordFlag", flag }).error, "forbidden");
});

// Server nickname support (2026-12-11): nick -> global_name -> username.
test("server nickname is used for flagger and message author when present", async () => {
  const { buildSnapshot } = await import("../src/index.js");
  const i = { guild_id: "g1", channel_id: "555", member: { user: flagger, nick: "Alex S. (BRDZ)" }, channel: { id: "555", type: 0, name: "dispatch" } };
  const snap = buildSnapshot(i, { ...message, member: { nick: "Patricia J." } }, { ...((i.member && i.member.user) || {}), nick: i.member.nick });
  const f = buildFlag(snap, { reason: "behavior", note: "" }, {});
  assert.equal(f.flagger, "Alex S. (BRDZ) (@alex123, id 1111)");
  assert.equal(f.messageAuthor, "Patricia J. (@pat, id 2222)");
  // no nick -> unchanged format (global display name)
  const snap2 = buildSnapshot({ ...i, member: { user: flagger, nick: null } }, message, { ...flagger, nick: "" });
  const f2 = buildFlag(snap2, { reason: "behavior", note: "" }, {});
  assert.equal(f2.flagger, "Alex Smith (@alex123, id 1111)");
  assert.equal(f2.messageAuthor, "Pat Jones (@pat, id 2222)");
});

test("handler end-to-end: guild server nick reaches the sheet row", async () => {
  calls.sheet.length = 0;
  const msg = { ...message, member: { nick: "Patricia J." } };
  const cmd = command({ id: "intN1", guild_id: "g1", context: 0, member: { user: flagger, nick: "Alex S. (BRDZ)" }, user: undefined,
    data: { type: 3, name: "Flag for HR", target_id: "999", resolved: { messages: { 999: msg } } } });
  const r1 = await call(signed(cmd));
  assert.equal((await r1.json()).type, 9);
  const sub = submit("behavior", "", "intN1", "no");
  await call(signed(sub)); await settle();
  const f = calls.sheet[calls.sheet.length - 1].body.flag;
  assert.equal(f.flagger, "Alex S. (BRDZ) (@alex123, id 1111)");
  assert.equal(f.messageAuthor, "Patricia J. (@pat, id 2222)");
});
