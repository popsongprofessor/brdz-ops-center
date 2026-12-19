'use strict';
// Driver Reminders compile (Grok/Lucy "Driver Reminders compile DII5/DII4", 10:30 AM local). Read only.
// Cortex: the Late RTS route opener (capture-onroad.js) walks every CX route's detail view; Grok's capture-sniffer.js, injected
// first, keeps the flagged stops (customer-return pickups, first-leg / deliver-to-hub). CDF: today's "poor delivery
// experiences" posts in the station's Slack channel (read-only; DII5 only, as Grok). Compiled with Grok's core.js into the
// "Reminders" row of BRDZ Late RTS Data that the Driver Reminders page and the Love Letter read.
// Phones: today's personal phones from Cortex Associates (the DVIC phone list, kept only in DATA_DIR/dvic-private); only the last
// 4 digits go on the sheet (Grok did the same) so the page can show who has a phone. The full compile (with transporter ids) is
// kept in DATA_DIR/reminders for the sender (src/reminder-texts.js); transporter ids are dropped before writing.
// Texting mode: practice unless REMINDER_TEXTS=live (Clifford's OK).
const fs = require('fs'), path = require('path');
const { STATIONS, SHEETS, env } = require('../config');
const { parts } = require('../time');
const LR = require('./late-rts');
const { Slack } = require('../slack');
const DIR = path.join(__dirname, '..', '..', '..', 'tools', 'driver-reminders');
const C = require(path.join(DIR, 'src', 'core.js'));
const SNIFFER = fs.readFileSync(path.join(DIR, 'pipeline', 'capture-sniffer.js'), 'utf8');
const DT = require('../dvic-texts');
const CHUNK = 45000, JSON_COLS = 4;
// High-risk CDF posts land in the DII5 Amazon channel (Grok: settings.cdfSources; DII4 had none).
const CDF = { DII5: { channel: 'C0AF27EULAY', name: '#dii5-brdz', risks: ['high'] }, DII4: null };

function packRow(snap) {
  const j = JSON.stringify(snap), p = []; for (let i = 0; i < j.length; i += CHUNK) p.push(j.slice(i, i + CHUNK));
  if (p.length > JSON_COLS) throw new Error('reminders snapshot too large (' + j.length + ' chars)');
  while (p.length < JSON_COLS) p.push('');
  return [snap.station, snap.date, String(snap.compiledAt), snap.status, String(p.filter(Boolean).length)].concat(p);
}
// Slack message -> all of its text (webhook posts put it in attachments / blocks)
function msgText(m) {
  const t = [m.text || ''];
  const walk = o => { if (!o || typeof o !== 'object') return; if (typeof o.text === 'string') t.push(o.text); else if (o.text && typeof o.text.text === 'string') t.push(o.text.text);
    for (const k of ['attachments', 'blocks', 'fields', 'elements']) (o[k] || []).forEach(walk); };
  (m.attachments || []).forEach(walk); (m.blocks || []).forEach(walk);
  return [...new Set(t.filter(Boolean))].join('\n');
}
async function readCdf(slack, st, day, now) {
  const src = CDF[st]; if (!src) return { source: null, cdf: { rows: [], posts: 0, latestPostAt: null } };
  const p = parts(now, STATIONS[st].tz), since = now - (p.mins * 60 + 60) * 60000;
  const msgs = [];
  let cursor = '';
  for (let page = 0; page < 5; page++) {
    const j = await slack.call('conversations.history', Object.assign({ channel: src.channel, oldest: String(since / 1000), limit: '200' }, cursor ? { cursor } : {}));
    for (const m of j.messages || []) msgs.push({ ts: Number(m.ts), author: m.username || m.user || '', botId: m.bot_id || '', text: msgText(m) });
    cursor = j.response_metadata && j.response_metadata.next_cursor; if (!cursor) break;
  }
  return { source: src.name, cdf: C.cdfForDay(msgs, st, day, src.risks) };
}

function localDir(dataDir) { const d = path.join(dataDir, 'reminders'); fs.mkdirSync(d, { recursive: true, mode: 0o700 }); return d; }
const localFile = (dataDir, st, day) => path.join(localDir(dataDir), `compile-${st}-${day}.json`);
const readJson = (f, d) => { try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch (e) { return d; } };
function loadLocal(dataDir, st, day) { return dataDir ? readJson(localFile(dataDir, st, day), null) : null; }
// today's personal phones by transporter id (ET day, same file the DVIC and pace texts use)
function phonesByTid(dataDir, now) {
  if (!dataDir) return null;
  const day = parts(now, 'America/New_York').date, f = readJson(path.join(dataDir, 'dvic-private', 'personal-phones-' + day + '.json'), null);
  if (!f) return null; const by = {}; (f.associates || []).forEach(a => { if (a.tid && a.phone) by[a.tid] = a.phone; }); return by;
}
const textMode = () => env('REMINDER_TEXTS') === 'live' ? 'live' : 'practice';

