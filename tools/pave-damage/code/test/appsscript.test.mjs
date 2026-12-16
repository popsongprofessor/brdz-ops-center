// PaveCore.gs + PaveDamage.gs run in a Node VM against an in-memory spreadsheet and Drive folder (no Google calls).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { execFileSync } from 'node:child_process';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const C = require('../shared/pave-core.js');
import { makeEnv } from './gas-env.mjs';
const SAMPLE_CSV = '/home/box/Downloads/vehicles_fleet_2026-12-11T04-04-22.csv';
const AD = '/home/box/Downloads/AMWT-AD6OHD06GT_en.pdf';

const DK = 'dash-key-0123456789';
const props = { PAVE_DAMAGE_DASH_KEY: DK };
const HDR = 'VIN,License Plate,YMM,Status,Fleet Condition Grade,Station,Session Key,Fleet Condition Score,Has New Damage,Grounding Risk,Created At';
const row = (vin, status, grade, st, key, fcs, created) => [vin, 'P1', '2025 Rivian Delivery', status, grade, st, key, fcs, 'No', 'No', `"${created}"`].join(',');
const csv1 = [HDR, row('7FCEHEB28SN030244', 'Completed', '2-Poor', 'DII5', 'AMWT-AD6OHD06GT', 15, '02/12/2026, 14:21:56'), row('7FCEHBD21VN060119', 'Started', '', 'DII4', 'AMWT-KONBQAT7IA', 0, '07/12/2026, 15:32:45'),
  row('', 'Started', '', '', 'AMWT-JJOJOS8ETS', 0, '02/12/2026, 14:30:42'), 'BAD,,,Completed,,,,,,,'].join('\n');

test('key check, unknown actions pass through, health GET, standalone wrapper', () => {
  const e = makeEnv(props, { standalone: true });
  assert.equal(e.post({ action: 'paveData' }).error, 'forbidden');
  assert.equal(e.post({ action: 'paveData', key: 'nope' }).error, 'forbidden');
  assert.equal(makeEnv({}).post({ action: 'paveData', key: '' }).error, 'forbidden', 'no property = refuse');
  assert.equal(e.sandbox.pdHandlePost_({ action: 'vehicleFlagsList', key: DK }), null, 'not ours');
  assert.equal(e.out(e.sandbox.pdHandleGet_({ parameter: { action: 'paveDamageHealth' } })).app, 'BRDZ PAVE Damage');
  assert.equal(e.sandbox.pdHandleGet_({ parameter: {} }), null);
  assert.equal(e.out(e.sandbox.doPost({ postData: { contents: JSON.stringify({ action: 'nope' }) } })).error, 'unknown action');
  const d = e.post({ action: 'paveData', key: DK });
  assert.equal(d.ok, true); assert.deepEqual(d.settings.ownershipTypes, ['AMAZON_OWNED']); assert.equal(d.settings.newDeployDays, 30);
  assert.equal(d.settings.groundingsPaused, true); assert.equal(d.costs['Body|Replace'], 900);
  assert.equal(e.opened(), '1LDgsV5gQsmmbv2Bu-C6PuNvcWYw-pTE5p0owu2fl2AY');
  assert.deepEqual(Object.keys(e.sheets).sort(), ['PaveCosts', 'PaveFleet', 'PaveImports', 'PaveReports', 'PaveSessions', 'PaveTriage']);
});

