'use strict';
// HR Job D, write-up executor (Grok/Emeth: tools/hr-tools/ROBOT.md "Job D"). Tue & Fri 12:05 AM ET (the Mon/Thu night batch).
//   1. Approved write-ups: re-check 9mo; already there -> Skipped (already in 9mo); driver not matched -> Needs Cliff;
//      else create the discipline (Attendance, Final Violation / Final Level, Coached By Samantha Hill, Emeth's description,
//      prior coaching of the last 6 months, policy line) and send it ("Send, Request Signature"), verify, mark Issued.
//      HR_9MO_SEND=0 saves drafts only (Sam sends them in 9mo herself).
//   2. Queued reminder texts from the Unsigned tab (also sent within minutes by the poll; see sendQueuedTexts).
//   3. Dismissals: delete exactly one matching Awaiting-Signature record per dismissed card, verify, mark Deleted / Failed.
const { STATIONS, env } = require('../config');
const { parts } = require('../time');
const R = require('../hr/rules');
const { hrContext } = require('../hr/context');
const { NineMo, matchPerson } = require('../hr/ninemo');
const COACH = 'Samantha Hill';
const VIOL = {
  'Early Call-out': { level: '1-Point Infraction', what: 'Called out early for the scheduled shift on', policy: 'BRDZ Attendance Policy – Call-out (call out in advance of scheduled shift)' },
  'Late Call-out': { level: '2-Point Infraction', what: 'Called out late for the scheduled shift on', policy: 'BRDZ Attendance Policy – Late call-out (insufficient notice before scheduled shift)' },
  'No-Call-No-Show': { level: '2-Point Infraction', what: 'No call, no show for the scheduled shift on', policy: 'BRDZ Attendance Policy – No call/no show' },
  'Walked off Job': { level: '2-Point Infraction', what: 'Left the route unfinished (route abandonment) on', policy: 'BRDZ Attendance Policy – Route abandonment (leaving route/shift before completion)' }
};
const longDate = d => new Date(d + 'T12:00:00Z').toLocaleDateString('en-US', { weekday: 'long', year: 'numeric', month: 'long', day: 'numeric', timeZone: 'UTC' });
const mdy = d => { const [y, m, dd] = String(d).split('-'); return `${+m}/${+dd}/${y.slice(2)}`; };
const etStamp = now => { const p = parts(now, STATIONS.DII5.tz); return `${p.date} ${((p.h + 11) % 12) + 1}:${String(p.mi).padStart(2, '0')} ${p.h < 12 ? 'AM' : 'PM'} ET`; };

function buildDiscipline({ item, person, priorRows, sub, coachId, signature }) {
  const v = item['Final Violation'] || item['9mo Violation'], V = VIOL[v];
  const level = item['Final Level'] || item['9mo Level'] || (V && V.level) || '';
  const prior = priorRows.slice().sort((a, b) => String(b.incidentDate).localeCompare(String(a.incidentDate)))
    .map(r => `${mdy(r.incidentDate)} — ${(r.disciplineSubAreas || []).join(', ') || (r.disciplineAreas || []).join(', ')}${r.disciplineType ? ' (' + r.disciplineType + ')' : ''}`);
  return {
    driverId: person.id, driverName: person.name, incidentDate: item['Incident Date'],
    disciplineAreas: ['Attendance'], disciplineSubAreas: [v], disciplineType: level,
    statementOfProblem: `${V.what} ${longDate(item['Incident Date'])} (${item.Station}).`,
    priorCoaching: prior.length ? prior.join('\n') : 'None in the last 6 months',
    policiesViolated: V.policy,
    impact: (sub && sub.impact) || '', correctiveActionPlan: (sub && sub.correctiveActionPlan) || '',
    consequencesForFurtherInfractions: (sub && sub.consequencesForFurtherInfractions) || '',
    attachments: [], internalAttachments: [], links: [], ccUserIds: [], shiftsSuspended: null, returnToWorkDate: null,
    deliveryMethod: 'send', coachedById: coachId, coachedBy: null, supervisorSignature: signature
  };
}

