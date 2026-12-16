// BRDZ Discord flags — Cloudflare Worker
// Discord user-installed app. Right-click (or long-press) ANY message, including in DMs and group DMs:
//   Apps -> "Flag for HR" -> pick a reason, "Solvable by reporter?" + optional note -> Submit.
//   If solvable = Yes: ephemeral "Solved by reporter?" Yes/No buttons; No opens a second form asking why.
//   The flag is appended to the "DiscordFlags" tab of "BRDZ HR Tools Data" via the HR Apps Script web app.
//   Apps -> "Flag Vehicle Issue" -> vehicle, issue type, groundable?, station + optional note -> Submit.
//   The flag is appended to the "VehicleFlags" tab of "BRDZ Ops Center Data" via the Vehicle Flags Apps Script web app.
// Only the flagger sees a confirmation (ephemeral). Nothing is posted anywhere the other person can see.
//
// Routes:
//   POST /interactions   Discord interactions endpoint
//   GET  /               Health check

import { verifyDiscordRequest, json, editOriginal } from "./discord.js";
import { appendFlag, appendVehicleFlag } from "./sheets.js";
import { formatLocal, makeFlagId, truncate } from "./util.js";

export const COMMAND_NAME = "Flag for HR";
export const VEHICLE_COMMAND_NAME = "Flag Vehicle Issue";

// Order shown in the form (1.1.0, 12/10/2026).
export const REASONS = {
  behavior: "Behavior",
  attendance: "Attendance or scheduling",
  complaint: "Complaint",
  policy: "Policy question",
  benefit: "Benefit question",
  info: "For information only",
  other: "Other",
};

// Keys from earlier versions. Not offered in the form any more, but a form that was already open
// when this version went live can still send them, and old sheet rows keep their old text.
export const LEGACY_REASONS = {
  conduct: "Behavior",
  safety: "Safety concern",
};

export const YES_NO = { yes: "Yes", no: "No" };

// Flag Vehicle Issue (Fleet). Keys are what the form sends; values are what the sheet and dashboard show.
export const ISSUE_TYPES = {
  mechanical: "Mechanical",
  brakes: "Brakes",
  tires: "Tires or wheels",
  warning: "Warning light",
  body: "Body damage or accident",
  lights: "Lights or mirrors",
  fluids: "Fluids or leak",
  interior: "Interior or cleanliness",
  equipment: "Missing equipment",
  other: "Other",
};
export const GROUNDABLE = { yes: "Yes", no: "No", unsure: "Not sure" };
export const STATIONS = { DII4: "DII4", DII5: "DII5" };

const EPHEMERAL = 64;
const SNAPSHOT_TTL = 3600; // seconds: from "Flag for HR" until the flag is sent
const PENDING_TTL = 900; // seconds: how long the "Solved by reporter?" buttons stay usable
const KEY_RE = /^[A-Za-z0-9_-]{1,40}$/;

export default {
  async fetch(request, env, ctx) {
    const url = new URL(request.url);
    try {
      if (url.pathname === "/interactions" && request.method === "POST") return await handleDiscord(request, env, ctx);
      if (url.pathname === "/") return new Response("BRDZ Flag for HR is running.");
      return new Response("Not found", { status: 404 });
    } catch (err) {
      console.error(err && err.stack ? err.stack : err);
      return new Response("Server error", { status: 500 });
    }
  },
};

// ---------------------------------------------------------------- Discord

