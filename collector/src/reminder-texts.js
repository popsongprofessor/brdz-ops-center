'use strict';
// Driver Reminder texts (Grok/Lucy "reminders-send-poll": pipeline/send-check.js + send-record.js). Dispatch ticks drivers on the
// Driver Reminders page and presses Text -> Form rows type=remind on "BRDZ Late RTS Requests" (route_code = "CX1,CX2,...");
// "Re-check CDF" -> type=remind-refresh. Once a minute we plan each new press with Grok's own core.js planRequest (one combined
// text per driver, only reasons not texted yet today, open stops only), append ReminderSends status rows on BRDZ Late RTS Data,
// then (live only) send from the Quo Operations line to the driver's personal phone and append sent / failed rows.
// Practice mode (default) never sends: it records "practice" rows so the page shows what would have gone out.
// Sends only with REMINDER_TEXTS=live (Clifford's OK). Phone numbers and message bodies are never logged or written to sheets.
const fs = require('fs'), path = require('path');
const { SHEETS, env } = require('./config');
const C = require(path.join(__dirname, '..', '..', 'tools', 'driver-reminders', 'src', 'core.js'));
const RM = require('./jobs/reminders');
const { quoSend } = require('./dvic-texts');
const REQ_SHEET = '1Q8Yq62M2EEbccarESWzQDESq3jKbDBNkqfHDCOPvshk', TAB = 'ReminderSends';
const HEAD = ['request_id', 'station', 'date', 'route', 'status', 'status_at_iso', 'detail'];
const EXPIRE_MIN = 15;
const objects = rows => { if (!rows.length) return []; const h = rows[0].map(x => String(x).trim().toLowerCase()); return rows.slice(1).map(r => { const o = {}; h.forEach((k, i) => { o[k] = r[i] === undefined ? '' : r[i]; }); return o; }); };
const readJson = (f, d) => { try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch (e) { return d; } };
function stateFile(dataDir, st, day) { const d = path.join(dataDir, 'reminders'); fs.mkdirSync(d, { recursive: true, mode: 0o700 }); return path.join(d, `sends-${st}-${day}.json`); }
const save = (f, o) => fs.writeFileSync(f, JSON.stringify(o), { mode: 0o600 });
const scrub = v => String(v).replace(/\+?\d[\d\s().-]{5,}\d/g, '[number]').slice(0, 120);

