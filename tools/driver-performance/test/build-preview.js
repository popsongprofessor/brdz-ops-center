// Builds preview.html: the real code block + a mock API with example data (fake names, metrics from the anonymized run).
const fs = require('fs'), path = require('path');
const dir = path.join(__dirname, '..');
const src = fs.readFileSync(path.join(dir, 'apps-script.gs'), 'utf8');
const m = { exports: {} }; new Function('module', src)(m);
const snap = JSON.parse(fs.readFileSync(path.join(__dirname, 'scorecard-snapshot.json'), 'utf8'));
const fix = rows => rows && rows.map(r => r.map(v => v && v.__date ? new Date(v.__date + 'T00:00:00') : (v === null ? '' : v)));
const nineDetail = fs.readFileSync('/workspace/9mo-detail-build/sheet-9mo-detail-readback.csv', 'utf8').split(/\r?\n/).filter(Boolean).map(l => l.split(','))
  .map((r, i) => i === 0 ? r : r.map((v, j) => j === 1 && /^\d+$/.test(v) ? new Date(Date.UTC(1899, 11, 30) + Number(v) * 864e5 + 12 * 36e5) : v));
const res = m.exports.dtCompute({ drivers: fix(snap.Drivers), routeDays: fix(snap['Route Days']), settings: fix(snap.Settings) }, {});
const first = ['Alex','Jordan','Taylor','Morgan','Casey','Riley','Jamie','Avery','Quinn','Parker','Rowan','Skyler','Drew','Reese','Emerson','Finley','Harper','Kendall','Logan','Peyton','Sawyer','Blake','Cameron','Dakota','Hayden'];
const last = ['Example','Sample','Demo','Testwell','Placeholder','Mockley','Previewson','Fakerson'];
const sentences = ['Safety: following distance and speeding.', 'Quality: DC/CDF defects (6 in 6 wk).', 'Safety: distraction (FICO 742).', 'Quality: DSB/PSB defects (4 in 6 wk).'];
let k = 0;
res.drivers.forEach((d, i) => {
  d.driverId = 'EX' + String(i + 1).padStart(4, '0');
  d.driver = first[i % first.length] + ' ' + last[Math.floor(i / first.length) % last.length];
  if (d.nineRating === 'Low' || d.nineRating === 'Normal 2') d.nineDriver = sentences[k++ % sentences.length] + ' (example)';
  d.summary = d.summary; // already name-free
});
res.nineDetailLoaded = true;
const top = res.drivers.filter(d => d.station === 'DII5' && d.suggested.some(t => ['Termination Review','Required Improvement Plan','Downgrade'].includes(t))).slice(0, 4);
const st = { rows: {}, dismissed: {} };
const owners = ['Sam', 'Drew', '', 'Orlando'];
top.forEach((d, i) => st.rows[d.driverId] = { actions: d.suggested.slice(), owner: owners[i], due_on: i === 0 ? '2026-12-14' : '' });
const mock = `window.BRDZ_DP_MOCK = (function(){ var DATA = ${JSON.stringify(res)}; var STATE = ${JSON.stringify(st)};
  return { get: function(a){ return new Promise(function(r){ setTimeout(function(){ r(a==='drivers'?DATA:JSON.parse(JSON.stringify(STATE))); }, 150); }); },
           post: function(b){ return new Promise(function(r){ setTimeout(function(){
             if (b.type==='driversAsana') r({ok:true, results:b.rows.map(function(x){ return {driverId:x.driverId, ok:true, url:'https://app.asana.com/#example', section:{Sam:'Sam',Orlando:'Orlando',Drew:'Drew',Cliff:'Clifford',Gerardo:'Gerardo'}[x.owner]||''}; })});
             else r({ok:true}); }, 300); }); } }; })();`;
const block = fs.readFileSync(path.join(dir, 'planning-drivers-view.html'), 'utf8');
const html = `<!doctype html><html><head><meta charset="utf-8"><title>Driver Performance — local preview (example data)</title>
<style>body{margin:0;font-family:-apple-system,Segoe UI,Roboto,Arial,sans-serif;background:#F7F7F8}
#brdz-dash .bd-header{background:#C8102E;color:#fff;padding:20px 32px;display:flex;justify-content:space-between;align-items:center}
#brdz-dash .bd-title{font-size:24px;font-weight:800}.bd-toggle{display:inline-flex;background:rgba(255,255,255,.18);border-radius:999px;padding:4px}
.bd-station{border:0;background:transparent;color:#fff;font:inherit;font-weight:700;padding:8px 22px;border-radius:999px;cursor:pointer}.bd-station[aria-pressed=true]{background:#fff;color:#C8102E}
.pv-note{background:#FEF3C7;padding:8px 32px;font-size:13px}</style></head><body>
<div id="brdz-dash" data-station="DII5"><div class="bd-header"><div class="bd-title">BIG RED OPERATIONS CENTER</div>
<div class="bd-toggle"><button class="bd-station" data-station="DII5" aria-pressed="true">DII5</button><button class="bd-station" data-station="DII4" aria-pressed="false">DII4</button></div></div>
<div class="pv-note">Local preview with example data: names are made up, and Asana sends are simulated. Nothing here is live.</div></div>
<script>if(!location.hash)location.hash='#/planning/drivers';document.querySelectorAll('.bd-station').forEach(function(b){b.onclick=function(){document.getElementById('brdz-dash').setAttribute('data-station',b.dataset.station);document.querySelectorAll('.bd-station').forEach(function(x){x.setAttribute('aria-pressed',x===b)});};});</script>
<script>${mock}</script>
${block}
</body></html>`;
fs.writeFileSync(path.join(dir, 'preview.html'), html);
console.log('preview.html written', html.length, 'bytes; prepopulated', top.length);
