// In-memory stand-in for two spreadsheets and the anonymous Google Form. TEST ONLY.
//   "BRDZ DVIC Data"     — Status, Rows_*, RequestStatus
//   "BRDZ DVIC Requests" — tab Requests only (Form responses)
// Mimics the real gviz quirk: asking for a tab that doesn't exist returns the FIRST tab of THAT spreadsheet.
// Tests must never POST to the live Form; formPost is only called from the fake interceptor.
const { STATUS_HEAD, ROWS_HEAD } = require('../checker/dvic-check.js');
const REQ_HEAD = ['Timestamp', 'request_id', 'type', 'station', 'driver_name', 'route_code', 'reason', 'message', 'requested_by', 'client_epoch'];
const ENTRY_IDS = { request_id: '1001', type: '1002', station: '1003', driver_name: '1004', route_code: '1005', reason: '1006', message: '1007', requested_by: '1008', client_epoch: '1009' };
function makeSheet() {
  const tabs = {
    Status: [STATUS_HEAD.slice()], Rows_DII5: [ROWS_HEAD.slice()], Rows_DII4: [ROWS_HEAD.slice()],
    RequestStatus: [['request_id', 'type', 'station', 'date', 'status', 'status_at_iso', 'detail', 'phone_last4']]
  };
  const reqTabs = {};   // populated by linkForm()
  const state = { formLinked: false, formPosts: [] };
  const csvCell = v => { v = String(v == null ? '' : v); return /[",\n]/.test(v) ? '"' + v.replace(/"/g, '""') + '"' : v; };
  const csv = t => t.map(r => r.map(csvCell).join(',')).join('\n') + '\n';
  const first = set => set[Object.keys(set)[0]];
  return {
    tabs, reqTabs, state, ENTRY_IDS, REQ_HEAD,
    linkForm() { state.formLinked = true; reqTabs.Requests = [REQ_HEAD.slice()]; },
    // which: 'data' (default) or 'req'
    gviz(name, which) {
      if (which === 'req') {
        if (!state.formLinked) return null;          // requests sheet not readable yet
        return csv(reqTabs[name] || first(reqTabs));
      }
      return csv(tabs[name] || tabs.Status);         // data sheet has no Requests tab
    },
    formPost(bodyStr) {
      const p = new URLSearchParams(bodyStr), f = {}; Object.keys(ENTRY_IDS).forEach(k => { f[k] = p.get('entry.' + ENTRY_IDS[k]) || ''; });
      state.formPosts.push(f);
      if (!state.formLinked || !reqTabs.Requests) return;     // form not linked: response goes nowhere we can read
      const ts = new Date().toLocaleString('en-US', { timeZone: 'America/Detroit' }).replace(',', '');
      reqTabs.Requests.push([ts, f.request_id, f.type, f.station, f.driver_name, f.route_code, f.reason, f.message, f.requested_by, f.client_epoch]);
    },
    objects(name) {
      const t = (name === 'Requests' ? reqTabs : tabs)[name];
      if (!t) return [];
      const h = t[0].map(x => String(x).toLowerCase());
      return t.slice(1).map((r, i) => { const o = { row: i + 2 }; h.forEach((k, j) => { o[k] = r[j] === undefined ? '' : r[j]; }); return o; });
    },
    append(name, row) {
      const set = name === 'Requests' ? reqTabs : tabs;
      if (!set[name]) set[name] = name === 'Requests' ? [REQ_HEAD.slice()] : [[]];
      set[name].push(row.map(x => (x === null || x === undefined ? '' : x)));
    },
    writeLatest(station, sheetRows) {            // routine: Rows first, then Status (on the data sheet only)
      const rt = 'Rows_' + station; tabs[rt] = [ROWS_HEAD.slice()].concat(sheetRows.rows);
      const i = tabs.Status.findIndex((r, k) => k > 0 && r[0] === station);
      if (i > 0) tabs.Status[i] = sheetRows.status; else tabs.Status.push(sheetRows.status);
    }
  };
}
module.exports = { makeSheet };
