const fs=require('fs'); const G=require('../apps-script.gs');
const snap=JSON.parse(fs.readFileSync(__dirname+'/scorecard-snapshot.json','utf8'));
const conv=v=>(v&&typeof v==='object'&&v.__date)?new Date(v.__date+'T12:00:00'):v;
const tab=n=>(snap[n]||[]).map(r=>r.map(conv));
const res=G.dtCompute({drivers:tab('Drivers'),routeDays:tab('Route Days'),settings:tab('Settings'),nineDetail:null},{});
const hu=JSON.parse(fs.readFileSync(__dirname+'/hu-labels.json','utf8'));
const r=v=>v==null?'—':Math.round(v);
const D=snap.Drivers,h={};D[0].forEach((k,i)=>h[k]=i);
for(const o of hu){ const d=res.drivers.find(x=>x.driverId===o.id);
  const raw=D.slice(1).find(x=>x[0]===o.id);
  console.log([o.stn||'', (d?d.station:raw?raw[h['Station']]:'?'), d?d.suggested.join('+')||'OK':'NOT IN OUTPUT', 'p6',d?r(d.pace):'', 'p2',d?r(d.recentPace):'', 'p1',d?r(d.latestPace):'', 'n6',d?d.routeDays:'', 'resc',d?Math.round((d.rescuedPct||0)*100):'', '9mo',d?d.nineRating:'', 'rel',d?d.reliability:'','aw',d?d.awareness:'', 'status', raw?raw[h['Amazon Status']]:'none', 'note:', String(o.note||'').replace(/[A-Z][a-z]+ [A-Z][a-z]+/g,'<n>')].join(' '));
}
