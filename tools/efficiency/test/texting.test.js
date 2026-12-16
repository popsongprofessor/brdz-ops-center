'use strict';
process.env.EFF_NO_VERIFY = '1';   // these tests record posted without Discord; verification is tested in watchdog.test.js
// Live Quo texting (Dec 11 2026). DRY-RUN ONLY: nothing here can send, there is no Quo/network call anywhere in this code path.
const test = require('node:test'), assert = require('node:assert');
const fs = require('fs'), os = require('os'), path = require('path'), cp = require('child_process');
const TX = require('../src/texting.js');
const ROOT = path.join(__dirname, '..'), TASKS = path.join(ROOT, 'scripts', 'discord-tasks.js'), EFF = path.join(ROOT, 'scripts', 'eff.js');
const CLEANUP = '/workspace/ops-center-build/late-rts/pipeline/onroad-cleanup.sh';
const D = '2026-12-08', T = s => Date.parse(D + 'T' + s + ':00-05:00');
const have = true;   // synthetic live snapshots below (the real data/snap-*-live fixtures are not kept on disk)
const posted = { status: 'posted', messageId: '1450000000000000001' };
const mkdir = p => fs.mkdtempSync(path.join(os.tmpdir(), p));

function env(nowEt, extra) {
  return Object.assign({ EFF_STATE_DIR: mkdir('txs-'), EFF_OUT_DIR: mkdir('txo-'), EFF_DATA_DIR: mkdir('txd-'), EFF_PHONES_DIR: mkdir('txp-'), EFF_CONFIG_DIR: mkdir('txc-'),
    EFF_LOCAL_FIRST: '1', EFF_NO_SERVE: '1', LRTS_RUNS: mkdir('txr-'), LRTS_DOWNLOADS: '', EFF_FAKE_NOW: String(T(nowEt)), EFF_TEXTING: 'live' }, extra || {});
}
// Synthetic DII5 live snapshot taken 2 min before nowEt: 6 moving CX routes (one driver each), DII4 with none. n of them are enrolled.
function liveSnap(st, nowEt) {
  const pulledAt = T(nowEt) - 2 * 60000, routes = st !== 'DII5' ? [] : [0, 1, 2, 3, 4, 5].map(i => ({ code: 'CX' + (300 + i), driver: 'Driver' + i + ' Test' + String.fromCharCode(65 + i), transporterIds: ['T' + i], addon: false, blockHrs: 10,
    clockIn: T('11:00'), clockInSrc: 'standup', projOut: T('20:30'),
    live: { done: 20 + i, total: 150, todayRatio: 0.9, behindMin: 10 + i, projLast: T('19:30'), lastAt: pulledAt - 4 * 60000, finished: false, notStarted: false, breakAdded: 0 } }));
  return { station: st, mode: 'live', status: 'ok', date: D, pulledAt, routes };
}
function seed(e, nowEt, n, stateExtra) {
  let codes = [];
  ['DII5', 'DII4'].forEach(st => {
    const live = liveSnap(st, nowEt);
    fs.writeFileSync(path.join(e.EFF_DATA_DIR, 'snap-' + st + '-' + D + '-live.json'), JSON.stringify(live));
    const s = { station: st, date: D, enrolled: [], unmatched: [], lateOptIns: [], texts: [], waves: [], leaderboards: [], failures: [], finalTexted: {}, optIn: posted, enrolledAt: 'x' };
    if (st === 'DII5') {
      const ok = live.routes.slice(0, n);
      s.enrolled = ok.map(r => ({ code: r.code, driver: r.driver, transporterId: r.transporterIds[0], matchedBy: 'test', phone: '(616) 555-0100 PERSONAL-DO-NOT-USE' }));
      codes = ok.map(r => r.code);
    }
    Object.assign(s, stateExtra && stateExtra[st] || {});
    fs.writeFileSync(path.join(e.EFF_STATE_DIR, D + '-' + st + '.json'), JSON.stringify(s));
  });
  return codes;
}
function phonesFile(e, nowEt, map, over) {
  const f = path.join(e.EFF_PHONES_DIR, 'lrts-phones-DII5.json');
  fs.writeFileSync(f, JSON.stringify(Object.assign({ station: 'DII5', day: D, capturedAt: T(nowEt) - 90000, phones: map, ambiguous: [], fieldPaths: [] }, over || {}))); return f;
}
const tasks = (e, args, extra) => cp.spawnSync('node', [TASKS].concat(args), { env: Object.assign({}, process.env, e, extra || {}), encoding: 'utf8' });
const effRun = (e, args) => cp.spawnSync('node', [EFF].concat(args), { env: Object.assign({}, process.env, e), encoding: 'utf8' });
const stateOf = e => JSON.parse(fs.readFileSync(path.join(e.EFF_STATE_DIR, D + '-DII5.json'), 'utf8'));
const quoOf = e => path.join(e.EFF_PHONES_DIR, 'lrts-quo-wave-DII5.json');
const quoAll = e => path.join(e.EFF_PHONES_DIR, 'lrts-quo-wave-ALL.json');   // Dec 12 2026: the ONE combined DII5 + DII4 Quo send file
const allFiles = dir => { const out = []; (function w(d) { fs.readdirSync(d, { withFileTypes: true }).forEach(x => x.isDirectory() ? w(path.join(d, x.name)) : out.push(path.join(d, x.name))); })(dir); return out; };

test('phone normalization: E.164 +1XXXXXXXXXX only; junk, short, long and non-NANP rejected', () => {
  assert.strictEqual(TX.normalizePhone('(616) 555-0142'), '+16165550142');
  assert.strictEqual(TX.normalizePhone('616.555.0142'), '+16165550142');
  assert.strictEqual(TX.normalizePhone('+1 616-555-0142'), '+16165550142');
  assert.strictEqual(TX.normalizePhone('16165550142'), '+16165550142');
  assert.strictEqual(TX.normalizePhone('+16165550142'), '+16165550142');
  assert.strictEqual(TX.normalizePhone('616 555 0142 x12'), '+16165550142');
  ['', null, undefined, '555-0142', '6165550', '0165550142', '1165550142', '616155501421', '+44 7911 123456', '911', '(911) 555-0142', 'abc', '555-555-0104', '(555) 555-0105'].forEach(v => assert.strictEqual(TX.normalizePhone(v), null, String(v)));
  assert.strictEqual(TX.mask('+16165550142'), '(***) ***-0142');
});

test('Quo constants match user-Quo list-inboxes (Operations = PNX0ANYmnR / +16163334085)', () => {
  assert.strictEqual(TX.QUO.from, '+16163334085'); assert.strictEqual(TX.QUO.inboxId, 'PNX0ANYmnR'); assert.strictEqual(TX.QUO.name, 'Operations');
});

test('live payload for user-Quo: 1 recipient = send-message; 2..40 = send-bulk-messages (personalized, from Operations); >40 splits', () => {
  const it = n => Array.from({ length: n }, (_, i) => ({ code: 'CX' + (300 + i), to: '+1616555' + String(1000 + i), body: 'CX' + (300 + i) + ' at 1:45p: x. - BRDZ Robot' }));
  assert.deepStrictEqual(TX.buildQuoCalls([]), []);
  let c = TX.buildQuoCalls(it(1)); assert.strictEqual(c.length, 1); assert.strictEqual(c[0].tool, 'send-message');
  assert.deepStrictEqual(Object.keys(c[0].args).sort(), ['content', 'from', 'to']); assert.strictEqual(c[0].args.from, '+16163334085');
  c = TX.buildQuoCalls(it(2)); assert.strictEqual(c.length, 1); assert.strictEqual(c[0].tool, 'send-bulk-messages');
  assert.deepStrictEqual(Object.keys(c[0].args).sort(), ['from', 'messages']); assert.strictEqual(c[0].args.messages.length, 2);   // no 'to'/'content': personalized mode only
  assert.deepStrictEqual(c[0].codes, ['CX300', 'CX301']);
  c = TX.buildQuoCalls(it(41)); assert.deepStrictEqual(c.map(x => x.tool + ':' + x.codes.length), ['send-bulk-messages:40', 'send-message:1']);
  c = TX.buildQuoCalls(it(80)); assert.deepStrictEqual(c.map(x => x.args.messages.length), [40, 40]);
  c.forEach(x => x.args.messages.forEach(m => { assert.match(m.to, /^\+1[2-9]\d{9}$/); assert.ok(m.content.length <= 1600); }));
});

