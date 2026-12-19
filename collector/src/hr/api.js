'use strict';
// Client for the "BRDZ HR Tools" Apps Script web app (tools/hr-tools/apps-script/Code.gs). Same calls Grok's Emeth used
// (tools/hr-tools/ROBOT.md "Calling the web app"). Needs HR_URL and HR_ROBOT_KEY in .env (never in the repo).
// HR_DRY_RUN (default 1, separate from the sheet DRY_RUN): read calls go out, write calls are kept in DATA_DIR/hr-dry-run/
// instead of being sent, so the new jobs can run side by side with Emeth without changing the dashboard.
const fs = require('fs'), path = require('path');
const READS = new Set(['robotList', 'robotListUnsigned', 'robotListDismissals', 'robotTermList', 'robotWork']);

class HrApi {
  constructor({ url, key, dryRun = true, dataDir, log = () => {}, fetchImpl = globalThis.fetch, job = 'collector' } = {}) {
    Object.assign(this, { url, key, dryRun, dataDir, log, fetchImpl, job });
  }
  configured() { return !!(this.url && this.key); }
  async call(action, body = {}) {
    if (!this.configured()) throw new Error('HR_URL / HR_ROBOT_KEY not set in .env');
    if (!READS.has(action) && this.dryRun) {
      const dir = path.join(this.dataDir, 'hr-dry-run'); fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
      const f = path.join(dir, `${new Date().toISOString().replace(/[:.]/g, '-')}-${action}.json`);
      fs.writeFileSync(f, JSON.stringify({ action, ...body }, null, 1), { mode: 0o600 });
      this.log(`hr: DRY RUN ${action} kept in ${f}`);
      return { ok: true, dryRun: true, file: f };
    }
    let last;
    for (let i = 0; i < 3; i++) {
      try {
        const r = await this.fetchImpl(this.url, { method: 'POST', redirect: 'follow', headers: { 'content-type': 'text/plain;charset=utf-8' },
          body: JSON.stringify({ action, robotKey: this.key, job: this.job, ...body }) });
        const text = await r.text(); let j; try { j = JSON.parse(text); } catch (e) { j = null; }
        if (j && j.ok) return j;
        last = new Error(`${action}: ${(j && (j.error || j.message)) || 'HTTP ' + r.status}`);
        if (j && (j.error === 'auth' || j.error === 'Unknown action')) break;   // retrying won't help
      } catch (e) { last = e; }
      await new Promise(res => setTimeout(res, 1500 * 2 ** i));
    }
    throw last;
  }
  list(queue, statuses, station) { return this.call('robotList', { queue, ...(statuses ? { statuses } : {}), ...(station ? { station } : {}) }); }
  upsert(queue, items) { return this.call('robotUpsert', { queue, items }); }
  mark(queue, id, fields) { return this.call('robotMark', { queue, id, ...fields }); }
}
const ALL_SWAP = ['Pending Sam', 'Approved', 'Denied', 'Done', 'Could not make', 'Handled in channel', 'Withdrawn', 'Expired'];
const ALL_WRITEUP = ['Pending Sam', 'Approved', 'Declined', 'Issued', 'Skipped (already in 9mo)', 'Needs Cliff', 'Held (no reply)', 'Not sent'];
module.exports = { HrApi, ALL_SWAP, ALL_WRITEUP };
