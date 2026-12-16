const j=JSON.parse(require('fs').readFileSync(process.argv[2],'utf8')); const today=process.argv[3];
const T={}; j.seen.filter(s=>/getData/.test(s.u)).forEach(s=>{const t=Object.keys(s.j.tableData)[0]; T[t]={rows:s.j.tableData[t].rows.map(x=>{try{return JSON.parse(x)}catch(e){return x}}), u:s.u}});
const P=t=>(T[t]?T[t].rows:[]).filter(r=>typeof r==='object');
const st=j.href.match(/station=(DII\d)/)[1]; console.log('STATION',st,j.href.replace(/companyId=[^&]*/,'companyId=..'));
const oss=P('dsp_station_daily_safety_oss_intraday').find(r=>r.data_date===today);
if(oss){ const ev=['seatbelt','speeding','distraction','following_distance','sign_signal'].map(k=>[k,+oss[k+'_events']]); console.log('OSS intraday today events', JSON.stringify(ev), 'sum', ev.reduce((s,x)=>s+x[1],0), 'trips', ['seatbelt_trips','speeding_trips','following_distance_trips','distraction_trips','sign_signal_trips'].map(k=>oss[k]).join('/'), 'last_updated', oss.last_updated_time); }
const wd=P('dsp_station_daily_working_device').find(r=>r.data_date===today); if(wd) console.log('WORKING DEVICE today trips',wd.trip_count,'defects_not_exempted',wd.trips_with_defects_not_exempted,'cam_obstructed',wd.camera_obstructed_count,'unresp',wd.device_unresponsive_count,'not_installed',wd.device_not_installed_count,'bad_mount',wd.bad_mount_count,'working',wd.working_device_count);
const cnt=(rows,k)=>rows.reduce((m,r)=>(m[r[k]]=(m[r[k]]||0)+1,m),{});
const rt=P('da_dsp_station_daily_safety_oss_events_real_time').filter(r=>r.data_date===today), id=P('da_dsp_station_daily_safety_oss_events_intraday').filter(r=>r.data_date===today);
console.log('REALTIME today rows',rt.length,'distinct event_id',new Set(rt.map(r=>r.event_id)).size,'by metric_type',JSON.stringify(cnt(rt,'dashboard_metric_type')),'by subtype',JSON.stringify(cnt(rt,'dashboard_metric_subtype')).slice(0,300),'display_to_dsp',JSON.stringify(cnt(rt,'display_to_dsp')),'oss_impact',JSON.stringify(cnt(rt,'dashboard_oss_impact')));
console.log('INTRADAY events today rows',id.length,'by metric_type',JSON.stringify(cnt(id,'dashboard_metric_type')));
console.log('request URL pattern', T['da_dsp_station_daily_safety_oss_events_real_time']&&T['da_dsp_station_daily_safety_oss_events_real_time'].u.replace(/dspId=[^&]*/,'dspId=<id>'));
console.log('realtime latest', rt.map(r=>r.event_start_time_local).sort().slice(-1)[0]);