test('mode: --practice beats everything; env beats config; default practice', () => {
  const dir = mkdir('txm-'), keep = { c: process.env.EFF_CONFIG_DIR, t: process.env.EFF_TEXTING }; process.env.EFF_CONFIG_DIR = dir; delete process.env.EFF_TEXTING;
  try {
    assert.strictEqual(TX.mode({}), 'practice');
    fs.writeFileSync(path.join(dir, 'texting.json'), '{"mode":"live"}'); assert.strictEqual(TX.mode({}), 'live'); assert.strictEqual(TX.mode({ practiceFlag: true }), 'practice');
    process.env.EFF_TEXTING = 'practice'; assert.strictEqual(TX.mode({}), 'practice'); process.env.EFF_TEXTING = 'live'; assert.strictEqual(TX.mode({}), 'live');
    fs.writeFileSync(path.join(dir, 'texting.json'), '{broken'); delete process.env.EFF_TEXTING; assert.strictEqual(TX.mode({}), 'practice');
  } finally { keep.c === undefined ? delete process.env.EFF_CONFIG_DIR : process.env.EFF_CONFIG_DIR = keep.c; keep.t === undefined ? delete process.env.EFF_TEXTING : process.env.EFF_TEXTING = keep.t; }
  const shipped = JSON.parse(fs.readFileSync(path.join(ROOT, 'config', 'texting.json'), 'utf8')); assert.ok(['practice', 'live'].includes(shipped.mode));
});

test('LIVE wave: invalid, missing and shared route phones are all skipped (NOTE with reasons); with nobody left there is no send file and nothing is claimed', { skip: !have }, () => {
  const e = env('15:47'); const codes = seed(e, '15:47', 4); assert.strictEqual(codes.length, 4);
  const [a, b, c, d] = codes;
  phonesFile(e, '15:47', { [a]: { to: '(616) 555-0111' }, [b]: { to: 'not a phone' }, [d]: { to: '616-555-0111' } /* same phone as a */ });   // c has no route phone at all
  const r = tasks(e, ['extras'], { EFF_RUN_START: String(T('15:46')) });
  assert.strictEqual(r.status, 0, r.stdout + r.stderr);
  assert.doesNotMatch(r.stdout, /PRACTICE BLOCK|LIVE QUO WAVE/);
  assert.match(r.stdout, /not a valid US number/); assert.match(r.stdout, /no route-assigned phone captured from Cortex/); assert.match(r.stdout, /the same route phone is on CX300 and CX303 \(ambiguous\)/);
  assert.ok(!fs.existsSync(quoOf(e))); assert.ok(!fs.existsSync(quoAll(e)));
  assert.strictEqual(stateOf(e).texts.length, 0);                     // nothing claimed
  assert.doesNotMatch(r.stdout, /0100|PERSONAL/);                      // the personal number on the enrolled record is never used
});

test('LIVE wave: valid phones -> one bulk call, correct E.164, bodies, claim state, redacted out/state, AFTER record commands', { skip: !have }, () => {
  const e = env('15:47'); const codes = seed(e, '15:47', 3); const [a, b, c] = codes;
  phonesFile(e, '15:47', { [a]: { to: '(616) 555-0111', path: '.currentDevice.phoneNumber' }, [b]: '616.555.0122' });   // c: no route phone
  const r = tasks(e, ['extras'], { EFF_RUN_START: String(T('15:46')) });
  assert.strictEqual(r.status, 0, r.stdout + r.stderr);
  const qf = r.stdout.match(/LIVE QUO WAVE: (\S+)/)[1];
  const q = JSON.parse(fs.readFileSync(qf, 'utf8'));
  assert.strictEqual(q.calls.length, 1); assert.strictEqual(q.calls[0].tool, 'send-bulk-messages');
  assert.deepStrictEqual(q.calls[0].args.messages.map(m => m.to), ['+16165550111', '+16165550122']);
  assert.deepStrictEqual(q.calls[0].codes, [a, b]);
  q.calls[0].args.messages.forEach((m, i) => { assert.match(m.content, new RegExp('^' + q.calls[0].codes[i] + ' at 3:\\d\\dp: ')); assert.ok(!/than plan/.test(m.content)); });
  assert.doesNotMatch(JSON.stringify(q), /0100|PERSONAL/);                                            // the enrolled record's personal number is never used
  assert.match(r.stdout, new RegExp('NOT texted \\(no usable route-assigned phone; personal numbers are never used\\): ' + c + ' '));
  assert.match(r.stdout, /AFTER: ALL 3:30p ET LIVE combined wave: .*--station DII5 --what textsSent --status sent --wave \S+textwave-DII5-\d+p\.json --codes CX300,CX301/);
  assert.match(r.stdout, /LIVE SUMMARY: \S+LIVE-ALL-330p\.md/);
  // privacy: no full phone number anywhere in state, out/, stdout (only the transient phones/quo files may hold them)
  const leak = /616\D{0,3}555\D{0,3}01(11|22)|\+1616555011|\+1616555012/;
  assert.doesNotMatch(r.stdout, leak);
  [e.EFF_STATE_DIR, e.EFF_OUT_DIR].forEach(dir => allFiles(dir).forEach(f => assert.doesNotMatch(fs.readFileSync(f, 'utf8'), leak, f)));
  const wave = JSON.parse(fs.readFileSync(r.stdout.match(/--wave (\S+textwave-DII5-\d+p\.json)/)[1], 'utf8'));
  assert.strictEqual(wave.mode, 'live'); assert.strictEqual(wave.texts.find(x => x.code === a).toLast4, '0111');
  // claim-before-send
  let s = stateOf(e); assert.deepStrictEqual(s.texts.map(x => x.code + ':' + x.status + ':' + x.slot), [a + ':sending:3:30p', b + ':sending:3:30p']);
  // record sent flips the claims; unknown stays sending
  const wf = r.stdout.match(/--wave (\S+textwave-DII5-\d+p\.json)/)[1];
  assert.strictEqual(effRun(e, ['record', '--station', 'DII5', '--what', 'textsSent', '--status', 'sent', '--wave', wf, '--codes', a]).status, 0);
  s = stateOf(e); assert.deepStrictEqual(s.texts.map(x => x.status), ['sent', 'sending']);
  assert.strictEqual(effRun(e, ['record', '--station', 'DII5', '--what', 'textsSent', '--status', 'sent', '--wave', wf]).status, 0);
  s = stateOf(e); assert.deepStrictEqual(s.texts.map(x => x.status), ['sent', 'sent']); assert.strictEqual(s.texts.length, 2);
});

