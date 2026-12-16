#!/usr/bin/env node
/* Sender, step 1 (every poll and on the webhook): find new "Text selected" presses and plan them. NEVER sends anything.
     node pipeline/send-check.js [DII5,DII4]
   Reads (gviz, read-only): Requests tab of the Late RTS Requests sheet (rows type=remind / remind-refresh, written by the page through the Late RTS Form)
   and the ReminderSends tab. Uses runs/<date>/reminders-<ST>.json (the local compile) and the private phones file.
   Output lines (act on each):
     SENDS ROWS: write_range ...           append these ReminderSends rows (statuses; detail holds last 4 digits only)
     REMIND QUO WAVE: <file>               LIVE mode only: private file with the texts to send (holds phone numbers: never print or copy it)
     CDF RECHECK: <ST> <reason>            re-read the CDF Slack channel, then slack-cdf.js + compile.js + write the Reminders row
     NOTHING TO DO                         stop quietly */
'use strict';
const fs = require('fs'), path = require('path');
const L = require('./lib.js'), C = L.C;
const sts = (process.argv[2] || 'DII5,DII4').split(',');
(async () => {
  const S = L.settings(), now = +process.env.PR_NOW || Date.now(), outRows = [], waves = [], rechecks = [];
  const [req, sends] = await Promise.all([L.fetchTab(S.reqSheetId, 'Requests'), L.fetchTab(S.dataSheetId, 'ReminderSends')]);
  if (!sends.length || sends[0][0] !== 'request_id') { console.log('REMINDERSENDS TAB MISSING: create tab "ReminderSends" in ' + S.dataSheetId + ' with header ' + L.SENDS_HEAD.join(',')); process.exit(4); }
  const reqs = L.objects(req), sendObjs = L.objects(sends), handled = {}; sendObjs.forEach(r => { if (r.request_id) handled[r.request_id] = 1; });
  for (const st of sts) {
    if (!C.STATIONS[st]) continue;
    const day = L.today(st, now), dir = L.runDir(day), logFile = path.join(dir, 'sends-' + st + '.json');
    const local = L.readJson(logFile, { requests: {}, routes: {} });
    const mine = reqs.filter(r => String(r.station).toUpperCase() === st && /^remind/i.test(r.type) && r.request_id && !handled[r.request_id] && !local.requests[r.request_id])
      .map(r => Object.assign(r, { ms: +r.client_epoch > 1e11 ? +r.client_epoch : Date.parse(r.timestamp) })).filter(r => isFinite(r.ms) && C.dayIn(r.ms, C.STATIONS[st].tz) === day)
      .sort((x, y) => x.ms - y.ms);
    const snap = L.readJson(path.join(dir, 'reminders-' + st + '.json'), null);
    const refresh = mine.filter(r => String(r.type).toLowerCase() === 'remind-refresh');
    refresh.forEach(r => { local.requests[r.request_id] = 'refresh'; outRows.push([r.request_id, st, day, '', 'recheck', new Date(now).toISOString(), JSON.stringify({ why: 'CDF re-check requested' })]); });
    if (refresh.length) rechecks.push(st + ' requested on the page');
    else if (snap && S.cdfSources[st] && snap.sources.cdf.status === 'no-post-yet' && S.cdfAutoRecheck) {
      const last = snap.sources.cdf.checkedAt || snap.compiledAt;
      const loc = new Intl.DateTimeFormat('en-GB', { timeZone: C.STATIONS[st].tz, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(new Date(now));
      if (now - last >= S.cdfAutoRecheck.everyMin * 60000 && loc < S.cdfAutoRecheck.untilLocal) rechecks.push(st + ' no CDF post yet (last checked ' + C.clock(last, C.STATIONS[st].tz) + ')');
    }
    const texts = mine.filter(r => String(r.type).toLowerCase() === 'remind');
    if (!texts.length) { fs.writeFileSync(logFile, JSON.stringify(local)); continue; }
    const phones = (L.readJson(path.join(L.PRIVATE, 'phones-' + st + '-' + day + '.json'), { byTid: {} }).byTid) || {};
    for (const r of texts) {
      local.requests[r.request_id] = 'planned';
      const iso = new Date(now).toISOString(), routes = String(r.route_code || '').split(/[\s,;]+/).filter(Boolean);
      if (now - r.ms > S.requestExpireMin * 60000) { routes.forEach(code => outRows.push([r.request_id, st, day, code, 'expired', iso, JSON.stringify({ why: 'not handled within ' + S.requestExpireMin + ' min; press Text again' })])); continue; }
      if (!snap) { routes.forEach(code => outRows.push([r.request_id, st, day, code, 'failed', iso, JSON.stringify({ why: 'today\'s list is not compiled yet' })])); continue; }
      const state = C.sendState(sendObjs, st, day);
      Object.keys(local.routes).forEach(code => { const o = local.routes[code], s = state[code] || (state[code] = { keys: {}, status: '' }); o.keys.forEach(k => s.keys[k] = 1); if (o.status) { s.status = o.status; s.at = o.at; } });
      const plan = C.planRequest({ request_id: r.request_id, routes }, snap, phones, state, S.mode, S.wording);
      plan.results.forEach(x => {
        outRows.push([r.request_id, st, day, x.route, x.status, iso, JSON.stringify({ last4: x.last4 || '', keys: x.keys || [], why: x.why || '', by: r.requested_by || '' })]);
        if (x.status === 'sending') { const o = local.routes[x.route] || (local.routes[x.route] = { keys: [] }); o.status = 'sending'; o.at = now; x.keys.forEach(k => { if (o.keys.indexOf(k) < 0) o.keys.push(k); }); }
        if (x.status === 'practice') fs.appendFileSync(path.join(dir, 'practice-' + st + '.txt'), '--- ' + x.route + ' (' + C.maskPhone(x.last4) + ') ' + iso + '\n' + x.message + '\n');
      });
      if (plan.calls.length) {
        const f = L.writePrivate('wave-' + st + '-' + r.request_id + '.json', { station: st, day, request_id: r.request_id, from: S.from.number, inboxId: S.from.inboxId, createdAt: now, calls: plan.calls });
        waves.push({ f, n: plan.calls.length, routes: plan.calls.map(c => c.route + ' ' + C.maskPhone(c.last4)) });
      }
      console.log('REQUEST ' + r.request_id + ' ' + st + ': ' + plan.results.map(x => x.route + '=' + x.status).join(', '));
    }
    fs.writeFileSync(logFile, JSON.stringify(local));
  }
  if (outRows.length) {
    const f = path.join(L.runDir(L.today('DII5', now)), 'sends-rows-' + now + '.json'); fs.writeFileSync(f, JSON.stringify(outRows));
    console.log('SENDS ROWS: write_range  : namespace user-Google-sheets, spreadsheetId ' + S.dataSheetId + ', sheet "ReminderSends", cells "A' + (sends.length + 1) + '", values "$file:' + f + '", parseInput false   (' + outRows.length + ' row(s), append only)');
  }
  waves.forEach(w => console.log('REMIND QUO WAVE: ' + w.f + '  (' + w.n + ' text(s): ' + w.routes.join(', ') + ')'));
  rechecks.forEach(x => console.log('CDF RECHECK: ' + x));
  if (!outRows.length && !waves.length && !rechecks.length) console.log('NOTHING TO DO');
})().catch(e => { console.error('send-check failed: ' + e.message); process.exit(1); });
