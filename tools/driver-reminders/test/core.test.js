/* Node unit tests for src/core.js (no network). Run: node test/core.test.js */
'use strict';
const fs = require('fs'), path = require('path');
const C = require('../src/core.js');
const results = []; function check(n, ok, x) { results.push({ n, ok: !!ok }); console.log((ok ? 'PASS' : 'FAIL') + ' - ' + n + (x && !ok ? ' :: ' + x : '')); }
const raw = fs.readFileSync(path.join(__dirname, 'fixtures/co-leaders-cdf-posts.txt'), 'utf8');
const msgs = C.splitSlackMessages(raw);
check('splits all 29 fixture messages', msgs.length === 29, msgs.length);
check('every message has a Slack ts', msgs.every(m => m.ts > 1.79e9));

// Dec 11 HIGH RISK post
const d11 = C.cdfForDay(msgs, 'DII5', '2026-12-11', ['high']);
check('Dec 11: one poor-delivery post', d11.posts === 1, d11.posts);
check('Dec 11: 6 high-risk stops', d11.rows.length === 6, d11.rows.map(r => r.route).join());
const cx300 = d11.rows.find(r => r.route === 'CX300');
check('CX300 stop 27 with 4 TBAs', cx300 && cx300.stop === 27 && cx300.tbas.length === 4 && cx300.tbas[0] === 'TBA337418844867', JSON.stringify(cx300));
check('defects parsed (CX311 = 15)', d11.rows.find(r => r.route === 'CX311').defects === 15);
check('latestPostAt = 10:27 AM ET', C.clock(d11.latestPostAt, 'America/New_York') === '10:27 AM', C.clock(d11.latestPostAt, 'America/New_York'));

// "+N more"
const d10 = C.cdfForDay(msgs, 'DII5', '2026-12-10', ['high']);
const cx321 = d10.rows.find(r => r.route === 'CX321');
check('"and 2 more packages" -> more = 2, 4 TBAs listed', cx321 && cx321.more === 2 && cx321.tbas.length === 4, JSON.stringify(cx321));
check('safety alerts ignored (no CX999 row, Dec 10 has 6 stops)', d10.rows.length === 6 && !d10.rows.some(r => r.route === 'CX999'), d10.rows.length);
const d9 = C.cdfForDay(msgs, 'DII5', '2026-12-09', ['high']);
check('collision alert does not count as a CDF post (Dec 9 = 1 post)', d9.posts === 1, d9.posts);

// MEDIUM ignored
const n23 = C.cdfForDay(msgs, 'DII5', '2026-11-23', ['high']);
const n23all = C.cdfForDay(msgs, 'DII5', '2026-11-23', ['high', 'medium']);
check('Nov 23: MEDIUM RISK rows ignored by default', !n23.rows.some(r => r.risk === 'medium') && n23all.rows.some(r => r.risk === 'medium'), n23.rows.length + ' vs ' + n23all.rows.length);
check('Nov 24 (medium only post) -> 0 high-risk rows', C.cdfForDay(msgs, 'DII5', '2026-11-24').rows.length === 0);
const p = C.parseCdfPost('Below are 2 delivery addresses where customers have had poor delivery experiences.\nCYCLE_1\nCX239, Stop 183 | AID: USC4833125599 | # Packages: TBA336529101633');
check('unlabeled (old) post rows are risk "unlabeled"', p.length === 1 && p[0].risk === 'unlabeled' && p[0].stop === 183);
check('a non-CDF post parses to nothing', C.parseCdfPost('Urgent DSP Safety Action Needed: CX100, Stop 5 | x').length === 0);
check('wrong day -> no rows', C.cdfForDay(msgs, 'DII5', '2026-12-12').rows.length === 0);

// TBA formatting
check('DII5 shows last 6 digits', C.tbaDisplay('DII5', 'TBA337418844867') === '844867');
check('DII4 shows the entire TBA', C.tbaDisplay('DII4', 'TBA337418844867') === 'TBA337418844867');
check('pkgText DII5 multi + more', C.pkgText('DII5', ['TBA337418844867', 'TBA337423752383'], 2) === 'pkgs ending 844867, 752383 +2 more', C.pkgText('DII5', ['TBA337418844867', 'TBA337423752383'], 2));
check('pkgText DII4 single', C.pkgText('DII4', ['TBA337418844867'], 0) === 'pkg TBA337418844867');

// phones
check('maskPhone -> •••-•••-0148', C.maskPhone('(574) 555-0148') === '\u2022\u2022\u2022-\u2022\u2022\u2022-0148', C.maskPhone('(574) 555-0148'));
check('maskPhone of nothing is empty', C.maskPhone('') === '');
check('normalizePhone valid -> E.164', C.normalizePhone('(555) 555-0100') === '+16163334085');
check('normalizePhone rejects short / N11', C.normalizePhone('555-0148') === null && C.normalizePhone('(555) 555-0103') === null);
check('last4', C.last4('+15745550148') === '0148');

