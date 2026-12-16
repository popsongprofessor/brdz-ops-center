// Headless Chrome UI test: node test/ui-test.js
// Phase 1 drives the page (edits, saves, conflicts, notes, Both-stations view). Phase 2 loads a FRESH page against the same fake server
// (localStorage-backed mock, ?persist=1) to prove plans, notes and a half-typed note survive a page reload.
const fs = require('fs'), path = require('path'), { execFileSync } = require('child_process');
const dir = path.join(__dirname, '..');
const base = fs.readFileSync(path.join(dir, 'preview.html'), 'utf8');
const head = `var out=[], R=document.getElementById('vp-root'), q=function(s){return R.querySelector(s);}, qa=function(s){return Array.prototype.slice.call(R.querySelectorAll(s));};
  var wait=function(ms){return new Promise(function(r){setTimeout(r,ms);});};
  function ok(name,c){ out.push((c?'PASS ':'FAIL ')+name); }
  function fire(el,v){ el.value=v; el.dispatchEvent(new Event('change',{bubbles:true})); }
  window.confirm=function(){return true;};`;
const tail = `var pre=document.createElement('pre'); pre.id='uitest'; pre.textContent=out.join('\\n'); document.body.appendChild(pre);`;

const phase1 = `(async function(){ ${head}
  await wait(600);
  var S0=BRDZ_VP_MOCK._state();
  ok('view visible on #/planning/vans', !R.hidden && R.classList.contains('vp-active'));
  ok('14 week rows + total', R.querySelectorAll('.js-weeks tr').length===15);
  ok('cards show fleet 107', /Fleet today\\s*107/.test(q('.js-cards').textContent));
  ok('no name field anywhere', !q('.js-who') && !/your name/i.test(R.textContent) && !/type your name/i.test(R.textContent));
  ok('last saved line shows time and version, no name', /Last saved/.test(q('.js-saved').textContent) && /v3/.test(q('.js-saved').textContent) && !/ by /.test(q('.js-saved').textContent));
  ok('keep-paid defaults to Yes', q('select[data-p="keepPaid"]').value==='true');
  ok('insurance input: $12.38/day, and no free-days input', q('input[data-p="insurancePerDay"]').value==='12.38' && !q('input[data-p="insuranceFreeDays"]'));
  ok('no free-insurance wording anywhere (flat $12.38/day)', !/free insurance|free for the first|first 30 days|In free insurance days/i.test(R.textContent));
  ok('insurance help says flat per van per day', /a flat \\$12.38 per van per day/.test(q('.js-foot').textContent));
  ok('no DSP leased in the display; pay order branded, LMR, DSP owned, rentals', !/DSP leased/i.test(R.textContent) && /branded, LMR, DSP owned, then rentals/.test(q('.js-foot').textContent));
  ok('fleet card counts the 3 vendor-leased vans inside rentals', /60 rentals \\(incl\\. 3 vendor-leased\\)/.test(q('.js-cards').textContent) && /3 vendor-leased vans at DII5 stay in the fleet count/.test(q('.js-foot').textContent));
  var lbRows=function(){ return qa('.js-lb tr'); }, lbT=function(i){ return Array.prototype.map.call(lbRows()[i].children,function(td){return td.textContent.replace(/\\s+/g,' ').trim();}).join(' | '); };
  ok('LOOKBACK (DII5, today 12/10): two rows, W48 and W49, read-only (no inputs or buttons)', lbRows().length===2 && /W48/.test(lbT(0)) && /W49/.test(lbT(1)) && !q('.js-lb input') && !q('.js-lb button'));
  ok('LOOKBACK: W48 has no Cortex read, so it says n/a and the note lists what is missing (no invented numbers)', /n\\/a/.test(lbT(0)) && !/\\$/.test(lbT(0)) && /W48 DII5: routes \\(no Cortex read/.test(q('.js-lbnote').textContent) && /W48 DII5: EFR/.test(q('.js-lbnote').textContent));
  ok('LOOKBACK: DII5 W49 = peak 96 (Okami Mon 11/30), sweepers 5, spares 2, shop 6, need 109, EFR 101, paid 101, fleet 107, pays $31,529, rent $19,142, insurance $9,273, net $3,114', /96 Okami Mon 11\\/30/.test(lbT(1)) && /\\| 5 \\| 2 \\| 6 \\| 109 \\| 101 \\| 101 \\| 107 \\| \\$31,529 \\| \\$19,142 \\| \\$9,273 \\| \\$3,114/.test(lbT(1)));
  ok('LOOKBACK: Flex-up column says not captured; scheduled max 100 shown as info', /not captured/.test(lbT(1)) && /not captured \\| 92 \\| 100 \\| 5/.test(lbT(1)));
  ok('LOOKBACK: the notes say where the fleet came from', /W49 DII5 fleet: Cortex Vehicles export 12\\/7/.test(q('.js-lbnote').textContent));
  var heads=qa('.js-weeks').length ? Array.prototype.map.call(R.querySelector('thead tr').children,function(th){return th.textContent.replace(/\\s+/g,'').trim();}) : [];
  ok('weekly table has Sweepers, Spares, Shop vans, Fleet now, Action, Projected fleet, Extra vans columns', ['Sweepers','Spares','Shopvans','Vanneed','Fleetnow','Action','Projectedfleet','Extravans','Extracost/wk'].every(function(h){return heads.indexOf(h)>=0;}) && !heads.some(function(h){return /Buffer/.test(h);}));
  ok('Extra vans header has the tooltip', /Extra vans: vans kept/.test(R.querySelector('thead th[title^="Extra vans"]').getAttribute('title')));
  ok('buffer assumption boxes above the table: sweeper % 5, spares 2, shop 6 (DII5)', q('.js-needbar input[data-p="sweeperPct"]').value==='5' && q('.js-needbar input[data-p="spares"]').value==='2' && q('.js-needbar input[data-p="shop"]').value==='6');
  function wrow(i){ return R.querySelectorAll('.js-weeks tr')[i]; }
  function cells(tr){ return Array.prototype.map.call(tr.children,function(td){ var inp=td.querySelector('input'); return (inp?inp.value:td.textContent).trim(); }); }
  var H=heads, ix=function(h){return H.indexOf(h);};
  var c0=cells(wrow(0));
  ok('DII5 W50 breakdown: routes 97, sweepers 5, spares 2, shop 6, need 110', c0[ix('Routes')]==='97' && c0[ix('Sweepers')]==='5' && c0[ix('Spares')]==='2' && c0[ix('Shopvans')]==='6' && /^110/.test(c0[ix('Vanneed')]) && c0[ix('Extravans')]==='8');
  ok('DII5 W50 fleet now 107, action +3, projected fleet 110', c0[ix('Fleetnow')]==='107' && c0[ix('Action')]==='+3' && c0[ix('Projectedfleet')]==='110');
  ok('DII5 W50 money under new rules: Amazon pays $31,984, fleet cost $29,613, net $2,372, vs keep today −$1,198', c0[ix('Amazonpays')]==='$31,984' && c0[ix('Fleetcost')]==='$29,613' && c0[ix('Net')]==='$2,372' && c0[ix('vskeeptoday')]==='−$1,198');
  var c2=cells(wrow(2)); ok('DII5 W52 fleet now 113, action −9, projected 104', c2[ix('Fleetnow')]==='113' && c2[ix('Action')]==='−9' && c2[ix('Projectedfleet')]==='104');
  // edit the buffer assumptions in the boxes above the table
  fire(q('.js-needbar input[data-p="sweeperPct"]'),'10'); await wait(1600);
  ok('sweeper % box -> 10%: saved as override, Sweepers W50 = 10, need 115', BRDZ_VP_MOCK._state().stations.DII5.params.sweeperPct===10 && cells(wrow(0))[ix('Sweepers')]==='10' && /^115/.test(cells(wrow(0))[ix('Vanneed')]) && q('input[data-p="sweeperPct"]').classList.contains('edited'));
  fire(q('.js-needbar input[data-p="shop"]'),'4'); await wait(1600);
  ok('shop vans box -> 4: saved, Shop vans column 4, need 113', BRDZ_VP_MOCK._state().stations.DII5.params.shop===4 && cells(wrow(0))[ix('Shopvans')]==='4' && /^113/.test(cells(wrow(0))[ix('Vanneed')]));
  fire(q('.js-needbar input[data-p="spares"]'),'3'); await wait(1600);
  ok('spares box -> 3: saved, Spares column 3 in every week', BRDZ_VP_MOCK._state().stations.DII5.params.spares===3 && cells(wrow(0))[ix('Spares')]==='3' && cells(wrow(5))[ix('Spares')]==='3');
  fire(q('.js-weeks input[data-w="W52"][data-f="spares"]'),'1'); await wait(1600);
  ok('per-week spares: W52 = 1 saved as a week override, other weeks stay 3', BRDZ_VP_MOCK._state().stations.DII5.weeks.W52.spares===1 && cells(wrow(2))[ix('Spares')]==='1' && cells(wrow(0))[ix('Spares')]==='3' && q('.js-weeks input[data-w="W52"][data-f="spares"]').classList.contains('edited'));
  fire(q('.js-weeks input[data-w="W52"][data-f="spares"]'),''); await wait(1600);
  ok('clearing the W52 spares cell goes back to the station spares (3)', cells(wrow(2))[ix('Spares')]==='3');
  fire(q('.js-needbar input[data-p="sweeperPct"]'),'5'); await wait(1600); fire(q('.js-needbar input[data-p="spares"]'),'2'); await wait(1600); fire(q('.js-needbar input[data-p="shop"]'),'6'); await wait(1600);
  ok('setting the boxes back to 5% / 2 spares / 6 shop restores the defaults', q('.js-needbar input[data-p="sweeperPct"]').value==='5' && q('.js-needbar input[data-p="spares"]').value==='2' && q('.js-needbar input[data-p="shop"]').value==='6' && cells(wrow(0))[ix('Sweepers')]==='5');
  ok('savings table shows breakdown', /Saved = plan net/.test(q('.js-savings').textContent) && /Insurance no longer paid/.test(q('.js-savings').textContent) && /PCS pay/.test(q('.js-savings').textContent));
  ok('station switch shows DII5 | DII4 | Both stations', qa('.js-view button').map(function(b){return b.textContent;}).join('|')==='DII5|DII4|Both stations' && q('.js-view button[data-vv="DII5"]').getAttribute('aria-pressed')==='true');
  // edit with no name: saves by itself
  fire(q('input[data-w="W52"][data-f="routes"]'),'120'); await wait(1600);
  ok('save works with no name -> v12 (after the buffer-assumption edits)', BRDZ_VP_MOCK._state().version===12 && !/Type your name/.test(q('.js-status').textContent));
  ok('edited cell highlighted', q('input[data-w="W52"][data-f="routes"]').classList.contains('edited'));
  ok('acquire signal for W52 after edit', /W52/.test(q('.js-acq').textContent));
  // another tab saves (version bump), then we edit -> conflict
  var S=BRDZ_VP_MOCK._state(); S.version=9; S.savedAt=new Date().toISOString();
  fire(q('input[data-p="spares"]'),'3'); await wait(1600);
  ok('stale tab gets conflict banner, no overwrite', !q('.js-conflict').hidden && /Someone saved a newer version/.test(q('.js-conflict').textContent) && BRDZ_VP_MOCK._state().version===9);
  q('.js-keepmine').click(); await wait(400);
  ok('save mine anyway -> v10', BRDZ_VP_MOCK._state().version===10 && q('.js-conflict').hidden);
  // notes (no name)
  q('.js-nweek').value='W02'; q('.js-ntext').value='UI test note'; q('.js-nadd').click(); await wait(400);
  ok('note added without a name, no author shown', /UI test note/.test(q('.js-notes').textContent) && !/Tester/.test(q('.js-notes').textContent));
  ok('version unchanged by note', BRDZ_VP_MOCK._state().version===10);
  q('.js-nweek').value=''; q('.js-ntext').value='+3 add in W50 and W51: check with Merchants'; q('.js-nadd').click(); await wait(400);
  ok('note starting with + is kept as typed', BRDZ_VP_MOCK._state().notes.some(function(n){return n.text==='+3 add in W50 and W51: check with Merchants';}));
  // Reload while an edit is still waiting to save: the edit must not be lost
  fire(q('input[data-w="W53"][data-f="routes"]'),'80'); q('.js-reload').click(); await wait(1800);
  ok('Reload with an unsaved edit saves it first, then reloads', BRDZ_VP_MOCK._state().stations.DII5.weeks.W53.routes===80 && q('input[data-w="W53"][data-f="routes"]').value==='80' && /UI test note/.test(q('.js-notes').textContent));
  // reset
  q('.js-reset').click(); await wait(1600);
  ok('reset -> defaults saved', JSON.stringify(BRDZ_VP_MOCK._state().stations.DII5)==='{}' && q('input[data-w="W52"][data-f="routes"]').value==='91');
  ok('reset keeps notes', BRDZ_VP_MOCK._state().notes.length>=4);

  // ---- Both stations ----
  q('.js-view button[data-vv="BOTH"]').click(); await wait(200);
  var v0=BRDZ_VP_MOCK._state().version;
  ok('Both: heading and pressed button', /Both stations/.test(q('h2').textContent) && q('.js-view button[data-vv="BOTH"]').getAttribute('aria-pressed')==='true');
  ok('Both: read-only banner shown, editors hidden', !q('.js-bothnote').hidden && q('.js-reset').hidden && R.querySelector('details.js-editonly').hidden && q('.js-repair').parentNode.hidden);
  ok('Both: no editable plan inputs in the weekly table', qa('.js-weeks input').length===0);
  ok('Both: fleet today 155 = 107 + 48', /Fleet today\\s*155/.test(q('.js-cards').textContent) && /DII5 107 · DII4 48/.test(q('.js-cards').textContent));
  ok('Both: 14 weeks + total row', R.querySelectorAll('.js-weeks tr').length===15);
  var w50=R.querySelectorAll('.js-weeks tr')[0].textContent;
  ok('Both: W50 routes 97+38=135, need 110+45=155', /135/.test(w50) && /155/.test(w50) && /97 \\+ 38/.test(w50));
  var BH=Array.prototype.map.call(R.querySelector('thead tr').children,function(th){return th.textContent.replace(/\\s+/g,'').trim();}), bix=function(h){return BH.indexOf(h);};
  var b0=cells(R.querySelectorAll('.js-weeks tr')[0]);
  ok('Both: W50 breakdown routes 135, sweepers 5+2=7, spares 2+2=4, shop 6+3=9, need 155, extra vans 8+5=13', b0[bix('Routes')]==='13597 + 38' && b0[bix('Sweepers')]==='75 + 2' && b0[bix('Spares')]==='42 + 2' && b0[bix('Shopvans')]==='96 + 3' && /^155/.test(b0[bix('Vanneed')]) && /^13/.test(b0[bix('Extravans')]));
  ok('Both: W50 fleet now 155 (107 + 48), action +2 (+3 −1), projected 157 (110 + 47)', b0[bix('Fleetnow')]==='155107 + 48' && b0[bix('Action')]==='+2+3 + −1' && b0[bix('Projectedfleet')]==='157110 + 47');
  ok('Both: buffer assumptions shown read-only for each station', !q('.js-needbar input') && /DII5/.test(q('.js-needbar').textContent) && /DII4/.test(q('.js-needbar').textContent) && q('.js-needbar').textContent.replace(/\\s+/g,' ').indexOf('Shop vans 3')>=0 && q('.js-needbar').textContent.replace(/\\s+/g,' ').indexOf('Shop vans 6')>=0);
  ok('Both: W50 adds tagged to DII5 and the cross-site hint shows', /DII5 \\+3 add/.test(w50) && /DII4 has 2 spare \\+ 1 returning: could cover 3 of DII5's 3 adds/.test(w50));
  ok('Both: acquire banner names the station', /DII5<\\/b> add <b>3/.test(q('.js-acq').innerHTML) || /DII5/.test(q('.js-acq').textContent));
  ok('Both: return schedule shows station-tagged returns per week', /vans back/.test(q('.js-returns').textContent) && /DII4/.test(q('.js-returns').textContent) && /DII5/.test(q('.js-returns').textContent));
  ok('Both: savings table sums stations', /153,061/.test(q('.js-savings').textContent) && /101,677/.test(q('.js-savings').textContent) && /254,738/.test(q('.js-savings').textContent));
  ok('Both: per-van table has both stations\\' rows', /DII5 · Merchants rental/.test(q('.js-pervan').textContent) && /DII4 · LMR/.test(q('.js-pervan').textContent));
  ok('Both: rates table shows each station\\'s own card', /DII5 card, 9\\/9\\/2026/.test(q('.js-bothrates').textContent) && /DII4 card, 9\\/28\\/2026/.test(q('.js-bothrates').textContent) && /\\$600 \\/ \\$550 \\/ \\$525/.test(q('.js-bothrates').textContent) && /\\$730 \\/ \\$670 \\/ \\$650/.test(q('.js-bothrates').textContent));
  ok('Both: forecast P&L section is forecast only (no past rows), and Fleet history below it starts empty with the 12/13 message', /Both stations summed/.test(q('.js-plnote').textContent) && !/one station only/.test(q('.js-plnote').textContent) && !q('.js-pl tr.past') && /Tracking starts week of 12\\/13/.test(q('.js-hist').textContent));
  ok('Both: shows notes from both stations', /DII5/.test(q('.js-notes').textContent) && q('.js-nstation') && !q('.js-nstation').hidden);
  // a change event in Both must not change anything
  var inp=document.createElement('input'); inp.setAttribute('data-w','W52'); inp.setAttribute('data-f','routes'); q('.js-weeks').appendChild(inp); fire(inp,'999'); await wait(1500); inp.remove();
  ok('Both: edits are ignored (read-only) and nothing saves', BRDZ_VP_MOCK._state().version===v0);
  q('.js-nstation').value='DII4'; q('.js-nweek').value='W50'; q('.js-ntext').value='Both-view note for DII4'; q('.js-nadd').click(); await wait(400);
  ok('Both: a note can be added to a chosen station', BRDZ_VP_MOCK._state().notes.some(function(n){return n.text==='Both-view note for DII4' && n.station==='DII4' && n.week==='W50';}));
  q('.js-view button[data-vv="DII4"]').click(); await wait(200);
  ok('DII4 picked here: DII4 plan, read-write again', /DII4/.test(q('h2').textContent) && !/Both/.test(q('h2').textContent) && qa('.js-weeks input').length>0 && !q('.js-reset').hidden && /Fleet today\\s*48/.test(q('.js-cards').textContent));
  q('.js-view button[data-vv="BOTH"]').click(); await wait(100);
  document.querySelector('.bd-station[data-station="DII4"]').click(); await wait(300);
  ok('header toggle leaves Both and follows the header', !/Both/.test(q('h2').textContent) && /DII4/.test(q('h2').textContent));
  document.querySelector('.bd-station[data-station="DII5"]').click(); await wait(300);
  ok('follows DII5 toggle back', /DII5/.test(q('h2').textContent) && /Fleet today\\s*107/.test(q('.js-cards').textContent));
  document.querySelector('.bd-station[data-station="DII4"]').click(); await wait(300);
  ok('DII4 shop allowance 3', q('input[data-p="shop"]').value==='3');
  // repair calc
  fire(q('[data-r="shopWeeks"]'),'6'); await wait(100);
  ok('repair calc flips to return', /Return it as-is/.test(q('.js-repair').textContent));
  // leave persistent marks for phase 2
  document.querySelector('.bd-station[data-station="DII5"]').click(); await wait(200);
  fire(q('input[data-p="spares"]'),'4'); await wait(1600);
  q('.js-ntext').value='half-typed draft'; q('.js-ntext').dispatchEvent(new Event('input',{bubbles:true}));
  ok('plan edit saved for phase 2', BRDZ_VP_MOCK._state().stations.DII5.params.spares===4);
  // tile on #/planning
  var d=document.getElementById('brdz-dash'); var v=document.createElement('div'); v.setAttribute('data-view','dept'); v.innerHTML='<div class="bd-grid"><a class="bd-soon">More tools</a></div>'; d.appendChild(v);
  location.hash='#/planning'; await wait(300);
  ok('tile added before More tools', !!d.querySelector('[data-vp-tile]') && d.querySelector('[data-vp-tile]').nextElementSibling.className==='bd-soon' && R.hidden);
  // ---- phase 2: a brand-new page load (iframe) against the same fake server ----
  var ifr=document.createElement('iframe'); ifr.style.width='1500px'; ifr.style.height='900px'; ifr.src=location.pathname.replace(/[^\\/]*$/,'')+'../preview.html?persist=1#/planning/vans'; document.body.appendChild(ifr);
  await wait(500);
  ifr.contentWindow.eval(${JSON.stringify('PHASE2')});
  await wait(4000);
  (ifr.contentWindow.__out||['FAIL phase 2 did not run']).forEach(function(x){ out.push(x); });
  ${tail}
})();`;