async function handleDiscord(request, env, ctx) {
  const body = await request.text();
  const ok = await verifyDiscordRequest(request, body, env.DISCORD_PUBLIC_KEY);
  if (!ok) return new Response("Bad request signature", { status: 401 });

  const i = JSON.parse(body);
  if (i.type === 1) return json({ type: 1 }); // PING

  // Server nickname (if any) rides along so flags show the name people know them by in the server.
  const invoker = { ...((i.member && i.member.user) || i.user || {}), nick: (i.member && i.member.nick) || "" };
  if (!isAllowed(invoker.id, env)) {
    return ephemeral(`You're not set up to use ${isVehicleInteraction(i) ? VEHICLE_COMMAND_NAME : "Flag for HR"}. Ask Clifford to add you.`);
  }

  // 1) Right-click -> Apps -> "Flag for HR": remember the message, open the form.
  if (i.type === 2 && i.data && i.data.type === 3 && i.data.name === COMMAND_NAME) {
    const msg = i.data.resolved && i.data.resolved.messages && i.data.resolved.messages[i.data.target_id];
    if (!msg) return ephemeral("Sorry, I couldn't read that message. Try again.");
    const snapshot = buildSnapshot(i, msg, invoker);
    const key = i.id; // interaction id: unique and short enough for custom_id
    await env.FLAGS.put(`flag:${key}`, JSON.stringify(snapshot), { expirationTtl: SNAPSHOT_TTL });
    return json({ type: 9, data: buildModal(key, snapshot) });
  }

  // 2) Form 1 submitted: send now, or (solvable = Yes) ask "Solved by reporter?" with buttons.
  if (i.type === 5 && i.data && String(i.data.custom_id).startsWith("flag:")) {
    const key = i.data.custom_id.slice(5);
    const fields = readModal(i.data.components);
    if (fields.solvable === "yes") {
      const snapshot = await loadSnapshot(env, key);
      if (!snapshot) return ephemeral(EXPIRED_TEXT);
      await env.FLAGS.put(`pend:${key}`, JSON.stringify({ fields, flaggerId: invoker.id, state: "asking" }), { expirationTtl: PENDING_TTL });
      return json({ type: 4, data: askMessage(key) });
    }
    ctx.waitUntil(submitFlag(env, i, key, fields, { replace: false }));
    // Deferred, ephemeral "thinking" reply; the work above fills it in.
    return json({ type: 5, data: { flags: EPHEMERAL } });
  }

  // 3) Buttons on the "Solved by reporter?" message.
  if (i.type === 3 && i.data && /^(solved):/.test(String(i.data.custom_id))) {
    const [, key, answer] = String(i.data.custom_id).split(":");
    if (!KEY_RE.test(key || "")) return json({ type: 7, data: { content: EXPIRED_TEXT, components: [] } });
    const pend = await loadPending(env, key, invoker.id);
    if (!pend.ok) return json({ type: 7, data: { content: pend.message, components: [] } });
    if (answer === "yes") {
      const fields = { ...pend.value.fields, solved: "yes", why: "" };
      await env.FLAGS.put(`pend:${key}`, JSON.stringify({ ...pend.value, state: "sending" }), { expirationTtl: PENDING_TTL });
      ctx.waitUntil(submitFlag(env, i, key, fields, { replace: true }));
      return json({ type: 7, data: { content: SENDING_TEXT, components: [] } }); // buttons gone: can't be clicked twice
    }
    if (answer === "no") return json({ type: 9, data: buildWhyModal(key) });
    return json({ type: 7, data: { content: EXPIRED_TEXT, components: [] } });
  }

  // 4) Form 2 submitted ("Why wasn't this solved?"): send.
  if (i.type === 5 && i.data && String(i.data.custom_id).startsWith("why:")) {
    const key = i.data.custom_id.slice(4);
    const pend = KEY_RE.test(key) ? await loadPending(env, key, invoker.id) : { ok: false, message: EXPIRED_TEXT };
    if (!pend.ok) return replaceOrEphemeral(i, pend.message);
    const why = readModal(i.data.components).why || "";
    if (!why) {
      return replaceOrEphemeral(i, "⚠️ Please say why this wasn't solved by the reporter. Nothing has been sent yet.", askMessage(key).components);
    }
    const fields = { ...pend.value.fields, solved: "no", why };
    await env.FLAGS.put(`pend:${key}`, JSON.stringify({ ...pend.value, state: "sending" }), { expirationTtl: PENDING_TTL });
    ctx.waitUntil(submitFlag(env, i, key, fields, { replace: true }));
    return replaceOrEphemeral(i, SENDING_TEXT, []);
  }

  // 5) Right-click -> Apps -> "Flag Vehicle Issue": remember the message, open the Fleet form.
  if (i.type === 2 && i.data && i.data.type === 3 && i.data.name === VEHICLE_COMMAND_NAME) {
    const msg = i.data.resolved && i.data.resolved.messages && i.data.resolved.messages[i.data.target_id];
    if (!msg) return ephemeral("Sorry, I couldn't read that message. Try again.");
    const snapshot = buildSnapshot(i, msg, invoker);
    const key = i.id;
    await env.FLAGS.put(`vflag:${key}`, JSON.stringify(snapshot), { expirationTtl: SNAPSHOT_TTL });
    return json({ type: 9, data: buildVehicleModal(key, snapshot) });
  }

  // 6) Fleet form submitted -> send to the VehicleFlags sheet, confirm privately.
  //    Fleet has no Solvable/Solved follow-up: it is sent straight away, like an HR flag with solvable = No.
  if (i.type === 5 && i.data && String(i.data.custom_id).startsWith("vflag:")) {
    const key = i.data.custom_id.slice(6);
    const fields = readModal(i.data.components);
    ctx.waitUntil(
      (async () => {
        try {
          const raw = KEY_RE.test(key) ? await env.FLAGS.get(`vflag:${key}`) : null;
          if (!raw) throw new Error("That form expired. Right-click the message and choose Flag Vehicle Issue again.");
          const snapshot = JSON.parse(raw);
          const flag = buildVehicleFlag(snapshot, fields, env);
          await sendVehicleWithRetry(env, flag);
          await env.FLAGS.delete(`vflag:${key}`);
          await editOriginal(i.application_id, i.token, {
            content: `✅ Sent to Fleet for review (${flag.flagId}). Only you and Fleet can see this; the other person isn't notified.`,
          });
        } catch (err) {
          console.error(err && err.stack ? err.stack : err);
          await editOriginal(i.application_id, i.token, {
            content: `⚠️ That did NOT reach Fleet: ${truncate(String((err && err.message) || err), 300)}\nPlease try again, or tell Fleet directly.`,
          });
        }
      })()
    );
    return json({ type: 5, data: { flags: EPHEMERAL } });
  }

  return ephemeral("Sorry, I didn't understand that.");
}

