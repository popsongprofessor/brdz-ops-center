'use strict';
// HR Job E, termination rationale PDF (Grok/Emeth: tools/hr-tools/ROBOT.md "Job E"). On demand: HR queues a request on
// Human Resources > Termination Rationale; the collector looks every 5 minutes and runs the oldest Queued request.
// READ ONLY in Cortex and 9mo. Never messages the driver or anyone else. Steps:
//   1. robotTermList (Queued, oldest first; Working with no update for 60+ min goes back to Queued). Mark Working, notes as it goes.
//   2. Cortex Associates (per station, OFFBOARDED included): unique name match -> transporter id. No match -> Failed.
//   3. Safety / Quality: weekly scorecard (da_dsp_station_weekly_performance, 4-week blocks) for the 6-month period, by transporter id.
//   4. Reliability: rosters over the period (scheduled days, worked days, call-outs classified with Grok's classifyCallout).
//   5. Pace: last 90 days of the period (Cortex keeps about 90 days of routes), on the days the driver was scheduled: the driver's
//      Avg stops/hour cards vs all drivers those days; then routes "significantly behind" (Clifford): Cortex recorded a rescue, or
//      the driver's last drop-off ended 60+ minutes after its plan. Up to 5, most recent first, each with a screenshot.
//   6. 9mo: every write-up for the driver.
//   7. Bundle -> PDF (tools/hr-tools/robot/term-pdf/generate.js buildHtml, printed by a separate headless Chrome) -> robotTermUpload
//      (the server saves it to the private Drive folder and emails the requester). Work folder deleted afterwards.
// Nothing about the driver is written that isn't in a source (the generator only prints fixed wording and bundle values).
const fs = require('fs'), path = require('path');
const { STATIONS, env } = require('../config');
const { parts } = require('../time');
const R = require('../hr/rules');
const { fetchRoster, callouts } = require('../hr/roster');
const { hrContext } = require('../hr/context');
const { NineMo, matchPerson, statusLabel, norm } = require('../hr/ninemo');
const TD = require('../hr/term-data');
const GEN = path.join(__dirname, '..', '..', '..', 'tools', 'hr-tools', 'robot', 'term-pdf', 'generate.js');
const PACE_DAYS = 90, MAX_ROUTES = 5, MAX_DAYS_CHECKED = +env('HR_TERM_ROUTE_DAYS', 15), BEHIND_MIN = 60;
// HR_TERM_RESCUE=multi also counts any route with a second driver as a rescue (Clifford's choice; default: only rescues Cortex recorded)
const RESCUE_MULTI = env('HR_TERM_RESCUE') === 'multi';
const BEHIND_DEF = RESCUE_MULTI ? 'the route had a rescue (Cortex recorded one, or a second driver worked the route), or the driver\'s last delivery ended 60+ minutes after its planned time'
  : 'Cortex recorded a rescue on the route, or the driver\'s last delivery ended 60+ minutes after its planned time';

// ---------- dates / weeks ----------
const dow = d => new Date(d + 'T12:00:00Z').getUTCDay();
const sunday = d => R.addDays(d, -dow(d));
function isoWeek(d) {   // ISO week of a date -> 'YYYY-Www'
  const t = new Date(d + 'T12:00:00Z'), day = (t.getUTCDay() + 6) % 7; t.setUTCDate(t.getUTCDate() - day + 3);
  const y = t.getUTCFullYear(), jan4 = new Date(Date.UTC(y, 0, 4, 12)), w = 1 + Math.round(((t - jan4) / 86400000 - 3 + ((jan4.getUTCDay() + 6) % 7)) / 7);
  return `${y}-W${String(w).padStart(2, '0')}`;
}
const amzWeek = d => isoWeek(R.addDays(sunday(d), 1));   // Amazon weeks run Sunday-Saturday, numbered like the ISO week of their Monday
function weekBlocks(from, to, size = 4) {
  const weeks = []; for (let s = sunday(from); s <= to; s = R.addDays(s, 7)) weeks.push(amzWeek(s));
  const out = []; for (let i = 0; i < weeks.length; i += size) out.push([weeks[i], weeks[Math.min(i + size, weeks.length) - 1]]);
  return out;
}
const minusMonths = (d, m) => { const t = new Date(d + 'T12:00:00Z'); t.setUTCMonth(t.getUTCMonth() - m); return t.toISOString().slice(0, 10); };
const etStamp = ms => new Date(ms).toLocaleString('en-US', { timeZone: 'America/New_York', month: 'short', day: 'numeric', year: 'numeric', hour: 'numeric', minute: '2-digit' }) + ' ET';
const hm = (ms, tz) => new Date(ms).toLocaleTimeString('en-US', { timeZone: tz, hour: 'numeric', minute: '2-digit' });

