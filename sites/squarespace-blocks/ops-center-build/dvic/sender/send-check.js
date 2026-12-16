#!/usr/bin/env node
/* DVIC text sender, step 1 (the watcher routine runs this every few minutes during DVIC hours).  READ-ONLY on every sheet and on Cortex; it never sends and never writes a sheet itself.
     node sender/send-check.js
   Reads the Requests sheet (Form responses) + RequestStatus / Status / Rows_* of "BRDZ DVIC Data", runs sender/decide.js, resolves each approved driver's PERSONAL phone from today's private
   file, CLAIMS the text locally (state-<day>.json) BEFORE printing anything to send, and writes two private files for the routine:
     rows-<ts>.json   RequestStatus rows to append FIRST (no phone numbers)       -> "SHEET ROWS: <file>"
     wave-<ts>.json   {from, calls:[{request_id,to,content,last4}]} (HAS phones)   -> "SEND WAVE: <file>"   (the routine sends each call through Quo, then runs send-record.js)
   Other output: "PHONES MISSING" (run pipeline/dvic-associates.js, then run this again), "NOTE:" lines, or "NOTHING TO DO". Never prints a phone number or a message body.
   Only type=text requests are handled here; Refresh (type=check) requests are ignored. Exit 0 always except 1 on unreadable sheets (nothing written). */