// True when the interaction is the Fleet command or its form (used only to word the allow-list refusal).
function isVehicleInteraction(i) {
  return (i.type === 2 && i.data && i.data.name === VEHICLE_COMMAND_NAME) ||
    (i.type === 5 && i.data && String(i.data.custom_id).startsWith("vflag:"));
}


const EXPIRED_TEXT = "That form expired or was already sent. Right-click the message and choose Flag for HR again if you still need to flag it.";
const SENDING_TEXT = "⏳ Sending to HR…";

async function loadSnapshot(env, key) {
  if (!KEY_RE.test(key)) return null;
  const raw = await env.FLAGS.get(`flag:${key}`);
  return raw ? JSON.parse(raw) : null;
}

// Pending "Solved by reporter?" state. Only the person who started the flag may continue it.
async function loadPending(env, key, userId) {
  const raw = await env.FLAGS.get(`pend:${key}`);
  if (!raw) {
    const done = await env.FLAGS.get(`done:${key}`);
    return { ok: false, message: done ? `✅ Already sent to HR (${done}). Only you and HR can see this; the other person isn't notified.` : EXPIRED_TEXT };
  }
  const value = JSON.parse(raw);
  if (value.flaggerId && userId && value.flaggerId !== userId) return { ok: false, message: "This flag belongs to someone else." };
  if (value.state === "sending") return { ok: false, message: "That flag is already being sent to HR. You'll see a confirmation here in a moment." };
  return { ok: true, value };
}

// A modal opened from a button replaces that button message (type 7). If Discord didn't attach the
// message (shouldn't happen), fall back to a new ephemeral message.
function replaceOrEphemeral(i, content, components = []) {
  if (i.message) return json({ type: 7, data: { content, components } });
  return json({ type: 4, data: { flags: EPHEMERAL, content, components } });
}

export function askMessage(key) {
  return {
    flags: EPHEMERAL,
    content: "**Solved by reporter?**\nWas it solved by you? Your flag has **not** been sent to HR yet.",
    components: [
      {
        type: 1,
        components: [
          { type: 2, style: 3, label: "Yes", custom_id: `solved:${key}:yes` },
          { type: 2, style: 2, label: "No", custom_id: `solved:${key}:no` },
        ],
      },
    ],
  };
}

