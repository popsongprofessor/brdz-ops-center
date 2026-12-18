'use strict';
// HR jobs (moved from Grok's Emeth) on fakes: a fake Cortex roster API behind a stub browser, the HR web app and Discord as
// in-memory fakes, and a fake Claude client. Made-up people only.
const test = require('node:test'), assert = require('node:assert'), os = require('os'), fs = require('fs'), path = require('path');
const { HrApi } = require('../src/hr/api');
const { Discord } = require('../src/discord');
const { schedulesFrom, callouts } = require('../src/hr/roster');
const SW = require('../src/jobs/hr-swaps'), CO = require('../src/jobs/hr-callouts');
const { matchSwaps, validate } = require('../src/hr/swap-match');
const R = require('../src/hr/rules');
const NOW = Date.parse('2026-12-18T21:00:00Z');   // Fri 4:00 PM ET
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'hr-'));

// Roster: Ana works Mon-Fri 10h, Ben works Tue/Wed, Cal called out late on Wed 12/16.
function rosterJson(from, to) {
  const data = [['P1', 'Ana Able'], ['P2', 'Ben Bold'], ['P3', 'Cal Calm']].map(([id, n]) => ({ driverPersonId: id, driverName: n, driverPhoneNumber: '5551234', shiftAssignmentsMap: {}, reservationsMap: {} }));
  for (let d = from; d <= to; d = R.addDays(d, 1)) {
    const dw = new Date(d + 'T12:00:00Z').getUTCDay();
    if (dw >= 1 && dw <= 5) data[0].shiftAssignmentsMap[d] = [{ shiftName: 'Driver', shiftPosition: 'Driver • 10:05 AM • 10h', mappingStatus: 'ACTIVE' }];
    if (dw === 2 || dw === 3) data[1].shiftAssignmentsMap[d] = [{ shiftName: 'Driver', shiftPosition: 'Driver • 10:20 AM • 10h', mappingStatus: 'ACTIVE' }];
    if (d === '2026-12-16') data[2].shiftAssignmentsMap[d] = [{ shiftName: 'CALL OUT', mappingStatus: 'ACTIVE', comment: 'late call out' }];
    if (d === '2026-12-17') data[2].shiftAssignmentsMap[d] = [{ shiftName: 'CALL OUT', mappingStatus: 'ACTIVE', comment: '' }];
  }
  return { data };
}
function fakeBrowser({ signIn = false } = {}) {
  const calls = [];
  return { calls, async openTab() { return {
    async goto() {}, signInWall: () => signIn, async close() {}, url: () => 'https://logistics.amazon.com/x',
    async evaluate(expr) { const m = expr.match(/fetch\("([^"]+)"/); const u = new URL('https://x' + m[1]); calls.push(u.pathname);
      return { status: 200, url: 'https://logistics.amazon.com' + m[1], body: JSON.stringify(rosterJson(u.searchParams.get('fromDate'), u.searchParams.get('toDate'))) }; }
  }; } };
}
function fakeHr(items = []) {
  const sent = [];
  const api = new HrApi({ url: 'https://hr.test/exec', key: 'k', dryRun: false, dataDir: tmp(), fetchImpl: async (u, o) => {
    const b = JSON.parse(o.body); sent.push(b);
    const out = b.action === 'robotList' ? { ok: true, items, ids: items.map(i => i['Item ID'] || i['Log ID']) } : { ok: true, added: (b.items || []).length, updated: 0 };
    return { status: 200, text: async () => JSON.stringify(out) };
  } });
  return { api, sent };
}
const msgs = [
  { id: '101', authorId: '9001', author: 'ana', nick: 'Ana A', at: '2026-12-17T14:00:00.000Z', content: 'can anyone take my Mon 12/21?', replyTo: '' },
  { id: '102', authorId: '9002', author: 'benny', nick: 'Ben', at: '2026-12-17T15:00:00.000Z', content: 'I got it', replyTo: '101' }
];
const fakeDiscord = () => ({ async messagesSince() { return msgs; }, posts: [], async post(...a) { this.posts.push(a); } });
const matcher = async ({ station, messages }) => validate({ matches: station === 'DII5' ? [{ type: 'Pickup', requestMessageId: '101', acceptMessageId: '102', giver: 'Ana Able', receiver: 'Ben Bold', swapDate: '2026-12-21', tradeDate: '', status: 'open', unclear: '' }] : [], announcements: [] }, { today: '2026-12-18', roster: ['Ana Able', 'Ben Bold', 'Cal Calm'], messages });

