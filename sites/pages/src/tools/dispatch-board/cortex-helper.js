/* BRDZ Roster helper for Cortex > Edit Route Assignments (Daily Dispatch page).
   Runs as a bookmarklet in the dispatcher's own signed-in Chrome tab (Clifford, Dec 17 2026).
   Reads the roster the Ops Center board copied ("Approve & copy for Cortex"), then fills each
   "Select DA" (and "Select vehicle") box row by row, coloring rows green (done), amber (driver set,
   van not) or red (skipped). It NEVER presses "Save changes": the dispatcher reviews and saves.
   Page structure: /mnt/project-files/dispatch-board/cortex-era/structure.md (captured read-only). */
(async function () {
  window.addEventListener('unhandledrejection', function (e) { var st = document.getElementById('brdz-status'); if (st && window.__brdzRosterRunning) { st.textContent = 'Stopped by an error: ' + (e.reason && e.reason.message || e.reason) + '. Nothing was saved.'; window.__brdzRosterRunning = false; } }, { once: true });
  if (window.__brdzRosterRunning) { alert('BRDZ Roster is already running in this tab.'); return; }
  window.__brdzRosterRunning = true;
  var stop = false;
  var sleep = function (ms) { return new Promise(function (r) { setTimeout(r, ms); }); };
  var SUFFIX = /^(jr|sr|ii|iii|iv|v)$/;
  var NICK = { tony: 'anthony', toney: 'anthony', bill: 'william', will: 'william', bob: 'robert', rob: 'robert', mike: 'michael', jim: 'james', joe: 'joseph', chris: 'christopher', matt: 'matthew', nick: 'nicholas', alex: 'alexander', dan: 'daniel', dave: 'david', tom: 'thomas', steve: 'steven', kate: 'katherine', liz: 'elizabeth', jen: 'jennifer', sam: 'samuel', ben: 'benjamin', tj: 'terrell' };
  var norm = function (s) { return String(s || '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim(); };
  var setNative = function (input, v) { Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(input, v); input.dispatchEvent(new Event('input', { bubbles: true })); };
  var press = function (el) { ['pointerdown', 'mousedown', 'pointerup', 'mouseup'].forEach(function (t) { el.dispatchEvent(new MouseEvent(t, { bubbles: true, cancelable: true, view: window })); }); el.click(); };
  var waitFor = async function (fn, ms) { var t = Date.now(); while (Date.now() - t < (ms || 3000)) { var v = fn(); if (v) return v; await sleep(80); } return null; };

  /* ---------- panel ---------- */
  var panel = document.createElement('div');
  panel.id = 'brdz-roster-panel';
  panel.style.cssText = 'position:fixed;right:16px;bottom:16px;z-index:2147483647;width:340px;max-height:60vh;overflow:auto;background:#fff;border:2px solid #b91c1c;border-radius:12px;box-shadow:0 8px 30px rgba(0,0,0,.25);font:13px/1.35 system-ui,sans-serif;color:#111;padding:10px';
  panel.innerHTML = '<div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:6px"><b style="color:#b91c1c">BRDZ Roster</b><span><button id="brdz-stop" style="margin-right:4px">Stop</button><button id="brdz-close">Close</button></span></div><div id="brdz-status">Starting…</div><ol id="brdz-log" style="margin:6px 0 0 18px;padding:0"></ol>';
  document.body.appendChild(panel);
  var $ = function (id) { return panel.querySelector('#' + id); };
  $('brdz-stop').onclick = function () { stop = true; status('Stopping after this row…'); };
  $('brdz-close').onclick = function () { stop = true; panel.remove(); window.__brdzRosterRunning = false; };
  function status(t) { $('brdz-status').textContent = t; }
  function log(t, color) { var li = document.createElement('li'); li.textContent = t; if (color) li.style.color = color; $('brdz-log').appendChild(li); li.scrollIntoView({ block: 'nearest' }); }
  function finish(t) { status(t); $('brdz-stop').disabled = true; window.__brdzRosterRunning = false; }
  var COLORS = { ok: '#dcfce7', warn: '#fef3c7', bad: '#fee2e2' };
  function mark(tr, kind, why) { if (!tr) return; tr.style.background = COLORS[kind]; tr.querySelectorAll('td').forEach(function (td) { td.style.background = COLORS[kind]; }); tr.title = 'BRDZ: ' + why; }

  /* ---------- roster from the board ---------- */
  var payload = window.__BRDZ_PAYLOAD || null;
  if (!payload) {
    var txt = '';
    try { txt = await navigator.clipboard.readText(); } catch (e) { /* permission denied: ask */ }
    if (!/brdz-(roster|swaps|shifts)/.test(txt)) txt = prompt('Paste the roster from the Ops Center board (Approve & copy for Cortex):') || '';
    try { payload = JSON.parse(txt); } catch (e) { payload = null; }
  }
  var swapMode = !!payload && payload.app === 'brdz-swaps';
  if (payload && payload.app === 'brdz-shifts' && Array.isArray(payload.rows)) { await shiftMode(payload); return; }
  if (!payload || (payload.app !== 'brdz-roster' && !swapMode) || !Array.isArray(payload.rows)) {
    var only = await showCrossVans(null);
    var readMsg = await copyCortexRead();
    finish((only === null ? '' : only ? only + ' van' + (only === 1 ? '' : 's') + ' at the wrong station (list below). ' : 'Van check: every van here belongs to this station. ') + (readMsg || 'No roster found. On the board press "Approve & copy for Cortex", then press this bookmark again.'));
    return;
  }

  /* ---------- Step 4 failsafe: copy today's drivers and vans for the board (Clifford, Dec 22 2026) ----------
     Pressed with no roster copied, on Cortex Dispatch: read this page's data (GET, read only; nothing is clicked or saved) and copy
     { app:'brdz-cortex-read', station, date, rows:[{ code, drivers, van }] } so Step 4 on the board can "Refresh from Cortex". */
  async function copyCortexRead() {
    var IDS = { DII4: '010acaed-66b1-44e8-983f-2165ee4604e3', DII5: 'ee398185-5f7b-4242-b63b-7defc3651b01' }, NAME = {};
    Object.keys(IDS).forEach(function (k) { NAME[IDS[k]] = k; });
    var q = new URLSearchParams(location.search), sa = q.get('serviceAreaId'), d = q.get('date');
    if (!sa || !NAME[sa] || !d) return '';
    var p = null;
    try { var r = await fetch('/dispatch/api/page-data?date=' + encodeURIComponent(d) + '&serviceAreaId=' + encodeURIComponent(sa), { credentials: 'include' }); p = r.ok ? await r.json() : null; } catch (e) { p = null; }
    if (!p) return '';
    var veh = {}, who = {}, by = {}, order = [];
    (p.vehicleList || []).forEach(function (v) { veh[v.assetId] = v.displayName; });
    (p.associateList || []).forEach(function (a) { who[a.transporterId] = a.fullName; });
    (p.cycles || []).forEach(function (c) { (c.waves || []).forEach(function (w) { (w.rows || []).forEach(function (r) {
      if (!r.routeCode) return;
      var k = String(r.routeCode).toUpperCase(), x = by[k]; if (!x) { x = by[k] = { code: k, drivers: [], van: '' }; order.push(k); }
      var n = r.transporterId && (who[r.transporterId] || r.transporterId); if (n && x.drivers.indexOf(n) < 0) x.drivers.push(n);
      if (!x.van && r.vehicleId && veh[r.vehicleId]) x.van = veh[r.vehicleId];
    }); }); });
    if (!order.length) return 'This page has no route codes yet (Cortex adds them in the morning), so there is nothing to copy for Step 4.';
    var txt = JSON.stringify({ app: 'brdz-cortex-read', station: NAME[sa], date: d, at: Date.now(), rows: order.map(function (k) { return by[k]; }) });
    var withVan = order.filter(function (k) { return by[k].van; }).length;
    var said = order.length + ' routes (' + withVan + ' with a van) for ' + NAME[sa] + ' ' + d;
    try { await navigator.clipboard.writeText(txt); return 'Copied ' + said + '. On the board, Step 4a, press "Refresh from Cortex". Nothing was changed in Cortex.'; }
    catch (e) {
      var b = document.createElement('button'); b.textContent = 'Copy ' + said + ' for the board'; b.style.cssText = 'margin:6px 0;padding:6px 10px;font-weight:700';
      b.onclick = function () { navigator.clipboard.writeText(txt).then(function () { b.textContent = 'Copied. On the board, Step 4a, press "Refresh from Cortex".'; }, function () { b.textContent = 'Could not copy. Try again.'; }); };
      $('brdz-log').parentNode.insertBefore(b, $('brdz-log'));
      return 'Press the button below to copy today\'s drivers and vans for the board. Nothing was changed in Cortex.';
    }
  }
  var urlDate = new URLSearchParams(location.search).get('date');
  if (urlDate && payload.date && urlDate !== payload.date && !confirm('This Cortex page is for ' + urlDate + ' but the roster is for ' + payload.date + ' (' + payload.station + '). Fill it anyway?')) { finish('Stopped: wrong date.'); return; }
  await showCrossVans(payload);

  /* ---------- van check across stations (Clifford, Dec 21 2026) ----------
     "Only vans allocated to a station are assigned to routes at that station." Cortex lets dispatch pick the other station's vans
     by hand (DII5 put DII4's #9 ARROW, later #10 BULLSEYE, on DII5 blocks). Reads both stations' page data (GET, read only) and lists
     every row holding the other station's van, on either side. Changes nothing. */
  async function crossVanCheck(pl) {
    var IDS = { DII4: '010acaed-66b1-44e8-983f-2165ee4604e3', DII5: 'ee398185-5f7b-4242-b63b-7defc3651b01' }, NAME = {};
    Object.keys(IDS).forEach(function (k) { NAME[IDS[k]] = k; });
    var q = new URLSearchParams(location.search), sa = q.get('serviceAreaId') || (pl && IDS[String(pl.station || '').toUpperCase()]), d = q.get('date') || (pl && pl.date);
    if (!sa || !NAME[sa] || !d) return null;
    var here = NAME[sa], other = here === 'DII4' ? 'DII5' : 'DII4';
    var get = async function (id) { var r = await fetch('/dispatch/api/page-data?date=' + encodeURIComponent(d) + '&serviceAreaId=' + encodeURIComponent(id), { credentials: 'include' }); return r.ok ? await r.json() : null; };
    var pages = [await get(IDS[here]), await get(IDS[other])];
    if (!pages[0] || !pages[1]) return null;
    var veh = {}, who = {};
    pages.forEach(function (p) { (p.vehicleList || []).forEach(function (v) { veh[v.assetId] = v; }); (p.associateList || []).forEach(function (a) { who[a.transporterId] = a.fullName; }); });
    var out = [];
    pages.forEach(function (p, side) {
      var tz = p.timeZone || 'US/Eastern';
      (p.cycles || []).forEach(function (c) { (c.waves || []).forEach(function (w) { (w.rows || []).forEach(function (r) {
        var v = r.vehicleId && veh[r.vehicleId]; if (!v || !NAME[v.serviceAreaId]) return;
        var owner = NAME[v.serviceAreaId], rowSt = side === 0 ? here : other; if (owner === rowSt) return;
        var t = r.startTime ? new Date(r.startTime).toLocaleTimeString('en-US', { timeZone: tz, hour: 'numeric', minute: '2-digit' }) : '';
        var block = rowSt + ' ' + (r.routeCode ? r.routeCode + ' ' : '') + t + ' ' + (r.serviceTypeName || '') + (r.transporterId ? ' (' + (who[r.transporterId] || r.transporterId) + ')' : '');
        out.push(owner + "'s van " + v.displayName + ' is on a ' + block + ' block. ' + (rowSt === here ? 'Give that row one of ' + here + "'s own vans." : 'Ask ' + other + ' dispatch to give it back.'));
      }); }); });
    });
    return out;
  }
  async function showCrossVans(pl) {
    var lines = null;
    try { lines = await crossVanCheck(pl); } catch (e) { lines = null; }
    if (lines === null) return null;
    lines.forEach(function (l) { log('⚠ ' + l, '#b91c1c'); });
    return lines.length;
  }

  /* ---------- page checks ---------- */
  var skip = Array.from(document.querySelectorAll('[role=dialog] button')).find(function (b) { return /skip for now/i.test(b.textContent); });
  if (skip) { press(skip); await sleep(400); }
  var daInputs = function () { return Array.from(document.querySelectorAll('input[aria-label="Select DA"]')); };
  if (!daInputs().length) {
    var edit = Array.from(document.querySelectorAll('button')).find(function (b) { return /^\s*edit assignments\s*$/i.test(b.textContent); });
    if (edit) { press(edit); await waitFor(function () { return daInputs().length; }, 5000); }
  }
  if (!daInputs().length) { finish('Open Cortex > Scheduling > Edit Route Assignments for ' + payload.date + ' and click "Edit assignments", then press this bookmark again.'); return; }

  /* ---------- read the Cortex rows ---------- */
  function kindOf(svc) {
    var s = String(svc || '');
    if (/nursery/i.test(s)) return /electric|rivian|\bev\b/i.test(s) ? 'Nursery EDV' : 'Nursery';
    if (/on-?road experience/i.test(s)) return 'ORE';
    if (/electric|rivian|\bedv\b/i.test(s)) return 'EDV';
    if (/extra large|\bxl\b/i.test(s)) return 'XL';
    if (/custom delivery|\bcdv\b/i.test(s)) return 'CDV';
    if (/large/i.test(s)) return 'L';
    return 'Other';
  }
  /* Clifford Dec 17 2026: never put Cycle 1 drivers on Cycle 0 blocks. Cycle 0 = waves that start before 9:00 AM. */
  var C0_BEFORE = 9 * 60;
  var SA = { DII4: '010acaed-66b1-44e8-983f-2165ee4604e3', DII5: 'ee398185-5f7b-4242-b63b-7defc3651b01' };   // set up here: the functions below run before their own lines would
  var ownVans = null;   // norm(displayName) -> true, this station's own vans; null = could not read (then no station filter)
  var usedVans = {};   // norm(van label) -> driver, vans this run has put on a row (see pickVan)
  /* Dec 17 live run: find each row's wave from the nearest time heading above it in the page ("8:00 AM", "12:05 PM"). */
  var TIME = /^\s*(\d{1,2}):(\d{2})\s*(AM|PM)\s*$/i;
  var waves = Array.from(document.querySelectorAll('p, span, h2, h3, h4, div')).filter(function (el) { return !el.closest('tr') && !el.closest('#brdz-roster-panel') && el.children.length === 0 && TIME.test(el.textContent || ''); }).map(function (el) {
    var m = TIME.exec(el.textContent); return { el: el, label: m[1] + ':' + m[2] + ' ' + m[3].toUpperCase(), min: (+m[1] % 12) * 60 + +m[2] + (/pm/i.test(m[3]) ? 720 : 0) };
  });
  function waveOf(node) { var best = null; for (var i = 0; i < waves.length; i++) if (waves[i].el.compareDocumentPosition(node) & Node.DOCUMENT_POSITION_FOLLOWING) best = waves[i]; return best; }
  var rows = daInputs().filter(function (input) { var w = waveOf(input); return !w || w.min >= C0_BEFORE; }).map(function (input) {
    var tr = input.closest('tr');
    var tds = tr ? tr.querySelectorAll('td') : [];
    var svc = tds[1] ? tds[1].textContent.trim() : '';
    var current = valueText(input);
    if (/^select da$/i.test(current)) current = '';
    return { tr: tr, input: input, van: tr && tr.querySelector('input[aria-label="Select vehicle"]'), svc: svc, kind: kindOf(svc), current: current, route: tds[0] ? tds[0].textContent.trim() : '' };
  });
  var c0Waves = waves.filter(function (w) { return w.min < C0_BEFORE; }).map(function (w) { return w.label; }).filter(function (l, i, a) { return a.indexOf(l) === i; });
  /* ---------- Step 3 morning swaps (Clifford, Dec 18 2026) ----------
     Payload rows { route, from, to }: on each route's row, replace the awarded driver with the extra.
     Extras have a Driver shift but no block, so Cortex lists them under "Available". Never saves. */
  if (swapMode) {
    var sDone = 0, sSkip = 0;
    status('Swapping ' + payload.rows.length + ' route' + (payload.rows.length === 1 ? '' : 's') + '. Nothing is saved until you click "Save changes".');
    var allRows = daInputs().map(function (input) { var tr = input.closest('tr'), tds = tr ? tr.querySelectorAll('td') : []; var cur = valueText(input); if (/^select da$/i.test(cur)) cur = ''; return { tr: tr, input: input, route: tds[0] ? tds[0].textContent.trim() : '', current: cur }; });
    for (var si = 0; si < payload.rows.length; si++) {
      if (stop) break;
      var sw = payload.rows[si];
      var srow = allRows.find(function (r) { return norm(r.route) === norm(sw.route); });
      if (!srow) { log(sw.route + ': route not on this page, skipped', '#b91c1c'); sSkip++; continue; }
      srow.tr && srow.tr.scrollIntoView({ block: 'center' });
      if (srow.current && scoreName(sw.to, srow.current).s >= 5) { mark(srow.tr, 'ok', sw.to + ' already on ' + sw.route); log(sw.route + ': ' + sw.to + ' already there', '#166534'); sDone++; continue; }
      if (srow.current && sw.from && scoreName(sw.from, srow.current).s < 5) { mark(srow.tr, 'bad', 'Holds ' + srow.current + ', not ' + sw.from); log(sw.route + ': holds ' + srow.current + ', not ' + sw.from + '. Skipped, check it by hand', '#b91c1c'); sSkip++; continue; }
      var sres = await pickDriver(srow, sw.to);
      if (!sres.ok) { mark(srow.tr, 'bad', sres.why); log(sw.route + ': ' + sw.to + ': ' + sres.why, '#b91c1c'); sSkip++; continue; }
      sDone++;
      mark(srow.tr, sres.loose ? 'warn' : 'ok', (sw.from || '') + ' → ' + sw.to + (sres.loose ? ' · ' + sres.loose : ''));
      log(sw.route + ': ' + (sw.from || '?') + ' → ' + sw.to + (sres.loose ? ' (' + sres.loose + ')' : ''), sres.loose ? '#92400e' : '#166534');
      await sleep(150);
    }
    finish((stop ? 'Stopped. ' : 'Done. ') + sDone + ' swapped, ' + sSkip + ' skipped. The vans stay as they were. Check the rows, then click "Save changes" in Cortex. Then copy VTO / BUD on the board and press this bookmark on Cortex > Scheduling.');
    return;
  }
  if (c0Waves.length) log('Skipping Cycle 0 wave' + (c0Waves.length > 1 ? 's' : '') + ': ' + c0Waves.join(', '), '#555');
  var want = payload.rows.map(function (r) { return Object.assign({}, r, { key: norm(r.driver), done: false }); });
  var byKey = {}; want.forEach(function (w) { byKey[w.key] = w; });
  /* Night roster: nursery drivers are rostered on Extra large / Large blocks; Cortex turns them into Nursery routes at 7 PM.
     If Nursery blocks already exist, a nursery driver may also take one. */
  var fits = function (w, row) { return row.kind === w.kind || (w.kind === 'Gas' ? /^(XL|L|CDV)$/.test(row.kind) : false) || (row.kind === 'Nursery' && w.nursery && /^(XL|L|Nursery)$/.test(w.kind)); };

  // 1) drivers already on a matching block stay there
  rows.forEach(function (row) {
    var w = row.current && (byKey[norm(row.current)] || want.find(function (x) { return !x.done && scoreName(x.driver, row.current).s >= 5; }));
    if (w && !w.done && fits(w, row)) { w.done = true; row.taken = true; mark(row.tr, 'ok', 'already set: ' + w.driver); log(w.driver + ': already on ' + row.svc, '#166534'); }
  });

  // 2) everyone else gets an empty block of their type
  await loadOwnVans();
  var filled = 0, skipped = 0, vanMiss = 0;
  var todo = want.filter(function (w) { return !w.done; });
  status('Filling ' + todo.length + ' drivers. Watch the rows turn green. Nothing is saved until you click "Save changes".');
  for (var i = 0; i < todo.length; i++) {
    if (stop) break;
    var w = todo[i];
    if (w.kind === 'Gas') { log(w.driver + ': van type not set on the board (XL / Large / CDV), skipped', '#b91c1c'); skipped++; continue; }
    var row = rows.find(function (r) { return !r.taken && !r.current && fits(w, r) && r.kind === w.kind; }) || rows.find(function (r) { return !r.taken && !r.current && fits(w, r); });
    if (!row) { log(w.driver + ': no open ' + w.kind + ' block left, skipped', '#b91c1c'); skipped++; continue; }
    row.taken = true;
    row.tr && row.tr.scrollIntoView({ block: 'center' });
    var res = await pickDriver(row, w.driver);
    if (!res.ok) { mark(row.tr, 'bad', res.why); row.taken = false; log(w.driver + ': ' + res.why, '#b91c1c'); skipped++; continue; }
    w.done = true; filled++; if (res.loose) w.loose = res.loose;
    if (!w.van && !w.vanNo) { mark(row.tr, w.loose ? 'warn' : 'ok', w.driver + ' · no van (dispatch picks)' + (w.loose ? ' · ' + w.loose : '')); log(w.driver + ' → ' + row.svc + ' · no van, dispatch picks' + (w.loose ? ' (' + w.loose + ')' : ''), w.loose ? '#92400e' : '#166534'); await sleep(100); continue; }
    var vres = await pickVan(row, w);
    if (vres.ok && vres.alt) { mark(row.tr, 'warn', w.driver + ' · ' + vres.alt + (w.loose ? ' · ' + w.loose : '')); log(w.driver + ' → ' + row.svc + ' · ' + vres.alt, '#92400e'); }
    else if (vres.ok && w.loose) { mark(row.tr, 'warn', w.driver + ' · ' + vres.label + ' · ' + w.loose); log(w.driver + ' → ' + row.svc + ' · ' + vres.label + ' (' + w.loose + ')', '#92400e'); }
    else if (vres.ok) { mark(row.tr, 'ok', w.driver + ' · ' + vres.label); log(w.driver + ' → ' + row.svc + ' · ' + vres.label, '#166534'); }
    else { vanMiss++; mark(row.tr, 'warn', w.driver + ' set; van: ' + vres.why); log(w.driver + ' → ' + row.svc + ' (van: ' + vres.why + ')', '#92400e'); }
    await sleep(150);
  }
  var left = rows.filter(function (r) { return !r.taken && !r.current && /^(EDV|XL|L|CDV)$/.test(r.kind); }).length;
  var others = rows.filter(function (r) { return r.current && !r.taken; });
  others.forEach(function (r) { mark(r.tr, 'warn', r.current + ' is not on the BRDZ roster'); });
  finish((stop ? 'Stopped. ' : 'Done. ') + filled + ' filled, ' + skipped + ' skipped' + (vanMiss ? ', ' + vanMiss + ' without a van' : '') + (left ? ', ' + left + ' blocks still empty' : '') + (others.length ? ', ' + others.length + ' rows hold drivers not on the roster (amber)' : '') + '. Check the rows, then click "Save changes" in Cortex.');

  /* ---------- pickers ---------- */
  /* Dec 17 2026 first live run: the selected value is re-rendered by React, so read it fresh by id each time
     (aria-labelledby "select--rNN--value"), and wait for the filtered option itself, not just any options. */
  function valueEl(input) {
    var ids = String(input.getAttribute('aria-labelledby') || '').split(/\s+/);
    for (var i = 0; i < ids.length; i++) { var el = ids[i] && document.getElementById(ids[i]); if (el && el.hasAttribute('mdn-select-value')) return el; }
    var box = input.closest('[mdn-input-box]') || input.parentElement; return box && box.querySelector('[mdn-select-value]');
  }
  function valueText(input) { var el = valueEl(input); return el ? el.textContent.trim() : ''; }
  function visibleOptions(input) {
    var id = input.getAttribute('aria-controls'); var box = id && document.getElementById(id);
    return Array.from((box || document).querySelectorAll('[role=option]')).filter(function (o) { return o.getClientRects().length; });
  }
  function closeList(input) { input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })); }
  function groupOf(opt) { var g = opt.closest('[role=group]'); var l = g && g.querySelector('[role=presentation]'); return l ? l.textContent.trim() : ''; }
  function nameParts(n) { var t = norm(n).split(' ').filter(Boolean); while (t.length > 1 && SUFFIX.test(t[t.length - 1])) t.pop(); return t; }
  function optName(o) { return (o.getAttribute('aria-label') || (o.querySelector('strong') || o).textContent || '').trim(); }
  /* Dec 17 live run: names differ between the schedule and Cortex (middle names, Jr/III, Terrel/Terrell, Tony/Toney,
     doubled first names). Exact first; else same last name + close first name; else the only driver with that last name.
     A non-exact pick is shown amber so dispatch can check it. */
  function lev(a, b) { var m = a.length, n = b.length, d = []; for (var i = 0; i <= m; i++) { d[i] = [i]; } for (var j = 1; j <= n; j++) d[0][j] = j; for (i = 1; i <= m; i++) for (j = 1; j <= n; j++) d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1)); return d[m][n]; }
  function firstClose(a, b) { if (a === b) return 3; if (NICK[a] === b || NICK[b] === a || (NICK[a] && NICK[a] === NICK[b])) return 2; if (a.length > 2 && b.length > 2 && (a.indexOf(b) === 0 || b.indexOf(a) === 0)) return 2; return lev(a, b) <= 2 ? 2 : 0; }
  /* Score how well a Cortex name fits the schedule name. Last name must match (one typo allowed).
     Then: first name exact 4, close / nickname 3; each other shared name part 2 (e.g. the middle name). */
  function scoreName(want, got) {
    if (norm(want) === norm(got)) return { s: 100 };
    var p = nameParts(want), q = nameParts(got); if (!p.length || !q.length) return { s: 0 };
    var pl = p[p.length - 1], ql = q[q.length - 1];
    if (!(pl === ql || (pl.length > 4 && lev(pl, ql) <= 1))) return { s: 0 };
    if (p.slice(0, -1).join(' ') === q.slice(0, -1).join(' ')) return { s: 50 };   // same name apart from Jr / Sr / III
    var s = 1, f = firstClose(p[0], q[0]); s += f === 3 ? 4 : f ? 3 : 0;
    var restP = p.slice(1, -1), restQ = q.slice(1, -1);
    restP.forEach(function (t) { if (restQ.indexOf(t) >= 0) s += 2; });
    return { s: s };
  }
  function matchDriver(opts, name, info) {
    var scored = opts.map(function (o) { return { o: o, s: scoreName(name, optName(o)).s }; }).filter(function (x) { return x.s > 0; }).sort(function (a, b) { return b.s - a.s; });
    if (!scored.length) return null;
    var top = scored[0], tie = scored.filter(function (x) { return x.s === top.s; }).length > 1;
    if (tie) return null;
    if (top.s === 1 && scored.length > 1) return null;   // last name only, and more than one such driver
    if (info) info.loose = top.s < 50 ? 'closest match in Cortex: ' + optName(top.o) : '';
    return top.o;
  }
  async function search(input, text, find) {
    input.focus(); press(input); setNative(input, text);
    return await waitFor(function () { return find(visibleOptions(input)); }, 3000);
  }
  async function pickDriver(row, name) {
    var p = nameParts(name), info = {};
    var tries = [name, p[0] + ' ' + p[p.length - 1], p[p.length - 1]];
    var opt = null;
    for (var i = 0; i < tries.length && !opt; i++) {
      var exactOnly = i < tries.length - 1;
      opt = await search(row.input, tries[i], function (os) { var o = matchDriver(os, name, info); return o && (!exactOnly || !info.loose) ? o : null; });
      if (!opt && exactOnly) { info = {}; }
    }
    if (!opt) {
      setNative(row.input, ''); closeList(row.input);
      /* Cortex hides a driver who is already staged on another block, e.g. a Cycle 0 row this helper skips. */
      var elsewhere = Array.from(document.querySelectorAll('input[aria-label="Select DA"]')).find(function (inp) { return inp !== row.input && valueText(inp) && scoreName(name, valueText(inp)).s >= 5; });
      if (elsewhere) { var wv = waveOf(elsewhere); return { ok: false, why: 'already on another block' + (wv ? ' in the ' + wv.label + ' wave' : '') + ' as ' + valueText(elsewhere) + ': clear that row first' }; }
      return { ok: false, why: 'not found in the Cortex driver list, even by last name' };
    }
    if (/overlapping/i.test(groupOf(opt))) { setNative(row.input, ''); closeList(row.input); return { ok: false, why: 'already on an overlapping block in Cortex' }; }
    var got = norm(optName(opt));
    press(opt);
    var ok = await waitFor(function () { return norm(valueText(row.input)) === got; }, 2500);
    return ok ? { ok: true, loose: info.loose || '' } : { ok: false, why: 'Cortex did not take the pick' };
  }
  /* Dec 21 2026 DII4 live run: Cortex refused 5 vans at Save ("Already assigned to an overlapping block") and then failed every
     other row in that save. The van picker now goes by Cortex's own list: a van outside the "Available" group, a van already shown
     on another row of this page, or a van this run already used is never picked. The row gets the next Available van of the same
     tier instead (amber, with why), or no van. */
  function vanNoOf(t) { var m = /^\s*#\s*(\d+)/.exec(String(t || '')); return m ? String(+m[1]) : ''; }
  /* Dec 21 2026 DII4 live run, real cause: Cortex's van list at DII4 also shows DII5's 112 vans, and some DII4 vans carry no number in
     Cortex (TITAN_0130_EDV, lm_aaid_...). The plan said "#41 TITAN"; the old search typed "#41" and took DII5's #41 BUCKET.
     So: read this station's own vans from Cortex's page data (GET, read only) and never pick any other van; match by VIN last 4
     first, then name, then number. */
  async function loadOwnVans() {
    if (window.__BRDZ_OWN_VANS) { ownVans = {}; window.__BRDZ_OWN_VANS.forEach(function (n) { ownVans[norm(n)] = true; }); return; }
    var q = new URLSearchParams(location.search), sa = q.get('serviceAreaId') || SA[String(payload.station || '').toUpperCase()], d = q.get('date') || payload.date;
    if (!sa || !d) return;
    try {
      var r = await fetch('/dispatch/api/page-data?date=' + encodeURIComponent(d) + '&serviceAreaId=' + encodeURIComponent(sa), { credentials: 'include' });
      var j = r.ok ? await r.json() : null;
      var list = j && (j.vehicleList || []).filter(function (v) { return v.serviceAreaId === sa; });
      if (list && list.length) { ownVans = {}; list.forEach(function (v) { ownVans[norm(v.displayName)] = true; }); }
    } catch (e) { ownVans = null; }
  }
  function pageVans() {   // norm(van label) -> where it already sits on this page
    var out = {};
    Array.from(document.querySelectorAll('input[aria-label="Select vehicle"]')).forEach(function (inp) {
      var t = valueText(inp); if (!t || /^select vehicle$/i.test(t)) return;
      var tr = inp.closest('tr'), tds = tr ? tr.querySelectorAll('td') : [], da = tr && tr.querySelector('input[aria-label="Select DA"]'), wv = waveOf(inp);
      out[norm(t)] = { input: inp, where: (wv ? wv.label + ' wave' : 'another row') + (tds[0] && tds[0].textContent.trim() && tds[0].textContent.trim() !== '—' ? ' ' + tds[0].textContent.trim() : '') + (da && valueText(da) && !/^select da$/i.test(valueText(da)) ? ' (' + valueText(da) + ')' : '') };
    });
    return out;
  }
  async function pickVan(row, w) {
    if (!row.van) return { ok: false, why: 'no vehicle box on this row' };
    var first = function (o) { var pp = o.querySelector('p'); return (pp ? pp.textContent : o.textContent).trim(); };
    var tierOf = function (o) { var ps = o.querySelectorAll('p'); return ps.length > 1 ? ps[ps.length - 1].textContent.trim() : ''; };
    var own = function (o) { return !ownVans || !!ownVans[norm(first(o))]; };
    var num = String(w.vanNo || '').replace(/\D/g, ''); if (num) num = String(+num);
    var v4 = /^\d{4}$/.test(String(w.vin4 || '')) ? String(w.vin4) : '';
    var numRe = num ? new RegExp('^#\\s*0*' + num + '\\b') : null, vinRe = v4 ? new RegExp('(^|[^0-9])' + v4 + '([^0-9]|$)') : null;
    var hasName = !!norm(w.van) && !/^\d+$/.test(norm(w.van));   // "#0007" style names are only a VIN, not a name
    var nameHit = function (o) { var nv = norm(w.van); return nv && !/^\d+$/.test(nv) && norm(first(o)).indexOf(nv) >= 0; };
    var find = function (os) {
      os = os.filter(own);
      return (vinRe && os.find(function (o) { return vinRe.test(first(o)); })) || (numRe && os.find(function (o) { return numRe.test(first(o)) && nameHit(o); })) ||
        os.find(nameHit) || (numRe && !hasName && os.find(function (o) { return numRe.test(first(o)); })) || null;
    };
    var opt = null, tries = [v4, w.van && !/^#?\d+$/.test(w.van.trim()) ? w.van : '', num ? '#' + num : ''].filter(Boolean);
    for (var i = 0; i < tries.length && !opt; i++) opt = await search(row.van, tries[i], find);
    var want = ((num ? '#' + num + ' ' : '') + (w.van || '') + (v4 ? ' (VIN ' + v4 + ')' : '')).trim();
    var held = pageVans(), taken = '', tier = opt ? tierOf(opt) : '', key = opt ? norm(first(opt)) : '';
    if (key && usedVans[key]) taken = want + ' is already given to ' + usedVans[key] + ' in this fill';
    else if (key && held[key] && held[key].input !== row.van) taken = want + ' is already on the ' + held[key].where;
    else if (opt && !/^available$/i.test(groupOf(opt))) taken = want + ' is already on an overlapping block in Cortex (' + (groupOf(opt) || 'not Available') + ')';
    else if (!opt) taken = want + ' not in ' + (ownVans ? (payload.station || 'this station') + "'s own" : 'the Cortex') + ' van list';
    if (taken) {
      /* next Available van of this station, same tier (or the row's kind when the planned van wasn't found), that nobody else has */
      var kindRe = { EDV: /electric|rivian|rpv/i, XL: /extra large/i, L: /^(?!.*extra).*large/i, CDV: /cdv|cargo/i }[row.kind];
      var ok2 = function (o) {
        var k = norm(first(o)); if (!k || usedVans[k] || held[k] || !own(o)) return false;
        if (!/^available$/i.test(groupOf(o))) return false;
        var t = tierOf(o); return tier ? t === tier : (kindRe ? kindRe.test(t) || kindRe.test(first(o)) : false);
      };
      var alt = await search(row.van, '', function (os) { return os.find(ok2) || null; });
      if (!alt) { setNative(row.van, ''); closeList(row.van); return { ok: false, why: taken + '; no other Available ' + (tier || row.kind) + ' van, left empty' }; }
      var altLabel = first(alt); press(alt);
      var okA = await waitFor(function () { return norm(valueText(row.van)) === norm(altLabel) || norm(valueText(row.van)).indexOf(norm(altLabel)) === 0; }, 2500);
      if (!okA) return { ok: false, why: taken + '; Cortex did not take ' + altLabel };
      usedVans[norm(altLabel)] = w.driver;
      return { ok: true, label: altLabel, alt: taken + ', so ' + altLabel + ' instead' };
    }
    var label = first(opt);
    press(opt);
    /* Dec 17 live run: the shown value can carry badges or be cut short, so accept the van number or the name at the start. */
    var nl = norm(label), nn = num ? new RegExp('^#?\\s*0*' + num + '\\b') : null;
    var ok = await waitFor(function () { var raw = valueText(row.van) || (row.van.closest('td') || {}).textContent || ''; var v = norm(raw); return v && (v.indexOf(nl) === 0 || nl.indexOf(v) === 0 || (nn && nn.test(raw.trim()))); }, 2500);
    if (ok) usedVans[key] = w.driver;
    return ok ? { ok: true, label: label } : { ok: false, why: 'Cortex did not take ' + label };
  }

  /* ---------- Step 3 VTO / BUD shifts on Cortex > Scheduling (Clifford, Dec 18 2026) ----------
     Payload { app:'brdz-shifts', date, rows:[{ name, kind:'VTO'|'BUD' }] }. For each driver on that day:
     delete their Driver shift (only a shift named "Driver…", and only once they have no work block), then apply the VTO or BUD shift.
     This page has no Save step, so nothing runs until the dispatcher presses Go on the list.
     Page notes: /mnt/project-files/dispatch-board/cortex-era/schedule-page.md. */
  async function shiftMode(pl) {
    var MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'], WD = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
    var dm = /^(\d{4})-(\d{2})-(\d{2})$/.exec(pl.date || '');
    if (!dm) { finish('The list has no date. Copy it again from the board.'); return; }
    var dt = new Date(Date.UTC(+dm[1], +dm[2] - 1, +dm[3])), wd = dt.getUTCDay();
    var head = WD[wd] + ', ' + MON[dt.getUTCMonth()] + ' ' + dt.getUTCDate();
    if (!/\/scheduling\/calendar-view/.test(location.pathname)) { finish('Open Cortex > Scheduling (the week calendar) for ' + head + ', then press this bookmark again.'); return; }
    var heads = Array.from(document.querySelectorAll('a[role=button], button')).filter(function (b) { return /^(Sun|Mon|Tue|Wed|Thu|Fri|Sat), [A-Z][a-z]{2} \d{1,2}$/.test(b.textContent.trim()); });
    var col = heads.map(function (b) { return b.textContent.trim(); }).indexOf(head);
    if (heads.length !== 7 || col < 0) { finish('This page does not show ' + head + '. Switch Cortex to Week view on the week with ' + head + ', then press this bookmark again.'); return; }
    var stationSel = document.querySelector('select, [role=combobox]');
    /* Cortex re-renders rows after each popover closes, so look names and boxes up again every time. */
    function links() { return Array.from(document.querySelectorAll('p[title] > a[role=button]')).filter(function (a) { return !/^\s*Auto-roster\s*$/i.test(a.textContent); }); }
    function cellFor(exact) { var a = links().find(function (x) { return x.textContent === exact; }); return a ? cellOf(a) : null; }
    function rowOf(a) { var r = a; for (var k = 0; k < 6 && r; k++) r = r.parentElement; return r; }
    function cellOf(a) { var r = rowOf(a); var days = r && r.children[1] && r.children[1].children[0]; return days && days.children.length === 7 ? days.children[col] : null; }
    function findPerson(name) {
      var sc = links().map(function (a) { return { a: a, s: scoreName(name, a.textContent.replace(/\s+/g, ' ').trim()).s }; }).filter(function (x) { return x.s > 0; }).sort(function (x, y) { return y.s - x.s; });
      if (!sc.length || sc[0].s < 5) return { why: 'not on this schedule' };
      if (sc[1] && sc[1].s === sc[0].s) return { why: 'more than one person matches this name' };
      return { a: sc[0].a, exact: sc[0].a.textContent, name: sc[0].a.textContent.replace(/\s+/g, ' ').trim() };
    }
    /* a shift or block on a day = the box 3 levels above its P[title] lines (time, route name) */
    function chips(cell) { var set = []; Array.from(cell.querySelectorAll('p[title]')).forEach(function (p) { var x = p.parentElement && p.parentElement.parentElement && p.parentElement.parentElement.parentElement; if (x && cell.contains(x) && set.indexOf(x) < 0) set.push(x); }); return set; }
    function cellText(cell) { return (cell.innerText || '').replace(/\s+/g, ' ').trim(); }
    function outside() { press(document.querySelector('h1') || document.body); }
    function popover() {
      var rb = Array.from(document.querySelectorAll('button')).find(function (b) { return /^\s*Repeat every week\s*$/.test(b.textContent) && b.getClientRects().length && !b.closest('#brdz-roster-panel'); });
      var d = rb; for (var k = 0; k < 8 && d; k++) { d = d.parentElement; if (d && /Shift/i.test(d.textContent.replace(/Repeat every week/, '')) && (d.querySelector('button[aria-label="Delete shift assignment"]') || /Unassign work block/.test(d.textContent))) return d; }
      return null;
    }
    /* Read one day without changing it: open the chip's details, note shift name and whether a work block is on it, close. */
    async function peek(cell) {
      var ch = chips(cell);
      if (!ch.length) return { empty: true };
      if (ch.length > 1) return { why: 'more than one item on this day' };
      press(ch[0]);
      var pop = await waitFor(popover, 3000);
      if (!pop) { outside(); await sleep(200); return { why: 'could not open their shift details' }; }
      var t = pop.textContent, m = /Shift\s*(.+?)\s*(Published to AtoZ|Not published|Draft|Repeat every week)/i.exec(t.slice(t.search(/Shift(?!s)/i)));
      var out = { pop: pop, block: /Unassign work block/.test(t), shift: m ? m[1].replace(/\s+/g, ' ').trim() : '' };
      return out;
    }
    function hover(el) { ['pointerover', 'pointerenter', 'mouseover', 'mouseenter', 'mousemove'].forEach(function (t) { el.dispatchEvent(new MouseEvent(t, { bubbles: t.indexOf('enter') < 0, cancelable: true, view: window })); }); }
    /* the + is an icon-only box on the right of the day, shown on hover but clickable anyway */
    function plusOf(cell) { var R = cell.getBoundingClientRect(); var c = Array.from(cell.querySelectorAll('div')).filter(function (d) { return !d.querySelector('p') && d.querySelector('svg'); }); var right = c.filter(function (d) { return d.getBoundingClientRect().left > R.left + R.width * 0.5; }); var pick = (right.length ? right : c).sort(function (x, y) { return y.getBoundingClientRect().width - x.getBoundingClientRect().width; })[0]; return pick || null; }
    function menuItem(kind) {
      var anchor = Array.from(document.querySelectorAll('p, span, div')).find(function (e) { return e.children.length === 0 && /^Apply single shift$/.test(e.textContent.trim()) && e.getClientRects().length; });
      if (!anchor) return null;
      var m = anchor; for (var k = 0; k < 5 && m && !m.querySelector('button p[title]'); k++) m = m.parentElement;
      var p = m && Array.from(m.querySelectorAll('button p[title]')).find(function (x) { return x.getAttribute('title').trim().toUpperCase() === kind; });
      return p ? p.closest('button') : null;
    }

    // 1) look first, change nothing (opens and closes each driver's shift details)
    status('Checking ' + pl.rows.length + ' driver' + (pl.rows.length === 1 ? '' : 's') + ' on ' + head + ' (look only)…');
    var plan = [];
    for (var pi = 0; pi < pl.rows.length; pi++) {
      var r = pl.rows[pi], kind = String(r.kind || '').toUpperCase();
      if (!/^(VTO|BUD)$/.test(kind)) { plan.push({ r: r, kind: kind, why: 'unknown shift type ' + r.kind }); continue; }
      var f = findPerson(r.name); if (!f.a) { plan.push({ r: r, kind: kind, why: f.why }); continue; }
      var cell = cellOf(f.a); if (!cell) { plan.push({ r: r, kind: kind, name: f.name, why: 'could not find their ' + head + ' box' }); continue; }
      cell.scrollIntoView({ block: 'center' }); await sleep(150);
      var pk = await peek(cell); outside(); await sleep(250);
      var base = { r: r, kind: kind, exact: f.exact, name: f.name };
      cell = cellFor(f.exact) || cell; base.cell = cell;
      if (pk.why) plan.push(Object.assign(base, { why: pk.why }));
      else if (pk.empty) plan.push(Object.assign(base, { why: 'no shift on ' + head + ': left alone' }));
      else if (pk.shift.toUpperCase() === kind) plan.push(Object.assign(base, { done: true, why: 'already ' + kind }));
      else if (pk.block) plan.push(Object.assign(base, { why: 'still on a work block: swap them off and Save in Edit Route Assignments first' }));
      else if (!/^driver\b/i.test(pk.shift)) plan.push(Object.assign(base, { why: 'their shift is "' + (pk.shift || '?') + '", not a Driver shift: left alone' }));
      else plan.push(Object.assign(base, { ok: true, now: pk.shift }));
    }
    plan.forEach(function (x) { var c = x.done ? '#166534' : x.ok ? '#111' : '#b91c1c'; log((x.name || x.r.name) + ' → ' + x.kind + (x.ok ? ' (now: ' + x.now + ')' : ': ' + x.why), c); if (x.cell) x.cell.style.outline = '3px solid ' + (x.done ? '#16a34a' : x.ok ? '#2563eb' : '#dc2626'); });
    var go = plan.filter(function (x) { return x.ok; });
    if (!go.length) { finish('Nothing to change on ' + head + '.'); return; }
    status(head + (stationSel && stationSel.value ? ' · ' + stationSel.value : '') + ': ' + go.length + ' change' + (go.length === 1 ? '' : 's') + '. This page saves each click at once (there is no Save button). Press Go to delete each Driver shift and apply VTO / BUD.');
    var goBtn = document.createElement('button'); goBtn.textContent = 'Go: apply ' + go.length; goBtn.style.cssText = 'margin-top:6px;background:#b91c1c;color:#fff;border:0;border-radius:6px;padding:6px 10px;font-weight:700;cursor:pointer';
    panel.insertBefore(goBtn, $('brdz-log'));
    var pressed = await new Promise(function (res) { goBtn.onclick = function () { res(true); }; $('brdz-close').addEventListener('click', function () { res(false); }); });
    goBtn.remove();
    if (!pressed) return;

    // 2) apply, one driver at a time, checking each step
    var done = 0, bad = 0;
    for (var i = 0; i < go.length; i++) {
      if (stop) break;
      var x = go[i], cell = cellFor(x.exact);
      if (!cell) { log(x.name + ': could not find their box again', '#b91c1c'); bad++; continue; }
      cell.scrollIntoView({ block: 'center' }); await sleep(200);
      var res = await oneShift(x, cell);
      cell.style.outline = '3px solid ' + (res.ok ? '#16a34a' : '#dc2626');
      log(x.name + ': ' + (res.ok ? x.kind + ' set' : res.why), res.ok ? '#166534' : '#b91c1c');
      if (res.ok) done++; else { bad++; if (res.stopAll) { stop = true; } }
      await sleep(300);
    }
    finish((stop ? 'Stopped. ' : 'Done. ') + done + ' set, ' + bad + ' not set' + (go.length - done - bad ? ', ' + (go.length - done - bad) + ' not tried' : '') + '. New shifts post as drafts: publish to AtoZ as usual.');

    async function oneShift(x, cell) {
      var pk = await peek(cell);
      if (pk.why) { outside(); return { why: pk.why }; }
      if (pk.empty) return { why: 'no shift on that day any more: left alone' };
      {
        if (pk.block) { outside(); return { why: 'still on a work block: swap them off and Save in Edit Route Assignments first' }; }
        if (!/^driver\b/i.test(pk.shift)) { outside(); return { why: 'their shift is "' + pk.shift + '", not a Driver shift: left alone' }; }
        var del = pk.pop.querySelector('button[aria-label="Delete shift assignment"]');
        if (!del) { outside(); return { why: 'no delete button on their shift' }; }
        press(del);
        var gone = await waitFor(function () { var c2 = cellFor(x.exact); return c2 && !chips(c2).length; }, 4000);
        if (!gone) { outside(); return { why: 'Driver shift did not delete; check them by hand', stopAll: true }; }
        outside(); await sleep(400);
      }
      cell = cellFor(x.exact) || cell;
      var pl0 = await waitFor(function () { hover(cell); return plusOf(cell); }, 2500);
      if (!pl0) return { why: 'Driver shift deleted, but the + button did not show. Add ' + x.kind + ' by hand', stopAll: true };
      press(pl0);
      var item = await waitFor(function () { return menuItem(x.kind); }, 3000);
      if (!item) { outside(); return { why: 'Driver shift deleted, but ' + x.kind + ' was not in the shift list. Add it by hand', stopAll: true }; }
      press(item);
      var shown = await waitFor(function () { var c2 = cellFor(x.exact); return c2 && chips(c2).length; }, 5000);
      outside(); await sleep(300);
      if (!shown) return { why: x.kind + ' did not show after applying: check them by hand', stopAll: true };
      var after = await peek(cellFor(x.exact) || cell); outside(); await sleep(200);
      return after.shift && after.shift.toUpperCase() === x.kind ? { ok: true } : { why: 'the day now shows "' + (after.shift || '?') + '", not ' + x.kind + ': check them by hand', stopAll: true };
    }
  }
})();