// ---------- matching ----------
function matchAssociate(list, name) {
  const fl = x => { const w = norm(x).split(' '); return w.length > 1 ? w[0] + ' ' + w[w.length - 1] : w[0]; };
  for (const test of [a => norm(a.name) === norm(name), a => fl(a.name) === fl(name)]) {
    const m = list.filter(test); if (m.length === 1) return m[0]; if (m.length > 1) return { ambiguous: m.length };
  }
  return null;
}

// ---------- sections ----------
const SAFETY = [['FICO', 'fico_raw', null], ['Speeding', 'speeding_rate', 'speeding_tier'], ['Seatbelt-Off', 'seatbelt_rate', 'seatbelt_tier'],
  ['Distractions', 'distractions_rate', 'distractions_tier'], ['Sign/Signal', 'sign_signal_violations_rate', 'sign_signal_violations_rate_tier'],
  ['Following Distance', 'following_distance_rate', 'following_distance_tier']];
const QUALITY = [['CDF DPMO', 'cdf_metric_dpmo', 'cdf_dpmo_tier'], ['CED', 'escalations_count', 'ced_tier'], ['RTS', 'rts_metric_adjusted', 'rts_tier'],
  ['DSB', 'dsb_metric_dpmo', 'dsb_tier'], ['POD', 'pod_metric', 'pod_tier'], ['PSB', 'psb_metric', 'psb_tier']];
const has = v => v !== undefined && v !== null && v !== '';
function metricText(row, key, tierKey, label) {
  if (!has(row[key])) return has(row[tierKey]) ? String(row[tierKey]) : undefined;   // missing key = No Data
  let v = row[key]; if (label === 'POD' && Number(v) <= 1) v = (Number(v) * 100).toFixed(1) + '%';
  else if (typeof v === 'number' && !Number.isInteger(v)) v = +v.toFixed(2);
  return String(v) + (tierKey && has(row[tierKey]) ? ' · ' + row[tierKey] : '');
}
function scorecardWeeks(rows, tid, { from, to }) {
  const byWeek = new Map();
  for (const r of rows) {
    if (r.transporter_id !== tid) continue;
    const dd = String(r.data_date || ''), ws = String(r.event_week_start || '').slice(0, 10) || (/^\d{4}-\d{2}-\d{2}/.test(dd) ? sunday(dd.slice(0, 10)) : '');
    const week = /^\d{4}-W\d+$/.test(dd) ? dd : ws ? amzWeek(ws) : dd; if (!week) continue;
    const pick = list => { const m = {}; for (const [l, k, t] of list) { const v = metricText(r, k, t, l); if (v !== undefined) m[l] = v; } return m; };
    byWeek.set(week, { week, weekStart: ws || undefined, overall: { tier: r.da_overall_tier || '', score: has(r.da_overall_score) ? Number(r.da_overall_score) : undefined },
      safety: { tier: '', metrics: pick(SAFETY) }, quality: { tier: '', metrics: pick(QUALITY) } });
  }
  return [...byWeek.values()].filter(w => !w.weekStart || (w.weekStart <= to && R.addDays(w.weekStart, 6) >= from)).sort((a, b) => b.week.localeCompare(a.week));
}

