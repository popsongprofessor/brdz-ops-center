// node test/backend.test.js  — runs Code.gs + Logic.gs against in-memory mocks.
const assert = require('assert'), fs = require('fs'), path = require('path');
const { load, csvParse } = require('./load-backend');
let pass = 0, fail = 0;
function t(name, fn) { try { fn(); pass++; console.log('  ok  ' + name); } catch (e) { fail++; console.log('  FAIL ' + name + '\n       ' + (e && e.stack || e).split('\n').slice(0, 3).join('\n       ')); } }

// Real checklist layout (local read-only extract) when present; otherwise a synthetic grid.
const EX = '/workspace/onboarding-sheet';
const real = fs.existsSync(EX + '/dii5_onb.csv');
function synthGrid(station, names) {
  const labels = [['', '', ''], ['', station + ' BIG RED LLC'], ['', 'INTERVIEWEE', '', ''], ['', 'FTE', '', ''], ['', 'OFFER DATE', '', ''], ['', 'INTERVIEWER', '', '']];
  const steps = ['Contact Made', 'Loaded into Portal', 'DT Scheduled', 'DT Passed', 'DT Updated in Cortex', 'BGC Started', 'BGC Passed', 'Offer Letters Signed', 'SSN Acquired', 'Logged into Email/Amazon Learn', 'PROGRESS BAR', 'TRAINING DATE', 'Onboarded to ADP', 'I-9 Section 2', 'I-9 Verified'];
  const g = labels.map(r => r.slice()).concat(steps.map(s => ['', '', s, '']));
  names.forEach((n, i) => {
    const c = 4 + i; g[2][c] = n; g[3][c] = '1'; g[4][c] = 'November ' + (20 + i) + ', 2026'; g[5][c] = 'C';
    steps.forEach((s, k) => { g[6 + k][c] = s === 'TRAINING DATE' ? (i === 0 ? 'December 14, 2026' : '') : s === 'PROGRESS BAR' ? '50%' : (k < 7 - i ? 'TRUE' : 'FALSE'); });
  });
  return g;
}
const checklist = real
  ? { DII5: csvParse(fs.readFileSync(EX + '/dii5_onb.csv', 'utf8')), DII4: csvParse(fs.readFileSync(EX + '/dii4_onb.csv', 'utf8')) }
  : { DII5: synthGrid('DII5', ['Alex Tester', 'Blair Sample', 'Casey Example']), DII4: synthGrid('DII4', ['Drew Mock', 'Emery Fake']) };

const g = load({ checklist });
const S = (b) => g.post(b);
let tok;

console.log('backend tests (' + (real ? 'real checklist layout' : 'synthetic checklist') + ')');
t('GET health', () => { const r = JSON.parse(g.doGet({}).getContent()); assert(r.ok && r.version); });
t('session actions need a token', () => { const r = S({ action: 'list' }); assert.equal(r.error, 'auth'); });
t('login needs a name', () => { assert(!S({ action: 'login', pin: '2468' }).ok); });
t('wrong PIN rejected', () => { assert.equal(S({ action: 'login', pin: '0000', who: 'Kate' }).error, 'Wrong PIN.'); });
t('login ok', () => { const r = S({ action: 'login', pin: '2468', who: 'Kate' }); assert(r.ok && r.token); tok = r.token; });
t('unknown action', () => { assert.equal(S({ action: 'nope', token: tok }).error, 'Unknown action'); });

t('seed from checklist (read-only) creates candidates with seeded dates', () => {
  g.obSeedFromChecklist();
  const r = S({ action: 'list', token: tok });
  assert(r.ok);
  assert(r.candidates.length > 0);
  const c = r.candidates.find(x => x.contact_made);
  assert(c.contact_made_at && c.contact_made_by === 'seed');
  assert(/^OB-DII[45]-\d{4}$/.test(c.id));
  if (real) { assert.equal(r.candidates.filter(x => x.station === 'DII5').length, 26); assert.equal(r.candidates.filter(x => x.station === 'DII4').length, 27); }
});
t('checklist book was never written', () => {
  const before = JSON.stringify(checklist);
  S({ action: 'checklistCompare', token: tok });
  assert.equal(JSON.stringify(g.books.CHECK.sheets['DII5 ONBOARDING'].data.map(r => r.map(v => v === undefined ? '' : v))).length > 0, true);
  // every cell in the mock checklist equals the source grid
  ['DII5', 'DII4'].forEach(st => checklist[st].forEach((row, i) => row.forEach((v, j) => assert.equal(g.books.CHECK.sheets[st + ' ONBOARDING'].data[i][j], v))));
  void before;
});
t('seeded data matches checklist → no step mismatches', () => {
  const r = S({ action: 'checklistCompare', token: tok });
  assert(r.ok); assert.equal(r.mismatches, 0); assert.equal(r.extra, 0);
});
t('station filter', () => {
  const r = S({ action: 'list', token: tok, station: 'DII4' });
  assert(r.candidates.every(c => c.station === 'DII4'));
});

