// node test/term-robot-cli.test.js — robot/term-pdf/hr.js against a local HTTP server running Code.gs 1.3.0 on mocks (no network, test key only).
const assert = require('assert'), fs = require('fs'), os = require('os'), path = require('path'), http = require('http'), { execFile } = require('child_process');
const { load } = require('./load-backend');
const g = load(), KEYFILE = path.join(os.tmpdir(), 'brdz-test-key-' + process.pid);
fs.writeFileSync(KEYFILE, 'REPLACE_ME_OTHER_KEY_2\n', { mode: 0o600 });
const tok = g.post({ action: 'login', pin: '135790', who: 'Sam Hill' }).token;
const seen = [];
const srv = http.createServer((req, res) => { let d = ''; req.on('data', (c) => (d += c)); req.on('end', () => { const b = JSON.parse(d); seen.push(b); res.setHeader('Content-Type', 'application/json'); res.end(JSON.stringify(g.post(b))); }); });
const results = []; let failed = 0;
async function t(name, fn) { try { await fn(); results.push('ok  ' + name); } catch (e) { failed++; results.push('FAIL ' + name + ': ' + (e.message || e).split('\n')[0]); } }
const run = (args, env) => new Promise((resolve) => execFile('node', [path.join(__dirname, '..', 'robot/term-pdf/hr.js')].concat(args), { env: Object.assign({}, process.env, env) }, (err, out, errOut) => resolve({ code: err ? err.code : 0, out, errOut })));
srv.listen(0, async () => {
  const env = { HR_URL: 'http://127.0.0.1:' + srv.address().port + '/exec', HR_ROBOT_KEY_FILE: KEYFILE };
  await t('robotDriversUpsert via helper (key from file, job label default term-rationale)', async () => {
    const r = await run(['robotDriversUpsert', JSON.stringify({ station: 'DII5', drivers: [{ name: 'Avery Testdriver' }] })], env);
    assert.strictEqual(r.code, 0, r.errOut); assert.strictEqual(JSON.parse(r.out).added, 1);
    assert.strictEqual(seen[0].robotKey, 'REPLACE_ME_OTHER_KEY_2'); assert.strictEqual(seen[0].job, 'term-rationale');
    assert.ok(r.out.indexOf('robot-test-key') < 0 && r.errOut.indexOf('robot-test-key') < 0, 'key never printed');
  });
  await t('Full Job E round trip: list -> Working -> upload (--pdf) -> Ready', async () => {
    const c = g.post({ action: 'termCreate', token: tok, station: 'DII5', driver: 'Avery Testdriver', reasons: ['Pace'], email: 'hr.test@example.com' }); assert.ok(c.ok, c.error);
    const l = JSON.parse((await run(['robotTermList'], env)).out); assert.strictEqual(l.items.length, 1); const id = l.items[0]['Request ID'];
    assert.strictEqual((await run(['robotTermMark', JSON.stringify({ id, status: 'Working' })], env)).code, 0);
    const up = await run(['robotTermUpload', JSON.stringify({ id }), '--pdf', path.join(__dirname, '..', 'robot/term-pdf/sample-output.pdf')], env);
    assert.strictEqual(up.code, 0, up.out + up.errOut); const j = JSON.parse(up.out); assert.strictEqual(j.item.Status, 'Ready'); assert.strictEqual(j.emailed, true);
    assert.strictEqual(g.__mail.length, 1);
  });
  await t('Refusals exit 1; non-robot actions are not allowed by the helper', async () => {
    assert.strictEqual((await run(['robotTermMark', JSON.stringify({ id: 'TR-none', status: 'Working' })], env)).code, 1);
    assert.strictEqual((await run(['termList', '{}'], env)).code, 2);
    assert.strictEqual((await run(['robotTermList'], Object.assign({}, env, { HR_ROBOT_KEY_FILE: '/nonexistent/key' }))).code, 1);
  });
  srv.close(); fs.unlinkSync(KEYFILE);
  console.log(results.join('\n')); console.log((results.length - failed) + ' pass, ' + failed + ' fail');
  fs.writeFileSync(path.join(__dirname, 'term-robot-cli-results.txt'), results.join('\n') + '\n' + (results.length - failed) + ' pass, ' + failed + ' fail\n');
  process.exit(failed ? 1 : 0);
});
