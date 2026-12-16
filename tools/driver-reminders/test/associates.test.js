// Dec 14 2026: the Associates sniffer (pipeline/associates-sniffer.js) must read ALL, DII4 and DII5 itself, because the Associates page ignores station=ALL
// and requests only DII5. Runs the REAL sniffer in a vm page with fake fetchDSPAssociates responses. FAKE ids and numbers; no Cortex, no Chrome.
'use strict';
const fs = require('fs'), path = require('path'), vm = require('vm');
const results = []; function check(n, ok, x) { results.push({ n, ok: !!ok }); console.log((ok ? 'PASS' : 'FAIL') + ' - ' + n + (x && !ok ? ' :: ' + x : '')); }
const SRC = fs.readFileSync(path.join(__dirname, '..', 'pipeline', 'associates-sniffer.js'), 'utf8');
const D5 = [{ transporter_id: 'E1', personal_phone_number: '+15745550201' }, { transporter_id: 'E2', personal_phone_number: '+15745550202' }, JSON.stringify({ transporter_id: 'E3', personal_phone_number: '' })];
const D4 = [{ transporter_id: 'F1', personal_phone_number: '+15745550301' }, { transporter_id: 'F2', personal_phone_number: '+15745550302' }];
function page(opts) {
  opts = opts || {};
  const ctx = vm.createContext({}); ctx.window = ctx; ctx.encodeURIComponent = encodeURIComponent;
  ctx.XMLHttpRequest = function () {}; ctx.XMLHttpRequest.prototype.open = function () {};
  let first = true; const calls = [];
  ctx.fetch = async (u) => {
    const m = /[?&]station=([A-Za-z0-9]+)/.exec(String(u)); let st = m ? m[1] : 'ALL';
    if (first) { first = false; st = 'DII5'; }            // like the real page: its own request is for DII5 whatever the URL says
    else { calls.push(st); if (opts.failSt === st) throw new Error('fake failure'); }
    const rows = st === 'ALL' ? D5.concat(D4) : st === 'DII5' ? D5 : st === 'DII4' ? D4 : [];
    const body = { tableData: { 'dsp-associates-table-data': { rows } } };
    return { url: 'https://logistics.amazon.com/workforce/api/v1/fetchDSPAssociates?companyId=c&operationalStatuses=ACTIVE%2CINACTIVE&station=' + st, ok: true, json: async () => body, clone() { return { json: async () => body }; } };
  };
  ctx.window.__prWant = { E1: 1, F1: 1 };
  vm.runInContext(SRC, ctx);
  return { ctx, calls, pageReq: () => ctx.fetch('/workforce/api/v1/fetchDSPAssociates?station=ALL') };
}
(async () => {
  let p = page(); await p.pageReq(); await new Promise(r => setTimeout(r, 20));
  let o = JSON.parse(p.ctx.__prPhones());
  check('page request alone (the old behaviour) sees only DII5: the wanted DII4 driver F1 is missing and the list is not complete', o.seen && !o.phones.F1 && o.complete === false);
  await p.ctx.__prAssocLoad('c', ['ALL', 'DII4', 'DII5']);
  o = JSON.parse(p.ctx.__prPhones()); const all = JSON.parse(p.ctx.__prAllPhones());
  check('per-station reads ALL, DII4, DII5 are made', p.calls.join() === 'ALL,DII4,DII5', p.calls.join());
  check('reminder subset now has the wanted DII4 driver F1 and the wanted DII5 driver E1', !!o.phones.F1 && !!o.phones.E1 && !o.phones.E2);
  check('Pace Check list merged by transporter id: 3 associates with a phone (E1, E2, F1, F2 minus no-phone E3 = 4)', Object.keys(all.all).length === 4 && all.all.F2 && !all.all.E3);
  check('complete = true, distinct rows counted once (5), per-station counts DII4 2 / DII5 3', o.complete === true && o.rows === 5 && o.stations.DII4.associates === 2 && o.stations.DII5.associates === 3 && o.stations.DII4.withPhone === 2, JSON.stringify({ rows: o.rows, st: o.stations }));
  p = page({ failSt: 'DII4' }); await p.pageReq(); await new Promise(r => setTimeout(r, 20)); await p.ctx.__prAssocLoad('c', ['ALL', 'DII4', 'DII5']);
  o = JSON.parse(p.ctx.__prPhones());
  check('a failed DII4 read leaves complete = false', o.complete === false && o.fetched.DII4.ok === false);
  p = page({ failSt: 'ALL' }); await p.pageReq(); await new Promise(r => setTimeout(r, 20)); await p.ctx.__prAssocLoad('c', ['ALL', 'DII4', 'DII5']);
  o = JSON.parse(p.ctx.__prPhones());
  check('a failed ALL read leaves complete = false even when both stations were read', o.complete === false && !!o.phones.F1);
  p.ctx.__prPhonesCleanup();
  check('cleanup removes the sniffer state and the loader', vm.runInContext('typeof window.__prA === "undefined" && typeof window.__prAssocLoad === "undefined"', p.ctx));
  const cap = fs.readFileSync(path.join(__dirname, '..', 'pipeline', 'capture-reminders.js'), 'utf8');
  check('capture-reminders.js calls the per-station loader and writes complete + stations to the phones file', /__prAssocLoad/.test(cap) && /\["ALL","DII4","DII5"\]/.test(cap) && /complete, stations, byTid/.test(cap) && /pj\.complete = complete/.test(cap));
  const fails = results.filter(x => !x.ok).length; console.log('\n' + (results.length - fails) + '/' + results.length + ' passed'); process.exit(fails ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