test('session import: upsert by Session Key, new-since-last-import detection, history kept, plain text', () => {
  const e = makeEnv(props);
  const r1 = e.post({ action: 'paveImportSessions', key: DK, csv: csv1, fileName: 'export1.csv', by: 'Casey' });
  assert.equal(r1.ok, true, r1.error); assert.equal(r1.rows, 3); assert.equal(r1.newSessions, 3); assert.deepEqual(r1.newKeys, ['AMWT-AD6OHD06GT']);
  assert.ok(r1.warnings.some((w) => /no valid Session Key/.test(w)));
  const sh = e.sheets.PaveSessions; assert.equal(sh.getLastRow(), 4); assert.ok(sh.formats.includes('2:@'));
  let d = e.post({ action: 'paveData', key: DK });
  assert.deepEqual(d.newKeys, ['AMWT-AD6OHD06GT']); assert.equal(d.lastImport.source, 'export1.csv'); assert.equal(d.lastImport.new, 1);
  assert.equal(d.sessions.find((s) => s.sessionKey === 'AMWT-AD6OHD06GT').createdAt, '2026-12-02T14:21:56');
  // second export: KONBQAT7IA is now Completed, an older session appears, AD6OHD06GT unchanged
  const csv2 = [HDR, row('7FCEHEB28SN030244', 'Completed', '2-Poor', 'DII5', 'AMWT-AD6OHD06GT', 15, '02/12/2026, 14:21:56'),
    row('7FCEHBD21VN060119', 'Completed', '5-Great', 'DII4', 'AMWT-KONBQAT7IA', 0, '07/12/2026, 15:32:45'),
    row('7FCEHEB28SN030244', 'Completed', '3-Fair', 'DII5', 'AMWT-UO234CUSTN', 12, '18/07/2026, 00:33:00')].join('\n');
  const r2 = e.post({ action: 'paveImportSessions', key: DK, csv: csv2, by: 'Casey' });
  assert.deepEqual([r2.newSessions, r2.updated], [1, 1]); assert.deepEqual(r2.newKeys.sort(), ['AMWT-KONBQAT7IA', 'AMWT-UO234CUSTN']);
  assert.equal(sh.getLastRow(), 5, 'upserted, not duplicated');
  d = e.post({ action: 'paveData', key: DK });
  assert.deepEqual(d.newKeys.sort(), ['AMWT-KONBQAT7IA', 'AMWT-UO234CUSTN']);
  assert.equal(d.sessions.length, 4, 'older sessions kept for the quarter comparison');
  // same file again: nothing new
  const r3 = e.post({ action: 'paveImportSessions', key: DK, csv: csv2 });
  assert.deepEqual([r3.newSessions, r3.updated, r3.newKeys.length], [0, 0, 0]);
  assert.deepEqual(e.post({ action: 'paveData', key: DK }).newKeys, []);
  assert.equal(e.post({ action: 'paveImportSessions', key: DK, csv: 'a,b\n1,2' }).ok, false);
});

test('real PAVE export imports cleanly', { skip: !fs.existsSync(SAMPLE_CSV) && 'no sample' }, () => {
  const e = makeEnv(props);
  const r = e.post({ action: 'paveImportSessions', key: DK, csv: fs.readFileSync(SAMPLE_CSV, 'utf8') });
  assert.equal(r.ok, true); assert.equal(r.rows, 80); assert.equal(r.newKeys.length, 53);
});

test('fleet import: replaces only the stations in the file; ownership in-scope count', () => {
  const e = makeEnv(props);
  const H = 'stationCode,vehicleName,vin,make,model,status,operationalStatus,type,ownershipType,ownershipStartDate,serviceType,year';
  const f1 = [H, 'DII5,#18 KRINGLE,7FCEHEB20SN033946,Rivian,EDV 700,ACTIVE,OPERATIONAL,Amazon-owned,AMAZON_OWNED,2025-10-30,x,2025',
    'DII5,#73 DISPATCH,W1Y4NCHY4TT631394,Mercedes-Benz,Sprinter,ACTIVE,OPERATIONAL,Rental,RENTAL,2026-10-12,x,2026',
    'DII4,#5 ELF,7FCEHBD21VN060119,Rivian,EDV 700,ACTIVE,OPERATIONAL,Amazon-owned,AMAZON_OWNED,2026-12-05,x,2027'].join('\n');
  const r = e.post({ action: 'paveImportFleet', key: DK, csv: f1 });
  assert.deepEqual([r.ok, r.vans, r.inScope], [true, 3, 2]);
  const f2 = [H, 'DII5,#19 NEW,7FCEHEB20SN099999,Rivian,EDV 700,ACTIVE,OPERATIONAL,Amazon-owned,AMAZON_OWNED,2025-10-30,x,2025'].join('\n');
  e.post({ action: 'paveImportFleet', key: DK, csv: f2 });
  const d = e.post({ action: 'paveData', key: DK });
  assert.deepEqual(d.fleet.map((v) => v.vin).sort(), ['7FCEHBD21VN060119', '7FCEHEB20SN099999'], 'DII5 replaced, DII4 kept');
  assert.equal(d.fleet.find((v) => v.vin === '7FCEHBD21VN060119').year, 2027);
  assert.equal(d.lastFleetImport.kind, 'Fleet CSV');
  assert.equal(e.post({ action: 'paveImportFleet', key: DK, csv: HDR + '\n' }).ok, false);
});

