'use strict';
// Daily Dispatcher checklist report (Clifford, 2026-12-21): when dispatch presses Submit, that station's day is emailed to Clifford and
// Orlando, and Orlando gets a short text that it is in his email. Not submitted by 11:30 PM station time: it goes out as it stands and says so. DII4 and DII5 submit separately. Addresses are in the sink script's
// DISPATCH_REPORT_TO property and the number in .env, never here. No browser, so it does not wait in the job queue.
const fs = require('fs'), path = require('path');
const { STATIONS, env } = require('./config');
const { parts, noRouteDay } = require('./time');
const { quoSend } = require('./dvic-texts');
const V = require('./ops-report-view');
const SITE = 'https://ops.bigreddelivery.com';
const SETTLE_MS = 90000;     // the site's storage can take up to a minute to show the last ticks everywhere
const AUTO_AT = 23 * 60 + 32;   // 11:30 PM deadline, plus time for a last-minute Submit to show
const START = '2026-12-21';  // first day with a report: earlier days are never sent unsubmitted
const TRIES = 12, WAIT_MS = 5 * 60000, TEXT_TRIES = 3;
const addDays = (d, n) => new Date(Date.parse(d + 'T12:00:00Z') + n * 864e5).toISOString().slice(0, 10);
const dow = d => new Date(d + 'T12:00:00Z').getUTCDay();
const long = d => new Intl.DateTimeFormat('en-US', { timeZone: 'UTC', weekday: 'long', month: 'short', day: 'numeric' }).format(new Date(d + 'T12:00:00Z'));

async function site(q, { fetchImpl = globalThis.fetch, key = env('REPORT_KEY'), url = env('SITE_URL', SITE) } = {}) {
  if (!key) throw new Error('REPORT_KEY is not set');
  const r = await fetchImpl(`${url}/api/checklist?${new URLSearchParams({ list: 'dispatcher', ...q })}`, { headers: { 'X-Report-Key': key }, redirect: 'manual' });
  if (!r.ok) throw new Error('the site answered ' + r.status);
  return r.json();
}
const submitted = async (station, date, o) => (await site({ station, date, submitted: '1' }, o)).submitted || null;
async function dayOf(station, date, o) {   // from the quarter's start, so weekly, monthly and quarterly ticks (filed under their period's first day) are in it too
  const sunday = addDays(date, -dow(date)), quarter = V.periodStart(date, 'quarter');
  const j = await site({ station, from: sunday < quarter ? sunday : quarter, to: date }, o);
  if (!Array.isArray(j.entries) || !Array.isArray(j.tasks)) throw new Error('unexpected reply from the site');
  return j;
}

// Which tasks were due on `date`, each judged on the station's own clock.
function build(station, date, checks, submit, auto = false) {
  const tz = STATIONS[station].tz, rows = [];
  for (const t of checks.tasks) {
    const every = t.every || 'day', goal = Math.max(1, Math.floor(t.times || 1)); let period = date;
    if (every === 'asneeded') continue;
    if (every === 'day') { if ((t.days || []).length && !t.days.includes(dow(date))) continue; }
    else if (every === 'once') { if (t.dueDate !== date) continue; }
    else if (every === 'week') { if ((t.dueDow == null ? 6 : t.dueDow) !== dow(date)) continue; period = addDays(date, -dow(date)); }
    else { period = V.periodStart(date, every); if (V.dueDate(t, period) !== date) continue; }
    const mins = V.minutes(t.due), hit = checks.entries.filter(e => e.id === t.id && e.period === period).sort((a, b) => a.at - b.at), by = V.settle(hit, goal), one = V.judge(by, date, mins, tz);
    rows.push({ id: t.id, section: t.section, text: t.text, by: mins === null ? '' : V.clock(mins), goal, count: V.finished(hit).length, ...one, who: (by || hit[hit.length - 1] || {}).by || '', notes: hit.map(e => e.note).filter(Boolean) });
  }
  const n = s => rows.filter(r => r.state === s).length;
  return { station, date, submit, auto, rows, counts: { due: rows.length, ontime: n('ontime'), late: n('late'), missed: n('missed'), notdone: n('notdone') } };
}

