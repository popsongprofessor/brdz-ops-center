// In-memory stand-in for "BRDZ Late RTS Data", its public gviz CSV endpoint, and the anonymous Google Form.
// TEST ONLY. Asking for a tab that doesn't exist returns the FIRST tab (a real gviz quirk).
const S = require('../pipeline/sheet-store.js');
const ENTRY_IDS = { request_id: '1001', type: '1002', station: '1003', route_code: '1004', status: '1005', rescuer: '1006', mode: '1007', requested_by: '1008', client_epoch: '1009' };
function makeSheet() {
  const tabs = {
    Snapshots: [S.SNAP_HEAD.slice()],
    RequestStatus: [S.STATUS_HEAD.slice()]
  };
  const state = { formLinked: false, formPosts: [] };
  return {
    tabs, state, ENTRY_IDS, REQ_HEAD: S.REQ_HEAD, SHEET_ID: S.SHEET_ID,
    linkForm() { state.formLinked = true; tabs.Requests = [S.REQ_HEAD.slice()]; },
    gviz(name) { const t = tabs[name] || tabs.Snapshots; return S.toCsv(t); },
    formPost(bodyStr) {
      const p = new URLSearchParams(bodyStr), f = {}; Object.keys(ENTRY_IDS).forEach(k => { f[k] = p.get('entry.' + ENTRY_IDS[k]) || ''; });
      state.formPosts.push(f);
      if (!state.formLinked) return;
      const ts = new Date().toLocaleString('en-US', { timeZone: 'America/Detroit' }).replace(',', '');
      tabs.Requests.push([ts, f.request_id, f.type, f.station, f.route_code, f.status, f.rescuer, f.mode, f.requested_by, f.client_epoch]);
    },
    objects(name) { return S.objects(tabs[name]); },
    writeSnap(snap) { S.writeSnapshot(tabs.Snapshots, snap); },
    appendStatus(row) { tabs.RequestStatus.push(row); }
  };
}
module.exports = { makeSheet, ENTRY_IDS };