test('roster helpers: schedules + call-outs, phone numbers dropped', () => {
  const people = {}; for (const p of rosterJson('2026-12-13', '2026-12-19').data) people[p.driverPersonId] = { name: p.driverName, res: p.reservationsMap, sh: p.shiftAssignmentsMap };
  const s = schedulesFrom(people); assert.strictEqual(s['Ana Able']['2026-12-14'].hours, 10); assert.strictEqual(s['Ben Bold']['2026-12-14'], undefined);
  assert.deepStrictEqual(callouts(people, '2026-12-11', '2026-12-17').map(c => c.date), ['2026-12-16', '2026-12-17']);
});

test('hr-swaps: matched pickup -> evaluated SwapQueue row, scan report, Sam text only when new', async () => {
  const { api, sent } = fakeHr(); const texts = [];
  const r = await SW.run({ browser: fakeBrowser(), log: () => {}, now: NOW, match: matcher, ctx: { hr: api, discord: fakeDiscord(), textHr: async (to, t) => texts.push(t), dryRun: false } });
  const up = sent.find(b => b.action === 'robotUpsert'); assert.ok(up, 'upserted');
  const row = up.items[0];
  assert.strictEqual(row['Item ID'], 'DII5-2026-12-21-Ana Able-Ben Bold-PU');
  assert.strictEqual(row.Shift, 'Driver 10:05 AM 10h'); assert.strictEqual(row.giverDiscordId, '9001'); assert.strictEqual(row.receiverDiscordId, '9002');
  assert.ok(/^APPROVE/.test(row.Recommendation), row.Recommendation + ' ' + row.Reasons); assert.strictEqual(row['Hard Stop'], false);
  assert.ok(Array.isArray(row.weekStrip) && row.weekStrip[0].days.length === 7);
  assert.ok(!JSON.stringify(sent).includes('5551234'), 'no phone numbers sent');
  const rep = sent.find(b => b.action === 'reportSwapScan'); assert.strictEqual(rep.newCount, 1); assert.deepStrictEqual(rep.stations, ['DII4', 'DII5']);
  assert.strictEqual(r.newCount, 1); assert.strictEqual(texts.length, 1); assert.ok(!/Ana|Ben/.test(texts[0]), 'no driver names in Sam text');
});

test('hr-swaps: already decided items are left alone; past Pending Sam expire; nothing new -> no text', async () => {
  const { api, sent } = fakeHr([{ 'Item ID': 'DII5-2026-12-21-Ana Able-Ben Bold-PU', Status: 'Approved' }, { 'Item ID': 'DII4-2026-12-10-X-Y-PU', Status: 'Pending Sam', 'Swap Date': '2026-12-10' }]);
  const texts = [];
  await SW.run({ browser: fakeBrowser(), log: () => {}, now: NOW, match: matcher, ctx: { hr: api, discord: fakeDiscord(), textHr: async (to, t) => texts.push(t), dryRun: false } });
  assert.ok(!sent.some(b => b.action === 'robotUpsert'), 'decided swap not re-sent');
  assert.ok(sent.some(b => b.action === 'robotMark' && b.status === 'Expired' && b.id === 'DII4-2026-12-10-X-Y-PU'));
  assert.strictEqual(texts.length, 0);
});

test('hr-swaps: Cortex sign-in -> still reports back with the error', async () => {
  const { api, sent } = fakeHr();
  await SW.run({ browser: fakeBrowser({ signIn: true }), log: () => {}, now: NOW, match: matcher, ctx: { hr: api, discord: fakeDiscord(), textHr: async () => {}, dryRun: false } });
  const rep = sent.find(b => b.action === 'reportSwapScan'); assert.ok(/sign-in/.test(rep.error)); assert.deepStrictEqual(rep.stations, []);
});

