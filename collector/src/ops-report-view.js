'use strict';
// Weekly Ops Manager report: pulled numbers + check-offs -> scored rows -> email. Pure, no reads or writes.
const ST = ['DII4', 'DII5'], TZ = 'America/New_York';
const START = '2026-12-21';   // first day check-offs were recorded; earlier days are never counted as missed
const DAY = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'], MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const addDays = (d, k) => new Date(Date.parse(d + 'T12:00:00Z') + k * 864e5).toISOString().slice(0, 10);
const dow = d => new Date(d + 'T12:00:00Z').getUTCDay();
const nice = d => `${MON[+d.slice(5, 7) - 1]} ${+d.slice(8, 10)}`;
const et = ms => { const o = {}; new Intl.DateTimeFormat('en-CA', { timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).formatToParts(new Date(ms)).forEach(p => { o[p.type] = p.value; }); return { date: `${o.year}-${o.month}-${o.day}`, mins: +o.hour * 60 + +o.minute }; };
const int = v => Math.round(v).toLocaleString('en-US'), pct = v => (Math.round(v * 10) / 10) + '%';

// Each result: which checklist tasks it backs up, the target in words, and per station { text, met: true | false | null, note }.
function results(d) {
  const wk = d.week, rows = [];
  const add = (label, target, tasks, fn) => { const r = { label, target, tasks }; for (const st of ST) r[st] = fn(d.cortex[st] || {}, (d.sheet || {})[st] || {}, (d.dvic || {})[st], st) || { text: 'No data', met: null }; rows.push(r); };
  const was = (p, f) => (p === null || p === undefined ? '' : `was ${f(p)}`), short = (days, what = 'days') => (days && days < 7 ? `${days} of 7 ${what}` : '');
  const join = (...a) => a.filter(Boolean).join(', ');
  const old = w => (w !== wk.week ? `week ${w}, newest filled in` : '');
  const dpmo = (k, max) => c => c.now && c.now[k] !== null && { text: int(c.now[k]), met: c.now[k] < max, note: join(was(c.prev && c.prev[k], int), short(c.now.days)) };
  add('Delivery completion (DC DPMO)', 'under 1,000', ['m-scorecard'], dpmo('dcDpmo', 1000));
  add('Delivery Success Behaviors (S-ND-NR)', '0', ['m-scorecard'], c => c.now && c.now.dsb !== null && { text: int(c.now.dsb), met: c.now.dsb === 0, note: join(was(c.prev && c.prev.dsb, int), short(c.now.dsbDays)) });
  add('On-road safety score', '93.25+ (top 25% of Fantastic)', ['m-scorecard'], c => { const s = c.now && c.now.safety; return s && { text: s.over ? 'Below Fantastic' : (Math.round(s.score * 10) / 10).toFixed(1), met: !s.over && s.score >= 93.25, note: s.over ? `${s.over.replace(/_/g, ' ')} rate too high` : `${s.topDays} of ${s.days} days on target` }; });
  add('Returned packages (RTS DPMO)', 'under 5,000', ['m-station'], dpmo('rtsDpmo', 5000));
  add('On-time departure (OTD)', '95%+', ['m-station'], (c, s) => s.otd && { text: pct(s.otd.value), met: s.otd.value >= 95, note: old(s.otd.week), stale: s.otd.week !== wk.week });
  add('Clocked hours per route', 'under 9.7', ['m-efficiency'], (c, s) => s.hours && { text: (Math.round(s.hours.value * 100) / 100).toFixed(2), met: s.hours.value < 9.7, note: old(s.hours.week), stale: s.hours.week !== wk.week });
  add('DVICs over 90 seconds', '95%+', ['m-dvic'], (c, s, v) => v && v.pre > 0 && { text: pct(100 * (1 - v.under / v.pre)), met: v.under / v.pre <= 0.05, note: join(`${v.under} under 90 sec`, short(v.days)) });
  add('Uniform compliance', '95%+', ['m-uniform'], (c, s) => (s.uniform ? { text: pct(s.uniform.value), met: s.uniform.value >= 95, note: old(s.uniform.week), stale: s.uniform.week !== wk.week } : { text: 'Not measured', met: null }));
  // Clifford, 2026-12-21: double what the station average is above 100% (station 103% -> 106%). At or below 100% the target is 100%.
  add('Capacity reliability', "100%, or double the station's lead over 100%", ['m-capacity'], c => { const r = c.reliability, goal = r && r.station !== null ? 100 + 2 * Math.max(0, r.station - 100) : null;
    return r && { text: pct(r.score), met: goal === null ? null : r.score >= goal - 1e-9, note: join(goal === null ? '' : `target ${pct(goal)}, station ${pct(r.station)}`, r.published ? '' : `through ${nice(r.through)}`) }; });
  add('Routes completed', '', ['m-capacity'], c => c.routes > 0 && { text: int(c.routes), met: null });
  add('Newest published scorecard', 'Fantastic Plus', ['m-fantastic'], c => c.scorecard && { text: `${c.scorecard.score} ${c.scorecard.tier}`, met: c.scorecard.tier === 'Fantastic Plus', note: `week ${c.scorecard.week}`, stale: c.scorecard.week !== wk.week });
  add('Vans in service this morning (VORR)', '95%+', ['m-vorr'], c => c.vans && { text: pct(100 * (c.vans.active - c.vans.grounded) / c.vans.active), met: c.vans.grounded / c.vans.active <= 0.05, note: `${c.vans.grounded} of ${c.vans.active} grounded` });
  add('Fleet Execution', 'Fantastic', ['m-fleet-exec'], c => c.fleetExec && c.fleetExec.tier && { text: c.fleetExec.tier, met: c.fleetExec.tier === 'Fantastic', note: `week ${c.fleetExec.week}`, stale: c.fleetExec.week !== wk.week });
  add('VSA hits', '0', ['m-vsa'], (c, s) => s.vsa && { text: int(s.vsa.value), met: s.vsa.value === 0, note: old(s.vsa.week), stale: s.vsa.week !== wk.week });
  add('Van cleanliness', '95%+', ['m-clean'], (c, s) => s.clean && { text: pct(s.clean.value), met: s.clean.value >= 95, note: old(s.clean.week), stale: s.clean.week !== wk.week });
  add('FCA compliance (rolling)', '100% by quarter end', ['m-fca'], (c, s) => s.fca && { text: pct(s.fca.value), met: null, note: old(s.fca.week) });
  add('Positive Environment (driver sentiment)', '98%+', ['m-pes'], (c, s) => s.sentiment && { text: pct(s.sentiment.value), met: s.sentiment.value >= 98, note: old(s.sentiment.week), stale: s.sentiment.week !== wk.week });
  return rows;
}

function periodStart(d, every) { return every === 'month' ? d.slice(0, 8) + '01' : `${d.slice(0, 4)}-${String(Math.floor((+d.slice(5, 7) - 1) / 3) * 3 + 1).padStart(2, '0')}-01`; }
function dueDate(t, start) {   // same rule as dueDate in the site's lists.ts: monthly = dueDay or the last day, quarterly = the last day
  const months = t.every === 'month' ? 1 : 3, last = new Date(Date.UTC(+start.slice(0, 4), +start.slice(5, 7) - 1 + months, 0)).toISOString().slice(0, 10);
  return t.every === 'month' && t.dueDay ? start.slice(0, 8) + String(Math.min(t.dueDay, +last.slice(8, 10))).padStart(2, '0') : last;
}
// Check-offs against each task's own goal for the week. Daily tasks: only their days, only days routes run, only since START.
function tasks(checks, week, noRouteDay = () => false) {
  const week7 = [0, 1, 2, 3, 4, 5, 6].map(i => addDays(week.start, i)), weekly = [], longer = [];
  for (const t of checks.tasks) {
    const every = t.every || 'day', goal = Math.max(1, Math.floor(t.times || 1)), mine = checks.entries.filter(e => e.id === t.id);
    if (every === 'asneeded') continue;
    const row = { id: t.id, section: t.section, text: t.text, every, notes: [] }, say = l => l.filter(e => e.note).map(e => ({ day: DAY[dow(et(e.at).date)], note: String(e.note) }));
    if (every === 'day') {
      const days = week7.filter(d => d >= START && !noRouteDay(d) && (!(t.days || []).length || t.days.includes(dow(d))));
      if (!days.length) continue;
      const hit = days.map(d => mine.find(e => e.period === d)).filter(Boolean), due = /^(\d{1,2}):(\d{2})$/.exec(t.due || '');
      Object.assign(row, { goal: days.length, notes: say(mine.filter(e => week7.includes(e.period))), done: hit.length, days: hit.map(e => DAY[dow(e.period)]), missed: days.filter(d => !mine.some(e => e.period === d)).map(d => DAY[dow(d)]),
        late: due ? hit.filter(e => { const a = et(e.at); return a.date > e.period || (a.date === e.period && a.mins > +due[1] * 60 + +due[2]); }).length : 0 });
      weekly.push(row);
    } else if (every === 'week') {
      const hit = mine.filter(e => e.period === week.start);
      Object.assign(row, { goal, notes: say(hit), done: Math.min(goal, hit.length), logged: hit.length, days: [...new Set(hit.map(e => et(e.at)).map(a => (a.date > week.end ? 'after the week' : DAY[dow(a.date)])))], missed: [], late: 0 });
      weekly.push(row);
    } else {   // the month or quarter the week started in, so one that ends midweek is still reported after its last day
      const p = periodStart(week.start, every), hit = mine.filter(e => e.period === p), due = dueDate(t, p);
      const done = Math.min(goal, hit.length), overdue = done < goal && due <= week.end && due >= START;
      longer.push(Object.assign(row, { goal, done, due, overdue, notes: say(hit.filter(e => et(e.at).date >= week.start)) }));
    }
  }
  return { weekly, longer };
}

function build(data, checks, { noRouteDay } = {}) {
  const res = results(data), t = checks ? tasks(checks, data.week, noRouteDay) : null;
  const cells = res.flatMap(r => ST.map(st => ({ r, st, c: r[st] }))).filter(x => x.c.met !== null);
  // every task counts the same: 21 shoutouts weigh as much as one meeting
  const score = t && t.weekly.length ? Math.round(100 * t.weekly.reduce((a, x) => a + x.done / x.goal, 0) / t.weekly.length) : null;
  const ticked = new Set(t ? t.weekly.concat(t.longer).filter(x => x.done >= x.goal).map(x => x.id) : []);
  return { week: data.week, notes: data.notes || [], results: res, tasks: t, score, targets: { met: cells.filter(x => x.c.met).length, of: cells.length },
    missed: cells.filter(x => !x.c.met).map(x => ({ label: x.r.label, st: x.st, text: x.c.text, target: x.r.target, note: x.c.note || '', checked: x.r.tasks.some(id => ticked.has(id)) })),
    behind: t ? t.longer.filter(x => x.overdue).concat(t.weekly.filter(x => x.done < x.goal).sort((a, b) => a.done / a.goal - b.done / b.goal)) : [], partial: data.week.start < START };
}

const esc = s => String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const RED = '#B42318', GREEN = '#1B7F4B', GREY = '#667085', LINE = '#E4E7EC';
function render(r) {
  const w = r.week, range = `${nice(w.start)} to ${nice(w.end)}`, full = r.tasks ? r.tasks.weekly.filter(x => x.done >= x.goal).length : 0;
  const subject = `Ops Manager week ${w.week}: ${r.targets.met} of ${r.targets.of} targets hit` + (r.score === null ? '' : `, tasks ${r.score}% done`);
  const h2 = t => `<h2 style="font-size:16px;margin:28px 0 8px;color:#101828">${t}</h2>`, small = t => `<div style="font-size:12px;color:${GREY};line-height:1.4">${t}</div>`;
  const td = (x, extra = '') => `<td style="padding:8px 10px 8px 0;border-top:1px solid ${LINE};vertical-align:top;font-size:14px;${extra}">${x}</td>`;
  const th = x => `<th align="left" style="padding:0 10px 6px 0;font-size:12px;font-weight:600;color:${GREY}">${x}</th>`;
  const table = (head, body) => `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border-collapse:collapse"><tr>${head.map(th).join('')}</tr>${body}</table>`;
  const cell = c => `<span style="font-weight:600;color:${c.met === null ? '#101828' : c.met ? GREEN : RED}">${esc(c.text)}${c.met === null ? '' : c.met ? ' ✓' : ' ✗'}</span>` + (c.note ? small(esc(c.note)) : '');
  const li = x => `<li style="margin:0 0 6px;font-size:14px;line-height:1.45">${x}</li>`, ul = l => `<ul style="margin:0;padding-left:20px">${l.join('')}</ul>`;
  let h = `<p style="font-size:18px;margin:0 0 4px;color:#101828"><b>${r.targets.met} of ${r.targets.of}</b> station targets hit` + (r.score === null ? '' : `, and tasks were <b>${r.score}%</b> done`) + '</p>';
  h += small(`Week ${w.week}, Sunday ${range}` + (r.tasks ? `. ${full} of ${r.tasks.weekly.length} daily and weekly tasks were fully checked off.` : '.') + (r.partial ? ` Check-offs started ${nice(START)}, so earlier days are not counted.` : ''));
  if (r.missed.length) h += h2('Targets missed') + ul(r.missed.map(m => li(`<b>${esc(m.label)}, ${m.st}:</b> ${esc(m.text)} against a target of ${esc(m.target)}${m.note ? ` (${esc(m.note)})` : ''}.${m.checked ? ' The task for this was fully checked off.' : ''}`)));
  if (r.behind.length) h += h2('Tasks furthest behind') + ul(r.behind.slice(0, 8).map(t => li(`${esc(t.text)}: <b>${t.done} of ${t.goal}</b>${t.overdue ? `, was due ${nice(t.due)}` : (t.missed || []).length && t.done ? `, missed ${t.missed.join(', ')}` : ''}`))) + (r.behind.length > 8 ? small(`${r.behind.length - 8} more are in the task list below.`) : '');
  h += h2('Results by station') + table(['Measure', 'Target', 'DII4', 'DII5'], r.results.map(x => `<tr>${td(esc(x.label))}${td(esc(x.target), `color:${GREY}`)}${td(cell(x.DII4))}${td(cell(x.DII5))}</tr>`).join(''));
  if (r.tasks) {
    const said = t => t.notes.map(x => small(`${esc(x.day)}: ${esc(x.note)}`)).join('');
    const body = l => l.map((t, i) => (i && l[i - 1].section === t.section ? '' : `<tr><td colspan="3" style="padding:14px 0 4px;font-size:13px;font-weight:600;color:#101828">${esc(t.section)}</td></tr>`)
      + `<tr>${td(esc(t.text) + said(t))}${td(`<span style="font-weight:600;white-space:nowrap;color:${t.done >= t.goal ? GREEN : RED}">${t.done} of ${t.goal}</span>` + (t.late ? small(`${t.late} after the due time`) : ''))}${td(small(esc((t.days || []).join(', ') || 'None')))}</tr>`).join('');
    h += h2('Daily and weekly tasks') + table(['Task', 'Done', 'Days logged'], body(r.tasks.weekly));
    if (r.tasks.longer.length) h += h2('Monthly and quarterly tasks') + table(['Task', 'So far', 'Due'], r.tasks.longer.map(t => `<tr>${td(esc(t.text) + said(t))}${td(`<span style="font-weight:600;color:${t.done >= t.goal ? GREEN : t.overdue ? RED : '#101828'}">${t.done} of ${t.goal}</span>`)}${td(nice(t.due))}</tr>`).join(''));
  }
  h += h2('About these numbers') + ul([
    `Amazon publishes the week ${w.week} scorecard midweek. The delivery, returns and safety numbers here are added up from Amazon's daily figures and can still move a little.`,
    'On-time departure, clocked hours, uniform, VSA, cleanliness, FCA and driver sentiment come from the weekly Love Letter sheet. When the newest week is not filled in yet, the last filled week is shown and labeled.',
    ...(r.notes.length ? ['Could not be read this time: ' + esc(r.notes.join('; ')) + '.'] : [])].map(li));
  const html = `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"></head><body style="margin:0;background:#fff;font-family:-apple-system,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;color:#344054"><div style="max-width:720px;margin:0 auto;padding:20px 16px">${h}</div></body></html>`;
  const text = [subject, `Week ${w.week}, ${range}`, '', ...r.missed.map(m => `Missed: ${m.label}, ${m.st}: ${m.text} (target ${m.target})`), ...r.behind.map(t => `Behind: ${t.text}: ${t.done} of ${t.goal}`)].join('\n');
  return { subject, html, text };
}
module.exports = { build, render, results, tasks, START };