const UNSCHEDULED = /\b(VTO|UNAVAILABLE|TIME OFF|PTO|REQUESTED OFF|DAY OFF)\b/i, OUT = /^(CALL OUT|NCNS)$/i;
function personFor(people, { tid, name }) {
  const all = Object.values(people);
  const byTid = tid ? all.filter(p => p.tid && p.tid === tid) : []; if (byTid.length === 1) return byTid[0];
  const byName = all.filter(p => norm(p.name) === norm(name)); return byName.length === 1 ? byName[0] : null;
}
function reliability(person, from, to) {
  const days = new Set([...Object.keys(person.res || {}), ...Object.keys(person.sh || {})].filter(d => d >= from && d <= to));
  let scheduled = 0, worked = 0; const workedDays = [];
  for (const d of [...days].sort()) {
    const sh = (person.sh[d] || []).filter(s => !s.mappingStatus || String(s.mappingStatus).toUpperCase() === 'ACTIVE');
    const blocks = (person.res[d] || []).filter(s => !UNSCHEDULED.test(s.shiftName || ''));
    const work = sh.filter(s => !UNSCHEDULED.test(s.shiftName || '') && !OUT.test(String(s.shiftName || '').trim()));
    const out = sh.some(s => OUT.test(String(s.shiftName || '').trim()));
    if (!work.length && !blocks.length && !out) continue;
    scheduled++; if (!out) { worked++; workedDays.push(d); }
  }
  const co = { early: 0, late: 0, ncns: 0, walkedOff: 0 }, events = [];
  for (const c of callouts({ x: person }, from, to)) {
    const k = R.classifyCallout(c.comment), key = { ECO: 'early', LCO: 'late', NCNS: 'ncns', WOJ: 'walkedOff' }[k.code] || 'early';
    co[key]++; events.push({ date: c.date, type: k.unclear ? 'Call-out (no reason noted; counted as early)' : k.violation, shift: c.shiftName, comment: c.comment || '' });
  }
  return { section: { period: { from, to }, shiftsScheduled: scheduled, shiftsWorked: worked, callOuts: { total: events.length, ...co }, events,
    notes: 'Scheduled = days with a working shift or work block in the Cortex schedule (VTO and time off not counted). A call-out day counts as scheduled, not worked.' }, workedDays };
}

function paceSummary(days, tid) {   // days: [{date, cards|null}]
  const mine = [], station = [];
  for (const d of days) { if (!d.cards) continue; const m = d.cards.filter(c => c.tid === tid && c.rate > 0); if (!m.length) continue;
    mine.push(...m.map(c => ({ ...c, date: d.date }))); station.push(...d.cards.filter(c => c.rate > 0)); }
  const avg = a => a.length ? +(a.reduce((s, c) => s + c.rate, 0) / a.length).toFixed(1) : null;
  return { driverAverage: avg(mine), stationAverage: avg(station), routesCount: mine.length, driverCards: mine, missingDays: days.filter(d => !d.cards).map(d => d.date) };
}

function writeupItems(rows, users = {}) {
  return rows.map(r => ({ date: String(r.incidentDate || '').slice(0, 10), issuedDate: String(r.sentAt || r.issuedAt || '').slice(0, 10) || undefined,
    area: (r.disciplineAreas || []).join(', '), violation: (r.disciplineSubAreas || []).join(', '), level: r.disciplineType || '',
    status: statusLabel(r.status), issuedBy: (r.coachedBy && (r.coachedBy.fullName || r.coachedBy.name)) || users[r.coachedById] || '',
    description: String(r.description || r.notes || '').trim() })).sort((a, b) => b.date.localeCompare(a.date));
}