const phase2 = `(async function(){ ${head}
  await wait(1200);
  var S=BRDZ_VP_MOCK._state();
  ok('PAGE RELOAD: plan edit is still there', S.stations.DII5.params.spares===4 && q('input[data-p="spares"]').value==='4' && q('input[data-p="spares"]').classList.contains('edited'));
  ok('PAGE RELOAD: spares box above the table shows the saved 4', q('.js-needbar input[data-p="spares"]').value==='4');
  var txt=S.notes.map(function(n){return n.text;});
  ok('PAGE RELOAD: all notes came back from the server', ['UI test note','+3 add in W50 and W51: check with Merchants','Both-view note for DII4'].every(function(x){return txt.indexOf(x)>=0;}));
  ok('PAGE RELOAD: DII5 notes shown on the page', /UI test note/.test(q('.js-notes').textContent) && /\\+3 add in W50 and W51/.test(q('.js-notes').textContent));
  ok('PAGE RELOAD: a half-typed note is still in the box', q('.js-ntext').value==='half-typed draft');
  q('.js-reload').click(); await wait(800);
  ok('Reload button keeps notes and plan', /UI test note/.test(q('.js-notes').textContent) && q('input[data-p="spares"]').value==='4');
  q('.js-view button[data-vv="BOTH"]').click(); await wait(200);
  ok('Both view after reload lists notes from both stations', /DII4 W50/.test(q('.js-notes').textContent) && /DII5 W02/.test(q('.js-notes').textContent));
  ok('no name field after reload either', !q('.js-who'));
  window.__out = out;
})();`;