// compile + write the Reminders row; keeps the full compile locally (0600) for the sender
async function publish({ sink, dataDir, st, day, capture, cdfRes, cdfErr, now, log }) {
  const phones = phonesByTid(dataDir, now);
  const snap = C.compile({ station: st, date: day, now: Date.now(), capture, cdf: cdfRes.cdf || { rows: [], posts: 0 }, cdfSource: cdfErr ? null : cdfRes.source, cdfCheckedAt: Date.now(), phones: phones || {},
    settings: { mode: textMode(), includeStore: false } });
  const missing = (capture.routes || []).filter(x => /^CX/i.test(x.code) && !x.stops).map(x => x.code);
  if (missing.length) snap.notes.unshift('Cortex details missing for ' + missing.length + ' route(s): ' + missing.join(', ') + '.');
  if (cdfErr) snap.notes.unshift('CDF posts not read from Slack (' + cdfErr + ').');
  if (!phones) snap.notes.unshift('Today\'s personal phone list from Cortex Associates was not read yet; re-check CDF later to pick up phones.');
  if (dataDir) fs.writeFileSync(localFile(dataDir, st, day), JSON.stringify({ snap, capture }), { mode: 0o600 });
  const pub = JSON.parse(JSON.stringify(snap)); pub.entries.forEach(e => { delete e.tid; });
  await sink.write(SHEETS.lateRts, [{ op: 'upsertRow', tab: 'Reminders', keyCols: [0, 1], keys: [st, day], row: packRow(pub) }], `reminders-${st}`);
  return { snap, missing };
}

async function run({ browser, sink, station: st, log = () => {}, now = Date.now(), origin, slack, dataDir }) {
  const day = parts(now, STATIONS[st].tz).date;
  const r = await LR.capture(browser, st, { mode: 'live', budgetMs: 12 * 60000, prepend: 'window.__lrNoDownload = true;\n' + SNIFFER, exportExpr: 'window.__prExport ? window.__prExport() : null', log, origin });
  if (!r.ok || !r.extra) { const why = r.ok ? 'reminder sniffer read nothing' : (LR.REASONS[r.reason] || r.reason); log(`reminders ${st}: not compiled: ${why}`); return { error: why, signIn: r.reason === 'SIGNIN' }; }
  const capture = Object.assign({ capturedAt: Date.now() }, r.extra);
  const cx = (capture.routes || []).filter(x => /^CX/i.test(x.code));
  if (dataDir && !phonesByTid(dataDir, now)) { try { await DT.readPhones({ browser, log, dataDir, now, origin }); } catch (e) { log('reminders: phone list not read: ' + e.message); } }
  let cdfRes = { source: CDF[st] ? CDF[st].name : null, cdf: null }, cdfErr = null;
  try { cdfRes = await readCdf(slack || new Slack({ token: env('SLACK_BOT_TOKEN') }), st, day, now); } catch (e) { cdfErr = e.message; }
  const { snap, missing } = await publish({ sink, dataDir, st, day, capture, cdfRes, cdfErr, now, log });
  const k = kind => snap.entries.reduce((n, e) => n + e.reasons.filter(x => x.kind === kind).length, 0);
  log(`reminders ${st}: ${snap.entries.length} driver(s): ${k('pickup')} pickups, ${k('hub')} first-leg/hub, ${k('cdf')} CDF (${snap.sources.cdf.status}); ${cx.length} CX routes, ${missing.length} without details; phones ${snap.sources.phones.onFile}/${snap.sources.phones.needed}; ${snap.mode}`);
  return { row: true, entries: snap.entries.length };
}
// "Re-check CDF" on the page: re-read Slack and recompile from this morning's Cortex capture (no browser)
async function recheck({ sink, station: st, log = () => {}, now = Date.now(), slack, dataDir }) {
  const day = parts(now, STATIONS[st].tz).date, L = loadLocal(dataDir, st, day);
  if (!L || !L.capture) { log(`reminders ${st}: re-check skipped: today's list is not compiled yet`); return { error: 'not compiled yet' }; }
  let cdfRes = { source: CDF[st] ? CDF[st].name : null, cdf: null }, cdfErr = null;
  try { cdfRes = await readCdf(slack || new Slack({ token: env('SLACK_BOT_TOKEN') }), st, day, now); } catch (e) { cdfErr = e.message; }
  const { snap } = await publish({ sink, dataDir, st, day, capture: L.capture, cdfRes, cdfErr, now, log });
  log(`reminders ${st}: CDF re-check: ${snap.sources.cdf.status}, ${snap.sources.cdf.posts} post(s), ${snap.entries.length} driver(s)`);
  return { row: true };
}
module.exports = { run, recheck, packRow, msgText, readCdf, loadLocal, phonesByTid, CDF };
