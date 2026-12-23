'use strict';
// Netradyne hits -> Safety Downgrades on the Ops Center site (Clifford, 2026-12-22).
//   Reads Cortex's Safety Dashboard events (read-only GET, a week at a time), posts them to the site's /api/safety.
//   The site keeps only new hits of drivers who are active on the HR driver list, and puts them in Undetermined.
//   It never changes a hit that is already there, so reading the same days again is safe.
//   First run per station: everything since START. After that: the last 8 days, so late events and new drivers are picked up.
const fs = require('fs'), path = require('path');
const { COMPANY_ID, STATIONS, CORTEX, env } = require('../config');
const { parts } = require('../time');
const { dataSet } = require('./ops-report');
const SITE = 'https://ops.bigreddelivery.com', DS = 'da_dsp_station_daily_safety_oss_events_real_time';
const START = '2026-11-26';   // Thanksgiving Day 2026
const LOOK_BACK = 7, CHUNK = 7, SEND = 400;   // Cortex refuses (400) daily ranges much over a week; the site takes 500 hits a call

const addDays = (d, n) => new Date(Date.parse(d + 'T12:00:00Z') + n * 864e5).toISOString().slice(0, 10);

// Amazon's type / subtype -> the policy's hit types. Two of these are readings a reviewer can change on the page:
// a Moderate stop sign is taken as a rolling stop and a Severe one as 6+ mph; Amazon does not tell red from yellow lights.
function hitType(type, subtype) {
  const t = String(type || ''), s = String(subtype || '');
  if (/^speeding/i.test(t)) return 'speeding';
  if (/stop sign/i.test(s)) return /severe/i.test(s) ? 'stop_6plus' : 'rolling_stop';
  if (/traffic light/i.test(s)) return 'red';
  if (/distraction/i.test(t)) return /phone/i.test(s) ? 'phone' : 'distraction';
  if (/following/i.test(t)) return 'following';
  if (/seat ?belt/i.test(t)) return 'seatbelt';
  return 'other';
}
const num = v => { const x = parseFloat(v); return isFinite(x) && x > 0 ? Math.round(x) : null; };
function detail(r, type) {
  const v = num(r.vehicle_speed), limit = num(r.speed_limit), s = String(r.dashboard_metric_subtype || r.subtype || '').trim();
  if (type === 'speeding') return v && limit ? `${v} mph in a ${limit}` : v ? `${v} mph` : '';
  if (type === 'red') return `red or yellow? Check the video${v ? `, ${v} mph` : ''}`;
  if (type === 'stop_6plus' || type === 'rolling_stop') return `${s}${v ? `, ${v} mph` : ''}`;
  return type === 'other' ? [r.dashboard_metric_type || r.type, s].filter(Boolean).join(', ') : s;
}
// One Cortex row -> { hit } or { skip: reason }.
function toHit(r, st) {
  const id = String(r.event_id || ''), driverId = String(r.transporter_id || '').trim(), m = String(r.event_start_time_local || '').match(/^(\d{4}-\d{2}-\d{2})[ T](\d{2}:\d{2})/);
  if (!driverId) return { skip: 'no driver' };
  if (!/^[\w-]{1,80}$/.test(id) || !/^[\w-]{1,80}$/.test(driverId) || !m) return { skip: 'unreadable' };
  const type = hitType(r.dashboard_metric_type || r.type, r.dashboard_metric_subtype || r.subtype), text = detail(r, type).slice(0, 200), raw = String(r.video_url || '').trim(), link = raw && !/^https?:/i.test(raw) ? 'https://' + raw : raw.replace(/^http:/i, 'https:');
  return { hit: { id, station: st, driverId, type, date: m[1], time: m[2], ...(text ? { detail: text } : {}), ...(/^https:\/\/([\w-]+\.)*netradyne\.com\//i.test(link) && link.length <= 2000 ? { link } : {}) } };
}
function chunks(from, to) { const out = []; for (let a = from; a <= to; a = addDays(a, CHUNK)) { const b = addDays(a, CHUNK - 1); out.push([a, b < to ? b : to]); } return out; }

async function send(hits, { fetchImpl = globalThis.fetch, key = env('REPORT_KEY'), site = env('SITE_URL', SITE) } = {}) {
  const sum = { added: 0, inactive: 0, unknown: 0 };
  for (let i = 0; i < hits.length; i += SEND) {
    const r = await fetchImpl(`${site}/api/safety`, { method: 'POST', redirect: 'manual', headers: { 'Content-Type': 'application/json', 'X-Report-Key': key }, body: JSON.stringify({ action: 'feed', hits: hits.slice(i, i + SEND) }) });
    const j = await r.json().catch(() => null);
    if (!r.ok || !j || !j.ok) throw new Error(`the site answered ${r.status}${j && j.error ? ': ' + j.error : ''}`);
    for (const k of Object.keys(sum)) sum[k] += j[k] || 0;
  }
  return sum;
}

async function run({ browser, sink, station: st, log = () => {}, dataDir, now = Date.now(), origin = CORTEX, fetchImpl, key = env('REPORT_KEY') }) {
  if (!key) { log('safety-feed: REPORT_KEY is not set'); return { error: 'REPORT_KEY is not set' }; }
  const today = parts(now, STATIONS[st].tz).date, dir = path.join(dataDir, 'safety-feed'), mark = path.join(dir, st + '.json');
  const from = fs.existsSync(mark) ? addDays(today, -LOOK_BACK) : START, rows = new Map(), skipped = {};
  const tab = await browser.openTab();
  try {
    await tab.goto(`${origin}/performance?pageId=dsp_safety&navMenuVariant=external&station=${st}&companyId=${COMPANY_ID}&tabId=safety-dsp-daily-tab&timeFrame=Daily&to=${today}`);
    if (tab.signInWall()) return { signIn: true };
    for (const [a, b] of chunks(from, today)) for (const r of await dataSet(tab, DS, st, a, b, 'Daily')) if (!r.station_code || r.station_code === st) rows.set(String(r.event_id), r);
  } catch (e) { if (e.message === 'SIGNIN') { log(`safety-feed ${st}: Cortex sign-in needed`); return { signIn: true }; } throw e; }
  finally { await tab.close(); }
  const hits = [], kinds = {};
  for (const r of rows.values()) { const x = toHit(r, st); if (x.skip) skipped[x.skip] = (skipped[x.skip] || 0) + 1; else { hits.push(x.hit); kinds[x.hit.type] = (kinds[x.hit.type] || 0) + 1; } }
  const left = Object.entries(skipped).map(([k, v]) => `${v} ${k}`).join(', ');
  if (sink && sink.dryRun) { log(`safety-feed ${st} DRY RUN ${from} to ${today}: ${rows.size} events, ${hits.length} would be sent ${JSON.stringify(kinds)}${left ? '; skipped ' + left : ''}`); return { rows: 0, dry: hits.length }; }
  const s = await send(hits, { fetchImpl, key });
  fs.mkdirSync(dir, { recursive: true, mode: 0o700 }); fs.writeFileSync(mark, JSON.stringify({ at: new Date(now).toISOString(), from, to: today, ...s }), { mode: 0o600 });
  log(`safety-feed ${st} ${from} to ${today}: ${rows.size} events ${JSON.stringify(kinds)}; ${s.added} new, ${s.inactive} of inactive drivers, ${s.unknown} of drivers not on the HR list${left ? '; skipped ' + left : ''}`);
  return { rows: s.added, ...s };
}
module.exports = { run, toHit, hitType, chunks, send, START };
