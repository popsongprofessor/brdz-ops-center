// Simulates Lucy's box routine exactly as SENDER-ROUTINE.md describes it, against the in-memory two-sheet stand-in (Requests on the requests sheet; Status/Rows/RequestStatus on the data sheet). TEST ONLY.
const D = require('../sender/decide.js'), C = require('../checker/dvic-check.js');
function readLatest(sheet) {
  const out = {};
  ['DII5', 'DII4'].forEach(st => {
    const S = sheet.objects('Status').filter(r => String(r.station).toUpperCase() === st).pop();
    out[st] = { status: S || null, rows: sheet.objects('Rows_' + st) };
  });
  return out;
}
// opts: now, sendText(action)->{ok,detail,phoneLast4}, runCheck(station, now)->snapshot
function runRoutine(sheet, opts) {
  const now = opts.now || Date.now(), log = [];
  const input = {
    now,
    requests: sheet.objects('Requests'),
    statuses: sheet.objects('RequestStatus').map(r => ({ request_id: r.request_id, status: r.status, status_at_iso: r.status_at_iso, detail: r.detail })),
    latest: readLatest(sheet)
  };
  const reqById = {}; input.requests.forEach(r => { reqById[r.request_id] = r; });
  const st = (id, status, detail, phone) => { const r = reqById[id] || {}; sheet.append('RequestStatus', [id, r.type || '', r.station || '', '', status, new Date(now).toISOString(), detail || '', phone || '']); log.push(id + ':' + status); };
  const out = D.decide(input);
  out.actions.forEach(a => {
    if (a.action === 'received') st(a.request_id, 'received');
    else if (a.action === 'reject') st(a.request_id, 'rejected', a.detail);
    else if (a.action === 'expire') st(a.request_id, 'expired', a.detail);
    else if (a.action === 'fail-stuck') st(a.request_id, 'failed', a.detail);
    else if (a.action === 'merge') st(a.request_id, 'merged', a.detail);
    else if (a.action === 'check') {
      st(a.request_id, 'running');
      const snap = opts.runCheck(a.station, now);
      sheet.writeLatest(a.station, C.toSheetRows(snap));
      st(a.request_id, snap.status === 'failed' ? 'failed' : 'done', snap.status === 'failed' ? snap.reason : '');
    } else if (a.action === 'send') {
      st(a.request_id, 'sending');                       // claim BEFORE touching the browser
      const res = opts.sendText(a);
      st(a.request_id, res.ok ? 'sent' : 'failed', res.detail, res.phoneLast4);
    }
  });
  return { actions: out.actions, log };
}
module.exports = { runRoutine, readLatest };
