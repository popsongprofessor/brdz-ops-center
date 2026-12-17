/* BRDZ Roster helper for Cortex > Edit Route Assignments (Daily Dispatch page).
   Runs as a bookmarklet in the dispatcher's own signed-in Chrome tab (Clifford, Dec 17 2026).
   Reads the roster the Ops Center board copied ("Approve & copy for Cortex"), then fills each
   "Select DA" (and "Select vehicle") box row by row, coloring rows green (done), amber (driver set,
   van not) or red (skipped). It NEVER presses "Save changes": the dispatcher reviews and saves.
   Page structure: /mnt/project-files/dispatch-board/cortex-era/structure.md (captured read-only). */
(async function () {
  if (window.__brdzRosterRunning) { alert('BRDZ Roster is already running in this tab.'); return; }
  window.__brdzRosterRunning = true;
  var stop = false;
  var sleep = function (ms) { return new Promise(function (r) { setTimeout(r, ms); }); };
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
    if (!/brdz-roster/.test(txt)) txt = prompt('Paste the roster from the Ops Center board (Approve & copy for Cortex):') || '';
    try { payload = JSON.parse(txt); } catch (e) { payload = null; }
  }
  if (!payload || payload.app !== 'brdz-roster' || !Array.isArray(payload.rows)) { finish('No roster found. On the board press "Approve & copy for Cortex", then press this bookmark again.'); return; }
  var urlDate = new URLSearchParams(location.search).get('date');
  if (urlDate && payload.date && urlDate !== payload.date && !confirm('This Cortex page is for ' + urlDate + ' but the roster is for ' + payload.date + ' (' + payload.station + '). Fill it anyway?')) { finish('Stopped: wrong date.'); return; }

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
  var rows = daInputs().map(function (input) {
    var tr = input.closest('tr');
    var tds = tr ? tr.querySelectorAll('td') : [];
    var svc = tds[1] ? tds[1].textContent.trim() : '';
    var cur = input.parentElement && input.parentElement.querySelector('[mdn-select-value]');
    var current = cur ? cur.textContent.trim() : '';
    if (/^select da$/i.test(current)) current = '';
    return { tr: tr, input: input, van: tr && tr.querySelector('input[aria-label="Select vehicle"]'), svc: svc, kind: kindOf(svc), current: current, route: tds[0] ? tds[0].textContent.trim() : '' };
  });
  var want = payload.rows.map(function (r) { return Object.assign({}, r, { key: norm(r.driver), done: false }); });
  var byKey = {}; want.forEach(function (w) { byKey[w.key] = w; });
  /* Night roster: nursery drivers are rostered on Extra large / Large blocks; Cortex turns them into Nursery routes at 7 PM.
     If Nursery blocks already exist, a nursery driver may also take one. */
  var fits = function (w, row) { return row.kind === w.kind || (w.kind === 'Gas' ? /^(XL|L|CDV)$/.test(row.kind) : false) || (row.kind === 'Nursery' && w.nursery && /^(XL|L|Nursery)$/.test(w.kind)); };

  // 1) drivers already on a matching block stay there
  rows.forEach(function (row) {
    var w = row.current && byKey[norm(row.current)];
    if (w && !w.done && fits(w, row)) { w.done = true; row.taken = true; mark(row.tr, 'ok', 'already set: ' + w.driver); log(w.driver + ': already on ' + row.svc, '#166534'); }
  });

  // 2) everyone else gets an empty block of their type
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
    w.done = true; filled++;
    var vres = w.van || w.vanNo ? await pickVan(row, w) : { ok: false, why: 'no van on the board' };
    if (vres.ok) { mark(row.tr, 'ok', w.driver + ' · ' + vres.label); log(w.driver + ' → ' + row.svc + ' · ' + vres.label, '#166534'); }
    else { vanMiss++; mark(row.tr, 'warn', w.driver + ' set; van: ' + vres.why); log(w.driver + ' → ' + row.svc + ' (van: ' + vres.why + ')', '#92400e'); }
    await sleep(150);
  }
  var left = rows.filter(function (r) { return !r.taken && !r.current && /^(EDV|XL|L|CDV)$/.test(r.kind); }).length;
  var others = rows.filter(function (r) { return r.current && !byKey[norm(r.current)]; });
  others.forEach(function (r) { mark(r.tr, 'warn', r.current + ' is not on the BRDZ roster'); });
  finish((stop ? 'Stopped. ' : 'Done. ') + filled + ' filled, ' + skipped + ' skipped' + (vanMiss ? ', ' + vanMiss + ' without a van' : '') + (left ? ', ' + left + ' blocks still empty' : '') + (others.length ? ', ' + others.length + ' rows hold drivers not on the roster (amber)' : '') + '. Check the rows, then click "Save changes" in Cortex.');

  /* ---------- pickers ---------- */
  async function openList(input, text) {
    input.focus(); press(input);
    setNative(input, text);
    return await waitFor(function () {
      var id = input.getAttribute('aria-controls');
      var box = id && document.getElementById(id);
      var opts = Array.from((box || document).querySelectorAll('[role=option]')).filter(function (o) { return o.offsetParent !== null || o.getClientRects().length; });
      return opts.length ? opts : null;
    }, 2500) || [];
  }
  function closeList(input) { input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })); }
  function groupOf(opt) { var g = opt.closest('[role=group]'); var l = g && g.querySelector('[role=presentation]'); return l ? l.textContent.trim() : ''; }
  async function pickDriver(row, name) {
    var opts = await openList(row.input, name);
    var key = norm(name);
    var opt = opts.find(function (o) { return norm(o.getAttribute('aria-label') || o.textContent) === key; }) ||
      opts.find(function (o) { return norm((o.querySelector('strong') || o).textContent) === key; });
    if (!opt) { setNative(row.input, ''); closeList(row.input); return { ok: false, why: 'not found in the Cortex driver list (check the spelling)' }; }
    if (/overlapping/i.test(groupOf(opt))) { setNative(row.input, ''); closeList(row.input); return { ok: false, why: 'already on an overlapping block in Cortex' }; }
    press(opt);
    var cur = row.input.parentElement && row.input.parentElement.querySelector('[mdn-select-value]');
    var ok = await waitFor(function () { return cur && norm(cur.textContent) === key; }, 2000);
    return ok ? { ok: true } : { ok: false, why: 'Cortex did not take the pick' };
  }
  async function pickVan(row, w) {
    if (!row.van) return { ok: false, why: 'no vehicle box on this row' };
    var search = w.vanNo ? '#' + w.vanNo : w.van;
    var opts = await openList(row.van, search);
    var first = function (o) { var p = o.querySelector('p'); return (p ? p.textContent : o.textContent).trim(); };
    var opt = (w.vanNo && opts.find(function (o) { return new RegExp('^#' + String(w.vanNo).replace(/\D/g, '') + '\\b').test(first(o)); })) ||
      (w.van && opts.find(function (o) { return norm(first(o)).indexOf(norm(w.van)) >= 0; }));
    if (!opt && w.van && w.vanNo) { setNative(row.van, w.van); await sleep(300); opts = Array.from(document.querySelectorAll('[role=option]')); opt = opts.find(function (o) { return norm(first(o)).indexOf(norm(w.van)) >= 0; }); }
    if (!opt) { setNative(row.van, ''); closeList(row.van); return { ok: false, why: (w.vanNo ? '#' + w.vanNo + ' ' : '') + (w.van || '') + ' not in the Cortex van list' }; }
    var label = first(opt);
    press(opt);
    var cur = row.van.parentElement && row.van.parentElement.querySelector('[mdn-select-value]');
    var ok = await waitFor(function () { return cur && norm(cur.textContent) === norm(label); }, 2000);
    return ok ? { ok: true, label: label } : { ok: false, why: 'Cortex did not take ' + label };
  }
})();
