// node test/term.test.js — 1.3.0 Termination Rationale backend (Code.gs on in-memory mocks, fake people only).
const assert = require('assert');
const { load } = require('./load-backend');
let pass = 0, fail = 0; const out = [];
function t(name, fn) { try { fn(); pass++; out.push('ok  ' + name); } catch (e) { fail++; out.push('FAIL ' + name + ': ' + (e.stack || e.message).split('\n').slice(0, 2).join(' ')); } }
const KEY = 'REPLACE_ME_OTHER_KEY_2';
const PDF = Buffer.from('%PDF-1.4\n% fake test pdf\n%%EOF\n').toString('base64');
const g = load();
const login = (gg) => (gg || g).post({ action: 'login', pin: '135790', who: 'Sam Hill' }).token;
const tok = login();
const DII5 = [{ name: 'Avery Testdriver', transporterId: 'A1TEST' }, { name: 'Jordan Fakesmith' }, { name: 'Jordan Fakesmyth', status: 'Inactive' },
  { name: 'Riley Notaperson', aliases: ['Ri Nota'] }, { name: 'José Ñandú-Ejemplo' }, { name: 'Casey Mockford' }];
const req = (o) => Object.assign({ action: 'termCreate', token: tok, station: 'DII5', driver: 'Avery Testdriver', reasons: ['Safety', 'Pace'], email: 'hr.test@example.com', note: 'Test' }, o || {});

