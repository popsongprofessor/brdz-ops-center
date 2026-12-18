'use strict';
// Shared clients for the HR jobs, built from .env. HR_DRY_RUN (default 1) keeps every HR write (dashboard queue, Discord post,
// text) in DATA_DIR/hr-dry-run/ instead of sending it. It is separate from DRY_RUN because the sheet pulls are already live.
const { env } = require('../config');
const { HrApi } = require('./api');
const { Discord } = require('../discord');
const QUO_URL = 'https://api.quo.com/v1/messages';
const HR_LINE = 'PNdg4TP3g9';   // Quo "HR" inbox (Emeth's line for Sam's swap texts and driver write-up reminders)

function hrContext({ dataDir, log, fetchImpl = globalThis.fetch } = {}) {
  const dryRun = env('HR_DRY_RUN', '1') !== '0';
  const hr = new HrApi({ url: env('HR_URL'), key: env('HR_ROBOT_KEY'), dryRun, dataDir, log, fetchImpl, job: 'collector' });
  const discord = new Discord({ token: env('DISCORD_BOT_TOKEN'), dryRun, dataDir, log, fetchImpl });
  // Text from the Quo HR line. Only to numbers the caller passes; in dry run the text is only logged (no number logged).
  async function textHr(to, content) {
    if (dryRun) { log(`hr: DRY RUN text (${content.length} chars) not sent`); return { dryRun: true }; }
    const key = env('QUO_API_KEY'); if (!key || !/^\+1\d{10}$/.test(String(to || ''))) { log('hr: text not sent (QUO_API_KEY or number missing)'); return { skipped: true }; }
    const r = await fetchImpl(QUO_URL, { method: 'POST', headers: { authorization: key, 'content-type': 'application/json' }, body: JSON.stringify({ from: env('QUO_HR_FROM', HR_LINE), to: [to], content }) });
    if (r.status !== 202 && !r.ok) throw new Error('Quo text failed: HTTP ' + r.status);
    return { sent: true };
  }
  return { dryRun, hr, discord, textHr };
}
module.exports = { hrContext, HR_LINE };
