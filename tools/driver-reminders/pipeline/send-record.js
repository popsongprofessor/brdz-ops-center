#!/usr/bin/env node
/* Sender, step 3: after the Quo calls of one wave, record what happened and delete the wave file.
     node pipeline/send-record.js <wave-file> <results.json>
   results.json = { "CX300": "ok", "CX301": "error text" }  (route -> "ok" or the error; NO phone numbers)
   Prints the ReminderSends write_range (status sent / failed, detail = last 4 digits + reason keys). */
'use strict';
const fs = require('fs'), path = require('path');
const L = require('./lib.js'), C = L.C;
const [waveFile, resFile] = process.argv.slice(2);
(async () => {
  const S = L.settings(), w = JSON.parse(fs.readFileSync(waveFile, 'utf8')), res = JSON.parse(fs.readFileSync(resFile, 'utf8')), now = Date.now(), iso = new Date(now).toISOString();
  const dir = L.runDir(w.day), logFile = path.join(dir, 'sends-' + w.station + '.json'), local = L.readJson(logFile, { requests: {}, routes: {} }), rows = [];
  w.calls.forEach(c => {
    const r = res[c.route], ok = r === 'ok' || r === true;
    const o = local.routes[c.route] || (local.routes[c.route] = { keys: [] });
    if (ok) { o.status = 'sent'; c.keys.forEach(k => { if (o.keys.indexOf(k) < 0) o.keys.push(k); }); }
    else { o.status = 'failed'; o.keys = o.keys.filter(k => c.keys.indexOf(k) < 0); }
    o.at = now;
    rows.push([w.request_id, w.station, w.day, c.route, ok ? 'sent' : 'failed', iso, JSON.stringify({ last4: c.last4, keys: ok ? c.keys : [], why: ok ? '' : String(r == null ? 'no result recorded' : r).slice(0, 120) })]);
  });
  fs.writeFileSync(logFile, JSON.stringify(local));
  fs.unlinkSync(waveFile);
  const sends = await L.fetchTab(S.dataSheetId, 'ReminderSends');
  const f = path.join(dir, 'sends-rows-' + now + '.json'); fs.writeFileSync(f, JSON.stringify(rows));
  console.log('RECORDED ' + w.request_id + ': ' + rows.map(r => r[3] + '=' + r[4]).join(', ') + ' (wave file deleted)');
  console.log('SENDS ROWS: write_range  : namespace user-Google-sheets, spreadsheetId ' + S.dataSheetId + ', sheet "ReminderSends", cells "A' + (sends.length + 1) + '", values "$file:' + f + '", parseInput false   (append only)');
})().catch(e => { console.error('send-record failed: ' + e.message); process.exit(1); });
