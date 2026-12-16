#!/usr/bin/env node
/* Pace Check sender, step 3: after the Quo calls of one wave, record what happened and DELETE the wave file.
     node sender/send-record.js <wave-file> <results.json>
   results.json = { "<request_id>": "ok" | "<error text>" }  (NO phone numbers). Unknown outcome -> leave the request out: it stays 'sending' (never retried).
   Prints the PaceTexts write_range (sent / failed; detail = last 4 digits + reason). */
'use strict';
const fs = require('fs'), path = require('path');
const L = require('./lib.js');
const [waveFile, resFile] = process.argv.slice(2);
(async () => {
  const set = L.settings(), w = JSON.parse(fs.readFileSync(waveFile, 'utf8')), res = JSON.parse(fs.readFileSync(resFile, 'utf8')), now = +process.env.PC_NOW || Date.now(), iso = new Date(now).toISOString();
  const dir = L.runDir(w.day), stateFile = path.join(dir, 'pace-sends-' + w.station + '.json'), local = L.readJson(stateFile, { requests: {}, claims: [] }), rows = [];
  w.calls.forEach(c => {
    if (!(c.request_id in res)) return;
    const r = res[c.request_id], ok = r === 'ok' || r === true;
    local.requests[c.request_id] = ok ? 'sent' : 'failed';
    local.claims.forEach(x => { if (x.request_id === c.request_id) { x.status = ok ? 'sent' : 'failed'; if (ok) x.at = now; } });
    rows.push([c.request_id, w.station, w.day, c.route, c.key, ok ? 'sent' : 'failed', iso, JSON.stringify({ last4: c.last4, why: ok ? '' : String(r).slice(0, 120) })]);
  });
  fs.writeFileSync(stateFile, JSON.stringify(local));
  fs.unlinkSync(waveFile);
  const texts = await L.fetchTab(set.paceSheetId, set.paceTextsTab || 'PaceTexts');
  const f = path.join(dir, 'pace-texts-rows-' + now + '.json'); fs.writeFileSync(f, JSON.stringify(rows));
  console.log('RECORDED ' + rows.map(r => r[3] + '=' + r[5]).join(', ') + ' (wave file deleted)');
  console.log('TEXTS ROWS: write_range  : namespace user-Google-sheets, spreadsheetId ' + set.paceSheetId + ', sheet "' + (set.paceTextsTab || 'PaceTexts') + '", cells "A' + (texts.length + 1) + '", values "$file:' + f + '", parseInput false   (append only)');
})().catch(e => { console.error('send-record failed: ' + e.message); process.exit(1); });
