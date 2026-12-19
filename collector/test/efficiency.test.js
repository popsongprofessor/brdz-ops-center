'use strict';
const test = require('node:test'), assert = require('node:assert'), fs = require('fs'), os = require('os'), path = require('path');
const EF = require('../src/jobs/efficiency');
const T = Date.parse('2026-12-19T15:25:00Z');                      // 10:25 AM ET
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'eff-'));
function fakeDiscord(reactors = []) {
  const calls = []; let n = 100;
  return { calls, nick: async (g, id) => (reactors.find(r => r.id === id) || {}).nick || '',
    _req: async (method, p, body) => { calls.push({ method, p, body }); if (method === 'POST') return { id: String(++n) };
      if (/reactions/.test(p)) return reactors.map(r => ({ id: r.id, username: r.username, global_name: r.display })); return []; } };
}
const cap = { routes: [{ routeCode: 'CX1', routeId: 'r1', transporterIds: ['T1'], plannedStops: 150, lat: 42.9, lng: -85.6, plannedDepartureTime: T + 3600000, routeDuration: 8 * 3600 },
  { routeCode: 'CX2', routeId: 'r2', transporterIds: ['T2'], plannedStops: 140, lat: 42.9, lng: -85.6, plannedDepartureTime: T + 3600000, routeDuration: 8 * 3600 }],
  drivers: { T1: 'Ann Baker', T2: 'Bo Carter' }, details: {}, captureMeta: { station: 'DII5', mode: 'pre', day: '2026-12-19' } };
const sink = { read: async () => [] };

test('efficiency morning: route plan then opt-in, mentions off, never posted twice', async () => {
  const dataDir = tmp(), d = fakeDiscord(); let caps = 0;
  const capture = async () => { caps++; return { ok: true, capture: cap }; };
  const r = await EF.morning({ sink, station: 'DII5', dataDir, now: T, discord: d, isLive: true, capture });
  assert.deepStrictEqual(r, { routePlan: 'posted', optIn: 'posted' });
  const posts = d.calls.filter(c => c.method === 'POST');
  assert.ok(posts.length >= 3);
  assert.ok(posts.every(c => c.p === '/channels/1338554116175167592/messages' && c.body.allowed_mentions.parse.length === 0));
  assert.match(posts[0].body.content, /DII5 Route Plan/); assert.match(posts.at(-1).body.content, /red heart/);
  assert.match(posts.slice(1, -1).map(c => c.body.content).join(''), /Ann Baker/);
  assert.deepStrictEqual(await EF.morning({ sink, station: 'DII5', dataDir, now: T + 600000, discord: d, isLive: true, capture }), { already: true });
  assert.strictEqual(caps, 1); assert.strictEqual(d.calls.filter(c => c.method === 'POST').length, posts.length);
});

test('efficiency morning: dry run posts nothing to Discord', async () => {
  const dataDir = tmp(), d = fakeDiscord();
  const r = await EF.morning({ sink, station: 'DII5', dataDir, now: T, discord: d, isLive: false, capture: async () => ({ ok: true, capture: cap }) });
  assert.deepStrictEqual(r, { routePlan: 'dry-run', optIn: 'dry-run' });
  assert.strictEqual(d.calls.length, 0); assert.ok(fs.readdirSync(path.join(dataDir, 'eff-dry-run')).length >= 3);
});

test('efficiency sign-ups: hearts matched to today\'s drivers', async () => {
  const dataDir = tmp(), d = fakeDiscord([{ id: 'u1', username: 'annb', display: 'Ann', nick: 'Ann Baker' }, { id: 'u2', username: 'zz', display: 'Zed Q' }]);
  await EF.morning({ sink, station: 'DII5', dataDir, now: T, discord: d, isLive: true, capture: async () => ({ ok: true, capture: cap }) });
  const r = await EF.signups({ sink, station: 'DII5', dataDir, now: T + 2 * 3600000, discord: d });
  assert.deepStrictEqual(r, { reacted: 2, enrolled: 1 });
  assert.ok(d.calls.some(c => /reactions\/%E2%9D%A4%EF%B8%8F/.test(c.p)));
});

test('efficiency leaderboard: posts once for the slot an update lands in', async () => {
  const dataDir = tmp(), d = fakeDiscord();
  const snap = { routes: [{ code: 'CX1', driver: 'Ann Baker', transporterIds: ['T1'], live: { done: 50, total: 150, behindMin: -12 } },
    { code: 'CX2', driver: 'Bo Carter', transporterIds: ['T2'], live: { done: 40, total: 140, behindMin: 5 } }] };
  const at = Date.parse('2026-12-19T20:25:00Z');                    // 3:25 PM ET -> 3:15p slot
  assert.deepStrictEqual(await EF.afterLiveUpdate({ station: 'DII5', snap, capEnd: at, dataDir, discord: d, isLive: true }), { slot: '3:15p', status: 'posted' });
  assert.strictEqual(await EF.afterLiveUpdate({ station: 'DII5', snap, capEnd: at + 1800000, dataDir, discord: d, isLive: true }), null);
  assert.strictEqual(await EF.afterLiveUpdate({ station: 'DII5', snap, capEnd: Date.parse('2026-12-19T19:57:00Z'), dataDir, discord: d, isLive: true }), null);   // 2:57 PM: too early
  const p = d.calls.filter(c => c.method === 'POST'); assert.strictEqual(p.length, 1);
  assert.match(p[0].body.content, /1\. Ann B \(CX1\) ~12 min ahead/);
  await EF.eod({ dataDir, now: Date.parse('2026-12-20T04:20:00Z') });
  assert.match(fs.readFileSync(path.join(dataDir, 'efficiency', 'eod-2026-12-19.txt'), 'utf8'), /Leaderboards: 1 of 4 posted/);
});

test('efficiency: skips posts another bot already put in the channel today', async () => {
  const dataDir = tmp(), d = fakeDiscord(), base = d._req;
  d._req = async (m, p, b) => (m === 'GET' && /messages\?limit/.test(p)) ? [{ timestamp: new Date(T - 600000).toISOString(), content: '**DII5 Route Plan – Saturday, Dec 19**' }] : base(m, p, b);
  const r = await EF.morning({ sink, station: 'DII5', dataDir, now: T, discord: d, isLive: true, capture: async () => ({ ok: true, capture: cap }) });
  assert.deepStrictEqual(r, { routePlan: 'posted', optIn: 'posted' });
  const posts = d.calls.filter(c => c.method === 'POST'); assert.strictEqual(posts.length, 1); assert.match(posts[0].body.content, /red heart/);
});
