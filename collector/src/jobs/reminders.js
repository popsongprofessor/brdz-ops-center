'use strict';
// Driver Reminders compile (Grok/Lucy "Driver Reminders compile DII5/DII4", 10:30 AM local). Read only.
// Cortex: the Late RTS route opener (capture-onroad.js) walks every CX route's detail view; Grok's capture-sniffer.js, injected
// first, keeps the flagged stops (customer-return pickups, first-leg / deliver-to-hub). CDF: today's "poor delivery
// experiences" posts in the station's Slack channel (read-only; DII5 only, as Grok). Compiled with Grok's core.js into the
// "Reminders" row of BRDZ Late RTS Data that the Driver Reminders page and the Love Letter read.
// Texting stays in PRACTICE mode: no phones are read and nothing is sent. Transporter ids are dropped before writing.
const fs = require('fs'), path = require('path');
const { STATIONS, SHEETS, env } = require('../config');
const { parts } = require('../time');
const LR = require('./late-rts');
const { Slack } = require('../slack');
const DIR = path.join(__dirname, '..', '..', '..', 'tools', 'driver-reminders');
const C = require(path.join(DIR, 'src', 'core.js'));
const SNIFFER = fs.readFileSync(path.join(DIR, 'pipeline', 'capture-sniffer.js'), 'utf8');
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

async function run({ browser, sink, station: st, log = () => {}, now = Date.now(), origin, slack }) {
  const day = parts(now, STATIONS[st].tz).date;
  const r = await LR.capture(browser, st, { mode: 'live', budgetMs: 12 * 60000, prepend: 'window.__lrNoDownload = true;\n' + SNIFFER, exportExpr: 'window.__prExport ? window.__prExport() : null', log, origin });
  if (!r.ok || !r.extra) { const why = r.ok ? 'reminder sniffer read nothing' : (LR.REASONS[r.reason] || r.reason); log(`reminders ${st}: not compiled: ${why}`); return { error: why, signIn: r.reason === 'SIGNIN' }; }
  const capture = Object.assign({ capturedAt: Date.now() }, r.extra);
  const cx = (capture.routes || []).filter(x => /^CX/i.test(x.code)), missing = cx.filter(x => !x.stops).map(x => x.code);
  let cdfRes = { source: CDF[st] ? CDF[st].name : null, cdf: null }, cdfErr = null;
  try { cdfRes = await readCdf(slack || new Slack({ token: env('SLACK_BOT_TOKEN') }), st, day, now); } catch (e) { cdfErr = e.message; }
  const snap = C.compile({ station: st, date: day, now: Date.now(), capture, cdf: cdfRes.cdf || { rows: [], posts: 0 }, cdfSource: cdfErr ? null : cdfRes.source, cdfCheckedAt: Date.now(), phones: {},
    settings: { mode: 'practice', includeStore: false } });
  if (missing.length) snap.notes.unshift('Cortex details missing for ' + missing.length + ' route(s): ' + missing.join(', ') + '.');
  if (cdfErr) snap.notes.unshift('CDF posts not read from Slack (' + cdfErr + ').');
  snap.notes.unshift('Texting is off while Driver Reminders moves to the new collector: personal phones are not read.');
  snap.entries.forEach(e => { delete e.tid; });
  await sink.write(SHEETS.lateRts, [{ op: 'upsertRow', tab: 'Reminders', keyCols: [0, 1], keys: [st, day], row: packRow(snap) }], `reminders-${st}`);
  const k = kind => snap.entries.reduce((n, e) => n + e.reasons.filter(x => x.kind === kind).length, 0);
  log(`reminders ${st}: ${snap.entries.length} driver(s): ${k('pickup')} pickups, ${k('hub')} first-leg/hub, ${k('cdf')} CDF (${snap.sources.cdf.status}); ${cx.length} CX routes, ${missing.length} without details`);
  return { row: true, entries: snap.entries.length };
}
module.exports = { run, packRow, msgText, readCdf, CDF };
