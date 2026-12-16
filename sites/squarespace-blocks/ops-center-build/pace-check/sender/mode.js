#!/usr/bin/env node
/* node sender/mode.js            -> prints the Pace Check texting mode
   node sender/mode.js live|practice -> saves it (live ONLY after Clifford approves Pace Check texting going live) */
'use strict';
const fs = require('fs'), path = require('path');
const f = process.env.PC_SETTINGS || path.join(__dirname, '..', 'config', 'settings.json'), s = JSON.parse(fs.readFileSync(f, 'utf8')), m = process.argv[2];
if (m && m !== 'live' && m !== 'practice') { console.error('usage: mode.js [live|practice]'); process.exit(2); }
if (m) { s.mode = m; s.changedAt = new Date().toISOString(); fs.writeFileSync(f, JSON.stringify(s, null, 2) + '\n'); }
console.log('Pace Check texting mode: ' + s.mode);