let newId;
t('intake validates required fields and rejects SSNs', () => {
  assert(!S({ action: 'intake', token: tok, form: { station: 'DII5', firstName: 'Pat' } }).ok);
  const r = S({ action: 'intake', token: tok, form: { station: 'DII5', firstName: 'Pat', lastName: 'Example', phone: '574-555-0100', offerDate: '2026-11-20', notes: 'ssn 123-45-6789' } });
  assert(!r.ok && /SSN/.test(r.error));
});
t('intake creates a record and copy-ready Cortex fields', () => {
  const r = S({ action: 'intake', token: tok, form: { station: 'DII5', firstName: 'Pat', lastName: 'Example', suffix: '', phone: '(574) 555-0100', loginEmail: 'pat.example@example.com', preferredEmail: 'pat@example.com', programType: 'Standard Parcel', role: 'Delivery Associate', qualification: 'Standard Van', supervisorAlias: 'cstumme', contractType: 'DSP Associate', employmentType: 'Full-time', offerDate: '2026-11-20', contact_made: true } });
  assert(r.ok && r.created, JSON.stringify(r));
  newId = r.candidate.id;
  assert.equal(r.cortexFields.find(f => f[0] === 'Legal first name')[1], 'Pat');
  assert.equal(r.cortexFields.find(f => f[0] === 'Station')[1], 'DII5');
  assert(r.candidate.contact_made === true || r.candidate.contact_made === 'TRUE');
});
t('intake duplicate guard', () => {
  const r = S({ action: 'intake', token: tok, form: { station: 'DII5', firstName: 'Pat', lastName: 'Example', phone: '5745550100', offerDate: '2026-11-21' } });
  assert.equal(r.error, 'duplicate');
});
t('stall flags from offer date (thresholds from settings)', () => {
  const r = S({ action: 'get', token: tok, id: newId });
  const ids = r.candidate.flags.map(f => f.id);
  assert(ids.includes('no_bgc_passed') && ids.includes('no_training_date') && ids.includes('no_dt_scheduled'), ids.join(','));
  assert(!ids.includes('no_contact'));
});
t('editable thresholds: disable BGC rule', () => {
  const s = S({ action: 'settings', token: tok }).settings;
  s.stallRules.find(x => x.id === 'no_bgc_passed').days = 0;
  assert(S({ action: 'saveSettings', token: tok, settings: { stallRules: s.stallRules } }).ok);
  const ids = S({ action: 'get', token: tok, id: newId }).candidate.flags.map(f => f.id);
  assert(!ids.includes('no_bgc_passed'));
  s.stallRules.find(x => x.id === 'no_bgc_passed').days = 7;
  S({ action: 'saveSettings', token: tok, settings: { stallRules: s.stallRules } });
});
t('manual step update logs who/when', () => {
  const r = S({ action: 'updateStep', token: tok, id: newId, step: 'offer_signed', value: true });
  assert(r.ok); assert(r.candidate.offer_signed_by === 'Kate' && r.candidate.offer_signed_at);
  assert(r.events.some(e => e.action === 'step' && e.field === 'offer_signed' && e.by === 'Kate'));
});
t('ready for training needs DT + BGC + offer letter', () => {
  S({ action: 'updateStep', token: tok, id: newId, step: 'dt_passed', value: true });
  let c = S({ action: 'get', token: tok, id: newId }).candidate; assert(!c.ready);
  S({ action: 'updateStep', token: tok, id: newId, step: 'bgc_passed', value: true });   // allowed: Cortex hasn't seen this person yet
  c = S({ action: 'get', token: tok, id: newId }).candidate; assert(c.ready); assert(c.flags.some(f => f.id === 'ready_training'));
  assert.equal(c.lane, 'contact');   // not loaded into Cortex yet
  ['loaded_portal', 'dt_scheduled'].forEach(k => S({ action: 'updateStep', token: tok, id: newId, step: k, value: true }));
  // lane = first unfinished step in board order: offer is done, so the next lane is SSN, then Briefed, then Ready for training
  assert.equal(S({ action: 'get', token: tok, id: newId }).candidate.lane, 'ssn');
  S({ action: 'updateStep', token: tok, id: newId, step: 'ssn_acquired', value: true });
  assert.equal(S({ action: 'get', token: tok, id: newId }).candidate.lane, 'briefed');
  S({ action: 'updateStep', token: tok, id: newId, step: 'briefed_on_training', value: true });
  assert.equal(S({ action: 'get', token: tok, id: newId }).candidate.lane, 'training');   // "Ready for training" lane
});
t('training date clears ready flag and moves to Training', () => {
  const c = S({ action: 'updateStep', token: tok, id: newId, step: 'training_date', value: '2026-12-14' }).candidate;
  assert(!c.ready); assert.equal(c.status, 'Training'); assert.equal(c.lane, 'onboarding');
});

