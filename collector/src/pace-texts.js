'use strict';
// Pace Check texts (Grok/Moonwood "Pace Check: 5-Minute Quo Text Sender"). Dispatch reviews texts on the Pace Check page and
// presses Send -> Form rows type=pctext on "BRDZ Late RTS Requests". Once a minute 12:00-11:55 PM ET we plan each new press with
// Grok's own pc-shared planSend (2-hour guard per driver, expiry, the driver must still be on the route), append a PaceTexts
// status row, then send from the Quo Operations line. Phones: personal phones from today's Associates read (DVIC's private
// file). Route-assigned phones are not kept by the collector, so a "route phone" request fails with a clear reason.
// Sends only with PACE_TEXTS=live. Phone numbers and message bodies are never logged.
const fs = require('fs'), path = require('path');
const { LEGACY, env } = require('./config');
const PC = require(path.join(LEGACY, 'pace-check', 'src', 'pc-shared.js'));
const { quoSend } = require('./dvic-texts');
const PACE_SHEET = '1vL_RuEbMppLA07juO8ztXLbyMNjpzBHIYekg3dDneQo', REQ_SHEET = '1Q8Yq62M2EEbccarESWzQDESq3jKbDBNkqfHDCOPvshk';
const objects = rows => { if (!rows.length) return []; const h = rows[0].map(x => String(x).trim().toLowerCase()); return rows.slice(1).map(r => { const o = {}; h.forEach((k, i) => { o[k] = r[i] === undefined ? '' : r[i]; }); return o; }); };
const today = (st, ms) => new Intl.DateTimeFormat('en-CA', { timeZone: PC.STATIONS[st].tz, year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(ms));

function dirs(dataDir) { const d = path.join(dataDir, 'pace'); fs.mkdirSync(d, { recursive: true, mode: 0o700 }); return d; }
// latest Pace Check output per station, saved by the late-rts job (planSend checks the route + driver against it)
function saveData(dataDir, st, out) { fs.writeFileSync(path.join(dirs(dataDir), `pace-check-${st}.json`), JSON.stringify(out), { mode: 0o600 }); }
const readJson = (f, d) => { try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch (e) { return d; } };
function personalPhones(dataDir, now) {
  const day = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/New_York', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(now));
  const f = readJson(path.join(dataDir, 'dvic-private', 'personal-phones-' + day + '.json'), null), byTid = {};
  ((f && f.associates) || []).forEach(a => { if (a.tid && a.phone) byTid[a.tid] = a.phone; });
  return { have: !!f, byTid };
}

async function tick({ dataDir, read, sink, log = () => {}, now = Date.now(), send = quoSend, enqueuePhones = () => {}, live = env('PACE_TEXTS') === 'live' }) {
  if (!live) return { off: true };
  const [reqRaw, textsRaw] = await Promise.all([read(REQ_SHEET, 'Requests'), read(PACE_SHEET, 'PaceTexts')]);
  if (!textsRaw.length || String(textsRaw[0][0]).trim().toLowerCase() !== 'request_id') throw new Error('PaceTexts header not readable');
  const texts = objects(textsRaw), handled = {}; texts.forEach(r => { if (r.request_id) handled[r.request_id] = 1; });
  const stateF = path.join(dirs(dataDir), 'sends.json'), local = readJson(stateF, { requests: {}, claims: [] });
  const reqs = objects(reqRaw).filter(r => String(r.type).toLowerCase() === 'pctext' && r.request_id && !handled[r.request_id] && !local.requests[r.request_id])
    .map(r => ({ request_id: r.request_id, station: String(r.station).toUpperCase(), route_code: r.route_code, driver_key: r.rescuer, phone_type: r.mode, message: r.status, by: r.requested_by,
      ms: +r.client_epoch > 1e11 ? +r.client_epoch : Date.parse(r.timestamp) }))
    .filter(r => PC.STATIONS[r.station] && isFinite(r.ms) && today(r.station, r.ms) === today(r.station, now)).sort((a, b) => a.ms - b.ms);
  if (!reqs.length) return { idle: true };
  const ph = personalPhones(dataDir, now);
  if (!ph.have) { enqueuePhones(); log('pace-texts: waiting for today\'s phone list'); return { waiting: true }; }
  const phones = { route: {}, routeByTid: {}, routeByRouteTid: {}, routeByTidRoute: {}, personal: ph.byTid };
  const iso = new Date(now).toISOString(), rows = [], calls = [];
  for (const r of reqs) {
    const data = readJson(path.join(dirs(dataDir), `pace-check-${r.station}.json`), null);
    const log2 = PC.logFromRows(texts.filter(t => t.station === r.station), today(r.station, now)).concat(local.claims);
    const plan = PC.planSend(r, { data, log: log2, phones, mode: 'live', now });
    local.requests[r.request_id] = plan.status;
    const code = String(r.route_code || '').trim().toUpperCase();
    rows.push([r.request_id, r.station, today(r.station, now), code, r.driver_key || '', plan.status, iso, JSON.stringify({ last4: plan.last4 || '', phone_type: r.phone_type || '', why: plan.why || '', by: r.by || '' })]);
    if (plan.status === 'sending') { local.claims.push({ key: plan.key, route: code, status: 'sending', at: now, request_id: r.request_id }); calls.push(Object.assign({ request_id: r.request_id, key: plan.key, last4: plan.last4, station: r.station }, plan.call)); }
  }
  fs.writeFileSync(stateF, JSON.stringify(local), { mode: 0o600 });                   // claims on disk before anything is sent
  await sink.write(PACE_SHEET, [{ op: 'appendRows', tab: 'PaceTexts', values: rows }], 'pace-texts-status');
  const done = [];
  for (const c of calls) {
    const v = await send({ to: c.to, content: c.content }), ok = v === 'ok';
    local.requests[c.request_id] = ok ? 'sent' : 'failed';
    local.claims.forEach(x => { if (x.request_id === c.request_id) { x.status = ok ? 'sent' : 'failed'; if (ok) x.at = Date.now(); } });
    fs.writeFileSync(stateF, JSON.stringify(local), { mode: 0o600 });
    done.push([c.request_id, c.station, today(c.station, now), c.route, c.key, ok ? 'sent' : 'failed', new Date().toISOString(), JSON.stringify({ last4: c.last4, why: ok ? '' : String(v).replace(/\+?\d[\d\s().-]{5,}\d/g, '[number]').slice(0, 120) })]);
  }
  if (done.length) await sink.write(PACE_SHEET, [{ op: 'appendRows', tab: 'PaceTexts', values: done }], 'pace-texts-sent');
  log(`pace-texts: ${reqs.length} request(s): ${rows.map(x => x[3] + '=' + x[5]).join(', ')}${done.length ? '; ' + done.map(x => x[3] + '=' + x[5]).join(', ') : ''}`);
  return { planned: rows.length, sent: done.filter(x => x[5] === 'sent').length };
}
// keep claims/requests only for 2 days
function prune(dataDir, now = Date.now()) {
  const f = path.join(dirs(dataDir), 'sends.json'), s = readJson(f, null); if (!s) return;
  s.claims = (s.claims || []).filter(c => now - c.at < 2 * 86400000); fs.writeFileSync(f, JSON.stringify(s), { mode: 0o600 });
}
module.exports = { tick, saveData, prune, PACE_SHEET };
