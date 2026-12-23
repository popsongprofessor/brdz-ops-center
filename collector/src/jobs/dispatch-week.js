'use strict';
// Weekly dispatcher red flags (Clifford, 2026-12-21): Monday 6:00 AM ET, one email to Clifford and Orlando about the Sunday-Saturday week
// before. By dispatcher, both stations: which tasks they finished late and which they marked not completed. A task nobody ticked or marked
// has no name on it, so it is listed by station and day and held against no one. Read only; no browser. Sends only with DISPATCH_REPORT=live.
const fs = require('fs'), path = require('path');
const { STATIONS, env } = require('../config');
const { noRouteDay } = require('../time');
const { lastWeek, addDays } = require('./ops-report');
const D = require('../dispatch-report'), V = require('../ops-report-view');
const START = '2026-12-22';   // first full day of the Dispatcher checklist (it went live on the evening of Dec 21)
const ORDER = ['DII5', 'DII4'], DAY = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'], MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const nice = d => `${MON[+d.slice(5, 7) - 1]} ${+d.slice(8, 10)}`, dayName = d => DAY[new Date(d + 'T12:00:00Z').getUTCDay()];
const clean = s => String(s || '').trim().replace(/\s+/g, ' ');

// days: [{ station, date, rows, submit }] as dispatch-report's build() returns them.
function build(week, days) {
  const people = new Map(), open = [], unsent = [];
  const person = name => { const k = clean(name).toLowerCase(); if (!people.has(k)) people.set(k, { name: clean(name), done: 0, late: [], notdone: [] }); return people.get(k); };
  for (const d of days) {
    if (!d.submit) unsent.push(d);
    const blank = [];
    for (const x of d.rows) {
      const at = { station: d.station, date: d.date, text: x.text, by: x.by, when: x.when, notes: x.notes };
      if (x.state === 'missed' || !clean(x.who)) { if (x.state !== 'ontime') blank.push(x.text); continue; }
      const p = person(x.who);
      if (x.state === 'notdone') p.notdone.push(at); else { p.done++; if (x.state === 'late') p.late.push(at); }
    }
    if (blank.length) open.push({ station: d.station, date: d.date, tasks: blank, due: d.rows.length });
  }
  const all = [...people.values()].sort((a, b) => (b.late.length + b.notdone.length) - (a.late.length + a.notdone.length) || a.name.localeCompare(b.name));
  const total = k => all.reduce((n, p) => n + p[k].length, 0);
  return { week, days: days.length, flagged: all.filter(p => p.late.length || p.notdone.length), clear: all.filter(p => !p.late.length && !p.notdone.length), open, unsent, late: total('late'), notdone: total('notdone'), blank: open.reduce((n, o) => n + o.tasks.length, 0) };
}

