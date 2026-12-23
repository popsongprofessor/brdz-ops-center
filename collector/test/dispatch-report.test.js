'use strict';
const test = require('node:test'), assert = require('node:assert'), os = require('os'), fs = require('fs'), path = require('path');
const D = require('../src/dispatch-report'), { Sink } = require('../src/sink');
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'dr-'));
const DAY = '2026-12-22', ct = (h, d = DAY) => Date.parse(`${d}T${h}:00-06:00`);
const TASKS = [{ id: 'a', section: 'Morning', text: 'Check <EDV>', due: '08:45' }, { id: 'b', section: 'Morning', text: 'Create bags', due: '10:10' }, { id: 'c', section: 'Close', text: 'Close out', due: '21:30' },
  { id: 'd', section: 'Close', text: 'Fridays', due: '21:30', days: [5] }, { id: 'e', section: 'Ongoing', text: 'Discord', every: 'asneeded' },
  { id: 'f', section: 'Close', text: 'One time today', every: 'once', dueDate: DAY }, { id: 'g', section: 'Close', text: 'One time other', every: 'once', dueDate: '2026-12-23' },
  { id: 'h', section: 'Close', text: 'Weekly Tuesday', every: 'week', dueDow: 2 }];
const tick = (id, at, o = {}) => ({ id, period: DAY, n: 1, by: 'Sam', at, ...o });
const ENTRIES = [tick('a', ct('08:40'), { note: 'Two vans\nswapped' }), tick('b', ct('10:30')), tick('h', ct('09:00', '2026-12-21'), { period: '2026-12-20' })];
const NOW = ct('21:50'), SUB = { DII4: { by: 'Sam', at: ct('21:45'), note: 'Good <day>' } };
function site({ subs = SUB, calls = [], fail } = {}) {
  return async (u, o) => { const q = new URL(u).searchParams; calls.push([u, o]); if (fail && fail(q)) return { ok: false, status: 500 };
    return { ok: true, json: async () => (q.get('submitted') ? { submitted: q.get('date') === DAY ? subs[q.get('station')] || null : null } : { entries: ENTRIES, tasks: TASKS }) }; };
}
const rig = (o = {}) => { const mails = [], texts = []; return { mails, texts, args: { dataDir: tmp(), key: 'k', now: NOW, textTo: '+15555550100', fetchImpl: site(), sink: { email: async m => { mails.push(m); if (o.mailFail) throw new Error('email not sent'); } }, send: async t => { texts.push(t); return o.textFail ? 'error: HTTP 500' : 'ok'; } } }; };

test('dispatch report: judged on the station clock, only what was due that day', () => {
  const r = D.build('DII4', DAY, { tasks: TASKS, entries: ENTRIES }, SUB.DII4), by = Object.fromEntries(r.rows.map(x => [x.id, x.state]));
  assert.deepStrictEqual(by, { a: 'ontime', b: 'late', c: 'missed', f: 'missed', h: 'ontime' });
  assert.strictEqual(D.build('DII5', DAY, { tasks: TASKS, entries: ENTRIES }).rows[0].state, 'late');   // 8:40 Central is 9:40 Eastern
  const m = D.render(r);
  assert.strictEqual(m.subject, 'DII4 dispatch, Tuesday, Dec 22: 2 of 5 tasks done on time');
  assert.match(m.html, /Check &lt;EDV&gt;/); assert.match(m.html, /Two vans<br>swapped/); assert.match(m.html, /Good &lt;day&gt;/); assert.match(m.html, /Submitted by Sam at 9:45 PM CT/); assert.match(m.html, /Create bags: .*Late.*10:30 AM, due 10:10 AM/);
});

test('dispatch report: one email and one text per submitted station and day', async () => {
  const { mails, texts, args } = rig(), calls = []; args.fetchImpl = site({ calls });
  assert.deepStrictEqual(await D.tick(args), [`DII4:${DAY}`]); await D.tick({ ...args, now: NOW + 60000 });
  assert.strictEqual(mails.length, 1); assert.strictEqual(mails[0].list, 'dispatcher'); assert.strictEqual(mails[0].id, `DII4:${DAY}`);
  assert.deepStrictEqual(texts, [{ to: '+15555550100', content: 'BRDZ Ops Center: the DII4 Dispatcher checklist report for Tuesday, Dec 22 is in your email.' }]);
  assert.ok(calls.every(([u, o]) => o.headers['X-Report-Key'] === 'k' && !u.includes('=k')));
});