t('Cortex snapshot: sync token required', () => { assert.equal(S({ action: 'cortexSnapshot', station: 'DII5', associates: [] }).error, 'auth'); });
t('Cortex snapshot: Cortex wins for Cortex fields, manual fields untouched', () => {
  const before = S({ action: 'get', token: tok, id: newId }).candidate;
  const r = S({ action: 'cortexSnapshot', syncToken: 'sync-secret', station: 'DII5', takenAt: '2026-12-07T23:40:00',
    associates: [{ cortexId: 'A1', name: 'PAT EXAMPLE', status: 'Onboarding', step: 'Background check', bgc: 'In progress', dtConfirmed: false, idExpiry: '2025-01-01' },
                 { cortexId: 'Z9', name: 'Someone Notintool', status: 'Onboarding', step: 'Personal info', bgc: 'Not started' }] });
  assert(r.ok && r.matched >= 1 && r.unmatched === 1, JSON.stringify(r));
  const c = S({ action: 'get', token: tok, id: newId }).candidate;
  assert.equal(c.bgc_passed === true || c.bgc_passed === 'TRUE', false, 'Cortex BGC wins');
  assert.equal(c.cortexId, 'A1'); assert(c.cortexLocked);
  assert.equal(String(c.offer_signed), String(before.offer_signed), 'manual field untouched');
  assert.equal(c.training_date, '2026-12-14');
  assert(c.flags.some(f => f.id === 'id_expired'));
});
t('Cortex-owned step locked for specialists after sync', () => {
  const r = S({ action: 'updateStep', token: tok, id: newId, step: 'bgc_passed', value: true });
  assert(!r.ok && /Cortex owns/.test(r.error));
});
t('unmatched Cortex onboarding people listed, other seeded people flagged not-in-Cortex', () => {
  const l = S({ action: 'list', token: tok, station: 'DII5' });
  assert.equal(l.cortex.unmatched.length, 1);
  assert(l.candidates.filter(c => c.id !== newId).every(c => c.flags.some(f => f.id === 'not_in_cortex')));
});
t('create record from Cortex', () => {
  const r = S({ action: 'createFromCortex', token: tok, station: 'DII5', cortexId: 'Z9' });
  assert(r.ok && r.candidate.cortexId === 'Z9' && r.candidate.source === 'cortex');
  assert.equal(S({ action: 'list', token: tok, station: 'DII5' }).cortex.unmatched.length, 0);
});