// Sends the flag to the sheet and fills in the ephemeral reply. replace=true: the reply is the
// button message (its buttons are already gone); a failure puts them back so the flagger can retry.
async function submitFlag(env, i, key, fields, { replace }) {
  try {
    const snapshot = await loadSnapshot(env, key);
    if (!snapshot) throw new Error("That form expired. Right-click the message and choose Flag for HR again.");
    const flag = buildFlag(snapshot, fields, env);
    await sendWithRetry(env, flag);
    await env.FLAGS.delete(`flag:${key}`);
    await env.FLAGS.delete(`pend:${key}`);
    if (replace) await env.FLAGS.put(`done:${key}`, flag.flagId, { expirationTtl: 3600 });
    await editOriginal(i.application_id, i.token, {
      content: `✅ Sent to HR for review (${flag.flagId}). Only you and HR can see this; the other person isn't notified.`,
      components: [],
    });
  } catch (err) {
    console.error(err && err.stack ? err.stack : err);
    const data = {
      content: `⚠️ That did NOT reach HR: ${truncate(String((err && err.message) || err), 300)}\nPlease try again, or tell HR directly.`,
    };
    if (replace) {
      // let them retry from the same message
      try {
        const raw = await env.FLAGS.get(`pend:${key}`);
        if (raw) await env.FLAGS.put(`pend:${key}`, JSON.stringify({ ...JSON.parse(raw), state: "asking" }), { expirationTtl: PENDING_TTL });
      } catch (e) { /* ignore */ }
      data.components = askMessage(key).components;
    }
    await editOriginal(i.application_id, i.token, data);
  }
}

// ---------------------------------------------------------------- building the flag

export function buildSnapshot(i, msg, invoker) {
  const ch = i.channel || {};
  const attachments = (msg.attachments || []).map((a) => a.url);
  const text = messageText(msg);
  return {
    messageId: msg.id,
    channelId: i.channel_id || ch.id,
    guildId: i.guild_id || null,
    channelName: ch.name || "",
    channelType: ch.type, // 0 text, 1 DM, 3 group DM, ...
    interactionContext: i.context, // 0 server, 1 DM with the app, 2 other DM / group DM
    content: text,
    attachments,
    author: person({ ...(msg.author || {}), nick: (msg.member && msg.member.nick) || "" }),
    flagger: person(invoker),
    messageSentAt: msg.timestamp || "",
  };
}

function person(u) {
  u = u || {};
  // Name preference: server nickname -> Discord display name -> username.
  const nick = String(u.nick || "").trim();
  return { id: u.id || "", username: u.username || "", displayName: nick || u.global_name || u.username || "Unknown" };
}

function personLabel(p) {
  // "Alex Smith (@alex123, id 1234567890)"
  const handle = p.username ? `@${p.username}` : "";
  const parts = [handle, p.id ? `id ${p.id}` : ""].filter(Boolean).join(", ");
  return parts ? `${p.displayName} (${parts})` : p.displayName;
}

// Message text including forwarded-message text and embed titles/descriptions (best effort).
function messageText(msg) {
  const parts = [];
  if (msg.content) parts.push(msg.content);
  for (const s of msg.message_snapshots || []) {
    const m = s && s.message;
    if (m && m.content) parts.push(`[forwarded] ${m.content}`);
  }
  for (const e of msg.embeds || []) {
    const t = [e.title, e.description].filter(Boolean).join(" — ");
    if (t) parts.push(`[embed] ${t}`);
  }
  return parts.join("\n");
}

export function contextLabel(s) {
  const name = s.channelName ? ` #${s.channelName}` : "";
  if (s.guildId) return `Server channel${name}`;
  if (s.channelType === 3) return `Group DM${s.channelName ? ` "${s.channelName}"` : ""}`;
  if (s.interactionContext === 1) return "DM with the app";
  if (s.channelType === 1) return "DM";
  return "DM or group DM";
}

export function messageLink(s) {
  if (!s.channelId || !s.messageId) return "";
  return `https://discord.com/channels/${s.guildId || "@me"}/${s.channelId}/${s.messageId}`;
}