test('parsed reports: sanitised, FCS recomputed from rows, upsert, round trip', { skip: !fs.existsSync(AD) && 'no sample' }, () => {
  const e = makeEnv(props);
  const rep = C.parseReportWords(C.wordsFromBboxHtml(execFileSync('pdftotext', ['-bbox', AD, '-']).toString()));
  rep.damages[0].component = '=HYPERLINK("x")';
  const r = e.post({ action: 'paveSaveParsed', key: DK, reports: [rep, { sessionKey: 'nope' }] });
  assert.deepEqual([r.ok, r.saved, r.skipped], [true, ['AMWT-AD6OHD06GT'], 1]);
  e.post({ action: 'paveSaveParsed', key: DK, reports: [rep] });
  assert.equal(e.sheets.PaveReports.getLastRow(), 2, 'upsert');
  const back = e.post({ action: 'paveData', key: DK }).reports['AMWT-AD6OHD06GT'];
  assert.deepEqual([back.grade, back.fcsTotal, back.priorityDetected, back.prevSessionKey, back.prevInspectionDate, back.damages.length], [2, 15, true, 'AMWT-UO234CUSTN', 'July 18, 2026 @ 00:33', 18]);
  assert.equal(C.reportFcs(back), 15);
  assert.equal(back.damages[0].component, '=HYPERLINK("x")'.slice(0, 80));
  const head = e.sheets.PaveReports.grid[0];
  assert.equal(e.sheets.PaveReports.grid[1][head.indexOf('FCS Rows')], '15');
  assert.equal(e.post({ action: 'paveSaveParsed', key: DK, reports: [] }).ok, false);
});

test('triage: needs a name, bucket validated, overrides cleaned, no clocks', () => {
  const e = makeEnv(props);
  const vin = '7FCEHEB28SN030244';
  assert.match(e.post({ action: 'paveSaveTriage', key: DK, vin, bucket: 'Repair later' }).error, /name/);
  assert.match(e.post({ action: 'paveSaveTriage', key: DK, vin, by: 'Casey', bucket: 'Soon' }).error, /bucket/);
  assert.match(e.post({ action: 'paveSaveTriage', key: DK, vin, by: 'Casey', targetDate: '12/20/2026' }).error, /YYYY-MM-DD/);
  const r = e.post({ action: 'paveSaveTriage', key: DK, vin, by: 'Casey', bucket: 'Repair immediately', owner: 'Casey', shop: '=Body Shop', targetDate: '2026-12-20',
    notes: 'Quote pending', lscInvoice: true, quote: '1850', overrides: { 'Right Quarter Panel': '700', junk: 'x', neg: -5 } });
  assert.equal(r.ok, true, r.error);
  assert.deepEqual(r.triage.overrides, { 'right quarter panel': 700 });
  assert.deepEqual([r.triage.bucket, r.triage.lscInvoice, r.triage.quote, r.triage.shop], ['Repair immediately', true, 1850, '=Body Shop']);
  const sh = e.sheets.PaveTriage; assert.equal(sh.grid[1][sh.grid[0].indexOf('Shop')], "'=Body Shop", 'formula neutralised in the sheet');
  assert.ok(!sh.grid[0].some((h) => /clock|deadline|due/i.test(h)), 'no 2-day/14-day clock columns');
  e.post({ action: 'paveSaveTriage', key: DK, vin, by: 'Pat', lscInvoice: false });
  const t = e.post({ action: 'paveData', key: DK }).triage[vin];
  assert.deepEqual([t.bucket, t.lscInvoice, t.updatedBy, t.quote], ['Repair immediately', false, 'Pat', 1850], 'partial update keeps other fields');
  assert.equal(sh.getLastRow(), 2);
});