// ---------- PDF ----------
async function renderPdf(bundle, outPdf, baseDir) {
  const G = require(GEN), html = G.buildHtml(bundle, baseDir);
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
  let pw; try { pw = require('playwright-core'); } catch (e) { pw = require('playwright'); }
  const opts = { headless: true }; if (env('CHROME_PATH')) opts.executablePath = env('CHROME_PATH'); else if (env('PDF_CHANNEL', 'chrome') !== 'none') opts.channel = env('PDF_CHANNEL', 'chrome');
  const b = await pw.chromium.launch(opts);   // separate from the signed-in profile; JavaScript off, nothing loaded from the network
  try {
    const ctx = await b.newContext({ javaScriptEnabled: false }), page = await ctx.newPage();
    await page.route('**/*', r => r.request().url().startsWith('data:') ? r.continue() : r.abort());
    await page.setContent(html, { waitUntil: 'load' });
    const foot = `<div style="font-family:Helvetica,Arial,sans-serif;font-size:7.5pt;color:#6B7280;width:100%;padding:0 0.6in;display:flex;justify-content:space-between;">` +
      `<span>Prepared by BRDZ HR · Confidential</span><span>${esc(bundle.driver.name)} · ${esc(bundle.requestId || '')}</span>` +
      `<span>Page <span class="pageNumber"></span> of <span class="totalPages"></span></span></div>`;
    await page.pdf({ path: outPdf, format: 'Letter', printBackground: true, displayHeaderFooter: true, headerTemplate: '<div></div>', footerTemplate: foot,
      margin: { top: '0.6in', bottom: '0.75in', left: '0.6in', right: '0.6in' } });
  } finally { await b.close(); }
  return outPdf;
}

