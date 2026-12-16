#!/usr/bin/env node
/* EDV on-demand CHARGE refresh: rebuild today's row's charge + recommend from a fresh FleetOS read. Never writes a sheet itself.
   node edv-charge-post.js DII5|DII4 [--fleetos <file> ...] [--allow-fewer] [--date YYYY-MM-DD]   build + print the write_range call
   node edv-charge-post.js DII5|DII4 --verify         re-read the tab (gviz): top row equals the built row, routes/miles/Cortex data unchanged
   node edv-charge-post.js --cleanup                  delete this run's edv-fleetos-*.json downloads, work files, stop the 127.0.0.1 server
   Keeps from today's published row, untouched: date, builtAt, revision, miles{file,kind,postedAt,fileId}, cortexReadAt, routes (code, miles,
   lat/lng, svc), stats, longRoutes, mismatches, rules, example. builtAt/revision/miles stay as they were so the page does not say "Update N" and
   edv-revision-watch-daily (which compares miles.fileId / miles.postedAt) is not confused.
   Replaces: charge (counts, charged/partly/uncharged, safe range, flags, readAt = the FleetOS read time) and recommend (100+ mi van picks),
   using the same rules as edv-snapshot.js (chargeCheck + recommend). Adds chargeRefresh {n, at, mode}.
   Van names, VIN last 4, Cortex status and maintenance flags come from today's existing row (no Cortex or sign-out read needed).
   Exit: 0 ready to write (prints write_range) / verified; 4 refused (do NOT write; the old numbers stay on the map); 1 error. */
