'use strict';
// Writes results to Google Sheets through one small Apps Script web app (apps-script/CollectorSink.gs).
// Operations are plain and idempotent:
//   { op: 'replaceRows', tab, startRow, values, clearTo }   write a block, blank leftover rows below it
//   { op: 'upsertRow',   tab, keyCol, key, row }             replace the row whose column keyCol equals key, else append
//                        (or keyCols: [..], keys: [..] for a key over several columns)
// read(sheetId, tab) returns the tab's values (text, as shown). Reads always go out, also in DRY_RUN.
// DRY_RUN keeps the operations in DATA_DIR/dry-run/ instead of sending them (side-by-side tests with Grok).
const fs = require('fs'), path = require('path');

class Sink {
  constructor({ url, key, dryRun = true, dataDir, log = () => {}, fetchImpl = globalThis.fetch } = {}) {
    Object.assign(this, { url, key, dryRun, dataDir, log, fetchImpl });
  }
  async read(sheetId, tab) {
    if (!this.url) throw new Error('no SINK_URL set, cannot read ' + tab);
    const j = await this._post(sheetId, [{ op: 'read', tab }], 'read ' + tab);
    return (j.results && j.results[0] && j.results[0].values) || [];
  }
  async write(sheetId, ops, label = 'write') {
    if (this.dryRun || !this.url) {
      const dir = path.join(this.dataDir, 'dry-run'); fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
      const f = path.join(dir, `${new Date().toISOString().replace(/[:.]/g, '-')}-${label}.json`);
      fs.writeFileSync(f, JSON.stringify({ sheetId, ops }, null, 1), { mode: 0o600 });
      this.log(`sink: DRY RUN ${label}: ${ops.length} op(s) kept in ${f}`);
      return { ok: true, dryRun: true, file: f };
    }
    return this._post(sheetId, ops, label);
  }
  // One email through the same web app. The script's own properties hold the addresses, nothing here can choose another:
  // REPORT_TO, or DISPATCH_REPORT_TO with list 'dispatcher' (id then starts with the station: "DII5:2026-12-21").
  async email({ id, subject, html, text, list }) {
    if (!this.url) throw new Error('no SINK_URL set, cannot email');
    const r = await this.fetchImpl(this.url, { method: 'POST', headers: { 'content-type': 'text/plain' }, body: JSON.stringify({ key: this.key, email: { id, subject, html, text, ...(list ? { list } : {}) } }), redirect: 'follow' });
    let j = {}; try { j = JSON.parse(await r.text()); } catch (e) {}
    if (!r.ok || !j.ok || !j.emailed) throw new Error('email not sent: ' + (j.error || `HTTP ${r.status}`));   // not retried here; the script sends each id once
    return j;
  }
  async _post(sheetId, ops, label) {
    let last;
    for (let i = 0; i < 4; i++) {
      try {
        const r = await this.fetchImpl(this.url, { method: 'POST', headers: { 'content-type': 'text/plain' }, body: JSON.stringify({ key: this.key, sheetId, ops }), redirect: 'follow' });
        const text = await r.text().catch(() => '');
        let j = {}; try { j = JSON.parse(text); } catch (e) { j = {}; }
        if (r.ok && j.ok) { if (!/^read/.test(label)) this.log(`sink: ${label}: ${ops.length} op(s) written`); return j; }
        // A non-JSON reply is Google's own error page (the script died outside its try). Keep its readable text.
        const page = j.error ? '' : ' reply: ' + text.replace(/<style[\s\S]*?<\/style>|<script[\s\S]*?<\/script>/gi, ' ').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 300);
        last = new Error((j.error || `HTTP ${r.status}`) + page);
        if (/bad key|not allowed/i.test(last.message)) break;   // retrying won't help
      } catch (e) { last = e; }
      await new Promise(r => setTimeout(r, 2000 * 2 ** i));
    }
    throw new Error(`sheet call failed (${label}): ${last && last.message}`);
  }
}
module.exports = { Sink };
