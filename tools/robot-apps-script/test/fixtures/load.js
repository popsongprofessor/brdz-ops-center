// Loads the 12/10/2026 snapshot of the scorecard (read with the Sheets connector) the way Apps Script's getValues() returns it:
// date cells become local-midnight Date objects (America/Detroit when run with TZ=America/Detroit).
// Pass the sandbox's Date constructor when the code runs in a vm context (cross-realm `instanceof Date` fails otherwise).
const T = require('./tabs.json'), S = require('./settings.json'), L = require('./logs-tabs.json');
const RDF = require('./routedays-full.json'), SQW = require('./sq-weekly.json');
let D = Date;
const toDate = v => (typeof v === 'number' ? (() => { const u = new Date(Date.UTC(1899, 11, 30) + v * 864e5); return new D(u.getUTCFullYear(), u.getUTCMonth(), u.getUTCDate()); })() : v);
function dates(rows, cols, headerRow = 0) {
  const h = rows[headerRow]; const idx = cols.map(c => typeof c === 'number' ? c : h.indexOf(c)).filter(i => i > -1);
  return rows.map((r, i) => i <= headerRow ? r : r.map((v, j) => idx.includes(j) ? toDate(v) : v));
}
module.exports = (DateCtor) => { D = DateCtor || Date; return {
  drivers: T.drivers,
  routeDays: dates(RDF, ['Date', 'Week Start']),
  routeDays9: dates(T.routeDays, ['Date', 'Week Start']),
  sqWeekly: dates(SQW, ['Week Start']),
  nineDetail: dates(T.nineDetail, ['Week Start']),
  settings: S,
  reliabilityLog: dates(L.reliabilityLog, ['Date', 'Week Start']),
  awarenessLog: dates(L.awarenessLog, [0], 3)
}; };
