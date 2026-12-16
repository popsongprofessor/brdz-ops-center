#!/usr/bin/env node
/* BRDZ HR · Termination Rationale PDF generator (1.3.0)
 *
 *   node generate.js --bundle <evidence.json> --out <file.pdf> [--html <file.html>] [--chrome /usr/bin/google-chrome]
 *
 * Input: an evidence bundle (see BUNDLE.md / example/example-bundle.json). Output: a PDF rendered from HTML with headless Chrome.
 * Rules: every statement in the PDF comes from the bundle or is arithmetic on it (counts, averages, differences). No wording
 * about the driver is invented here. Missing evidence is stated as missing, never filled in. Tables are newest first.
 */
'use strict';
const fs = require('fs'), path = require('path');

const REASONS = ['Safety', 'Quality', 'Pace', 'Reliability'];
const TIER_ORDER = ['Fantastic Plus', 'Fantastic', 'Great', 'Fair', 'Poor'];

/* ---------- helpers ---------- */
const esc = (s) => String(s === undefined || s === null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const has = (v) => v !== undefined && v !== null && v !== '';
const num = (v) => (typeof v === 'number' && isFinite(v) ? v : (typeof v === 'string' && v.trim() !== '' && isFinite(+v) ? +v : null));
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const DOW = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
function fmtDate(s, withDow) {
  const m = String(s || '').match(/^(\d{4})-(\d{2})-(\d{2})/); if (!m) return esc(s || '—');
  const d = new Date(Date.UTC(+m[1], +m[2] - 1, +m[3]));
  return (withDow ? DOW[d.getUTCDay()] + ' ' : '') + MONTHS[+m[2] - 1] + ' ' + (+m[3]) + ', ' + m[1];
}
function fmtNum(v, dp) { const n = num(v); if (n === null) return has(v) ? esc(v) : '—'; return n.toLocaleString('en-US', { minimumFractionDigits: dp || 0, maximumFractionDigits: dp === undefined ? 2 : dp }); }
const byDateDesc = (key) => (a, b) => String(b[key] || '').localeCompare(String(a[key] || ''));
const plural = (n, one, many) => n + ' ' + (n === 1 ? one : (many || one + 's'));
function tierClass(t) { t = String(t || '').toLowerCase(); return /poor/.test(t) ? 'poor' : /fair/.test(t) ? 'fair' : /great/.test(t) ? 'great' : /fantastic/.test(t) ? 'fant' : ''; }
function tierCell(t, score) { return '<td class="tier ' + tierClass(t) + '">' + esc(has(t) ? t : '—') + (has(score) ? '<span class="sc">' + fmtNum(score, 2) + '</span>' : '') + '</td>'; }
function tierCounts(weeks, part) {
  const c = {}; weeks.forEach((w) => { const t = w[part] && w[part].tier; if (has(t)) c[t] = (c[t] || 0) + 1; });
  const keys = Object.keys(c).sort((a, b) => (TIER_ORDER.indexOf(a) + 99 * (TIER_ORDER.indexOf(a) < 0)) - (TIER_ORDER.indexOf(b) + 99 * (TIER_ORDER.indexOf(b) < 0)));
  return keys.map((k) => k + ' ' + c[k]).join(', ');
}
function imgData(p, baseDir) {
  const abs = path.isAbsolute(p) ? p : path.join(baseDir, p);
  if (!fs.existsSync(abs)) throw new Error('Screenshot not found: ' + abs);
  const ext = path.extname(abs).toLowerCase(), mime = ext === '.png' ? 'image/png' : (ext === '.jpg' || ext === '.jpeg') ? 'image/jpeg' : ext === '.webp' ? 'image/webp' : null;
  if (!mime) throw new Error('Unsupported screenshot type (png/jpg/webp): ' + abs);
  return 'data:' + mime + ';base64,' + fs.readFileSync(abs).toString('base64');
}

/* ---------- validation ---------- */
function validate(b) {
  const errors = [], warnings = [];
  if (!b || typeof b !== 'object') return { errors: ['bundle is not an object'], warnings };
  if (!b.driver || !has(b.driver.name)) errors.push('driver.name is required');
  if (!b.driver || !/^DII[45]$/.test(String(b.driver.station || ''))) errors.push('driver.station must be DII4 or DII5');
  if (!Array.isArray(b.reasons) || !b.reasons.length) errors.push('reasons must list at least one of ' + REASONS.join(', '));
  else b.reasons.forEach((r) => { if (REASONS.indexOf(r) < 0) errors.push('unknown reason: ' + r); });
  if (!b.period || !/^\d{4}-\d{2}-\d{2}$/.test(String(b.period.from || '')) || !/^\d{4}-\d{2}-\d{2}$/.test(String(b.period.to || ''))) errors.push('period.from / period.to must be YYYY-MM-DD');
  const rs = b.reasons || [];
  if ((rs.indexOf('Safety') >= 0 || rs.indexOf('Quality') >= 0) && !(b.scorecard && (b.scorecard.weeks || []).length)) warnings.push('Safety/Quality selected but scorecard.weeks is empty');
  if (rs.indexOf('Pace') >= 0 && !b.pace) warnings.push('Pace selected but no pace data');
  if (rs.indexOf('Reliability') >= 0 && !b.reliability) warnings.push('Reliability selected but no reliability data');
  if (rs.indexOf('Pace') >= 0 && b.pace && num(b.pace.stationAverage) === null) warnings.push('Pace: stationAverage missing (the PDF must show driver vs station average)');
  if (rs.indexOf('Pace') >= 0 && b.pace && num(b.pace.driverAverage) === null) warnings.push('Pace: driverAverage missing');
  [['scorecard', b.scorecard], ['pace', b.pace], ['reliability', b.reliability], ['writeups', b.writeups]].forEach(([k, sec]) => {
    const pr = sec && sec.period; if (!pr) return;
    if (!/^\d{4}-\d{2}-\d{2}$/.test(String(pr.from || '')) || !/^\d{4}-\d{2}-\d{2}$/.test(String(pr.to || ''))) errors.push(k + '.period.from / .to must be YYYY-MM-DD');
  });
  if (b.pace && (b.pace.routes || []).length > 5) warnings.push('Pace: more than 5 significantly-behind routes (Job E uses up to the 5 most recent)');
  if (!b.writeups) warnings.push('no writeups block (the PDF will say none were included)');
  return { errors, warnings };
}

/* ---------- coverage (actual date range of each section) ---------- */
const COV_LABEL = { scorecard: 'Scorecard (Safety / Quality)', pace: 'Pace and route history', reliability: 'Reliability (schedule / rosters)', writeups: '9MO write-ups' };
function addDaysIso(s, n) { const d = new Date(String(s).slice(0, 10) + 'T00:00:00Z'); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); }
/** section.period if given; scorecard falls back to its weeks (first week start .. last week start + 6 days). */
function coverageOf(b, key) {
  const sec = b[key]; if (!sec) return null;
  if (sec.period && sec.period.from && sec.period.to) return { from: sec.period.from, to: sec.period.to, note: sec.period.note || '' };
  if (key === 'scorecard') {
    const starts = (sec.weeks || []).map((w) => String(w.weekStart || '')).filter((x) => /^\d{4}-\d{2}-\d{2}$/.test(x)).sort();
    if (starts.length) return { from: starts[0], to: addDaysIso(starts[starts.length - 1], 6), note: 'weeks with scorecard data' };
  }
  return null;
}
function coverageKeys(b) {
  const r = b.reasons || [], keys = [];
  if ((r.indexOf('Safety') >= 0 || r.indexOf('Quality') >= 0) && b.scorecard) keys.push('scorecard');
  if (r.indexOf('Pace') >= 0 && b.pace) keys.push('pace');
  if (r.indexOf('Reliability') >= 0 && b.reliability) keys.push('reliability');
  if (b.writeups) keys.push('writeups');
  return keys;
}
function coverageLine(b, key) {
  const c = coverageOf(b, key);
  return c ? `<p class="small cov">Date range covered: ${fmtDate(c.from)} to ${fmtDate(c.to)}${c.note ? ' (' + esc(c.note) + ')' : ''}.</p>` : '';
}

