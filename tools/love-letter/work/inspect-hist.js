
const H=require('/workspace/ops-center-build/late-rts/pipeline/onroad-history.js');
const fs=require('fs'); const dir='/workspace/ops-center-build/late-rts/history/2026-12-14/';
for (const f of fs.readdirSync(dir)) { const r=H.read(dir+f);
const multi=r.routes.filter(x=>(x.transporterIds||[]).length>1);
let agree=0, dis=0;
multi.forEach(x=>{ const names=String(x.driver).split(/\s+\+\s+/); const byT=x.transporterIds.map(t=>r.capture.drivers[t]); const same=names.length===byT.length&&names.every((n,i)=>n===byT[i]); same?agree++:dis++;
 if(x.code==='CX309'){ const rs=x.live&&x.live.rescue; console.log(f,'CX309 names',names.length,'order-match',same,'primaryIdx', rs?x.transporterIds.indexOf(rs.primary):null, 'stops',rs&&rs.stops,'done',rs&&rs.done,'byLen',rs&&rs.by.length,'sep',rs&&rs.separable,'behind',x.live.behindMin,'fin',x.live.finished, 'nameIdxOfPrimaryMatchesDriversMap', rs? names[x.transporterIds.indexOf(rs.primary)]===r.capture.drivers[rs.primary]:null);} });
console.log(f,'multi',multi.length,'nameorder agree',agree,'disagree',dis, 'summaryKeys', Object.keys(r.summary||{}).join(','));
}
const r=H.read(dir+'DII5-1300.json.gz'); console.log(Object.keys(r.routes[0]).join(',')); console.log(Object.keys(r.capture.details[Object.keys(r.capture.details)[0]].stops[0]).join(','));
console.log('TX in capture routes', r.capture.routes.filter? r.capture.routes.filter(x=>/^TX/.test(x.routeCode)).length : Object.keys(r.capture.routes).filter(c=>/^TX/.test(c)).length, 'type', Array.isArray(r.capture.routes));
