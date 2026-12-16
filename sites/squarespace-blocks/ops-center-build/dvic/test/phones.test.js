// sender/phones.js resolve(): transporter id first, then name; wording of the "no phone" reasons. FAKE names / ids / numbers only; private folder = a temp dir.
const fs = require('fs'), os = require('os'), path = require('path');
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'dvic-phones-')); process.env.DVIC_PRIVATE = path.join(tmp, 'priv');
const P = require('../sender/phones.js');
const results = [];
function check(name, ok, extra) { results.push({ name, ok: !!ok }); console.log((ok ? 'PASS' : 'FAIL') + ' - ' + name + (ok || !extra ? '' : ' :: ' + extra)); }
const A = (tid, name, phone, status) => ({ tid, name, phone, status: status || 'ACTIVE' });
const file = { day: '2026-12-14', complete: true, associates: [A('T1', 'Emerson Rainey', '+15745550101'), A('T2', 'Michael Brown', '+15745550102'), A('T3', 'Michael Brown', '+15745550103', 'INACTIVE'), A('T4', 'Seth Hunt', '+15745550104'), A('T5', 'Legal Spelling Name', '+15745550105')] };
const last = r => r.last4;
let r = P.resolve(file, 'Emerson Rainey'); check('by name: unique name resolves', r.ok && last(r) === '0101');
r = P.resolve(file, 'Michael Brown', { ids: { byName: { 'michael brown': ['T2'] } } });
check('two associates share a name: the transporter id picks the right one (even the inactive one if that is the id)', r.ok && last(r) === '0102');
r = P.resolve(file, 'Michael Brown', { ids: { byName: { 'michael brown': ['T3'] } } }); check('...id of the other one resolves to that one', r.ok && last(r) === '0103');
r = P.resolve(file, 'Preferred Nickname', { ids: { byName: { 'preferred nickname': ['T5'] } } }); check('a name that is spelled differently in Associates resolves by id', r.ok && last(r) === '0105');
r = P.resolve(file, 'Preferred Nickname', { tid: 'T5' }); check('explicit tid option works too', r.ok && last(r) === '0105');
r = P.resolve(file, 'Seth Hunt', { ids: { byName: { 'seth hunt': ['T-NOT-IN-FILE'] } } }); check('id not in today\'s list: falls back to the name, which still resolves', r.ok && last(r) === '0104');
r = P.resolve(file, 'Michael Brown', { ids: { byName: { 'michael brown': ['T2', 'T3'] } } }); check('a name with two ids is ambiguous: the id is not used, the name rules apply (ACTIVE one wins)', r.ok && last(r) === '0102');
r = P.resolve(file, 'Nobody Here'); check('driver not in the list: ok false, notFound, reason says no phone on file in today\'s Associates list (not "not in Cortex")', !r.ok && r.notFound && /^No phone on file for this driver in today's Associates list/.test(r.why) && !/not found|in Cortex/i.test(r.why), r.why);
r = P.resolve(Object.assign({}, file, { complete: false }), 'Nobody Here'); check('list not complete: reason says the list may be incomplete', !r.ok && /list may be incomplete/.test(r.why) && !/not found|in Cortex/i.test(r.why), r.why);
const old = Object.assign({}, file); delete old.complete; r = P.resolve(old, 'Nobody Here'); check('a file without the complete flag counts as possibly incomplete', !r.ok && /list may be incomplete/.test(r.why));
r = P.resolve({ complete: true, associates: [A('T9', 'No Phone', '')] }, 'No Phone'); check('found but no usable phone: its own reason', !r.ok && /No usable personal phone/.test(r.why) && !r.notFound);
r = P.resolve({ complete: true, associates: [A('T9', 'Ops Number', '+16163334085')] }, 'Ops Number'); check('never the Operations number', !r.ok && /Operations number/.test(r.why));
fs.mkdirSync(process.env.DVIC_PRIVATE, { recursive: true, mode: 0o700 }); fs.writeFileSync(path.join(process.env.DVIC_PRIVATE, 'driver-ids-2026-12-14.json'), JSON.stringify({ day: '2026-12-14', byName: { 'emerson rainey': ['T1'] } }));
check('loadIds reads the private driver-ids file; tidFor is unique-or-empty', P.loadIds('2026-12-14') && P.tidFor(P.loadIds('2026-12-14'), 'Emerson Rainey') === 'T1' && P.tidFor(P.loadIds('2026-12-14'), 'Seth Hunt') === '' && P.loadIds('2026-12-13') === null);
fs.rmSync(tmp, { recursive: true, force: true });
const fails = results.filter(x => !x.ok).length; console.log('\n' + (results.length - fails) + '/' + results.length + ' passed'); process.exit(fails ? 1 : 0);