let dtId;
t('drug test proposals: parse Quest + clinic emails, dedupe, propose match', () => {
  const items = []
    .concat(g.obParseDrugTestEmail_({ from: 'Quest Diagnostics <noreply@questdiagnostics.com>', subject: 'Alert : Result From Quest Diagnostics', date: '2026-12-01T23:17:18Z',
      body: 'There are new results available for viewing for user x<br/><br/>Negative Results (2)\r\n<br/>111 -- ******0000 -- PAT EXAMPLE -- BIG RED LOGISTICS LLC/BIG RED LOGISTICS LLC<br/>112 -- ******0001 -- UNKNOWN PERSON -- BIG RED LOGISTICS LLC<br/><br/>Other (1)<br/>******0002 -- Someone Else -- BIG RED LOGISTICS LLC<br/>' }))
    .concat(g.obParseDrugTestEmail_({ from: 'Elkhart Office <drugscreen@corporatecareclinic.com>', subject: 'Pat Example Drug Screen', date: '2026-12-07', body: 'Urine sent to lab for confirmation.' }))
    .concat(g.obParseDrugTestEmail_({ from: 'Billing <billing@corporatecareclinic.com>', subject: 'Invoice', body: '' }));
  assert.equal(items.length, 4, JSON.stringify(items));
  assert.equal(items[0].result, 'Negative'); assert.equal(items[2].result, 'Other (review)'); assert(/pending/i.test(items[3].result));
  items.forEach((x, i) => { x.emailId = 'm' + i; });
  const r = S({ action: 'drugTestProposals', syncToken: 'sync-secret', items });
  assert.equal(r.added, 4);
  assert.equal(S({ action: 'drugTestProposals', syncToken: 'sync-secret', items }).added, 0, 'dedupe');
  const l = S({ action: 'list', token: tok, station: 'DII5' });
  const p = l.drugTests.find(d => d.nameOnResult === 'PAT EXAMPLE');
  assert.equal(p.proposedCandidateId, newId); dtId = p.id;
});
t('confirming a negative result sets drug test passed (manual field) with the result date', () => {
  S({ action: 'updateStep', token: tok, id: newId, step: 'dt_passed', value: false });
  const r = S({ action: 'confirmDrugTest', token: tok, id: dtId });
  assert(r.ok && r.stepChanged);
  const c = S({ action: 'get', token: tok, id: newId }).candidate;
  assert(c.dt_passed === true || c.dt_passed === 'TRUE'); assert.equal(c.dt_passed_at, '2026-12-01');
  assert.equal(S({ action: 'confirmDrugTest', token: tok, id: dtId }).error, 'Already confirmed');
});
t('non-negative results never change steps', () => {
  const l = S({ action: 'drugTests', token: tok }).items; const o = l.find(d => d.result === 'Other (review)');
  const r = S({ action: 'confirmDrugTest', token: tok, id: o.id, candidateId: newId });
  assert(r.ok && !r.stepChanged);
});

t('nudge preview: step template, masked phone, not connected', () => {
  const r = S({ action: 'nudgePreview', token: tok, id: newId, step: 'adp_onboarded' });
  assert(r.ok && /ADP/.test(r.text) && r.text.startsWith('Hi Pat') && r.to === '***-***-0100' && r.connected === false);
});
t('nudge send blocked while texting is off; no HTTP call', () => {
  const r = S({ action: 'nudgeSend', token: tok, id: newId, step: 'adp_onboarded', confirmed: true });
  assert.equal(r.error, 'Texting not connected yet'); assert.equal(g.__fetches.length, 0);
});
t('nudge send hook (texting on): confirm required, Quo call, one per step per day', () => {
  Object.assign(g.__props, { QUO_API_KEY: 'test-key-not-real' });
  assert.equal(S({ action: 'nudgePreview', token: tok, id: newId, step: 'adp_onboarded' }).connected, true);
  assert.equal(S({ action: 'nudgeSend', token: tok, id: newId, step: 'adp_onboarded' }).error, 'Confirm before sending');
  const r = S({ action: 'nudgeSend', token: tok, id: newId, step: 'adp_onboarded', confirmed: true });
  assert(r.ok, JSON.stringify(r)); assert.equal(g.__fetches.length, 1);
  const body = JSON.parse(g.__fetches[0].o.payload); assert.deepEqual(body.to, ['+15745550100']); assert.equal(body.from, '+16163334085'); assert(/Hi Pat/.test(body.content));
  assert.equal(g.__fetches[0].url, 'https://api.openphone.com/v1/messages'); assert.equal(g.__fetches[0].o.headers.Authorization, 'test-key-not-real');
  assert(g.books.DATA.sheets.Nudges.data.some(r => r.includes('sent')), 'nudge logged');
  assert.equal(S({ action: 'nudgeSend', token: tok, id: newId, step: 'adp_onboarded', confirmed: true }).error, 'Already texted about this step today');
  g.__props.TEXTING_ENABLED = 'false';
  assert.equal(S({ action: 'nudgeSend', token: tok, id: newId, step: 'dt_scheduled', confirmed: true }).error, 'Texting not connected yet', 'kill switch');
  ['QUO_API_KEY', 'TEXTING_ENABLED'].forEach(k => delete g.__props[k]);
});

