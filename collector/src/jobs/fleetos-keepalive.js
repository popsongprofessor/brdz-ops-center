'use strict';
// Rivian FleetOS keep-alive: every 30 min (6:00 AM to 10:30 PM ET) open the vehicle tracker in the collector profile and close it,
// so the session is not dropped for being idle between morning EDV reads. Clicks nothing; reads nothing but the page address.
const F = require('../fleetos');
const { alertOnce } = require('../alert');
async function run({ browser, log = () => {}, dataDir, alert = alertOnce }) {
  const r = await F.touch(browser);
  log(r.ok ? 'fleetos keep-alive: still signed in' : '*** FLEETOS SIGN-IN NEEDED: run `node src/main.js --signin fleetos` on the Mac mini. ***');
  if (!r.ok) await alert('fleetos-signin', 'Rivian FleetOS signed out. Please sign in again on the Mac mini (EDV charge panel needs it).', { dataDir, log });
  return { fleetosSignIn: !r.ok };
}
module.exports = { run };