/* ---------- sections ---------- */
function summaryItems(b) {
  const items = [], sc = (b.scorecard && b.scorecard.weeks) || [];
  const range = (ws) => ws.length ? ' (' + fmtDate(ws[ws.length - 1].weekStart || ws[ws.length - 1].week) + ' to ' + fmtDate(ws[0].weekStart || ws[0].week) + ')' : '';
  const weeks = sc.slice().sort(byDateDesc('weekStart'));
  b.reasons.forEach((r) => {
    if (r === 'Safety' || r === 'Quality') {
      const part = r.toLowerCase();
      const ws = weeks.filter((w) => w[part] && has(w[part].tier));
      items.push(ws.length ? `<b>${r}:</b> Cortex scorecard ${part} tier for ${plural(ws.length, 'week')}${range(ws)}: ${esc(tierCounts(ws, part))}.`
        : `<b>${r}:</b> No scorecard ${part} data was included in this evidence bundle.`);
    } else if (r === 'Pace') {
      const p = b.pace; if (!p) { items.push('<b>Pace:</b> No pace data was included in this evidence bundle.'); return; }
      const d = num(p.driverAverage), s = num(p.stationAverage), u = esc(p.unit || '');
      let t = '<b>Pace:</b> ';
      if (d !== null) t += `Average pace ${fmtNum(d, 1)} ${u}` + (has(p.routesCount) ? ` over ${plural(num(p.routesCount) || 0, 'route')}` : '');
      if (d !== null && s !== null && s !== 0) { const pct = Math.abs((d - s) / s * 100), worse = p.higherIsBetter === false ? d > s : d < s; t += `; station average ${fmtNum(s, 1)} ${u} (${fmtNum(pct, 0)}% ${worse ? 'below' : 'above'} station average)`; }
      const n = (p.routes || []).length; if (n) t += `. ${plural(n, 'route')} significantly behind ${p.behindDefinition ? '(' + esc(p.behindDefinition) + ')' : ''} documented below`;
      items.push(t + '.');
    } else if (r === 'Reliability') {
      const q = b.reliability; if (!q) { items.push('<b>Reliability:</b> No schedule/reliability data was included in this evidence bundle.'); return; }
      const sch = num(q.shiftsScheduled), wk = num(q.shiftsWorked), co = q.callOuts || {}, ev = q.events || [];
      const total = num(co.total) !== null ? num(co.total) : ev.length;
      let t = '<b>Reliability:</b> ';
      if (sch !== null) t += `${plural(sch, 'shift')} scheduled` + (wk !== null ? `, ${wk} worked (${fmtNum(sch ? wk / sch * 100 : 0, 0)}%)` : '') + '; ';
      t += `${plural(total, 'call-out')}`;
      const parts = [['early', 'early'], ['late', 'late'], ['ncns', 'no-call/no-show'], ['walkedOff', 'walked off']].filter(([k]) => num(co[k])).map(([k, l]) => co[k] + ' ' + l);
      if (parts.length) t += ' (' + parts.join(', ') + ')';
      items.push(t + '.');
    }
  });
  const w = (b.writeups && b.writeups.items) || [];
  items.push(`<b>9MO write-ups:</b> ${w.length ? plural(w.length, 'write-up') + ' on record in the period' : 'None were included in this evidence bundle'}.`);
  return items;
}
function scorecardSection(b, part) {
  const title = part === 'safety' ? 'Safety' : 'Quality';
  const sc = b.scorecard || {}, weeks = (sc.weeks || []).filter((w) => w[part]).slice().sort(byDateDesc('weekStart'));
  let h = `<section class="reason"><h2>${title}: Cortex driver scorecard</h2>`;
  if (!weeks.length) return h + `<p class="missing">No scorecard ${part} data was included in this evidence bundle.</p></section>`;
  const metrics = []; weeks.forEach((w) => Object.keys((w[part] && w[part].metrics) || {}).forEach((k) => { if (metrics.indexOf(k) < 0) metrics.push(k); }));
  h += `<p class="lead">${plural(weeks.length, 'week')} of scorecard data, most recent first. Tier counts: ${esc(tierCounts(weeks, part))}.</p>` + coverageLine(b, 'scorecard');
  if (sc.metricNotes && sc.metricNotes[part]) h += `<p class="note">${esc(sc.metricNotes[part])}</p>`;
  h += '<table><thead><tr><th>Week</th><th>Overall</th><th>' + title + '</th>' + metrics.map((m) => '<th>' + esc(m) + '</th>').join('') + '</tr></thead><tbody>' +
    weeks.map((w) => '<tr><td class="nowrap">' + esc(w.week || '') + (w.weekStart ? '<span class="sub">' + fmtDate(w.weekStart) + '</span>' : '') + '</td>' +
      tierCell(w.overall && w.overall.tier, w.overall && w.overall.score) + tierCell(w[part].tier, w[part].score) +
      metrics.map((m) => '<td class="num">' + (has(w[part].metrics && w[part].metrics[m]) ? esc(w[part].metrics[m]) : '—') + '</td>').join('') + '</tr>').join('') + '</tbody></table>';
  return h + '</section>';
}
function paceSection(b, baseDir) {
  const p = b.pace; let h = '<section class="reason"><h2>Pace</h2>';
  if (!p) return h + '<p class="missing">No pace data was included in this evidence bundle.</p></section>';
  const d = num(p.driverAverage), s = num(p.stationAverage), u = esc(p.unit || '');
  const rows = [['Driver average pace', d !== null ? fmtNum(d, 1) + ' ' + u : '—'],
    ['Station average pace (all drivers, same days)', s !== null ? fmtNum(s, 1) + ' ' + u : '—']];
  if (p.averageMethod) rows.push(['How the averages are calculated', esc(p.averageMethod)]);
  if (d !== null && s !== null && s !== 0) { const diff = d - s, pct = diff / s * 100; rows.push(['Difference', (diff > 0 ? '+' : '') + fmtNum(diff, 1) + ' ' + u + ' (' + (pct > 0 ? '+' : '') + fmtNum(pct, 0) + '%)']); }
  if (has(p.routesCount)) rows.push(['Routes in the average', fmtNum(p.routesCount)]);
  { const c = coverageOf(b, 'pace'); if (c) rows.push(['Pace period (date range covered)', fmtDate(c.from) + ' to ' + fmtDate(c.to) + (c.note ? ' (' + esc(c.note) + ')' : '')]); }
  if (p.behindDefinition) rows.push(['“Significantly behind” means', esc(p.behindDefinition)]);
  h += '<table class="kv"><tbody>' + rows.map(([k, v]) => '<tr><th>' + k + '</th><td>' + v + '</td></tr>').join('') + '</tbody></table>';
  if (p.notes) h += `<p class="note">${esc(p.notes)}</p>`;
  const routes = (p.routes || []).slice().sort(byDateDesc('date'));
  if (routes.length) {
    h += '<h3>Routes significantly behind (most recent first)</h3><table><thead><tr><th>Date</th><th>Route</th><th class="num">Stops</th><th>Planned</th><th>Actual / status</th><th>Behind by</th><th>Notes</th></tr></thead><tbody>' +
      routes.map((r) => `<tr><td class="nowrap">${fmtDate(r.date, true)}</td><td class="nowrap">${esc(r.route || '—')}</td><td class="num">${has(r.stops) ? fmtNum(r.stops) : '—'}</td><td>${esc(r.planned || '—')}</td><td>${esc(r.actual || '—')}</td><td class="bad">${esc(r.behindBy || '—')}</td><td>${r.rescue ? '<b>Rescue:</b> ' + esc(r.rescue === true ? 'yes' : r.rescue) + (r.notes ? '<br>' : '') : ''}${esc(r.notes || '')}</td></tr>`).join('') + '</tbody></table>';
    const shots = []; routes.forEach((r) => (r.screenshots || []).forEach((sh) => shots.push({ r, sh: typeof sh === 'string' ? { path: sh } : sh })));
    if (shots.length) h += '<h3>Route screenshots</h3>' + shots.map(({ r, sh }, i) =>
      `<figure><img src="${imgData(sh.path, baseDir)}" alt=""><figcaption>Figure ${i + 1}. ${fmtDate(r.date, true)} · ${esc(r.route || '')}${sh.caption ? ' · ' + esc(sh.caption) : ''}${sh.capturedAt ? ' · captured ' + esc(sh.capturedAt) : ''}</figcaption></figure>`).join('');
  } else h += '<p class="note">No individual routes were flagged as significantly behind in this evidence bundle.</p>';
  return h + '</section>';
}
function reliabilitySection(b) {
  const q = b.reliability; let h = '<section class="reason"><h2>Reliability: schedule and call-outs</h2>';
  if (!q) return h + '<p class="missing">No schedule/reliability data was included in this evidence bundle.</p></section>';
  const sch = num(q.shiftsScheduled), wk = num(q.shiftsWorked), co = q.callOuts || {}, ev = (q.events || []).slice().sort(byDateDesc('date'));
  const total = num(co.total) !== null ? num(co.total) : ev.length;
  const rows = [];
  { const c = coverageOf(b, 'reliability'); if (c) rows.push(['Schedule period (date range covered)', fmtDate(c.from) + ' to ' + fmtDate(c.to) + (c.note ? ' (' + esc(c.note) + ')' : '')]); }
  if (sch !== null) rows.push(['Shifts scheduled', fmtNum(sch)]);
  if (wk !== null) rows.push(['Shifts worked', fmtNum(wk) + (sch ? ' (' + fmtNum(wk / sch * 100, 0) + '% of scheduled)' : '')]);
  rows.push(['Call-outs (total)', fmtNum(total) + (sch ? ' (' + fmtNum(total / sch * 100, 0) + '% of scheduled shifts)' : '')]);
  [['early', 'Early call-outs'], ['late', 'Late call-outs'], ['ncns', 'No-call/no-show'], ['walkedOff', 'Walked off / route abandoned'], ['other', 'Other / unclassified']].forEach(([k, l]) => { if (has(co[k])) rows.push([l, fmtNum(co[k])]); });
  (q.extraStats || []).forEach((x) => rows.push([esc(x.label), esc(x.value)]));
  h += '<table class="kv"><tbody>' + rows.map(([k, v]) => '<tr><th>' + k + '</th><td>' + v + '</td></tr>').join('') + '</tbody></table>';
  if (q.notes) h += `<p class="note">${esc(q.notes)}</p>`;
  if (ev.length) h += '<h3>Call-out log (most recent first)</h3><table><thead><tr><th>Date</th><th>Type</th><th>Shift</th><th>Dispatch note (as recorded in Cortex)</th></tr></thead><tbody>' +
    ev.map((e) => `<tr><td class="nowrap">${fmtDate(e.date, true)}</td><td class="nowrap">${esc(e.type || '—')}</td><td>${esc(e.shift || '')}</td><td>${esc(e.comment || '')}</td></tr>`).join('') + '</tbody></table>';
  return h + '</section>';
}
function writeupsSection(b) {
  const w = b.writeups || {}, items = (w.items || []).slice().sort(byDateDesc('date'));
  let h = '<section class="reason"><h2>9MO write-up history</h2>';
  if (!items.length) return h + '<p class="missing">' + (b.writeups ? 'No 9MO write-ups were found for this driver in the period.' : 'No 9MO write-up data was included in this evidence bundle.') + '</p></section>';
  h += `<p class="lead">${plural(items.length, 'write-up')} recorded in 9MO, most recent first.</p>` + coverageLine(b, 'writeups');
  h += '<table><thead><tr><th>Incident date</th><th>Area / violation</th><th>Level</th><th>Status</th><th>Issued by</th><th>Description (as recorded in 9MO)</th></tr></thead><tbody>' +
    items.map((x) => `<tr><td class="nowrap">${fmtDate(x.date)}${x.issuedDate ? '<span class="sub">issued ' + fmtDate(x.issuedDate) + '</span>' : ''}</td><td>${esc(x.area || '')}${x.violation ? '<span class="sub">' + esc(x.violation) + '</span>' : ''}</td><td>${esc(x.level || '—')}</td><td>${esc(x.status || '—')}</td><td>${esc(x.issuedBy || '—')}</td><td>${esc(x.description || '')}</td></tr>`).join('') + '</tbody></table>';
  return h + '</section>';
}