t('offboarding requires date, listed reason, Cortex/Drive checkbox', () => {
  assert(!S({ action: 'offboard', token: tok, form: { id: newId, reason: 'Changed Mind' } }).ok);
  assert(!S({ action: 'offboard', token: tok, form: { id: newId, finalDate: '2026-12-07', reason: 'Made up', removedFromCortexDrive: true } }).ok);
  assert(!S({ action: 'offboard', token: tok, form: { id: newId, finalDate: '2026-12-07', reason: 'Wait Time Too Long' } }).ok);
  const r = S({ action: 'offboard', token: tok, form: { id: newId, finalDate: '2026-12-07', reason: 'Wait Time Too Long', removedFromCortexDrive: true } });
  assert(r.ok && r.candidate.status === 'Offboarded' && r.candidate.offboardReason === 'Wait Time Too Long');
  assert(!S({ action: 'list', token: tok }).candidates.some(c => c.id === newId));
  assert(S({ action: 'list', token: tok, includeOffboarded: true }).candidates.some(c => c.id === newId));
});
t('checklist mismatch flags after a manual change (checklist still untouched)', () => {
  const l = S({ action: 'list', token: tok, station: 'DII4' }).candidates;
  const c = l.find(x => !x.contact_made || x.contact_made === 'FALSE') || l[0];
  S({ action: 'updateStep', token: tok, id: c.id, step: 'contact_made', value: !(c.contact_made === true || c.contact_made === 'TRUE') });
  S({ action: 'checklistCompare', token: tok });
  const c2 = S({ action: 'get', token: tok, id: c.id }).candidate;
  assert(c2.flags.some(f => f.type === 'checklist' && /Contact made/.test(f.label)), JSON.stringify(c2.flags));
});
t('Events tab records every write', () => {
  const ev = g.books.DATA.sheets.Events.data; assert(ev.length > 20);
  assert(ev.some(r => r[2] === 'offboard'));
  assert(!JSON.stringify(ev).includes('5550100'), 'full phone never logged');
});
t('PIN lockout after repeated failures', () => {
  for (let i = 0; i < 8; i++) S({ action: 'login', pin: '1', who: 'x' });
  assert.equal(S({ action: 'login', pin: '2468', who: 'Kate' }).error, 'locked');
});
t('name matching basics', () => {
  assert.equal(g.obNameScore_('PRESTON MAY RAGSDALE', 'Preston May-Ragsdale'), 1);
  assert(g.obNameScore_('Cedric Suggs JR', 'CEDRIC SUGGS') === 1);
  assert(g.obNameScore_('Finigan Walsh', 'Finn Walsh') < 0.95);
});

