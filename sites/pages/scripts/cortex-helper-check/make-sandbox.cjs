// Builds an offline copy of Cortex "Edit Route Assignments" from a read-only capture, for testing the BRDZ Roster bookmark.
// Usage: node make-sandbox.cjs <capture dir> <station> <out.html>
// The capture holds real names, so the output stays in the project files, never in the repo.
const fs = require('fs'), path = require('path')
const [dir, st, out] = process.argv.slice(2)
const pd = JSON.parse(fs.readFileSync(path.join(dir, `page-data-${st}.json`), 'utf8'))
const da = JSON.parse(fs.readFileSync(path.join(dir, `da-options-${st}.json`), 'utf8'))
const vans = JSON.parse(fs.readFileSync(path.join(dir, `vehicle-options-${st}.json`), 'utf8'))
const tz = st === 'DII4' ? 'America/Chicago' : 'America/New_York'
const waves = []
for (const c of pd.cycles) for (const w of c.waves) waves.push({ time: new Date(w.startTime).toLocaleTimeString('en-US', { timeZone: tz, hour: 'numeric', minute: '2-digit' }), rows: w.rows.map((r) => ({ svc: r.serviceTypeName, h: Math.round(r.durationInMinutes / 60) + 'h', code: r.routeCode || '' })) })
const data = { station: st, date: pd.date, waves, da, vans }
const html = `<!doctype html><html><head><meta charset="utf-8"><title>Dispatch (SANDBOX ${st} ${pd.date})</title>
<style>body{font:14px system-ui,sans-serif;margin:0;padding:0 24px 80px}#banner{position:sticky;top:0;background:#7c2d12;color:#fff;padding:8px 12px;z-index:10;font-weight:700}
table{border-collapse:collapse;width:100%;margin-bottom:16px}td,th{border-bottom:1px solid #ddd;padding:6px;text-align:left}[role=button][aria-controls]{cursor:pointer;display:flex;gap:12px;align-items:center;margin-top:18px;font-weight:700}
[mdn-input-box]{position:relative;display:inline-flex;align-items:center;border:1px solid #999;border-radius:4px;min-width:230px;padding:2px 6px}[mdn-input-box] input{border:0;outline:0;width:24px;flex:1}[mdn-select-value]{position:absolute;left:6px;pointer-events:none;white-space:nowrap;overflow:hidden;max-width:200px}
[role=listbox]{position:absolute;background:#fff;border:1px solid #888;max-height:260px;overflow:auto;z-index:20;min-width:300px;box-shadow:0 4px 14px rgba(0,0,0,.2)}[role=option]{display:block;width:100%;text-align:left;border:0;background:#fff;padding:4px 8px;cursor:pointer}[role=option]:hover{background:#eef}[role=presentation]{display:block;font-size:11px;color:#666;padding:4px 8px;text-transform:uppercase}</style></head><body>
<div id="banner">SANDBOX: offline copy of Cortex Edit Route Assignments, ${st}, ${pd.date}. Nothing here reaches Amazon.</div>
<h2>Dispatch</h2><div role="dialog" aria-label="Welcome to Daily Dispatch" style="border:2px solid #333;padding:10px;margin:8px 0">Welcome to Daily Dispatch <button>Skip for now</button> <button>Take a tour</button></div>
<button id="edit">Edit assignments</button> <button id="save" style="display:none">Save changes</button> <button id="cancel" style="display:none">Cancel</button>
<div id="waves"></div><pre id="saved"></pre>
<script>const DATA=${JSON.stringify(data)};
document.querySelector('[role=dialog] button').onclick=()=>document.querySelector('[role=dialog]').remove();
let n=0;const W=document.getElementById('waves');
function sel(label,opts,render){const id='select--r'+(n++)+'-';const box=document.createElement('div');box.setAttribute('mdn-input-box','');box.id=id;
 box.innerHTML='<input aria-label="'+label+'" aria-labelledby="'+id+'-value '+id+'-label" role="combobox" aria-haspopup="listbox" aria-expanded="false" aria-autocomplete="list" type="text" placeholder="'+label+'" autocomplete="off" aria-controls="'+id+'-lb"><div id="'+id+'-value" mdn-select-value="">'+label+'</div>';
 const input=box.querySelector('input');let lb=null;
 const close=()=>{if(lb){lb.remove();lb=null;input.setAttribute('aria-expanded','false')}};
 const open=()=>{close();lb=document.createElement('div');lb.id=id+'-lb';lb.setAttribute('role','listbox');box.appendChild(lb);input.setAttribute('aria-expanded','true');
  const q=input.value.toLowerCase();const groups={};opts.filter(o=>(o.name||o.displayName).toLowerCase().includes(q)).forEach(o=>{(groups[o.group]=groups[o.group]||[]).push(o)});
  for(const g in groups){const gd=document.createElement('div');gd.setAttribute('role','group');gd.innerHTML='<span role="presentation">'+g+'</span>';
   groups[g].forEach((o,i)=>{const b=document.createElement('button');b.type='button';b.setAttribute('role','option');b.setAttribute('aria-label',o.name||o.displayName);b.setAttribute('mdn-option-list-item','');b.innerHTML=render(o);
    b.onclick=()=>{const old=document.getElementById(id+'-value');const nv=old.cloneNode();nv.textContent=o.name||o.displayName;old.replaceWith(nv);input.value='';close()};gd.appendChild(b)});lb.appendChild(gd)}};
 input.addEventListener('click',open);input.addEventListener('input',open);input.addEventListener('keydown',e=>{if(e.key==='Escape')close()});
 return box}
function render(edit){W.innerHTML='';DATA.waves.forEach((w,wi)=>{const h=document.createElement('div');h.setAttribute('role','button');h.setAttribute('aria-expanded','true');h.setAttribute('aria-controls','expandable--w'+wi+'-');
 h.innerHTML='<span>v</span><span mdn-expander-title=""><div><div><p mdn-text="">'+w.time+'</p><p mdn-text=""></p><p mdn-text="">'+w.rows.length+' routes</p></div></div></span>';W.appendChild(h);
 const body=document.createElement('div');body.id='expandable--w'+wi+'-';const t=document.createElement('table');t.innerHTML='<thead><tr><th>Route</th><th>Service Type</th><th>Duration</th><th>DA</th><th>Staging</th><th>Vehicle</th></tr></thead>';const tb=document.createElement('tbody');
 w.rows.forEach(r=>{const tr=document.createElement('tr');tr.setAttribute('role','row');tr.innerHTML='<td><span>'+(r.code||'—')+'</span></td><td><p mdn-text="">'+r.svc+'</p></td><td><p mdn-text="">'+r.h+'</p></td><td></td><td>—</td><td></td>';
  if(edit){tr.children[3].appendChild(sel('Select DA',DATA.da,o=>'<div><p><strong>'+o.name+'</strong></p><p>'+o.hours+'</p></div>'));tr.children[5].appendChild(sel('Select vehicle',DATA.vans,o=>'<div><p mdn-text="">'+o.displayName+'</p>'+(o.badges||[]).map(b=>'<span>'+b+'</span>').join('')+'</div><p mdn-text="">'+o.tier+'</p>'))}
  tb.appendChild(tr)});t.appendChild(tb);body.appendChild(t);W.appendChild(body);h.onclick=()=>{body.hidden=!body.hidden}})}
render(false);
document.getElementById('edit').onclick=()=>{render(true);document.getElementById('edit').style.display='none';document.getElementById('save').style.display='';document.getElementById('cancel').style.display=''};
document.getElementById('cancel').onclick=()=>{render(false);document.getElementById('edit').style.display='';document.getElementById('save').style.display='none';document.getElementById('cancel').style.display='none'};
document.getElementById('save').onclick=()=>{const rows=[...document.querySelectorAll('tr[role=row]')].map(tr=>{const v=tr.querySelectorAll('[mdn-select-value]');return tr.children[1].textContent+' | '+(v[0]?v[0].textContent:'')+' | '+(v[1]?v[1].textContent:'')});document.getElementById('saved').textContent='SANDBOX save (nothing sent):\\n'+rows.join('\\n')};
</script></body></html>`
fs.writeFileSync(out, html)
console.log('wrote', out, waves.length, 'waves')