export function buildFlag(s, f, env, now = new Date()) {
  const tz = env.TIMEZONE || "America/Detroit";
  const reasonKey = f.reason;
  const attachments = s.attachments || [];
  const solvableByReporter = YES_NO[f.solvable] || "";
  const solvedByReporter = solvableByReporter === "Yes" ? YES_NO[f.solved] || "" : "";
  const whyNotSolved = solvedByReporter === "No" ? f.why || "" : "";
  let note = f.note || "";
  // Until the HR backend has its own columns for these answers, also keep them readable in the note.
  if (solvableByReporter && env.APPEND_SOLVABLE_TO_NOTE !== "0") {
    const bits = [`Solvable by reporter: ${solvableByReporter}`];
    if (solvedByReporter) bits.push(`Solved: ${solvedByReporter}`);
    if (whyNotSolved) bits.push(`Why not: ${whyNotSolved}`);
    note = (note ? note + "\n" : "") + `[${bits.join(" · ")}]`;
  }
  return {
    flagId: makeFlagId(now, tz),
    flaggedAt: formatLocal(now, tz),
    flaggedAtIso: now.toISOString(),
    flagger: personLabel(s.flagger),
    flaggerId: s.flagger.id,
    flaggerUsername: s.flagger.username,
    messageAuthor: personLabel(s.author),
    messageAuthorId: s.author.id,
    messageAuthorUsername: s.author.username,
    messageText: s.content + (attachments.length ? `${s.content ? "\n" : ""}[attachments] ${attachments.join(" ")}` : ""),
    attachments,
    messageSentAt: s.messageSentAt,
    messageLink: messageLink(s),
    context: contextLabel(s),
    guildId: s.guildId,
    channelId: s.channelId,
    messageId: s.messageId,
    reason: REASONS[reasonKey] || LEGACY_REASONS[reasonKey] || REASONS.other,
    note,
    solvableByReporter,
    solvedByReporter,
    whyNotSolved,
    status: "New",
    reviewer: "",
    reviewNotes: "",
  };
}

async function sendWithRetry(env, flag) {
  try {
    return await appendFlag(env, flag);
  } catch (err) {
    console.error("First send failed, retrying once:", err && err.message);
    return await appendFlag(env, flag); // safe: the sheet ignores a repeated flagId
  }
}

// Same "send once, retry once" as the HR sendWithRetry above, for the Fleet sheet.
// Safe because the VehicleFlags handler ignores a repeated flagId.
async function sendVehicleWithRetry(env, flag) {
  try {
    return await appendVehicleFlag(env, flag);
  } catch (err) {
    console.error("First send failed, retrying once:", err && err.message);
    return await appendVehicleFlag(env, flag);
  }
}

// Fleet flag. Same automatic fields as buildFlag (flagger, author, message text, attachments, link, context, time),
// plus the form fields. IDs look like VFLAG-261210-B7Q2. Throws a plain-English error for a bad form so the
// flagger sees "did NOT reach Fleet: ..." instead of a bad row.
export function buildVehicleFlag(s, f, env, now = new Date()) {
  const tz = env.TIMEZONE || "America/Detroit";
  const vehicle = String(f.vehicle || "").replace(/\s+/g, " ").trim().slice(0, 60);
  if (!vehicle) throw new Error("Enter the van number, plate or VIN.");
  const station = STATIONS[String(f.station || "").toUpperCase()];
  if (!station) throw new Error("Pick a station (DII4 or DII5).");
  const attachments = s.attachments || [];
  return {
    flagId: makeFlagId(now, tz, "VFLAG"),
    flaggedAt: formatLocal(now, tz),
    flaggedAtIso: now.toISOString(),
    flagger: personLabel(s.flagger),
    flaggerId: s.flagger.id,
    flaggerUsername: s.flagger.username,
    messageAuthor: personLabel(s.author),
    messageAuthorId: s.author.id,
    messageAuthorUsername: s.author.username,
    messageText: s.content + (attachments.length ? `${s.content ? "\n" : ""}[attachments] ${attachments.join(" ")}` : ""),
    attachments,
    messageSentAt: s.messageSentAt,
    messageLink: messageLink(s),
    context: contextLabel(s),
    guildId: s.guildId,
    channelId: s.channelId,
    messageId: s.messageId,
    vehicle,
    issueType: ISSUE_TYPES[f.issue] || ISSUE_TYPES.other,
    groundable: GROUNDABLE[f.groundable] || GROUNDABLE.unsure,
    station,
    note: f.note || "",
    status: "New",
    handledBy: "",
    resolutionNotes: "",
  };
}

// ---------------------------------------------------------------- modal

