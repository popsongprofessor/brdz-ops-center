/* Run in Lucy's signed-in Rivian FleetOS tab at https://business.rivian.com/vehicles/tracker after
   "Showing N vehicles" (or "Showing N / N vehicles") appears and Rows per page = 100
   (page through if N > 100; run once per page and concatenate).

   Dec 12 2026 live layout (MUI DataGrid), read by column, never by position:
   - Every column header is [role=columnheader] with data-field (vin, name, remainingRange, chargerState, charge,
     mileage, ..., latLon, lastUpdatedAt, ...). The pinned VIN header (data-field="vin") sits OUTSIDE any [role=row],
     so the header [role=row] only holds columns 2..18. (The old positional reader missed it and shifted every column,
     which put Charging Status in "soc" -> "?%" on the map.)
   - Each vehicle is TWO [role=row] elements that share data-id (and aria-rowindex): a pinned-left row with one cell
     [role=gridcell][data-field="vin"] ("<17-char VIN>\n\n111 mi / 82%"), and a scrollable row with the other cells.
     Rows are grouped by data-id (fallback aria-rowindex / data-rowindex) and cells are read by data-field:
       name           -> Name (6-digit van id)
       remainingRange -> Distance to Empty ("111 mi")
       charge         -> State of Charge ("82%")
       chargerState   -> Charging Status ("Ready to Charge")
       lastUpdatedAt  -> Last Contact ("Dec 12, 2026 9:28 PM")
     If a cell has no data-field, it is matched by aria-colindex against the header's aria-colindex.
   - latLon (GPS) and mileage are NEVER read.
   Older / non-MUI table layouts (no data-field and no aria-colindex on the cells) keep the previous positional reader below.
   Read-only DOM read. Leaves the "BRDZ - BIG RED LOGISTICS" fleet filters as they are.
   Never starts/stops charging. Latitude/Longitude, Mileage and everything else are NOT read. */
