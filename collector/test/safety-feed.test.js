'use strict';
const test = require('node:test'), assert = require('node:assert'), os = require('os'), fs = require('fs'), path = require('path');
const F = require('../src/jobs/safety-feed'), { TIMETABLE } = require('../src/config');
const NOW = Date.parse('2026-12-22T19:00:00Z');
const row = o => ({ event_id: 'e1', station_code: 'DII5', transporter_id: 'A1', type: 'Speeding', subtype: 'Above Posted Speed Limit', event_start_time_local: '2026-12-20 13:05:09.120', vehicle_speed: '51.4', speed_limit: '40', video_url: 'idms.netradyne.com/console/#/alerts/1/2', ...o });
function fake(rowsFor, seen = []) {
  return { openTab: async () => ({ goto: async () => {}, signInWall: () => false, close: async () => {},
    evaluate: async js => { const q = new URL('https://x' + js.match(/fetch\("([^"]+)"/)[1]).searchParams; seen.push([q.get('from'), q.get('to')]);
      return { status: 200, url: '', body: JSON.stringify({ tableData: { [q.get('dataSetId')]: { rows: rowsFor(q.get('from'), q.get('to')).map(r => JSON.stringify(r)) } } }) }; } }) };
}
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'sf-'));

test('maps Amazon types to the policy types', () => {
  for (const [t, s, want] of [['Speeding', 'Above Posted Speed Limit', 'speeding'], ['Sign Signal', 'Stop Sign Moderate', 'rolling_stop'], ['Sign Signal', 'Stop Sign Severe', 'stop_6plus'], ['Sign Signal', 'Traffic Light Severe', 'red'],
    ['Distraction', 'Looking At Phone', 'phone'], ['Distraction', 'Talking On Phone', 'phone'], ['Distraction', 'Looking Down', 'distraction'], ['Following Distance', 'From Front', 'following'], ['Seatbelt', 'Driver Not Wearing', 'seatbelt'], ['Hard Turn', 'Right', 'other']]) assert.equal(F.hitType(t, s), want, s);
});
test('builds one hit with its local time, speed and link', () => {
  assert.deepEqual(F.toHit(row(), 'DII5').hit, { id: 'e1', station: 'DII5', driverId: 'A1', type: 'speeding', date: '2026-12-20', time: '13:05', detail: '51 mph in a 40', link: 'https://idms.netradyne.com/console/#/alerts/1/2' });
  assert.equal(F.toHit(row({ transporter_id: '' }), 'DII5').skip, 'no driver');
  assert.equal(F.toHit(row({ video_url: 'https://evil.example/netradyne.com/' }), 'DII5').hit.link, undefined);
});
test('first run reads every day since Thanksgiving in weeks, later runs the last 8 days', async () => {
  const seen = [], dataDir = tmp(), sent = [], logs = [];
  const fetchImpl = async (u, o) => { sent.push({ u, key: o.headers['X-Report-Key'], ...JSON.parse(o.body) }); return Response.json({ ok: true, added: 1, seen: 1, inactive: 0, unknown: 0 }); };
  const browser = fake((a, b) => (a <= '2026-12-20' && b >= '2026-12-20' ? [row(), row({ event_id: 'e2', transporter_id: '' })] : []), seen);
  const o = { browser, sink: { dryRun: false }, station: 'DII5', dataDir, now: NOW, fetchImpl, key: 'k', log: m => logs.push(m) };
  assert.equal((await F.run(o)).added, 1);
  assert.deepEqual(seen, [['2026-11-26', '2026-12-02'], ['2026-12-03', '2026-12-09'], ['2026-12-10', '2026-12-16'], ['2026-12-17', '2026-12-22']]);
  assert.equal(sent.length, 1); assert.equal(sent[0].key, 'k'); assert.equal(sent[0].action, 'feed'); assert.equal(sent[0].hits.length, 1);
  assert.match(logs[0], /1 no driver/); assert.doesNotMatch(logs[0], /A1/);
  seen.length = 0; await F.run(o);
  assert.deepEqual(seen, [['2026-12-15', '2026-12-21'], ['2026-12-22', '2026-12-22']]);
});
test('a refused post is an error and the next run starts from Thanksgiving again', async () => {
  const dataDir = tmp(), seen = [], o = { browser: fake(() => [row()], seen), sink: {}, station: 'DII5', dataDir, now: NOW, key: 'k', fetchImpl: async () => Response.json({ error: 'no' }, { status: 400 }) };
  await assert.rejects(F.run(o), /400: no/); seen.length = 0; await assert.rejects(F.run(o)); assert.equal(seen[0][0], F.START);
});
test('practice mode sends nothing', async () => {
  const r = await F.run({ browser: fake(() => [row()]), sink: { dryRun: true }, station: 'DII5', dataDir: tmp(), now: NOW, key: 'k', fetchImpl: () => { throw new Error('sent'); } });
  assert.equal(r.dry, 1);
});
test('is on the timetable for both stations', () => assert.deepEqual(TIMETABLE.find(t => t.job === 'safety-feed').stations, ['DII5', 'DII4']));
test('reads the dashboard labels, not the raw type fields', () => {
  const h = F.toHit(row({ type: 'SIGN_VIOLATIONS', subtype: 'STOP_SIGN_VIOLATION', dashboard_metric_type: 'Sign Signal', dashboard_metric_subtype: 'Stop Sign Severe', vehicle_speed: '9' }), 'DII5').hit;
  assert.equal(h.type, 'stop_6plus'); assert.equal(h.detail, 'Stop Sign Severe, 9 mph');
  assert.equal(F.toHit(row({ type: 'TRAFFIC', subtype: 'LIGHT', dashboard_metric_type: 'Sign Signal', dashboard_metric_subtype: 'Traffic Light Severe' }), 'DII5').hit.type, 'red');
  assert.equal(F.toHit(row({ type: 'X', subtype: 'Y', dashboard_metric_type: 'Sign Signal', dashboard_metric_subtype: 'Stop Sign Moderate' }), 'DII5').hit.type, 'rolling_stop');
});
