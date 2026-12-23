'use strict';
// Text alerts to Clifford from the Quo "Operations" line (Clifford chose this, 2026-12-16), for problems only a person can fix
// (e.g. FleetOS sign-in). At most one text per kind per day. Needs QUO_API_KEY and ALERT_PHONE in .env; without them it only logs.
// Sends only to ALERT_PHONE. Sends even in DRY_RUN (it is about the collector itself, not a sheet write).
const fs = require('fs'), path = require('path');
const { env } = require('./config');
const QUO_URL = 'https://api.quo.com/v1/messages';
const OPERATIONS_LINE = 'PNX0ANYmnR';   // Quo phone number id of the "Operations" inbox

async function alertOnce(kind, text, { dataDir, log = () => {}, fetchImpl = globalThis.fetch, now = Date.now(), key = env('QUO_API_KEY'), to = env('ALERT_PHONE'), from = env('QUO_FROM', OPERATIONS_LINE) } = {}) {
  const day = new Date(now - 5 * 3600000).toISOString().slice(0, 10);
  const f = path.join(dataDir, 'alerts.json'); let sent = {};
  try { sent = JSON.parse(fs.readFileSync(f, 'utf8')); } catch (e) {}
  if (sent[kind] === day) return { skipped: 'already sent today' };
  if (!key || !/^\+1\d{10}$/.test(String(to || ''))) { log(`alert (${kind}) not texted: QUO_API_KEY / ALERT_PHONE not set`); return { skipped: 'not configured' }; }
  try {
    const r = await fetchImpl(QUO_URL, { method: 'POST', headers: { authorization: key, 'content-type': 'application/json' }, body: JSON.stringify({ from, to: [to], content: 'BRDZ collector: ' + text }) });
    if (r.status !== 202 && !r.ok) { log(`alert (${kind}) text failed: HTTP ${r.status}`); return { error: r.status }; }
  } catch (e) { log(`alert (${kind}) text failed: ${e.message}`); return { error: e.message }; }
  sent[kind] = day; fs.mkdirSync(dataDir, { recursive: true, mode: 0o700 }); fs.writeFileSync(f, JSON.stringify(sent), { mode: 0o600 });
  log(`alert (${kind}) texted`); return { sent: true };
}
module.exports = { alertOnce, OPERATIONS_LINE };
