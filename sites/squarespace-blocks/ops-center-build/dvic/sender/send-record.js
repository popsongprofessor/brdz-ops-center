#!/usr/bin/env node
/* DVIC text sender, step 2: record what the routine's Quo calls did.   node sender/send-record.js <wave file> <results file>
   results file = { "<request_id>": "ok" | "error: <raw error text>" }  (written by the routine's send cell; classified here: declined / refused / unknown)
     ok        -> sent       (state + a RequestStatus 'sent' row)
     refused / declined -> failed (a clear refusal: nothing was sent; the dispatcher may press Text again)
     unknown / missing -> left as 'sending' (never re-sent; after 10 minutes send-check.js reports it as failed "check Quo")
   Prints "SHEET ROWS: <file>" to append, then deletes the wave file (it holds phone numbers). Never prints a phone number. */
'use strict';
const fs = require('fs');
const S = require('./store.js'), L = S.L, W = require('./wave-sender.js');
const [waveF, resF] = process.argv.slice(2);
try {
  if (!S.acquireLock()) { console.log('RECORD FAILED: another sender step is running; run this again in a minute'); process.exit(1); }
  const wave = JSON.parse(fs.readFileSync(waveF, 'utf8')), res = JSON.parse(fs.readFileSync(resF, 'utf8')), now = L.nowMs(), state = S.loadState(wave.day), rows = [], sum = { sent: 0, failed: 0, unknown: 0 };
  wave.calls.forEach(c => {
    const t = state.texts[c.request_id]; if (!t) return;
    const raw = String(res[c.request_id] === undefined ? 'unknown' : res[c.request_id]);
    const v = raw === 'ok' || raw === 'unknown' ? raw : (/^error/i.test(raw) ? W.classifyError(raw.replace(/^error:?\s*/i, '')) : W.classifyError(raw));   // the cell stores 'ok' | 'error: <text>'; the classification lives here
    if (t.status !== 'sending') return;                                         // only a claimed, unrecorded text can change
    if (v === 'ok') { t.status = 'sent'; t.doneAt = now; rows.push(S.statusRow(c.request_id, t.station, t.date, 'sent', '', now)); sum.sent++; }
    else if (/^(refused|declined)/i.test(v)) { t.status = 'failed'; t.doneAt = now; t.detail = /^declined/i.test(v) ? 'The send was not approved' : 'Quo refused it: ' + S.scrub(v.replace(/^refused:?\s*/i, ''), 90); rows.push(S.statusRow(c.request_id, t.station, t.date, 'failed', t.detail, now)); sum.failed++; }
    else sum.unknown++;                                                          // unknown outcome: stays 'sending'
  });
  S.saveState(state);
  if (rows.length) console.log('SHEET ROWS: ' + S.writeJson('rows-rec-' + now + '.json', rows) + ' (' + rows.length + ' RequestStatus row(s) to append)');
  console.log('RECORDED: ' + sum.sent + ' sent, ' + sum.failed + ' failed' + (sum.unknown ? ', ' + sum.unknown + ' unknown (left as sending, never resent; check the Operations inbox in Quo)' : ''));
  try { fs.unlinkSync(waveF); } catch (e) {}
} catch (e) { console.log('RECORD FAILED: ' + S.scrub(e.message, 100)); process.exit(1); }