test('dispatch report: waits for the last ticks, and still sends a day submitted after midnight', async () => {
  const { mails, args } = rig(), late = ct('00:20', '2026-12-23');
  args.fetchImpl = site({ subs: { DII4: { by: 'Sam', at: late } } });
  const dii4 = () => mails.filter(m => /^DII4/.test(m.id));
  await D.tick({ ...args, now: late + 30000 }); assert.strictEqual(dii4().length, 0);
  await D.tick({ ...args, now: late + 120000 }); assert.strictEqual(dii4().length, 1); assert.match(dii4()[0].html, /Wednesday, Dec 23 12:20 AM CT/);
});

test('dispatch report: failures retry without repeating what was sent', async () => {
  const m = rig({ mailFail: true }); await D.tick(m.args); await D.tick({ ...m.args, now: NOW + 60000 }); assert.strictEqual(m.mails.length, 1); assert.strictEqual(m.texts.length, 0);
  await D.tick({ ...m.args, now: NOW + 301000 }); assert.strictEqual(m.mails.length, 2);
  const t = rig({ textFail: true }); for (let i = 0; i < 6; i++) await D.tick({ ...t.args, now: NOW + i * 301000 }); assert.strictEqual(t.mails.length, 1); assert.strictEqual(t.texts.length, 3);
  const one = rig(); one.args.fetchImpl = site({ subs: { DII4: SUB.DII4, DII5: SUB.DII4 }, fail: q => q.get('station') === 'DII5' }); await D.tick(one.args); assert.strictEqual(one.mails.length, 1);
});

test('dispatch report: not submitted by 11:30 PM station time goes out once as it stands, and says so', async () => {
  const { mails, texts, args } = rig(); args.fetchImpl = site({ subs: {} });
  await D.tick({ ...args, now: ct('23:29') }); assert.deepStrictEqual(mails.map(m => m.id), [`DII5:${DAY}`]);   // 12:29 AM Eastern, still 11:29 PM Central
  await D.tick({ ...args, now: ct('23:33') }); assert.strictEqual(mails.length, 2); assert.strictEqual(mails[1].id, `DII4:${DAY}`);
  assert.match(mails[1].subject, /\(not submitted\)$/); assert.match(mails[1].html, /did not submit it by 11:30 PM CT/); assert.match(texts[1].content, /Dispatch did not submit it\.$/);
  args.fetchImpl = site({ subs: { DII4: { by: 'Sam', at: ct('23:40') } } }); await D.tick({ ...args, now: ct('23:50') }); assert.strictEqual(mails.length, 2);   // a later Submit does not send a second one
  const off = rig(); off.args.fetchImpl = site({ subs: {} }); await D.tick({ ...off.args, now: ct('23:33', '2026-12-25') }); assert.strictEqual(off.mails.length, 0);
});

test('dispatch report: preview sends nothing', async () => {
  const { args, mails } = rig(), r = await D.preview({ ...args, station: 'DII4' });
  assert.match(r.mail.subject, /DII4 dispatch/); assert.strictEqual(mails.length, 0);
});

test('sink script: the dispatcher report has its own addresses; the weekly one is unchanged', async () => {
  const props = { SINK_KEY: 's', REPORT_TO: 'owner@x', DISPATCH_REPORT_TO: 'owner@x,ops@x' }, sent = [];
  const gs = new Function('PropertiesService', 'MailApp', 'ContentService', fs.readFileSync(path.join(__dirname, '../apps-script/CollectorSink.gs'), 'utf8') + '\nreturn doPost;')(
    { getScriptProperties: () => ({ getProperty: k => props[k] || null, setProperty: (k, v) => { props[k] = v; } }) }, { sendEmail: m => sent.push(m) },
    { MimeType: {}, createTextOutput: t => ({ setMimeType: () => t, t }) });
  const s = new Sink({ url: 'u', key: 's', fetchImpl: async (u, o) => ({ ok: true, text: async () => gs({ postData: { contents: o.body } }) }) }), mail = { subject: 'S', html: 'h', text: 't' };
  await s.email({ ...mail, id: '2026-12-20' }); await s.email({ ...mail, id: `DII4:${DAY}`, list: 'dispatcher' }); await s.email({ ...mail, id: `DII5:${DAY}`, list: 'dispatcher' }); await s.email({ ...mail, id: `DII4:${DAY}`, list: 'dispatcher' });
  assert.deepStrictEqual(sent.map(m => m.to), ['owner@x', 'owner@x,ops@x', 'owner@x,ops@x']); assert.strictEqual(props.REPORT_LAST, '2026-12-20');
  await assert.rejects(s.email({ ...mail, id: 'x', list: 'other' }), /unknown report/);
});
