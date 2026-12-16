#!/usr/bin/env node
/* node pipeline/mode.js            -> prints the texting mode
   node pipeline/mode.js live|practice  -> switches it. Switch to live ONLY when Clifford says the reminder texts can go to drivers. */
'use strict';
const fs = require('fs'), path = require('path');
const f = process.env.PR_SETTINGS || path.join(__dirname, '..', 'config', 'settings.json');
const s = JSON.parse(fs.readFileSync(f, 'utf8')), m = process.argv[2];
if (m === 'live' || m === 'practice') { s.mode = m; fs.writeFileSync(f, JSON.stringify(s, null, 2) + '\n'); }
console.log('texting mode: ' + s.mode);
