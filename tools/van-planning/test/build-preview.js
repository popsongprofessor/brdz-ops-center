// Builds preview.html: the real Code Block + a mock API that serves the real 12/7/2026 numbers (Cortex van list,
// route commitments, Weekly Routes, Fleet P&L W40–W48). Saves/notes are kept in memory only; nothing is live.
const fs = require('fs'), path = require('path');
const dir = path.join(__dirname, '..');
const D = JSON.parse(fs.readFileSync(path.join(dir, 'src/defaults.json'), 'utf8'));
const wr5 = [656, 688, 437, 416, 471, 386, 376, 379, 372, 387, 360, 372, 356], wr4 = [260, 266, 159, 135, 159, 135, 126, 125, 123, 129, 116, 123, 119];
const weeklyRoutes = [];
D.weeks.slice(0, 13).forEach((w, i) => { weeklyRoutes.push({ station: 'DII5', weekOf: w.start, routes: wr5[i] }); weeklyRoutes.push({ station: 'DII4', weekOf: w.start, routes: wr4[i] }); });
const FC = JSON.parse(fs.readFileSync(path.join(__dirname, 'fixture-fleetcounts-w50.json'), 'utf8'));
const LIVE = { readAt: '2026-12-07T15:00:00Z', weeklyRoutes, commitments: [], vanList: [], history: [], fleetCounts: FC, weekActuals: [] };
const STATE = { version: 3, savedAt: '2026-12-07T14:12:00Z', savedBy: '', stations: {},
  notes: [
    { id: 'n1', station: 'DII5', week: 'W53', author: '', at: '2026-12-07T14:10:00Z', text: 'Example note: confirm the 12/31 Merchants returns with the PAVE audit slot before calling.' },
    { id: 'n2', station: 'DII5', week: '', author: '', at: '2026-12-07T13:40:00Z', text: 'Example note: shop allowance 6 matches this week\'s 6 grounded LP vans.' }
  ] };
const FLEET = JSON.parse(fs.readFileSync('/workspace/brdz-offer-cortex/next/test/fixture-fleet-2026-12-10.json', 'utf8'));
const mock = `window.BRDZ_VP_MOCK = (function(){ var FLEET = ${JSON.stringify({ rows: FLEET.rows })}; var LIVE = ${JSON.stringify(LIVE)}; var S = ${JSON.stringify(STATE)};
  /* ?persist=1 keeps the fake server in localStorage so the UI test can reload the page and check that plans and notes survive */
  var PERSIST = /persist=1/.test(location.search), KEY = 'brdzVanMock';
  if (PERSIST) { try { var raw = localStorage.getItem(KEY); if (raw) S = JSON.parse(raw); } catch (e) {} }
  function keep(){ if (PERSIST) { try { localStorage.setItem(KEY, JSON.stringify(S)); } catch (e) {} } }
  function c(x){ return JSON.parse(JSON.stringify(x)); }
  function later(v){ return new Promise(function(r){ setTimeout(function(){ r(v); }, 120); }); }
  /* the preview pretends it is Thursday 12/10/2026 (?today=yyyy-mm-dd overrides) so the rolling weeks are the same every day the tests run */
  var TODAY = (location.search.match(/today=(\\d{4}-\\d{2}-\\d{2})/) || [])[1] || '2026-12-10';
  var PULL = { ok:true, state:'idle', requestId:'', summary:'', error:'', asOf:'', commitmentsNote:'' }, pullPolls = 0, pullCalls = 0;
  function afterPull(){   /* what a finished Cortex pull writes: peak-day routes, DII5 W51 raised, one new week (W11) added, W50 already there */
    var rows=[]; var D = ${JSON.stringify(D.weeks.map(w=>({code:w.code,start:w.start})))};
    D.forEach(function(w,i){ rows.push({station:'DII5',week:w.code,weekOf:w.start,routes:i===1?105:(${JSON.stringify(D.stations.DII5.routes)}[i]),authorized:'',allowance:'',supplemental:'',asOf:'2026-12-10T19:00:00Z'});
      rows.push({station:'DII4',week:w.code,weekOf:w.start,routes:(${JSON.stringify(D.stations.DII4.routes)}[i]),authorized:'',allowance:'',supplemental:'',asOf:'2026-12-10T19:00:00Z'}); });
    rows.push({station:'DII5',week:'W11',weekOf:'2027-03-14',routes:90,authorized:'',allowance:'',supplemental:'',asOf:'2026-12-10T19:00:00Z'});
    rows.push({station:'DII4',week:'W11',weekOf:'2027-03-14',routes:28,authorized:'',allowance:'',supplemental:'',asOf:'2026-12-10T19:00:00Z'});
    LIVE.commitments = rows; LIVE.readAt = '2026-12-10T19:01:00Z';
    LIVE.vanList = FLEET.rows.map(function(r){ return Object.assign({}, r, { asOf: '2026-12-10T19:00:30Z' }); });   /* what the dashboard capture writes to the Van List tab */
    /* what the pull's history step records once weeks have ended (counts only; the page prices them). W52 has a tiny EFR so it loses money. */
    function h(st,code,wk,routes,efr,o){ return Object.assign({station:st,code:code,weekOf:wk,routes:routes,authorized:100,allowance:2,supplemental:0,efr:efr,rivian:35,std:7,cdv:2,lmr:2,owned:1,budget:2,merchants:55,other:0,leasedBudget:0,leasedMerchants:3,source:'tool fleet (snapshot 12/7)',recorded:'2026-12-21T05:00:00Z'},o||{}); }
    /* what the Week Actuals tab holds after a pull: DII5 W50 re-read with a Friday of 104 completed routes (more than EFR 102) */
    LIVE.weekActuals = [ { station:'DII5', code:'W50', weekOf:'2026-12-06', asOf:'2026-12-14T19:00:00Z', okami:[88,97,94,95,96,97,89], flexUp:[], scheduled:[87,91,93,94,95,94,97], completed:[83,88,89,87,88,104,86], efr:102, efrBase:100, allowance:2, supplemental:0, efrType:'PLANNED', maxExecuted:104, source:'mock' } ];
    LIVE.history = [ h('DII5','W51','2026-12-13',100,102), h('DII5','W52','2026-12-20',90,20), h('DII4','W51','2026-12-13',30,25,{rivian:16,std:0,cdv:0,lmr:3,owned:0,budget:12,merchants:14,leasedBudget:3,leasedMerchants:0}) ];
  }
  return { today: TODAY, pollMs: 150, _pullCalls: function(){ return pullCalls; }, _state: function(){ return S; },
    cortexGet: function(){ if (PULL.state==='requested' && ++pullPolls>=1) PULL.state='running'; else if (PULL.state==='running' && ++pullPolls>=3) { PULL.state = /failpull/.test(location.search) ? 'failed' : 'done'; PULL.error = PULL.state==='failed' ? 'Cortex was not signed in.' : ''; PULL.summary='2 stations, 14 weeks'; PULL.commitmentsNote='Route Commitments: 30 rows written (DII4, DII5)'; PULL.fleetNote='Fleet counts: DII5 108 vans, DII4 47 vans · Van List rewritten (155 vans)'; if (PULL.state==='done') afterPull(); } return later(c(PULL)); },
    get: function(a){ return later(a==='vans' ? c(LIVE) : c(S)); },
    post: function(b){
      if (b.type==='vansState') {
        if ((b.baseVersion||0)!==S.version && !b.force) return later({ok:false, conflict:true, current:c(S)});
        var notes=S.notes; S={version:S.version+1, savedAt:new Date().toISOString(), savedBy:b.by||'', stations:c(b.data.stations), notes:notes}; keep();
        return later({ok:true, state:c(S)});
      }
      if (b.type==='vansNote') {
        if (b.op==='delete') S.notes=S.notes.filter(function(n){return n.id!==b.id;});
        else S.notes.push({id:'n'+Date.now()+Math.floor(Math.random()*1000), station:b.note.station, week:b.note.week||'', author:b.note.author||'', at:new Date().toISOString(), text:b.note.text});
        keep();
        return later({ok:true, notes:c(S.notes)});
      }
      if (b.type==='cortexPullRequest') { pullCalls++; pullPolls=0; PULL = { ok:true, state:'requested', requestId:'r'+pullCalls, summary:'', error:'', asOf:'', commitmentsNote:'' }; return later(c(PULL)); }
      return later({ok:false, error:'unknown'});
    } }; })();`;