test('LIVE dedupe: strictly per (date, station, slot, route): the same wave never texts a driver twice; another slot does', { skip: !have }, () => {
  const e = env('15:47'); const codes = seed(e, '15:47', 2); const [a, b] = codes;
  phonesFile(e, '15:47', { [a]: '616-555-0111', [b]: '616-555-0122' });
  const wave = (extra) => effRun(e, ['textwave', '--station', 'DII5', '--fetch', '--slot', '3:45p'].concat(extra || []));
  let r = wave(); assert.strictEqual(r.status, 0, r.stdout + r.stderr); assert.match(r.stdout, /QUO FILE:/);
  fs.unlinkSync(quoOf(e));
  r = wave(); assert.strictEqual(r.status, 0); assert.doesNotMatch(r.stdout, /QUO FILE:/); assert.match(r.stdout, /skipped: already texted \(or being sent\) for the 3:45p wave/);
  assert.ok(!fs.existsSync(quoOf(e)));                                     // stale send file removed, nothing to send
  { const s0 = stateOf(e); s0.texts.forEach(x => { x.status = 'failed'; }); fs.writeFileSync(path.join(e.EFF_STATE_DIR, D + '-DII5.json'), JSON.stringify(s0)); }   // the routine recorded a definite failure
  r = wave(); assert.match(r.stdout, /QUO FILE:/, 'a definite failure may be retried');
  r = effRun(e, ['textwave', '--station', 'DII5', '--fetch', '--slot', '4:45p']); assert.match(r.stdout, /QUO FILE:/);   // a different slot is a different wave
  fs.unlinkSync(quoOf(e));
  const s = stateOf(e); s.texts.forEach(x => { x.status = 'sent'; }); fs.writeFileSync(path.join(e.EFF_STATE_DIR, D + '-DII5.json'), JSON.stringify(s));
  r = wave(); assert.doesNotMatch(r.stdout, /QUO FILE:/); assert.match(r.stdout, /already texted/);
  // live needs a slot: it is the dedupe key
  r = effRun(e, ['textwave', '--station', 'DII5', '--fetch']); assert.strictEqual(r.status, 2); assert.match(r.stderr, /needs --slot/);
});

test('LIVE: no route-phone capture (or stale / wrong day / wrong station) = nobody is texted, clear reason, no send file', { skip: !have }, () => {
  [['missing', null], ['stale', { capturedAt: T('15:47') - 3 * 3600000 }], ['wrong day', { day: '2026-12-07' }], ['wrong station', { station: 'DII4' }]].forEach(([label, over]) => {
    const e = env('15:47'); const [a] = seed(e, '15:47', 1);
    if (over) phonesFile(e, '15:47', { [a]: '616-555-0111' }, over);
    const r = tasks(e, ['extras'], { EFF_RUN_START: String(T('15:46')) });
    assert.strictEqual(r.status, 0, label + r.stdout + r.stderr);
    assert.doesNotMatch(r.stdout, /LIVE QUO WAVE/, label); assert.ok(!fs.existsSync(quoOf(e)) && !fs.existsSync(quoAll(e)), label);
    assert.match(r.stdout, /NOT texted \(no usable route-assigned phone; personal numbers are never used\)/, label);
    assert.strictEqual(stateOf(e).texts.length, 0, label);
  });
});

test('--practice (and default config) keep PRACTICE texts: no Quo file, nothing claimed', { skip: !have }, () => {
  let e = env('15:47'); let [a] = seed(e, '15:47', 2); phonesFile(e, '15:47', { [a]: '616-555-0111' });
  let r = tasks(e, ['extras', '--practice'], { EFF_RUN_START: String(T('15:46')) });
  assert.match(r.stdout, /PRACTICE BLOCK:/); assert.doesNotMatch(r.stdout, /LIVE QUO WAVE/); assert.ok(!fs.existsSync(quoOf(e)));
  assert.ok(stateOf(e).texts.every(x => x.status === 'practice'));
  e = env('15:47', { EFF_TEXTING: '' }); seed(e, '15:47', 2);   // config dir empty -> practice
  r = tasks(e, ['extras'], { EFF_RUN_START: String(T('15:46')) }); assert.match(r.stdout, /PRACTICE BLOCK:/);
  assert.match(effRun(e, ['texting']).stdout, /texting mode: practice/);
  assert.match(effRun(e, ['texting', '--set', 'live'], {}).stdout, /texting mode: live/ );
});

test('onroad-cleanup.sh deletes the route-phone capture and the Quo send file (and the capture JSON), keeps unrelated files', () => {
  const dl = mkdir('txdl-'), runs = mkdir('txrun-'), q = mkdir('txq-');
  const files = ['lrts-phones-DII5.json', 'lrts-phones-DII4.json', 'lrts-phones-DII5.json.tmp', 'lrts-quo-wave-DII5.json', 'lrts-quo-wave-DII4.json', 'lrts-quo-wave-ALL.json', 'lrts-quo-wave-ALL.json.tmp', 'lrts-DII5-live.json'].map(f => path.join(dl, f));
  files.forEach(f => fs.writeFileSync(f, '{"phones":{"CX1":"+16165550111"}}')); fs.writeFileSync(path.join(q, 'lrts-quo-wave-DII5.json'), '{}'); fs.writeFileSync(path.join(q, 'lrts-quo-wave-ALL.json'), '{}'); fs.writeFileSync(path.join(dl, 'keep.pdf'), 'x');
  const r = cp.spawnSync('bash', [CLEANUP], { env: Object.assign({}, process.env, { LRTS_RUNS: runs, LRTS_DOWNLOADS: dl, EFF_QUO_DIR: q }), encoding: 'utf8' });
  assert.strictEqual(r.status, 0, r.stderr);
  // the route-phone captures lrts-phones-<ST>.json stay for the day's later waves unless --all (by design); every Quo wave file, the combined ALL file included, is deleted
  assert.deepStrictEqual(fs.readdirSync(dl).sort(), ['keep.pdf', 'lrts-phones-DII4.json', 'lrts-phones-DII5.json']); assert.deepStrictEqual(fs.readdirSync(q), []);
  assert.match(r.stdout, /deleted \d+ route-phone/);
  const r2 = cp.spawnSync('bash', [CLEANUP, '--all'], { env: Object.assign({}, process.env, { LRTS_RUNS: runs, LRTS_DOWNLOADS: dl, EFF_QUO_DIR: q }), encoding: 'utf8' });
  assert.strictEqual(r2.status, 0, r2.stderr); assert.deepStrictEqual(fs.readdirSync(dl), ['keep.pdf']);
});

test('onroad-post would never pick the phone files as the capture (name does not match lrts-<ST>-live*.json)', () => {
  ['lrts-phones-DII5.json', 'lrts-quo-wave-DII5.json'].forEach(f => assert.ok(!new RegExp('^lrts-DII5-live.*\\.json$').test(f)));
  assert.ok(!/^lrts-DII[45]-live.*\.json$/.test(path.basename(TX.phonesFile('DII5'))) && !/^lrts-DII[45]-live.*\.json$/.test(path.basename(TX.quoFile('DII4'))));
});

