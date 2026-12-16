// End-to-end test of the DVIC text sender (send-check -> mocked Quo -> send-record -> summary -> cleanup). SAMPLE DATA ONLY, fake phone numbers, MOCKED Quo: nothing is ever sent.
const fs = require('fs'), os = require('os'), path = require('path'), cp = require('child_process');
const C = require('../checker/dvic-check.js');
const { build } = require('./sample-data.js');
const { makeSheet } = require('./sheet-harness.js');
const W = require('../sender/wave-sender.js');
const results = [];
function check(name, ok, extra) { results.push({ name, ok: !!ok }); console.log((ok ? 'PASS' : 'FAIL') + ' - ' + name + (ok || !extra ? '' : ' :: ' + extra)); }
const SENDER = path.join(__dirname, '..', 'sender');
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'dvic-sender-'));
const PRIV = path.join(tmp, 'priv'), SHEETS = path.join(tmp, 'sheets');
fs.mkdirSync(SHEETS, { recursive: true });
let NOW = Date.parse('2026-12-14T16:00:00Z');                       // 11:00 AM ET, Mon Dec 14 2026
const DAY = '2026-12-14';
const FAKE = { bravo: '(574) 555-0111', echo: '574-555-0112', sweeper: '5745550113' };   // invented numbers
const allOut = [];
function run(script, args, extra) {
  const r = cp.spawnSync('node', [path.join(SENDER, script)].concat(args || []), { encoding: 'utf8', env: Object.assign({}, process.env, { DVIC_PRIVATE: PRIV, LRTS_TEST_DIR: SHEETS, LRTS_FAKE_NOW: String(NOW) }, extra || {}) });
  allOut.push(r.stdout + r.stderr); return { out: r.stdout, err: r.stderr, code: r.status };
}
const sh = makeSheet(); sh.linkForm();
const t0 = C.localMidnight(NOW, 'America/New_York'), S0 = build(NOW);
const base0 = C.computeSnapshot({ station: 'DII5', now: NOW, inspectionStats: S0.stats, inspectionsByVin: S0.byVin(t0), routes: S0.routes });
const snap = Object.assign({}, base0, { station: 'DII5', date: DAY, checkedAt: new Date(NOW).toISOString(), checkedLocal: '11:00 AM ET',
  under90: base0.under90.concat([{ name: 'Swept Under', vin4: '8888', seconds: 44, routeCode: '', routeId: '', sweeper: true, startedLocal: '9:00 AM' }]) });
