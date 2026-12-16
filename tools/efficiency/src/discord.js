/* Thin wrapper around the BRDZ Robot bot-API CLI (/workspace/brdz-discord-bot/discord-cli.mjs). The CLI reads its own token; this module never touches it.
   Used to (a) verify that a post really exists before it is recorded as posted, (b) re-check recorded posts (deleted later?), (c) let the watchdog post leaderboards.
   Tests point EFF_DISCORD_CLI at test/fixtures/fake-discord-cli.js. Never throws: every call returns { ok, ... , error }. */
'use strict';
const cp = require('child_process');
const E = require('./efficiency.js');

const CLI = () => process.env.EFF_DISCORD_CLI || '/workspace/brdz-discord-bot/discord-cli.mjs';
const CHANNELS = { DII5: '1338554116175167592', DII4: '1532467811341828309' };   // #efficiency-aka-daily-progress (the only channels this tool may post in)
const TIMEOUT_MS = 45000;

function cli(args, timeout) {
  const r = cp.spawnSync(process.execPath, [CLI()].concat(args), { encoding: 'utf8', timeout: timeout || TIMEOUT_MS, env: process.env, maxBuffer: 16 * 1024 * 1024 });
  if (r.error) return { ok: false, code: null, out: '', err: String(r.error.message || r.error) };
  return { ok: r.status === 0, code: r.status, out: r.stdout || '', err: (r.stderr || '').trim() };
}
const dec = id => (BigInt(id) - 1n).toString();

/** Recent messages (oldest -> newest). { ok, messages } or { ok:false, error }. */
function readRecent(station, limit) {
  const r = cli(['read', CHANNELS[station], '--limit', String(limit || 50), '--json']);
  if (!r.ok) return { ok: false, error: (r.err || 'read failed').slice(0, 200) };
  try { return { ok: true, messages: JSON.parse(r.out).messages || [] }; } catch (e) { return { ok: false, error: 'unreadable read output' }; }
}
/** Does message <id> still exist in the station's channel? { ok, exists } (ok:false = could not tell). */
function messageExists(station, id) {
  const r = cli(['read', CHANNELS[station], '--after', dec(id), '--limit', '100', '--json']);
  if (!r.ok) return { ok: false, error: (r.err || 'read failed').slice(0, 200) };
  try { const ms = JSON.parse(r.out).messages || []; return { ok: true, exists: ms.some(m => String(m.id) === String(id)) }; } catch (e) { return { ok: false, error: 'unreadable read output' }; }
}
/** Post a text file as BRDZ Robot. { ok, id } or { ok:false, error, permission }. */
function postFile(station, file) {
  const r = cli(['post', CHANNELS[station], '--text-file', file, '--json']);
  if (!r.ok) { const e = (r.err || r.out || 'post failed').slice(0, 300); return { ok: false, error: e, permission: /\b403\b|Missing Access|Missing Permissions|50013|50001/i.test(e) }; }
  try { const d = JSON.parse(r.out); if (d && d.id) return { ok: true, id: String(d.id) }; } catch (e) {}
  return { ok: false, error: 'post returned no message id' };
}

const firstLine = text => String(text || '').split('\n').find(l => /\S/.test(l) && !/^```/.test(l)) || '';
/** What each recorded post looks like in the channel (used to find it when no message id is known). Messages must be from the station's local day. */
const MARKERS = {
  optIn: (st, text) => /React to this post with a red heart/i.test(text || ''),
  routePlan: (st, text) => new RegExp(st + ' Route Plan', 'i').test(text || ''),
  leaderboard: (st, text, first) => !!first && String(text || '').split('\n')[0].trim() === first.trim()
};
function dayStartMs(station, nowMs) { const tz = E.STATIONS[station].tz; return E.wallMs(E.localDate(nowMs, tz), '00:00', tz); }
/** Is this recorded post still in the channel? what = optIn | routePlan | leaderboard. rec = the state record ({messageId?}). opts: { nowMs, first (leaderboard first line) }.
    Returns { status: 'present' | 'missing' | 'unknown', id?, note }. */
function verifyPost(station, what, rec, opts) {
  opts = opts || {}; const nowMs = opts.nowMs || Date.now();
  if (rec && rec.messageId) {
    const r = messageExists(station, rec.messageId);
    if (!r.ok) return { status: 'unknown', note: 'Discord check failed: ' + r.error };
    return r.exists ? { status: 'present', id: String(rec.messageId), note: 'message ' + rec.messageId + ' exists' } : { status: 'missing', id: String(rec.messageId), note: 'message ' + rec.messageId + ' is not in the channel (deleted?)' };
  }
  const r = readRecent(station, what === 'routePlan' ? 80 : 40);
  if (!r.ok) return { status: 'unknown', note: 'Discord check failed: ' + r.error };
  const start = dayStartMs(station, nowMs), mk = MARKERS[what];
  const hit = r.messages.filter(m => Date.parse(m.timestamp) >= start && mk(station, m.content, opts.first));
  if (hit.length) return { status: 'present', id: hit[hit.length - 1].id, note: 'found ' + what + ' message ' + hit[hit.length - 1].id };
  return { status: 'missing', note: 'no ' + what + ' message from today found in the last ' + r.messages.length + ' messages' };
}

module.exports = { CHANNELS, cli, readRecent, messageExists, postFile, verifyPost, firstLine, dayStartMs };
