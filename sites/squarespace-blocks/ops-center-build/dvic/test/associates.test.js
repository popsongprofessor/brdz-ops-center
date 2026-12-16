// Daily private Associates read (pipeline/dvic-associates.js) with a MOCK browser: the real in-page sniffer runs in a vm page. FAKE names and numbers. No Cortex, no Chrome.
const fs = require('fs'), os = require('os'), path = require('path'), cp = require('child_process');
const results = [];
function check(name, ok, extra) { results.push({ name, ok: !!ok }); console.log((ok ? 'PASS' : 'FAIL') + ' - ' + name + (ok || !extra ? '' : ' :: ' + extra)); }
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'dvic-assoc-')), PRIV = path.join(tmp, 'priv'), LOG = path.join(tmp, 'lock.log'), ROWS = path.join(tmp, 'rows.json');
const SCRIPT = path.join(__dirname, '..', 'pipeline', 'dvic-associates.js');
let NOW = Date.parse('2026-12-14T14:30:00Z');
const ENV = () => Object.assign({}, process.env, { DVIC_PRIVATE: PRIV, DVIC_CDP_LIB: path.join(__dirname, 'mock-cdp.js'), DVIC_LOCKJS: path.join(__dirname, 'lock-stub.js'), LOCK_LOG: LOG, MOCK_ASSOC_ROWS: ROWS, LRTS_FAKE_NOW: String(NOW), DVIC_POLL_MS: '10', DVIC_SETTLE_MS: '10' });
const run = (args, env) => { const r = cp.spawnSync('node', [SCRIPT].concat(args || []), { encoding: 'utf8', env: Object.assign(ENV(), env || {}) }); return { out: r.stdout + r.stderr, code: r.status }; };
const rows = [
  { transporter_id: 'A1', name: 'Fake Middle Bravo', personal_phone_number: '(574) 555-0111', status: 'ACTIVE', _st: 'DII5' },
  JSON.stringify({ transporter_id: 'A2', name: 'Echo Delta', personal_phone_number: '+1 574-555-0112', _st: 'DII4' }),     // row as a JSON string
  { transporter_id: 'A3', name: 'No Phone Person', personal_phone_number: '', _st: 'DII4' },
  { transporter_id: 'A4', name: 'Bad Number', personal_phone_number: '12345' },
  { transporter_id: 'A5', first_name: 'Split', last_name: 'Name', personal_phone_number: '5745550115' }   // first/last fields
];
fs.writeFileSync(ROWS, JSON.stringify(rows));
const FILE = path.join(PRIV, 'personal-phones-2026-12-14.json');
let r = run();
check('reads the Associates list: exit 0, counts only in the output', r.code === 0 && /PHONES READ: 5 associate rows, 5 with a name, 3 with a usable personal phone/.test(r.out), r.out);
check('output has no names and no phone numbers', !/Bravo|Echo|Split|574|555/.test(r.out));
const f = JSON.parse(fs.readFileSync(FILE, 'utf8'));
check('private file: 0600 in a 0700 folder, E.164 numbers, names kept for matching', (fs.statSync(FILE).mode & 0o777) === 0o600 && (fs.statSync(PRIV).mode & 0o777) === 0o700 && f.associates.length === 3 && f.associates.every(a => /^\+1[2-9]\d{9}$/.test(a.phone)) && f.associates.some(a => a.name === 'Split Name'));
check('the lock was taken and released around the read (own lock)', /acquire --job dvic-associates/.test(fs.readFileSync(LOG, 'utf8')) && /release --job dvic-associates/.test(fs.readFileSync(LOG, 'utf8')));
fs.writeFileSync(LOG, '');
r = run(); check('second run the same day: "PHONES OK", no browser, no lock', r.code === 0 && /PHONES OK/.test(r.out) && fs.readFileSync(LOG, 'utf8') === '');
r = run(['--force', '--lock-held']); check('--force re-reads; --lock-held does not touch the lock (the DVIC check holds it)', r.code === 0 && /PHONES READ/.test(r.out) && fs.readFileSync(LOG, 'utf8') === '');
fs.unlinkSync(FILE); fs.rmSync(path.join(PRIV, 'associates-attempt-2026-12-14.json'), { force: true });
r = run([], { MOCK_SIGNIN: '1' }); check('Cortex signed out: exit 5, no file, lock released', r.code === 5 && /SIGNIN NEEDED/.test(r.out) && !fs.existsSync(FILE) && /release/.test(fs.readFileSync(LOG, 'utf8')));
r = run(); check('a retry within 8 minutes of the last attempt waits (exit 6)', r.code === 6 && /RETRY LATER/.test(r.out) && !fs.existsSync(FILE), r.out);
NOW += 9 * 60000;
fs.writeFileSync(ROWS, JSON.stringify([{ transporter_id: 'B1', personal_phone_number: '5745550111', status_text: 'x' }]));
r = run(); check('rows without a name field: exit 3, no file, field NAMES (not values) reported for diagnosis', r.code === 3 && !fs.existsSync(FILE) && /no name field was found.*transporter_id,personal_phone_number/.test(r.out) && !/5745550111/.test(r.out), r.out);
NOW += 9 * 60000; fs.writeFileSync(ROWS, JSON.stringify(rows));
r = run(); check('recovers on the next try', r.code === 0 && fs.existsSync(FILE));
// the sniffer itself leaves no trace after cleanup
const vm = require('vm'); const ctx = vm.createContext({}); ctx.window = ctx; ctx.fetch = async () => ({}); ctx.XMLHttpRequest = function () {}; ctx.XMLHttpRequest.prototype.open = function () {};
vm.runInContext(fs.readFileSync(path.join(__dirname, '..', 'pipeline', 'associates-sniffer.js'), 'utf8'), ctx); vm.runInContext('window.__dvAssocCleanup()', ctx);
check('in-page cleanup removes the sniffer state', vm.runInContext('typeof window.__dvA === "undefined" && typeof window.__dvAssoc === "undefined"', ctx));
// ---- Dec 14 2026 fix: the Associates page requests ONE station only (DII5) whatever its URL says; the script must read every station itself
const many = [
  { transporter_id: 'E1', name: 'Fake Five One', personal_phone_number: '5745550201', status: 'ACTIVE', _st: 'DII5' },
  { transporter_id: 'E2', name: 'Fake Five Two', personal_phone_number: '5745550202', status: 'ACTIVE', _st: 'DII5' },
  { transporter_id: 'E3', name: 'Fake Five Three', personal_phone_number: '5745550203', status: 'INACTIVE', _st: 'DII5' },
  { transporter_id: 'F1', name: 'Fake Four One', personal_phone_number: '5745550301', status: 'ACTIVE', _st: 'DII4' },
  { transporter_id: 'F2', name: 'Fake Four Two', personal_phone_number: '5745550302', status: 'ACTIVE', _st: 'DII4' },
  { transporter_id: 'F3', name: 'Fake Four NoPhone', personal_phone_number: '', status: 'ACTIVE', _st: 'DII4' }
];
NOW += 9 * 60000; fs.writeFileSync(ROWS, JSON.stringify(many));
r = run(['--force'], { MOCK_PAGE_STATION: 'DII5' });
let g = JSON.parse(fs.readFileSync(FILE, 'utf8'));
check('page request holds only DII5 (the Dec 14 bug): the script still reads DII4 too, 5 usable phones, COMPLETE', r.code === 0 && g.associates.length === 5 && g.associates.some(a => a.tid === 'F1') && g.associates.some(a => a.tid === 'E1') && g.complete === true && /COMPLETE/.test(r.out), r.out);
check('per-station counts: DII4 3 associates / 2 with a phone, DII5 3 / 3; each associate tagged with its station', g.stations.DII4.associates === 3 && g.stations.DII4.withPhone === 2 && g.stations.DII5.associates === 3 && g.stations.DII5.withPhone === 3 && g.associates.filter(a => a.station === 'DII4').length === 2 && /DII4 3 associates \/ 2 with a phone, DII5 3 associates \/ 3 with a phone/.test(r.out), r.out + JSON.stringify(g.stations));
check('that output still has no names and no phone numbers, and the Pace Check stash is skipped in tests', !/Fake|574|555/.test(r.out) && !/PACE-CHECK/.test(r.out));
check('a complete file is skipped the same day ("PHONES OK")', /PHONES OK/.test(run().out));
NOW += 9 * 60000;
r = run(['--force'], { MOCK_PAGE_STATION: 'DII5', MOCK_FAIL_ST: 'DII4' });
g = JSON.parse(fs.readFileSync(FILE, 'utf8'));
check('DII4 read fails: file written but marked INCOMPLETE (names the station), exit 0', r.code === 0 && g.complete === false && /INCOMPLETE.*DII4/.test(r.out) && g.stations.DII4.associates === 0, r.out);
r = run(); check('an incomplete file is NOT trusted: no "PHONES OK"; the 8-minute backoff applies (exit 6)', r.code === 6 && !/PHONES OK/.test(r.out), r.out);
NOW += 9 * 60000; r = run({}.x, { MOCK_PAGE_STATION: 'DII5' });
g = JSON.parse(fs.readFileSync(FILE, 'utf8'));
check('next try after the backoff re-reads and completes the list', r.code === 0 && g.complete === true && g.stations.DII4.associates === 3, r.out);
const oldFile = JSON.parse(fs.readFileSync(FILE, 'utf8')); delete oldFile.complete; delete oldFile.stations; fs.writeFileSync(FILE, JSON.stringify(oldFile), { mode: 0o600 });
NOW += 9 * 60000; r = run(); check('a file from before the fix (no "complete" flag) is re-read, not trusted', r.code === 0 && /PHONES READ/.test(r.out) && JSON.parse(fs.readFileSync(FILE, 'utf8')).complete === true, r.out);
fs.rmSync(tmp, { recursive: true, force: true });
const fails = results.filter(x => !x.ok).length; console.log('\n' + (results.length - fails) + '/' + results.length + ' passed'); fs.writeFileSync(path.join(__dirname, 'associates-results.json'), JSON.stringify(results, null, 1)); process.exit(fails ? 1 : 0);