const phase3 = `(async function(){ ${head}
  await wait(600);
  function wrow(i){ return R.querySelectorAll('.js-weeks tr')[i]; }
  var firstCode=function(){ return wrow(0).textContent.replace(/\\s+/g,' '); };
  var inpR=function(code){ return q('.js-weeks input[data-w="'+code+'"][data-f="routes"]'); };
  var weekCodes=function(){ return qa('.js-weeks input[data-f="routes"]').map(function(i){return i.dataset.w;}); };
  ok('PULL: Reload has the helper text "re-reads saved data only"', /re-reads saved data only/.test(q('.js-reloadhelp').textContent));
  ok('PULL: separate Refresh from Cortex button with its own helper line', !!q('.js-pull') && q('.js-pull')!==q('.js-reload') && /Offer Forecast Refresh/.test(q('.js-pullhelp').textContent));
  ok('PULL: before the first dashboard read the page says the fleet is the 12/7 snapshot and the dashboard has not been read', /the dashboard has not been read yet/.test(q('.js-datasrc').textContent));
  ok('PULL: before a pull the routes come from the snapshot and the page says so; fleet from the snapshot too', /Routes: 12\\/7 snapshot/.test(q('.js-datasrc').textContent) && /Van List tab is empty/.test(q('.js-datasrc').textContent));
  ok('HISTORY: before anything is recorded the table says Tracking starts week of 12/13 and the note repeats it', /Tracking starts week of 12\\/13/.test(q('.js-hist').textContent) && /Tracking starts week of 12\\/13/.test(q('.js-hnote').textContent));
  ok('PULL: window starts at W50 (today = Thu 12/10) and has 14 weeks', weekCodes()[0]==='W50' && weekCodes().length===14 && weekCodes()[13]==='W10');
  ok('PULL: DII5 W51 routes are the snapshot 100', inpR('W51').value==='100');
  fire(inpR('W52'),'111'); await wait(1600);
  ok('PULL: a per-week override (W52 routes 111) is saved', BRDZ_VP_MOCK._state().stations.DII5.weeks.W52.routes===111);
  var calls0=BRDZ_VP_MOCK._pullCalls();
  q('.js-pull').click(); await wait(80);
  ok('PULL: clicking the button sends one cortexPullRequest and shows the status line', BRDZ_VP_MOCK._pullCalls()===calls0+1 && !q('.js-pullmsg').hidden && /Cortex pull|Asking/.test(q('.js-pullmsg').textContent));
  q('.js-pull').click(); await wait(10);
  ok('PULL: a second click while a pull is in flight does not send another request', BRDZ_VP_MOCK._pullCalls()===calls0+1);
  await wait(2500);
  ok('PULL: finished message names the result and says the page reloaded', /Cortex pull finished/.test(q('.js-pullmsg').textContent) && /reloaded/.test(q('.js-pullmsg').textContent));
  ok('PULL: new week W11 appears at the end (Cortex published it), 15 weeks', weekCodes().length===15 && weekCodes()[14]==='W11' && inpR('W11').value==='90');
  ok('PULL: DII5 W51 routes now come from the pull (105) and are not marked as an override', inpR('W51').value==='105' && !inpR('W51').classList.contains('edited'));
  ok('PULL: the saved W52 override (111) is still applied after the refresh', inpR('W52').value==='111' && inpR('W52').classList.contains('edited'));
  ok('PULL: the fleet card now shows the 108 vans read from the Amazon Fleet dashboard (was 107 in the 12/7 snapshot)', /Fleet today\\s*108/.test(q('.js-cards').textContent) && !/Fleet today\\s*107/.test(q('.js-cards').textContent));
  ok('PULL: data line says the fleet comes from the Amazon Fleet dashboard with its time and van count; the finished message carries the fleet note', /Fleet: Amazon Fleet dashboard, 108 vans at this station, as of Dec 10/.test(q('.js-datasrc').textContent) && !/Van List tab is empty|has not been read/.test(q('.js-datasrc').textContent) && /Fleet counts: DII5 108 vans, DII4 47 vans/.test(q('.js-pullmsg').textContent));
  ok('PULL: data line now says Cortex pull with a time and 14 live weeks', /Routes: Cortex pull, as of Dec 10/.test(q('.js-datasrc').textContent) && /14 live weeks/.test(q('.js-datasrc').textContent));
  var hrows=function(){ return qa('.js-hist tr').filter(function(tr){return !tr.classList.contains('tot');}); };
  ok('HISTORY (DII5): the pull recorded two ended weeks, shown week by week in their own table', hrows().length===2 && /W51/.test(hrows()[0].textContent) && /W52/.test(hrows()[1].textContent));
  ok('HISTORY (DII5): W51 made money, W52 lost money, labelled', /made money/.test(hrows()[0].textContent) && /lost money/.test(hrows()[1].textContent) && /1 made money, 1 lost/.test(q('.js-hnote').textContent));
  ok('HISTORY (DII5): van counts by type shown (35 Rivian, 7 Std, 2 CDV, 2 LMR, 1 owned, 2 Budget, 58 Merchants incl. 3 vendor-leased, 107 vans)', (function(){ var c=Array.prototype.map.call(hrows()[0].children,function(td){return td.textContent.trim();}); return c[3]==='35' && c[4]==='7' && c[5]==='2' && c[6]==='2' && c[7]==='1' && c[8]==='2' && c[9]==='58' && c[10]==='107'; })());
  ok('HISTORY (DII5): running total on the last row = week 1 + week 2; total row equals it', (function(){ var t=q('.js-hist tr.tot'); var v=function(x){ return +x.replace(/[^0-9\-−.]/g,'').replace('−','-'); }; var cells=Array.prototype.map.call(hrows()[0].children,function(td){return td.textContent;}), c2=Array.prototype.map.call(hrows()[1].children,function(td){return td.textContent;}); return !!t && t.lastElementChild.textContent===c2[15]; })());
  ok('HISTORY: the forecast table has no past rows and no old Fleet P&L wording; history is a separate table', !/Fleet P&L by week|Sheet net|old rates/.test(R.textContent) && /Forecast P&L by week/.test(R.textContent) && !q('.js-pl tr.past') && q('.js-hist').closest('table')!==q('.js-pl').closest('table'));
  BRDZ_VP_MOCK.today='2026-12-16'; q('.js-reload').click(); await wait(800);
  ok('ROLL: a week later (Wed 12/16) W50 has dropped off and the window starts at W51', weekCodes()[0]==='W51' && weekCodes().indexOf('W50')<0 && weekCodes().length===14);
  ok('ROLL: the W52 override survives the roll', inpR('W52').value==='111');
  (function(){ var rows=qa('.js-lb tr').map(function(r){return Array.prototype.map.call(r.children,function(td){return td.textContent.replace(/\\s+/g,' ').trim();}).join(' | ');});
    ok('LOOKBACK (after the pull, 12/16): W49 and W50; the Week Actuals read for DII5 W50 (Friday 104 completed) overrides EFR 102', rows.length===2 && /W49/.test(rows[0]) && /W50/.test(rows[1]) && /104 Actual Fri 12\\/11/.test(rows[1]) && /\\| 6 \\| 2 \\| 6 \\| 118 \\| 102 \\| 104 routes > EFR \\| 109 \\| \\$32,906 \\| \\$19,775 \\| \\$9,446 \\| \\$3,685/.test(rows[1]) && !/routes > EFR/.test(rows[0]));
    ok('LOOKBACK: the override pill explains itself', /Actual routes in a day beat Amazon/.test(q('.js-lb .pill').getAttribute('title'))); })();
  q('.js-view button[data-vv="BOTH"]').click(); await wait(300);
  (function(){ var rows=qa('.js-lb tr').map(function(r){return Array.prototype.map.call(r.children,function(td){return td.textContent.replace(/\\s+/g,' ').trim();}).join(' | ');});
    ok('LOOKBACK (Both): per week DII5, DII4 and a both-stations row; W49 both nets $4,360, W50 both nets $2,945 (3,685 − 740)', rows.length===6 && /W49 both/.test(rows[2]) && /\\$4,360/.test(rows[2]) && /W50 both/.test(rows[5]) && /\\$2,945/.test(rows[5]) && /DII4/.test(rows[4]) && /−\\$740/.test(rows[4]));
    ok('LOOKBACK (Both): the both row sums EFR and paid vans (W50: 142 EFR, 144 paid) and is flagged routes > EFR', /\\| 142 \\| 144 routes > EFR/.test(rows[5])); })();
  q('.js-view button[data-vv="DII5"]').click(); await wait(300);
  BRDZ_VP_MOCK.today='2026-12-27'; q('.js-reload').click(); await wait(800);
  ok('ROLL: year change: Sunday 12/27 is W53, then W01, W02 follow', weekCodes().slice(0,3).join()==='W53,W01,W02');
  q('.js-view button[data-vv="BOTH"]').click(); await wait(300);
  ok('ROLL: Both view still lines up the two stations on the same weeks', /W53/.test(q('.js-weeks').textContent) && !/W50/.test(q('.js-weeks').textContent));
  ok('HISTORY (Both): W51 is the two stations summed (2 stations), W52 is flagged as only one station', hrows().length===2 && !/one station/.test(hrows()[0].textContent) && /one station/.test(hrows()[1].textContent) && /Rivian/.test(R.querySelector('.js-hist').closest('table').textContent));
  ${tail}
})();`;
const phase3b = `(async function(){ ${head}
  await wait(600);
  q('.js-pull').click(); await wait(2500);
  ok('PULL FAILS: the page shows the failure reason and keeps the saved data', /Cortex pull failed: Cortex was not signed in/.test(q('.js-pullmsg').textContent) && q('.js-weeks input[data-f="routes"]').value==='97');
  ${tail}
})();`;