t('All new HR actions need a PIN session; robot actions need the robot key', () => {
  for (const a of ['termDrivers', 'termCreate', 'termList', 'termDownload']) {
    assert.strictEqual(g.post({ action: a, station: 'DII5' }).error, 'auth', a);
    assert.strictEqual(g.post({ action: a, token: 'nope', station: 'DII5' }).error, 'auth', a + ' bad token');
    assert.strictEqual(g.post({ action: a, robotKey: KEY, station: 'DII5' }).error, 'auth', a + ' robot key is not a session');
  }
  for (const a of ['robotDriversUpsert', 'robotTermList', 'robotTermMark', 'robotTermUpload']) {
    assert.strictEqual(g.post({ action: a }).error, 'auth', a);
    assert.strictEqual(g.post({ action: a, token: tok }).error, 'auth', a + ' session is not the robot key');
    assert.strictEqual(g.post({ action: a, robotKey: 'wrong-key-wrong-key-wrong' }).error, 'auth', a + ' wrong key');
  }
  // the open Shift Swaps exception does not leak into the new actions
  assert.strictEqual(g.post({ action: 'termList', queue: 'swaps' }).error, 'auth');
});
t('Empty driver list: create is allowed but marked unverified; termDrivers returns empty', () => {
  const g2 = load(), tk = login(g2);
  assert.deepStrictEqual(g2.post({ action: 'termDrivers', token: tk, station: 'DII5' }).drivers, []);
  const r = g2.post(Object.assign(req(), { token: tk, driver: 'Someone Typed' }));
  assert.strictEqual(r.ok, true, r.error); assert.strictEqual(r.request.Driver, 'Someone Typed'); assert.ok(/unverified/.test(r.request['Match Score']));
});
t('robotDriversUpsert: creates the Drivers tab, upserts, is idempotent, validates', () => {
  const r = g.post({ action: 'robotDriversUpsert', robotKey: KEY, station: 'DII5', drivers: DII5, source: 'Cortex Associates' });
  assert.strictEqual(r.ok, true, r.error); assert.strictEqual(r.added, 6);
  assert.deepStrictEqual(g.data.sheets.Drivers.data[0], ['Driver Key', 'Station', 'Name', 'Status', 'Aliases', 'Transporter ID', 'Source', 'Updated At']);
  const r2 = g.post({ action: 'robotDriversUpsert', robotKey: KEY, station: 'DII5', drivers: DII5 });
  assert.strictEqual(r2.added, 0); assert.strictEqual(r2.updated, 0); assert.strictEqual(r2.unchanged, 6);
  assert.strictEqual(g.post({ action: 'robotDriversUpsert', robotKey: KEY, station: 'XYZ', drivers: DII5 }).ok, false);
  assert.strictEqual(g.post({ action: 'robotDriversUpsert', robotKey: KEY, station: 'DII5', drivers: [] }).ok, false);
  const r3 = g.post({ action: 'robotDriversUpsert', robotKey: KEY, station: 'DII4', drivers: [{ name: 'Morgan Dummy' }, { name: 'Avery Testdriver' }] });
  assert.strictEqual(r3.added, 2);
});
t('robotDriversUpsert: status change updates in place; markMissingInactive only touches that station', () => {
  const r = g.post({ action: 'robotDriversUpsert', robotKey: KEY, station: 'DII5', drivers: [{ name: 'Casey Mockford', status: 'Terminated' }] });
  assert.strictEqual(r.updated, 1); assert.strictEqual(r.added, 0);
  const g3 = load();
  g3.post({ action: 'robotDriversUpsert', robotKey: KEY, station: 'DII5', drivers: DII5 });
  g3.post({ action: 'robotDriversUpsert', robotKey: KEY, station: 'DII4', drivers: [{ name: 'Morgan Dummy' }] });
  const m = g3.post({ action: 'robotDriversUpsert', robotKey: KEY, station: 'DII5', drivers: DII5.slice(0, 2), markMissingInactive: true });
  assert.strictEqual(m.inactivated, 3);   // Fakesmyth was already Inactive
  const all = g3.post({ action: 'termDrivers', token: login(g3), station: 'DII4' }).drivers;
  assert.strictEqual(all[0].status, 'Active');
});
t('termDrivers: station list sorted, inactive/terminated drivers included (terminated drivers are the point)', () => {
  const r = g.post({ action: 'termDrivers', token: tok, station: 'DII5' });
  assert.strictEqual(r.ok, true); assert.strictEqual(r.drivers.length, 6);
  assert.deepStrictEqual(r.drivers.map(d => d.name), r.drivers.map(d => d.name).slice().sort((a, b) => a.localeCompare(b)));
  assert.ok(r.drivers.some(d => d.status === 'Inactive')); assert.ok(r.drivers.some(d => d.status === 'Terminated'));
  assert.ok(r.drivers.every(d => d.station === 'DII5')); assert.deepStrictEqual(r.reasons, ['Safety', 'Quality', 'Pace', 'Reliability']);
  assert.ok(r.updatedAt);
});
t('Fuzzy match: typos, partial, reversed, accents, alias, lowercase', () => {
  const top = (q) => (g.post({ action: 'termDrivers', token: tok, station: 'DII5', q }).matches[0] || {}).name;
  assert.strictEqual(top('avery testdriver'), 'Avery Testdriver');
  assert.strictEqual(top('Avry Testdrivr'), 'Avery Testdriver');
  assert.strictEqual(top('Testdriver, Avery'), 'Avery Testdriver');
  assert.strictEqual(top('aver'), 'Avery Testdriver');
  assert.strictEqual(top('jose nandu'), 'José Ñandú-Ejemplo');
  assert.strictEqual(top('Ri Nota'), 'Riley Notaperson');
  assert.strictEqual(top('Casey'), 'Casey Mockford');
  const none = g.post({ action: 'termDrivers', token: tok, station: 'DII5', q: 'Zzzz Qqqq' }).matches;
  assert.strictEqual(none.length, 0);
  assert.strictEqual(g.hrTermScore_('Avery Testdriver', 'Avery Testdriver'), 1);
  assert.ok(g.hrTermScore_('Avery Testdriver', 'Jordan Fakesmith') < 0.45);
});
t('termCreate: validation (station, name, reasons, email)', () => {
  assert.ok(/station/.test(g.post(req({ station: '' })).error));
  assert.ok(/name/.test(g.post(req({ driver: '' })).error));
  assert.ok(/at least one/.test(g.post(req({ reasons: [] })).error));
  assert.ok(/Unknown reason/.test(g.post(req({ reasons: ['Safety', 'Attitude'] })).error));
  assert.ok(/email/.test(g.post(req({ email: 'not-an-email' })).error));
  assert.ok(/email/.test(g.post(req({ email: '' })).error));
  assert.strictEqual(g.data.sheets.TermRequests ? g.data.sheets.TermRequests.getLastRow() : 0, g.data.sheets.TermRequests ? 1 : 0);
});
t('termCreate: no close match is refused with suggestions; near-tie is refused as ambiguous', () => {
  const r = g.post(req({ driver: 'Zzzz Qqqq' })); assert.strictEqual(r.ok, false); assert.ok(/No close match/.test(r.error));
  const a = g.post(req({ driver: 'Jordan Fakesm' })); assert.strictEqual(a.ok, false); assert.ok(/More than one/.test(a.error), a.error);
  assert.ok(a.suggestions.length >= 2);
});
let R1;
t('termCreate: typo resolves to the best match, stores the canonical name, Queued, reasons in fixed order, webhook off', () => {
  const r = g.post(req({ driver: 'avry testdriver', reasons: ['Pace', 'Safety'] }));
  assert.strictEqual(r.ok, true, r.error); R1 = r.request;
  assert.strictEqual(R1.Driver, 'Avery Testdriver'); assert.strictEqual(R1['Driver Key'], 'TID:A1TEST'); assert.ok(+R1['Match Score'] >= 0.75);
  assert.strictEqual(R1.Status, 'Queued'); assert.strictEqual(R1.Reasons, 'Safety, Pace'); assert.deepStrictEqual(R1.reasons, ['Safety', 'Pace']);
  assert.strictEqual(R1['Requested By'], 'Sam Hill'); assert.strictEqual(R1['Requester Email'], 'hr.test@example.com');
  assert.ok(/^TR-\d{6}-[0-9A-F]{5}$/.test(R1['Request ID']), R1['Request ID']);
  assert.strictEqual(R1['Webhook Result'] || '', ''); assert.strictEqual(g.__fetches.length, 0);
});
t('termCreate: an open request for the same driver is not duplicated', () => {
  const r = g.post(req({ driver: 'Avery Testdriver', reasons: ['Quality'] }));
  assert.strictEqual(r.ok, false); assert.ok(/already Queued/.test(r.error)); assert.strictEqual(r.existing['Request ID'], R1['Request ID']);
});
t('termCreate: TERM_WEBHOOK_URL set -> one POST with request id + station only (no driver name); failure does not block', () => {
  const gw = load({ props: { TERM_WEBHOOK_URL: 'https://hooks.example.test/robot?k=x' } }), tk = login(gw);
  gw.post({ action: 'robotDriversUpsert', robotKey: KEY, station: 'DII5', drivers: DII5 });
  const r = gw.post(Object.assign(req(), { token: tk })); assert.strictEqual(r.ok, true, r.error);
  assert.strictEqual(gw.__fetches.length, 1); const f = gw.__fetches[0];
  assert.strictEqual(f.url, 'https://hooks.example.test/robot?k=x'); assert.strictEqual(f.o.method, 'post');
  const p = JSON.parse(f.o.payload); assert.deepStrictEqual(Object.keys(p).sort(), ['event', 'requestId', 'station']);
  assert.ok(!/Avery/.test(f.o.payload)); assert.ok(/^HTTP 202/.test(r.request['Webhook Result']));
  const gx = load({ props: { TERM_WEBHOOK_URL: 'https://hooks.example.test/x' }, fetchThrows: 'DNS error' });
  const rx = gx.post(Object.assign(req(), { token: login(gx), driver: 'Typed Name' }));
  assert.strictEqual(rx.ok, true); assert.ok(/^error: DNS error/.test(rx.request['Webhook Result']));
  const gh = load({ props: { TERM_WEBHOOK_URL: 'http://insecure.example.test/' } });
  const rh = gh.post(Object.assign(req(), { token: login(gh), driver: 'Typed Name' }));
  assert.strictEqual(rh.ok, true); assert.ok(/https/.test(rh.request['Webhook Result'])); assert.strictEqual(gh.__fetches.length, 0);
});
t('termList: newest first, station filter, driver count; robotTermList: Queued oldest first', () => {
  g.__setNow(new Date('2026-12-07T23:45:00-05:00'));
  const r2 = g.post(req({ driver: 'Riley Notaperson', reasons: ['Reliability'] })); assert.strictEqual(r2.ok, true, r2.error);
  g.post({ action: 'robotDriversUpsert', robotKey: KEY, station: 'DII4', drivers: [{ name: 'Morgan Dummy' }] });
  const r4 = g.post(req({ station: 'DII4', driver: 'Morgan Dummy', reasons: ['Quality'] })); assert.strictEqual(r4.ok, true, r4.error);
  const l = g.post({ action: 'termList', token: tok, station: 'DII5' });
  assert.strictEqual(l.ok, true); assert.deepStrictEqual(l.requests.map(x => x.Driver), ['Riley Notaperson', 'Avery Testdriver']);
  assert.strictEqual(l.driverCount, 6); assert.deepStrictEqual(l.statuses, ['Queued', 'Working', 'Ready', 'Failed']);
  const rl = g.post({ action: 'robotTermList', robotKey: KEY });
  assert.deepStrictEqual(rl.items.map(x => x.Driver), ['Avery Testdriver', 'Riley Notaperson', 'Morgan Dummy']);
});
t('robotTermMark: allowed moves only; Working stamps Started At; Ready only via upload; notes saved', () => {
  const id = R1['Request ID'];
  assert.ok(/use robotTermUpload/.test(g.post({ action: 'robotTermMark', robotKey: KEY, id, status: 'Ready' }).error));
  assert.strictEqual(g.post({ action: 'robotTermMark', robotKey: KEY, id: 'TR-nope', status: 'Working' }).error, 'Not found');
  assert.ok(/Mark the request Working/.test(g.post({ action: 'robotTermUpload', robotKey: KEY, id, pdfBase64: PDF }).error));
  const w = g.post({ action: 'robotTermMark', robotKey: KEY, job: 'term-rationale', id, status: 'Working', notes: 'Collecting Cortex scorecard' });
  assert.strictEqual(w.ok, true, w.error); assert.strictEqual(w.item.Status, 'Working'); assert.ok(w.item['Started At']); assert.strictEqual(w.item['Status Notes'], 'Collecting Cortex scorecard');
  assert.strictEqual(w.item['Updated By'], 'BRDZ Robot (term-rationale)');
  const n = g.post({ action: 'robotTermMark', robotKey: KEY, id, notes: 'Pace screenshots 2/3' }); assert.strictEqual(n.item.Status, 'Working');
  assert.strictEqual(g.post({ action: 'robotTermList', robotKey: KEY, statuses: ['Working'] }).items.length, 1);
});
t('robotTermUpload: rejects missing/invalid/non-PDF/oversize data', () => {
  const id = R1['Request ID'];
  assert.ok(/missing/.test(g.post({ action: 'robotTermUpload', robotKey: KEY, id }).error));
  assert.ok(/base64/.test(g.post({ action: 'robotTermUpload', robotKey: KEY, id, pdfBase64: '***not base64***' }).error));
  assert.ok(/Not a PDF/.test(g.post({ action: 'robotTermUpload', robotKey: KEY, id, pdfBase64: Buffer.from('hello world').toString('base64') }).error));
  assert.ok(/too large/.test(g.post({ action: 'robotTermUpload', robotKey: KEY, id, pdfBase64: 'A'.repeat(28000004) }).error));
  assert.strictEqual(Object.keys(g.__drive.files).length, 0); assert.strictEqual(g.__mail.length, 0);
});
t('robotTermUpload: private folder created once, file saved, never shared, requester emailed with the PDF attached, Ready + link', () => {
  const id = R1['Request ID'];
  const r = g.post({ action: 'robotTermUpload', robotKey: KEY, id, pdfBase64: 'data:application/pdf;base64,' + PDF, notes: 'Built from 12 weeks of scorecard data' });
  assert.strictEqual(r.ok, true, r.error); assert.strictEqual(r.emailed, true);
  const it = r.item; assert.strictEqual(it.Status, 'Ready'); assert.ok(it['Finished At']); assert.ok(/^https:\/\/drive\.google\.com\/file\/d\//.test(it['PDF Link']));
  assert.ok(/^Termination Rationale - Avery Testdriver - DII5 - \d{4}-\d{2}-\d{2} \(TR-/.test(it['PDF Name'])); assert.ok(/\.pdf$/.test(it['PDF Name']));
  assert.strictEqual(it.hasPdf, true); assert.ok(/^sent to hr\.test@example\.com/.test(it['Email Result']));
  const folders = Object.values(g.__drive.folders); assert.strictEqual(folders.length, 1); assert.strictEqual(folders[0].name, 'BRDZ HR – Termination Rationale (private)');
  assert.strictEqual(g.__props.TERM_FOLDER_ID, folders[0].id); assert.deepStrictEqual(g.__drive.shares, []);
  const f = g.__drive.files[it['PDF File ID']]; assert.strictEqual(f.folder, folders[0].id);
  assert.strictEqual(f.blob._bytes.toString(), Buffer.from(PDF, 'base64').toString());
  assert.strictEqual(g.__mail.length, 1); const m = g.__mail[0];
  assert.strictEqual(m.to, 'hr.test@example.com'); assert.ok(/Avery Testdriver/.test(m.subject)); assert.strictEqual(m.attachments.length, 1);
  assert.strictEqual(m.attachments[0].getContentType(), 'application/pdf'); assert.ok(!/drive\.google\.com/.test(m.body), 'email does not leak the Drive link');
});
t('robotTermUpload: Ready is final unless replace:true; second upload reuses the folder', () => {
  const id = R1['Request ID'];
  assert.ok(/Already Ready/.test(g.post({ action: 'robotTermUpload', robotKey: KEY, id, pdfBase64: PDF }).error));
  assert.ok(/Can’t move Ready/.test(g.post({ action: 'robotTermMark', robotKey: KEY, id, status: 'Working' }).error));
  const r = g.post({ action: 'robotTermUpload', robotKey: KEY, id, pdfBase64: PDF, replace: true, fileName: 'Custom: name?.pdf' });
  assert.strictEqual(r.ok, true, r.error); assert.strictEqual(r.item['PDF Name'], 'Custom name .pdf');
  assert.strictEqual(Object.keys(g.__drive.folders).length, 1); assert.strictEqual(g.__mail.length, 2);
});
t('robotTermUpload: email failure still stores the PDF (Ready) and records the error', () => {
  const gm = load({ mailThrows: 'Service invoked too many times: email' }), tk = login(gm);
  const c = gm.post(Object.assign(req(), { token: tk, driver: 'Typed Name' })); const id = c.request['Request ID'];
  gm.post({ action: 'robotTermMark', robotKey: KEY, id, status: 'Working' });
  const r = gm.post({ action: 'robotTermUpload', robotKey: KEY, id, pdfBase64: PDF });
  assert.strictEqual(r.ok, true); assert.strictEqual(r.emailed, false); assert.strictEqual(r.item.Status, 'Ready');
  assert.ok(/^failed: Service invoked/.test(r.item['Email Result']));
});
t('Folder: an existing TERM_FOLDER_ID is reused; a missing one is recreated and saved', () => {
  const gf = load({ props: { TERM_FOLDER_ID: 'FOLDER-GONE' } }), tk = login(gf);
  const c = gf.post(Object.assign(req(), { token: tk, driver: 'Typed Name' })); const id = c.request['Request ID'];
  gf.post({ action: 'robotTermMark', robotKey: KEY, id, status: 'Working' });
  assert.strictEqual(gf.post({ action: 'robotTermUpload', robotKey: KEY, id, pdfBase64: PDF }).ok, true);
  assert.notStrictEqual(gf.__props.TERM_FOLDER_ID, 'FOLDER-GONE'); assert.ok(gf.__drive.folders[gf.__props.TERM_FOLDER_ID]);
});
t('termDownload: Ready -> base64 of the stored PDF (logged); not ready / unknown refused', () => {
  const d = g.post({ action: 'termDownload', token: tok, id: R1['Request ID'] });
  assert.strictEqual(d.ok, true, d.error); assert.strictEqual(d.base64, PDF); assert.strictEqual(d.mimeType, 'application/pdf'); assert.strictEqual(d.fileName, 'Custom name .pdf');
  const queued = g.post({ action: 'termList', token: tok, station: 'DII5' }).requests.find(x => x.Status === 'Queued');
  assert.ok(/not ready/.test(g.post({ action: 'termDownload', token: tok, id: queued['Request ID'] }).error));
  assert.strictEqual(g.post({ action: 'termDownload', token: tok, id: 'TR-none' }).error, 'Not found');
  const log = g.data.sheets.Log.data.map(r => r[2]); assert.ok(log.includes('termDownload')); assert.ok(log.includes('termCreate')); assert.ok(log.includes('robotTermUpload'));
});
t('Failed path: Working -> Failed with notes, then Failed -> Queued for a retry', () => {
  const rl = g.post({ action: 'robotTermList', robotKey: KEY }).items; const id = rl.find(x => x.Driver === 'Riley Notaperson')['Request ID'];
  g.post({ action: 'robotTermMark', robotKey: KEY, id, status: 'Working' });
  const f = g.post({ action: 'robotTermMark', robotKey: KEY, id, status: 'Failed', notes: 'Cortex login page: stopped' });
  assert.strictEqual(f.item.Status, 'Failed'); assert.ok(f.item['Finished At']);
  assert.strictEqual(g.post({ action: 'robotTermMark', robotKey: KEY, id, status: 'Queued' }).item.Status, 'Queued');
  // after Failed/Ready, the same driver can be requested again
});
t('Formula-looking note / name text is stored inert', () => {
  const g5 = load(), tk = login(g5);
  const r = g5.post(Object.assign(req(), { token: tk, driver: '=HYPERLINK("x")', note: '=IMPORTXML("http://x")' }));
  const sh = g5.data.sheets.TermRequests, h = sh.data[0];
  assert.ok(String(sh.data[1][h.indexOf('Note')]).startsWith("'=")); assert.ok(String(sh.data[1][h.indexOf('Driver')]).startsWith("'="));
  assert.strictEqual(r.ok, true);
});
t('hrSetup creates Drivers + TermRequests tabs; hrSelfTest mentions the optional TERM_ properties', () => {
  const g6 = load(); g6.hrSetup(); assert.ok(g6.data.sheets.Drivers && g6.data.sheets.TermRequests);
  const s = g6.hrSelfTest(); assert.ok(/TERM_FOLDER_ID not set \(optional\)/.test(s)); assert.ok(/TERM_WEBHOOK_URL not set/.test(s));
});
t('Existing queues unaffected: decide/list cannot target the termination tab', () => {
  assert.strictEqual(g.post({ action: 'list', token: tok, queue: 'terms' }).ok, false);
  assert.strictEqual(g.post({ action: 'robotList', robotKey: KEY, queue: 'terms' }).ok, false);
});

/* ---------- 1.3.0 follow-up: optional termination date ---------- */
t('Termination date set: stored, Period To = termination date, Period From = 6 months earlier (month-end clamped)', () => {
  const gt = load(), tk = login(gt);
  gt.post({ action: 'robotDriversUpsert', robotKey: KEY, station: 'DII5', drivers: DII5.concat([{ name: 'Sky Testcase' }, { name: 'Drew Sample' }]) });
  const r = gt.post({ action: 'termCreate', token: tk, station: 'DII5', driver: 'Avery Testdriver', reasons: ['Reliability'], email: 'hr.test@example.com', terminationDate: '2026-11-30' });
  assert.strictEqual(r.ok, true, r.error);
  assert.deepStrictEqual([r.request['Termination Date'], r.request['Period From'], r.request['Period To']], ['2026-11-30', '2026-05-30', '2026-11-30']);
  const r2 = gt.post({ action: 'termCreate', token: tk, station: 'DII5', driver: 'Sky Testcase', reasons: ['Safety'], email: 'hr.test@example.com', terminationDate: '2026-08-31' });
  assert.deepStrictEqual([r2.request['Period From'], r2.request['Period To']], ['2026-02-28', '2026-08-31']);
  assert.deepStrictEqual(gt.data.sheets.TermRequests.data[0].slice(-3), ['Termination Date', 'Period From', 'Period To']);
  const robot = gt.post({ action: 'robotTermList', robotKey: KEY }).items.find(x => x['Request ID'] === r.request['Request ID']);
  assert.strictEqual(robot['Period To'], '2026-11-30', 'robot sees the period');
  const lst = gt.post({ action: 'termList', token: tk, station: 'DII5' }).requests.find(x => x['Request ID'] === r.request['Request ID']);
  assert.strictEqual(lst['Termination Date'], '2026-11-30');
});
t('Termination date blank/omitted: current behavior (Period To = request date, today in ET), Termination Date blank', () => {
  const gt = load(), tk = login(gt);
  const r = gt.post({ action: 'termCreate', token: tk, station: 'DII5', driver: 'Typed Name', reasons: ['Pace'], email: 'hr.test@example.com', terminationDate: '' });
  assert.strictEqual(r.ok, true, r.error);
  assert.deepStrictEqual([r.request['Termination Date'], r.request['Period From'], r.request['Period To']], ['', '2026-06-07', '2026-12-07']);
  const r2 = gt.post({ action: 'termCreate', token: tk, station: 'DII4', driver: 'Other Typed', reasons: ['Pace'], email: 'hr.test@example.com' });
  assert.deepStrictEqual([r2.request['Period From'], r2.request['Period To']], ['2026-06-07', '2026-12-07']);
});
t('Termination date validated: bad format, impossible date, future, more than 2 years ago refused; today accepted', () => {
  const gt = load(), tk = login(gt);
  const c = (d) => gt.post({ action: 'termCreate', token: tk, station: 'DII5', driver: 'Typed Name', reasons: ['Pace'], email: 'hr.test@example.com', terminationDate: d });
  assert.ok(/real date/.test(c('11/30/2026').error));
  assert.ok(/real date/.test(c('2026-02-30').error));
  assert.ok(/future/.test(c('2026-12-08').error));
  assert.ok(/2 years/.test(c('2024-12-01').error));
  assert.ok(!gt.data.sheets.TermRequests || gt.data.sheets.TermRequests.getLastRow() <= 1, 'nothing written');
  const ok = c('2026-12-07'); assert.strictEqual(ok.ok, true, ok.error); assert.strictEqual(ok.request['Period To'], '2026-12-07');
});
t('Termination date column stays text on a date-coercing Etc/GMT sheet (1.2.1 date fix applies)', () => {
  const gt = load({ dataTz: 'Etc/GMT', coerceDates: true }), tk = login(gt);
  const r = gt.post({ action: 'termCreate', token: tk, station: 'DII5', driver: 'Typed Name', reasons: ['Pace'], email: 'hr.test@example.com', terminationDate: '2026-11-30' });
  const sh = gt.data.sheets.TermRequests; assert.ok(!(sh.data[1][sh.data[0].indexOf('Termination Date')] instanceof Date));
  assert.strictEqual(gt.post({ action: 'termList', token: tk }).requests[0]['Termination Date'], '2026-11-30');
  assert.strictEqual(r.ok, true);
});
console.log(out.join('\n')); console.log(pass + ' pass, ' + fail + ' fail');
require('fs').writeFileSync(__dirname + '/term-results.txt', out.join('\n') + '\n' + pass + ' pass, ' + fail + ' fail\n');
process.exit(fail ? 1 : 0);
