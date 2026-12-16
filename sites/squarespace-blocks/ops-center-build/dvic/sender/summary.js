#!/usr/bin/env node
/* DVIC text sender, end-of-station summary for Clifford (chat).   node sender/summary.js DII5|DII4 [--always] [--final]
   Prints "SUMMARY START" ... "SUMMARY END" with the message text (names, route, van last 4, seconds, who pressed Send, time, result; NO phone numbers), then marks those texts as reported.
   Only texts not reported yet are listed. --always prints a one-line "no texts" message when there are none, once a day per station (the scheduled station summaries; safe to call on every run); without it nothing is printed when there is nothing to report
   (the final sweep for late texts). Exit 0. */
'use strict';
const S = require('./store.js'), L = S.L;
const a = process.argv.slice(2), st = a[0], always = a.includes('--always'), final = a.includes('--final');
if (!['DII5', 'DII4'].includes(st)) { console.log('usage: summary.js DII5|DII4 [--always] [--final]'); process.exit(0); }
const tz = st === 'DII4' ? 'America/Chicago' : 'America/New_York', zone = st === 'DII4' ? 'CT' : 'ET';
if (!S.acquireLock()) { console.log('BUSY: another sender step is running; run the summary again in a minute'); process.exit(0); }
const now = L.nowMs(), day = S.etDay(now), state = S.loadState(day);
const clock = ms => new Intl.DateTimeFormat('en-US', { timeZone: tz, hour: 'numeric', minute: '2-digit' }).format(new Date(ms));
const items = Object.keys(state.texts).map(id => Object.assign({ id }, state.texts[id])).filter(t => t.station === st && !t.reported && t.status !== 'sending').sort((x, y) => x.claimedAt - y.claimedAt);
const who = t => t.driver + ' (' + (t.sweeper ? 'sweeper' : t.route || 'no route') + (t.vin4 ? ', van ' + t.vin4 : '') + (t.seconds !== '' && t.seconds !== undefined ? ', ' + t.seconds + 's' : '') + ')';
const sent = items.filter(t => t.status === 'sent'), unconf = items.filter(t => t.status === 'unknown'), bad = items.filter(t => t.status === 'failed');
const pending = Object.keys(state.texts).filter(id => state.texts[id].station === st && state.texts[id].status === 'sending').length;
if (!items.length && (!always || (state.summarized || {})[st])) { console.log('NOTHING TO REPORT'); process.exit(0); }   // --always prints the empty one-liner only once a day
const lines = [];
const head = final ? 'Late DVIC under-90 texts at ' + st : 'DVIC under-90 texts at ' + st + ' today';
if (!items.length) lines.push(head + ': none were sent.');
else {
  lines.push(head + ' (as of ' + clock(now) + ' ' + zone + '): ' + sent.length + ' sent' + (unconf.length ? ', ' + unconf.length + ' not confirmed' : '') + (bad.length ? ', ' + bad.length + ' not sent' : '') + '.');
  sent.forEach(t => lines.push('• ' + who(t) + ' · sent ' + clock(t.doneAt || t.claimedAt) + (t.requestedBy ? ' by ' + t.requestedBy : '')));
  unconf.forEach(t => lines.push('• NOT CONFIRMED (it may or may not have gone out; check the Operations inbox in Quo): ' + who(t) + (t.requestedBy ? ' · requested by ' + t.requestedBy : '')));
  bad.forEach(t => lines.push('• NOT SENT: ' + who(t) + ' · ' + (t.detail || 'failed')));
}
if (pending) lines.push(pending + ' text(s) still waiting for a Quo confirmation; they will be in the next report.');
console.log('SUMMARY START'); lines.forEach(l => console.log(l)); console.log('SUMMARY END');
items.forEach(t => { state.texts[t.id].reported = true; });
if (!final) { state.summarized = state.summarized || {}; state.summarized[st] = now; }
S.saveState(state);