'use strict';
const fs = require('fs'), path = require('path');
const S = require('./store.js'), P = require('./phones.js'), DEC = require('./decide.js');
const L = S.L;
(async () => {
  if (!S.acquireLock()) { console.log('BUSY: another sender step is running. Nothing done; the next run picks it up.'); return; }
  const now = L.nowMs(), day = S.etDay(now), notes = [], rows = [];
  const state = S.loadState(day);
  // 0. local texts that were claimed but never recorded: after 10 minutes they are reported as failed ("check Quo") and never sent again
  Object.keys(state.texts).forEach(id => {
    const t = state.texts[id];
    if (t.status === 'sending' && (now - t.claimedAt) / 60000 > S.STUCK_MIN) {
      t.status = 'unknown'; t.detail = 'No confirmation from Quo. Check the Operations inbox in Quo before sending again'; t.doneAt = now;
      rows.push(S.statusRow(id, t.station, t.date, 'failed', t.detail, now)); notes.push('STUCK: ' + t.driver + ' (' + t.station + '): no confirmation from Quo; check the Operations inbox before anyone texts again');
    }
  });
  let reqT, stT;
  try { reqT = await L.fetchTab(S.REQ_ID, 'Requests'); stT = await L.fetchTab(S.DATA_ID, 'RequestStatus'); }
  catch (e) { console.log('SHEETS NOT READABLE: ' + S.scrub(e.message, 80) + '. Nothing done.'); S.saveState(state); process.exit(1); }
  if (!reqT.length || reqT[0].map(h => String(h).trim().toLowerCase()).indexOf('request_id') < 0) { console.log('REQUESTS SHEET NOT READABLE (no request_id header). Nothing done.'); S.saveState(state); process.exit(1); }
  const allReqs = S.objects(reqT).filter(r => String(r.type).toLowerCase() === 'text');
  const sheetStatuses = S.objects(stT).map(r => ({ request_id: r.request_id, status: r.status, status_at_iso: r.status_at_iso, detail: r.detail }));
  const done = {}; sheetStatuses.forEach(s => { done[s.request_id] = s.status; });
  const T = { sent: 1, failed: 1, expired: 1, rejected: 1, done: 1, merged: 1 };
  // a local result the sheet never received (a failed append) is re-sent to the sheet; the page and the 2-a-day rule read the sheet
  const have = {}; rows.forEach(r => { have[r[0]] = 1; });
  Object.keys(state.texts).forEach(id => {
    const t = state.texts[id]; if (have[id] || T[done[id]] || t.status === 'sending') return;
    rows.push(S.statusRow(id, t.station, t.date, t.status === 'sent' ? 'sent' : 'failed', t.status === 'sent' ? '' : t.detail, t.doneAt || now)); have[id] = 1;
  });
  const open = allReqs.filter(r => !T[done[r.request_id]] && !state.texts[r.request_id]);
  if (!open.length && !rows.length) { S.saveState(state); console.log('NOTHING TO DO'); return; }

  // 1. the check lists (only now: a run with nothing pending stops after the two reads above)
  const latest = {}, sT = await L.fetchTab(S.DATA_ID, 'Status');
  for (const st of ['DII5', 'DII4']) {
    const rT = await L.fetchTab(S.DATA_ID, 'Rows_' + st);
    const sRows = S.objects(sT).filter(r => String(r.station).toUpperCase() === st);
    latest[st] = { status: sRows[sRows.length - 1] || null, rows: S.objects(rT) };
  }
  // 2. statuses = the sheet's + what this box already did (local claims win, so a failed sheet write can never cause a double send)
  const statuses = sheetStatuses.slice();
  Object.keys(state.texts).forEach(id => {
    const t = state.texts[id], at = new Date(t.doneAt || t.claimedAt).toISOString();
    if (t.status === 'sending') statuses.push({ request_id: id, status: 'sending', status_at_iso: new Date(t.claimedAt).toISOString(), detail: '' });
    else if (t.status === 'sent' || t.status === 'unknown') statuses.push({ request_id: id, status: 'sent', status_at_iso: at, detail: '' });   // 'unknown' might have gone out: counts toward the limits
    else if (t.status === 'failed') statuses.push({ request_id: id, status: 'failed', status_at_iso: at, detail: t.detail || '' });
  });
  const out = DEC.decide({ now, requests: allReqs, statuses, latest });
  const byId = {}; allReqs.forEach(r => { byId[r.request_id] = r; });
  const file = P.load(day), ids = P.loadIds(day), calls = [];
  let missing = false;
  out.actions.forEach(a => {
    const r = byId[a.request_id] || {}, station = String(r.station || a.station || '').toUpperCase(), date = a.date || DEC.today(station, now) || day;
    if (a.action === 'received') rows.push(S.statusRow(a.request_id, station, date, 'received', '', now));
    else if (a.action === 'reject') rows.push(S.statusRow(a.request_id, station, date, 'rejected', a.detail, now));
    else if (a.action === 'expire') rows.push(S.statusRow(a.request_id, station, date, 'expired', a.detail, now));
    else if (a.action === 'fail-stuck') rows.push(S.statusRow(a.request_id, station, date, 'failed', a.detail, now));
    else if (a.action === 'send') {
      if (state.texts[a.request_id]) return;                                   // already claimed here: never again
      if (!file) { missing = true; return; }                                   // no private phone file today: leave the request pending (it is claimed only when it can actually go)
      const res = P.resolve(file, a.driverName, { ids });
      if (res.notFound && !P.isComplete(file)) { missing = true; return; }       // the list may be incomplete (not both stations read): leave the request pending, re-read the list, then try again
      const rec = { station, date, driver: a.driverName, route: a.routeCode, sweeper: !!a.sweeper, vin4: a.vin4, seconds: a.seconds, requestedBy: a.requestedBy, claimedAt: now, reported: false };
      if (!res.ok) {
        rec.status = 'failed'; rec.detail = res.why; rec.doneAt = now; state.texts[a.request_id] = rec;
        rows.push(S.statusRow(a.request_id, station, date, 'failed', res.why, now)); notes.push('NO PHONE: ' + a.driverName + ' (' + station + '): ' + res.why); return;
      }
      rec.status = 'sending'; rec.last4 = res.last4; state.texts[a.request_id] = rec;
      rows.push(S.statusRow(a.request_id, station, date, 'sending', '', now));
      calls.push({ request_id: a.request_id, to: res.to, content: a.message, last4: res.last4, driver: a.driverName });
    }
  });
  S.saveState(state);                                                          // the claims are on disk before the routine can send anything
  let any = false;
  if (rows.length) { const f = S.writeJson('rows-' + now + '.json', rows); console.log('SHEET ROWS: ' + f + ' (' + rows.length + ' RequestStatus row(s): append these FIRST)'); any = true; }
  if (calls.length) { const f = S.writeJson('wave-' + now + '.json', { from: S.QUO.from, inboxId: S.QUO.inboxId, day, calls }); console.log('SEND WAVE: ' + f + ' (' + calls.length + ' text(s) from Quo ' + S.QUO.name + '; TRANSIENT, holds phone numbers: never print it)'); any = true; }
  if (missing) { console.log('PHONES MISSING: no complete private personal-phone file (both stations) for ' + day + '. Run: node ' + path.join(__dirname, '..', 'pipeline', 'dvic-associates.js') + '   then run send-check.js again'); any = true; }
  notes.forEach(n => console.log('NOTE: ' + n));
  if (!any && !notes.length) console.log('NOTHING TO DO');
})().catch(e => { console.error('send-check failed: ' + S.scrub(e.message, 120)); process.exit(1); });
