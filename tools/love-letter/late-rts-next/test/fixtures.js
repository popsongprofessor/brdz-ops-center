// EXAMPLE DATA ONLY: builds sample snapshots with fixed sample clocks (Tue Dec 8 2026). See sample/make-sample.js.
const C = require('../pipeline/late-rts-core.js'), M = require('./sample/make-sample.js');
const DAY = '2026-12-08';
const CLOCK = {
  DII5: { pre: Date.parse('2026-12-08T13:45:00Z'), live: Date.parse('2026-12-08T22:00:00Z') },   // 8:45 AM / 5:00 PM ET
  DII4: { pre: Date.parse('2026-12-08T14:45:00Z'), live: Date.parse('2026-12-08T22:30:00Z') }    // 8:45 AM / 4:30 PM CT
};
function snap(station, mode, opts) {
  opts = opts || {};
  const noStandups = !!opts.noStandups;            // true = station without a sign-out sheet configured
  const b = M.build(station, DAY, mode, CLOCK[station][mode], { noStandups });
  return C.buildSnapshot(b.raw, b.ctx);
}
module.exports = { snap, DAY, CLOCK };