export function buildModal(key, snapshot) {
  const preview = truncate(snapshot.content || "(attachment or embed only)", 100).replace(/\s+/g, " ");
  return {
    custom_id: `flag:${key}`,
    title: "Flag message for HR",
    components: [
      {
        type: 18, // Label
        label: "Reason",
        description: truncate(`Message from ${snapshot.author.displayName}: ${preview}`, 100),
        component: {
          type: 3, // String select
          custom_id: "reason",
          placeholder: "Choose a reason",
          required: true,
          min_values: 1,
          max_values: 1,
          options: Object.entries(REASONS).map(([value, label]) => ({ label, value })),
        },
      },
      {
        type: 18,
        label: "Solvable by reporter?",
        description: "Can you, the person flagging this, solve this problem?",
        component: {
          type: 3,
          custom_id: "solvable",
          placeholder: "Yes or No",
          required: true,
          min_values: 1,
          max_values: 1,
          options: Object.entries(YES_NO).map(([value, label]) => ({ label, value })),
        },
      },
      {
        type: 18,
        label: "Note (optional)",
        description: "Anything HR should know. Only HR will see this.",
        component: { type: 4, custom_id: "note", style: 2, required: false, max_length: 1000, placeholder: "What happened / why you're flagging it" },
      },
    ],
  };
}

// The Fleet form: 5 fields (Vehicle, Issue type, Groundable?, Station, Note).
export function buildVehicleModal(key, snapshot) {
  const preview = truncate(snapshot.content || "(attachment or embed only)", 100).replace(/\s+/g, " ");
  const select = (custom_id, placeholder, map) => ({
    type: 3, custom_id, placeholder, required: true, min_values: 1, max_values: 1,
    options: Object.entries(map).map(([value, label]) => ({ label, value })),
  });
  return {
    custom_id: `vflag:${key}`,
    title: "Flag vehicle issue for Fleet",
    components: [
      {
        type: 18,
        label: "Vehicle",
        description: truncate(`Van number, plate or VIN. Message from ${snapshot.author.displayName}: ${preview}`, 100),
        component: { type: 4, custom_id: "vehicle", style: 1, required: true, min_length: 1, max_length: 60, placeholder: "e.g. Van 204, plate, or VIN" },
      },
      { type: 18, label: "Issue type", component: select("issue", "Choose an issue type", ISSUE_TYPES) },
      { type: 18, label: "Is this groundable for this reason?", component: select("groundable", "Yes, No or Not sure", GROUNDABLE) },
      { type: 18, label: "Station", component: select("station", "DII4 or DII5", STATIONS) },
      {
        type: 18,
        label: "Note (optional)",
        description: "Anything Fleet should know. Only Fleet will see this.",
        component: { type: 4, custom_id: "note", style: 2, required: false, max_length: 1000, placeholder: "What you saw / when it started" },
      },
    ],
  };
}

export function buildWhyModal(key) {
  return {
    custom_id: `why:${key}`,
    title: "Why wasn't this solved?",
    components: [
      {
        type: 18,
        label: "Why wasn't this solved by the reporter?",
        description: "Required. Only HR will see this.",
        component: { type: 4, custom_id: "why", style: 2, required: true, min_length: 1, max_length: 1000, placeholder: "What got in the way?" },
      },
    ],
  };
}

// Reads a submitted modal. Handles Label (type 18) rows and the older action-row layout.
export function readModal(components) {
  const out = {};
  for (const row of components || []) {
    const inner = row.component ? [row.component] : row.components || [];
    for (const c of inner) {
      if (c.custom_id === "reason") out.reason = (c.values && c.values[0]) || c.value || "";
      else if (c.custom_id === "solvable") out.solvable = (c.values && c.values[0]) || c.value || "";
      else if (c.custom_id === "note") out.note = (c.value || "").trim();
      else if (c.custom_id === "why") out.why = (c.value || "").trim();
      else if (c.custom_id === "vehicle") out.vehicle = (c.value || "").trim();   // Fleet form
      else if (c.custom_id === "issue") out.issue = (c.values && c.values[0]) || c.value || "";
      else if (c.custom_id === "groundable") out.groundable = (c.values && c.values[0]) || c.value || "";
      else if (c.custom_id === "station") out.station = (c.values && c.values[0]) || c.value || "";
    }
  }
  return out;
}

// ---------------------------------------------------------------- helpers

export function isAllowed(userId, env) {
  const list = (env.ALLOWED_USER_IDS || "").split(",").map((x) => x.trim()).filter(Boolean);
  return list.length === 0 || list.includes(userId);
}

function ephemeral(content) {
  return json({ type: 4, data: { flags: EPHEMERAL, content } });
}
