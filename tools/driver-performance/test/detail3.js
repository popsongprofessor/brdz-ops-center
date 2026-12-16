const fs=require('fs'); const G=require('../apps-script.gs');
const snap=JSON.parse(fs.readFileSync(__dirname+'/scorecard-snapshot.json','utf8'));
const conv=v=>(v&&typeof v==='object'&&v.__date)?new Date(v.__date+'T12:00:00'):v;
const tab=n=>(snap[n]||[]).map(r=>r.map(conv));
const res=G.dtCompute({drivers:tab('Drivers'),routeDays:tab('Route Days'),settings:tab('Settings'),nineDetail:null},{});
const hu=JSON.parse(fs.readFileSync(__dirname+'/hu-labels.json','utf8')).filter(o=>o.id);
const r=v=>v==null?'—':Math.round(v);
const listed=res.drivers.filter(d=>d.suggested.length);
console.log('Listed drivers (anonymized ids):');
listed.forEach(d=>console.log([d.station, 'id..'+String(d.driverId).slice(-3), d.suggested.join('+'), 'p6',r(d.pace),'p2',r(d.recentPace),'p1',r(d.latestPace),'pe',r(d.earlierPace),'n6',d.routeDays,'n2',d.recentDays,'resc',Math.round((d.rescuedPct||0)*100),'9mo',d.nineRating,'ten',d.tenureWeeks,'hu',hu.some(o=>o.id===d.driverId)?'Y':'', d.notes.join('|'), d.flags.join('|')].join(' ')));
// route-day distribution among listed
const all=res.drivers;
const n2zero=all.filter(d=>d.recentDays===0).length, n6low=all.filter(d=>d.routeDays<3).length;
console.log('active',all.length,'n6<3:',n6low,'n2==0:',n2zero, 'n6<5:',all.filter(d=>d.routeDays<5).length,'n2<=1:',all.filter(d=>d.recentDays<=1).length);
