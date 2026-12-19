'use strict';
const test = require('node:test'), assert = require('node:assert');
const fs = require('fs'), os = require('os'), path = require('path'), cp = require('child_process');
const D = require('../src/jobs/day-of-ops');

test('day-of-ops: pads, cycles, newest file wins per route', () => {
  assert.strictEqual(D.padFor('DII4', { staging: 'C.20' }), 'ORANGE');
  assert.strictEqual(D.padFor('DII4', { staging: 'STG.H.3' }), 'GREEN');
  assert.strictEqual(D.padFor('DII4', { staging: 'A.7' }), 'BLUE');
  assert.strictEqual(D.padFor('DII5', { lane: 'C1 W4-POD-Y' }), 'Y');
  assert.strictEqual(D.padFor('DII5', { lane: 'C1 W5-POD-B' }), 'Y');
  assert.strictEqual(D.cycleFor({ route: 'TX77', lane: '' }), 'C0');
  assert.strictEqual(D.cycleFor({ route: 'CX1', lane: 'C0 W1-POD-Z' }), 'C0');
  const f0 = { name: 'BRDZ Wave Sheets 12-18-26.xlsx', postedMs: 1, postedAt: 'a' }, f1 = { name: 'BRDZ Wave Sheets 12-18-26.xlsx', postedMs: 2, postedAt: 'b' };
  const rows = D.merge('DII4', '2026-12-18', [
    { file: f1, rows: [{ route: 'CX186', wave: '12:05', staging: 'C.20' }, { route: 'CX183', wave: '12:10', staging: 'D.21' }] },
    { file: f0, rows: [{ route: 'TX77', wave: '08:00', staging: 'A.17' }, { route: 'CX186', wave: '12:00', staging: 'H.1' }] },
  ], 'p');
  assert.deepStrictEqual(rows.map(r => r.slice(2, 8)), [['C0', 'TX77', '08:00', '', 'BLUE', 'A.17'], ['C1', 'CX186', '12:05', '', 'ORANGE', 'C.20'], ['C1', 'CX183', '12:10', '', 'BLUE', 'D.21']]);
  assert.strictEqual(rows[1][10], 'b');
});

test('day-of-ops: run reads all of today\'s files, keeps other days, writes only on change', async () => {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'doo-'));
  const now = Date.parse('2026-12-18T15:30:00Z');
  const files = [{ id: 'F1', name: 'BRDZ_Sendout_2026-12-18.xlsx', filetype: 'xlsx', postedMs: now - 3600e3, postedAt: 'x' }, { id: 'F0', name: 'BRDZ_C0-Info_2026-12-18.xlsx', filetype: 'xlsx', postedMs: now - 6 * 3600e3, postedAt: 'y' }, { id: 'F9', name: 'EDV miles.xlsx', filetype: 'xlsx', postedMs: now, postedAt: 'z' }];
  const slack = { filesSince: async () => files, download: async (f, dir) => { const p = path.join(dir, f.id + '.xlsx'); fs.writeFileSync(p, 'PK'); return p; } };
  const read = (st, p) => p.endsWith('F1.xlsx') ? { ok: true, rows: [{ route: 'CX296', wave: '11:20', dispatch: '11:45', staging: 'STG.C02', lane: 'C1 W4-POD-Y' }] } : { ok: true, rows: [{ route: 'TX100', wave: '07:40', dispatch: '08:05', staging: 'STG.B06', lane: 'C0 W1-POD-Z' }] };
  let tab = [D.HEAD, ['DII4', '2026-12-18', 'C1', 'CX1'], ['DII5', '2026-12-18', 'C1', 'OLD'], ['DII5', '2026-11-01', 'C1', 'ANCIENT']], writes = 0;
  const sink = { read: async () => tab, write: async (id, ops) => { writes++; tab = [D.HEAD].concat(ops[0].values); return { ok: true }; } };
  const r = await D.run({ sink, station: 'DII5', dataDir, slack, now, read });
  assert.strictEqual(r.routes, 2); assert.strictEqual(writes, 1);
  assert.deepStrictEqual(tab.slice(1).map(x => x[3]), ['CX1', 'TX100', 'CX296']);
  assert.deepStrictEqual(tab[3].slice(4, 9), ['11:20', '11:45', 'Y', 'STG.C02', 'C1 W4-POD-Y']);
  const r2 = await D.run({ sink, station: 'DII5', dataDir, slack, now: now + 300e3, read });
  assert.ok(r2.unchanged); assert.strictEqual(writes, 1);
});

test('day-of-ops: python reader skips the summary row and never returns names', { skip: (() => { try { cp.execFileSync('python3', ['-c', 'import openpyxl']); return false; } catch (e) { return 'no openpyxl'; } })() }, () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'doo-x-')), f = path.join(dir, 's.xlsx');
  cp.execFileSync('python3', ['-c', `
import openpyxl, datetime
wb = openpyxl.Workbook(); ws = wb.active; ws.title = 'Directions'; ws2 = wb.create_sheet('12.18 Routes')
ws2.append(['DSP','Route Code','Staging Area','Assigned DA','Wave Start','Dispatch Time','Planned RTS','Queue Lane'])
ws2.append(['BRDZ','CX296','STG.C02','Secret Name',datetime.time(11,20),'11:45','19:43','C1 W4-POD-Y'])
ws2.append(['','','', 'Total 80 routes','','','',''])
wb.save(${JSON.stringify(f)})`]);
  const out = JSON.parse(cp.execFileSync('python3', [path.join(__dirname, '..', 'src', 'py', 'read_dayofops.py'), 'DII5', f], { encoding: 'utf8' }));
  assert.ok(out.ok); assert.deepStrictEqual(out.rows, [{ route: 'CX296', wave: '11:20', dispatch: '11:45', staging: 'STG.C02', lane: 'C1 W4-POD-Y' }]);
  assert.ok(!JSON.stringify(out).includes('Secret'));
});