/* ================= v1.1.0: Pipeline-only, dark line, 4 Paperwork steps, Onboarding, drop-off ================= */
t('Pipeline structure: Cortex | Paperwork | Onboarding sections, Background check is the last Cortex lane', () => {
  const r = S({ action: 'list', token: tok, station: 'DII5' });
  assert.deepEqual(r.sections.map(s => s.key), ['cortex', 'paperwork', 'onboarding']);
  assert.deepEqual(r.groups.map(x => x.key), ['contact', 'drug', 'bgc', 'offer', 'ssn', 'briefed', 'training', 'onboarding']);
  const cortex = r.groups.filter(x => x.section === 'cortex');
  assert.equal(cortex[cortex.length - 1].label, 'Background check');
  // the lane right after Background check is the first Paperwork lane (that boundary is where the dark line is drawn)
  const i = r.groups.findIndex(x => x.key === 'bgc'); assert.equal(r.groups[i + 1].section, 'paperwork');
});
t('Paperwork has ONLY the 4 requested items, in order', () => {
  const r = S({ action: 'list', token: tok });
  const paper = r.groups.filter(x => x.section === 'paperwork').map(x => x.key);
  const steps = r.steps.filter(s => paper.indexOf(s.group) >= 0);
  assert.deepEqual(steps.map(s => s.label), ['Offer letter signed', 'Social Security number acquired', 'Briefed on training', 'Ready for training']);
  assert.deepEqual(steps.map(s => s.key), ['offer_signed', 'ssn_acquired', 'briefed_on_training', 'training_date']);
  // badge photo / email login are no longer Paperwork
  assert(!steps.some(s => s.key === 'badge_photo' || s.key === 'logged_in'));
});
t('last section is just called "Onboarding" (no more "Training & post-hire (ADP, I-9)")', () => {
  const r = S({ action: 'list', token: tok });
  assert.equal(r.sections[2].label, 'Onboarding'); assert.equal(r.groups[r.groups.length - 1].label, 'Onboarding');
  assert(!/post-hire|ADP|I-9/i.test(JSON.stringify(r.groups) + JSON.stringify(r.sections)));
});
t('manual Paperwork steps stay editable by specialists even after Cortex has seen the person', () => {
  const cl = S({ action: 'list', token: tok, station: 'DII5' }).candidates.find(x => x.cortexLocked);   // the person created from Cortex (Z9)
  assert(cl && cl.cortexLocked); const pid = cl.id;
  ['offer_signed', 'ssn_acquired', 'briefed_on_training'].forEach(k => {
    assert(S({ action: 'updateStep', token: tok, id: pid, step: k, value: false }).ok);
    const r = S({ action: 'updateStep', token: tok, id: pid, step: k, value: true });
    assert(r.ok && r.candidate[k] === true && r.candidate[k + '_by'] === 'Kate' && r.candidate[k + '_at'], k);
  });
});
t('removed tools: only Pipeline-relevant data is listed; seeded rows + data tabs intact', () => {
  assert(Object.keys(g.books.DATA.sheets).sort().join() === ['Candidates', 'Cortex Snapshot', 'Drug Tests', 'Events', 'Nudges', 'Settings'].sort().join());
  const head = g.books.DATA.sheets.Candidates.data[0];
  assert(head.includes('briefed_on_training') && head.includes('briefed_on_training_at') && head.includes('briefed_on_training_by'));
  ['id', 'station', 'status', 'phone', 'notes', 'offer_signed', 'ssn_acquired', 'training_date', 'adp_onboarded', 'i9_verified', 'badge_photo', 'logged_in'].forEach(k => assert(head.includes(k), k));
});

