'use strict';
/* DVIC text sender: private box storage + phone helpers. NOTHING here ever prints or returns a full phone number except phones.js's resolve(),
   whose result goes only into the transient wave file. Private folder: /home/box/dvic-private (dir 0700, files 0600; DVIC_PRIVATE overrides it for tests). */
const fs = require('fs'), path = require('path');
const D = require('../pipeline/dvic-lib.js'), L = D.L;
const PRIV = process.env.DVIC_PRIVATE ? path.resolve(process.env.DVIC_PRIVATE) : '/home/box/dvic-private';
const QUO = { inboxId: 'PNX0ANYmnR', name: 'Operations', from: '+16163334085' };   // Quo "Operations" inbox (same as the pace texts and Driver Reminders)
const DATA_ID = D.DATA_ID, REQ_ID = '1eCsweIOr1DQ4N7H4viXBizJ_i1W_EcUIZvo65WKaFOs';
const STUCK_MIN = 10;
function dir() { fs.mkdirSync(PRIV, { recursive: true, mode: 0o700 }); try { fs.chmodSync(PRIV, 0o700); } catch (e) {} return PRIV; }
function readJson(name, dflt) { try { return JSON.parse(fs.readFileSync(path.join(dir(), name), 'utf8')); } catch (e) { return dflt; } }
function writeJson(name, obj) { const f = path.join(dir(), name), tmp = f + '.tmp' + process.pid; fs.writeFileSync(tmp, JSON.stringify(obj), { mode: 0o600 }); fs.renameSync(tmp, f); return f; }
function etDay(ms) { return L.parts(ms, 'America/New_York').date; }
function loadState(day) { const s = readJson('state-' + day + '.json', null); return s && s.texts ? s : { day: day, texts: {}, summaries: {} }; }
function saveState(s) { return writeJson('state-' + s.day + '.json', s); }
function normalizePhone(raw) {
  let d = String(raw == null ? '' : raw).replace(/\D/g, '');
  if (d.length === 11 && d[0] === '1') d = d.slice(1);
  if (d.length !== 10 || !/^[2-9]\d{2}[2-9]\d{6}$/.test(d)) return null;
  return '+1' + d;
}
const last4 = p => String(p || '').replace(/\D/g, '').slice(-4);
// scrub an error text before it goes to a sheet / chat: no phone-like digit runs, no control characters, short
function scrub(s, max) { return String(s == null ? '' : s).replace(/[\u0000-\u001f\u007f]+/g, ' ').replace(/\+?\d[\d\s().-]{5,}\d/g, '[number]').replace(/\s+/g, ' ').trim().slice(0, max || 120); }
const STATUS_HEAD = ['request_id', 'type', 'station', 'date', 'status', 'status_at_iso', 'detail', 'phone_last4'];
function statusRow(id, station, date, status, detail, nowMs) { return [id, 'text', station, date, status, new Date(nowMs).toISOString(), scrub(detail, 160), '']; }   // phone_last4 stays blank: no phone trace in the shared sheet
function objects(rows) {
  if (!rows || !rows.length) return [];
  const head = rows[0].map(h => String(h).trim().toLowerCase());
  return rows.slice(1).map((r, i) => { const o = { row: i + 2 }; head.forEach((k, j) => { o[k] = r[j] === undefined ? '' : r[j]; }); return o; }).filter(o => Object.keys(o).some(k => k !== 'row' && String(o[k]).trim() !== ''));
}
// One sender step at a time (send-check, send-record, summary): a state file is read, changed and written back, and runs of the 3-minute routine can overlap.
function sleepSync(ms) { try { Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms); } catch (e) { const t = Date.now() + ms; while (Date.now() < t); } }
function acquireLock(maxWaitMs) {
  const d = path.join(dir(), 'lock.d'), end = Date.now() + (maxWaitMs || Number(process.env.DVIC_LOCK_WAIT_MS) || 60000);
  for (;;) {
    try { fs.mkdirSync(d); process.on('exit', () => { try { fs.rmSync(d, { recursive: true, force: true }); } catch (e) {} }); return true; }
    catch (e) {
      try { if (Date.now() - fs.statSync(d).mtimeMs > 120000) { fs.rmSync(d, { recursive: true, force: true }); continue; } } catch (e2) { continue; }   // a lock older than 2 minutes is a dead run's
      if (Date.now() > end) return false; sleepSync(250);
    }
  }
}
module.exports = { acquireLock, PRIV, QUO, DATA_ID, REQ_ID, STUCK_MIN, STATUS_HEAD, dir, readJson, writeJson, etDay, loadState, saveState, normalizePhone, last4, scrub, statusRow, objects, D, L };
