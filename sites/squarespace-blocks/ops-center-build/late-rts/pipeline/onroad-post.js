#!/usr/bin/env node
/* After a station's capture downloads: build the live snapshot and prepare the Snapshots write.
   node pipeline/onroad-post.js DII5|DII4 [--fail "reason"] [--capture file]
   Never writes to any sheet: prints the exact write_range call (row + values file) for the Sheets connector.
   Exit codes: 0 = ready to write, 3 = need sign-out CSV for ctx, 4 = build refused (do NOT write), 5 = nothing to write. */
'use strict';
const fs = require('fs'), path = require('path'), cp = require('child_process');
const L = require('./onroad-lib.js'), S = L.S, SL = require('./onroad-slow.js');
const args = process.argv.slice(2), st = args[0];
const opt = k => { const i = args.indexOf('--' + k); return i < 0 ? null : (args[i + 1] && !args[i + 1].startsWith('--') ? args[i + 1] : true); };
const refuse = (m) => { console.log('REFUSED: ' + m + '\nDo NOT write a live row for ' + st + '. Tell the run owner why. (No sheet was changed.)'); L.log(L.parts(L.nowMs(), 'America/New_York').date, { event: 'refused', station: st, reason: m }); process.exit(4); };
(async () => {
  if (!L.TZ[st]) { console.error('usage: onroad-post.js DII5|DII4 [--fail reason] [--capture file]'); process.exit(2); }
  const now = L.nowMs(), tz = L.TZ[st], today = L.parts(now, tz).date, dir = L.runDir(today), work = path.join(dir, 'work'); fs.mkdirSync(work, { recursive: true });
  // 1. current Snapshots rows (read-only)
  const rows = await L.fetchTab(L.SHEET_ID, 'Snapshots');
  if (!rows.length || rows[0][0] !== 'station') { console.error('Could not read the Snapshots tab header; refusing to guess a row.'); process.exit(1); }
  const prevFile = path.join(work, st + '-snapshots-before.json'); fs.writeFileSync(prevFile, JSON.stringify(rows));
  const idxExisting = S.findSnapIndex(rows, st, today, 'live');
  const stale = []; rows.forEach((r, i) => { if (i > 0 && r[1] && r[1] < L.parts(now - 2 * 86400000, tz).date) stale.push(i + 1); });
  const finish = (snapFile, rowFile, note) => {
    const w = JSON.parse(fs.readFileSync(rowFile, 'utf8'));
    const target = w.replaced ? idxExisting + 1 : rows.length + 1;
    const tmode = rows[target - 1] ? rows[target - 1][2] : '(new row)';
    if (rows[target - 1] && (rows[target - 1][0] !== st || rows[target - 1][1] !== today || tmode !== 'live')) refuse('internal check: target row ' + target + ' is not this station/date live row (' + rows[target - 1].slice(0, 3).join('/') + ')');
    const vals = path.join(work, st + '-live-values.json'); fs.writeFileSync(vals, JSON.stringify([w.row]));
    console.log('RESULT: READY TO WRITE ' + st + ' live' + (note ? ' (' + note + ')' : ''));
    console.log(`target row   : ${target} (${w.replaced ? 'overwrite existing ' + st + ' ' + today + ' live row' : 'new row after the last row'}); pre rows untouched`);
    console.log(`values file  : ${vals}`);
    console.log(`write_range  : namespace user-Google-sheets, spreadsheetId ${L.SHEET_ID}, sheet "Snapshots", cells "A${target}", values "$file:${vals}", parseInput false`);
    if (stale.length) console.log(`housekeeping : ${stale.length} Snapshots row(s) are older than 2 days (rows ${stale.join(', ')}); the page downloads the whole tab every minute, so delete them when convenient (needs a connector row delete; optional).`);
    L.log(today, { event: 'post-ready', station: st, target, parts: w.parts, note: note || null });
  };
  // 2a. failed pull: only annotate an existing good live row
  if (opt('fail')) {
    if (idxExisting < 1 || rows[idxExisting][4] !== 'ok') { console.log('NOTHING TO WRITE: no good live row exists for ' + st + ' ' + today + ' to annotate; the page keeps showing what it has.'); process.exit(5); }
    const out = path.join(work, st + '-fail-snap.json'), rowf = path.join(work, st + '-fail-row.json');
    cp.execFileSync('node', [path.join(__dirname, 'build-snapshot.js'), '--station', st, '--mode', 'live', '--fail', String(opt('fail')), '--previous', prevFile, '--out', out, '--sheet-row', rowf], { stdio: 'inherit' });
    return finish(out, rowf, 'failure noted on the last good snapshot, which stays');
  }
  // 2b. the capture
  let cap = opt('capture');
  if (!cap) {
    const c = fs.existsSync(L.DOWNLOADS) ? fs.readdirSync(L.DOWNLOADS).filter(f => new RegExp('^lrts-' + st + '-live.*\\.json$').test(f)).map(f => ({ f: path.join(L.DOWNLOADS, f), t: fs.statSync(path.join(L.DOWNLOADS, f)).mtimeMs })).sort((a, b) => b.t - a.t) : [];
    if (!c.length) refuse('no ' + st + ' capture file in ' + L.DOWNLOADS + ' (expected lrts-' + st + '-live.json)');
    cap = c[0].f;
  }
  let c0; try { c0 = JSON.parse(fs.readFileSync(cap, 'utf8')); } catch (e) { refuse('capture file is not valid JSON'); }
  const meta = c0.captureMeta || {};
  if (meta.station && meta.station !== st) refuse('capture is for ' + meta.station + ', not ' + st);
  const cx = (c0.routes || []).filter(r => !/^TX/i.test(r.routeCode));
  const have = cx.filter(r => c0.details && c0.details[r.routeCode]).length;
  const times = Object.values(c0.details || {}).map(d => +d.capturedAt).filter(t => t > 1e11);
  if (!times.length) refuse('capture has no stop details at all');
  const capEnd = Math.max.apply(null, times), ageMin = Math.round((now - capEnd) / 60000);
  if (ageMin > 25) refuse('capture is ' + ageMin + ' min old (limit 25)');
  // Dec 14 2026 (slow Cortex): CX routes without details (over the per-route time limit) keep their details from the previous good update
  // (history/, at most SL.STALE_MAX_MIN old), marked stale; the core shows them as of their own older read time.
  const SC = SL.carryStale({ station: st, capture: c0, capEnd, stationDate: today });
  if (SC.carried.length) {
    c0 = SC.capture; cap = path.join(work, st + '-capture-with-stale.json'); fs.writeFileSync(cap, JSON.stringify(c0));
    console.log('stale carry  : ' + SC.carried.length + ' route(s) over the time limit keep the previous update (' + path.basename(SC.source) + '): ' + SC.carried.join(' ') + (SC.tooOld.length ? '; no recent previous data for ' + SC.tooOld.join(' ') : ''));
  } else if (SC.missing.length) console.log('stale carry  : none possible for ' + SC.missing.join(' ') + ' (no previous update within ' + SL.STALE_MAX_MIN + ' min)');
  const COV = SL.coverage(c0);
  // never republish a capture that is not newer than the live row already published for this station today
  if (idxExisting > 0 && rows[idxExisting][2] === 'live') {
    const pub = Date.parse(String(rows[idxExisting][3] || ''));
    if (isFinite(pub) && capEnd <= pub) refuse('capture time ' + new Date(capEnd).toISOString() + ' is not newer than the published ' + st + ' live row (pulledAt ' + new Date(pub).toISOString() + '); this capture was already published or is older. The published row stays.');
  }
  if (ageMin < -2) refuse('capture time is in the future; check the box clock');
  if (L.parts(capEnd, tz).date !== today) refuse('capture date ' + L.parts(capEnd, tz).date + ' is not today (' + today + ') in station time');
  if (!cx.length || COV.refuse) refuse(COV.refuse || 'no CX routes in the capture');
  // 3. context
  let ctxPath;
  try { ctxPath = cp.execFileSync('node', [path.join(__dirname, 'onroad-ctx.js'), st], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'inherit'] }).trim(); }
  catch (e) { if (e.status === 3) process.exit(3); refuse('could not get driver context'); }
  // 4. build
  const snapFile = path.join(work, st + '-live-snap.json'), rowFile = path.join(work, st + '-live-row.json');
  cp.execFileSync('node', [path.join(__dirname, 'build-snapshot.js'), '--station', st, '--mode', 'live', '--capture', cap, '--context', ctxPath, '--previous', prevFile, '--out', snapFile, '--sheet-row', rowFile], { stdio: 'inherit' });
  const s = JSON.parse(fs.readFileSync(snapFile, 'utf8')), w = L.windowStatus(st, capEnd);
  if (s.mode !== 'live' || s.status !== 'ok' || s.date !== today) refuse(`build check failed: mode ${s.mode}, status ${s.status}, date ${s.date} (today ${today})`);
  const withLive = s.routes.filter(r => !r.addon && r.live).length, scored = s.routes.filter(r => !r.addon).length;
  if (scored && withLive / scored < L.MIN_DETAIL_SHARE) refuse(`only ${withLive} of ${scored} routes have live stop progress`);
  let note = '';
  if (!s.summary.paceRoutes) { if (w.earlyNoPace) note = 'no route has 45 planned minutes done yet; allowed before 3:00 PM station time'; else refuse('paceRoutes is 0 (no route has enough completed stops for a pace)'); }
  const risk = {}; s.routes.forEach(r => { if (!r.addon) risk[r.risk] = (risk[r.risk] || 0) + 1; });
  console.log(`SUMMARY ${st}: mode ${s.mode}, date ${s.date}, status ${s.status}, captured ${L.clockTxt(s.pulledAt, tz)} (${L.parts(s.pulledAt, tz).date}), CX ${s.summary.cxRoutes}, High ${risk.high || 0} / Watch ${risk.watch || 0} / On track ${risk.ok || 0} / Done ${risk.done || 0}, live progress ${withLive}, paceRoutes ${s.summary.paceRoutes}, avgPace ${s.summary.avgPace}, missingDetails ${s.missingDetails.length}${s.missingDetails.length ? ' (' + s.missingDetails.join(' ') + ')' : ''}, stale ${(s.staleDetails || []).length}${(s.staleDetails || []).length ? ' (' + s.staleDetails.join(' ') + ')' : ''}, areas ${(s.recs.areas || []).length}`);
  fs.writeFileSync(path.join(work, st + '-capture-time.txt'), String(capEnd));
  // durable history (Dec 11 2026): per-route numbers with driver names + per-stop seq/pe/ae/status, kept 30 days (see onroad-history.js)
  try {
    let runId = null; try { runId = (L.readLock() || {}).runId || process.env.LRTS_LATE || null; } catch (e) {}
    const H = require('./onroad-history.js').write({ station: st, capture: c0, snap: s, capEnd, now, runId, manual: process.env.LRTS_MANUAL === '1' });
    console.log(`history      : ${path.relative(L.ROOT, H.file)} (${Math.round(H.bytes / 1024)} KB)${H.pruned.length ? '; pruned ' + H.pruned.join(', ') : ''}`);
  } catch (e) { console.log('history      : NOT saved (' + e.message + '); the snapshot is still fine to write'); L.log(today, { event: 'history-failed', station: st, reason: e.message }); }
  L.log(today, { event: 'built', station: st, capturedAt: new Date(capEnd).toISOString(), cx: s.summary.cxRoutes, high: risk.high || 0, watch: risk.watch || 0, ok: risk.ok || 0, done: risk.done || 0, paceRoutes: s.summary.paceRoutes, missing: s.missingDetails.length, fresh: COV.fresh, stale: COV.stale });
  finish(snapFile, rowFile, note);
})().catch(e => { console.error('post failed: ' + e.message); process.exit(1); });
