#!/usr/bin/env node
/* Reminder compile, CDF part: parse a saved READ-ONLY Slack channel read into today's high-risk CDF rows.
     node pipeline/slack-cdf.js DII5 <slack-read.txt> [--day YYYY-MM-DD]
   <slack-read.txt> = the text the Slack connector returned for the channel in settings.cdfSources[ST] (newest first, any length).
   DII4 has no CDF source yet (settings.cdfSources.DII4 = null): run with no file and it records "no source".
   Writes runs/<date>/cdf-<ST>.json. Prints a one-line summary. */
'use strict';
const fs = require('fs'), path = require('path');
const L = require('./lib.js'), C = L.C;
const a = process.argv.slice(2), st = a[0], file = a[1] && !a[1].startsWith('--') ? a[1] : null;
const opt = (k, d) => { const i = a.indexOf('--' + k); return i < 0 ? d : a[i + 1]; };
if (!C.STATIONS[st]) { console.error('usage: slack-cdf.js DII5|DII4 <slack-read.txt>'); process.exit(2); }
const S = L.settings(), src = S.cdfSources && S.cdfSources[st], day = opt('day', L.today(st));
const out = path.join(L.runDir(day), 'cdf-' + st + '.json');
if (!src) { fs.writeFileSync(out, JSON.stringify({ station: st, day, source: null, checkedAt: Date.now(), posts: 0, latestPostAt: null, rows: [] })); console.log('CDF ' + st + ': no CDF source configured (DII4 gets pickups and first-leg/hub only).'); process.exit(0); }
if (!file || !fs.existsSync(file)) { console.error('CDF ' + st + ': save the Slack read of ' + src.name + ' (' + src.channelId + ') to a file and pass its path'); process.exit(3); }
let rawText = fs.readFileSync(file, 'utf8');
// Dec 14 2026: accept a connector JSON dump ({"messages":"..."}) as well as plain text
if (/^\s*\{/.test(rawText)) { try { const j = JSON.parse(rawText); if (typeof j.messages === 'string') rawText = j.messages; } catch (e) {} }
const msgs = C.splitSlackMessages(rawText);
const res = C.cdfForDay(msgs, st, day, src.risks);
fs.writeFileSync(out, JSON.stringify(Object.assign({ station: st, day, source: src.name, checkedAt: Date.now() }, res)));
console.log('CDF ' + st + ' ' + day + ': ' + res.posts + ' poor-delivery post(s) today' + (res.latestPostAt ? ' (latest ' + C.clock(res.latestPostAt, C.STATIONS[st].tz) + ' ' + C.STATIONS[st].zone + ')' : '') + ', ' + res.rows.length + ' ' + src.risks.join('/') + '-risk stop(s): ' + res.rows.map(r => r.route + ' stop ' + r.stop).join(', ') + ' (' + msgs.length + ' messages read) -> ' + out);