(function () {
  var rows = Array.prototype.slice.call(document.querySelectorAll('[role=row]'));
  if (!rows.length) return JSON.stringify({ error: 'no grid rows (sign-in page or still loading?)' });
  var shownM = document.body.innerText.match(/Showing\s+(\d+)(?:\s*\/\s*(\d+))?\s+vehicles/i);
  var shown = shownM ? +(shownM[2] || shownM[1]) : null;

  function txt(el) { return String(el && (el.innerText != null ? el.innerText : el.textContent) || ''); }

  /* ---------- MUI DataGrid path: columns identified by data-field / aria-colindex ---------- */
  var KNOWN = { vin: 'vin', name: 'name', remainingRange: 'dte', chargerState: 'chg', charge: 'soc', lastUpdatedAt: 'lc' };
  var HEAD_RE = { vin: /^vin\b/i, name: /^name\b/i, dte: /distance to empty|\brange\b/i, chg: /charging status|charger/i, soc: /state of charge|charge level|battery/i, lc: /last contact|last updated|last seen/i };
  var allCells = Array.prototype.slice.call(document.querySelectorAll('[role=gridcell],[role=cell]'));
  var muiCells = allCells.filter(function (c) { return c.hasAttribute('data-field'); });
  var idxCells = allCells.filter(function (c) { return c.hasAttribute('aria-colindex'); });
  if (muiCells.length || idxCells.length) {
    var headers = Array.prototype.slice.call(document.querySelectorAll('[role=columnheader]'));
    // colMap: logical column -> { field, colindex }
    var colMap = {};
    Object.keys(HEAD_RE).forEach(function (k) {
      var h = null, i;
      for (i = 0; i < headers.length && !h; i++) { var f = headers[i].getAttribute('data-field'); if (f && KNOWN[f] === k) h = headers[i]; }
      for (i = 0; i < headers.length && !h; i++) { if (HEAD_RE[k].test(txt(headers[i]).trim())) h = headers[i]; }
      if (h) colMap[k] = { field: h.getAttribute('data-field') || '', colindex: h.getAttribute('aria-colindex') || '' };
      else {
        // header not rendered: fall back to the known MUI field name if such a cell exists
        var kf = Object.keys(KNOWN).filter(function (f) { return KNOWN[f] === k; })[0];
        if (kf && muiCells.some(function (c) { return c.getAttribute('data-field') === kf; })) colMap[k] = { field: kf, colindex: '' };
      }
    });
    var missing = ['dte', 'soc', 'lc'].filter(function (k) { return !colMap[k]; });
    if (!colMap.name && !colMap.vin) missing.push('name/vin');
    if (missing.length) return JSON.stringify({ error: 'missing columns', missing: missing, head: headers.map(function (h) { return (h.getAttribute('data-field') || '') + ':' + txt(h).trim(); }) });

    function cellFor(cells, spec) {
      if (!spec) return null;
      var i, c;
      if (spec.field) for (i = 0; i < cells.length; i++) { c = cells[i]; if (c.getAttribute('data-field') === spec.field) return c; }
      if (spec.colindex) for (i = 0; i < cells.length; i++) {
        c = cells[i];
        if (c.getAttribute('aria-colindex') !== spec.colindex) continue;
        // never take a cell that belongs to a different known column, and never GPS / mileage
        var f = c.getAttribute('data-field');
        if (f && f !== spec.field) continue;
        return c;
      }
      return null;
    }
    function val(cells, k) { var c = cellFor(cells, colMap[k]); return c ? txt(c).trim() : ''; }

    // group body rows by data-id (fallback aria-rowindex / data-rowindex)
    var groups = [], seen = {};
    rows.forEach(function (r, i) {
      if (r.querySelector('[role=columnheader]')) return;
      var id = r.getAttribute('data-id');
      var key = id != null && id !== '' ? 'id:' + id : (r.getAttribute('aria-rowindex') || r.getAttribute('data-rowindex') ? 'ri:' + (r.getAttribute('aria-rowindex') || r.getAttribute('data-rowindex')) : 'n:' + i);
      var g = seen[key];
      if (!g) { g = seen[key] = { cells: [] }; groups.push(g); }
      Array.prototype.slice.call(r.querySelectorAll('[role=gridcell],[role=cell]')).forEach(function (c) {
        var f = c.getAttribute('data-field') || '';
        if (f === 'latLon' || f === 'mileage') return;          // never read GPS / mileage
        if (g.cells.indexOf(c) < 0) g.cells.push(c);
      });
    });

    var out = [];
    groups.forEach(function (g) {
      if (!g.cells.length) return;
      var vinCell = cellFor(g.cells, colMap.vin), vin6 = '';
      if (vinCell) {
        var first = txt(vinCell).split(/\r?\n/).map(function (s) { return s.trim(); }).filter(Boolean)[0] || '';
        vin6 = first.replace(/\W/g, '').slice(-6);
      }
      var name = val(g.cells, 'name').replace(/\D/g, '');
      if (name.length > 6) name = name.slice(-6);
      if (!name) name = vin6;
      if (!vin6 && /^\d{4,6}$/.test(name)) vin6 = name;
      var rec = { name: name, vin6: vin6, dte: val(g.cells, 'dte'), soc: val(g.cells, 'soc'), charging: val(g.cells, 'chg'), lastContact: val(g.cells, 'lc') };
      if (!rec.name && !rec.vin6 && !rec.dte && !rec.soc) return;   // filler / skeleton row
      out.push(rec);
    });
    if (!out.length) return JSON.stringify({ error: 'no vehicle rows read', layout: 'mui' });
    return JSON.stringify({ readAt: new Date().toISOString(), showing: shown, rows: out });
  }

  /* ---------- legacy positional path (older / non-MUI table layouts) ---------- */
  function cells(r) { return Array.prototype.slice.call(r.querySelectorAll('[role=columnheader],[role=cell],[role=gridcell]')).map(function (c) { return c.innerText.trim(); }); }
  function rowIndex(r) { return r.getAttribute('aria-rowindex') || r.getAttribute('data-rowindex') || ''; }

  // Merge fragments that share an aria-rowindex (pinned + main pane).
  var groups = [], seen = {};
  rows.forEach(function (r, i) {
    var id = rowIndex(r), g;
    if (id && seen[id] != null) g = groups[seen[id]];
    else { g = { head: false, texts: [] }; if (id) seen[id] = groups.length; groups.push(g); }
    if (r.querySelector('[role=columnheader]')) g.head = true;
    cells(r).forEach(function (t) { if (t && g.texts.indexOf(t) < 0) g.texts.push(t); });
  });

  var head = null, body = [];
  groups.forEach(function (g) { if (g.head && !head) head = g.texts.map(function (h) { return h.toLowerCase(); }); else if (!g.head) body.push(g.texts); });
  if (!head) return JSON.stringify({ error: 'no header row' });
  function col(re) { for (var k = 0; k < head.length; k++) if (re.test(head[k])) return k; return -1; }
  var ix = { name: col(/^name\b/), vin: col(/^vin\b/), dte: col(/distance to empty/), soc: col(/state of charge/), chg: col(/charging status/), lc: col(/last contact/) };
  if (ix.name < 0 || ix.dte < 0 || ix.soc < 0 || ix.lc < 0) return JSON.stringify({ error: 'missing columns', head: head });

  function vinDigits(s) { return String(s == null ? '' : s).replace(/\D/g, '').slice(-6); }
  function looksVin(s) { var d = vinDigits(s); return d.length >= 4 && d.length <= 6; }
  function recFrom(c) {
    return {
      name: vinDigits(c[ix.name] || ''),
      vin6: ix.vin >= 0 ? String(c[ix.vin] || '').replace(/\W/g, '').slice(-6) : '',
      dte: c[ix.dte], soc: c[ix.soc],
      charging: ix.chg >= 0 ? c[ix.chg] : '',
      lastContact: c[ix.lc]
    };
  }
  function hasCharge(r) {
    return !!(String(r.dte || '').trim() || String(r.soc || '').trim() || String(r.lastContact || '').trim() || String(r.charging || '').trim());
  }
  function dteSocDigits(r) {
    var d = String(r.dte == null ? '' : r.dte).replace(/\D/g, '');
    var s = String(r.soc == null ? '' : r.soc).replace(/\D/g, '');
    return (d + s).slice(-6);
  }
  function nameIsDteSoc(name, data) {
    if (!name || !data) return false;
    var dteSoc = dteSocDigits(data);
    return name === dteSoc || (dteSoc && name.slice(-dteSoc.length) === dteSoc);
  }

  var raw = body.map(recFrom);
  var complete = raw.filter(hasCharge);
  var incomplete = raw.filter(function (r) { return !hasCharge(r); });
  var out;
  if (incomplete.length && complete.length && incomplete.length === complete.length) {
    out = complete.map(function (d, i) {
      var p = incomplete[i] || {};
      var name = d.name, vin6 = d.vin6 || '';
      if ((!looksVin(name) || nameIsDteSoc(name, d)) && looksVin(p.name) && !nameIsDteSoc(p.name, d)) name = p.name;
      if (!vin6 && looksVin(p.vin6) && !nameIsDteSoc(p.vin6, d)) vin6 = p.vin6;
      if (!vin6 && looksVin(name)) vin6 = name;
      return { name: name, vin6: vin6, dte: d.dte, soc: d.soc, charging: d.charging, lastContact: d.lastContact };
    });
  } else {
    out = complete.length ? complete : raw;
    out = out.map(function (d) {
      var vin6 = d.vin6 || (looksVin(d.name) ? d.name : '');
      return { name: d.name, vin6: vin6, dte: d.dte, soc: d.soc, charging: d.charging, lastContact: d.lastContact };
    });
  }
  out = out.filter(hasCharge);

  return JSON.stringify({ readAt: new Date().toISOString(), showing: shown, rows: out });
})();
