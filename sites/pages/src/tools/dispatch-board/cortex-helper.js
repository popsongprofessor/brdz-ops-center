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
  var SUFFIX = /^(jr|sr|ii|iii|iv|v)$/;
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
  /* Clifford Dec 17 2026: never put Cycle 1 drivers on Cycle 0 blocks. Cycle 0 = waves that start before 9:00 AM. */
  var C0_BEFORE = 9 * 60;
  var waves = Array.from(document.querySelectorAll('[role=button][aria-controls]')).map(function (h) {
    var body = document.getElementById(h.getAttribute('aria-controls')); var m = /(\d{1,2}):(\d{2})\s*(AM|PM)/i.exec(h.textContent || '');
    if (!body || !m) return null; var min = (+m[1] % 12) * 60 + +m[2] + (/pm/i.test(m[3]) ? 720 : 0);
    return { body: body, label: m[0], min: min };
  }).filter(Boolean);
  function waveOf(el) { for (var i = 0; i < waves.length; i++) if (waves[i].body.contains(el)) return waves[i]; return null; }
  var rows = daInputs().filter(function (input) { var w = waveOf(input); return !w || w.min >= C0_BEFORE; }).map(function (input) {
    var tr = input.closest('tr');
    var tds = tr ? tr.querySelectorAll('td') : [];
    var svc = tds[1] ? tds[1].textContent.trim() : '';
    var current = valueText(input);
    if (/^select da$/i.test(current)) current = '';
    return { tr: tr, input: input, van: tr && tr.querySelector('input[aria-label="Select vehicle"]'), svc: svc, kind: kindOf(svc), current: current, route: tds[0] ? tds[0].textContent.trim() : '' };
  });
  var c0Waves = waves.filter(function (w) { return w.min < C0_BEFORE; }).map(function (w) { return w.label; });
  if (c0Waves.length) log('Skipping Cycle 0 wave' + (c0Waves.length > 1 ? 's' : '') + ': ' + c0Waves.join(', '), '#555');
  var want = payload.rows.map(function (r) { return Object.assign({}, r, { key: norm(r.driver), done: false }); });
  var byKey = {}; want.forEach(function (w) { byKey[w.key] = w; });
  /* Night roster: nursery drivers are rostered on Extra large / Large blocks; Cortex turns them into Nursery routes at 7 PM.
     If Nursery blocks already exist, a nursery driver may also take one. */
  var fits = function (w, row) { return row.kind === w.kind || (w.kind === 'Gas' ? /^(XL|L|CDV)$/.test(row.kind) : false) || (row.kind === 'Nursery' && w.nursery && /^(XL|L|Nursery)$/.test(w.kind)); };

  // 1) drivers already on a matching block stay there
  rows.forEach(function (row) {
    var w = row.current && (byKey[norm(row.current)] || want.find(function (x) { return !x.done && matchDriver([{ getAttribute: function () { return row.current; } }], x.driver); }));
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
  function matchDriver(opts, name) {
    var key = norm(name), exact = opts.filter(function (o) { return norm(optName(o)) === key; });
    if (exact.length) return exact[0];
    var p = nameParts(name), first = p[0], last = p[p.length - 1];
    var loose = opts.filter(function (o) { var q = nameParts(optName(o)); return q[0] === first && q[q.length - 1] === last; });
    return loose.length === 1 ? loose[0] : null;
  }
  async function search(input, text, find) {
    input.focus(); press(input); setNative(input, text);
    return await waitFor(function () { return find(visibleOptions(input)); }, 3000);
  }
  async function pickDriver(row, name) {
    var p = nameParts(name);
    var tries = [name, p[0] + ' ' + p[p.length - 1], p[p.length - 1]];
    var opt = null;
    for (var i = 0; i < tries.length && !opt; i++) opt = await search(row.input, tries[i], function (os) { return matchDriver(os, name); });
    if (!opt) {
      setNative(row.input, ''); closeList(row.input);
      /* Cortex hides a driver who is already staged on another block, e.g. a Cycle 0 row this helper skips. */
      var elsewhere = Array.from(document.querySelectorAll('input[aria-label="Select DA"]')).find(function (inp) { return inp !== row.input && matchDriver([{ getAttribute: function () { return valueText(inp); } }], name); });
      if (elsewhere) { var wv = waveOf(elsewhere); return { ok: false, why: 'already on another block' + (wv ? ' in the ' + wv.label + ' wave' : '') + ': clear that row first' }; }
      return { ok: false, why: 'not found in the Cortex driver list (check the spelling)' };
    }
    if (/overlapping/i.test(groupOf(opt))) { setNative(row.input, ''); closeList(row.input); return { ok: false, why: 'already on an overlapping block in Cortex' }; }
    var got = norm(optName(opt));
    press(opt);
    var ok = await waitFor(function () { return norm(valueText(row.input)) === got; }, 2500);
    return ok ? { ok: true } : { ok: false, why: 'Cortex did not take the pick' };
  }
  async function pickVan(row, w) {
    if (!row.van) return { ok: false, why: 'no vehicle box on this row' };
    var first = function (o) { var pp = o.querySelector('p'); return (pp ? pp.textContent : o.textContent).trim(); };
    var num = String(w.vanNo || '').replace(/\D/g, '');
    var find = function (os) { return (num && os.find(function (o) { return new RegExp('^#' + num + '\\b').test(first(o)); })) || (w.van && os.find(function (o) { return norm(first(o)).indexOf(norm(w.van)) >= 0; })) || null; };
    var opt = null, tries = [num ? '#' + num : '', w.van || ''].filter(Boolean);
    for (var i = 0; i < tries.length && !opt; i++) opt = await search(row.van, tries[i], find);
    if (!opt) { setNative(row.van, ''); closeList(row.van); return { ok: false, why: (num ? '#' + num + ' ' : '') + (w.van || '') + ' not in the Cortex van list' }; }
    var label = first(opt);
    press(opt);
    /* Dec 17 live run: the shown value can carry badges or be cut short, so accept the van number or the name at the start. */
    var nl = norm(label), nn = num ? new RegExp('^#?\\s*' + num + '\\b') : null;
    var ok = await waitFor(function () { var raw = valueText(row.van) || (row.van.closest('td') || {}).textContent || ''; var v = norm(raw); return v && (v.indexOf(nl) === 0 || nl.indexOf(v) === 0 || (nn && nn.test(raw.trim()))); }, 2500);
    return ok ? { ok: true, label: label } : { ok: false, why: 'Cortex did not take ' + label };
  }
})();
