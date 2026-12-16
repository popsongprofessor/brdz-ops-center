// Tests the Asana send path with mocked Apps Script services. Nothing is sent to Asana.
const fs = require('fs');
const m = { exports: {} }; new Function('module', fs.readFileSync('../apps-script.gs', 'utf8'))(m);
const G = m.exports;
let pass = 0, fail = 0;
function check(name, cond, extra) { (cond ? pass++ : fail++); console.log((cond ? 'PASS ' : 'FAIL ') + name + (cond || !extra ? '' : '  → ' + JSON.stringify(extra))); }

// Real section list of "Cliff's Tasks for People" (read via Asana connector 12/7/2026)
// Real section list of "Cliff's Tasks for People" (read via Asana connector 12/7/2026, 11:20 PM ET)
const SECTIONS = [
  { gid: '1220749872866862', name: 'Orlando' }, { gid: '1220749872866864', name: 'Sam' }, { gid: '1220749872866865', name: 'Kate' },
  { gid: '1220749758377066', name: 'Jared' }, { gid: '1221265387769592', name: 'Drew' }, { gid: '1221265387769596', name: 'Gerardo' },
  { gid: '1220749872866866', name: 'Dispatch' }, { gid: '1221265387769595', name: 'Clifford' }
];
console.log('Project gid in config:', G.DT_ASANA_PROJECT_DEFAULT, '| section config:', JSON.stringify(G.DT_OWNER_SECTIONS));
for (const o of ['Cliff', 'Gerardo', 'Orlando', 'Sam', 'Drew']) {
  const r = G.dtResolveSection_(o, G.DT_OWNER_SECTIONS[o], SECTIONS);
  console.log('  ' + o.padEnd(8) + '→ ' + (r.name || '(project default section)') + ' ' + (r.gid || '') + '  [' + r.how + ']');
}
// Stale gid → name fallback
const stale = G.dtResolveSection_('Sam', '999', SECTIONS);
check('stale configured section gid falls back to name match', stale.gid === '1220749872866864' && /name match/.test(stale.how), stale);
// Renamed section but same gid
const renamed = G.dtResolveSection_('Drew', G.DT_OWNER_SECTIONS.Drew, SECTIONS.map(s => s.name === 'Drew' ? { gid: s.gid, name: 'Drew M.' } : s));
check('renamed section still found by gid', renamed.gid === '1221265387769592' && renamed.how === 'configured gid', renamed);
check('Cliff → "Clifford" section by configured gid', G.DT_OWNER_SECTIONS.Cliff === '1221265387769595' && G.dtResolveSection_('Cliff', G.DT_OWNER_SECTIONS.Cliff, SECTIONS).gid === '1221265387769595');
const cliffName = G.dtResolveSection_('Cliff', '', SECTIONS);
check('"Clifford" section picked up by name if config were blank', cliffName.gid === '1221265387769595', cliffName);
check('Gerardo → "Gerardo" section by configured gid', G.DT_OWNER_SECTIONS.Gerardo === '1221265387769596' && G.dtResolveSection_('Gerardo', G.DT_OWNER_SECTIONS.Gerardo, SECTIONS).gid === '1221265387769596');
check('Gerardo user gid is 1218030978408274', G.DT_OWNERS.Gerardo === '1218030978408274');
// Partial-word safety: "Dispatch" must not match "Sam" etc.
check('"Dispatch" section not matched to any owner', !['Cliff','Gerardo','Orlando','Sam','Drew'].some(o => G.dtResolveSection_(o, '', SECTIONS.filter(s => s.name === 'Dispatch')).gid));