// ---- Dec 12 2026: fallback to the private daily ROUTE-ASSIGNED phone file when the transient capture is missing/unusable (fake numbers only) ----
function withEnv(vars, fn) {
  const save = {}; Object.keys(vars).forEach(k => { save[k] = process.env[k]; if (vars[k] == null) delete process.env[k]; else process.env[k] = vars[k]; });
  try { return fn(); } finally { Object.keys(save).forEach(k => { if (save[k] == null) delete process.env[k]; else process.env[k] = save[k]; }); }
}
function fbSetup() {
  const prim = mkdir('fbp-'), day = mkdir('fbd-');
  return { prim, day, envv: { EFF_PHONES_DIR: prim, LRTS_DOWNLOADS: null, EFF_DAY_PHONES_DIR: day, PC_PRIVATE: null },
    transient: (obj) => fs.writeFileSync(path.join(prim, 'lrts-phones-DII5.json'), typeof obj === 'string' ? obj : JSON.stringify(obj)),
    dayFile: (obj, st, d) => { const f = path.join(day, 'route-phones-' + (st || 'DII5') + '-' + (d || D) + '.json'); fs.writeFileSync(f, typeof obj === 'string' ? obj : JSON.stringify(obj)); return f; } };
}
const NOW = T('15:47');
const goodTransient = { station: 'DII5', day: D, capturedAt: NOW - 5 * 60000, phones: { CX300: '+15550001111' } };
const goodDay = { station: 'DII5', day: D, updatedAt: NOW - 20 * 60000, byRoute: { CX300: '+15550002222', CX301: '+15550003333' } };

test('fallback: primary transient present and valid -> uses primary (day file ignored)', () => {
  const s = fbSetup(); withEnv(s.envv, () => {
    s.transient(goodTransient); s.dayFile(goodDay);
    const r = TX.loadRoutePhones('DII5', D, NOW);
    assert.strictEqual(r.source, 'transient'); assert.strictEqual(r.problem, undefined); assert.deepStrictEqual(Object.keys(r.map).sort(), ['CX300']);
    assert.strictEqual(r.map.CX300, '+15550001111');
  });
});

test('fallback: primary missing / unreadable / stale / wrong day + valid day file -> uses the private daily route-phone file', () => {
  [['missing', null], ['unreadable', '{not json'], ['stale', Object.assign({}, goodTransient, { capturedAt: NOW - 3 * 3600000 })], ['wrong day', Object.assign({}, goodTransient, { day: '2026-12-07' })], ['wrong station', Object.assign({}, goodTransient, { station: 'DII4' })]].forEach(([label, prim]) => {
    const s = fbSetup(); withEnv(s.envv, () => {
      if (prim != null) s.transient(prim); const df = s.dayFile(goodDay);
      const r = TX.loadRoutePhones('DII5', D, NOW);
      assert.strictEqual(r.source, 'day-file', label); assert.strictEqual(r.problem, undefined, label);
      assert.deepStrictEqual(Object.keys(r.map).sort(), ['CX300', 'CX301'], label); assert.strictEqual(r.map.CX301, '+15550003333', label);
      assert.ok(fs.existsSync(df), label + ': day file never deleted');
    });
  });
});

test('fallback: day file stale (>60 min), undated, wrong station, wrong day, or missing -> nobody texted, reason names both files', () => {
  [['stale', Object.assign({}, goodDay, { updatedAt: NOW - 61 * 60000 }), /min old/],
   ['undated', Object.assign({}, goodDay, { updatedAt: undefined }), /undated/],
   ['wrong station', Object.assign({}, goodDay, { station: 'DII4' }), /is for DII4, not DII5/],
   ['wrong day', Object.assign({}, goodDay, { day: '2026-12-07' }), /is for 2026-12-07, not/],
   ['missing', null, /missing or unreadable/]].forEach(([label, dayObj, re]) => {
    const s = fbSetup(); withEnv(s.envv, () => {
      if (dayObj) s.dayFile(dayObj);
      const r = TX.loadRoutePhones('DII5', D, NOW);
      assert.deepStrictEqual(r.map, {}, label); assert.match(r.problem, /lrts-phones-DII5\.json missing or unreadable/, label);
      assert.match(r.problem, /fallback daily route-phone file not usable/, label); assert.match(r.problem, re, label);
    });
  });
  // exactly 60 min old is still accepted
  const s = fbSetup(); withEnv(s.envv, () => { s.dayFile(Object.assign({}, goodDay, { updatedAt: NOW - 60 * 60000 })); assert.strictEqual(TX.loadRoutePhones('DII5', D, NOW).source, 'day-file'); });
});

test('fallback: never reads personal-phone day files; test envs that redirect the transient folder do not reach the live private folder', () => {
  const s = fbSetup(); withEnv(s.envv, () => {
    fs.writeFileSync(path.join(s.day, 'personal-phones-DII5-' + D + '.json'), JSON.stringify({ station: 'DII5', day: D, updatedAt: NOW, byTid: { T0: '+15550004444' } }));
    const r = TX.loadRoutePhones('DII5', D, NOW); assert.deepStrictEqual(r.map, {}); assert.ok(r.problem);
  });
  withEnv({ EFF_PHONES_DIR: s.prim, LRTS_DOWNLOADS: null, EFF_DAY_PHONES_DIR: null, PC_PRIVATE: s.day }, () => {
    assert.strictEqual(TX.dayPhonesFile('DII5', D), null);
    s.dayFile(goodDay); assert.deepStrictEqual(TX.loadRoutePhones('DII5', D, NOW).map, {});
  });
  withEnv({ EFF_PHONES_DIR: null, LRTS_DOWNLOADS: null, EFF_DAY_PHONES_DIR: null, PC_PRIVATE: null }, () => {
    assert.strictEqual(TX.dayPhonesFile('DII4', '2026-12-12'), path.join('/home/box/pace-check-private', 'route-phones-DII4-2026-12-12.json'));
  });
});

test('fallback end-to-end: LIVE wave with no transient capture but a fresh private day file builds the Quo send file', { skip: !have }, () => {
  const e = env('15:47'); const codes = seed(e, '15:47', 2); const day = mkdir('fbd-');
  const byRoute = {}; codes.forEach((c, i) => { byRoute[c] = '616-555-01' + (31 + i); });
  fs.writeFileSync(path.join(day, 'route-phones-DII5-' + D + '.json'), JSON.stringify({ station: 'DII5', day: D, updatedAt: T('15:47') - 20 * 60000, byRoute }));
  const r = tasks(Object.assign(e, { EFF_DAY_PHONES_DIR: day }), ['extras'], { EFF_RUN_START: String(T('15:46')) });
  assert.strictEqual(r.status, 0, r.stdout + r.stderr);
  assert.match(r.stdout, /LIVE QUO WAVE:/); assert.ok(fs.existsSync(quoAll(e)) && !fs.existsSync(quoOf(e)));
  assert.doesNotMatch(r.stdout, /NOT texted/);
  assert.strictEqual(stateOf(e).texts.length, 2);
});

// ---- Dec 12 2026: per-driver route-phone resolution on multi-driver / rescued routes (fake numbers only; nothing is sent) ----
const PA = '+16165550201', PB = '+16165550202', PC = '+16165550203', PD = '+16165550204';
const multi = { transporterIds: ['TA', 'TB'] }, solo = { transporterIds: ['TA'] };
const A = { code: 'CX304', driver: 'Dayton Alpha', transporterId: 'TA' }, B = { code: 'CX304', driver: 'Beth Bravo-Smith', transporterId: 'TB' };
const layer = (name, map, maps) => ({ name, map: map || {}, maps: Object.assign({ byTid: {}, byRouteTid: {}, byDriver: {}, tidRoute: {}, routeTids: {}, ambiguous: [] }, maps || {}) });

test('per driver: multi-driver route omitted from byRoute as ambiguous, byTransporter has each driver -> the enrolled driver resolves cleanly', () => {
  const ph = { layers: [layer('transient', {}, { byTid: { TA: PA, TB: PB }, ambiguous: ['CX304'] })] };
  assert.deepStrictEqual(TX.phoneForDriver(A, multi, ph), { to: PA, via: 'transporter/transient' });
  assert.deepStrictEqual(TX.phoneForDriver(B, multi, ph), { to: PB, via: 'transporter/transient' });
});