const count = (n, one, many = one + 's') => `${n} ${n === 1 ? one : many}`;
function render(r) {
  const { RED, GREEN, AMBER, GREY } = V.COLOR, esc = V.esc, w = r.week, bits = [`${r.late} late`, `${r.notdone} marked not completed`, `${r.blank} left blank`];
  const subject = `Dispatcher red flags, week ${w.week}: ${bits.join(', ')}`;
  const small = t => `<div style="font-size:12px;color:${GREY};line-height:1.45">${t}</div>`, h2 = t => `<h2 style="font-size:16px;margin:28px 0 8px;color:#101828">${t}</h2>`;
  const ul = l => `<ul style="margin:4px 0 0;padding-left:20px">${l.map(x => `<li style="margin:0 0 6px;font-size:14px;line-height:1.45">${x}</li>`).join('')}</ul>`;
  const where = x => `${x.station} ${dayName(x.date)}`, label = (t, color) => `<div style="margin:10px 0 0;font-size:13px;font-weight:600;color:${color}">${t}</div>`;
  const sum = p => `${p.late.length} late, ${p.notdone.length} marked not completed`;
  let h = `<p style="font-size:18px;margin:0 0 4px;color:#101828"><b>${r.flagged.length ? count(r.flagged.length, 'dispatcher') + ' with red flags' : 'No dispatcher had a late or not completed task'}</b></p><p style="font-size:14px;margin:0 0 4px">${bits.join(', ')}</p>`
    + small(`Week ${w.week}, Sunday ${nice(w.start)} to Saturday ${nice(w.end)}, DII4 and DII5. Times are each station's own.${w.start < START && START <= w.end ? ` The checklist's first full day was ${nice(START)}, so earlier days are not counted.` : ''}`);
  for (const p of r.flagged) {
    h += h2(esc(p.name)) + `<div style="font-size:14px">${sum(p)}, out of ${count(p.done + p.notdone.length, 'task')} they checked or marked</div>`;
    if (p.late.length) h += label('Late', AMBER) + ul(p.late.map(x => `${where(x)}: ${esc(x.text)} <span style="color:${GREY}">(${esc(x.when)}${x.by ? `, due ${x.by}` : ''})</span>`));
    if (p.notdone.length) h += label('Marked not completed', RED) + ul(p.notdone.map(x => `${where(x)}: ${esc(x.text)}${x.notes.length ? `<div style="font-size:13px;color:#101828">Reason: ${esc(x.notes.join(' / '))}</div>` : ` <span style="color:${GREY}">(no reason given)</span>`}`));
  }
  if (r.open.length) h += h2('Left blank') + small('Nobody ticked or marked these, so there is no name on them.') + ul(r.open.map(o => (o.tasks.length === o.due ? `${where(o)}: the whole checklist (${count(o.due, 'task')})` : `${where(o)}, ${o.tasks.length} of ${o.due}: ${o.tasks.map(esc).join('; ')}`)));
  if (r.unsent.length) h += h2('Checklist not submitted') + `<div style="font-size:14px">${r.unsent.map(where).join(', ')}</div>`;
  if (r.clear.length) h += h2('No red flags') + `<div style="font-size:14px;color:${GREEN}">${r.clear.map(p => `${esc(p.name)} (${count(p.done, 'task')}, all on time)`).join(', ')}</div>`;
  const html = `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"></head><body style="margin:0;background:#fff;font-family:-apple-system,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;color:#344054"><div style="max-width:680px;margin:0 auto;padding:20px 16px">${h}</div></body></html>`;
  return { subject, html, text: [subject, '', ...r.flagged.map(p => `${p.name}: ${sum(p)}`)].join('\n') };
}

async function run({ sink, log = () => {}, dataDir, now = Date.now(), fetchImpl, key, live = env('DISPATCH_REPORT') === 'live', trigger = 'auto' }) {
  const week = lastWeek(now), dir = path.join(dataDir, 'dispatch-report'), sentFile = path.join(dir, 'weeks.json'), o = { fetchImpl, ...(key ? { key } : {}) };
  let sent = {}; try { sent = JSON.parse(fs.readFileSync(sentFile, 'utf8')); } catch (e) {}
  if (sent[week.start] && trigger === 'auto') { log('dispatch-week: already emailed for ' + week.start); return { skipped: true }; }
  const days = [];
  for (const station of ORDER.filter(s => STATIONS[s])) for (let i = 0; i < 7; i++) {
    const date = addDays(week.start, i); if (date < START || noRouteDay(date)) continue;
    days.push(D.build(station, date, await D.dayOf(station, date, o), await D.submitted(station, date, o)));   // a failed read stops the run: 6:20 and 7:00 try again rather than send a wrong count
  }
  if (!days.length) { log('dispatch-week: no days to report'); return { skipped: true }; }
  const mail = render(build(week, days));
  fs.mkdirSync(dir, { recursive: true, mode: 0o700 }); fs.writeFileSync(path.join(dir, `week-${week.start}.html`), mail.html, { mode: 0o600 });
  if (!live || trigger !== 'auto') { log(`dispatch-week (not emailed): ${mail.subject}`); return { dryRun: true, mail }; }
  await sink.email({ ...mail, id: `DII5:week-${week.start}`, list: 'dispatcher' });   // same addresses as the daily report; the script wants an id that starts with a station
  sent[week.start] = new Date(now).toISOString(); fs.writeFileSync(sentFile, JSON.stringify(sent), { mode: 0o600 });
  log('dispatch-week: emailed ' + mail.subject); return { mail };
}
module.exports = { run, build, render, START };
