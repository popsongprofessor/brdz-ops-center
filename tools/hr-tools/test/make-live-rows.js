// Builds fake queue rows exactly as Code.gs writes them (robot upsert + Sam decision), for the live-sheet round trip.
const { load } = require('./load-backend'); const { swapRow, writeupRow } = require('./fixtures');
const KEY = 'REPLACE_ME_OTHER_KEY_2'; const g = load({});
g.post({ action: 'robotUpsert', robotKey: KEY, queue: 'swaps', items: [swapRow('DII5', { type: 'Pickup', giver: 'Avery Testdriver', receiver: 'Casey Mockford', swapDate: '2026-12-11' }), swapRow('DII5', { type: 'Pickup', giver: 'Avery Testdriver', receiver: 'Blake Sampleton', swapDate: '2026-12-11' })] });
g.post({ action: 'robotUpsert', robotKey: KEY, queue: 'writeups', items: [writeupRow('DII5', '2026-12-05', 'Jordan Fakesmith', 'late call out')] });
const t = g.post({ action: 'login', who: 'TEST Sam', pin: '135790' }).token;
g.post({ action: 'decide', token: t, queue: 'swaps', items: [{ id: 'DII5-2026-12-11-Avery Testdriver-Casey Mockford-PU', decision: 'approve', note: 'TEST ROW - delete' }] });
const out = {}; ['SwapQueue', 'WriteupQueue', 'Log'].forEach(n => { out[n] = g.data.getSheetByName(n).data.slice(1).map(r => r.map(v => v instanceof Date ? v.toISOString() : (v === undefined || v === null ? '' : v))); });
console.log(JSON.stringify(out));