function render(r) {
  const { RED, GREEN, AMBER, GREY, LINE } = V.COLOR, esc = V.esc, c = r.counts, tz = STATIONS[r.station].tz, zone = STATIONS[r.station].zone;
  const subject = `${r.station} dispatch, ${long(r.date)}: ${c.ontime} of ${c.due} tasks done on time${r.auto ? ' (not submitted)' : ''}`;
  const small = t => `<div style="font-size:12px;color:${GREY};line-height:1.45">${t}</div>`, h2 = t => `<h2 style="font-size:16px;margin:26px 0 8px;color:#101828">${t}</h2>`;
  const verdict = x => (x.state === 'ontime' ? ['On time', GREEN] : x.state === 'late' ? ['Late', AMBER] : x.state === 'notdone' ? ['Marked not completed', RED] : [x.count ? `${x.count} of ${x.goal} done` : 'Not done', RED]);
  const strong = ([t, color]) => `<span style="font-weight:600;color:${color}">${esc(t)}</span>`;
  const note = (label, t) => `<div style="margin:6px 0 0;padding:4px 0 4px 10px;border-left:3px solid #98A2B3;font-size:13px;line-height:1.45;color:#101828"><b>${label}:</b> ${esc(t).replace(/\n/g, '<br>')}</div>`;
  const s = r.submit, at = s && V.et(s.at, tz), when = s ? `${at.date === r.date ? '' : long(at.date) + ' '}${V.clock(at.mins)} ${zone}` : '';
  const line = [`${c.late} late`, `${c.missed} not done`, c.notdone ? `${c.notdone} marked not completed` : ''].filter(Boolean).join(', '), behind = r.rows.filter(x => x.state !== 'ontime');
  let h = `<p style="font-size:18px;margin:0 0 4px;color:#101828"><b>${c.ontime} of ${c.due}</b> tasks done on time at ${r.station}</p><p style="font-size:14px;margin:0 0 4px">${line}</p>`
    + small(`${long(r.date)}. ${s ? `Submitted by ${esc(s.by)} at ${when}.` : r.auto ? `<b style="color:${RED}">Dispatch did not submit it by 11:30 PM ${zone}</b>, so this is what was filled out.` : 'Not submitted yet.'} Times are ${zone}.`) + (s && s.note ? note('End-of-day note', s.note) : '');
  if (behind.length) h += h2('Late or not done') + `<ul style="margin:0;padding-left:20px">${behind.map(x => `<li style="margin:0 0 6px;font-size:14px;line-height:1.45">${esc(x.text)}: ${strong(verdict(x))}${x.when ? ` (${esc(x.when)}${x.by ? `, due ${x.by}` : ''})` : x.by ? ` (due ${x.by})` : ''}</li>`).join('')}</ul>`;
  const td = x => `<td style="padding:9px 12px 9px 0;border-top:1px solid ${LINE};vertical-align:top;font-size:14px;line-height:1.4">${x}</td>`;
  h += h2('Every task') + `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border-collapse:collapse">` + [...new Set(r.rows.map(x => x.section))].map(sec =>
    `<tr><td colspan="2" style="padding:16px 0 5px;font-size:13px;font-weight:600;color:#101828">${esc(sec)}</td></tr>` + r.rows.filter(x => x.section === sec).map(x =>
      `<tr>${td(esc(x.text) + (x.by ? small(`Due ${x.by}`) : '') + x.notes.map(n => note('Note', n)).join(''))}<td width="34%" style="padding:9px 0;border-top:1px solid ${LINE};vertical-align:top;font-size:14px;line-height:1.4">${strong(verdict(x))}${x.when ? small(esc(x.when) + (x.who && !(s && s.by === x.who) ? `, ${esc(x.who)}` : '')) : ''}${x.logged ? small(`Ticked after the due time: ${esc(x.logged)}`) : ''}</td></tr>`).join('')).join('') + '</table>';
  const html = `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"></head><body style="margin:0;background:#fff;font-family:-apple-system,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;color:#344054"><div style="max-width:680px;margin:0 auto;padding:20px 16px">${h}</div></body></html>`;
  const text = [subject, line, ...(r.auto ? ['Dispatch did not submit it by 11:30 PM, so this is what was filled out.'] : []), ...(s && s.note ? ['Note: ' + s.note] : []), '', ...behind.map(x => `${x.text}: ${verdict(x)[0]}${x.when ? ` (${x.when})` : ''}`)].join('\n');
  return { subject, html, text };
}
const alertText = (station, date, auto) => `BRDZ Ops Center: the ${station} Dispatcher checklist report for ${long(date)} is in your email.${auto ? ' Dispatch did not submit it.' : ''}`;