// messages
const reasons = [{ kind: 'cdf', stop: 27, tbas: ['TBA337418844867'], more: 0 }, { kind: 'pickup', stop: 27, count: 2, sub: 'locker', pe: Date.UTC(2026, 11, 11, 19, 55) }, { kind: 'hub', stop: 3, pkgs: 5, pe: Date.UTC(2026, 11, 11, 15, 30) }];
const m5 = C.buildMessage('DII5', 'CX300', reasons);
const lines = m5.split('\n');
check('combined message: intro + hub + pickup + cdf + outro in that order', lines.length === 5 && /^BRDZ Dispatch - CX300/.test(lines[0]) && /First-leg\/hub delivery at stop 3 \(5 pkgs\), planned around 10:30 AM/.test(lines[1]) && /Pickup at stop 27 \(2 pickups, locker\), planned around 2:55 PM/.test(lines[2]) && /High-risk CDF at stop 27 \(pkg ending 844867\)/.test(lines[3]) && lines[4] === 'Questions? Call dispatch.', m5);
check('CDF wording: handle with care, right address, customer notes, respecting the property', /handle with care, make sure it goes to the right address, and follow all customer notes while respecting the property/.test(m5));
const m4 = C.buildMessage('DII4', 'CX170', [{ kind: 'cdf', stop: 9, tbas: ['TBA337418844867'], more: 0 }]);
check('DII4 message carries the full TBA', /pkg TBA337418844867/.test(m4), m4);
check('DII4 planned times in CT', /9:30 AM/.test(C.buildMessage('DII4', 'CX170', [{ kind: 'hub', stop: 2, pkgs: 1, pe: Date.UTC(2026, 11, 11, 15, 30) }])));
check('done reasons left out of the text', !/Pickup/.test(C.buildMessage('DII5', 'CX1', [{ kind: 'pickup', stop: 5, count: 1, done: true }, { kind: 'hub', stop: 2, pkgs: 1 }])));
check('all reasons done -> empty message', C.buildMessage('DII5', 'CX1', [{ kind: 'pickup', stop: 5, count: 1, done: true }]) === '');
check('message is plain GSM text (no bullets/emoji)', C.segments(m5) === Math.ceil(m5.length / 153));
check('segments: 160 chars = 1, 161 = 2, unicode 71 = 2', C.segments('a'.repeat(160)) === 1 && C.segments('a'.repeat(161)) === 2 && C.segments('\u2022'.repeat(71)) === 2);
check('stop 1 (station load) is never a reason', C.stopReasons({ seq: 1, pickup: true }).length === 0);
check('store stops only when includeStore', C.stopReasons({ seq: 3, store: true }).length === 0 && C.stopReasons({ seq: 3, store: true }, { includeStore: true })[0].kind === 'store');

// compile
const capture = { capturedAt: 1, routes: [
  { code: 'CX300', tid: 'T1', driver: 'Example Driver A', stops: [{ seq: 3, pickup: true, sub: 'locker', pickups: 2, pkgs: 1, pe: 1, done: false }], all: [[27, 2, 0]] },
  { code: 'CX301', tid: 'T2', driver: 'Example Driver B', stops: [{ seq: 2, hub: true, pkgs: 4, done: true }], all: [] },
  { code: 'CX302', tid: 'T3', driver: 'Example Driver C', stops: [], all: [[42, 3, 1]] },
  { code: 'TX10', tid: 'T9', driver: 'X', stops: [{ seq: 4, pickup: true }] }] };
const cdf = { posts: 1, latestPostAt: 5, rows: [{ route: 'CX300', stop: 27, tbas: ['TBA337418844867'], more: 0 }, { route: 'CX302', stop: 42, tbas: ['TBA1'], more: 0 }, { route: 'CX999', stop: 1, tbas: ['TBA2'], more: 0 }] };
const snap = C.compile({ station: 'DII5', date: '2026-12-11', now: 9, capture, cdf, cdfSource: '#x', phones: { T1: '0148', T2: '0113' }, settings: { mode: 'practice' } });
check('compile: one entry per CX route with a reason (TX left out)', snap.entries.map(e => e.route).join() === 'CX300,CX301,CX302', snap.entries.map(e => e.route).join());
check('compile: CDF stop timed from the all-stops list', snap.entries[0].reasons.find(r => r.kind === 'cdf').pe === 2 && snap.entries[2].reasons[0].done === true);
check('compile: unmatched CDF route reported', snap.unmatchedCdf.length === 1 && snap.unmatchedCdf[0].route === 'CX999');
check('compile: last4 only, no full phone anywhere', snap.entries[0].last4 === '0148' && snap.entries[2].last4 === '' && !/555/.test(JSON.stringify(snap)));
check('compile: practice mode + CDF status ok', snap.mode === 'practice' && snap.sources.cdf.status === 'ok');
check('compile: no CDF post yet -> status no-post-yet', C.compile({ station: 'DII5', date: 'd', now: 1, capture, cdf: { rows: [], posts: 0 }, cdfSource: '#x' }).sources.cdf.status === 'no-post-yet');
check('compile: DII4 without source -> no-source', C.compile({ station: 'DII4', date: 'd', now: 1, capture, cdf: null }).sources.cdf.status === 'no-source');