// ---------- the job ----------
async function run({ browser, log, dataDir, now = Date.now(), ctx, data = TD, nineOpen = NineMo.open, render = renderPdf }) {
  const { hr, dryRun } = ctx || hrContext({ dataDir, log });
  // stale Working (no update for 60+ min, e.g. the collector restarted mid-run) -> back to Queued
  const working = (await hr.call('robotTermList', { statuses: ['Working'] })).items || [];
  for (const w of working) { const t = Date.parse(w['Updated At'] || w['Started At'] || ''); if (isFinite(t) && now - t > 60 * 60000) await hr.call('robotTermMark', { id: w['Request ID'], status: 'Queued', notes: 'Restarted (previous run stopped)' }); }
  // HR dry run: nothing is marked on the server, so remember which requests were already built here
  const seenFile = path.join(dataDir, 'hr-dry-run', 'term-seen.json');
  const seen = new Set(dryRun ? (() => { try { return JSON.parse(fs.readFileSync(seenFile, 'utf8')); } catch (e) { return []; } })() : []);
  const item = ((await hr.call('robotTermList', { statuses: ['Queued'] })).items || []).find(i => !seen.has(i['Request ID']));
  if (!item) return { idle: true };
  if (dryRun) { seen.add(item['Request ID']); fs.mkdirSync(path.dirname(seenFile), { recursive: true, mode: 0o700 }); fs.writeFileSync(seenFile, JSON.stringify([...seen]), { mode: 0o600 }); }
  const id = item['Request ID'], st = item.Station, name = item.Driver, tz = (STATIONS[st] || {}).tz;
  const mark = (status, notes) => hr.call('robotTermMark', { id, ...(status ? { status } : {}), notes });
  if (!tz) { await mark('Failed', `Unknown station ${st}`); return { failed: 'station' }; }
  const today = parts(now, tz).date;
  const created = String(item['Created At'] || '').slice(0, 10) || today;
  const to = String(item['Period To'] || item['Termination Date'] || created).slice(0, 10), from = String(item['Period From'] || minusMonths(to, 6)).slice(0, 10);
  const reasons = (item.reasons || String(item.Reasons || '').split(/\s*,\s*/)).filter(r => ['Safety', 'Quality', 'Pace', 'Reliability'].includes(r));
  const work = path.join(dataDir, 'term-run', id.replace(/[^\w-]/g, '_')); fs.mkdirSync(work, { recursive: true, mode: 0o700 });
  const sources = [], stamp = () => etStamp(Date.now()), progress = [];
  const note = async s => { progress.push(s); try { await mark(null, progress.join(' · ')); } catch (e) { log('hr-term note: ' + e.message); } };
  log(`hr-term ${id}: ${st}, ${reasons.join('/') || 'no reasons'}, ${from}..${to}`);
  try {
    await mark('Working', 'Started');
    // 2. driver
    const assoc = await data.associates(browser, st);
    const a = matchAssociate(assoc, name);
    if (!a || a.ambiguous) throw new Error(a ? `driver name matches ${a.ambiguous} people in Cortex Associates (${st})` : `driver not matched in Cortex Associates (${st})`);
    sources.push({ name: 'Cortex › Associates', detail: 'name and transporter ID', retrievedAt: stamp() });
    const bundle = { requestId: id, requestedBy: item['Requested By'] || '', generatedAt: etStamp(now), requesterNote: item.Note || '',
      driver: { name: a.name, station: st, transporterId: a.tid, ...(item['Termination Date'] ? { terminationDate: String(item['Termination Date']).slice(0, 10) } : {}) },
      reasons, period: { from, to } };
    // 4. roster (needed for reliability and for which days to read pace)
    const ros = await fetchRoster(browser, st, from, to);
    if (ros.signIn) throw new Error('SIGNIN');
    const person = personFor(ros.people, { tid: a.tid, name: a.name });
    const rel = person ? reliability(person, from, to) : null;
    if (reasons.includes('Reliability')) {
      if (rel) { bundle.reliability = rel.section; sources.push({ name: 'Cortex › Scheduling (weekly rosters)', range: `${from} to ${to}`, retrievedAt: stamp() }); }
      await note(rel ? `Schedule: ${rel.section.shiftsScheduled} days, ${rel.section.callOuts.total} call-outs` : 'Schedule: driver not found in the rosters');
    }
    // 3. scorecard
    if (reasons.includes('Safety') || reasons.includes('Quality')) {
      const rows = await data.scorecard(browser, st, weekBlocks(from, to));
      const weeks = scorecardWeeks(rows, a.tid, { from, to });
      if (weeks.length) {
        bundle.scorecard = { period: { from: weeks[weeks.length - 1].weekStart || from, to: weeks[0].weekStart ? R.addDays(weeks[0].weekStart, 6) : to }, weeks,
          metricNotes: { safety: 'Values as shown in Cortex, with the metric tier after the dot. Weeks with no scorecard row for the driver are left out.', quality: 'Values as shown in Cortex, with the metric tier after the dot. POD shown as a percentage.' } };
        if (!reasons.includes('Safety')) weeks.forEach(w => delete w.safety);
        if (!reasons.includes('Quality')) weeks.forEach(w => delete w.quality);
      }
      sources.push({ name: 'Cortex › Performance › weekly DA scorecard', detail: 'da_dsp_station_weekly_performance', range: `${from} to ${to}`, retrievedAt: stamp() });
      await note(`Scorecard: ${weeks.length} weeks`);
    }
    // 5. pace
    if (reasons.includes('Pace')) {
      const yesterday = R.addDays(today, -1), pFrom = [from, R.addDays(today, -(PACE_DAYS - 1))].sort()[1], pTo = to < yesterday ? to : yesterday;
      const dayList = (rel ? rel.workedDays : []).filter(d => d >= pFrom && d <= pTo);
      const days = [];
      for (const d of dayList) days.push({ date: d, cards: await data.paceDay(browser, st, d).catch(e => { if (e.message === 'SIGNIN') throw e; return null; }) });
      const p = paceSummary(days, a.tid);
      await note(`Pace: ${p.routesCount} route days read`);
      const flagged = []; let checked = 0;
      if (env('HR_TERM_ROUTES', '1') !== '0') {
        for (const day of [...new Set(p.driverCards.map(c => c.date))].sort().reverse()) {
          if (flagged.length >= MAX_ROUTES || checked >= MAX_DAYS_CHECKED) break;
          checked++;
          const routes = await data.routesOfDay(browser, st, day, a.tid).catch(e => { if (e.message === 'SIGNIN') throw e; return []; });
          for (const r of routes) {
            if (flagged.length >= MAX_ROUTES) break;
            const shot = path.join(work, `route-${day}-${String(r.routeCode || r.routeId).replace(/[^\w-]/g, '_')}.png`);
            const det = await data.routeDetail(browser, st, day, r.routeId, a.tid, { shotPath: shot, oneDriver: r.drivers <= 1 }).catch(e => { if (e.message === 'SIGNIN') throw e; return null; });
            const late = det && det.behindMin >= BEHIND_MIN, rescued = r.rescue || (RESCUE_MULTI && r.drivers > 1);
            if (!late && !rescued) { if (det && det.shot) fs.rmSync(det.shot, { force: true }); continue; }
            flagged.push({ date: day, route: r.routeCode || '', stops: det ? det.stops : undefined,
              planned: det ? 'Last delivery planned ' + hm(det.planned, tz) : '', actual: det ? 'Last delivery done ' + hm(det.actual, tz) : '',
              behindBy: det ? (det.behindMin >= 0 ? `${det.behindMin} min` : 'on time') : '—', rescue: r.rescue ? 'Rescue recorded in Cortex' : rescued ? `${r.drivers} drivers on this route` : undefined,
              notes: r.drivers > 1 ? `${r.drivers} drivers on this route in Cortex` : undefined,
              screenshots: det && det.shot && fs.existsSync(det.shot) ? [{ path: path.basename(det.shot), caption: 'Cortex route detail', capturedAt: stamp() }] : [] });
          }
        }
      }
      bundle.pace = { unit: 'stops/hour', higherIsBetter: true, driverAverage: p.driverAverage, stationAverage: p.stationAverage, routesCount: p.routesCount,
        averageMethod: 'Driver: average of the driver\'s daily "Avg stops/hour" in Cortex across the days they worked in the pace period. Station: average of all drivers\' daily figures on those same days.',
        period: { from: pFrom, to: pTo }, coverageNote: 'Cortex route history only goes back about 90 days, so pace and route evidence covers the last 90 days of the review period.',
        behindDefinition: BEHIND_DEF, routes: flagged,
        notes: [p.missingDays.length ? `Cortex showed no pace data for ${p.missingDays.length} of the driver's scheduled days; they are left out.` : '',
          `Routes checked for "significantly behind": the driver's routes on their ${checked} most recent working days in the pace period.`].filter(Boolean).join(' ') };
      sources.push({ name: 'Cortex › Operations › Delivery (DA daily pace, route list, route detail)', range: `${pFrom} to ${pTo}`, retrievedAt: stamp() });
      await note(`Pace: ${flagged.length} routes flagged`);
    }
    // 6. 9mo (always)
    try {
      const n = await nineOpen(browser);
      try {
        const people = await n.people(), p = matchPerson(people, { name: a.name, tid: a.tid, station: st });
        if (!p) bundle.writeups = { source: '9MO', items: [], period: { from, to }, coverageNote: 'Driver not matched in 9MO by transporter ID or name.' };
        else {
          const users = {}; for (const u of [].concat((await n.users().catch(() => [])) || [])) if (u && u.id) users[u.id] = u.fullName || [u.firstName, u.lastName].filter(Boolean).join(' ');
          const items = writeupItems(await n.disciplines({ driverId: p.id }), users).filter(x => x.status !== 'Draft');
          bundle.writeups = { source: '9MO', items, period: { from, to }, ...(items.some(x => x.date && x.date < from) ? { coverageNote: 'Includes every 9MO record for the driver, also ones before the review period.' } : {}) };
        }
        sources.push({ name: '9MO › Coaching & Discipline', detail: 'all records for the driver', retrievedAt: stamp() });
      } finally { await n.close(); }
      await note(`9MO: ${(bundle.writeups.items || []).length} records`);
    } catch (e) { if (e.message === '9MO_SIGNIN') log('hr-term: 9mo sign-in needed'); await note('9MO not read (' + (e.message === '9MO_SIGNIN' ? 'sign-in needed' : e.message) + ')'); }
    bundle.sources = sources;
    // 7. build, check, upload
    const G = require(GEN), v = G.validate(bundle);
    if (v && v.errors && v.errors.length) throw new Error('bundle check: ' + v.errors.join('; '));
    fs.writeFileSync(path.join(work, 'bundle.json'), JSON.stringify(bundle, null, 1), { mode: 0o600 });
    const pdf = path.join(work, `${id}.pdf`);
    await render(bundle, pdf, work);
    const summary = [bundle.scorecard ? `Scorecard ${bundle.scorecard.weeks.length} wks` : '', bundle.reliability ? `Schedule ${bundle.reliability.callOuts.total} call-outs` : '',
      bundle.pace ? `Pace ${bundle.pace.routes.length} routes` : '', bundle.writeups ? `9MO ${bundle.writeups.items.length} records` : ''].filter(Boolean).join(', ');
    const up = await hr.call('robotTermUpload', { id, pdfBase64: fs.readFileSync(pdf).toString('base64'), notes: summary });
    log(`hr-term ${id}: ${up.dryRun ? 'DRY RUN, PDF kept in ' + work : 'Ready' + (up.emailed === false ? ' (EMAIL FAILED)' : ', emailed')}; ${summary}`);
    if (!up.dryRun) fs.rmSync(work, { recursive: true, force: true });   // personnel data: gone once uploaded
    return { id, ready: !up.dryRun, emailed: up.emailed, summary, dryRun };
  } catch (e) {
    const msg = e.message === 'SIGNIN' ? 'Cortex needs a sign-in on the Mac mini; queue it again after signing in' : e.message;
    log(`hr-term ${id}: FAILED ${msg}`);
    try { await mark('Failed', msg); } catch (x) { log('hr-term mark: ' + x.message); }
    if (!dryRun) fs.rmSync(work, { recursive: true, force: true });
    return { id, failed: msg, signIn: e.message === 'SIGNIN' };
  }
}

// Driver list for the HR page's driver search (ROBOT.md step 10): Cortex Associates per station, name + transporter id + status only.
async function drivers({ browser, log, dataDir, ctx, data = TD }) {
  const { hr } = ctx || hrContext({ dataDir, log }); const out = {};
  for (const st of Object.keys(STATIONS)) {
    const list = await data.associates(browser, st);
    if (!list.length) { log(`hr-drivers ${st}: Associates came back empty, not sent`); continue; }
    const drivers = list.map(a => ({ name: a.name, transporterId: a.tid, status: /^ACTIVE$/i.test(a.status) ? 'Active' : 'Inactive' }));
    const r = await hr.call('robotDriversUpsert', { station: st, source: 'Cortex Associates', drivers, markMissingInactive: true });
    out[st] = drivers.length; log(`hr-drivers ${st}: ${drivers.length} drivers` + (r.dryRun ? ' (HR dry run)' : `, +${r.added || 0} ~${r.updated || 0} inactive ${r.inactivated || 0}`));
  }
  return out;
}
module.exports = { run, drivers, renderPdf, scorecardWeeks, reliability, paceSummary, writeupItems, weekBlocks, amzWeek, matchAssociate, personFor, BEHIND_DEF };
