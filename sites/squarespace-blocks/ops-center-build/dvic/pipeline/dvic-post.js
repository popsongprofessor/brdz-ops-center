#!/usr/bin/env node
/* DVIC automatic check: compute the check from the downloaded capture and print the two sheet writes (Rows_<ST> FIRST, then Status).
   Never writes a sheet itself.  Sheet: "BRDZ DVIC Data" 1ZBR5dROxeGZOSBHVCg_X781gMOyylxXzCDK6qPVm59M (never the Requests sheet).
   node dvic-post.js DII5|DII4 [--trigger auto|manual] [--capture file] [--max-age-min 20] [--legacy]
   GRO-59 (Dec 14 2026): a capture with a Fleet vehicle list is checked VAN-BASED (open vans = operational, pre-trip, no later post-trip); --legacy forces the old person-based check.
   node dvic-post.js DII5|DII4 --fail "<reason>"    failed check: only the station's Status row (status failed + reason); Rows untouched
   node dvic-post.js DII5|DII4 --verify             re-read Status + Rows_<ST> (gviz) like the page does
   node dvic-post.js --cleanup                      delete captures (driver names), work + serve folders, stop the server
   Exit 0 ready / verified; 4 refused (write nothing, or use --fail); 5 verify failed. */
'use strict';
const fs = require('fs'), path = require('path');
const D = require('./dvic-lib.js'), L = D.L, C = D.C;
const a = process.argv.slice(2), st = /^DII[45]$/.test(a[0]) ? a[0] : null;
const opt = (k, d) => { const i = a.indexOf('--' + k); return i < 0 ? d : (a[i + 1] && !a[i + 1].startsWith('--') ? a[i + 1] : true); };
const refuse = m => { console.log('REFUSED: ' + m + '\nWrite nothing for ' + st + ' from this capture; run: node ' + __filename + ' ' + st + ' --fail "' + m.replace(/"/g, "'").slice(0, 120) + '"'); process.exit(4); };
const col = n => String.fromCharCode(64 + n);
(async () => {
  const now = L.nowMs(), etDate = L.parts(now, 'America/New_York').date, dir = D.runDir(etDate), work = path.join(dir, 'work');
  const mf = path.join(dir, 'dvic-manifest.json'), M = fs.existsSync(mf) ? JSON.parse(fs.readFileSync(mf, 'utf8')) : null;
  if (opt('cleanup')) {
    if (M && M.pid) { try { process.kill(M.pid); console.log('stopped server pid ' + M.pid); } catch (e) {} }
    let n = 0; ['DII5', 'DII4'].forEach(s => D.captures(s, 0).forEach(x => { fs.unlinkSync(x.f); n++; }));
    fs.rmSync(work, { recursive: true, force: true }); fs.rmSync(path.join(dir, 'serve'), { recursive: true, force: true });
    console.log('cleanup: removed ' + n + ' capture file(s) and the work/serve folders'); return;
  }
  if (!st) { console.error('usage: dvic-post.js DII5|DII4 [--fail reason] [--verify] | --cleanup'); process.exit(2); }
  const status = await L.fetchTab(D.DATA_ID, 'Status'), rowsTab = await L.fetchTab(D.DATA_ID, 'Rows_' + st);
  if (!status.length || status[0][0] !== 'station' || !rowsTab.length || rowsTab[0][0] !== 'station') { console.error('Could not read the Status / Rows_' + st + ' headers; refusing to guess.'); process.exit(1); }
  const hdrOk = (h, want) => h.slice(0, want.length).join() === want.join() && h.slice(want.length).every(c => !String(c).trim());   // gviz pads blank columns
  if (!hdrOk(status[0], C.STATUS_HEAD) || !hdrOk(rowsTab[0], C.ROWS_HEAD)) { console.error('Sheet headers differ from dvic-check.js STATUS_HEAD/ROWS_HEAD; refusing to write.'); process.exit(1); }
  let sIdx = -1; status.forEach((r, i) => { if (i > 0 && String(r[0]).toUpperCase() === st) sIdx = i; });
  if (opt('verify')) {
    if (sIdx < 1) { console.log('VERIFY FAILED: no Status row for ' + st); process.exit(5); }
    const S = C.STATUS_HEAD.reduce((o, h, i) => (o[h] = status[sIdx][i], o), {});
    const mine = rowsTab.filter((r, i) => i > 0 && r[2] === S.check_id), other = rowsTab.filter((r, i) => i > 0 && r.some(c => String(c).trim()) && r[2] !== S.check_id);
    const wantF = path.join(work, st + '-dvic-checkid.txt'), want = fs.existsSync(wantF) ? fs.readFileSync(wantF, 'utf8').trim() : null;
    if (want && S.check_id !== want) { console.log('VERIFY FAILED: Status check_id ' + S.check_id + ' is not this run\'s ' + want); process.exit(5); }
    if (S.status === 'ok' && (mine.length !== +S.row_count || other.length)) { console.log(`VERIFY FAILED: Rows_${st} has ${mine.length} rows for ${S.check_id} (Status says ${S.row_count}) and ${other.length} leftover row(s)`); process.exit(5); }
    console.log(`VERIFIED ${st}: Status row ${sIdx + 1} ${S.check_id} ${S.status} at ${S.checked_local}${S.status === 'ok' ? `, ${mine.length} rows, pre_trips ${S.pre_trips}, under90 ${S.under90}, unavailable ${S.unavailable}, not_inspected ${S.not_inspected}` : ' — ' + S.reason}`); return;
  }
  const trigger = opt('trigger', 'auto') === 'manual' ? 'manual' : 'auto';
  let snap, snapCap = {};
  if (opt('fail')) snap = C.failedSnapshot(st, String(opt('fail')), now, trigger);
  else {
    let capF = opt('capture');
    if (!capF) { const c = D.captures(st, M ? M.prepAt - 60000 : 0)[0]; if (!c) refuse('no dvic-' + st + '-capture.json in ' + D.DOWNLOADS); capF = c.f; }
    let cap; try { cap = JSON.parse(fs.readFileSync(capF, 'utf8')); } catch (e) { refuse('capture file is not valid JSON'); }
    snapCap = cap;
    const capMs = Date.parse(cap.capturedAt), age = (now - capMs) / 60000;
    if (cap.station !== st || cap.serviceAreaId !== D.ST[st].sa) refuse('capture is for ' + cap.station + ', not ' + st);
    if (!isFinite(capMs) || age > +opt('max-age-min', 20)) refuse('capture is ' + Math.round(age) + ' min old (limit ' + opt('max-age-min', 20) + ')');
    if (age < -2) refuse('capture time is in the future');
    if (cap.date !== D.stDate(st, capMs) || cap.date !== D.stDate(st, now)) refuse('capture date ' + cap.date + ' is not today (station time)');
    const nr = C.noRouteDay(cap.date);
    if (nr) snap = C.failedSnapshot(st, 'No routes today (' + nr + ')', capMs, trigger);
    else if (!cap.inspectionStats) refuse('capture has no inspection-stats');
    else if (!(cap.routes || []).length) refuse('capture has no routes');
    else if (Array.isArray(cap.vehicles) && cap.vehicles.length && !opt('legacy'))   // GRO-59: van-based check from Cortex Fleet DVIRs (needs the capture's vehicle list)
      snap = C.computeSnapshot({ mode: 'van', station: st, now: capMs, trigger, vehicles: cap.vehicles, drivers: cap.drivers || {}, inspectionStats: cap.inspectionStats, inspectionsByVin: cap.inspectionsByVin || {}, routes: cap.routes });
    else { snap = C.computeSnapshot({ station: st, now: capMs, trigger, inspectionStats: cap.inspectionStats, inspectionsByVin: cap.inspectionsByVin || {}, routes: cap.routes });
      if (!opt('legacy')) snap.notes = ['Legacy check: the capture has no Fleet vehicle list.'].concat(snap.notes || []); }
    if (snap.status === 'ok' && !(snap.counts && snap.counts.preTrips > 0)) refuse('0 pre-trips found (capture likely incomplete)');
  }
  const out = C.toSheetRows(snap);
  fs.writeFileSync(path.join(work, st + '-dvic-checkid.txt'), out.checkId);
  if (snap.dvir) {   // GRO-59: keep the day's raw DVIR rows on the box (names, van, times; no phones) so a later "why is X blank" can be answered
    const dd = path.join(dir, 'dvir'); fs.mkdirSync(dd, { recursive: true, mode: 0o700 });
    fs.writeFileSync(path.join(dd, out.checkId + '.json'), JSON.stringify({ station: st, checkId: out.checkId, checkedAt: snap.checkedAt, checkedLocal: snap.checkedLocal, counts: snap.counts, notInspected: snap.notInspected, vans: snap.vans, dvir: snap.dvir }, null, 1), { mode: 0o600 });
  }
  if (snap.status === 'ok' && !opt('fail')) {   // Dec 14 2026: names -> Cortex transporter ids for the text sender's phone lookup (id first, then name). Names + ids only, NO phones. Private folder, mode 600. Best effort.
    try {
      const S = require('../sender/store.js'), P = require('../sender/phones.js'), day = S.etDay(now), f = S.readJson('driver-ids-' + day + '.json', null), byName = (f && f.byName) || {};
      const add = (n, t) => { const k = P.keyOf(n); if (!k || !t) return; byName[k.all] = Array.from(new Set((byName[k.all] || []).concat(String(t)))); };
      Object.keys(snapCap.drivers || {}).forEach(t => add(snapCap.drivers[t], t));
      (snap.vans || []).forEach(v => { add(v.name, v.transporterId); add(v.inspector, v.transporterId); });
      S.writeJson('driver-ids-' + day + '.json', { day, updatedAt: now, byName });
    } catch (e) { /* the sender then matches by name only */ }
  }
  const steps = [];
  if (snap.status === 'ok') {
    const old = rowsTab.length - 1, n = out.rows.length, blanks = Math.max(0, old - n);
    const vals = out.rows.concat(Array.from({ length: blanks }, () => C.ROWS_HEAD.map(() => '')));
    if (vals.length) { const f = path.join(work, st + '-rows-values.json'); fs.writeFileSync(f, JSON.stringify(vals));
      steps.push(`write_range  : namespace user-Google-sheets, spreadsheetId ${D.DATA_ID}, sheet "Rows_${st}", cells "A2:${col(C.ROWS_HEAD.length)}${vals.length + 1}", values "$file:${f}", parseInput false   (${n} rows + ${blanks} blank rows clearing the previous check)`); }
  }
  const target = sIdx > 0 ? sIdx + 1 : status.length + 1, sf = path.join(work, st + '-status-values.json');
  fs.writeFileSync(sf, JSON.stringify([out.status]));
  steps.push(`write_range  : namespace user-Google-sheets, spreadsheetId ${D.DATA_ID}, sheet "Status", cells "A${target}:${col(C.STATUS_HEAD.length)}${target}", values "$file:${sf}", parseInput false   (${sIdx > 0 ? 'replace' : 'new'} ${st} Status row)`);
  const c = snap.counts || {};
  console.log(snap.status === 'ok'
    ? `SUMMARY ${st}: check ${out.checkId} at ${snap.checkedLocal}, pre_trips ${c.preTrips}, over90 ${c.over90}, under90 ${c.under90}, unavailable ${c.unavailable}, routes ${c.routes}, not_inspected ${c.notInspected}, sweepers ${c.sweepers}, rows ${out.rows.length}${snap.mode === 'van' ? `, mode van (open vans ${c.preTrips}, closed_vans ${c.closedVans}, not_operational ${c.notOperationalVans}; DVIR rows ${snap.dvir.length} kept in runs/${etDate}/dvir/)` : ', mode legacy'}`
    : `SUMMARY ${st}: FAILED check at ${snap.checkedLocal}: ${snap.reason}`);
  console.log('RESULT: READY TO WRITE ' + st + ' (in this order, each exactly once):');
  steps.forEach((s, i) => console.log(`${i + 1}. ${s}`));
  console.log(`then         : node ${__filename} ${st} --verify`);
})().catch(e => { console.error('dvic-post failed: ' + e.message); process.exit(1); });
