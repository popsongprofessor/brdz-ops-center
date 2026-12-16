#!/usr/bin/env node
/* Turn a saved FleetOS collector dump into complete rows.
   Today's live dump (Dec 7 2026) was 106 rows: 53 pinned-pane fragments (no dte/soc,
   "name" is Distance-to-Empty + SoC digits, e.g. 155100) followed by 53 main-pane
   rows that already have dte/soc/charging/lastContact and a 6-digit Name.
   Pairing those "names" onto the data rows would be wrong. This keeps the complete
   rows, copies Name into vin6 when vin6 is blank, and drops the fragments.
   If complete rows lacked a VIN-like name and the fragments had one that is not
   DTE+SoC, they would be paired by index. That path is not used on today's file.
   Usage: node fix-fleetos-rows.js <in.json> [out.json]
   Or: require('./fix-fleetos-rows.js').fix(obj) */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.fixFleetosRows = factory();
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  function vinDigits(s) { return String(s == null ? '' : s).replace(/\D/g, '').slice(-6); }
  function looksVin(s) { var d = vinDigits(s); return d.length >= 4 && d.length <= 6; }
  function hasCharge(r) {
    return !!(String(r && r.dte || '').trim() || String(r && r.soc || '').trim() ||
              String(r && r.lastContact || '').trim() || String(r && r.charging || '').trim());
  }
  function dteSocDigits(r) {
    var d = String(r && r.dte == null ? '' : r.dte).replace(/\D/g, '');
    var s = String(r && r.soc == null ? '' : r.soc).replace(/\D/g, '');
    return (d + s).slice(-6);
  }
  function nameIsDteSoc(name, data) {
    if (!name || !data) return false;
    var dteSoc = dteSocDigits(data);
    return name === dteSoc || !!(dteSoc && name.slice(-dteSoc.length) === dteSoc);
  }
  function finish(d, name, vin6) {
    if (!vin6 && looksVin(name)) vin6 = name;
    return { name: name || '', vin6: vin6 || '', dte: d.dte, soc: d.soc, charging: d.charging, lastContact: d.lastContact };
  }
  /* Dec 8 2026 live shape (FleetOS grid changed): the captured fields are shifted.
       name/vin6    = pinned-pane digits: Distance-to-Empty + State of Charge (e.g. 155100 = 155 mi + 100%), or junk
       dte          = the van's 6-digit identifier (Name)
       soc          = Charging Status
       charging     = Distance to Empty ("155 mi")
       lastContact  = Latitude, Longitude  (never kept: van GPS)
     Detected by content: dte has no unit and is 4-6 digits, charging is "<n> mi", soc is a charging-status word,
     lastContact is a coordinate pair. The known shape (Dec 7) is returned untouched. */
  var STATUS_RE = /charging|ready|error|stopped|unavailable|not\s|complete|idle|pending/i;
  var GPS_RE = /^\s*-?\d{1,3}\.\d+\s*,\s*-?\d{1,3}\.\d+\s*$/;
  function isShifted(r) {
    var dte = String(r && r.dte == null ? '' : r.dte).trim();
    return /^\d{4,6}$/.test(dte) && /\d\s*mi\b/i.test(String(r.charging || '')) && STATUS_RE.test(String(r.soc || '')) && GPS_RE.test(String(r.lastContact || ''));
  }
  function socFromPinned(pinned, dteMi) {
    var p = String(pinned || '').replace(/\D/g, ''), d = String(dteMi || '').replace(/\D/g, '');
    if (!p || !d || p.length <= d.length || p.slice(0, d.length) !== d) return '';
    var soc = p.slice(d.length);
    return /^\d{1,3}$/.test(soc) && +soc <= 100 ? soc + '%' : '';
  }
  function unshift(r, readAt) {
    var vin = String(r.dte).replace(/\D/g, '').slice(-6), dte = String(r.charging || '').trim();
    return { name: vin, vin6: vin, dte: dte, soc: socFromPinned(r.name, dte), charging: String(r.soc || '').trim(), lastContact: readAt || '' };
  }
  function fix(input) {
    var readAt = input && input.readAt, showing = input && input.showing;
    var rows = Array.isArray(input) ? input : (input && input.rows) || [];
    var shifted = 0, socMissing = 0;
    rows = rows.map(function (r) { if (isShifted(r)) { shifted++; return unshift(r, readAt); } return r; });
    rows.forEach(function (r) { if (r && r.soc === '') socMissing++; });
    var complete = rows.filter(hasCharge);
    var incomplete = rows.filter(function (r) { return !hasCharge(r); });
    var usedPairing = false, droppedAsDteSoc = 0, out;
    if (incomplete.length && complete.length && incomplete.length === complete.length) {
      out = complete.map(function (d, i) {
        var p = incomplete[i] || {};
        var name = vinDigits(d.name), vin6 = d.vin6 || '';
        var pinName = vinDigits(p.name), pinVin = p.vin6 || '';
        if (nameIsDteSoc(pinName, d)) droppedAsDteSoc++;
        if ((!looksVin(name) || nameIsDteSoc(name, d)) && looksVin(pinName) && !nameIsDteSoc(pinName, d)) {
          name = pinName; usedPairing = true;
        }
        if (!vin6 && looksVin(pinVin) && !nameIsDteSoc(pinVin, d)) { vin6 = pinVin; usedPairing = true; }
        return finish(d, name, vin6);
      });
    } else {
      out = (complete.length ? complete : rows).filter(hasCharge).map(function (d) {
        return finish(d, vinDigits(d.name), d.vin6 || '');
      });
    }
    var nextShowing = showing != null ? showing : out.length;
    return {
      readAt: readAt || '',
      showing: nextShowing,
      rows: out,
      meta: {
        inputRows: rows.length,
        completeRows: complete.length,
        shiftedRowsFixed: shifted,
        socMissing: socMissing,
        incompleteRows: incomplete.length,
        usedPairing: usedPairing,
        droppedPinnedNamesAsDteSoc: droppedAsDteSoc,
        pairedByIndex: !!(incomplete.length && complete.length && incomplete.length === complete.length)
      }
    };
  }
  return { fix: fix, hasCharge: hasCharge, nameIsDteSoc: nameIsDteSoc };
});

if (require.main === module) {
  var fs = require('fs');
  var src = process.argv[2], dest = process.argv[3];
  if (!src) { console.error('usage: node fix-fleetos-rows.js <in.json> [out.json]'); process.exit(2); }
  var input = JSON.parse(fs.readFileSync(src, 'utf8'));
  var out = module.exports.fix(input);
  var text = JSON.stringify({ readAt: out.readAt, showing: out.showing, rows: out.rows }, null, 2) + '\n';
  if (dest) fs.writeFileSync(dest, text);
  else process.stdout.write(text);
  console.error(JSON.stringify({ ok: true, showing: out.showing, rows: out.rows.length, meta: out.meta, wrote: dest || 'stdout' }));
}