test('per driver: driver A enrolled and driver B rescued on the same route -> A\'s own phone, never B\'s (and never the other way round)', () => {
  const ph = { layers: [layer('transient', {}, { byTid: { TA: PA, TB: PB }, byRouteTid: { 'CX304:TA': PA, 'CX304:TB': PB }, ambiguous: ['CX304'] })] };
  assert.strictEqual(TX.phoneForDriver(A, multi, ph).to, PA); assert.notStrictEqual(TX.phoneForDriver(A, multi, ph).to, PB);
  assert.strictEqual(TX.phoneForDriver(B, multi, ph).to, PB);
  // only B has a phone: A is skipped (no guessing from the route), B is not mistaken for A
  const onlyB = { layers: [layer('transient', {}, { byTid: { TB: PB }, byRouteTid: { 'CX304:TB': PB }, ambiguous: ['CX304'] })] };
  const r = TX.phoneForDriver(A, multi, onlyB); assert.strictEqual(r.to, undefined); assert.match(r.skip, /could be tied to this driver/);
});

test('per driver: route phone that the capture tied to another driver is never used; one tied to this driver or an unattributed solo route is', () => {
  const tiedB = { layers: [layer('transient', { CX304: PB }, { routeTids: { CX304: ['TB'] } })] };
  assert.ok(TX.phoneForDriver(A, multi, tiedB).skip); assert.strictEqual(TX.phoneForDriver(B, multi, tiedB).to, PB);
  assert.strictEqual(TX.phoneForDriver(A, solo, { layers: [layer('transient', { CX304: PA })] }).to, PA);                 // legacy capture, one driver on the route
  assert.strictEqual(TX.phoneForDriver(A, multi, { layers: [layer('transient', { CX304: PA })] }).via, 'route/transient'); // legacy capture, route not ambiguous: unchanged behaviour
  assert.ok(TX.phoneForDriver(A, multi, { layers: [layer('transient', { CX304: PA }, { ambiguous: ['CX304'] })] }).skip);   // listed ambiguous: never
});

test('per driver: transient capture drops the route/driver, the private day file still has them -> resolved per driver from the day file (transient wins when both have it)', () => {
  const day = layer('day-file', { CX304: PD }, { byTid: { TA: PA, TB: PB }, byRouteTid: { 'CX304:TA': PA } });
  assert.deepStrictEqual(TX.phoneForDriver(A, multi, { layers: [layer('transient', {}, { ambiguous: ['CX304'] }), day] }), { to: PA, via: 'transporter-on-route/day-file' });
  assert.deepStrictEqual(TX.phoneForDriver(B, multi, { layers: [layer('transient', {}, { ambiguous: ['CX304'] }), day] }), { to: PB, via: 'transporter/day-file' });
  // a fresh transient entry beats the older day-file entry for the same driver
  assert.strictEqual(TX.phoneForDriver(B, multi, { layers: [layer('transient', {}, { byTid: { TB: PC } }), day] }).to, PC);
  // legacy day file (byRoute only, from an earlier solo capture): not used on a route that now has several drivers, used while it is still a solo route
  assert.ok(TX.phoneForDriver(A, multi, { layers: [layer('day-file', { CX304: PA })] }).skip);
  assert.strictEqual(TX.phoneForDriver(A, solo, { layers: [layer('day-file', { CX304: PA })] }).to, PA);
  // day-file route phone with recorded driver attribution: only that driver
  const att = { layers: [layer('day-file', { CX304: PA }, { routeTids: { CX304: ['TA'] } })] };
  assert.strictEqual(TX.phoneForDriver(A, multi, att).to, PA); assert.ok(TX.phoneForDriver(B, multi, att).skip);
});

test('per driver: name fallback (full name and first+last), pinned driver phones, invalid / Operations numbers', () => {
  const byName = { layers: [layer('transient', {}, { byDriver: { 'dayton alpha': PA, 'beth smith': PB } })] };
  assert.strictEqual(TX.phoneForDriver({ code: 'CX304', driver: 'DAYTON  Alpha', transporterId: 'TZ' }, multi, byName).via, 'driver-name/transient');
  assert.strictEqual(TX.phoneForDriver({ code: 'CX304', driver: 'Beth Marie Smith', transporterId: 'TZ' }, multi, byName).to, PB);
  assert.deepStrictEqual(TX.nameKeys('Nevaeh Lanae Dawn Hiner'), ['nevaeh lanae dawn hiner', 'nevaeh hiner']);
  // a driver phone the capture pinned to another route today is not used on this route
  const pinned = { layers: [layer('day-file', {}, { byTid: { TA: PA }, tidRoute: { TA: 'CX100' } })] };
  assert.ok(TX.phoneForDriver(A, multi, pinned).skip); assert.strictEqual(TX.phoneForDriver({ code: 'CX100', driver: 'x', transporterId: 'TA' }, multi, pinned).to, PA);
  assert.match(TX.phoneForDriver(A, multi, { layers: [layer('transient', {}, { byTid: { TA: '12345' } })] }).skip, /not a valid US number/);
  assert.match(TX.phoneForDriver(A, multi, { layers: [layer('transient', {}, { byTid: { TA: TX.QUO.from } })] }).skip, /Operations number/);
  assert.match(TX.phoneForDriver(A, solo, { layers: [] }).skip, /not falling back to a personal number/);
});

test('loadRoutePhones: per-driver maps load from the transient capture and from the day file; both layers are kept when both are valid', () => {
  const s = fbSetup(); withEnv(s.envv, () => {
    s.transient({ station: 'DII5', day: D, capturedAt: NOW - 5 * 60000, phones: {}, ambiguous: ['CX304'], byTransporter: { TA: PA }, byDriver: { 'dayton alpha': PA }, routeTids: {} });
    s.dayFile({ station: 'DII5', day: D, updatedAt: NOW - 20 * 60000, byRoute: {}, byTransporter: { TB: PB }, byRouteTransporter: { 'CX304:TB': PB } });
    const r = TX.loadRoutePhones('DII5', D, NOW);
    assert.strictEqual(r.source, 'transient'); assert.deepStrictEqual(r.layers.map(l => l.name), ['transient', 'day-file']);
    assert.strictEqual(TX.phoneForDriver(A, multi, r).to, PA); assert.strictEqual(TX.phoneForDriver(B, multi, r).to, PB);
    // transient gone: day file alone still serves the per-driver numbers
    fs.unlinkSync(path.join(s.prim, 'lrts-phones-DII5.json'));
    const r2 = TX.loadRoutePhones('DII5', D, NOW); assert.strictEqual(r2.source, 'day-file'); assert.strictEqual(TX.phoneForDriver(B, multi, r2).to, PB); assert.ok(TX.phoneForDriver(A, multi, r2).skip);
    // nothing usable -> still a problem, nobody texted
    fs.unlinkSync(path.join(s.day, 'route-phones-DII5-' + D + '.json')); assert.ok(TX.loadRoutePhones('DII5', D, NOW).problem);
  });
});