// row state / select all / duplicate protection
const now = Date.now();
const ents = snap.entries; // CX300 ready, CX301 all done, CX302 cdf done + no phone
const st0 = C.sendState([], 'DII5', '2026-12-11');
check('rowState: ready row selectable', C.rowState(ents[0], st0.CX300, {}, now).selectable);
check('rowState: all-done row not selectable, labelled', !C.rowState(ents[1], null, {}, now).selectable && C.rowState(ents[1], null, {}, now).label === 'Already done in Cortex');
const e4 = { route: 'CX9', last4: '', open: 1, reasons: [{ kind: 'hub', stop: 2 }] };
check('rowState: no phone -> not selectable', !C.rowState(e4, null, {}, now).selectable && C.rowState(e4, null, {}, now).label === 'No phone on file');
check('selectAll picks only selectable rows', Object.keys(C.selectAll(ents.concat([e4]), {}, {}, now)).join() === 'CX300');
const keys300 = ents[0].reasons.map(C.reasonKey);
const sentRows = [{ request_id: 'M1', station: 'DII5', date: '2026-12-11', route: 'CX300', status: 'sent', status_at_iso: new Date(now - 6e4).toISOString(), detail: JSON.stringify({ last4: '0148', keys: keys300 }) }];
const st1 = C.sendState(sentRows, 'DII5', '2026-12-11');
check('sent row: label Sent, not selectable', C.rowState(ents[0], st1.CX300, {}, now).label === 'Sent' && !C.rowState(ents[0], st1.CX300, {}, now).selectable);
check('pending press (this browser) -> Queued, not selectable', C.rowState(ents[0], st0.CX300, { CX300: now - 1000 }, now).label === 'Queued');
check('pending press older than 15 min no longer blocks', C.rowState(ents[0], st0.CX300, { CX300: now - 16 * 60000 }, now).selectable);
const plus = JSON.parse(JSON.stringify(ents[0])); plus.reasons.push({ kind: 'hub', stop: 2, pkgs: 3 }); plus.open++;
check('new reason after a sent text -> selectable again, "1 new reason"', C.rowState(plus, st1.CX300, {}, now).selectable && /1 new reason/.test(C.rowState(plus, st1.CX300, {}, now).label));

// planRequest (server, never sends)
const phones = { T1: '(574) 555-0148', T2: '(574) 555-0113' };
const pp = C.planRequest({ routes: ['CX300', 'CX300', 'CX301', 'CX302', 'CX777'] }, snap, phones, st0, 'practice');
check('practice mode: no calls at all', pp.calls.length === 0 && pp.results.find(r => r.route === 'CX300').status === 'practice');
check('duplicate route in one request handled once', pp.results.filter(r => r.route === 'CX300').length === 1);
check('done / no phone / not listed statuses', pp.results.find(r => r.route === 'CX301').status === 'already_sent' && pp.results.find(r => r.route === 'CX302').status === 'already_sent' && pp.results.find(r => r.route === 'CX777').status === 'failed', JSON.stringify(pp.results));
const live = C.planRequest({ routes: ['CX300'] }, snap, phones, st0, 'live');
check('live mode: one call from the plan, E.164, last4 in result', live.calls.length === 1 && live.calls[0].to === '+15745550148' && live.results[0].status === 'sending' && live.results[0].last4 === '0148');
const again = C.planRequest({ routes: ['CX300'] }, snap, phones, st1, 'live');
check('duplicate-send protection: already texted reasons -> no call', again.calls.length === 0 && again.results[0].status === 'already_sent');
const sending = C.sendState([{ request_id: 'M2', station: 'DII5', date: '2026-12-11', route: 'CX300', status: 'sending', status_at_iso: new Date().toISOString(), detail: '{}' }], 'DII5', '2026-12-11');
check('a route still "sending" is never sent twice', C.planRequest({ routes: ['CX300'] }, snap, phones, sending, 'live').calls.length === 0);
const snapNoPhone = JSON.parse(JSON.stringify(snap)); snapNoPhone.entries[0].reasons[0].done = false;
check('live: no personal phone -> no_phone, no call', C.planRequest({ routes: ['CX300'] }, snap, {}, st0, 'live').results[0].status === 'no_phone');

const fails = results.filter(r => !r.ok).length;
console.log('\n' + (results.length - fails) + '/' + results.length + ' passed');
fs.writeFileSync(path.join(__dirname, 'core-results.json'), JSON.stringify({ passed: results.length - fails, total: results.length, results }, null, 1));
process.exit(fails ? 1 : 0);