// ---- end-to-end send with mocked services ----
const calls = []; const log = [];
global.PropertiesService = { getScriptProperties: () => ({ getProperty: k => ({ ASANA_PAT: 'test-pat' })[k] || null }) };
global.LockService = { getScriptLock: () => ({ waitLock() {}, releaseLock() {} }) };
global.ContentService = { MimeType: { JSON: 'json' }, createTextOutput: s => ({ text: s, setMimeType() { return this; } }) };
global.UrlFetchApp = { fetch: (url, o) => {
  calls.push({ url, method: (o.method || 'get'), body: o.payload ? JSON.parse(o.payload).data : null });
  if (/\/sections/.test(url)) return { getResponseCode: () => 200, getContentText: () => JSON.stringify({ data: SECTIONS }) };
  return { getResponseCode: () => 201, getContentText: () => JSON.stringify({ data: { gid: 'T' + calls.length, permalink_url: 'https://app.asana.com/task/T' + calls.length } }) };
} };
global.SpreadsheetApp = { openById: () => ({
  getSheetByName: () => ({ appendRow: r => log.push(r), getDataRange: () => ({ getValues: () => [['When','Key']].concat(log) }) }),
  insertSheet: () => ({ appendRow() {} }) }) };

const rows = ['Sam', 'Orlando', 'Drew', 'Cliff', 'Gerardo'].map((o, i) => ({ driverId: 'EX' + i, driver: 'Example ' + i, station: i % 2 ? 'DII4' : 'DII5', actions: ['Coach'], owner: o, windowStart: '2026-10-18', summary: 'Summary' }));
rows.push({ driverId: 'EX9', driver: 'Example 9', station: 'DII5', actions: [], owner: 'Sam' });
rows.push({ driverId: 'EX10', driver: 'Example 10', station: 'DII4', actions: ['Downgrade', 'Required Improvement Plan'], owner: 'Orlando', windowStart: '2026-10-18', summary: 'Summary' });
rows.push({ driverId: 'EX11', driver: 'Example 11', station: 'DII4', actions: ['Coach'], owner: 'Gerardo', windowStart: '2026-10-18' });
const out = JSON.parse(G.driverToolAsanaPost_({ type: 'driversAsana', by: 'test', rows }).text);
const posts = calls.filter(c => c.method === 'post');
console.log('Section-list GETs:', calls.filter(c => c.method === 'get').map(c => c.url.replace('https://app.asana.com/api/1.0', '')).join(', '));
posts.forEach((p, i) => console.log('  POST', p.body.name, '→ memberships', JSON.stringify(p.body.memberships), 'assignee', p.body.assignee || '(none)'));
check('one sections read per send', calls.filter(c => c.method === 'get').length === 1);
check('7 tasks created (no-action row rejected; both Gerardo rows accepted)', posts.length === 7);
check('all tasks target project 1220749872866861', posts.every(p => p.body.memberships[0].project === '1220749872866861'));
const sec = o => { const p = posts.find(p => p.body.assignee === o || (!p.body.assignee && p.body.notes.startsWith('Owner: ' + o))); return p && p.body.memberships[0].section; };
check('Sam → Sam section', sec('1212728090380941') === '1220749872866864');
check('Orlando → Orlando section', sec('1212728082985577') === '1220749872866862');
check('Drew → Drew section', sec('1219519802449444') === '1221265387769592');
const cliff = posts.find(p => p.body.assignee === '1212728078212696');
check('Cliff → Clifford section, assigned to Cliff', cliff && cliff.body.memberships[0].section === '1221265387769595');
check('row with no action rejected', out.results.find(r => r.driverId === 'EX9').ok === false);
const ger = posts.find(p => p.body.assignee === '1218030978408274');
check('Gerardo row accepted → Gerardo section, assigned to Gerardo', out.results[6].ok === true && ger && ger.body.memberships[0].section === '1221265387769596');
const multi = posts.find(p => p.body.name.indexOf('Example 10') > -1);
check('one task lists both actions in title', multi && multi.body.name === 'Required Improvement Plan + Downgrade: Example 10 (DII4)', multi && multi.body.name);
check('log rows include section', log.length === 7 && log[0][8] === 'Sam', log[0]);
// second send of same rows → skipped
const out2 = JSON.parse(G.driverToolAsanaPost_({ type: 'driversAsana', rows: rows.slice(0, 4).concat([rows[5]]) }).text);
check("re-send is de-duplicated", out2.results.filter(r => r.ok).every(r => r.skipped), out2);
console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