snap.counts = Object.assign({}, snap.counts, { under90: snap.under90.length });
sh.writeLatest('DII5', C.toSheetRows(snap));
const snap4 = Object.assign({}, snap, { station: 'DII4', under90: [{ name: 'Central Person', vin4: '4444', seconds: 70, routeCode: 'CX410', routeId: 'R410', sweeper: false, startedLocal: '10:00 AM' }] });
sh.writeLatest('DII4', C.toSheetRows(snap4));
function sync() {
  const w = (n, which) => fs.writeFileSync(path.join(SHEETS, n + '.csv'), sh.gviz(n, which));
  ['Status', 'Rows_DII5', 'Rows_DII4', 'RequestStatus'].forEach(n => w(n)); w('Requests', 'req');
}
let seq = 0;
const DEFAULT = 'Hi Fake, your inspection on van 2222 took 61 seconds. Pre-trips need at least 90 seconds. Please choose to change vehicle in the Flex app; then re-login to this van and take at least 90 seconds to do the pre-trip inspection. - BRDZ Robot';
function request(over) {
  const o = Object.assign({ id: 'T' + (++seq), type: 'text', station: 'DII5', driver: 'Fake Bravo', route: 'CX902', reason: 'under90', message: DEFAULT, by: 'Orlando', epoch: NOW - 30000 }, over || {});
  sh.append('Requests', ['', o.id, o.type, o.station, o.driver, o.route, o.reason, o.message, o.by, String(o.epoch)]); sync(); return o.id;
}
function applyRows(out) {   // what the routine does with "SHEET ROWS: <file>": append them to RequestStatus
  const m = /SHEET ROWS: (\S+)/.exec(out); if (!m) return [];
  const rows = JSON.parse(fs.readFileSync(m[1], 'utf8')); rows.forEach(r => sh.append('RequestStatus', r)); sync(); return rows;
}
function latestStatus(id) { return sh.objects('RequestStatus').filter(r => r.request_id === id).pop(); }
function writeAssoc(list, complete) { fs.mkdirSync(PRIV, { recursive: true, mode: 0o700 }); fs.writeFileSync(path.join(PRIV, 'personal-phones-' + DAY + '.json'), JSON.stringify({ day: DAY, updatedAt: NOW, rows: list.length, complete: complete !== false, associates: list.map((a, i) => ({ tid: 'T' + i, name: a[0], phone: a[1], status: a[2] || 'ACTIVE' })) }), { mode: 0o600 }); }
const ASSOC = [['Fake Middle Bravo', FAKE.bravo], ['Echo Delta', FAKE.echo], ['Swept Under', FAKE.sweeper], ['Central Person', '5745550114'], ['Someone Else', '5745550115']];
function mockQuo(wavePath, behaviors) {   // behaviors: id -> 'ok' | 'throw:<msg>' ; records every call
  const calls = [], resF = path.join(tmp, 'results-' + path.basename(wavePath));
  const io = { read: p => (fs.existsSync(p) ? fs.readFileSync(p, 'utf8') : null), write: (p, s) => fs.writeFileSync(p, s), wavePath, resultsPath: resF,
    sendMessage: async input => { calls.push(input); const id = (JSON.parse(fs.readFileSync(wavePath, 'utf8')).calls.find(c => c.content === input.content && c.to === input.to) || {}).request_id; const b = (behaviors || {})[id] || 'ok'; if (b.startsWith('throw:')) throw new Error(b.slice(6)); return { id: 'msg_mock', status: 'queued' }; } };
  return { calls, io, resF };
}

