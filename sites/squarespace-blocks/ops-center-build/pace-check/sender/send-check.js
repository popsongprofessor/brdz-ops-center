#!/usr/bin/env node
/* Pace Check sender, step 1 (box routine, every 5 min): find new "Send texts" presses and plan them. NEVER sends anything.
     node sender/send-check.js [DII5,DII4]
   Reads (gviz, read-only): the Requests tab of "BRDZ Late RTS Requests" (rows type=pctext, written by the page through the existing Late RTS Form;
   columns status = message, rescuer = driver key, mode = phone type) and the PaceTexts tab;
   today's local pace data (runs/<date>/pace-check-<ST>.json) and the private phone files (see config/settings.json phoneSources).
   Output lines:
     TEXTS ROWS: write_range ...   append these PaceTexts rows (statuses; detail holds the last 4 digits only, never a number)
     PACE QUO WAVE: <file>         LIVE mode only: private 0600 file with the texts (holds phone numbers: never print, copy or log it).
                                   Send each call with user-Quo send-message {from: +16163334085, to, content}, then run send-record.js.
     NOTHING TO DO
   2-hour guard: a driver (station + transporter id, else route) gets at most one Pace Check text per 120 min, counting PaceTexts rows
   AND this box's own claims, so a re-run or a double press never texts twice. */
'use strict';
const fs = require('fs'), path = require('path');
const L = require('./lib.js'), S = L.S;
const sts = (process.argv[2] || 'DII5,DII4').split(',');
(async () => {
  const set = L.settings(), now = +process.env.PC_NOW || Date.now(), iso = new Date(now).toISOString(), outRows = [], waves = [];
  if (!set.reqSheetId) { console.log('NOT CONNECTED: config/settings.json has no reqSheetId (the Pace Check Form responses sheet). Nothing to do.'); return; }
  const [reqRaw, textsRaw] = await Promise.all([L.fetchTab(set.reqSheetId, set.reqTab || 'Requests'), L.fetchTab(set.paceSheetId, set.paceTextsTab || 'PaceTexts')]);
  if (!textsRaw.length || String(textsRaw[0][0]).trim().toLowerCase() !== 'request_id') { console.log('PACETEXTS TAB MISSING: create tab "' + (set.paceTextsTab || 'PaceTexts') + '" in ' + set.paceSheetId + ' with header ' + L.TEXTS_HEAD.join(',')); process.exit(4); }
  const reqs = L.objects(reqRaw).map(r => L.mapReq(r, set)), texts = L.objects(textsRaw), handled = {}; texts.forEach(r => { if (r.request_id) handled[r.request_id] = 1; });
  for (const st of sts) {
    if (!S.STATIONS[st]) continue;
    const day = L.today(st, now), dir = L.runDir(day), stateFile = path.join(dir, 'pace-sends-' + st + '.json');
    const local = L.readJson(stateFile, { requests: {}, claims: [] });
    const mine = reqs.filter(r => String(r.type).toLowerCase() === 'pctext' && String(r.station).toUpperCase() === st && r.request_id && !handled[r.request_id] && !local.requests[r.request_id])
      .map(r => Object.assign(r, { ms: +r.client_epoch > 1e11 ? +r.client_epoch : Date.parse(r.timestamp) })).filter(r => isFinite(r.ms) && L.today(st, r.ms) === day).sort((a, b) => a.ms - b.ms);
    if (!mine.length) continue;
    const data = L.readJson(path.join(dir, 'pace-check-' + st + '.json'), null);
    const phones = L.loadPhones(set, st, day, now);
    const log = S.logFromRows(texts.filter(r => r.station === st), day).concat(local.claims);
    const calls = [];
    for (const r of mine) {
      const plan = S.planSend({ request_id: r.request_id, station: st, route_code: r.route_code, driver_key: r.driver_key, phone_type: r.phone_type, message: r.message, ms: r.ms },
        { data, log, phones, mode: set.mode, now });
      local.requests[r.request_id] = plan.status;
      const code = String(r.route_code || '').trim().toUpperCase();
      outRows.push([r.request_id, st, day, code, r.driver_key || '', plan.status, iso, JSON.stringify({ last4: plan.last4 || '', phone_type: r.phone_type || '', why: plan.why || '', by: r.requested_by || '' })]);
      if (plan.status === 'sending' || plan.status === 'practice') { const c = { key: plan.key, route: code, status: plan.status === 'sending' ? 'sending' : 'practice', at: now, request_id: r.request_id }; local.claims.push(c); log.push(c); }
      if (plan.status === 'practice') fs.appendFileSync(path.join(dir, 'practice-texts-' + st + '.txt'), '--- ' + code + ' (' + (r.phone_type || '') + ' ***-' + plan.last4 + ') ' + iso + '\n' + plan.message + '\n');
      if (plan.call) calls.push(Object.assign({ request_id: r.request_id, key: plan.key, last4: plan.last4 }, plan.call));
      console.log('REQUEST ' + r.request_id + ' ' + st + ' ' + code + ': ' + plan.status + (plan.why ? ' (' + plan.why + ')' : ''));
    }
    fs.writeFileSync(stateFile, JSON.stringify(local));
    if (calls.length) {
      const f = L.writePrivate(set, 'pace-wave-' + st + '-' + now + '.json', { station: st, day, from: set.from.number, inboxId: set.from.inboxId, createdAt: now, calls });
      waves.push({ f, list: calls.map(c => c.route + ' ***-' + c.last4) });
    }
  }
  if (outRows.length) {
    const f = path.join(L.runDir(L.today('DII5', now)), 'pace-texts-rows-' + now + '.json'); fs.writeFileSync(f, JSON.stringify(outRows));
    console.log('TEXTS ROWS: write_range  : namespace user-Google-sheets, spreadsheetId ' + set.paceSheetId + ', sheet "' + (set.paceTextsTab || 'PaceTexts') + '", cells "A' + (textsRaw.length + 1) + '", values "$file:' + f + '", parseInput false   (' + outRows.length + ' row(s), append only)');
  }
  waves.forEach(w => console.log('PACE QUO WAVE: ' + w.f + '  (' + w.list.length + ' text(s): ' + w.list.join(', ') + ')'));
  if (!outRows.length) console.log('NOTHING TO DO');
})().catch(e => { console.error('send-check failed: ' + e.message); process.exit(1); });