/* keep a heading on the same page as the block right after it (Chrome ignores break-after:avoid in some layouts) */
function keepHeadings(h) {
  return h.replace(/(<h[23]>[^<]*<\/h[23]>)(<p class="(?:lead|missing|note)">[\s\S]*?<\/p>|<table class="kv">[\s\S]*?<\/table>|<figure>[\s\S]*?<\/figure>)/g, '<div class="keep">$1$2</div>');
}
/* ---------- document ---------- */
function buildHtml(b, baseDir) {
  const v = validate(b); if (v.errors.length) throw new Error('Invalid bundle: ' + v.errors.join('; '));
  baseDir = baseDir || process.cwd();
  const dr = b.driver, reasons = REASONS.filter((r) => b.reasons.indexOf(r) >= 0);
  b = Object.assign({}, b, { reasons });
  const info = [['Driver', esc(dr.name)], ['Transporter ID', esc(dr.transporterId || '—')], ['Station', esc(dr.station)], ['Position', esc(dr.position || '—')],
    ['Hire date', dr.hireDate ? fmtDate(dr.hireDate) : '—'], ['Termination date', dr.terminationDate ? fmtDate(dr.terminationDate) : '—'],
    ['Review period', fmtDate(b.period.from) + ' to ' + fmtDate(b.period.to)], ['Reasons reviewed', esc(reasons.join(', '))],
    ['Request', esc(b.requestId || '—')], ['Requested by', esc(b.requestedBy || '—')], ['Prepared', esc(b.generatedAt || '—')]];
  let body = '';
  if (b.example) body += '<div class="example">EXAMPLE · FAKE DATA · NOT A REAL DRIVER</div>';
  body += `<header class="doc"><div><div class="co">${esc((b.company && b.company.name) || 'Big Red Delivery (BRDZ)')}</div><h1>Termination Rationale</h1>
    <div class="subt">Documentation of performance and conduct records supporting a for-cause separation</div></div><div class="conf">Confidential<br>personnel record</div></header>`;
  body += '<table class="info"><tbody>' + [0, 2, 4, 6, 8, 10].map((i) => '<tr>' + [info[i], info[i + 1]].filter(Boolean).map(([k, v2]) => '<th>' + k + '</th><td>' + v2 + '</td>').join('') + '</tr>').join('') + '</tbody></table>';
  body += '<section class="summary"><h2>Summary of termination reasons</h2><ul>' + summaryItems(b).map((x) => '<li>' + x + '</li>').join('') + '</ul>';
  if (b.terminationReasonText) body += `<p class="note"><b>Reason recorded by HR:</b> ${esc(b.terminationReasonText)}</p>`;
  if (b.requesterNote) body += `<p class="note"><b>Note from the requester:</b> ${esc(b.requesterNote)}</p>`;
  body += '<p class="small">Each section below lists the records as they appear in the source systems. Counts and percentages are calculated from those records.</p></section>';
  reasons.forEach((r) => { body += r === 'Safety' ? scorecardSection(b, 'safety') : r === 'Quality' ? scorecardSection(b, 'quality') : r === 'Pace' ? paceSection(b, baseDir) : reliabilitySection(b); });
  body += writeupsSection(b);
  const src = (b.sources || []);
  const cov = coverageKeys(b).map((k) => [COV_LABEL[k], coverageOf(b, k), (b[k] && b[k].coverageNote) || '']);
  body += '<section class="sources"><h2>Data sources and date range</h2>';
  if (cov.length) body += '<table class="covtab"><thead><tr><th>Section</th><th>Date range covered</th><th>Note</th></tr></thead><tbody>' +
    cov.map(([l, c, n]) => `<tr><td>${esc(l)}</td><td class="nowrap">${c ? fmtDate(c.from) + ' to ' + fmtDate(c.to) + (c.note ? '<span class="sub">' + esc(c.note) + '</span>' : '') : 'not stated'}</td><td>${esc(n)}</td></tr>`).join('') + '</tbody></table>';
  body += '<ol>' +
    (src.length ? src.map((s) => `<li><b>${esc(s.name)}</b>${s.detail ? ': ' + esc(s.detail) : ''}${s.range ? ' · ' + esc(s.range) : ''}${s.retrievedAt ? ' · retrieved ' + esc(s.retrievedAt) : ''}</li>`).join('') : '<li>No source list was included in this evidence bundle.</li>') +
    `</ol><p class="small">Review period: ${fmtDate(b.period.from)} to ${fmtDate(b.period.to)}${b.period.note ? ' (' + esc(b.period.note) + ')' : ''}. Records outside the period are not included unless noted. Prepared by BRDZ HR${b.preparedWith ? ' with ' + esc(b.preparedWith) : ''}.</p></section>`;
  body = keepHeadings(body);
  return `<!doctype html><html><head><meta charset="utf-8"><title>Termination Rationale - ${esc(dr.name)}</title><style>${CSS}</style></head><body>${body}</body></html>`;
}
const CSS = `
  @page { size: Letter; margin: 0.6in 0.6in 0.75in; }
  * { box-sizing: border-box; }
  body { font-family: "Helvetica Neue", Helvetica, Arial, "Liberation Sans", sans-serif; font-size: 10pt; color: #1A1A1A; line-height: 1.4; margin: 0; }
  .example { border: 2px dashed #B91C1C; color: #B91C1C; font-weight: 800; text-align: center; padding: 5px; margin-bottom: 12px; letter-spacing: .08em; font-size: 9.5pt; }
  header.doc { display: flex; justify-content: space-between; align-items: flex-end; border-bottom: 3px solid #C8102E; padding-bottom: 8px; margin-bottom: 12px; }
  .co { color: #C8102E; font-weight: 800; font-size: 10pt; letter-spacing: .04em; text-transform: uppercase; }
  h1 { font-size: 21pt; margin: 2px 0 0; }
  .subt { color: #6B7280; font-size: 9.5pt; }
  .conf { text-align: right; font-size: 8.5pt; color: #6B7280; text-transform: uppercase; letter-spacing: .06em; font-weight: 700; }
  h2 { font-size: 13pt; margin: 18px 0 6px; padding-bottom: 3px; border-bottom: 1px solid #E5E7EB; color: #111; }
  h3 { font-size: 10.5pt; margin: 12px 0 5px; }
  h2, h3 { break-after: avoid; page-break-after: avoid; }
  .keep { break-inside: avoid; page-break-inside: avoid; }
  table { width: 100%; border-collapse: collapse; margin: 4px 0 8px; font-size: 9pt; page-break-inside: auto; }
  tr { page-break-inside: avoid; }
  thead { display: table-header-group; }
  th, td { border: 1px solid #E5E7EB; padding: 4px 6px; text-align: left; vertical-align: top; }
  thead th { background: #F3F4F6; font-size: 8pt; text-transform: uppercase; letter-spacing: .03em; color: #374151; }
  table.info th, table.kv th { background: #FAFAFA; width: 17%; font-size: 8.5pt; color: #4B5563; font-weight: 700; }
  table.kv th { width: 32%; }
  table.kv { width: 70%; }
  td.num, th.num { text-align: right; white-space: nowrap; }
  .nowrap { white-space: nowrap; }
  .sub { display: block; color: #6B7280; font-size: 8pt; }
  td.tier { font-weight: 700; white-space: nowrap; }
  td.tier .sc { display: block; font-weight: 400; color: #6B7280; font-size: 8pt; }
  td.tier.poor { background: #FEE2E2; color: #991B1B; } td.tier.fair { background: #FEF3C7; color: #92400E; }
  td.tier.great { background: #DBEAFE; color: #1E40AF; } td.tier.fant { background: #DCFCE7; color: #166534; }
  td.bad { color: #991B1B; font-weight: 700; }
  .summary ul { margin: 4px 0 6px 0; padding-left: 18px; } .summary li { margin: 3px 0; }
  .lead { margin: 2px 0 6px; }
  .note { background: #F3F4F6; border-radius: 4px; padding: 6px 8px; margin: 6px 0; font-size: 9pt; }
  .missing { color: #6B7280; font-style: italic; }
  .small { font-size: 8.5pt; color: #6B7280; }
  figure { margin: 8px 0 12px; page-break-inside: avoid; border: 1px solid #E5E7EB; padding: 6px; }
  figure img { display: block; max-width: 100%; max-height: 6.2in; margin: 0 auto; }
  figcaption { font-size: 8.5pt; color: #4B5563; margin-top: 4px; }
  section.reason { page-break-inside: auto; }
  .sources ol { padding-left: 18px; margin: 4px 0; font-size: 9pt; }
  .small.cov { margin: -2px 0 6px; }
  table.covtab td:first-child { white-space: nowrap; }
`;