let doneId, bulkId, dii4Id;
t('drop-off rule: ticking the LAST Onboarding step removes the person from the list (record stays)', () => {
  const l = S({ action: 'list', token: tok, station: 'DII5' });
  const c0 = l.candidates.find(x => x.id !== newId && x.station === 'DII5' && x.lane !== 'offboarded'); doneId = c0.id;
  const before = l.candidates.length, hiddenBefore = l.hiddenComplete;
  const onb = l.steps.filter(s => s.group === 'onboarding' && (!s.stations || s.stations.indexOf('DII5') >= 0));
  assert(onb.length > 3);
  onb.forEach((s, i) => {
    const owner = s.owner; void owner;
    const r = S({ action: 'updateStep', token: tok, id: doneId, step: s.key, value: s.type === 'date' ? '2026-12-01' : true });
    assert(r.ok, s.key + ' ' + JSON.stringify(r));
    if (i < onb.length - 1) assert(!r.candidate.onboardingComplete && S({ action: 'list', token: tok, station: 'DII5' }).candidates.some(x => x.id === doneId), 'still listed after ' + s.key);
    else assert(r.candidate.onboardingComplete && r.candidate.lane === 'complete');
  });
  const l2 = S({ action: 'list', token: tok, station: 'DII5' });
  assert.equal(l2.candidates.length, before - 1); assert(!l2.candidates.some(x => x.id === doneId));
  assert.equal(l2.hiddenComplete, hiddenBefore + 1);
  assert(S({ action: 'list', token: tok, station: 'DII5', includeCompleted: true }).candidates.some(x => x.id === doneId), 'includeCompleted shows them');
  // NOT deleted: still in the sheet, still openable
  assert(g.books.DATA.sheets.Candidates.data.some(r => r.includes(doneId)), 'row still in the sheet');
  assert(S({ action: 'get', token: tok, id: doneId }).ok);
  assert(g.books.DATA.sheets.Events.data.some(r => r[2] === 'onboardingComplete' && r[3] === doneId), 'completion logged');
});
t('drop-off is reversible: un-ticking an Onboarding step puts the person back on the list', () => {
  const r = S({ action: 'updateStep', token: tok, id: doneId, step: 'orientation', value: false });
  assert(r.ok && !r.candidate.onboardingComplete);
  assert(S({ action: 'list', token: tok, station: 'DII5' }).candidates.some(x => x.id === doneId));
  S({ action: 'updateStep', token: tok, id: doneId, step: 'orientation', value: true });
  assert(!S({ action: 'list', token: tok, station: 'DII5' }).candidates.some(x => x.id === doneId));
});
t('badge photo only counts toward Onboarding at DII4 (DII5 can finish without it)', () => {
  const d5 = S({ action: 'get', token: tok, id: doneId }).candidate; assert(!d5.badge_photo || d5.badge_photo === 'FALSE'); assert(d5.onboardingComplete);
  const l4 = S({ action: 'list', token: tok, station: 'DII4' }); dii4Id = l4.candidates[0].id;
  const c4 = l4.candidates[0]; assert.equal(c4.onboarding.total, l4.steps.filter(s => s.group === 'onboarding').length, 'DII4 counts all Onboarding steps incl. badge photo');
  assert.equal(S({ action: 'get', token: tok, id: doneId }).candidate.onboarding.total, c4.onboarding.total - 1, 'DII5 does not need the DII4 badge photo');
});
t('completeOnboarding ticks every open Onboarding step (logged) and drops the person; offboarded people are refused', () => {
  const l = S({ action: 'list', token: tok, station: 'DII4' }); bulkId = dii4Id;
  const n = l.candidates.length;
  const r = S({ action: 'completeOnboarding', token: tok, id: bulkId });
  assert(r.ok && r.candidate.onboardingComplete && r.candidate.lane === 'complete', JSON.stringify(r.ok));
  assert(r.candidate.badge_photo === true || r.candidate.badge_photo === 'TRUE', 'DII4 badge photo ticked too');
  assert.equal(S({ action: 'list', token: tok, station: 'DII4' }).candidates.length, n - 1);
  assert(r.events.some(e => e.action === 'onboardingComplete'));
  assert(g.books.DATA.sheets.Candidates.data.some(row => row.includes(bulkId)));
  assert.equal(S({ action: 'completeOnboarding', token: tok, id: 'nope' }).error, 'Not found');
  assert.equal(S({ action: 'completeOnboarding', id: bulkId }).error, 'auth');
});
t('Ready for training logic is unchanged: DT passed + BGC passed + offer signed + no training date', () => {
  const c = { status: 'Onboarding', dt_passed: true, bgc_passed: true, offer_signed: true, training_date: '' };
  assert.equal(g.obReadyForTraining_(c), true);
  assert.equal(g.obReadyForTraining_(Object.assign({}, c, { offer_signed: false })), false);
  assert.equal(g.obReadyForTraining_(Object.assign({}, c, { training_date: '2026-12-14' })), false);
});
t('upgrade safety: a v1.0.0 Candidates sheet gets the new columns appended; every row and value is kept', () => {
  const dir = path.join(__dirname, '..', 'backup-v1.0.0-apps-script');
  if (!fs.existsSync(dir)) { console.log('       (skipped: no v1.0.0 backup folder)'); return; }
  const old = load({ checklist, dir }); old.obSeedFromChecklist();
  const tk = old.post({ action: 'login', pin: '2468', who: 'Old' }).token;
  const oldList = old.post({ action: 'list', token: tk }).candidates;
  assert(!old.books.DATA.sheets.Candidates.data[0].includes('briefed_on_training'));
  const up = load({ books: old.books });      // new code, same sheet
  const tk2 = up.post({ action: 'login', pin: '2468', who: 'New' }).token;
  const newList = up.post({ action: 'list', token: tk2, includeCompleted: true }).candidates;
  assert.equal(newList.length, oldList.length);
  assert(old.books.DATA.sheets.Candidates.data[0].includes('briefed_on_training'));
  oldList.forEach(o => { const n = newList.find(x => x.id === o.id); ['firstName', 'lastName', 'offerDate', 'offer_signed', 'ssn_acquired', 'training_date', 'adp_onboarded'].forEach(k => assert.equal(String(n[k]), String(o[k]), o.id + ' ' + k)); });
  assert.equal(up.post({ action: 'updateStep', token: tk2, id: newList[0].id, step: 'briefed_on_training', value: true }).ok, true);
});
console.log(`\n${pass} passed, ${fail} failed`);
fs.writeFileSync(path.join(__dirname, 'backend-results.txt'), `${pass} passed, ${fail} failed\n`);
process.exit(fail ? 1 : 0);