const dirOf = dataDir => { const d = path.join(dataDir, 'dispatch-report'); fs.mkdirSync(d, { recursive: true, mode: 0o700 }); return d; };
// One look at both stations. State per "DII5:2026-12-21": { emailed, auto, done, tries, textTries, next }.
async function tick({ dataDir, sink, log = () => {}, now = Date.now(), fetchImpl, key, send = quoSend, textTo = env('DISPATCH_TEXT_TO') }) {
  const dir = dirOf(dataDir), file = path.join(dir, 'state.json'); let all = {};
  try { all = JSON.parse(fs.readFileSync(file, 'utf8')); } catch (e) {}
  const save = () => { for (const k of Object.keys(all)) if (k.slice(5) < addDays(new Date(now).toISOString().slice(0, 10), -14)) delete all[k]; fs.writeFileSync(file, JSON.stringify(all), { mode: 0o600 }); };
  const o = { fetchImpl, ...(key ? { key } : {}) }, did = [];
  for (const st of Object.keys(STATIONS)) {
    const p = parts(now, STATIONS[st].tz);
    for (const date of p.mins < 12 * 60 ? [addDays(p.date, -1), p.date] : [p.date]) {   // a day closed after midnight, or while the Mac was off, still goes out the next morning
      const id = `${st}:${date}`, s = all[id] || {};
      if (s.done || s.next > now) continue;
      try {
        if (!s.emailed) {
          const sub = await submitted(st, date, o);
          const auto = !sub && date >= START && !noRouteDay(date) && (date < p.date || p.mins >= AUTO_AT);
          if (!auto && (!sub || now - sub.at < SETTLE_MS)) continue;
          all[id] = s;
          const mail = render(build(st, date, await dayOf(st, date, o), sub, auto));
          fs.writeFileSync(path.join(dir, `${st}-${date}.html`), mail.html, { mode: 0o600 });
          await sink.email({ ...mail, id, list: 'dispatcher' });   // the web app sends one id only once
          s.emailed = new Date(now).toISOString(); s.auto = auto; s.tries = 0; save(); did.push(id); log(`dispatch-report: emailed ${id}${auto ? ' (not submitted)' : ''}`);
        }
        if (/^\+1\d{10}$/.test(String(textTo || ''))) {
          s.textTries = (s.textTries || 0) + 1; save();   // counted before sending, so a crash cannot repeat it forever
          const v = await send({ to: textTo, content: alertText(st, date, s.auto) });
          if (v !== 'ok') { log(`dispatch-report: text for ${id} not sent, try ${s.textTries}: ${String(v).replace(/\+?\d[\d\s().-]{5,}\d/g, '[number]').slice(0, 120)}`); if (s.textTries >= TEXT_TRIES) s.done = true; else s.next = now + WAIT_MS; save(); continue; }
          log(`dispatch-report: texted for ${id}`);
        } else log(`dispatch-report: no text for ${id}, DISPATCH_TEXT_TO is not set`);
        s.done = true; save();
      } catch (e) {
        log(`dispatch-report ${id}: ${e.message}`);
        if (all[id] !== s) continue;   // only the look for a Submit failed: look again next minute
        s.tries = (s.tries || 0) + 1; s.next = now + WAIT_MS; if (s.tries >= TRIES) { s.done = true; log(`dispatch-report ${id}: GAVE UP after ${TRIES} tries`); } save();
      }
    }
  }
  return did;
}
// Builds a station's page for a day (today unless given) as it stands. Sends nothing.
async function preview({ dataDir, station, log = () => {}, now = Date.now(), date = parts(now, STATIONS[station].tz).date, fetchImpl, key }) {
  const o = { fetchImpl, ...(key ? { key } : {}) }, mail = render(build(station, date, await dayOf(station, date, o), await submitted(station, date, o)));
  const f = path.join(dirOf(dataDir), `preview-${station}-${date}.html`); fs.writeFileSync(f, mail.html, { mode: 0o600 });
  log(`dispatch-report (preview, not emailed): ${mail.subject} -> ${f}`); return { mail };
}
module.exports = { tick, preview, build, render, alertText, dayOf, submitted, START };