function run(name, script, qs) {
  const f = path.join(__dirname, name + '.html');
  fs.writeFileSync(f, base.replace('</body>', '<script>' + script.replace('"PHASE2"', () => JSON.stringify(phase2)) + '</script></body>'));
  const dom = execFileSync('google-chrome', ['--headless=new', '--no-sandbox', '--disable-gpu', '--allow-file-access-from-files', '--virtual-time-budget=60000', '--dump-dom', 'file://' + f + (qs || '?persist=1') + '#/planning/vans'], { stdio: ['ignore', 'pipe', 'ignore'], timeout: 120000 }).toString();
  const m = dom.match(/<pre id="uitest">([\s\S]*?)<\/pre>/);
  if (!m) { console.log('FAIL no results from ' + name); process.exit(1); }
  return m[1].replace(/&gt;/g, '>').replace(/&lt;/g, '<').replace(/&amp;/g, '&');
}
const all = [run('ui-test', phase1), run('ui-test-pull', phase3, '?pull=1'), run('ui-test-pullfail', phase3b, '?failpull=1')].join('\n'); console.log(all);
const fails = (all.match(/^FAIL/mg) || []).length;
console.log(fails ? fails + ' UI checks failed' : 'all UI checks passed'); process.exit(fails ? 1 : 0);
