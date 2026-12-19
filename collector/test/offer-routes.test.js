'use strict';
const test = require('node:test'), assert = require('node:assert'), os = require('os'), fs = require('fs'), path = require('path');
const OR = require('../src/jobs/offer-routes');

test('offer-routes stationFile keeps the published weeks and reads the flex-up row from the page table', () => {
  const api = [{ date: '2026-12-13', target: 500, scheduled: 480 }, { date: '2026-12-20', target: 440, scheduled: 300 }, { date: '2026-12-27', target: 0, scheduled: 0 }];
  const dom = [{ labels: { 'Route Target (Okami)': 500, 'Scheduled routes': 480 } }, { labels: { 'Route Target (Okami)': 440, 'Scheduled routes': 300, 'Flex-up Route Target': null }, daily: { 'Flex-up Route Target': 460 } }];
  const f = OR.stationFile('DII5', { api, dom });
  assert.strictEqual(f.keep, 2); assert.strictEqual(f.bad, false);
  assert.strictEqual(f.file.weeks[1].flexUp, 460);
  assert.strictEqual(f.file.weeks[0].domCheck, true);
});

test('offer-routes skips without keys, stops on a sign-in wall, and the Refresh poll only answers a requested pull', async () => {
  delete process.env.OFFER_OPS_KEY; delete process.env.OFFER_ROBOT_KEY;
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'or-'));
  assert.deepStrictEqual(await OR.run({ browser: null, dataDir, dryRun: true }), { error: 'keys missing' });
  process.env.OFFER_OPS_KEY = 'x'; process.env.OFFER_ROBOT_KEY = 'y';
  const browser = { openTab: async () => ({ goto: async () => {}, url: () => 'https://www.amazon.com/ap/signin', close: async () => {}, evaluate: async () => { throw new Error('no'); } }) };
  assert.deepStrictEqual(await OR.run({ browser, dataDir, dryRun: true }), { signIn: true });
  const answer = body => async () => ({ text: async () => JSON.stringify(body) });
  assert.strictEqual(await OR.pollRequest({ fetchImpl: answer({ ok: true, state: 'requested', requestId: 'ab12cd34' }) }), 'ab12cd34');
  assert.strictEqual(await OR.pollRequest({ fetchImpl: answer({ ok: true, state: 'done', requestId: 'ab12cd34' }) }), null);
  assert.strictEqual(await OR.pollRequest({ fetchImpl: answer({ ok: true, state: 'requested', requestId: 'bad id;rm' }) }), null);
  delete process.env.OFFER_OPS_KEY; delete process.env.OFFER_ROBOT_KEY;
});
