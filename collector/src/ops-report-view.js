'use strict';
// Weekly Ops Manager report: check-offs + pulled numbers -> scored rows -> email. Pure, no reads or writes.
// Clifford, 2026-12-21: first of all a report on whether each task was done on time; a task with a number also shows its number.
const ST = ['DII4', 'DII5'], TZ = 'America/New_York';
const START = '2026-12-21';   // first day check-offs were recorded; earlier days are never counted as missed
const DAY = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'], MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const addDays = (d, k) => new Date(Date.parse(d + 'T12:00:00Z') + k * 864e5).toISOString().slice(0, 10);
const dow = d => new Date(d + 'T12:00:00Z').getUTCDay();
const nice = d => `${MON[+d.slice(5, 7) - 1]} ${+d.slice(8, 10)}`;
const et = (ms, tz = TZ) => { const o = {}; new Intl.DateTimeFormat('en-CA', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).formatToParts(new Date(ms)).forEach(p => { o[p.type] = p.value; }); return { date: `${o.year}-${o.month}-${o.day}`, mins: +o.hour * 60 + +o.minute }; };
const int = v => Math.round(v).toLocaleString('en-US'), pct = v => (Math.round(v * 10) / 10) + '%';

// stale = the number is from another time than the report week, so it is shown but not held against a checked-off task.
// Each result: which checklist tasks it backs up, the target in words, and per station { text, met: true | false | null, note }.
function results(d) {
  const wk = d.week, rows = [];
  const add = (label, target, tasks, fn) => { const r = { label, target, tasks }; for (const st of ST) r[st] = fn(d.cortex[st] || {}, (d.sheet || {})[st] || {}, (d.dvic || {})[st], st) || { text: 'No data', met: null }; rows.push(r); };
  const was = (p, f) => (p === null || p === undefined ? '' : `was ${f(p)}`), short = (days, what = 'days') => (days && days < 7 ? `${days} of 7 ${what}` : '');
  const join = (...a) => a.filter(Boolean).join(', ');
  const old = w => (w !== wk.week ? `week ${w}, newest filled in` : '');
  const dpmo = (k, max) => c => c.now && c.now[k] !== null && { text: int(c.now[k]), met: c.now[k] < max, note: join(was(c.prev && c.prev[k], int), short(c.now.days)) };
  add('Delivery completion (DC DPMO)', 'under 2,000', ['m-dcdpmo', 'm-scorecard'], dpmo('dcDpmo', 2000));
  add('S-ND-NR (scanned, not delivered, not returned)', '0', ['m-dsb', 'm-scorecard'], c => { const p = c.now; if (!p || p.sndnr == null) return null;
    const wait = p.sndnrMissing || []; return { text: int(p.sndnr), met: p.sndnr > 0 ? false : wait.length ? null : true, note: join(was(c.prev && c.prev.sndnr, int), wait.length ? `${wait.map(x => DAY[dow(x)]).join(', ')} not posted by Amazon yet` : '') }; });
  add('On-road safety score', '93.25+ (top 25% of Fantastic)', ['m-safety', 'm-scorecard'], c => { const s = c.now && c.now.safety; return s && { text: s.over ? 'Below Fantastic' : (Math.round(s.score * 10) / 10).toFixed(1), met: !s.over && s.score >= 93.25, note: s.over ? `${s.over.replace(/_/g, ' ')} rate too high` : `${s.topDays} of ${s.days} days on target` }; });
  add('On-time departure (OTD)', '95%+', ['m-otd', 'm-station'], (c, s) => s.otd && { text: pct(s.otd.value), met: s.otd.value >= 95, note: old(s.otd.week), stale: s.otd.week !== wk.week });
  add('Clocked hours per route', 'under 9.7', ['m-efficiency'], (c, s) => s.hours && { text: (Math.round(s.hours.value * 100) / 100).toFixed(2), met: s.hours.value < 9.7, note: old(s.hours.week), stale: s.hours.week !== wk.week });
  add('DVICs over 90 seconds', '100%', ['m-dvic'], (c, s, v) => v && v.pre > 0 && { text: pct(100 * (1 - v.under / v.pre)), met: v.under === 0, note: join(`${v.under} under 90 sec`, short(v.days)) });
  add('Uniform compliance', '95%+', ['m-uniform'], (c, s) => (s.uniform ? { text: pct(s.uniform.value), met: s.uniform.value >= 95, note: old(s.uniform.week), stale: s.uniform.week !== wk.week } : { text: 'Not measured', met: null }));
  // Clifford, 2026-12-21: double what the station average is above 100% (station 103% -> 106%). At or below 100% the target is 100%.
  add('Capacity reliability', "100%, or double the station's lead over 100%", ['m-capacity'], c => { const r = c.reliability, goal = r && r.station !== null ? 100 + 2 * Math.max(0, r.station - 100) : null;
    return r && { text: pct(r.score), met: goal === null ? null : r.score >= goal - 1e-9, note: join(goal === null ? '' : `target ${pct(goal)}, station ${pct(r.station)}`, r.published ? '' : `through ${nice(r.through)}`) }; });
  add('Routes completed', '', ['m-capacity'], c => c.routes > 0 && { text: int(c.routes), met: null });
  add('Newest published scorecard', 'Fantastic Plus', ['m-fantastic'], c => c.scorecard && { text: `${c.scorecard.score} ${c.scorecard.tier}`, met: c.scorecard.tier === 'Fantastic Plus', note: `week ${c.scorecard.week}`, stale: c.scorecard.week !== wk.week });
  add('Vans in service this morning (VORR)', '95%+', ['m-vorr'], c => c.vans && { text: pct(100 * (c.vans.active - c.vans.grounded) / c.vans.active), met: c.vans.grounded / c.vans.active <= 0.05, note: `${c.vans.grounded} of ${c.vans.active} grounded`, stale: true });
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
const LONG = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const minutes = due => { const m = /^(\d{1,2}):(\d{2})$/.exec(due || ''); return m ? +m[1] * 60 + +m[2] : null; };
const clock = m => `${Math.floor(m / 60) % 12 || 12}:${String(m % 60).padStart(2, '0')} ${m < 720 ? 'AM' : 'PM'}`;
const dayOf = d => DAY[dow(d)];
// One thing that was due on `date` (by `mins`, else by the end of that day) against the tick that finished it.
// `at` is when it was done and can be typed in; `saved` (when the tick was really made) only adds a "logged later" remark.
// A tick with missed is dispatch's (or Orlando's) own "Not completed" mark: its state is 'notdone', never on time or late.
function judge(tick, date, mins, tz = TZ) {
  const over = ms => { const a = et(ms, tz); return a.date > date || (a.date === date && mins !== null && a.mins > mins); };
  if (!tick) return { date, state: 'missed' };
  const a = et(tick.at, tz), out = { date, state: tick.missed ? 'notdone' : over(tick.at) ? 'late' : 'ontime', when: `${a.date === date ? '' : dayOf(a.date) + ' '}${clock(a.mins)}` };
  if (out.state === 'ontime' && tick.saved && over(tick.saved)) out.logged = `${dayOf(et(tick.saved, tz).date)} ${clock(et(tick.saved, tz).mins)}`;
  return out;
}
const finished = l => l.filter(e => !e.missed);
// What settled a task that needs `goal` ticks: the tick that finished it, else a "Not completed" mark.
const settle = (l, goal = 1) => finished(l)[goal - 1] || l.find(e => e.missed);
// Every task the list tracks. A daily task is due once per day it applies (routes running, check-offs begun); a weekly one is due
// Saturday; a monthly or quarterly one only counts in the week its due date falls in. due[] holds one judged entry per time due.
function tasks(checks, week, noRouteDay = () => false) {
  const week7 = [0, 1, 2, 3, 4, 5, 6].map(i => addDays(week.start, i)), rows = [], later = [], ongoing = [];
  for (const t of checks.tasks) {
    const every = t.every || 'day', goal = Math.max(1, Math.floor(t.times || 1)), mine = checks.entries.filter(e => e.id === t.id).sort((a, b) => a.at - b.at);
    const row = { id: t.id, section: t.section, text: t.text, every, goal }, say = l => l.filter(e => e.note).map(e => ({ day: dayOf(et(e.at).date), note: String(e.note) }));
    if (every === 'asneeded') { ongoing.push(row); continue; }
    if (every === 'day') {
      const mins = minutes(t.due);
      if (t.catchUpFor) {   // "Catch-up for Friday, Saturday": ticked and due on the Sunday after the week it covers; nothing to catch up when neither day ran routes
        const sun = addDays(week.end, 1);
        if (week7.slice(5).some(d => d >= START && !noRouteDay(d))) rows.push(Object.assign(row, { catchUpFor: t.catchUpFor, by: `Sunday${mins === null ? '' : ' ' + clock(mins)}`, due: [judge(settle(mine.filter(e => e.period === sun)), sun, mins)], notes: say(mine.filter(e => e.period === sun)) }));
        continue;
      }
      const days = week7.filter(d => d >= START && !noRouteDay(d) && (!(t.days || []).length || t.days.includes(dow(d))));
      if (days.length) rows.push(Object.assign(row, { by: mins === null ? '' : clock(mins), due: days.map(d => judge(settle(mine.filter(e => e.period === d)), d, mins)), notes: say(mine.filter(e => week7.includes(e.period))) }));
    } else if (every === 'week') {
      const day = t.dueDow == null ? 6 : t.dueDow, on = week7[day], mins = t.dueDow == null ? null : minutes(t.due);   // Saturday unless the task names its own day
      if (on < START) continue;
      const all = mine.filter(e => e.period === week.start), hit = finished(all), one = judge(settle(all, goal), on, mins);
      if (one.state === 'missed' && hit.length) one.state = 'part';
      rows.push(Object.assign(row, { by: LONG[day] + (mins === null ? '' : ' ' + clock(mins)), due: [one], count: hit.length, days: [...new Set(hit.map(e => dayOf(et(e.at).date)))], notes: say(all) }));
    } else if (every === 'once') {   // one-time task: judged in the week it was due; left out before that, and shown as overdue after it until done
      const on = t.dueDate, mins = minutes(t.due), all = mine.filter(e => e.period === on), hit = finished(all);
      if (!on || on < START || on > week.end) continue;
      Object.assign(row, { by: nice(on) + (mins === null ? '' : ' ' + clock(mins)), due: [judge(settle(all), on, mins)], count: hit.length, days: hit.map(e => nice(et(e.at).date)), notes: say(all) });
      if (on >= week.start) rows.push(row); else if (!hit.length) later.push(Object.assign(row, { open: true, past: true }));
    } else {   // the month or quarter the week started in, so one that ends midweek is judged after its last day
      const p = periodStart(week.start, every), all = mine.filter(e => e.period === p), hit = finished(all), due = dueDate(t, p), one = judge(settle(all, goal), due, null);
      if (one.state === 'missed' && hit.length) one.state = 'part';
      Object.assign(row, { by: nice(due), due: [one], count: hit.length, days: hit.map(e => nice(et(e.at).date)), notes: say(all.filter(e => et(e.at).date >= week.start)) });
      if (due >= week.start && due <= week.end && due >= START) rows.push(row); else later.push(Object.assign(row, { open: hit.length < goal, past: due < week.start && due >= START }));
    }
  }
  for (const c of rows.filter(r => r.catchUpFor)) {   // a catch-up is one more time its daily task was due, so it shows on that task's line
    const p = rows.find(r => r.id === c.catchUpFor); if (!p) continue;
    p.due.push({ ...c.due[0], catchUp: true }); p.notes.push(...c.notes.map(x => ({ ...x, day: 'Fri/Sat catch-up' }))); rows.splice(rows.indexOf(c), 1);
  }
  return { rows, later, ongoing };
}

function build(data, checks, { noRouteDay } = {}) {
  const res = results(data), t = checks ? tasks(checks, data.week, noRouteDay) : { rows: [], later: [], ongoing: [] };
  const all = t.rows.flatMap(r => r.due), n = s => all.filter(x => x.state === s).length, by = [...new Set((checks ? checks.entries : []).map(e => e.by).filter(Boolean))];
  const shown = new Set(t.rows.concat(t.later).map(r => r.id)), missedNumbers = r => res.filter(x => x.tasks.includes(r.id)).flatMap(x => ST.filter(st => x[st].met === false && !x[st].stale).map(st => ({ x, st })));
  return { week: data.week, notes: data.notes || [], who: by.length === 1 ? by[0] : 'The Ops Manager', results: res, tasks: checks ? t : null,
    counts: { due: all.length, ontime: n('ontime'), late: n('late'), part: n('part'), missed: n('missed'), notdone: n('notdone') },
    behind: t.rows.filter(r => r.due.some(x => x.state !== 'ontime')).sort((a, b) => ok(a) - ok(b)),
    doneButShort: t.rows.filter(r => r.due.every(x => x.state === 'ontime' || x.state === 'late')).map(r => ({ row: r, short: missedNumbers(r) })).filter(x => x.short.length),
    other: res.filter(x => !x.tasks.some(id => shown.has(id))), partial: data.week.start < START };
}
const ok = r => r.due.filter(x => x.state === 'ontime').length / r.due.length;

const esc = s => String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const RED = '#B42318', GREEN = '#1B7F4B', AMBER = '#93580C', GREY = '#667085', LINE = '#E4E7EC';
const list = (due, s) => due.filter(x => x.state === s);
// The task's verdict in words: { text, color, detail }.
const name = x => (x.catchUp ? 'Fri/Sat catch-up' : dayOf(x.date));
function verdict(r) {
  const on = list(r.due, 'ontime'), late = list(r.due, 'late'), missed = list(r.due, 'missed'), marked = list(r.due, 'notdone'), logged = r.due.filter(x => x.logged);
  if (r.every === 'day') {
    const text = r.due.length === 1 ? { ontime: 'On time', late: 'Late', missed: 'Missed', notdone: 'Not completed' }[r.due[0].state] : `${on.length} of ${r.due.length} on time`;
    if (r.due.length === 1 && late.length) return { text, color: AMBER, detail: [`${name(late[0])} ${late[0].when}`] };
    const detail = [late.length ? `Late: ${late.map(x => `${name(x)} (${x.when})`).join(', ')}` : '', missed.length && (r.due.length > 1) ? `Missed: ${missed.map(x => name(x)).join(', ')}` : '',
      marked.length && r.due.length > 1 ? `Marked not completed: ${marked.map(x => name(x)).join(', ')}` : '',
      logged.length ? `Ticked after the due time: ${logged.map(x => `${name(x)} (${x.logged})`).join(', ')}` : ''];
    return { text, color: on.length === r.due.length ? GREEN : missed.length || marked.length ? RED : AMBER, detail: detail.filter(Boolean) };
  }
  const x = r.due[0], text = { ontime: 'On time', late: 'Late', missed: 'Missed', part: 'Not finished', notdone: 'Not completed' }[x.state];
  return { text, color: { ontime: GREEN, late: AMBER, missed: RED, part: RED, notdone: RED }[x.state], detail: [r.goal > 1 ? `${r.count} of ${r.goal} done` : '', r.days.length ? r.days.join(', ') : '', x.logged ? `Ticked after the due date: ${x.logged}` : ''].filter(Boolean) };
}
function render(r) {
  const w = r.week, c = r.counts, share = c.due ? Math.round(100 * c.ontime / c.due) : 0;
  const subject = r.tasks && c.due ? `Ops Manager week ${w.week}: ${c.ontime} of ${c.due} tasks done on time (${share}%)` : `Ops Manager week ${w.week}: ${r.tasks ? '' : 'check-offs missing, '}numbers only`;
  const h2 = t => `<h2 style="font-size:16px;margin:28px 0 8px;color:#101828">${t}</h2>`, small = t => `<div style="font-size:12px;color:${GREY};line-height:1.45">${t}</div>`;
  const td = (x, extra = '') => `<td style="padding:9px 12px 9px 0;border-top:1px solid ${LINE};vertical-align:top;font-size:14px;line-height:1.4;${extra}">${x}</td>`;
  const table = (cols, body) => `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border-collapse:collapse"><tr>${cols.map(([x, wd]) => `<th align="left" width="${wd}" style="padding:0 12px 6px 0;font-size:12px;font-weight:600;color:${GREY}">${x}</th>`).join('')}</tr>${body}</table>`;
  const li = x => `<li style="margin:0 0 6px;font-size:14px;line-height:1.45">${x}</li>`, ul = l => `<ul style="margin:0;padding-left:20px">${l.join('')}</ul>`;
  const strong = (t, color) => `<span style="font-weight:600;color:${color}">${esc(t)}</span>`;
  const number = x => `<div style="margin:0 0 6px"><div style="font-size:12px;color:${GREY}">${esc(x.label)}${x.target ? `, target ${esc(x.target)}` : ''}</div>`
    + ST.map(st => `<div style="font-size:13px">${st}: ${strong(x[st].text + (x[st].met === null ? '' : x[st].met ? ' ✓' : ' ✗'), x[st].met === null ? '#101828' : x[st].met ? GREEN : RED)}${x[st].note ? ` <span style="font-size:12px;color:${GREY}">${esc(x[st].note)}</span>` : ''}</div>`).join('') + '</div>';
  const numbers = id => r.results.filter(x => x.tasks.includes(id)).map(number).join('');
  const said = t => t.notes.map(x => `<div style="margin:6px 0 0;padding:4px 0 4px 10px;border-left:3px solid #98A2B3;font-size:13px;line-height:1.45;color:#101828"><b>Note, ${esc(x.day)}:</b> ${esc(x.note).replace(/\n/g, '<br>')}</div>`).join('');

  let h = r.tasks && c.due ? `<p style="font-size:18px;margin:0 0 4px;color:#101828">${esc(r.who)} did <b>${c.ontime} of ${c.due}</b> tasks on time (${share}%)</p>`
    + `<p style="font-size:14px;margin:0 0 4px">${[`${c.late} late`, c.part ? `${c.part} not finished` : '', `${c.missed} missed`, c.notdone ? `${c.notdone} marked not completed` : ''].filter(Boolean).join(', ')}</p>` : `<p style="font-size:18px;margin:0 0 4px;color:#101828">${r.tasks ? `Check-offs began ${nice(START)}, so this week shows the numbers only` : 'The check-offs could not be read, so this shows the numbers only'}</p>`;
  h += small(`Week ${w.week}, Sunday ${nice(w.start)} to ${nice(w.end)}. A daily task counts once for each day it was due.` + (r.partial && r.tasks ? ` Check-offs began ${nice(START)}, so earlier days are not counted.` : ''));
  if (r.behind.length) h += h2('Late or missed') + ul(r.behind.slice(0, 10).map(t => { const v = verdict(t); return li(`${esc(t.text)}: ${strong(v.text, v.color)}${v.detail.length ? `. ${esc(v.detail.join('. '))}` : ''}`); })) + (r.behind.length > 10 ? small(`${r.behind.length - 10} more are in the list below.`) : '');
  if (r.doneButShort.length) h += h2('Checked off, but the number missed its target') + ul(r.doneButShort.map(x => li(`${esc(x.row.text)}: ${x.short.map(({ x: m, st }) => `${esc(m.label)} at ${st} was ${strong(m[st].text, RED)}`).join('; ')}`)));
  if (r.tasks && r.tasks.rows.length) {
    const l = r.tasks.rows, sections = [...new Set(l.map(t => t.section))];
    h += h2('Every task') + table([['Task', '40%'], ['Done on time?', '25%'], ['Result', '35%']], sections.map(s => `<tr><td colspan="3" style="padding:16px 0 5px;font-size:13px;font-weight:600;color:#101828">${esc(s)}</td></tr>` + l.filter(t => t.section === s).map(t => { const v = verdict(t);
      return `<tr>${td(esc(t.text) + small(`${t.catchUpFor ? 'Catch-up' : { day: 'Daily', week: 'Weekly', month: 'Monthly', quarter: 'Quarterly', once: 'One time' }[t.every]}${t.by ? `, due ${esc(t.by)}` : ''}`) + said(t))}${td(strong(v.text, v.color) + v.detail.map(x => small(esc(x))).join(''))}${td(numbers(t.id))}</tr>`; }).join('')).join(''));
    if (r.tasks.later.length) h += h2('Not due this week, or overdue from before') + table([['Task', '40%'], ['So far', '25%'], ['Result', '35%']], r.tasks.later.map(t => `<tr>${td(esc(t.text) + small(`${{ month: 'Monthly', quarter: 'Quarterly', once: 'One time' }[t.every]}, due ${esc(t.by)}`) + said(t))}${td(t.open ? (t.past ? strong('Overdue', RED) : 'Open') : strong('Done', GREEN) + small(esc(t.days.join(', '))))}${td(numbers(t.id))}</tr>`).join(''));
  }
  if (r.other.length) h += h2(r.tasks ? 'Numbers for ongoing duties' : 'Numbers') + r.other.map(number).join('');
  h += h2('About these numbers') + ul([
    `Amazon publishes the week ${w.week} scorecard midweek. The delivery, returns and safety numbers here are added up from Amazon's daily figures and can still move a little.`,
    'On-time departure, clocked hours, uniform, VSA, cleanliness, FCA and driver sentiment come from the weekly Love Letter sheet. When the newest week is not filled in yet, the last filled week is shown and labeled.',
    ...(r.notes.length ? ['Could not be read this time: ' + esc(r.notes.join('; ')) + '.'] : [])].map(li));
  const html = `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"></head><body style="margin:0;background:#fff;font-family:-apple-system,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;color:#344054"><div style="max-width:760px;margin:0 auto;padding:20px 16px">${h}</div></body></html>`;
  const text = [subject, '', ...r.behind.map(t => { const v = verdict(t); return `${t.text}: ${[v.text, ...v.detail].join('. ')}`; })].join('\n');
  return { subject, html, text };
}
module.exports = { build, render, results, tasks, START, judge, periodStart, dueDate, minutes, clock, esc, et, settle, finished, COLOR: { RED, GREEN, AMBER, GREY, LINE } };
