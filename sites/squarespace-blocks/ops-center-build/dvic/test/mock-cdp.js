// Mock of ops-center-build/cdp/cdp-lib.js for tests: runs the REAL in-page sniffer inside a vm "page" and feeds it a fake fetchDSPAssociates response. No browser, no network.
// Dec 14 2026: the page now ALSO gets the in-page per-station reads (station=ALL / DII4 / DII5 via window.__dvAssocLoad). Like the real page, the mock's OWN first request (the page URL's station=ALL) is answered
// with ONE station only (MOCK_PAGE_STATION, default: all rows when the env is not set). A row may carry "_st" (its station) so station reads can be filtered; MOCK_FAIL_ST=DII4 makes that station's read fail.
// Env: MOCK_ASSOC_ROWS = path to a JSON array of associate rows; MOCK_SIGNIN=1 -> the page ends on a sign-in URL.
const vm = require('vm'), fs = require('fs');
class Tab {
  constructor() { this.href = 'about:blank'; this.init = ''; this.closed = false; }
  async addInit(src) { this.init = src; }
  async navigate(url) {
    if (process.env.MOCK_SIGNIN) { this.href = 'https://www.amazon.com/ap/signin?x=1'; return; }
    this.href = url;
    const rows = JSON.parse(fs.readFileSync(process.env.MOCK_ASSOC_ROWS, 'utf8'));
    const ctx = vm.createContext({ setTimeout, JSON, Object, Array, String, Promise, encodeURIComponent });
    const stOf = x => { try { return (typeof x === 'string' ? JSON.parse(x) : x)._st || ''; } catch (e) { return ''; } };
    const forUrl = u => { const m = /[?&]station=([A-Za-z0-9]+)/.exec(String(u)), st = m ? m[1] : 'ALL'; if (process.env.MOCK_FAIL_ST === st && !this.first) throw new Error('mock: read failed'); if (st === 'ALL' && this.first && process.env.MOCK_PAGE_STATION) return rows.filter(x => stOf(x) === process.env.MOCK_PAGE_STATION); return st === 'ALL' ? rows : rows.filter(x => stOf(x) === st); };
    this.first = false;
    ctx.window = ctx;
    ctx.XMLHttpRequest = function () {}; ctx.XMLHttpRequest.prototype.open = function () {};
    ctx.fetch = async u => { const rs = forUrl(u), body = { tableData: { 'dsp-associates-table-data': { rows: rs } } }; return { url: String(u), ok: true, status: 200, json: async () => body, clone() { return { json: async () => body }; } }; };
    vm.runInContext(this.init, ctx); this.ctx = ctx;
    setTimeout(() => { this.first = true; ctx.fetch('/workforce/api/v1/fetchDSPAssociates?companyId=x&station=ALL').catch(() => {}).finally(() => { this.first = false; }); }, 5);   // the page's own request, seen by the sniffer's wrapper
    this.ctx.fetch = ctx.fetch;
  }
  async url() { return this.href; }
  async evaluate(expr) { if (!this.ctx) return null; return vm.runInContext(expr, this.ctx); }
  async close() { this.closed = true; }
}
async function connect() { return { version: 'mock', port: 0, async openTab() { return new Tab(); }, async close() {} }; }
module.exports = { connect };
