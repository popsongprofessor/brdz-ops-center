const fs=require('fs'); const G=require('../apps-script.gs');
const snap=JSON.parse(fs.readFileSync(__dirname+'/scorecard-snapshot.json','utf8'));
const conv=v=>(v&&typeof v==='object'&&v.__date)?new Date(v.__date+'T12:00:00'):v;
const tab=n=>(snap[n]||[]).map(r=>r.map(conv));
const res=G.dtCompute({drivers:tab('Drivers'),routeDays:tab('Route Days'),settings:tab('Settings'),nineDetail:null},{});
console.log('window',res.window,'excluded',res.excludedNotOnRoster);
const D=snap.Drivers,h={};D[0].forEach((k,i)=>h[k]=i);
const status={};D.slice(1).forEach(r=>status[r[0]]=r[h['Amazon Status']]);
const hu=JSON.parse(fs.readFileSync(__dirname+'/hu-labels.json','utf8')).filter(o=>o.id);
const c={},listed={},combos={},notes={},lowTR=0;
let offRosterListed=0, huListed=0, huEligible=0;
const act=D.slice(1).filter(r=>String(r[h['In Rankings']]).toUpperCase()==='TRUE'&&r[h['Amazon Status']]==='Active');
const nAct={};
for(const d of res.drivers){ nAct[d.station]=(nAct[d.station]||0)+1;
  if(status[d.driverId]!=='Active') offRosterListed++;
  c[d.station]=c[d.station]||{}; d.suggested.forEach(t=>c[d.station][t]=(c[d.station][t]||0)+1);
  if(d.suggested.length){listed[d.station]=(listed[d.station]||0)+1; const k=d.suggested.join(' + '); combos[k]=(combos[k]||0)+1;}
  if(d.notes.length&&d.suggested.length) notes[d.station]=(notes[d.station]||0)+1;
}
for(const o of hu){ const d=res.drivers.find(x=>x.driverId===o.id); if(!d) continue; huEligible++; if(d.suggested.length) huListed++; }
console.log('active drivers',nAct);
console.log('per action',c); console.log('unique listed',listed); console.log('combos',combos); console.log('low-route notes on listed',notes);
console.log('off-roster drivers in output',offRosterListed);
console.log('old list overlap',huListed,'of',huEligible,'eligible (',hu.length,'total on old list)');
fs.writeFileSync(__dirname+'/result3.json',JSON.stringify({c,listed,combos,notes},null,1));
// low-route guard check
const viol=res.drivers.filter(d=>d.suggested.includes('Termination Review')&&(d.routeDays<3||d.recentDays===0));
console.log('TR with low routes (should be 0):',viol.length);
const held=res.drivers.filter(d=>d.flags.some(f=>/held at/.test(f)));
console.log('held from TR by guard:',held.length);
const over120=res.drivers.filter(d=>d.pace>120);
console.log('pace>120:',over120.length,'of which TR:',over120.filter(d=>d.suggested.includes('Termination Review')).length);
