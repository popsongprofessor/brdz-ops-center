// Box helper: session picking (ownership filter, latest per van), PDF download from a LOCAL stand-in server (no PAVE traffic),
// bundle build, and the bundle round trip through the real PaveDamage.gs folder import.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import { execFileSync } from 'node:child_process';
import { pickSessions, fetchPdfs, fleetCsvFrom, parsePdf } from '../box/pave-import.mjs';
import { makeEnv } from './gas-env.mjs';
const DL = '/home/box/Downloads', CSV = DL + '/vehicles_fleet_2026-12-11T04-04-22.csv', XLSX = DL + '/VehiclesData.xlsx', VANS = '/workspace/brdz-planning-notes/cortex/van-list.csv';
const AD = DL + '/AMWT-AD6OHD06GT_en.pdf', KO = DL + '/AMWT-KONBQAT7IA_en.pdf';
const have = [CSV, XLSX, VANS, AD, KO].every((f) => fs.existsSync(f));

test('pickSessions: Completed only, ownership filter, latest per van', { skip: !have && 'samples missing' }, () => {
  const csv = fs.readFileSync(CSV, 'utf8');
  assert.equal(pickSessions(csv).length, 53);
  const fleet = fs.readFileSync(VANS, 'utf8');
  const amz = pickSessions(csv, { fleetCsv: fleet });
  assert.ok(amz.length > 0 && amz.length < 53);
  assert.ok(amz.some((s) => s.sessionKey === 'AMWT-AD6OHD06GT'));
  assert.ok(!amz.some((s) => s.sessionKey === 'AMWT-KONBQAT7IA'), 'AMAZON_RENTAL excluded by default');
  assert.ok(pickSessions(csv, { fleetCsv: fleet, ownership: ['AMAZON_OWNED', 'AMAZON_RENTAL'] }).some((s) => s.sessionKey === 'AMWT-KONBQAT7IA'));
  const latest = pickSessions(csv, { fleetCsv: fleet, latest: true });
  assert.equal(new Set(latest.map((s) => s.vin)).size, latest.length);
  const x = fleetCsvFrom(XLSX);
  assert.match(x.split('\n')[0], /^vin,serviceType,vehicleName/);
  assert.ok(pickSessions(csv, { fleetCsv: x }).some((s) => s.sessionKey === 'AMWT-AD6OHD06GT'));
});

test('fetchPdfs + bundle CLI + folder import round trip (local server stands in for reports.paveapi.com)', { skip: !have && 'samples missing' }, async () => {
  const hits = [];
  const srv = http.createServer((req, res) => {
    hits.push(req.url + ' cookie=' + (req.headers.cookie || '') + ' auth=' + (req.headers.authorization || ''));
    const key = decodeURIComponent(req.url.split('/').pop());
    const f = { 'AMWT-AD6OHD06GT': AD, 'AMWT-KONBQAT7IA': KO }[key];
    if (!f) { res.writeHead(404); return res.end('no'); }
    res.writeHead(200, { 'content-type': 'application/pdf' }); res.end(fs.readFileSync(f));
  });
  await new Promise((r) => srv.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${srv.address().port}/api/report/`;
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pave-'));
  try {
    const sessions = [{ sessionKey: 'AMWT-AD6OHD06GT' }, { sessionKey: 'AMWT-MISSINGXXX' }];
    const logs = [];
    const files = await fetchPdfs(sessions, dir, { baseUrl: base, delayMs: 0, log: (s) => logs.push(s) });
    assert.equal(files.length, 1); assert.ok(logs.some((l) => /FAILED AMWT-MISSINGXXX: HTTP 404/.test(l)));
    assert.ok(hits.every((h) => /cookie= auth=$/.test(h)), 'no cookies or auth sent');
    await fetchPdfs(sessions.slice(0, 1), dir, { baseUrl: base, delayMs: 0, log: () => {} });
    assert.equal(hits.length, 2, 'already-downloaded file not fetched again');
    assert.equal(parsePdf(files[0]).fcsTotal, 15);
    // CLI bundle (no --fetch: uses the PDFs already in the dir)
    const out = path.join(dir, 'bundle.json');
    const cli = new URL('../box/pave-import.mjs', import.meta.url).pathname;
    const stdout = execFileSync('node', [cli, 'bundle', '--csv', CSV, '--fleet', VANS, '--dir', dir, '--out', out]).toString();
    assert.match(stdout, /wrote .*bundle\.json: \d+ completed in-scope sessions, 1 parsed reports/);
    const b = JSON.parse(fs.readFileSync(out, 'utf8'));
    assert.equal(b.type, 'pave-bundle'); assert.equal(b.parsed[0].sessionKey, 'AMWT-AD6OHD06GT'); assert.ok(b.fleetCsv.startsWith('file,stationCode'));
    // through the real Apps Script folder import
    const e = makeEnv({ PAVE_DAMAGE_DASH_KEY: 'k', PAVE_IMPORT_FOLDER_ID: 'F' }, { folder: [{ id: 'BUNDLEFILE0001', name: 'bundle.json', text: JSON.stringify(b) }] });
    e.sandbox.paveImportFolder();
    const d = e.post({ action: 'paveData', key: 'k' });
    assert.equal(d.sessions.length, 80); assert.ok(d.fleet.length > 100); assert.equal(d.reports['AMWT-AD6OHD06GT'].damages.length, 18);
    assert.equal(d.newKeys.length, 53);
  } finally { srv.close(); fs.rmSync(dir, { recursive: true, force: true }); }
});