async function issueApproved({ n, hr, log, now, send }) {
  const out = { issued: 0, skipped: 0, needsCliff: 0, failed: 0 };
  const items = (await hr.list('writeups', ['Approved'])).items || [];
  if (!items.length) return out;
  const [people, users, areas, signature] = await Promise.all([n.people(), n.users(), n.areas(), n.signature()]);
  const coach = (users || []).filter(u => u.active !== false && `${u.firstName || ''} ${u.lastName || ''}`.trim() === COACH);
  if (coach.length !== 1) { log(`hr-writeups-exec: "${COACH}" not found once in 9mo Coached By; nothing issued`); return { ...out, error: 'coach missing' }; }
  if (!signature) { log('hr-writeups-exec: no saved supervisor signature on the 9mo login; nothing issued'); return { ...out, error: 'no signature' }; }
  const att = (areas || []).find(a => a.name === 'Attendance') || { subAreas: [] };
  const attendance = await n.disciplines({ area: 'Attendance' });
  for (const it of items) {
    const id = it['Log ID'], v = it['Final Violation'] || it['9mo Violation'];
    try {
      if (!VIOL[v]) { await hr.mark('writeups', id, { status: 'Needs Cliff', notes: `unknown violation "${v}"` }); out.needsCliff++; continue; }
      const p = matchPerson(people, { name: it.Driver, station: it.Station });
      if (!p) { await hr.mark('writeups', id, { status: 'Needs Cliff', notes: 'driver not matched in 9mo' }); out.needsCliff++; continue; }
      if (attendance.some(r => r.driverId === p.id && r.incidentDate === it['Incident Date'])) { await hr.mark('writeups', id, { status: 'Skipped (already in 9mo)' }); out.skipped++; continue; }
      const sixMo = R.addDays(it['Incident Date'], -183);
      const priorRows = ((await n.prior(p.id, it['Incident Date'])) || []).filter(r => r.incidentDate >= sixMo && r.incidentDate < it['Incident Date']);
      const body = buildDiscipline({ item: it, person: p, priorRows, sub: (att.subAreas || []).find(s => s.name === v), coachId: coach[0].id, signature });
      const draft = await n.createDraft(body);
      if (!draft || !draft.id) throw new Error('9mo returned no id for the new write-up');
      if (send) {
        await n.send(draft.id);
        const d = await n.detail(draft.id);
        if (!d || d.status !== 'sent') throw new Error(`sent, but 9mo shows status "${d && d.status}" (record ${draft.id})`);
      }
      await hr.mark('writeups', id, { status: 'Issued', issuedAt: etStamp(now), notes: send ? '' : 'Saved as a draft in 9mo; send it there' });
      out.issued++; log(`hr-writeups-exec: ${it.Station} write-up ${send ? 'sent' : 'drafted'} (${v})`);
    } catch (e) {
      if (e.message === '9MO_SIGNIN') throw e;
      out.failed++; log(`hr-writeups-exec: ${id} failed, left Approved: ${e.message}`);
    }
  }
  return out;
}

// Reminder texts a person queued on the Unsigned tab, from the Quo HR line to the driver's phone in 9mo. Never twice, never dismissed.
async function sendQueuedTexts({ n, hr, textHr, log, now }) {
  const q = ((await hr.call('robotListUnsigned', { textStatuses: ['Queued'] })).items || []).filter(i => !i.dismissed && i.textMessage);
  if (!q.length) return { texted: 0 };
  const people = await n.people(); let texted = 0;
  const rows = await n.disciplines({ status: 'sent' });
  for (const it of q) {
    const rec = rows.find(r => r.id === it.id), p = rec && people[rec.driverId];
    let to = String((p && p.phone) || '').replace(/[^\d+]/g, ''); if (/^\d{10}$/.test(to)) to = '+1' + to; else if (/^1\d{10}$/.test(to)) to = '+' + to;
    if (!/^\+1\d{10}$/.test(to)) { await hr.call('robotMarkWriteupText', { id: it.id, status: 'Error', error: 'no phone number for this driver in 9mo' }); continue; }
    try { const r = await textHr(to, it.textMessage); if (r && r.dryRun) continue;
      await hr.call('robotMarkWriteupText', { id: it.id, status: 'Sent', sentAt: new Date(now).toISOString().slice(0, 19) }); texted++; }
    catch (e) { await hr.call('robotMarkWriteupText', { id: it.id, status: 'Error', error: String(e.message).slice(0, 200) }); }
  }
  log(`hr-writeups: texted ${texted} of ${q.length} queued`);
  return { texted };
}