'use strict';
const fs = require('fs'), path = require('path');
const R = require('./edv-refresh-lib.js'), E = R.E, L = R.L, B = R.B;
const FIX = require('./fix-fleetos-rows.js');
const a = process.argv.slice(2), st = /^DII[45]$/.test(a[0]) ? a[0] : null;
const opt = (k, d) => { const i = a.indexOf('--' + k); return i < 0 ? d : (a[i + 1] && !a[i + 1].startsWith('--') ? a[i + 1] : true); };
const all = k => a.reduce((o, x, i) => (x === '--' + k && a[i + 1] ? o.concat(a[i + 1]) : o), []);
const refuse = m => { console.log('REFUSED: ' + m + '\nDo NOT write the EDV row for ' + st + '. (No sheet was changed; the earlier charge numbers stay.)'); process.exit(4); };
const KEEP = ['v', 'station', 'date', 'status', 'builtAt', 'revision', 'miles', 'cortexReadAt', 'routes', 'stats', 'longRoutes', 'mismatches', 'rules', 'example'];
(async () => {
  const now = L.nowMs(), date = opt('date') || E.etDate(now), dir = E.runDir(date), work = path.join(dir, 'work');
  const mf = path.join(dir, 'charge-manifest.json'), M = fs.existsSync(mf) ? E.readJson(mf) : null;
  if (opt('cleanup')) {
    if (M && M.pid) { try { process.kill(M.pid); console.log('stopped server pid ' + M.pid); } catch (e) {} }
    let n = 0;
    try { fs.readdirSync(E.DOWNLOADS).filter(f => /^edv-fleetos-\d+( \(\d+\))?\.json$/.test(f)).forEach(f => { fs.unlinkSync(path.join(E.DOWNLOADS, f)); n++; }); } catch (e) {}
    try { fs.readdirSync(work).filter(f => /-charge-(base|snap|values)\.json$/.test(f)).forEach(f => fs.unlinkSync(path.join(work, f))); } catch (e) {}
    fs.rmSync(path.join(dir, 'charge-serve'), { recursive: true, force: true });
    console.log('cleanup: removed ' + n + ' FleetOS download(s), the charge work files and the charge-serve folder'); return;
  }
  if (!st) { console.error('usage: edv-charge-post.js DII5|DII4 [--verify] | --cleanup'); process.exit(2); }
  fs.mkdirSync(work, { recursive: true });
  const sdate = E.stDate(st, now), baseF = path.join(work, st + '-charge-base.json'), snapF = path.join(work, st + '-charge-snap.json');
  const rows = await L.fetchTab(E.SHEET_ID, st);
  if (!rows.length || rows[0][0] !== 'date') { console.error('Could not read the EDV ' + st + ' tab header; refusing to guess a row.'); process.exit(1); }
  const top = R.topRow(rows, sdate);
  if (opt('verify')) {
    if (!fs.existsSync(snapF) || !fs.existsSync(baseF)) { console.error('no built charge snapshot to verify (' + snapF + ')'); process.exit(4); }
    if (!top) { console.log('VERIFY FAILED: no ' + sdate + ' row in tab ' + st); process.exit(4); }
    const want = E.readJson(snapF), base = E.readJson(baseF);
    if (!top.snap) { console.log('VERIFY FAILED: row ' + (top.i + 1) + ' json unreadable'); process.exit(4); }
    if (JSON.stringify(top.snap) !== JSON.stringify(want)) { console.log('VERIFY FAILED: row ' + (top.i + 1) + ' differs from the built snapshot'); process.exit(4); }
    const lost = KEEP.filter(k => JSON.stringify(top.snap[k]) !== JSON.stringify(base[k]));
    if (lost.length) { console.log('VERIFY FAILED: fields changed that a charge refresh must keep: ' + lost.join(', ')); process.exit(4); }
    if (String(top.r[1]) !== String(base.builtAt) || String(top.r[2]) !== String(base.revision)) { console.log('VERIFY FAILED: builtAt/revision cells changed'); process.exit(4); }
    console.log('VERIFIED ' + st + ' row ' + (top.i + 1) + ': revision ' + top.r[2] + ' unchanged, ' + want.stats.n + ' routes and miles file ' + want.miles.fileId + ' unchanged, FleetOS charge ' + want.charge.readAt + ' (' + want.charge.vans.length + ' vans), refresh #' + (want.chargeRefresh ? want.chargeRefresh.n : '?'));
    console.log('then: node ' + path.join(__dirname, 'edv-refresh-mark.js') + ' ' + st + ' done');
    return;
  }
  const snap = R.okSnap(top, st, sdate);
  if (!snap) refuse('no published map row for ' + sdate + ' on tab ' + st + ' (a charge refresh needs one: use a FULL refresh)');
  const old = snap.charge;
  if (!old || old.status !== 'ok' || !(old.vans || []).length) refuse("today's row has no charge data to refresh (use a FULL refresh)");
  // 1. fresh FleetOS pages
  let files = all('fleetos').map(f => ({ f })), since = M ? M.prepAt - 60000 : 0;
  if (!files.length) { if (!M) refuse('no charge-manifest.json for ' + date + ' (run edv-charge-prep.js first) and no --fleetos file'); files = E.downloadsPrefix('edv-fleetos-', since); }
  const byVin = {}; let readAtIso = null, err = null, shifted = 0;
  files.forEach(p => { try { const o = E.readJson(p.f); if (o.error) { err = o.error; return; } const fx = FIX.fix(o); (fx.rows || []).forEach(r => { byVin[r.vin6 || r.name] = r; }); if (o.readAt && (!readAtIso || Date.parse(o.readAt) > Date.parse(readAtIso))) readAtIso = o.readAt; if (fx.meta && fx.meta.shiftedRowsFixed) shifted += fx.meta.shiftedRowsFixed; } catch (e) { err = e.message; } });
  const fleetos = Object.values(byVin);
  if (!fleetos.length) refuse('Rivian FleetOS was not read' + (err ? ' (' + err + ')' : ' (no edv-fleetos-<n>.json in ' + E.DOWNLOADS + ')'));
  const readAtMs = Date.parse(readAtIso || '') || now;
  if (old.readAt && readAtMs <= Date.parse(old.readAt)) refuse('this FleetOS read (' + new Date(readAtMs).toISOString() + ') is not newer than the published one (' + old.readAt + ')');
  // 2. same van mapping as the published row: names, VIN last 4, Cortex status, maintenance
  const prior = {}; old.vans.forEach(v => { prior[v.last4] = v; });
  const vehicles = old.vans.map(v => ({ name: v.name, vin6: v.last4, status: v.inMaintenance ? 'MAINTENANCE' : String(v.cortexStatus || '').toUpperCase(), station: st }));
  const signout = old.vans.map(v => ({ vanName: v.name, last4: v.last4 }));
  const ch = B.chargeCheck(st, snap.stats, { fleetos, vehicles, signout }, readAtMs);
  if (ch.status !== 'ok') refuse('could not match any ' + st + ' vans in the new FleetOS read: ' + (ch.reason || ''));
  ch.vans.forEach(v => { const p = prior[v.last4]; if (p) { v.name = p.name; v.matchedBy = p.matchedBy; v.cortexStatus = p.cortexStatus || ''; v.inMaintenance = !!p.inMaintenance; } });
  if (old.ambiguous && !ch.ambiguous) ch.ambiguous = old.ambiguous;
  if (ch.vans.length < Math.ceil(old.vans.length * 0.7) && !opt('allow-fewer')) refuse('the new FleetOS read matched only ' + ch.vans.length + ' of the ' + old.vans.length + ' vans in the morning build (a FleetOS page may be missing; read every page, or --allow-fewer)');
  // 3. build: same rules as the morning build (chargeCheck + recommend); everything else is copied from today's row
  const next = JSON.parse(JSON.stringify(snap));
  next.charge = ch; next.recommend = B.recommend(snap.longRoutes || [], ch);
  next.chargeRefresh = { n: ((snap.chargeRefresh && snap.chargeRefresh.n) || 0) + 1, at: new Date(now).toISOString(), mode: 'charge' };
  const json = JSON.stringify(next);
  if (json.length > E.MAX_JSON) refuse('snapshot is ' + json.length + ' chars (cell limit 50,000)');
  const lost = KEEP.filter(k => JSON.stringify(next[k]) !== JSON.stringify(snap[k]));
  if (lost.length) refuse('internal check: fields changed that must be kept: ' + lost.join(', '));
  fs.writeFileSync(baseF, JSON.stringify(snap)); fs.writeFileSync(snapF, json);
  const target = top.i + 1, vals = path.join(work, st + '-charge-values.json');
  fs.writeFileSync(vals, JSON.stringify([[top.r[0], top.r[1], top.r[2], json]]));
  const oc = old.counts, nc = ch.counts, rec = next.recommend;
  console.log('FleetOS: ' + fleetos.length + ' rows from ' + files.length + ' file(s)' + (shifted ? ', ' + shifted + ' re-mapped from the shifted layout' : '') + ', read ' + new Date(readAtMs).toISOString());
  console.log('SUMMARY ' + st + ': charge ' + JSON.stringify(oc) + ' -> ' + JSON.stringify(nc) + ', ' + ch.vans.length + ' vans (was ' + old.vans.length + '), recommend ' + rec.covered + '/' + rec.long + ' covered; routes/miles/Cortex data unchanged');
  console.log('RESULT: READY TO WRITE ' + st + ' charge refresh #' + next.chargeRefresh.n + ' (revision ' + top.r[2] + ' and builtAt unchanged)');
  console.log('target row   : ' + target + " (overwrite today's row)");
  console.log('values file  : ' + vals);
  console.log('write_range  : namespace user-Google-sheets, spreadsheetId ' + E.SHEET_ID + ', sheet "' + st + '", cells "A' + target + '", values "$file:' + vals + '", parseInput false');
  console.log('then         : node ' + __filename + ' ' + st + ' --verify');
})().catch(e => { console.error('edv-charge-post failed: ' + e.message); process.exit(1); });