async function generate(bundle, outPdf, opts) {
  opts = opts || {};
  const html = buildHtml(bundle, opts.baseDir);
  if (opts.htmlOut) fs.writeFileSync(opts.htmlOut, html);
  const puppeteer = require('puppeteer-core');
  const browser = await puppeteer.launch({ executablePath: opts.chrome || process.env.CHROME_PATH || '/usr/bin/google-chrome', args: ['--no-sandbox', '--disable-dev-shm-usage'], headless: 'new' });
  try {
    const page = await browser.newPage();
    await page.setJavaScriptEnabled(false);
    await page.setContent(html, { waitUntil: 'load' });
    const foot = `<div style="font-family:Helvetica,Arial,sans-serif;font-size:7.5pt;color:#6B7280;width:100%;padding:0 0.6in;display:flex;justify-content:space-between;">` +
      `<span>Prepared by BRDZ HR · Confidential${bundle.example ? ' · EXAMPLE (fake data)' : ''}</span><span>${esc(bundle.driver.name)} · ${esc(bundle.requestId || '')}</span>` +
      `<span>Page <span class="pageNumber"></span> of <span class="totalPages"></span></span></div>`;
    await page.pdf({ path: outPdf, format: 'Letter', printBackground: true, displayHeaderFooter: true, headerTemplate: '<div></div>', footerTemplate: foot,
      margin: { top: '0.6in', bottom: '0.75in', left: '0.6in', right: '0.6in' }, preferCSSPageSize: false });
  } finally { await browser.close(); }
  return outPdf;
}

module.exports = { buildHtml, generate, validate, REASONS };

if (require.main === module) {
  const a = process.argv.slice(2), arg = (k) => { const i = a.indexOf('--' + k); return i >= 0 ? a[i + 1] : null; };
  const bp = arg('bundle'), out = arg('out');
  if (!bp || !out) { console.error('usage: node generate.js --bundle <bundle.json> --out <file.pdf> [--html <file.html>] [--chrome <path>]'); process.exit(2); }
  const bundle = JSON.parse(fs.readFileSync(bp, 'utf8'));
  const v = validate(bundle); v.warnings.forEach((w) => console.error('warning: ' + w));
  if (v.errors.length) { console.error('invalid bundle:\n  ' + v.errors.join('\n  ')); process.exit(1); }
  generate(bundle, out, { baseDir: path.dirname(path.resolve(bp)), htmlOut: arg('html'), chrome: arg('chrome') })
    .then((p) => { console.log('wrote ' + p + ' (' + fs.statSync(p).size + ' bytes)'); })
    .catch((e) => { console.error(e.message || e); process.exit(1); });
}