const block = fs.readFileSync(path.join(dir, 'planning-vans-view.html'), 'utf8');
const html = `<!doctype html><html><head><meta charset="utf-8"><title>Van Planning — local preview</title>
<style>body{margin:0;font-family:-apple-system,Segoe UI,Roboto,Arial,sans-serif;background:#F7F7F8}
#brdz-dash .bd-header{background:#C8102E;color:#fff;padding:20px 32px;display:flex;justify-content:space-between;align-items:center}
#brdz-dash .bd-title{font-size:24px;font-weight:800}.bd-toggle{display:inline-flex;background:rgba(255,255,255,.18);border-radius:999px;padding:4px}
.bd-station{border:0;background:transparent;color:#fff;font:inherit;font-weight:700;padding:8px 22px;border-radius:999px;cursor:pointer}.bd-station[aria-pressed=true]{background:#fff;color:#C8102E}
.pv-note{background:#FEF3C7;padding:8px 32px;font-size:13px}</style></head><body>
<div id="brdz-dash" data-station="DII5"><div class="bd-header"><div class="bd-title">BIG RED OPERATIONS CENTER</div>
<div class="bd-toggle"><button class="bd-station" data-station="DII5" aria-pressed="true">DII5</button><button class="bd-station" data-station="DII4" aria-pressed="false">DII4</button></div></div>
<div class="pv-note">Local preview with the real 12/7/2026 numbers. Saves and notes stay in this browser tab only; nothing is live. Notes marked "example" are made up.</div></div>
<script>if(!location.hash)location.hash='#/planning/vans';document.querySelectorAll('.bd-station').forEach(function(b){b.onclick=function(){document.getElementById('brdz-dash').setAttribute('data-station',b.dataset.station);document.querySelectorAll('.bd-station').forEach(function(x){x.setAttribute('aria-pressed',x===b)});};});</script>
<script>${mock}</script>
${block}
</body></html>`;
fs.writeFileSync(path.join(dir, 'preview.html'), html);
console.log('preview.html written', html.length, 'bytes');