test('LIVE wave end-to-end: rescued multi-driver route (capture marks the route ambiguous) -> enrolled driver is texted at THEIR phone only; personal number unused', { skip: !have }, () => {
  const e = env('15:47'); const codes = seed(e, '15:47', 2); const [a, b] = codes;
  const sf = path.join(e.EFF_DATA_DIR, 'snap-DII5-' + D + '-live.json'), snap = JSON.parse(fs.readFileSync(sf, 'utf8'));
  snap.routes[0].transporterIds = ['T0', 'T9'];   // rescue: a second driver (T9) joined the enrolled driver (T0)
  fs.writeFileSync(sf, JSON.stringify(snap));
  phonesFile(e, '15:47', { [b]: '616-555-0232' }, { ambiguous: [a], byTransporter: { T0: '616-555-0231', T9: '616-555-0299' }, byRouteTransporter: { [a + ':T0']: '616-555-0231', [a + ':T9']: '616-555-0299' }, byDriver: {}, routeTids: {} });
  const r = tasks(e, ['extras'], { EFF_RUN_START: String(T('15:46')) });
  assert.strictEqual(r.status, 0, r.stdout + r.stderr);
  const q = JSON.parse(fs.readFileSync(r.stdout.match(/LIVE QUO WAVE: (\S+)/)[1], 'utf8'));
  assert.deepStrictEqual(q.calls[0].codes, [a, b]);
  assert.deepStrictEqual(q.calls[0].args.messages.map(m => m.to), ['+16165550231', '+16165550232']);
  assert.doesNotMatch(JSON.stringify(q), /0299|0100|PERSONAL/);
  assert.doesNotMatch(r.stdout, /NOT texted/);
  const leak = /616\D{0,3}555\D{0,3}02(31|32|99)|\+1616555023|\+16165550299/;
  assert.doesNotMatch(r.stdout, leak); [e.EFF_STATE_DIR, e.EFF_OUT_DIR].forEach(dir => allFiles(dir).forEach(f => assert.doesNotMatch(fs.readFileSync(f, 'utf8'), leak, f)));
  assert.strictEqual(stateOf(e).texts.length, 2);
});

test('LIVE wave end-to-end: transient capture lacks the enrolled driver, private day file has them by transporter id -> still texted', { skip: !have }, () => {
  const e = env('15:47'); const codes = seed(e, '15:47', 2); const [a, b] = codes; const day = mkdir('fbd-');
  const sf = path.join(e.EFF_DATA_DIR, 'snap-DII5-' + D + '-live.json'), snap = JSON.parse(fs.readFileSync(sf, 'utf8'));
  snap.routes[0].transporterIds = ['T0', 'T9']; fs.writeFileSync(sf, JSON.stringify(snap));
  phonesFile(e, '15:47', { [b]: '616-555-0242' }, { ambiguous: [a] });                      // route a dropped from this run's capture
  fs.writeFileSync(path.join(day, 'route-phones-DII5-' + D + '.json'), JSON.stringify({ station: 'DII5', day: D, updatedAt: T('15:47') - 20 * 60000, byRoute: { [a]: '616-555-0299' }, byTransporter: { T0: '616-555-0241' } }));   // stale solo byRoute must NOT be used on the now multi-driver route
  const r = tasks(Object.assign(e, { EFF_DAY_PHONES_DIR: day }), ['extras'], { EFF_RUN_START: String(T('15:46')) });
  assert.strictEqual(r.status, 0, r.stdout + r.stderr);
  const q = JSON.parse(fs.readFileSync(r.stdout.match(/LIVE QUO WAVE: (\S+)/)[1], 'utf8'));
  assert.deepStrictEqual(q.calls[0].args.messages.map(m => m.to), ['+16165550241', '+16165550242']); assert.doesNotMatch(JSON.stringify(q), /0299/);
});

// ---- Dec 12 2026 (Clifford: "combine them"): DII5 + DII4 :30 waves are ONE Quo batch, one summary, per-station records. Fake numbers only; nothing is sent. ----
function snapN(st, nowEt, n, prefix) {
  const pulledAt = T(nowEt) - 2 * 60000;
  return { station: st, mode: 'live', status: 'ok', date: D, pulledAt, routes: Array.from({ length: n }, (_, i) => ({ code: 'CX' + (prefix + i), driver: 'Driver' + st + i + ' Test' + String.fromCharCode(65 + (i % 26)), transporterIds: [st + 'T' + i], addon: false, blockHrs: 10,
    clockIn: T('11:00'), clockInSrc: 'standup', projOut: T('20:30'), live: { done: 20 + i, total: 150, todayRatio: 0.9, behindMin: 10 + i, projLast: T('19:30'), lastAt: pulledAt - 4 * 60000, finished: false, notStarted: false, breakAdded: 0 } })) };
}
// n5 / n4 enrolled routes per station; code5/code4 = first route number of each station (equal numbers prove routes are keyed per station). phones: {DII5: {code: phone}, DII4: {...}}
function seed2(e, nowEt, n5, n4, phones, o) {
  o = o || {}; const code4 = o.code4 == null ? 300 : o.code4;
  [['DII5', n5, 300], ['DII4', n4, code4]].forEach(([st, n, pre]) => {
    const snap = snapN(st, nowEt, n, pre);
    fs.writeFileSync(path.join(e.EFF_DATA_DIR, 'snap-' + st + '-' + D + '-live.json'), JSON.stringify(snap));
    const s = { station: st, date: D, enrolled: snap.routes.map(r => ({ code: r.code, driver: r.driver, transporterId: r.transporterIds[0], matchedBy: 'test' })), unmatched: [], lateOptIns: [], texts: [], waves: [], leaderboards: [], failures: [], finalTexted: {}, optIn: posted, enrolledAt: 'x' };
    fs.writeFileSync(path.join(e.EFF_STATE_DIR, D + '-' + st + '.json'), JSON.stringify(s));
    if (phones && phones[st]) fs.writeFileSync(path.join(e.EFF_PHONES_DIR, 'lrts-phones-' + st + '.json'), JSON.stringify({ station: st, day: D, capturedAt: T(nowEt) - 90000, phones: phones[st], ambiguous: [], fieldPaths: [] }));
  });
}
const stOf = (e, st) => JSON.parse(fs.readFileSync(path.join(e.EFF_STATE_DIR, D + '-' + st + '.json'), 'utf8'));
const run5 = (e, extra) => tasks(e, ['extras'], Object.assign({ EFF_RUN_START: String(T('15:16')) }, extra || {}));   // the :15 ET run takes both stations' :30 waves
const afterCmds = out => out.split('\n').filter(l => /^AFTER: ALL /.test(l));
const sh = (e, cmd) => cp.spawnSync('bash', ['-c', cmd], { env: Object.assign({}, process.env, e), encoding: 'utf8' });
const LEAK = /616\D{0,3}555\D{0,3}0\d{3}|\+1616555\d{4}/;