async function tick({ dataDir, read, sink, log = () => {}, now = Date.now(), send = quoSend, enqueue = () => {}, enqueuePhones = () => {}, live = env('REMINDER_TEXTS') === 'live' }) {
  const mode = live ? 'live' : 'practice';
  const [reqRaw, sendsRaw] = await Promise.all([read(REQ_SHEET, 'Requests'), read(SHEETS.lateRts, TAB)]);
  if (!sendsRaw.length || String(sendsRaw[0][0]).trim().toLowerCase() !== 'request_id') throw new Error(TAB + ' header not readable');
  const sendObjs = objects(sendsRaw), handled = {}; sendObjs.forEach(r => { if (r.request_id) handled[r.request_id] = 1; });
  const reqs = objects(reqRaw);
  const iso = new Date(now).toISOString(), rows = [], calls = [], summary = [];
  for (const st of Object.keys(C.STATIONS)) {
    const day = C.dayIn(now, C.STATIONS[st].tz), sf = stateFile(dataDir, st, day), local = readJson(sf, { requests: {}, routes: {} });
    const mine = reqs.filter(r => String(r.station).toUpperCase() === st && /^remind/i.test(r.type) && r.request_id && !handled[r.request_id] && !local.requests[r.request_id])
      .map(r => Object.assign(r, { ms: +r.client_epoch > 1e11 ? +r.client_epoch : Date.parse(r.timestamp) }))
      .filter(r => isFinite(r.ms) && C.dayIn(r.ms, C.STATIONS[st].tz) === day).sort((x, y) => x.ms - y.ms);
    if (!mine.length) continue;
    const texts = mine.filter(r => String(r.type).toLowerCase() === 'remind');
    const phones = RM.phonesByTid(dataDir, now);
    if (texts.length && !phones) { enqueuePhones(); log('reminder-texts: waiting for today\'s phone list'); continue; }
    mine.filter(r => String(r.type).toLowerCase() === 'remind-refresh').forEach(r => {
      local.requests[r.request_id] = 'refresh';
      rows.push([r.request_id, st, day, '', 'recheck', iso, JSON.stringify({ why: 'CDF re-check requested' })]);
      summary.push(st + ' CDF re-check');
    });
    if (mine.some(r => String(r.type).toLowerCase() === 'remind-refresh')) enqueue('reminders-cdf', st);
    const L = RM.loadLocal(dataDir, st, day), snap = L && L.snap;
    for (const r of texts) {
      local.requests[r.request_id] = 'planned';
      const routes = String(r.route_code || '').split(/[\s,;]+/).filter(Boolean);
      if (now - r.ms > EXPIRE_MIN * 60000) { routes.forEach(code => rows.push([r.request_id, st, day, code.toUpperCase(), 'expired', iso, JSON.stringify({ why: 'not handled within ' + EXPIRE_MIN + ' min; press Text again' })])); continue; }
      if (!snap) { routes.forEach(code => rows.push([r.request_id, st, day, code.toUpperCase(), 'failed', iso, JSON.stringify({ why: 'today\'s list is not compiled yet' })])); continue; }
      const state = C.sendState(sendObjs, st, day);
      Object.keys(local.routes).forEach(code => { const o = local.routes[code], s = state[code] || (state[code] = { keys: {}, status: '' }); o.keys.forEach(k => { s.keys[k] = 1; }); if (o.status) { s.status = o.status; s.at = o.at; } });
      const plan = C.planRequest({ request_id: r.request_id, routes }, snap, phones || {}, state, mode);
      plan.results.forEach(x => {
        rows.push([r.request_id, st, day, x.route, x.status, iso, JSON.stringify({ last4: x.last4 || '', keys: x.keys || [], why: x.why || '', by: r.requested_by || '' })]);
        if (x.status === 'sending') { const o = local.routes[x.route] || (local.routes[x.route] = { keys: [] }); o.status = 'sending'; o.at = now; x.keys.forEach(k => { if (o.keys.indexOf(k) < 0) o.keys.push(k); }); }
      });
      plan.calls.forEach(c => calls.push(Object.assign({ request_id: r.request_id, station: st, day, file: sf }, c)));
      summary.push(r.request_id + ' ' + st + ': ' + plan.results.map(x => x.route + '=' + x.status).join(', '));
    }
    save(sf, local);                                                           // claims on disk before anything is sent
  }
  if (!rows.length) return { idle: true };
  await sink.write(SHEETS.lateRts, [{ op: 'appendRows', tab: TAB, values: rows }], 'reminder-texts-status');
  const done = [];
  for (const c of calls) {
    const v = await send({ to: c.to, content: c.content }), ok = v === 'ok';
    const local = readJson(c.file, { requests: {}, routes: {} }), o = local.routes[c.route] || (local.routes[c.route] = { keys: [] });
    if (ok) { o.status = 'sent'; c.keys.forEach(k => { if (o.keys.indexOf(k) < 0) o.keys.push(k); }); } else { o.status = 'failed'; o.keys = o.keys.filter(k => c.keys.indexOf(k) < 0); }
    o.at = Date.now(); save(c.file, local);
    done.push([c.request_id, c.station, c.day, c.route, ok ? 'sent' : 'failed', new Date().toISOString(), JSON.stringify({ last4: c.last4, keys: ok ? c.keys : [], why: ok ? '' : scrub(v) })]);
  }
  if (done.length) await sink.write(SHEETS.lateRts, [{ op: 'appendRows', tab: TAB, values: done }], 'reminder-texts-sent');
  log(`reminder-texts (${mode}): ${summary.join('; ')}${done.length ? '; ' + done.map(x => x[3] + '=' + x[4]).join(', ') : ''}`);
  return { planned: rows.length, sent: done.filter(x => x[4] === 'sent').length };
}
// keep 3 days of local send state
function prune(dataDir, now = Date.now()) {
  const d = path.join(dataDir, 'reminders'); let names = []; try { names = fs.readdirSync(d); } catch (e) { return; }
  names.forEach(n => { const f = path.join(d, n); try { if (now - fs.statSync(f).mtimeMs > 3 * 86400000) fs.unlinkSync(f); } catch (e) {} });
}
module.exports = { tick, prune, HEAD, TAB, EXPIRE_MIN };
