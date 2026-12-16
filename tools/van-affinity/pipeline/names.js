/* Name -> transporter ID matching for Fleet reporterName values. Uses the Driver Ranking Scorecard "Drivers" tab
   (Driver ID, Driver, Legal Name (Associates), Other Names (for matching)). Ambiguous names are left unmatched. */
'use strict';
const { E } = require('./lib.js');
function variants(n) {
  const t = E.normName(n).split(' ').filter(Boolean);
  if (!t.length) return [];
  const v = [t.join(' ')];
  if (t.length > 2) v.push(t[0] + ' ' + t[t.length - 1]);
  if (t.length > 1) v.push('~' + t[0][0] + ' ' + t[t.length - 1]);      // first initial + last
  return v;
}
function buildIndex(driverRows, extra) {
  const idx = {};
  function add(name, tid, station) {
    variants(name).forEach(k => { (idx[k] = idx[k] || new Set()).add(tid + '|' + (station || '')); });
  }
  (driverRows || []).forEach(d => {
    const tid = d['driver id']; if (!tid) return;
    [d['driver'], d['legal name (associates)']].concat(String(d['other names (for matching)'] || '').split(/[;,]/)).forEach(n => { if (n && n.trim()) add(n, tid, d['station']); });
  });
  (extra || []).forEach(x => add(x.name, x.tid, x.station));
  return idx;
}
/* -> tid or '' */
function match(idx, name, station) {
  for (const k of variants(name)) {
    const s = idx[k]; if (!s) continue;
    let ids = [...s].map(x => x.split('|'));
    if (station && ids.length > 1) { const same = ids.filter(x => x[1] === station); if (same.length) ids = same; }
    const uniq = [...new Set(ids.map(x => x[0]))];
    if (uniq.length === 1) return uniq[0];
    return '';                     // ambiguous: do not guess
  }
  return '';
}
module.exports = { buildIndex, match, variants };
