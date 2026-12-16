#!/usr/bin/env node
/* EDV morning map, build + prepare the sheet write (after the EDV-BRIEF browser run). Never writes a sheet itself.
   node edv-post.js DII5|DII4 [--signout <file>] [--miles <xlsx> ...] [--force] [--date YYYY-MM-DD]
   node edv-post.js DII5|DII4 --verify          re-read the EDV tab (gviz) and check today's row equals the built snapshot
   node edv-post.js --cleanup [--date ...]      delete this run's downloads (xlsx with driver names, edv-*.json), work copies, stop the server
   Reads runs/<date>/edv-manifest.json written by edv-prep.js.
   Exit: 0 ready to write (prints the write_range call) / verified; 3 need the sign-out TODAY tab (prints the read_range call);
         4 refused (do NOT write); 6 already published (same miles file id; --force to rebuild); 7 NOT YET (TX-only / no miles: re-check later). */
'use strict';
const fs = require('fs'), path = require('path'), cp = require('child_process');
const E = require('./edv-lib.js'), L = E.L;
const B = require('./edv-snapshot.js'), FIX = require('./fix-fleetos-rows.js');
const a = process.argv.slice(2), st = /^DII[45]$/.test(a[0]) ? a[0] : null;
const opt = (k, d) => { const i = a.indexOf('--' + k); return i < 0 ? d : (a[i + 1] && !a[i + 1].startsWith('--') ? a[i + 1] : true); };
const all = k => a.reduce((o, x, i) => (x === '--' + k && a[i + 1] ? o.concat(a[i + 1]) : o), []);
// Workbook created time (docProps/core.xml dcterms:created, ms) of an .xlsx, or null. Used to order same-named downloads.
function workbookCreated(f) {
  try {
    const xml = cp.execFileSync('unzip', ['-p', f, 'docProps/core.xml'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] });
    const m = xml.match(/<dcterms:created[^>]*>([^<]+)</); const t = m ? Date.parse(m[1]) : NaN;
    return Number.isFinite(t) ? t : null;
  } catch (e) { return null; }
}
const refuse = m => { console.log('REFUSED: ' + m + '\nDo NOT write the EDV row for ' + st + '. (No sheet was changed.)'); process.exit(4); };
(async () => {
  const now = L.nowMs(), date = opt('date') || E.etDate(now), dir = E.runDir(date), work = path.join(dir, 'work');
  const mf = path.join(dir, 'edv-manifest.json'), M = fs.existsSync(mf) ? E.readJson(mf) : null;
  if (opt('cleanup')) {
    if (M && M.pid) { try { process.kill(M.pid); console.log('stopped server pid ' + M.pid); } catch (e) {} }
    let n = 0;
    if (M) M.files.forEach(f => { const s = E.splitName(f.name); E.downloadsMatching(s.base, s.ext, M.prepAt - 60000).forEach(x => { fs.unlinkSync(x.f); n++; }); });
    try { fs.readdirSync(E.DOWNLOADS).filter(f => /^edv-(routes-DII[45]|cortex-vehicles|fleetos-\d+)( \(\d+\))?\.json$/.test(f)).forEach(f => { fs.unlinkSync(path.join(E.DOWNLOADS, f)); n++; }); } catch (e) {}
    fs.rmSync(work, { recursive: true, force: true }); fs.rmSync(path.join(dir, 'serve'), { recursive: true, force: true });
    console.log('cleanup: removed ' + n + ' download(s) and the work/serve folders'); return;
  }
  if (!st) { console.error('usage: edv-post.js DII5|DII4 [--signout file] [--verify] | --cleanup'); process.exit(2); }
  const sdate = E.stDate(st, now), snapF = path.join(work, `${st}-edv-snap.json`);
  // current tab (read-only)
  const rows = await L.fetchTab(E.SHEET_ID, st);
  if (!rows.length || rows[0][0] !== 'date') { console.error('Could not read the EDV ' + st + ' tab header; refusing to guess a row.'); process.exit(1); }
  const todays = rows.map((r, i) => ({ r, i })).filter(x => x.i > 0 && x.r[0] === sdate).sort((p, q) => (+q.r[2] || 0) - (+p.r[2] || 0));
  if (opt('verify')) {
    if (!fs.existsSync(snapF)) { console.error('no built snapshot to verify (' + snapF + ')'); process.exit(4); }
    const want = fs.readFileSync(snapF, 'utf8'), top = todays[0];
    if (!top) { console.log('VERIFY FAILED: no ' + sdate + ' row in tab ' + st); process.exit(4); }
    let got; try { got = JSON.stringify(JSON.parse(top.r[3])); } catch (e) { console.log('VERIFY FAILED: row ' + (top.i + 1) + ' json unreadable'); process.exit(4); }
    if (got !== JSON.stringify(JSON.parse(want))) { console.log('VERIFY FAILED: row ' + (top.i + 1) + ' differs from the built snapshot'); process.exit(4); }
    const s = JSON.parse(want); console.log(`VERIFIED ${st} row ${top.i + 1}: date ${top.r[0]}, revision ${top.r[2]}, ${s.stats.n} EDV routes, charge ${s.charge.status}`); return;
  }
  if (!M) refuse('no edv-manifest.json for ' + date + ' (run edv-prep.js first)');
  // 1. miles
  let cands = all('miles');
  const mfiles = M.files.filter(f => f.station === st);
  if (!cands.length) {
    // Same-named Slack files (DII4 Cycle 0 TX + Cycle 1 CX are both "BRDZ Wave Sheets <date>.xlsx") download as
    // "<name>.xlsx" and "<name> (1).xlsx" in whatever order the browser finished them. downloadsMatching()[0] is only the
    // newest DOWNLOAD, so taking it for every manifest entry mapped both Slack files onto one copy (Dec 12 2026: the TX
    // sheet). Instead: one distinct download -> old behavior; several -> line them up with the Slack posts oldest-first
    // by the workbook's own created time (falls back to download order only if that is missing or tied), copy each under
    // its Slack file id with the posted time as mtime, and let read_miles.py pick the newest one with EDV miles.
    const done = new Set();
    for (const f of mfiles) {
      const s = E.splitName(f.name), key = f.name.toLowerCase();
      if (done.has(key)) continue;
      done.add(key);
      const group = mfiles.filter(g => g.name.toLowerCase() === key).sort((a, b) => Date.parse(a.postedAt) - Date.parse(b.postedAt));
      const hits = E.downloadsMatching(s.base, s.ext, M.prepAt - 60000);   // newest download first
      if (!hits.length) continue;
      const distinct = [];
      for (const h of hits) { const buf = fs.readFileSync(h.f); if (!distinct.some(d => d.buf.equals(buf))) distinct.push({ ...h, buf, created: workbookCreated(h.f) }); }
      const put = (src, fileId, postedAt) => { const c = path.join(work, fileId + s.ext); fs.copyFileSync(src, c); fs.utimesSync(c, new Date(Date.parse(postedAt)), new Date(Date.parse(postedAt))); cands.push(c); };
      if (distinct.length === 1) { group.forEach(g => put(hits[0].f, g.fileId, g.postedAt)); continue; }
      let ordered;
      if (distinct.every(d => d.created != null) && new Set(distinct.map(d => d.created)).size === distinct.length) ordered = distinct.slice().sort((a, b) => a.created - b.created);
      else ordered = distinct.slice().sort((a, b) => a.t - b.t);   // download order (oldest download first)
      if (ordered.length === group.length) { group.forEach((g, i) => put(ordered[i].f, g.fileId, g.postedAt)); continue; }
      // Counts differ (a copy missing or downloaded twice): evaluate every distinct download; label = newest Slack post of this name.
      const newest = group[group.length - 1];
      ordered.forEach((d, i) => put(d.f, i === ordered.length - 1 ? newest.fileId : newest.fileId + '-alt' + (i + 1), newest.postedAt));
    }
  }
  if (!cands.length) refuse('no downloaded miles file for ' + st + ' (' + mfiles.map(f => f.name).join(', ') + ') in ' + E.DOWNLOADS);
  let mres; try { mres = JSON.parse(cp.execFileSync('python3', [path.join(__dirname, 'read_miles.py'), st].concat(cands, [sdate]), { encoding: 'utf8' })); }
  catch (e) { refuse('read_miles.py parse error: ' + String((e.stdout || '') + (e.stderr || '')).trim().slice(0, 300)); }
  if (!mres.ok && mres.notYet) { console.log('NOT YET: ' + mres.reason + ' (TX-only or Planned Miles empty). Re-check Slack for a later file; this is not a failure.'); process.exit(7); }
  if (!mres.ok) refuse('miles: ' + mres.reason);
  const usedBase = path.basename(mres.file || cands[0]).replace(/\.[^.]+$/, '');
  const used = mfiles.find(f => f.fileId === usedBase) || mfiles[0];
  console.log(`miles: ${mres.rows.length} rows from ${used.name} (Slack ${used.fileId}, posted ${used.postedAt})${mfiles.length > 1 ? ' — newest file with EDV miles of ' + mfiles.length : ''}`);
  if (todays[0] && !opt('force')) { try { const prev = JSON.parse(todays[0].r[3]); if (prev.miles && prev.miles.fileId === used.fileId) { console.log('ALREADY PUBLISHED: today\'s row ' + (todays[0].i + 1) + ' (revision ' + todays[0].r[2] + ') already uses ' + used.fileId + '. Nothing to write.'); process.exit(6); } } catch (e) {} }
  // 2. routes
  let rF = path.join(dir, `edv-routes-${st}.json`);
  if (M.routes[st] !== 'pre-snapshot') { const h = E.downloadsMatching(`edv-routes-${st}`, '.json', M.prepAt - 60000)[0]; rF = h ? h.f : null; }
  if (!rF || !fs.existsSync(rF)) refuse('no Cortex route centers for ' + st + ' (edv-routes-' + st + '.json missing)');
  const rj = E.readJson(rF), routes = Array.isArray(rj) ? rj : (rj.routes || []);
  // 3. charge inputs
  let charge;
  if (!M.charge) charge = { unavailable: 'charge check skipped for this run' };
  else {
    const veh = E.downloadsMatching('edv-cortex-vehicles', '.json', M.prepAt - 60000)[0];
    const pages = E.downloadsPrefix('edv-fleetos-', M.prepAt - 60000);
    let vehicles = []; if (veh) { try { const v = E.readJson(veh.f); if (Array.isArray(v)) vehicles = v; } catch (e) {} }
    const byVin = {}; let readAt = null, err = null, shifted = 0;
    pages.forEach(p => { try { const o = E.readJson(p.f); if (o.error) { err = o.error; return; } const fx = FIX.fix(o); (fx.rows || []).forEach(r => { byVin[r.vin6 || r.name] = r; }); readAt = readAt || o.readAt; if (fx.meta && fx.meta.shiftedRowsFixed) shifted += fx.meta.shiftedRowsFixed; } catch (e) { err = e.message; } });
    const fleetos = Object.values(byVin);
    if (!fleetos.length) charge = { unavailable: 'Rivian FleetOS was not read' + (err ? ' (' + err + ')' : '') };
    else {
      let sF = opt('signout');
      if (!sF) { const def = path.join(work, `${st}-signout-TODAY.json`); sF = fs.existsSync(def) ? def : null; }
      if (!sF) {
        console.log(`NEED SIGN-OUT: read the ${E.SIGNOUT[st].title} TODAY tab with the Sheets connector (read-only):\n  user-Google-sheets read_range {"spreadsheetId":"${E.SIGNOUT[st].id}","ranges":[{"sheet":"TODAY"}],"maxChars":250000} (write_to_file true)\nthen copy the result file to ${path.join(work, st + '-signout-TODAY.json')} and run this again. Only VAN NAME and LAST FOUR OF VIN are used.`);
        process.exit(3);
      }
      let signout; try { signout = E.parseSignout(fs.readFileSync(sF, 'utf8')); } catch (e) { refuse('sign-out sheet: ' + e.message); }
      charge = { fleetos, vehicles, signout, readAt: readAt || new Date(now).toISOString() };
      console.log(`charge inputs: ${fleetos.length} FleetOS vans (${pages.length} page file(s)${shifted ? ', ' + shifted + ' row(s) re-mapped from the shifted Dec 8 FleetOS layout' : ''}), ${vehicles.length} Cortex vans, ${signout.length} sign-out vans`);
    }
  }
  // 4. build
  // --force on the SAME miles file (the page's Refresh map fail-safe) rebuilds today's row without calling it "Update N"; a newer miles file is a real revision.
  let sameFile = false; if (todays[0]) { try { const pv = JSON.parse(todays[0].r[3]); sameFile = !!(pv.miles && pv.miles.fileId === used.fileId); } catch (e) {} }
  const revision = todays[0] ? (+todays[0].r[2] || 1) + (opt('force') && sameFile ? 0 : 1) : 1;
  const res = B.build({ station: st, date: sdate, nowMs: now, revision, miles: { rows: mres.rows, file: used.name, postedAt: used.postedAt, fileId: used.fileId }, cortex: { routes, readAt: rj.readAt || '' }, charge });
  if (!res.ok) refuse('build: ' + res.reason + (res.mismatches ? ' ' + JSON.stringify(res.mismatches) : ''));
  const s = res.snapshot, json = JSON.stringify(s);
  if (json.length > E.MAX_JSON) refuse('snapshot is ' + json.length + ' chars (cell limit 50,000)');
  if (s.date !== sdate || s.station !== st) refuse('build check failed');
  fs.writeFileSync(snapF, json);
  const target = todays[0] ? todays[0].i + 1 : rows.length + 1;
  const vals = path.join(work, `${st}-edv-values.json`); fs.writeFileSync(vals, JSON.stringify([[s.date, s.builtAt, s.revision, json]]));
  const c = s.charge;
  console.log(`SUMMARY ${st}: ${s.stats.n} EDV routes, miles ${s.stats.lo}-${s.stats.hi} (avg ${s.stats.avg}), long ${s.longRoutes.length}, mismatches fileOnly [${s.mismatches.fileOnly.join(' ')}] cortexOnly [${s.mismatches.cortexOnly.join(' ')}], charge ${c.status}${c.status === 'ok' ? ' ' + JSON.stringify(c.counts) : ' (' + c.reason + ')'}, recommend ${s.recommend.covered}/${s.recommend.long} covered`);
  console.log('RESULT: READY TO WRITE ' + st + ' revision ' + s.revision);
  console.log(`target row   : ${target} (${todays[0] ? 'overwrite today\'s row' : 'new row after the last row'})`);
  console.log(`values file  : ${vals}`);
  console.log(`write_range  : namespace user-Google-sheets, spreadsheetId ${E.SHEET_ID}, sheet "${st}", cells "A${target}", values "$file:${vals}", parseInput false`);
  console.log(`then         : node ${__filename} ${st} --verify`);
})().catch(e => { console.error('edv-post failed: ' + e.message); process.exit(1); });