test('cost table: validated keys and values; edits override the defaults', () => {
  const e = makeEnv(props);
  assert.match(e.post({ action: 'paveSaveCosts', key: DK, costs: { 'Body|Replace': 1 } }).error, /name/);
  assert.equal(e.post({ action: 'paveSaveCosts', key: DK, by: 'Casey', costs: { 'Nope|Replace': 1, 'Body|Replace': -1 } }).ok, false);
  assert.equal(e.post({ action: 'paveSaveCosts', key: DK, by: 'Casey', costs: { 'Body|Replace': 1100, 'Part/trim|Replace': '175' } }).saved, 2);
  e.post({ action: 'paveSaveCosts', key: DK, by: 'Casey', costs: { 'Body|Replace': 1000 } });
  const d = e.post({ action: 'paveData', key: DK });
  assert.deepEqual([d.costs['Body|Replace'], d.costs['Part/trim|Replace'], d.costs['Glass|Replace'], d.costsEdited], [1000, 175, 450, true]);
  assert.equal(e.sheets.PaveCosts.getLastRow(), 3);
});

test('settings come from Script Properties', () => {
  const e = makeEnv({ ...props, PAVE_OWNERSHIP_TYPES: 'amazon_owned, rental', PAVE_NEW_DEPLOY_DAYS: '0', PAVE_GROUNDINGS_PAUSED: 'false', PAVE_NO_PAVE_RULE: 'notFair', PAVE_DAMAGE_SHEET_ID: 'OTHER' });
  const s = e.post({ action: 'paveData', key: DK }).settings;
  assert.deepEqual([s.ownershipTypes, s.newDeployDays, s.groundingsPaused, s.noPaveRule], [['AMAZON_OWNED', 'RENTAL'], 0, false, 'notFair']);
  assert.equal(e.opened(), 'OTHER');
});

test('Drive folder import: CSVs and bundles once each, skips other files, never reimports', { skip: !fs.existsSync(AD) && 'no sample' }, () => {
  const rep = C.parseReportWords(C.wordsFromBboxHtml(execFileSync('pdftotext', ['-bbox', AD, '-']).toString()));
  const fleetCsv = 'stationCode,vehicleName,vin,make,model,ownershipType,ownershipStartDate\nDII5,#1,7FCEHEB28SN030244,Rivian,EDV 700,AMAZON_OWNED,2025-01-01';
  const folder = [
    { id: 'FILE_AAAAAAAAAA1', name: 'pave-export.csv', text: csv1, created: 1 },
    { id: 'FILE_AAAAAAAAAA2', name: 'bundle.json', text: JSON.stringify({ type: 'pave-bundle', fleetCsv, parsed: [rep] }), created: 2 },
    { id: 'FILE_AAAAAAAAAA3', name: 'VehiclesData.xlsx', text: 'PK', created: 3 },
  ];
  const e = makeEnv({ ...props, PAVE_IMPORT_FOLDER_ID: 'FOLDER123' }, { folder });
  assert.throws(() => makeEnv(props).sandbox.paveImportFolder(), /PAVE_IMPORT_FOLDER_ID/);
  const log = e.sandbox.paveImportFolder();
  assert.equal(log.length, 4, log.join(' | '));
  let d = e.post({ action: 'paveData', key: DK });
  assert.equal(d.sessions.length, 3); assert.equal(d.fleet.length, 1); assert.ok(d.reports['AMWT-AD6OHD06GT']);
  const log2 = e.sandbox.paveImportFolder();
  assert.equal(log2.length, 0, 'second run imports nothing: ' + log2.join(' | '));
  assert.equal(e.sandbox.paveDamageSetup().indexOf('ready') > 0, true);
});
