// Builds test/ui-next.html: the NEXT block (with a dummy URL/key) + a mock API backed by the real v5 server functions
// and the 12/10 data snapshot, plus a scripted scenario. Run with headless Chrome (see run-tests.NEXT.sh).
// Also builds ui-next-statefail.html (saved list unreadable) and ui-next-deeplink.html (?driver=<ID> link from an Asana task).
const fs = require('fs'), path = require('path');
const dir = path.join(__dirname, '..');
const gs = fs.readFileSync(path.join(dir, 'next/DriverTool.NEXT.gs'), 'utf8');
const M = (() => { const m = { exports: {} }; new Function('module', gs)(m); return m.exports; })();
const tabs = require('./fixtures/load.js')();
const data = M.dtCompute(tabs, { now: new Date() });
const saved = JSON.parse(JSON.stringify(require('./fixtures/state-2026-12-10.json')));
const iso = d => d.getFullYear() + '-' + ('0' + (d.getMonth() + 1)).slice(-2) + '-' + ('0' + d.getDate()).slice(-2);
const day = n => iso(new Date(Date.now() + n * 864e5));
saved.rows.A12BZT7DNCF3YE.due_on = day(0);     // due today  → red
saved.rows.A3RXDLH9NY1EG0.due_on = day(-3);    // overdue    → red
saved.rows.A8S4NXG3EWKQ9.due_on = day(1);      // due tomorrow → yellow
saved.rows.A14KX9OQJTRMQA.due_on = day(2);     // in 2 days  → no colour (the "within 2 days" rule was dropped)
saved.rows.A358JGUYY4NY64.due_on = day(5);     // in 5 days  → not red
saved.rows.GONE0000000001 = { owner: 'Sam', driver: 'Left Driver', station: 'DII5', due_on: day(-1) };   // not in the data any more
const hist = M.dtBackfill(tabs).concat(M.dtHistoryRowsForWeek(data, saved));
M.dtAttachHistory(data, hist);
const doneAt = new Date(Date.now() - 2 * 864e5).toISOString();
const asana = M.dtAsanaShape(require('./fixtures/asana-tasks-2026-12-10.json').concat([
  { gid: '5550000000001', name: 'Ride-along with Ashley Dill', assignee: { name: 'Drew Myers' }, due_on: day(1), completed: false, permalink_url: 'https://app.asana.com/x' },
  { gid: '5550000000003', name: 'Ashley Dill – Severity 2 (Efficiency) – Review', assignee: { name: 'Drew Myers' }, due_on: day(3), completed: false, permalink_url: 'https://app.asana.com/z' },
  { gid: '5550000000002', name: 'Follow up with Christian Pena', assignee: { name: 'Sam' }, due_on: '', completed: true, completed_at: doneAt, permalink_url: 'https://app.asana.com/y' }
]), tabs.drivers, { '5550000000003': 'A1AT7ZZOTF8J5D' }, 'p');
const asanaPrivate = M.dtAsanaPrivate_(asana, { '5550000000003': 'A1AT7ZZOTF8J5D' });
const block = fs.readFileSync(path.join(dir, 'next/drivers-block.template.html'), 'utf8').replace('__DP_URL__', 'https://example.invalid/exec').replace('__DP_KEY__', 'dummy-key');
const html = `<!doctype html><html><head><meta charset="utf-8"><title>ui-next</title></head><body>
<div id="brdz-dash" data-station="DII5"><div class="bd-body">main block body</div></div>
<script>${gs.replace(/<\/script/g, '<\\/script')}</script>
<script>
window.__log = []; window.__fails = 0;
window.BRDZ_DP_TEST = {};
var DATA = ${JSON.stringify(data)}, STATE = ${JSON.stringify(saved)}, ASANA = ${JSON.stringify(asanaPrivate)};
window.__stateFails = false; window.__posts = [];
window.BRDZ_DP_MOCK = {
  get: function (a) { return new Promise(function (res, rej) { setTimeout(function () {
    if (a === 'drivers') return res(JSON.parse(JSON.stringify(DATA)));
    if (a === 'driversState') return window.__stateFails ? rej(new Error('Service unavailable')) : res(JSON.parse(JSON.stringify(STATE)));
    if (a === 'driversAsanaTasks') return res(JSON.parse(JSON.stringify(ASANA)));
    rej(new Error('?')); }, 40); }); },
  post: function (b) { window.__posts.push(JSON.parse(JSON.stringify(b))); return new Promise(function (res) { setTimeout(function () {
    if (b.type === 'driversState') { STATE = b.ops ? dtApplyOps(STATE, b.ops, b.by, new Date().toISOString()) : dtMergeLegacy(STATE, b.data); return res({ ok: true, data: JSON.parse(JSON.stringify(STATE)) }); }
    if (b.type === 'driversAsana') { window.__asanaSent = b.rows; return res({ ok: true, results: b.rows.map(function (r) { return { driverId: r.driverId, ok: true, url: 'https://app.asana.com/t', gid: '1' }; }) }); }
    res({ ok: true, results: [] }); }, 80); }); }
};
location.hash = window.__startHash || '#/planning/drivers';
</script>
${block}
<pre id="out"></pre>
<script>
function ck(n, c) { window.__log.push((c ? 'PASS ' : 'FAIL ') + n); if (!c) window.__fails++; }
function wait(ms) { return new Promise(function (r) { setTimeout(r, ms); }); }
function q(s) { return document.querySelector('#dp-root ' + s); }
function row(id) { return document.querySelector('#dp-root tr[data-id="' + id + '"]'); }
function crow(id) { return document.querySelector('#dp-root tr[data-closed-id="' + id + '"]'); }
function fire(el, v) { if (v !== undefined) el.value = v; el.dispatchEvent(new Event('change', { bubbles: true })); }
function opsSince(n) { var o = []; window.__posts.slice(n).forEach(function (p) { (p.ops || []).forEach(function (x) { o.push(x); }); }); return o; }
function visibleWording() { var c = document.getElementById('dp-root').cloneNode(true); c.querySelectorAll('.atasks, .js-people-wrap, script').forEach(function (e) { e.remove(); });
  var t = c.textContent; c.querySelectorAll('[title],[placeholder]').forEach(function (e) { t += ' ' + (e.getAttribute('title') || '') + ' ' + (e.getAttribute('placeholder') || ''); }); return t; }
(async function () {
  await wait(400);
  var H = window.BRDZ_DP_TEST.hooks;
  var txt = visibleWording();
  var S = function () { return H.state().rows; };
  var D = function (id) { return DATA.drivers.filter(function (d) { return d.driverId === id; })[0]; };
  ck('page rendered: table, cards, Populate button', !!q('.js-rows') && !!q('.js-cards') && !!q('.js-populate') && document.querySelectorAll('#dp-root tbody.js-rows tr[data-id]').length > 0);
  ck('loads the saved list (20 rows + 1 kept row for a driver no longer in the data)', document.querySelectorAll('#dp-root tbody.js-rows tr[data-id]').length === 21);
  ck('a saved row for a driver who left is shown (kept, not deleted) until Populate greys it', !!row('GONE0000000001') && row('GONE0000000001').classList.contains('gone'));
  ck('no pace = 6-week-average explanation anywhere', !/6-week AVERAGE|six-week average|average minutes over plan/i.test(document.getElementById('dp-root').textContent));
  ck('no automatic action recommendations: no "Suggested" column and no action ticked on load (old saved suggestions are ignored)', !/suggested/i.test(txt) && document.querySelectorAll('#dp-root input.js-choice:checked').length === 0 && document.querySelectorAll('#dp-root input.js-choice').length > 0);
  ck('severity cards: 3 / 2 / 1 for DII5', /Severity 3/.test(q('.js-cards').textContent) && q('.js-cards').querySelectorAll('.sev').length === 3);
  ck('DII5 cards are filter buttons; severity cards count the rows on the list', q('.js-cards').querySelectorAll('button.js-card').length === 7 && /Severity 2/.test(q('.js-cards').textContent));

  /* due dates */
  ck('due today → red due cell', row('A12BZT7DNCF3YE').querySelector('td.due-hot') && /Due today/.test(row('A12BZT7DNCF3YE').textContent));
  ck('overdue → red due cell', !!row('A3RXDLH9NY1EG0').querySelector('td.due-hot') && /Overdue 3 days/.test(row('A3RXDLH9NY1EG0').textContent));
  ck('due tomorrow → yellow due cell ("Due tomorrow"), not red', !!row('A8S4NXG3EWKQ9').querySelector('td.due-soon') && !row('A8S4NXG3EWKQ9').querySelector('td.due-hot') && /Due tomorrow/.test(row('A8S4NXG3EWKQ9').textContent));
  ck('due in 2 days → no colour (within-2-days rule dropped)', !row('A14KX9OQJTRMQA').querySelector('td.due-hot, td.due-soon') && !/Due in/.test(row('A14KX9OQJTRMQA').textContent));
  ck('due in 5 days → no colour', !row('A358JGUYY4NY64').querySelector('td.due-hot, td.due-soon'));
  ck('row for a driver who left, with an overdue date, still shows red', !!row('GONE0000000001').querySelector('td.due-hot'));
  ck('cards: "Overdue or due today" = 3 and "Due tomorrow" = 1', /Overdue or due today\\s*3/.test(q('.js-cards').innerText.replace(/\\n/g, ' ')) && /Due tomorrow\\s*1/.test(q('.js-cards').innerText.replace(/\\n/g, ' ')) && !/within 2 days/i.test(q('.js-cards').textContent));
  ck('help text explains red = overdue/today, yellow = tomorrow', /red = overdue or due today/.test(q('.js-rules').textContent) && /yellow = due tomorrow/.test(q('.js-rules').textContent));
  var dd = function (n) { var t = H.todayIso(); return new Date(Date.parse(t + 'T12:00:00Z') + n * 864e5).toISOString().slice(0, 10); };
  ck('dueInfo: overdue → red, today → red, tomorrow → yellow, +2 → none, +5 → none, done task → none, empty → none',
    H.dueInfo(dd(-1)).level === 'red' && H.dueInfo(dd(0)).level === 'red' && H.dueInfo(dd(1)).level === 'yellow' && H.dueInfo(dd(2)) === null && H.dueInfo(dd(5)) === null && H.dueInfo(dd(0), true) === null && H.dueInfo('') === null);
  ck('"today" is the America/Detroit calendar date', H.todayIso() === new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Detroit' }).format(new Date()));
  ck('a UTC timestamp late in the evening maps to the Detroit date (12/10 01:30 UTC = 12/9 in Detroit)', H.localDay('2026-12-10T01:30:00.000Z') === '2026-12-09');

  /* one button: Populate */
  ck('one "Populate" button; no Update list or Refresh data button', !!q('.js-populate') && /Populate/.test(q('.js-populate').textContent) && !q('.js-update') && !q('.js-refresh'));
  ck('helper text beside the button', /Pulls the latest scorecard, adds newly flagged drivers and greys out ones who no longer qualify\\. Never removes anyone: use Remove on a row for that\\./.test(document.getElementById('dp-populate-help').textContent) && !!(q('.js-populate').nextElementSibling && q('.js-populate').nextElementSibling.id === 'dp-populate-help'));
  ck('no "Update list" / "Refresh data" / "Not a problem" wording left on the page', !/update list|refresh data|not a problem/i.test(txt));
  ck('page load does not add or grey drivers by itself (still the 20 saved + 1 kept row, nothing posted)', document.querySelectorAll('#dp-root tbody.js-rows tr[data-id]').length === 21 && window.__posts.length === 0);
  ck('every row has a Remove button and no Close button (Close removed in round 4b)', !!row('A1AT7ZZOTF8J5D').querySelector('.js-remove') && document.querySelectorAll('#dp-root .js-close, #dp-root .js-aclose, #dp-root .js-reopen').length === 0 && !q('.js-ok'));
  ck('first column header is "Remove"', /^Remove$/.test(document.querySelector('#dp-root thead th').textContent.replace(/\s+/g, ' ').trim()));
  ck('no Closed section and no Closed card', !q('.js-closed-wrap') && !q('.js-closed') && !document.querySelector('#dp-root button.js-card[data-filter="closed"]'));
  ck('the word "Close" appears nowhere in the tool wording', !/\bclose|closed|closing/i.test(document.getElementById('dp-root').textContent), (document.getElementById('dp-root').textContent.match(/.{0,40}\bclos\w*.{0,40}/i) || [''])[0]);

  /* days on list */
  var ol = function (id) { var e = row(id) && row(id).querySelector('.onlist'); return e ? e.textContent : null; };
  var daysSince = function (iso) { return Math.round((Date.parse(H.todayIso() + 'T12:00:00Z') - Date.parse(iso + 'T12:00:00Z')) / 864e5); };
  ck('"On list N days" on active rows: 5-week stretch from 11/1 (John Vega), 1-week stretch from 11/29 (Ashley Dill)',
    ol('A3C8GW0YZ2NENS') === 'On list ' + daysSince('2026-11-01') + ' days' && ol('A1AT7ZZOTF8J5D') === 'On list ' + daysSince('2026-11-29') + ' days');
  ck('driver who came back after a break counts from the new stretch (Anthony Williamson, 11/22)', ol('AE1S1LZ2D4PFA') === 'On list ' + daysSince('2026-11-22') + ' days' && H.onListInfo('AE1S1LZ2D4PFA').start === '2026-11-22');
  ck('driver still on the list but no longer at severity 1–3 keeps the counter until Populate greys them (Brian Cruz)', /^On list \\d+ days$/.test(ol('A2I8KQJU6PBYK4') || ''));
  ck('row for a driver who left has no live counter', !row('GONE0000000001').querySelector('.onlist'));
  ck('days-on-list tooltip gives the start date and stretch length', /On the list since 11\\/1 · current stretch 5 wk/.test(row('A3C8GW0YZ2NENS').querySelector('.onlist').title));
  ck('history shown under the driver name', /On the list \\d+ time/.test(row('A1AT7ZZOTF8J5D').textContent));
  ck('only tasks this tool created are listed under a driver; a private task that names the driver is not shown', !/Ride-along with Ashley Dill/.test(row('A1AT7ZZOTF8J5D').textContent) && /Ashley Dill – Severity 2/.test(row('A1AT7ZZOTF8J5D').textContent));
  ck('the bottom "Cliff Assigned Tasks · by person" panel is completely gone', !q('.js-people-wrap') && !q('.js-people') && document.querySelectorAll('#dp-root .person').length === 0 && !/by person/i.test(document.getElementById('dp-root').textContent));

  /* S&Q fallback, station, trends */
  var ash = row('A1AT7ZZOTF8J5D');
  ck('no 9mo rating → the S&Q average is shown as a percentage (never "pending")', /S&Q \\d+\\.\\d%/.test(ash.textContent) && !/pending/i.test(document.getElementById('dp-root').textContent));
  ck('S&Q pill uses the scorecard tier colour (Ashley Dill 96.8% → blue)', !!ash.querySelector('.pill.t-blue') && /S&Q 96\\.8%/.test(ash.textContent));
  var sqRows = DATA.drivers.filter(function (d) { return d.nineBasis === 'sq' && row(d.driverId); });
  ck('every visible driver without a 9mo rating shows S&Q % in the tier colour', sqRows.length > 0 && sqRows.every(function (d) { var p = row(d.driverId).querySelectorAll('td')[4].querySelector('.pill'); return p && p.classList.contains('t-' + d.sqTier) && /S&Q/.test(p.textContent); }));
  ck('rules explain S&Q cutoffs Blue 94 / Green 90 / Yellow 80', /Blue 94\\+, Green 90\\+, Yellow 80\\+, Red under 80/.test(q('.js-rules').textContent));
  ck('trend arrows are drawn on rows, with a legend', document.querySelectorAll('#dp-root tbody.js-rows .tr').length > 5 && /better/.test(q('.dp-legend').textContent) && /worse/.test(q('.dp-legend').textContent));
  var arrowOk = DATA.drivers.filter(function (d) { return row(d.driverId) && d.trend && d.trend.eff.dir; }).every(function (d) {
    var td = row(d.driverId).querySelectorAll('td')[5], a = td.querySelector('.tr'); return a && a.classList.contains('tr-' + d.trend.eff.dir); });
  ck('efficiency arrow matches the computed direction (lower minutes = better)', arrowOk);
  ck('efficiency adjustment note shown (e.g. days capped / AT ignored)', /Efficiency adjusted/.test(document.getElementById('dp-root').textContent));
  ck('Dakota Mendez row notes the out-of-order correction', /out-of-order route corrected/.test(row('AYL7MFF8FMAEG').textContent));

  /* round 4b: no "Asana task completed – close?" prompt */
  ck('no "Asana task completed … – close?" prompt on any row', !document.querySelector('#dp-root .aclose') && !/close\?/i.test(document.getElementById('dp-root').textContent));

  /* edit, then Populate straight away */
  var before = JSON.stringify(STATE.rows.A1AT7ZZOTF8J5D);
  var nBefore = Object.keys(STATE.rows).length, savedIds = Object.keys(STATE.rows);
  var p0 = window.__posts.length;
  fire(row('A12HVUUJZ72NMN').querySelector('.js-owner'), 'Gerardo');
  q('.js-populate').click(); q('.js-populate').click(); q('.js-populate').click();   // triple click = one Populate
  await wait(1500);
  ck('owner edit made just before Populate survives (server + screen)', STATE.rows.A12HVUUJZ72NMN.owner === 'Gerardo' && row('A12HVUUJZ72NMN').querySelector('.js-owner').value === 'Gerardo');
  fire(row('A12HVUUJZ72NMN').querySelector('.js-note'), 'Talk at staff meeting');
  await wait(900);
  ck('note saved', STATE.rows.A12HVUUJZ72NMN.note === 'Talk at staff meeting');
  ck('Populate adds every DII5 driver at severity 1–3 (except this week\\'s removed ones)', DATA.drivers.filter(function (d) { return d.severity && d.station === 'DII5'; }).every(function (d) { return STATE.rows[d.driverId] || STATE.dismissed[d.driverId] === DATA.window.start; }));
  ck('Populate leaves an existing qualifying row exactly as it was (owner Drew, due 12/16)', JSON.stringify(STATE.rows.A1AT7ZZOTF8J5D) === before);
  ck('Populate sends small per-row changes only (no full-list overwrite)', window.__posts.every(function (p) { return p.type !== 'driversState' || (p.ops && !p.data); }));
  var ops1 = opsSince(p0);
  ck('Populate never removes: no dismiss/remove ops were sent', ops1.every(function (o) { return o.op !== 'dismiss' && o.op !== 'remove' && o.op !== 'close'; }));
  var addOps = {}; ops1.forEach(function (o) { if (o.fields && o.fields.added) addOps[o.id] = (addOps[o.id] || 0) + 1; });
  ck('triple click = one Populate: new drivers were added, each added exactly once', Object.keys(addOps).length > 0 && Object.keys(addOps).every(function (id) { return addOps[id] === 1; }));
  ck('every previously saved row is still on the list after Populate (nothing taken off)', savedIds.every(function (id) { return !!STATE.rows[id]; }));
  var greyedIds = Object.keys(STATE.rows).filter(function (id) { return STATE.rows[id].greyed; });
  var shouldGrey = savedIds.filter(function (id) { var d = D(id); return !STATE.rows[id].manual && (!d || !d.severity); });
  ck('Populate greys out saved drivers who no longer qualify (not severity 1–3, or left the data): ' + shouldGrey.length, shouldGrey.length >= 3 && shouldGrey.every(function (id) { return !!STATE.rows[id].greyed; }) && greyedIds.length === shouldGrey.length, [greyedIds, shouldGrey]);
  ck('greyed rows are shown greyed, with the reason, and stay on the list', shouldGrey.every(function (id) { return row(id) && row(id).classList.contains('greyed') && /Greyed out/.test(row(id).textContent); }));
  ck('greyed rows have no "On list" counter', shouldGrey.every(function (id) { return !row(id).querySelector('.onlist'); }));
  ck('grey reason: "No longer severity 1–3" / "Not in the data this week"', /No longer severity 1–3/.test(row('A2I8KQJU6PBYK4').textContent) && /Not in the data this week/.test(row('GONE0000000001').textContent));
  ck('cards count the greyed rows', new RegExp('Greyed out\\\\s*' + greyedIds.length).test(q('.js-cards').innerText.replace(/\\n/g, ' ')));
  var addedIds = Object.keys(STATE.rows).filter(function (id) { return savedIds.indexOf(id) < 0; });
  ck('newly added rows show "On list today" or a small day count', addedIds.length > 0 && addedIds.filter(function (id) { return row(id); }).every(function (id) { return /^On list (today|\\d+ days?)$/.test(ol(id) || ''); }));
  var n1 = Object.keys(STATE.rows).length;
  q('.js-populate').click(); await wait(1300);
  ck('Populate again: nothing lost, nothing duplicated, same rows greyed', Object.keys(STATE.rows).length === n1 && Object.keys(STATE.rows).filter(function (id) { return STATE.rows[id].greyed; }).length === greyedIds.length);
  ck('status line reports Populate', /Populated/.test(q('.js-status').textContent));
  ck('Populate re-enabled after finishing', !q('.js-populate').disabled && /Populate/.test(q('.js-populate').textContent));

  /* greyed driver qualifies again → active again (new stay) */
  var gid = 'A2I8KQJU6PBYK4';
  D(gid).severity = 2; D(gid).sortKey = 2000;
  var p2 = window.__posts.length;
  q('.js-populate').click(); await wait(1300);
  ck('greyed driver who qualifies again becomes active again', !STATE.rows[gid].greyed && row(gid) && !row(gid).classList.contains('greyed'));
  ck('reactivation is sent as an ungrey op with the data week (history: new stay)', opsSince(p2).some(function (o) { return o.op === 'ungrey' && o.id === gid && o.week === DATA.window.lastWeek; }));
  ck('reactivated driver counts from today (new stay)', /^On list today$/.test(ol(gid) || ''));

  /* Remove + undo */
  var remId = 'A1AT7ZZOTF8J5D';
  row(remId).querySelector('.js-remove').click(); await wait(900);
  ck('Remove takes the driver off the list (this data week)', !row(remId) && !STATE.rows[remId] && STATE.dismissed[remId] === DATA.window.start);
  document.querySelector('#dp-root .dp-toast button').click(); await wait(900);
  ck('Undo restores the removed row with its owner and due date', STATE.rows[remId] && STATE.rows[remId].owner === 'Drew' && STATE.rows[remId].due_on === '2026-12-16' && !!row(remId));
  row(remId).querySelector('.js-remove').click(); await wait(900);
  q('.js-populate').click(); await wait(1300);
  ck('a driver removed by hand is not re-added by Populate in the same data week', !STATE.rows[remId]);
  ck('Populate still removed nobody else', savedIds.filter(function (id) { return id !== remId; }).every(function (id) { return !!STATE.rows[id]; }));

  /* round 4b: Remove works on a row already sent to Asana, with Undo */
  var sid = addedIds.filter(function (id) { return row(id) && !STATE.rows[id].greyed && !STATE.rows[id].sentUrl; })[0];
  if (!STATE.rows[sid].owner) { fire(row(sid).querySelector('.js-owner'), 'Drew'); await wait(900); }
  window.confirm = function () { return true; };
  q('.js-send').click(); await wait(1200);
  ck('a row is sent to Asana (shows Sent ✓)', !!STATE.rows[sid] && !!STATE.rows[sid].sentUrl && /Sent/.test(row(sid).textContent), sid);
  var sb = row(sid).querySelector('.js-remove');
  ck('Remove is enabled on the sent row', !!sb && !sb.disabled);
  var sentUrlBefore = STATE.rows[sid].sentUrl;
  sb.click(); await wait(900);
  ck('Remove takes the sent driver off the list (this data week)', !row(sid) && !STATE.rows[sid] && STATE.dismissed[sid] === DATA.window.start);
  ck('Remove offers Undo', !!document.querySelector('#dp-root .dp-toast button') && /Undo/i.test(document.querySelector('#dp-root .dp-toast').textContent));
  document.querySelector('#dp-root .dp-toast button').click(); await wait(900);
  ck('Undo restores the sent row with its Asana link', !!STATE.rows[sid] && STATE.rows[sid].sentUrl === sentUrlBefore && !!row(sid) && /Sent/.test(row(sid).textContent));
  row(sid).querySelector('.js-remove').click(); await wait(900);
  q('.js-populate').click(); await wait(1300);
  ck('a sent driver removed by hand is not re-added by Populate in the same data week', !STATE.rows[sid]);

  /* manual add is never greyed */
  var man = DATA.drivers.filter(function (d) { return d.station === 'DII5' && !d.severity && !STATE.rows[d.driverId]; })[0];
  fire(q('.js-add'), man.driverId); await wait(900);
  ck('manual add puts the driver on the list', !!STATE.rows[man.driverId] && STATE.rows[man.driverId].manual === true);
  q('.js-populate').click(); await wait(1300);
  ck('Populate never greys a driver added by hand', !!STATE.rows[man.driverId] && !STATE.rows[man.driverId].greyed && !row(man.driverId).classList.contains('greyed'));

  /* Send to Asana carries the red categories for the title */
  var sendId = addedIds.filter(function (id) { return row(id) && !STATE.rows[id].greyed; })[0];
  fire(row(sendId).querySelector('.js-owner'), 'Drew'); await wait(900);
  window.confirm = function () { return true; };
  q('.js-send').click(); await wait(1200);
  ck('Send to Asana posts reds with the row (used in the "<Driver> – <Issue> – <Action>" title)', window.__asanaSent && window.__asanaSent.length >= 1 && window.__asanaSent.every(function (r) { return Array.isArray(r.reds); }));

  /* a new data week: nothing wiped */
  DATA.window = { start: '2026-11-01', end: '2026-12-12', lastWeek: '2026-12-06' };
  var ids1 = Object.keys(STATE.rows);
  q('.js-populate').click(); await wait(1400);
  ck('new data week: no rows wiped (every saved row still there, rows kept)', ids1.every(function (id) { return !!STATE.rows[id]; }));
  ck('new data week: rows still on screen', document.querySelectorAll('#dp-root tbody.js-rows tr[data-id]').length >= 20);
  ck('week number helper: 11/29/2026 = W49, 12/27/2026 = W01', H.wkNo('2026-11-29') === 'W49' && H.wkNo('2026-12-27') === 'W01');
  document.getElementById('out').textContent = window.__log.join('\\n') + '\\nUI ' + (window.__log.length - window.__fails) + ' passed, ' + window.__fails + ' failed';
  document.title = 'done';
})().catch(function (e) { document.getElementById('out').textContent = 'ERROR ' + e.stack; });
</script></body></html>`;
fs.writeFileSync(path.join(__dirname, 'ui-next.html'), html);
const finish = `document.getElementById('out').textContent = window.__log.join('\\n') + '\\nUI ' + (window.__log.length - window.__fails) + ' passed, ' + window.__fails + ' failed';
  document.title = 'done';
})().catch`;
const swap = (h, start, scenario) => h.replace("window.__stateFails = false;", start).replace(/\(async function \(\) \{[\s\S]*?\}\)\(\)\.catch/, scenario + finish);
// second page: saved list unreadable
fs.writeFileSync(path.join(__dirname, 'ui-next-statefail.html'), swap(html, "window.__stateFails = true;", `(async function () {
  await wait(400);
  ck('saved list unreadable → error shown', /could not be read/.test(q('.js-status').textContent));
  ck('error message points to Populate; no Update list / Refresh wording', /Populate/.test(q('.js-status').textContent) && !/update list|refresh/i.test(visibleWording()));
  ck('Populate stays clickable so the read can be retried', q('.js-populate').disabled === false);
  q('.js-populate').click(); q('.js-populate').click(); await wait(900);
  ck('saved list still unreadable → nothing was posted and no driver was added or greyed (no overwrite)', window.__posts.length === 0 && Object.keys(window.BRDZ_DP_TEST.hooks.state().rows).length === 0);
  ck('says Populate did nothing', /Populate did nothing/.test(q('.js-status').textContent));
  window.__stateFails = false;
  q('.js-populate').click(); await wait(1300);
  ck('after the saved list can be read again, Populate loads it and adds the flagged DII5 drivers', window.BRDZ_DP_TEST.hooks.stateOk() && Object.keys(STATE.rows).length > 20 && window.__posts.every(function (p) { return p.ops && !p.data; }));
`));
// third page: deep link from an Asana task
fs.writeFileSync(path.join(__dirname, 'ui-next-deeplink.html'), html.replace("location.hash = window.__startHash || '#/planning/drivers';", "location.hash = '#/planning/drivers?driver=A3C8GW0YZ2NENS';")
  .replace(/\(async function \(\) \{[\s\S]*?\}\)\(\)\.catch/, `(async function () {
  await wait(500);
  ck('deep link #/planning/drivers?driver=<ID> opens the Driver Performance page', !document.getElementById('dp-root').hidden && document.getElementById('dp-root').classList.contains('dp-active'));
  ck('deep link highlights the driver row', !!row('A3C8GW0YZ2NENS') && row('A3C8GW0YZ2NENS').classList.contains('hl'));
  ck('only that row is highlighted', document.querySelectorAll('#dp-root tr.hl').length === 1);
  ck('the list is still loaded normally', document.querySelectorAll('#dp-root tbody.js-rows tr[data-id]').length === 21);
  location.hash = '#/planning'; await wait(200);
  ck('leaving the page hides the Driver Performance view', document.getElementById('dp-root').hidden);
  location.hash = '#/planning/drivers/?driver=A1AT7ZZOTF8J5D'; await wait(300);
  ck('trailing slash + ?driver= also works', !document.getElementById('dp-root').hidden && row('A1AT7ZZOTF8J5D').classList.contains('hl'));
` + finish));
// fourth page: round 4 — filter cards, action choices, Asana privacy
fs.writeFileSync(path.join(__dirname, 'ui-next-round4.html'), html.replace(/\(async function \(\) \{[\s\S]*?\}\)\(\)\.catch/, `(async function () {
  await wait(500);
  var H = window.BRDZ_DP_TEST.hooks;
  var cards = function () { return Array.prototype.slice.call(document.querySelectorAll('#dp-root button.js-card')); };
  var card = function (f) { return document.querySelector('#dp-root button.js-card[data-filter="' + f + '"]'); };
  var cardNum = function (f) { return parseInt(card(f).querySelector('.v').textContent, 10); };
  var shown = function () { return Array.prototype.slice.call(document.querySelectorAll('#dp-root tbody.js-rows tr[data-id]')); };
  var clickCard = async function (f) { card(f).click(); await wait(150); };

  ck('page rendered with 7 clickable filter cards (buttons with aria-pressed)', cards().length === 7 && cards().every(function (c) { return c.tagName === 'BUTTON' && c.hasAttribute('aria-pressed'); }));
  ck('bottom "Cliff Assigned Tasks · by person" panel is gone from the DOM', !q('.js-people-wrap') && !q('.js-people') && !/Cliff Assigned Tasks/i.test(document.getElementById('dp-root').textContent));
  var all0 = shown().length;
  ck('no filter at start: "All on list" pressed, every row shown, card count = rows shown (' + all0 + ')', card('all').getAttribute('aria-pressed') === 'true' && cardNum('all') === all0 && all0 === 21);

  // severity cards BEFORE populate: the saved list (some saved drivers no longer qualify)
  var cardNums = {}; cards().forEach(function (c) { cardNums[c.getAttribute('data-filter')] = parseInt(c.querySelector('.v').textContent, 10); });
  await clickCard('sev2');
  ck('Severity 2: only severity-2 rows, count on the card = rows shown (' + cardNums.sev2 + ')', shown().length === cardNums.sev2 && shown().length > 0 && shown().every(function (tr) { var sv = tr.querySelector('.sev'); return sv && sv.classList.contains('sev-2'); }));
  ck('Severity 2 card is marked active (aria-pressed), others not', card('sev2').getAttribute('aria-pressed') === 'true' && card('all').getAttribute('aria-pressed') === 'false' && card('sev2').classList.contains('active'));
  ck('filter bar says what is shown and offers Show all', !q('.js-filterbar').hidden && /Severity 2/.test(q('.js-filterbar').textContent) && !!q('.js-showall'));
  await clickCard('sev1');
  ck('Severity 1: only severity-1 rows, count = rows shown (' + cardNums.sev1 + ')', shown().length === cardNums.sev1 && shown().every(function (tr) { var sv = tr.querySelector('.sev'); return sv && sv.classList.contains('sev-1'); }));
  var emptyKey = ['grey', 'duesoon', 'duehot', 'sev3', 'sev1', 'sev2'].filter(function (k) { return cardNums[k] === 0; })[0];
  ck('some filter card has no rows (round 5: Severity 3 now has rows): ' + emptyKey, !!emptyKey);
  await clickCard(emptyKey);
  ck('a filter with no matching rows: empty-filter message with a Show all button', shown().length === 0 && !!q('.js-filter-empty') && /No drivers on the list match/.test(q('.js-filter-empty').textContent) && !!q('.js-filter-empty .js-showall'));
  q('.js-filter-empty .js-showall').click(); await wait(150);
  ck('"Show all" brings every row back', shown().length === all0 && card('all').getAttribute('aria-pressed') === 'true');

  // Populate, then check every card again
  q('.js-populate').click(); await wait(1500);
  var allN = shown().length;
  ck('after Populate, "All on list" = rows shown (' + allN + ')', cardNum('all') === allN && allN > 21);
  var keys = ['sev3', 'sev2', 'sev1', 'duehot', 'duesoon', 'grey'];
  for (var i = 0; i < keys.length; i++) {
    var k = keys[i], n = cardNum(k);
    await clickCard(k);
    var rows = shown();
    var ok = rows.length === n;
    if (k.indexOf('sev') === 0) ok = ok && rows.every(function (tr) { var sv = tr.querySelector('.sev'); return sv && sv.classList.contains(k.replace('sev', 'sev-')); });
    if (k === 'duehot') ok = ok && rows.every(function (tr) { return !!tr.querySelector('td.due-hot'); });
    if (k === 'duesoon') ok = ok && rows.every(function (tr) { return !!tr.querySelector('td.due-soon'); });
    if (k === 'grey') ok = ok && rows.every(function (tr) { return tr.classList.contains('greyed') || tr.classList.contains('gone'); });
    ck('card "' + card(k).querySelector('.k').textContent + '" (' + n + '): shows exactly the matching rows (' + rows.length + ')', ok && (n > 0 || !!q('.js-filter-empty')));
  }
  ck('severity cards add up to the qualifying rows on the list (greyed rows are not severity 1–3)', cardNum('sev1') + cardNum('sev2') + cardNum('sev3') <= allN);
  // round 4b: no Close / Closed anywhere
  await clickCard('all');
  ck('7 clickable filter cards, no Closed card', cards().length === 7 && !card('closed') && cards().map(function (c) { return c.getAttribute('data-filter'); }).join(',') === 'all,sev3,sev2,sev1,duehot,duesoon,grey');
  ck('no Close button, Close form, Closed section or Asana "close?" prompt in the DOM', !document.querySelector('#dp-root .js-close, #dp-root .js-close-ok, #dp-root tr[data-closing], #dp-root .js-closed-wrap, #dp-root .js-aclose, #dp-root .js-reopen'));
  ck('every row has an enabled Remove button', shown().every(function (tr) { var b = tr.querySelector('.js-remove'); return b && !b.disabled; }));
  await clickCard('sev2');
  await clickCard('sev2');
  ck('clicking the active card again clears the filter (all rows shown)', shown().length === cardNum('all') && card('all').getAttribute('aria-pressed') === 'true');
  await clickCard('sev2'); await clickCard('all');
  ck('"All on list" clears an active filter', shown().length === cardNum('all'));

  // actions
  var aid = 'A1AT7ZZOTF8J5D';
  var boxes = function (id) { return Array.prototype.slice.call(row(id).querySelectorAll('input.js-choice')); };
  ck('Actions column: 5 choices per row, in the earlier order (Monitor, Coach, Downgrade, Required Improvement Plan, Termination Review)', boxes(aid).length === 5 && boxes(aid).map(function (b) { return b.value; }).join('|') === 'Monitor|Coach|Downgrade|Required Improvement Plan|Termination Review');
  ck('no action is pre-selected anywhere (old saved suggestions ignored)', document.querySelectorAll('#dp-root input.js-choice:checked').length === 0 && STATE.rows[aid].actionsSet !== true);
  ck('Actions column header present, Note column kept', /Actions/.test(document.querySelector('#dp-root thead').textContent) && /Note/.test(document.querySelector('#dp-root thead').textContent));
  var n0 = window.__posts.length;
  boxes(aid).filter(function (b) { return b.value === 'Downgrade'; })[0].click(); await wait(900);
  Array.prototype.filter.call(row(aid).querySelectorAll('input.js-choice'), function (b) { return b.value === 'Required Improvement Plan'; })[0].click(); await wait(900);
  ck('action picks are saved as per-row upsert ops (actions + actionsSet)', opsSince(n0).filter(function (o) { return o.op === 'upsert' && o.id === aid && o.fields && o.fields.actionsSet === true && Array.isArray(o.fields.actions); }).length === 2, opsSince(n0));
  ck('two actions picked are saved via per-row ops, in severity order', JSON.stringify(STATE.rows[aid].actions) === '["Required Improvement Plan","Downgrade"]' && STATE.rows[aid].actionsSet === true, STATE.rows[aid].actions);
  ck('picked actions are shown ticked and highlighted', Array.prototype.filter.call(row(aid).querySelectorAll('input.js-choice'), function (b) { return b.checked; }).length === 2 && row(aid).querySelectorAll('.choices label.on').length === 2);
  ck('other rows still have nothing ticked', Object.keys(STATE.rows).filter(function (id) { return id !== aid && STATE.rows[id].actionsSet === true; }).length === 0);
  // send to Asana
  if (!STATE.rows[aid].owner) { fire(row(aid).querySelector('.js-owner'), 'Drew'); await wait(900); }
  window.confirm = function () { return true; };
  q('.js-send').click(); await wait(1300);
  var sentRow = (window.__asanaSent || []).filter(function (r) { return r.driverId === aid; })[0];
  ck('Send to Asana includes the chosen actions', sentRow && JSON.stringify(sentRow.actions) === '["Required Improvement Plan","Downgrade"]', sentRow);
  ck('Send to Asana still works for rows with no action picked (actions = [])', (window.__asanaSent || []).some(function (r) { return r.driverId !== aid && Array.isArray(r.actions) && r.actions.length === 0; }));
  ck('sent row: action checkboxes are disabled like Owner/Due/Note', row(aid) && Array.prototype.every.call(row(aid).querySelectorAll('input.js-choice'), function (b) { return b.disabled; }));
` + finish));
console.log('built');