(async () => {
  // ---- 1. no private phone file: the request stays pending, nothing is claimed
  const id1 = request();
  let r = run('send-check.js');
  check('no personal-phone file: PHONES MISSING, no wave, nothing claimed', /PHONES MISSING/.test(r.out) && !/SEND WAVE/.test(r.out) && !fs.existsSync(path.join(PRIV, 'state-' + DAY + '.json')) || (JSON.parse(fs.readFileSync(path.join(PRIV, 'state-' + DAY + '.json'), 'utf8')).texts[id1] === undefined));
  // ---- 2. phones available: claim -> wave
  writeAssoc(ASSOC);
  r = run('send-check.js');
  const wm = /SEND WAVE: (\S+) \((\d+) text/.exec(r.out);
  check('with the file: one SEND WAVE and one SHEET ROWS', !!wm && wm[2] === '1' && /SHEET ROWS/.test(r.out), r.out);
  const wave = JSON.parse(fs.readFileSync(wm[1], 'utf8'));
  check('wave: from the Operations number, to = personal phone (E.164), content EXACTLY the dispatch-confirmed text', wave.from === '+16163334085' && wave.inboxId === 'PNX0ANYmnR' && wave.calls[0].to === '+15745550111' && wave.calls[0].content === DEFAULT);
  const st1 = JSON.parse(fs.readFileSync(path.join(PRIV, 'state-' + DAY + '.json'), 'utf8'));
  check('claimed locally BEFORE any send: status sending, last 4 only', st1.texts[id1].status === 'sending' && st1.texts[id1].last4 === '0111' && !JSON.stringify(st1).includes('5745550111'));
  const rowsApplied = applyRows(r.out);
  check('RequestStatus "sending" row has no phone number and a blank phone_last4', rowsApplied.length === 1 && rowsApplied[0][4] === 'sending' && rowsApplied[0][7] === '' && !JSON.stringify(rowsApplied).match(/\d{7}/));
  check('files are private (0600) in a 0700 folder', (fs.statSync(wm[1]).mode & 0o777) === 0o600 && (fs.statSync(PRIV).mode & 0o777) === 0o700 && (fs.statSync(path.join(PRIV, 'state-' + DAY + '.json')).mode & 0o777) === 0o600);
  // a second run before the send is recorded must not build the text again
  r = run('send-check.js'); check('second run while "sending": nothing to do (never double-claimed)', /NOTHING TO DO/.test(r.out) && !/SEND WAVE/.test(r.out), r.out);
  // ---- 3. mocked Quo send, then record
  const q = mockQuo(wm[1]);
  const lines = await W.runWave(q.io);
  check('mock Quo: exactly one call, from the Operations number, to the personal phone, content verbatim', q.calls.length === 1 && q.calls[0].from === '+16163334085' && q.calls[0].to === '+15745550111' && q.calls[0].content === DEFAULT && lines.join() === id1 + '=ok');
  const lines2 = await W.runWave(q.io);
  check('re-running the send cell (e.g. after an approval prompt) does not send again', q.calls.length === 1 && /already done/.test(lines2.join()));
  r = run('send-record.js', [wm[1], q.resF]);
  check('send-record: 1 sent, wave file (phone numbers) deleted', /RECORDED: 1 sent, 0 failed/.test(r.out) && !fs.existsSync(wm[1]), r.out);
  applyRows(r.out); check('sheet shows sent', latestStatus(id1).status === 'sent');
  r = run('send-check.js'); check('after sent: nothing to do', /NOTHING TO DO/.test(r.out));
  // ---- 4. limits: 30 minutes apart, 2 a day
  const id2 = request({ driver: 'Fake Bravo' }); r = run('send-check.js'); applyRows(r.out);
  check('second text to the same driver within 30 min is rejected', latestStatus(id2).status === 'rejected' && /less than 30 minutes/.test(latestStatus(id2).detail), r.out);
  NOW += 31 * 60000;
  const id3 = request({ driver: 'Fake Bravo' }); r = run('send-check.js'); const wm3 = /SEND WAVE: (\S+)/.exec(r.out); applyRows(r.out);
  check('31 minutes later the second text is allowed', !!wm3);
  const q3 = mockQuo(wm3[1]); await W.runWave(q3.io); r = run('send-record.js', [wm3[1], q3.resF]); applyRows(r.out);
  NOW += 40 * 60000;
  const id4 = request({ driver: 'Fake Bravo' }); r = run('send-check.js'); applyRows(r.out);
  check('a third text the same day is rejected (2 per driver per day)', latestStatus(id4).status === 'rejected' && /2 times today/.test(latestStatus(id4).detail));
  // ---- 5. sweeper (no route) is texted, matched by name
  const id5 = request({ driver: 'Swept Under', route: '', message: 'Hi Swept, your inspection on van 8888 took 44 seconds. Please redo it properly. - BRDZ Robot' });
  r = run('send-check.js'); const wm5 = /SEND WAVE: (\S+)/.exec(r.out); applyRows(r.out);
  check('sweeper with an under-90 pre-trip: texted at the personal phone', !!wm5 && JSON.parse(fs.readFileSync(wm5[1], 'utf8')).calls[0].to === '+15745550113');
  const q5 = mockQuo(wm5[1]); await W.runWave(q5.io); r = run('send-record.js', [wm5[1], q5.resF]); applyRows(r.out);
  // ---- 6. refusals and failures
  const idA = request({ driver: 'Echo Delta', route: 'CX904', message: 'Hi Echo, your inspection on van 7777 took 89 seconds. Pre-trips need at least 90 seconds. - BRDZ Robot' });
  r = run('send-check.js'); const wmA = /SEND WAVE: (\S+)/.exec(r.out); applyRows(r.out);
  const qA = mockQuo(wmA[1], { [idA]: 'throw:invalid recipient number (400)' }); const linesA = await W.runWave(qA.io);
  check('Quo error is stored raw as an error result (classified later by send-record)', /error/.test(linesA.join()), linesA.join());
  r = run('send-record.js', [wmA[1], qA.resF]); applyRows(r.out);
  check('refused text: failed on the sheet ("Quo refused it"), never retried; no number in the detail', latestStatus(idA).status === 'failed' && /Quo refused it/.test(latestStatus(idA).detail) && !/\d{7}/.test(latestStatus(idA).detail));
  r = run('send-check.js'); check('a failed text is never re-sent by the routine', /NOTHING TO DO/.test(r.out) && !/SEND WAVE/.test(r.out));
  const idB = request({ driver: 'Echo Delta', route: 'CX904', message: 'Hi Echo, take the full 90 seconds on the pre-trip please. - BRDZ Robot' });   // dispatch presses Text again after the failure
  r = run('send-check.js'); const wmB = /SEND WAVE: (\S+)/.exec(r.out); applyRows(r.out);
  check('dispatch can press Text again after a failure (a failed text does not count toward the limits)', !!wmB);
  // unknown outcome (timeout): stays sending, never re-sent, reported failed after 10 minutes, still counts toward the limits
  const qB = mockQuo(wmB[1], { [idB]: 'throw:network timeout' }); const linesB = await W.runWave(qB.io);
  check('a timeout is stored as an error result too (send-record decides it is unknown)', /error/.test(linesB.join()));
  r = run('send-record.js', [wmB[1], qB.resF]); applyRows(r.out);
  check('unknown outcome is left as sending', /1 unknown/.test(r.out) && JSON.parse(fs.readFileSync(path.join(PRIV, 'state-' + DAY + '.json'), 'utf8')).texts[idB].status === 'sending');
  NOW += 11 * 60000; r = run('send-check.js'); applyRows(r.out);
  check('after 10 minutes: reported failed with "check Quo", and NEVER re-sent', latestStatus(idB).status === 'failed' && /Check .*Quo/i.test(latestStatus(idB).detail) && !/SEND WAVE/.test(r.out) && /STUCK/.test(r.out), r.out);
  r = run('send-check.js'); check('the stuck one is not reported twice', !/STUCK/.test(r.out));
  // ---- 7. no phone / ambiguous / bad requests
  writeAssoc(ASSOC.filter(a => a[0] !== 'Central Person').concat([['Echo Delta', '5745550199', 'INACTIVE']]));
  const idC = request({ station: 'DII4', driver: 'Central Person', route: 'CX410', message: 'Hi Central, take the full 90 seconds please. - BRDZ Robot' });
  r = run('send-check.js'); applyRows(r.out);
  check('driver missing from Associates: failed with a plain reason, no text claimed as sent', latestStatus(idC).status === 'failed' && /NO PHONE/.test(r.out));
  check('...and the reason does not say "not in Cortex": "No phone on file for this driver in today\'s Associates list"', /^No phone on file for this driver in today's Associates list, so no text was sent$/.test(latestStatus(idC).detail) && !/not found|in Cortex/i.test(latestStatus(idC).detail), latestStatus(idC).detail);
  // Dec 14 2026: a list that is not marked complete (a station read failed, or a file from before the fix) must never turn into a "driver has no phone" failure
  writeAssoc(ASSOC.filter(a => a[0] !== 'Central Person'), false);
  const idC2 = request({ station: 'DII4', driver: 'Central Person', route: 'CX410', message: 'Hi Central, take the full 90 seconds please. - BRDZ Robot' });
  r = run('send-check.js'); applyRows(r.out);
  check('driver missing from a list that may be incomplete: PHONES MISSING (re-read the list), the request stays pending, not failed, no text claimed', /PHONES MISSING.*complete/.test(r.out) && (!latestStatus(idC2) || latestStatus(idC2).status === 'received') && !/NO PHONE/.test(r.out), r.out + JSON.stringify(latestStatus(idC2)));
  writeAssoc(ASSOC.filter(a => a[0] !== 'Central Person'));
  r = run('send-check.js'); applyRows(r.out);
  check('after a complete re-read the same request fails with the plain "No phone on file ... Associates list" reason', latestStatus(idC2).status === 'failed' && /No phone on file for this driver in today's Associates list/.test(latestStatus(idC2).detail), JSON.stringify(latestStatus(idC2)));
  // transporter id first: the sender names -> ids file (written by dvic-post.js) lets a driver whose name is spelled differently in Cortex Associates still resolve
  fs.writeFileSync(path.join(PRIV, 'personal-phones-' + DAY + '.json'), JSON.stringify({ day: DAY, updatedAt: NOW, rows: 2, complete: true, associates: [{ tid: 'TID-CP', name: 'Centrel Persin', phone: '+15745550177', status: 'ACTIVE' }, { tid: 'TID-X', name: 'Other Person', phone: '+15745550178', status: 'ACTIVE' }] }), { mode: 0o600 });
  fs.writeFileSync(path.join(PRIV, 'driver-ids-' + DAY + '.json'), JSON.stringify({ day: DAY, updatedAt: NOW, byName: { 'central person': ['TID-CP'] } }), { mode: 0o600 });
  NOW += 4 * 3600000;
  const idC3 = request({ station: 'DII4', driver: 'Central Person', route: 'CX410', message: 'Hi Central, take the full 90 seconds please. - BRDZ Robot' });
  r = run('send-check.js'); applyRows(r.out);
  check('transporter id first: a name that differs from the Associates spelling still resolves through the driver-ids file (a text is claimed)', /SEND WAVE/.test(r.out) && latestStatus(idC3) && latestStatus(idC3).status === 'sending', r.out);
  const wmC3 = /SEND WAVE: (\S+)/.exec(r.out);
  if (wmC3) { const qC3 = mockQuo(wmC3[1]); await W.runWave(qC3.io); r = run('send-record.js', [wmC3[1], qC3.resF]); applyRows(r.out); }
  fs.rmSync(path.join(PRIV, 'driver-ids-' + DAY + '.json'), { force: true });
  NOW -= 4 * 3600000;
  const idD = request({ reason: 'unavailable', driver: 'Demo Charlie', route: 'CX903' }); const idE = request({ type: 'check', driver: '', route: '', message: '' });
  const idF = request({ driver: 'Fake Bravo', message: 'Please see https://evil.example/login now - BRDZ Robot' }); const idG = request({ epoch: NOW - 21 * 60000, driver: 'Echo Delta', route: 'CX904' });
  r = run('send-check.js'); applyRows(r.out);
  check('only under-90 can be texted (unavailable rejected); Refresh (check) requests are ignored here', latestStatus(idD).status === 'rejected' && !latestStatus(idE));
  check('link in an edited message is rejected', latestStatus(idF).status === 'rejected' && /Links/.test(latestStatus(idF).detail));
  check('a request older than 20 minutes expires, not sent', latestStatus(idG).status === 'expired');
  // ambiguity: two active associates with the same name -> refuse
  writeAssoc([['Echo Delta', '5745550112'], ['Echo Delta', '5745550188'], ['Fake Middle Bravo', FAKE.bravo]]);
  NOW += 3 * 3600000;   // later in the day: the 30-minute gap has long passed
  const idH = request({ driver: 'Echo Delta', route: 'CX904', message: 'Hi Echo, take the full 90 seconds please. - BRDZ Robot' }); r = run('send-check.js'); applyRows(r.out);
  check('a name that matches two associates is refused (never guessed)', latestStatus(idH).status === 'failed' && /more than one associate/.test(latestStatus(idH).detail), JSON.stringify(latestStatus(idH)));
  // ---- 8. a failed sheet write does not cause a double send (local claim wins)
  writeAssoc(ASSOC);
  NOW += 5 * 3600000;   // fresh day state? no: same ET day is still DAY only until midnight; keep within the day
  NOW = Date.parse('2026-12-14T21:00:00Z');
  const idI = request({ driver: 'Swept Under', route: '', message: 'Hi Swept, one more reminder: full 90 seconds please. - BRDZ Robot' });
  r = run('send-check.js'); const wmI = /SEND WAVE: (\S+)/.exec(r.out);   // NOTE: the sheet "sending" row is NOT appended (simulated connector failure)
  r = run('send-check.js'); check('sheet append failed: the same request is not built again (local claim)', /NOTHING TO DO|SHEET ROWS/.test(r.out) && !/SEND WAVE/.test(r.out), r.out);
  const qI = mockQuo(wmI[1]); await W.runWave(qI.io); r = run('send-record.js', [wmI[1], qI.resF]);
  r = run('send-check.js'); check('sheet missed the result: it is re-sent to the sheet (idempotent), never re-sent as a text', /SHEET ROWS/.test(r.out) && !/SEND WAVE/.test(r.out), r.out);
  // ---- 9. summary for Clifford
  r = run('summary.js', ['DII5', '--always']);
  const sum = r.out; console.log(sum.split('\n').map(l => '   | ' + l).join('\n'));
  check('summary lists who got texted (name, route/sweeper, van, seconds, who pressed Send) and who did not', /SUMMARY START/.test(sum) && /Fake Bravo \(CX902, van 2222, 61s\)/.test(sum) && /Swept Under \(sweeper, van 8888, 44s\).*by Orlando/.test(sum) && /NOT SENT: Echo Delta/.test(sum));
  check('summary has no phone numbers', !/\d{7,}|\+1/.test(sum.replace(/CX\d+/g, '')));
  r = run('summary.js', ['DII5']); check('already-reported texts are not listed twice', /NOTHING TO REPORT/.test(r.out));
  r = run('summary.js', ['DII4', '--always']); check('station with no sent texts: one-line summary (the failed one is listed)', /DII4/.test(r.out) && /NOT SENT: Central Person/.test(r.out));
  r = run('summary.js', ['DII4', '--always']); check('--always repeated the same day: nothing again (one station summary a day)', /NOTHING TO REPORT/.test(r.out), r.out);
  r = run('summary.js', ['DII4', '--always'], { DVIC_PRIVATE: PRIV + '-empty' }); check('no texts at all: "none were sent"', /none were sent/.test(r.out), r.out);
  fs.rmSync(PRIV + '-empty', { recursive: true, force: true });
  // ---- 9b. overlapping runs
  fs.mkdirSync(path.join(PRIV, 'lock.d'));
  r = run('send-check.js', [], { DVIC_LOCK_WAIT_MS: '600' }); check('a second run while another step holds the lock: BUSY, nothing claimed', /BUSY/.test(r.out) && !/SEND WAVE/.test(r.out), r.out);
  fs.rmSync(path.join(PRIV, 'lock.d'), { recursive: true });
  r = run('send-check.js'); check('lock is released when a step ends (no lock left behind)', !fs.existsSync(path.join(PRIV, 'lock.d')));
  // ---- 10. cleanup + privacy
  fs.writeFileSync(path.join(PRIV, 'wave-1.json'), '{}');
  const cl = cp.spawnSync('bash', [path.join(SENDER, 'cleanup.sh'), '--all'], { encoding: 'utf8', env: Object.assign({}, process.env, { DVIC_PRIVATE: PRIV }) });
  check('cleanup --all removes wave / rows / personal-phone files but keeps the state (names, no phones)', !fs.readdirSync(PRIV).some(f => /^(wave-|rows-|personal-phones-)/.test(f)) && fs.readdirSync(PRIV).some(f => /^state-/.test(f)), cl.stdout);
  const joined = allOut.join('\n');
  check('no script output ever contained a phone number or a message body', !/\+?1?\d{10}/.test(joined.replace(/\d{13}/g, '')) && !joined.includes('Flex app'));
  check('no phone number in any state file', !fs.readdirSync(PRIV).filter(f => f.startsWith('state-')).some(f => /574555\d{4}|\+1\d{10}/.test(fs.readFileSync(path.join(PRIV, f), 'utf8').replace(/"(claimedAt|doneAt)":\d+/g, ''))));
  fs.rmSync(tmp, { recursive: true, force: true });
  const fails = results.filter(x => !x.ok).length;
  console.log('\n' + (results.length - fails) + '/' + results.length + ' passed'); fs.writeFileSync(path.join(__dirname, 'sender-results.json'), JSON.stringify(results, null, 1)); process.exit(fails ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
