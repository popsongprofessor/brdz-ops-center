'use strict';
// Writes results to Google Sheets through one small Apps Script web app (apps-script/CollectorSink.gs).
// Operations are plain and idempotent:
//   { op: 'replaceRows', tab, startRow, values, clearTo }   write a block, blank leftover rows below it
//   { op: 'upsertRow',   tab, keyCol, key, row }             replace the row whose column keyCol equals key, else append
// DRY_RUN keeps the operations in DATA_DIR/dry-run/ instead of sending them (side-by-side tests with Grok).
const fs = require('fs'), path = require('path');

class Sink {
  constructor({ url, key, dryRun = true, dataDir, log = () => {}, fetchImpl = globalThis.fetch } = {}) {
    Object.assign(this, { url, key, dryRun, dataDir, log, fetchImpl });
  }
  async write(sheetId, ops, label = 'write') {
    if (this.dryRun || !this.url) {
      const dir = path.join(this.dataDir, 'dry-run'); fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
      const f = path.join(dir, `${new Date().toISOString().replace(/[:.]/g, '-')}-${label}.json`);
      fs.writeFileSync(f, JSON.stringify({ sheetId, ops }, null, 1), { mode: 0o600 });
      this.log(`sink: DRY RUN ${label}: ${ops.length} op(s) kept in ${f}`);
      return { ok: true, dryRun: true, file: f };
    }
    let last;
    for (let i = 0; i < 4; i++) {
      try {
        const r = await this.fetchImpl(this.url, { method: 'POST', headers: { 'content-type': 'text/plain' }, body: JSON.stringify({ key: this.key, sheetId, ops }), redirect: 'follow' });
        const j = await r.json().catch(() => ({}));
        if (r.ok && j.ok) { this.log(`sink: ${label}: ${ops.length} op(s) written`); return j; }
        last = new Error(j.error || `HTTP ${r.status}`);
        if (/bad key|not allowed/i.test(last.message)) break;   // retrying won't help
      } catch (e) { last = e; }
      await new Promise(r => setTimeout(r, 2000 * 2 ** i));
    }
    throw new Error(`sheet write failed (${label}): ${last && last.message}`);
  }
}
module.exports = { Sink };