test('combined: both stations due -> ONE Quo file, ONE bulk call (all recipients), ONE summary, per-station AFTER records', () => {
  const e = env('15:17'); seed2(e, '15:17', 2, 2, { DII5: { CX300: '616-555-0111', CX301: '616-555-0112' }, DII4: { CX300: '616-555-0221', CX301: '616-555-0222' } });
  const r = run5(e); assert.strictEqual(r.status, 0, r.stdout + r.stderr);
  assert.strictEqual((r.stdout.match(/LIVE QUO WAVE:/g) || []).length, 1); assert.strictEqual((r.stdout.match(/LIVE SUMMARY:/g) || []).length, 1);
  assert.match(r.stdout, /LIVE QUO WAVE: \S+lrts-quo-wave-ALL\.json .*send-bulk-messages x4; COMBINED DII5 \+ DII4/);
  assert.match(r.stdout, /LIVE SUMMARY: \S+out\S*\/2026-12-08\/LIVE-ALL-330p\.md|LIVE SUMMARY: \S+LIVE-ALL-330p\.md/);
  const qf = quoAll(e); assert.ok(fs.existsSync(qf)); assert.strictEqual(fs.statSync(qf).mode & 0o777, 0o600);
  assert.ok(!fs.existsSync(quoOf(e)) && !fs.existsSync(path.join(e.EFF_PHONES_DIR, 'lrts-quo-wave-DII4.json')), 'per-station send files are merged then removed');
  const q = JSON.parse(fs.readFileSync(qf, 'utf8'));
  assert.strictEqual(q.combined, true); assert.deepStrictEqual(q.stations, ['DII5', 'DII4']); assert.strictEqual(q.from, '+16163334085'); assert.strictEqual(q.inboxId, 'PNX0ANYmnR');
  assert.strictEqual(q.calls.length, 1); assert.strictEqual(q.calls[0].tool, 'send-bulk-messages');
  assert.deepStrictEqual(q.calls[0].args.messages.map(m => m.to), ['+16165550111', '+16165550112', '+16165550221', '+16165550222']);
  assert.deepStrictEqual(q.calls[0].refs, ['DII5:CX300', 'DII5:CX301', 'DII4:CX300', 'DII4:CX301']);   // same route numbers at both stations stay distinct
  // one combined summary: both stations, route codes, names, bodies, last 4 only
  const sum = fs.readFileSync(r.stdout.match(/LIVE SUMMARY: (\S+)/)[1], 'utf8');
  assert.match(sum, /^LIVE texts, combined 3:30p ET wave \(DII5 3:30p ET \+ DII4 2:30p CT\)/); assert.match(sum, /\nDII5 3:30p ET \(data read /); assert.match(sum, /\nDII4 2:30p CT \(data read /);
  ['0111', '0112', '0221', '0222'].forEach(l => assert.match(sum, new RegExp('\\(\\*\\*\\*\\) \\*\\*\\*-' + l)));
  assert.strictEqual((sum.match(/^• CX30\d /gm) || []).length, 4);
  // claims first (per station), then the AFTER commands record each station's own codes
  ['DII5', 'DII4'].forEach(st => assert.deepStrictEqual(stOf(e, st).texts.map(x => x.status + ':' + x.slot), ['sending:' + (st === 'DII5' ? '3:30p' : '2:30p'), 'sending:' + (st === 'DII5' ? '3:30p' : '2:30p')]));
  const af = afterCmds(r.stdout); const ok = af.find(l => /accepted|When it was accepted/.test(l)); assert.ok(ok, af.join('\n'));
  assert.match(ok, /--station DII5 --what textsSent --status sent --wave \S+textwave-DII5-\d+p\.json --codes CX300,CX301 && .*--station DII4 --what textsSent --status sent --wave \S+textwave-DII4-\d+p\.json --codes CX300,CX301/);
  assert.ok(af.some(l => /REFUSED/.test(l) && /--status failed/.test(l) && /--station DII5/.test(l) && /--station DII4/.test(l)));
  assert.ok(af.some(l => /UNKNOWN/.test(l)));
  // privacy: no phone number in stdout, state, out/
  assert.doesNotMatch(r.stdout, LEAK); [e.EFF_STATE_DIR, e.EFF_OUT_DIR].forEach(dir => allFiles(dir).forEach(f => assert.doesNotMatch(fs.readFileSync(f, 'utf8'), LEAK, f)));
  // run the recorded command exactly as printed: both stations flip to sent
  const cmd = ok.replace(/^.*?accepted:\s{2}/, ''); const rr = sh(e, cmd); assert.strictEqual(rr.status, 0, rr.stderr + cmd);
  ['DII5', 'DII4'].forEach(st => assert.deepStrictEqual(stOf(e, st).texts.map(x => x.status), ['sent', 'sent']));
  // re-run in the same window: nothing is texted twice
  fs.unlinkSync(qf); const r2 = run5(e); assert.doesNotMatch(r2.stdout, /LIVE QUO WAVE/); assert.ok(!fs.existsSync(qf));
});

test('combined: only one station present (DII5 only, then DII4 only) still builds a clean combined file + summary + that station\'s record', () => {
  let e = env('15:17'); seed2(e, '15:17', 2, 0, { DII5: { CX300: '616-555-0111', CX301: '616-555-0112' } });
  let r = run5(e); assert.strictEqual(r.status, 0, r.stdout + r.stderr);
  let q = JSON.parse(fs.readFileSync(quoAll(e), 'utf8')); assert.deepStrictEqual(q.stations, ['DII5']); assert.strictEqual(q.calls.length, 1); assert.strictEqual(q.calls[0].tool, 'send-bulk-messages'); assert.deepStrictEqual(q.calls[0].refs, ['DII5:CX300', 'DII5:CX301']);
  let sum = fs.readFileSync(r.stdout.match(/LIVE SUMMARY: (\S+)/)[1], 'utf8'); assert.match(sum, /\(DII5 3:30p ET\)/); assert.doesNotMatch(sum, /DII4 /);
  assert.doesNotMatch(afterCmds(r.stdout).join('\n'), /--station DII4/);
  e = env('15:17'); seed2(e, '15:17', 0, 2, { DII4: { CX300: '616-555-0221', CX301: '616-555-0222' } });
  r = run5(e); assert.strictEqual(r.status, 0, r.stdout + r.stderr);
  q = JSON.parse(fs.readFileSync(quoAll(e), 'utf8')); assert.deepStrictEqual(q.stations, ['DII4']); assert.strictEqual(q.calls[0].tool, 'send-bulk-messages');
  sum = fs.readFileSync(r.stdout.match(/LIVE SUMMARY: (\S+)/)[1], 'utf8'); assert.match(sum, /combined 3:30p ET wave \(DII4 2:30p CT\)/); assert.doesNotMatch(afterCmds(r.stdout).join('\n'), /--station DII5/);
  assert.strictEqual(stOf(e, 'DII4').waves[0].slot, '2:30p');
});

test('combined: ONE total recipient across both stations -> a single send-message (not a bulk call)', () => {
  const e = env('15:17'); seed2(e, '15:17', 1, 1, { DII5: { CX300: 'junk' }, DII4: { CX300: '616-555-0221' } });   // DII5's only route has no valid phone
  const r = run5(e); assert.strictEqual(r.status, 0, r.stdout + r.stderr);
  const q = JSON.parse(fs.readFileSync(quoAll(e), 'utf8')); assert.strictEqual(q.calls.length, 1); assert.strictEqual(q.calls[0].tool, 'send-message');
  assert.deepStrictEqual(Object.keys(q.calls[0].args).sort(), ['content', 'from', 'to']); assert.strictEqual(q.calls[0].args.to, '+16165550221'); assert.deepStrictEqual(q.calls[0].refs, ['DII4:CX300']);
  assert.match(r.stdout, /NOT texted \(no usable route-assigned phone/); assert.match(r.stdout, /send-message x1; COMBINED DII4;/);
  const sum = fs.readFileSync(r.stdout.match(/LIVE SUMMARY: (\S+)/)[1], 'utf8'); assert.match(sum, /Not texted: DII5 CX300 /); assert.doesNotMatch(sum, LEAK);
  assert.strictEqual(stOf(e, 'DII5').texts.length, 0);   // nobody at DII5 was claimed
});

test('combined: more than 40 recipients across the stations -> chunked calls; every call records each station\'s own codes', () => {
  const e = env('15:17'); const p5 = {}, p4 = {}; for (let i = 0; i < 21; i++) p5['CX' + (300 + i)] = '616-555-' + String(1000 + i); for (let i = 0; i < 20; i++) p4['CX' + (300 + i)] = '616-556-' + String(1000 + i);
  seed2(e, '15:17', 21, 20, { DII5: p5, DII4: p4 });
  const r = run5(e); assert.strictEqual(r.status, 0, r.stdout + r.stderr);
  const q = JSON.parse(fs.readFileSync(quoAll(e), 'utf8')); assert.deepStrictEqual(q.calls.map(c => c.tool + ':' + c.codes.length), ['send-bulk-messages:40', 'send-message:1']);
  assert.strictEqual(q.calls[0].refs.filter(x => x.indexOf('DII5:') === 0).length, 21); assert.strictEqual(q.calls[0].refs.filter(x => x.indexOf('DII4:') === 0).length, 19); assert.deepStrictEqual(q.calls[1].refs, ['DII4:CX319']);
  const af = afterCmds(r.stdout); const c1 = af.find(l => /call 1 \(.*accepted/.test(l)), c2 = af.find(l => /call 2 \(.*accepted/.test(l));
  assert.match(c1, /--station DII5 .*--codes CX300,CX301,/); assert.match(c1, /--station DII4 .*--codes CX300,/); assert.doesNotMatch(c1.slice(c1.indexOf('--station DII4')), /CX319/); assert.match(c1.slice(0, c1.indexOf('--station DII4')), /CX320/);
  assert.match(c2, /--station DII4 .*--codes CX319$/); assert.doesNotMatch(c2, /--station DII5/);
  assert.strictEqual(af.filter(l => /REFUSED/.test(l)).length, 2);
  // record call 2 only: just DII4 CX319 flips, everything else stays 'sending'
  assert.strictEqual(sh(e, c2.replace(/^.*accepted:\s{2}/, '')).status, 0);
  assert.strictEqual(stOf(e, 'DII4').texts.filter(x => x.status === 'sent').map(x => x.code).join(), 'CX319'); assert.strictEqual(stOf(e, 'DII5').texts.filter(x => x.status === 'sent').length, 0);
});

test('combined: the same phone on routes of both stations is ambiguous -> neither is texted, claims released, others still go out', () => {
  const e = env('15:17'); seed2(e, '15:17', 2, 2, { DII5: { CX300: '616-555-0111', CX301: '616-555-0112' }, DII4: { CX300: '616-555-0111', CX301: '616-555-0222' } });
  const r = run5(e); assert.strictEqual(r.status, 0, r.stdout + r.stderr);
  assert.match(r.stdout, /NOT texted \(the same route phone is on routes of both stations, ambiguous\): DII5 CX300, DII4 CX300/);
  const q = JSON.parse(fs.readFileSync(quoAll(e), 'utf8')); assert.deepStrictEqual(q.calls[0].refs, ['DII5:CX301', 'DII4:CX301']);
  assert.deepStrictEqual(stOf(e, 'DII5').texts.map(x => x.code + ':' + x.status), ['CX300:failed', 'CX301:sending']); assert.deepStrictEqual(stOf(e, 'DII4').texts.map(x => x.code + ':' + x.status), ['CX300:failed', 'CX301:sending']);
  const ok = afterCmds(r.stdout).find(l => /When it was accepted/.test(l)); assert.match(ok, /--station DII5 .*--codes CX301 && .*--station DII4 .*--codes CX301$/);
  assert.strictEqual(sh(e, ok.replace(/^.*accepted:\s{2}/, '')).status, 0);
  assert.deepStrictEqual(stOf(e, 'DII5').texts.map(x => x.status), ['failed', 'sent']);   // the released claim is never flipped to sent
  const sum = fs.readFileSync(r.stdout.match(/LIVE SUMMARY: (\S+)/)[1], 'utf8'); assert.match(sum, /Not texted: .*DII5 CX300 \(same route phone on both stations, ambiguous\)/);
});

test('combined: no usable phone at either station -> no combined file, an old combined file is removed, nothing claimed', () => {
  const e = env('15:17'); seed2(e, '15:17', 1, 1, null);   // no route-phone captures at all
  fs.writeFileSync(quoAll(e), '{"stale":"+1616555[REDACTED]"}', { mode: 0o600 });
  const r = run5(e); assert.strictEqual(r.status, 0, r.stdout + r.stderr);
  assert.doesNotMatch(r.stdout, /LIVE QUO WAVE|LIVE SUMMARY/); assert.ok(!fs.existsSync(quoAll(e)));
  assert.match(r.stdout, /DII5 3:30p wave, NOT texted/); assert.match(r.stdout, /DII4 2:30p wave, NOT texted/);
  assert.strictEqual(stOf(e, 'DII5').texts.length + stOf(e, 'DII4').texts.length, 0);
});

test('combined: practice mode is unchanged (per-station PRACTICE blocks, no Quo file); combineQuo is pure and keeps station order', () => {
  const e = env('15:17', { EFF_TEXTING: 'practice' }); seed2(e, '15:17', 1, 1, null);
  const r = run5(e); assert.match(r.stdout, /PRACTICE BLOCK: .*PRACTICE-DII5-330p\.md/); assert.match(r.stdout, /PRACTICE BLOCK: .*PRACTICE-DII4-230p\.md/); assert.ok(!fs.existsSync(quoAll(e)));
  const mkq = (st, tos) => ({ calls: [{ tool: tos.length === 1 ? 'send-message' : 'send-bulk-messages', codes: tos.map((_, i) => 'CX' + (1 + i)), args: tos.length === 1 ? { from: TX.QUO.from, to: tos[0], content: 'a' } : { from: TX.QUO.from, messages: tos.map((t, i) => ({ to: t, content: 'b' + i })) } }] });
  const c = TX.combineQuo([{ station: 'DII5', q: mkq('DII5', ['+16165550101']) }, { station: 'DII4', q: mkq('DII4', ['+16165550102', '+16165550103']) }]);
  assert.deepStrictEqual(c.items.map(x => x.station + ':' + x.code), ['DII5:CX1', 'DII4:CX1', 'DII4:CX2']); assert.strictEqual(c.calls.length, 1); assert.strictEqual(c.calls[0].tool, 'send-bulk-messages'); assert.deepStrictEqual(c.dropped, []);
  assert.deepStrictEqual(TX.combineQuo([]).calls, []); assert.strictEqual(TX.quoAllFile().slice(-23), 'lrts-quo-wave-ALL.json'.padStart(23, TX.quoAllFile().slice(-23, -22)));
});

test('cleanup: onroad-prep.js (start of run) and onroad-cleanup.sh (end of run) both delete the combined lrts-quo-wave-ALL.json', () => {
  const prep = fs.readFileSync('/workspace/ops-center-build/late-rts/pipeline/onroad-prep.js', 'utf8');
  const re = new RegExp(prep.match(/\/(\^lrts-\(phones-[^\n]*?\$)\/\.test/)[1]);
  ['lrts-quo-wave-ALL.json', 'lrts-quo-wave-ALL.json.tmp', 'lrts-quo-wave-DII5.json', 'lrts-phones-DII4.json'].forEach(f => assert.ok(re.test(f), f));
  ['lrts-quo-wave-ALL2.json', 'keep.pdf', 'lrts-phones-ALL.json'].forEach(f => assert.ok(!re.test(f), f));
  const dl = mkdir('txdl2-'), q = mkdir('txq2-'); fs.writeFileSync(path.join(dl, 'lrts-quo-wave-ALL.json'), '{"x":"+16165550111"}'); fs.writeFileSync(path.join(q, 'lrts-quo-wave-ALL.json'), '{}');
  const r = cp.spawnSync('bash', [CLEANUP], { env: Object.assign({}, process.env, { LRTS_RUNS: mkdir('txrun2-'), LRTS_DOWNLOADS: dl, EFF_QUO_DIR: q }), encoding: 'utf8' });
  assert.strictEqual(r.status, 0, r.stderr); assert.deepStrictEqual(fs.readdirSync(dl), []); assert.deepStrictEqual(fs.readdirSync(q), []);
});