async function processDismissals({ n, hr, log, now }) {
  const items = (await hr.call('robotListDismissals', {})).items || [];
  const out = { deleted: 0, failed: 0 };
  if (!items.length) return out;
  const people = await n.people();
  for (const it of items) {
    const claim = await hr.call('robotMarkDismissal', { id: it.id, status: 'Processing' }).catch(e => ({ ok: false, error: e.message }));
    if (!claim.ok) continue;
    const fail = async note => { out.failed++; await hr.call('robotMarkDismissal', { id: it.id, status: 'Failed', note }); log(`hr-writeups-exec: dismissal failed: ${note}`); };
    try {
      const rows = await n.disciplines({ area: 'Attendance', status: 'sent' });
      let m = rows.filter(r => (it.id && r.id === it.id) || ((people[r.driverId] || {}).station === it.station && r.driverName === it.driver &&
        r.incidentDate === it.incidentDate && (r.disciplineSubAreas || []).includes(it.violation)));
      if (m.length > 1 && it.sentAt) m = m.filter(r => String(r.sentAt || '').slice(0, 16) === String(it.sentAt).slice(0, 16));
      if (!m.length) { await fail('No Awaiting Signature record matched in 9mo (maybe signed or already deleted)'); continue; }
      if (m.length > 1) { await fail(`${m.length} identical records in 9mo; not deleted`); continue; }
      const d = await n.detail(m[0].id);
      if (!d || d.status !== 'sent' || d.incidentDate !== it.incidentDate || !(d.disciplineSubAreas || []).includes(it.violation)) { await fail('9mo record changed before delete; not deleted'); continue; }
      const before = (await n.disciplines({ driverId: d.driverId })).map(r => r.id);
      await n.remove(d.id);
      const after = (await n.disciplines({ driverId: d.driverId })).map(r => r.id);
      if (after.includes(d.id)) { await fail('Delete sent but the record is still listed in 9mo'); continue; }
      if (before.filter(x => x !== d.id).some(x => !after.includes(x))) { await fail('Delete removed more than one record: check 9mo'); log('*** 9MO: MORE THAN ONE RECORD DISAPPEARED, STOPPING DISMISSALS ***'); break; }
      await hr.call('robotMarkDismissal', { id: it.id, status: 'Deleted', note: 'Deleted and verified gone', processedAt: new Date(now).toISOString().slice(0, 19) });
      out.deleted++;
    } catch (e) { if (e.message === '9MO_SIGNIN') { await fail('9mo login page'); throw e; } await fail(String(e.message).slice(0, 200)); }
  }
  return out;
}

async function run({ browser, log, dataDir, now = Date.now(), ctx, nineOpen = NineMo.open }) {
  const c = ctx || hrContext({ dataDir, log });
  const n = await nineOpen(browser);
  try {
    const a = await issueApproved({ n, hr: c.hr, log, now, send: env('HR_9MO_SEND', '1') !== '0' });
    const t = await sendQueuedTexts({ n, hr: c.hr, textHr: c.textHr, log, now });
    const d = await processDismissals({ n, hr: c.hr, log, now });
    log(`hr-writeups-exec: issued ${a.issued}, skipped ${a.skipped}, needs Cliff ${a.needsCliff}, failed ${a.failed}; texted ${t.texted}; deleted ${d.deleted}, dismissal failures ${d.failed}`);
    return { ...a, ...t, ...d };
  } catch (e) {
    log(e.message === '9MO_SIGNIN' ? '*** 9MO SIGN-IN NEEDED on the Mac mini collector Chrome ***' : 'hr-writeups-exec: ' + e.message);
    return { error: e.message };
  } finally { await n.close(); }
}
module.exports = { run, buildDiscipline, issueApproved, sendQueuedTexts, processDismissals, VIOL };

// Separate small job for the poll: send queued reminder texts within minutes of a person clicking "Send text".
module.exports.texts = async ({ browser, log, dataDir, now = Date.now(), ctx, nineOpen = NineMo.open }) => {
  const c = ctx || hrContext({ dataDir, log }); const n = await nineOpen(browser);
  try { return await sendQueuedTexts({ n, hr: c.hr, textHr: c.textHr, log, now }); }
  catch (e) { log('hr-writeup-texts: ' + e.message); return { error: e.message }; }
  finally { await n.close(); }
};