test('swap-match validate: invented message ids, past dates and off-roster names are caught', () => {
  const v = validate({ matches: [
    { type: 'Pickup', requestMessageId: '999', acceptMessageId: '102', giver: 'Ana Able', receiver: 'Ben Bold', swapDate: '2026-12-21', tradeDate: '', status: 'open', unclear: '' },
    { type: 'Pickup', requestMessageId: '101', acceptMessageId: '102', giver: 'Ana Able', receiver: 'Ben Bold', swapDate: '2026-12-01', tradeDate: '', status: 'open', unclear: '' },
    { type: 'Pickup', requestMessageId: '101', acceptMessageId: '102', giver: 'Ana Able', receiver: 'Benjamin', swapDate: '2026-12-21', tradeDate: '', status: 'open', unclear: '' }
  ], announcements: [] }, { today: '2026-12-18', roster: ['Ana Able', 'Ben Bold'], messages: msgs });
  assert.strictEqual(v.matches.length, 1); assert.strictEqual(v.matches[0].receiver, ''); assert.ok(/not on the roster/.test(v.matches[0].unclear));
});

test('swap-match: Claude call shape (structured output, fallbacks) and refusal handling', async () => {
  let req;
  const client = { beta: { messages: { create: async r => { req = r; return { stop_reason: 'end_turn', content: [{ type: 'text', text: JSON.stringify({ matches: [], announcements: [] }) }] }; } } } };
  await matchSwaps({ station: 'DII5', today: '2026-12-18', tz: 'America/New_York', roster: ['Ana Able'], messages: msgs, client });
  assert.strictEqual(req.output_config.format.type, 'json_schema'); assert.strictEqual(req.fallbacks, 'default');
  assert.ok(req.messages[0].content.includes('[101]') && req.messages[0].content.includes('Ana Able'));
  const refuse = { beta: { messages: { create: async () => ({ stop_reason: 'refusal', content: [] }) } } };
  await assert.rejects(matchSwaps({ station: 'DII5', today: '2026-12-18', tz: 'x', roster: [], messages: msgs, client: refuse }), /declined/);
});

test('hr-callouts: late + blank call-outs -> LCO and unclear ECO rows; known Log IDs skipped', async () => {
  const { api, sent } = fakeHr([{ 'Log ID': 'DII5-2026-12-17-Cal Calm-ECO' }]);
  const r = await CO.run({ browser: fakeBrowser(), station: 'DII5', log: () => {}, now: NOW, ctx: { hr: api, dryRun: false } });
  assert.strictEqual(r.callouts, 2); assert.strictEqual(r.added, 1);
  const row = sent.find(b => b.action === 'robotUpsert').items[0];
  assert.strictEqual(row['Log ID'], 'DII5-2026-12-16-Cal Calm-LCO'); assert.strictEqual(row['9mo Level'], '2-Point Infraction');
  const rows = CO.rowsFor('DII5', [{ driver: 'Cal Calm', date: '2026-12-17', comment: '' }]); assert.ok(/unclear/.test(rows[0].Notes));
});

test('HR dry run: writes and Discord posts are kept on disk, reads still go out', async () => {
  const dir = tmp(); let calls = 0;
  const api = new HrApi({ url: 'https://hr.test/exec', key: 'k', dryRun: true, dataDir: dir, fetchImpl: async () => { calls++; return { status: 200, text: async () => '{"ok":true,"items":[],"ids":[]}' }; } });
  await api.list('swaps'); await api.upsert('swaps', [{ a: 1 }]);
  const d = new Discord({ token: 't', dryRun: true, dataDir: dir, fetchImpl: async () => { throw new Error('must not post'); } });
  await d.post('DII5', 'hi <@123456>', { mentionIds: ['123456', '@everyone'] });
  assert.strictEqual(calls, 1);
  const files = fs.readdirSync(path.join(dir, 'hr-dry-run')); assert.strictEqual(files.length, 2);
  const post = JSON.parse(fs.readFileSync(path.join(dir, 'hr-dry-run', files.find(f => /discord/.test(f))), 'utf8'));
  assert.deepStrictEqual(post.allowed_mentions, { parse: [], users: ['123456'] });
});

test('timetable: hr-callouts only Mon & Thu; hr jobs still run on no-route days', () => {
  const { dueSlots } = require('../src/schedule'); const { TIMETABLE, STATIONS } = require('../src/config');
  const at = iso => dueSlots(TIMETABLE, STATIONS, Date.parse(iso), new Set()).map(s => s.job);
  assert.ok(at('2026-12-17T13:53:00Z').includes('hr-callouts'));    // Thu 8:53 AM ET
  assert.ok(!at('2026-12-18T13:53:00Z').includes('hr-callouts'));   // Fri
  assert.ok(at('2026-12-25T21:01:00Z').includes('hr-swaps'));       // Christmas, 4:01 PM ET
});

