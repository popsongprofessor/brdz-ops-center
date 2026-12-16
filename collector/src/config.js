'use strict';
// Shared settings for the collector. No secrets here: those live in .env on the Mac mini.
const path = require('path'), os = require('os');

const COMPANY_ID = '46b0bb24-be3c-42d9-8fac-125a799bfdd8';
const STATIONS = {
  DII5: { sa: 'ee398185-5f7b-4242-b63b-7defc3651b01', tz: 'America/New_York', zone: 'ET' },
  DII4: { sa: '010acaed-66b1-44e8-983f-2165ee4604e3', tz: 'America/Chicago', zone: 'CT' }
};
const CORTEX = 'https://logistics.amazon.com';
const routesUrl = (st, day) => `${CORTEX}/operations/execution/dv/routes?provider=ALL_DRIVERS&selectedDay=${day}&serviceAreaId=${STATIONS[st].sa}`;
const FLEET_URL = `${CORTEX}/fleet-management?navMenuVariant=external`;

// Grok's tested tool code, reused as-is so the new collector produces the same output as the old routines.
const LEGACY = path.resolve(__dirname, '..', '..', 'sites', 'squarespace-blocks', 'ops-center-build');

// Sheets the site already reads (unchanged, so the site keeps working).
const SHEETS = {
  dvic: '1ZBR5dROxeGZOSBHVCg_X781gMOyylxXzCDK6qPVm59M'   // "BRDZ DVIC Data": tabs Status + Rows_<station>
};

// Timetable, station-local "H:MM" (24 h). Clifford, 2026-12-16: DVIC at 11:30, 12:00, 12:30, 1:00, 1:30, 2:00 local per station.
const TIMETABLE = [
  { job: 'dvic', stations: ['DII5', 'DII4'], at: ['11:30', '12:00', '12:30', '13:00', '13:30', '14:00'] }
];

const home = p => String(p || '').replace(/^~(?=\/|$)/, os.homedir());
function env(name, dflt) { const v = process.env[name]; return v === undefined || v === '' ? dflt : v; }

module.exports = { COMPANY_ID, STATIONS, CORTEX, routesUrl, FLEET_URL, LEGACY, SHEETS, TIMETABLE, home, env };