const EX = require('../src/jobs/hr-swap-exec');
function execHr(todo, done = []) {
  const sent = [];
  const api = new HrApi({ url: 'https://hr.test/exec', key: 'k', dryRun: false, dataDir: tmp(), fetchImpl: async (u, o) => {
    const b = JSON.parse(o.body); sent.push(b);
    const items = b.action === 'robotList' ? (b.statuses ? done : todo) : [];
    return { status: 200, text: async () => JSON.stringify({ ok: true, items, ids: [] }) };
  } });
  return { api, sent };
}
const swapRow = (extra) => ({ 'Item ID': 'DII5-2026-12-21-Ana Able-Ben Bold-PU', Station: 'DII5', Type: 'Pickup', 'Swap Date': '2026-12-21', 'Trade Date': '',
  Giver: 'Ana Able', Receiver: 'Ben Bold', 'Discord Link': 'https://discord.com/channels/1/2/1578575504045248675', giverDiscordId: '900001', receiverDiscordId: '900002', ...extra });

test('hr-swap-exec: Approved -> Cortex move -> Done -> tagged reply post; Denied -> post only', async () => {
  process.env.HR_CORTEX_WRITES = '1';
  const { api, sent } = execHr([swapRow({ Status: 'Approved' }), swapRow({ 'Item ID': 'D2', Status: 'Denied', 'Swap Date': '2026-12-22' })]);
  const d = fakeDiscord(); let moved;
  const r = await EX.run({ browser: fakeBrowser(), log: () => {}, now: NOW, ctx: { hr: api, discord: d }, mover: { moveSwap: async o => { moved = o.legs; return { ok: true }; } } });
  delete process.env.HR_CORTEX_WRITES;
  assert.deepStrictEqual(moved, [{ from: 'Ana Able', to: 'Ben Bold', date: '2026-12-21' }]);
  assert.strictEqual(r.done, 1); assert.strictEqual(r.denied, 1); assert.strictEqual(r.posted, 2);
  assert.ok(sent.some(b => b.action === 'robotMark' && b.status === 'Done'));
  assert.strictEqual(d.posts[0][1], "Shift swap update: <@900001> <@900002> your swap is APPROVED — <@900002> picks up <@900001>'s Mon 12/21 shift. Schedules are updated in Cortex. ~BRDZ Robot");
  assert.deepStrictEqual(d.posts[0][2], { replyTo: '1578575504045248675', mentionIds: ['900001', '900002'] });
  assert.ok(/NOT approved/.test(d.posts[1][1]));
  assert.strictEqual(sent.filter(b => b.action === 'robotMark' && b.discordPostedAt).length, 2);
});

test('hr-swap-exec: hard block on re-check -> Could not make, no Cortex change; writes off -> Approved waits', async () => {
  process.env.HR_CORTEX_WRITES = '1';
  // Ben already works Tue 12/22 -> receiver_free block
  const { api, sent } = execHr([swapRow({ Status: 'Approved', 'Item ID': 'X', 'Swap Date': '2026-12-22' })]);
  let called = false;
  await EX.run({ browser: fakeBrowser(), log: () => {}, now: NOW, ctx: { hr: api, discord: fakeDiscord() }, mover: { moveSwap: async () => { called = true; return { ok: true }; } } });
  delete process.env.HR_CORTEX_WRITES;
  assert.strictEqual(called, false); assert.ok(sent.some(b => b.action === 'robotMark' && b.status === 'Could not make'));
  const h2 = execHr([swapRow({ Status: 'Approved' })]);
  const r2 = await EX.run({ browser: fakeBrowser(), log: () => {}, now: NOW, ctx: { hr: h2.api, discord: fakeDiscord() } });
  assert.strictEqual(r2.waiting, 1); assert.ok(!h2.sent.some(b => b.action === 'robotMark'));
});

test('hr-swap-exec: a Done swap whose post failed earlier is posted on the next run', async () => {
  const { api } = execHr([], [swapRow({ Status: 'Done', 'Executed At': '2026-12-18T16:00:00' })]);
  const d = fakeDiscord();
  const r = await EX.run({ browser: fakeBrowser(), log: () => {}, now: NOW, ctx: { hr: api, discord: d } });
  assert.strictEqual(r.posted, 1); assert.ok(/APPROVED/.test(d.posts[0][1]));
});

test('cortex-shifts: add to receiver, re-read, delete from giver, re-read (same calls as the week page)', async () => {
  const CS = require('../src/hr/cortex-shifts');
  const D = '2026-12-21';
  const state = { P1: [{ shiftName: 'Driver', mappingStatus: 'ACTIVE', mappingId: 'M1', shiftId: 'S1', shiftVersion: 3, assignmentType: 'PRIMARY', associateQualification: 'STANDARD', state: 'PUBLISH', type: 'REGULAR', associateId: 'A1' }], P2: [] };
  const calls = [];
  const browser = { async openTab() { return { async goto() {}, signInWall: () => false, async close() {},
    async evaluate(expr) {
      const path = JSON.parse(expr.match(/fetch\(("[^"]+")/)[1]), m = expr.match(/method: ("[A-Z]+")/), method = m ? JSON.parse(m[1]) : 'GET';
      const bm = expr.match(/body: ("(?:[^"\\]|\\.)*") \}\)/), body = bm ? JSON.parse(JSON.parse(bm[1])) : null;
      calls.push({ method, path: path.split('?')[0], body });
      if (/\/shifts\?/.test(path)) return { status: 200, url: 'https://logistics.amazon.com' + path, body: JSON.stringify({ data: [{ id: 'S1', version: 3, shiftPosition: 'Driver • 10:05 AM • 10h', startTimeMin: 605, durationMax: 600, bufferTimeInMinutes: 0, type: 'REGULAR' }] }) };
      if (/rosters/.test(path)) return { status: 200, url: 'https://logistics.amazon.com' + path, body: JSON.stringify({ data: [{ driverPersonId: 'P1', shiftAssignmentsMap: { [D]: state.P1 } }, { driverPersonId: 'P2', shiftAssignmentsMap: { [D]: state.P2 } }] }) };
      if (method === 'POST') { state.P2.push({ shiftId: body.shiftId, mappingStatus: 'ACTIVE' }); return { status: 200, type: 'basic', body: '{"data":{"mappingId":"M2"}}' }; }
      if (method === 'PUT') { state.P1 = []; return { status: 200, type: 'basic', body: '{"data":null}' }; }
    } }; } };
  const people = { P1: { name: 'Ana Able', personId: 'P1', providerId: 'A1', employeeId: null, sh: { [D]: state.P1 } }, P2: { name: 'Ben Bold', personId: 'P2', providerId: 'A2', employeeId: null, sh: {} } };
  const r = await CS.moveSwap({ browser, station: 'DII5', legs: [{ from: 'Ana Able', to: 'Ben Bold', date: D }], people });
  assert.deepStrictEqual(r, { ok: true });
  const w = calls.filter(c => c.method !== 'GET');
  assert.deepStrictEqual(w.map(c => c.method + ' ' + c.path), ['POST /scheduling/home/api/v2/provisionalASMs', 'PUT /scheduling/home/api/v2/provisionalASMs']);
  assert.strictEqual(w[0].body.personId, 'P2'); assert.strictEqual(w[0].body.state, 'DRAFT'); assert.strictEqual(w[0].body.shiftId, 'S1');
  assert.strictEqual(w[1].body.mappingId, 'M1'); assert.strictEqual(w[1].body.oldShiftId, 'S1'); assert.ok(!('newShiftId' in w[1].body), 'delete never carries newShift fields');
  // repeating shift -> refused before any write
  calls.length = 0; people.P1.sh[D] = [{ ...state.P1[0] || { shiftName: 'Driver', mappingStatus: 'ACTIVE', mappingId: 'M1', shiftId: 'S1' }, recurringASMMappingId: 'R1' }];
  const r2 = await CS.moveSwap({ browser, station: 'DII5', legs: [{ from: 'Ana Able', to: 'Ben Bold', date: D }], people });
  assert.strictEqual(r2.ok, false); assert.ok(/repeating|already has/.test(r2.reason)); assert.ok(!calls.some(c => c.method !== 'GET'));
});

// ---- 9mo (fake) ----
function fakeNine({ rows = [], people } = {}) {
  const calls = [];
  people = people || { U1: { id: 'U1', name: 'Cal Calm', station: 'DII5', transporterId: '', phone: '(555) 010-0001' }, U2: { id: 'U2', name: 'Ana Able', station: 'DII5', phone: '' } };
  const n = { calls, rows, async close() {}, async people() { return people; },
    async disciplines(p = {}) { calls.push(['list', p]); return rows.filter(r => (!p.status || r.status === p.status) && (!p.driverId || r.driverId === p.driverId)); },
    async users() { return [{ id: 'C1', firstName: 'Samantha', lastName: 'Hill', active: true }]; },
    async areas() { return [{ name: 'Attendance', subAreas: [{ name: 'Late Call-out', impact: 'I', correctiveActionPlan: 'C', consequencesForFurtherInfractions: 'X' }] }]; },
    async signature() { return { name: 'Sig Owner', method: 'typed' }; },
    async prior() { return [{ incidentDate: '2026-11-02', disciplineSubAreas: ['Early Call-out'], disciplineType: '1-Point Infraction' }, { incidentDate: '2026-03-01', disciplineSubAreas: ['Early Call-out'] }]; },
    async createDraft(b) { calls.push(['create', b]); return { id: 'NEW1' }; },
    async send(id) { calls.push(['send', id]); }, async detail(id) { return id === 'NEW1' ? { status: 'sent' } : rows.find(r => r.id === id); },
    async remove(id) { calls.push(['delete', id]); const i = rows.findIndex(r => r.id === id); rows.splice(i, 1); } };
  return n;
}

test('hr-callouts with 9mo: window from latest 9mo date, already-in-9mo skip, prior count, unsigned mirror', async () => {
  const rows = [{ id: 'R1', driverId: 'U1', driverName: 'Cal Calm', incidentDate: '2026-12-15', status: 'sent', disciplineSubAreas: ['Early Call-out'], disciplineType: '1-Point Infraction', sentAt: '2026-12-16T09:00:00' },
    { id: 'R2', driverId: 'U1', driverName: 'Cal Calm', incidentDate: '2026-12-17', status: 'signed', disciplineSubAreas: ['Early Call-out'] }];
  const { api, sent } = fakeHr();
  const r = await CO.run({ browser: fakeBrowser(), station: 'DII5', log: () => {}, now: NOW, ctx: { hr: api, dryRun: false }, nineOpen: async () => fakeNine({ rows }) });
  assert.strictEqual(r.from, '2026-12-18'); assert.strictEqual(r.to, '2026-12-17');   // latest 9mo date 12/17 -> nothing left to review
  const sync = sent.find(b => b.action === 'robotSyncUnsigned'); assert.deepStrictEqual(sync.items.map(i => i.id), ['R1']);
  // with an older latest date, the 12/16 late call-out is reviewed and counted
  const rows2 = [rows[0]]; const h2 = fakeHr();
  await CO.run({ browser: fakeBrowser(), station: 'DII5', log: () => {}, now: NOW, ctx: { hr: h2.api, dryRun: false }, nineOpen: async () => fakeNine({ rows: rows2 }) });
  const up = h2.sent.find(b => b.action === 'robotUpsert').items;
  assert.deepStrictEqual(up.map(i => i['Log ID']), ['DII5-2026-12-16-Cal Calm-LCO', 'DII5-2026-12-17-Cal Calm-ECO']);
  assert.strictEqual(up[0]['Prior Attendance Writeups (9mo)'], '1'); assert.strictEqual(up[0].Status, undefined);
});

test('hr-callouts: 9mo unreadable -> 7-day window, no unsigned mirror (never clears the tab)', async () => {
  const { api, sent } = fakeHr();
  const r = await CO.run({ browser: fakeBrowser(), station: 'DII5', log: () => {}, now: NOW, ctx: { hr: api, dryRun: false }, nineOpen: async () => { throw new Error('9MO_SIGNIN'); } });
  assert.strictEqual(r.from, '2026-12-11'); assert.ok(!sent.some(b => b.action === 'robotSyncUnsigned'));
});

const WX = require('../src/jobs/hr-writeups-exec');
test('hr-writeups-exec: approved write-up -> 9mo draft with Emeth fields -> send -> Issued; already in 9mo -> Skipped; unknown driver -> Needs Cliff', async () => {
  const items = [{ 'Log ID': 'L1', Station: 'DII5', Driver: 'Cal Calm', 'Incident Date': '2026-12-16', 'Final Violation': 'Late Call-out', 'Final Level': '' },
    { 'Log ID': 'L2', Station: 'DII5', Driver: 'Ana Able', 'Incident Date': '2026-12-10', 'Final Violation': 'Early Call-out' },
    { 'Log ID': 'L3', Station: 'DII5', Driver: 'Zed Nobody', 'Incident Date': '2026-12-16', 'Final Violation': 'Early Call-out' }];
  const sent = []; const api = new HrApi({ url: 'u', key: 'k', dryRun: false, dataDir: tmp(), fetchImpl: async (u, o) => { const b = JSON.parse(o.body); sent.push(b);
    const out = b.action === 'robotList' ? { ok: true, items } : b.action === 'robotListUnsigned' || b.action === 'robotListDismissals' ? { ok: true, items: [] } : { ok: true };
    return { status: 200, text: async () => JSON.stringify(out) }; } });
  const n = fakeNine({ rows: [{ id: 'R9', driverId: 'U2', driverName: 'Ana Able', incidentDate: '2026-12-10', status: 'signed', disciplineSubAreas: ['Early Call-out'] }] });
  const r = await WX.run({ browser: null, log: () => {}, now: NOW, ctx: { hr: api, textHr: async () => ({}) }, nineOpen: async () => n });
  assert.strictEqual(r.issued, 1); assert.strictEqual(r.skipped, 1); assert.strictEqual(r.needsCliff, 1);
  const body = n.calls.find(c => c[0] === 'create')[1];
  assert.strictEqual(body.statementOfProblem, 'Called out late for the scheduled shift on Wednesday, December 16, 2026 (DII5).');
  assert.strictEqual(body.disciplineType, '2-Point Infraction'); assert.strictEqual(body.coachedById, 'C1'); assert.strictEqual(body.deliveryMethod, 'send');
  assert.strictEqual(body.priorCoaching, '11/2/26 — Early Call-out (1-Point Infraction)');   // March is older than 6 months
  assert.ok(/Late call-out/.test(body.policiesViolated)); assert.strictEqual(body.impact, 'I');
  assert.ok(n.calls.some(c => c[0] === 'send' && c[1] === 'NEW1'));
  assert.ok(sent.some(b => b.action === 'robotMark' && b.id === 'L1' && b.status === 'Issued'));
  assert.ok(sent.some(b => b.action === 'robotMark' && b.id === 'L3' && b.status === 'Needs Cliff'));
});

test('hr-writeups-exec: dismissal deletes exactly the one record and verifies; queued text goes to the 9mo phone', async () => {
  const rows = [{ id: 'R1', driverId: 'U1', driverName: 'Cal Calm', incidentDate: '2026-12-15', status: 'sent', disciplineSubAreas: ['Early Call-out'] },
    { id: 'R2', driverId: 'U1', driverName: 'Cal Calm', incidentDate: '2026-12-01', status: 'signed', disciplineSubAreas: ['Early Call-out'] }];
  const sent = []; const texts = [];
  const api = new HrApi({ url: 'u', key: 'k', dryRun: false, dataDir: tmp(), fetchImpl: async (u, o) => { const b = JSON.parse(o.body); sent.push(b);
    const out = b.action === 'robotList' ? { ok: true, items: [] }
      : b.action === 'robotListDismissals' ? { ok: true, items: [{ id: 'R1', station: 'DII5', driver: 'Cal Calm', violation: 'Early Call-out', incidentDate: '2026-12-15' }] }
      : b.action === 'robotListUnsigned' ? { ok: true, items: [{ id: 'R1', textMessage: 'Please sign', textStatus: 'Queued', dismissed: false }] } : { ok: true };
    return { status: 200, text: async () => JSON.stringify(out) }; } });
  const n = fakeNine({ rows });
  const r = await WX.run({ browser: null, log: () => {}, now: NOW, ctx: { hr: api, textHr: async (to, t) => { texts.push([to, t]); return { sent: true }; } }, nineOpen: async () => n });
  assert.deepStrictEqual(n.calls.filter(c => c[0] === 'delete'), [['delete', 'R1']]);
  assert.strictEqual(r.deleted, 1); assert.ok(sent.some(b => b.action === 'robotMarkDismissal' && b.status === 'Deleted'));
  assert.deepStrictEqual(texts, [['+15550100001', 'Please sign']]); assert.ok(sent.some(b => b.action === 'robotMarkWriteupText' && b.status === 'Sent'));
});
