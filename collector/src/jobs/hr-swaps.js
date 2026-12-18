'use strict';
// HR Job A, shift swap collector (Grok/Emeth: tools/hr-tools/ROBOT.md "Job A"). Daily 4:00 PM ET and when someone presses
// "Check Discord for new swaps" on the Shift Swaps page. Always both stations.
//   1. read the swap queue from the HR web app   2. read 7 days of #shift-swaps (BRDZ Robot bot)
//   3. Claude finds the matched swaps (hr/swap-match.js)   4. Cortex rosters -> Grok's evaluateSwap rules
//   5. robotUpsert new / pending items, mark Handled in channel / Withdrawn / Expired   6. reportSwapScan   7. text Sam if new
// Nothing in Cortex is changed here. With HR_DRY_RUN=1 every write is kept on disk instead of sent.
const { STATIONS, env } = require('../config');
const { parts } = require('../time');
const R = require('../hr/rules');
const { ALL_SWAP } = require('../hr/api');
const { fetchRoster, schedulesFrom } = require('../hr/roster');
const { matchSwaps } = require('../hr/swap-match');
const { messageLink } = require('../discord');
const { hrContext } = require('../hr/context');
const ORDER = ['DII4', 'DII5'];

function shiftText(day) { return day && day.shift ? [day.shift.name, day.shift.start, day.shift.hours != null ? day.shift.hours + 'h' : ''].filter(Boolean).join(' ') : ''; }
const short = s => String(s || '').replace(/\s+/g, ' ').slice(0, 300);

// One match -> one SwapQueue row (same fields Emeth wrote).
function buildRow(st, m, schedules, announcements) {
  const item = { type: m.type, giver: m.giver || m.request.nick, receiver: m.receiver || m.accept.nick, swapDate: m.swapDate, tradeDate: m.tradeDate || '' };
  const ann = announcements.find(a => (a.dates || []).some(d => d === m.swapDate || d === m.tradeDate));
  if (ann) item.announcement = 'Manager announcement: ' + short(ann.text);
  const row = { 'Item ID': R.swapId(st, item), Station: st, Type: item.type, 'Swap Date': item.swapDate, 'Trade Date': item.tradeDate,
    Giver: item.giver, Receiver: item.receiver, Shift: shiftText((schedules[item.giver] || {})[item.swapDate]),
    Request: `${m.request.nick}: ${short(m.request.content)} / ${m.accept.nick}: ${short(m.accept.content)}`,
    'Discord Link': messageLink(st, m.request.id), 'Requested At': m.request.at.slice(0, 19), 'Accepted At': m.accept.at.slice(0, 19),
    giverDiscordId: (m.giver ? m.request.authorId : '') || '', receiverDiscordId: (m.receiver ? m.accept.authorId : '') || '' };
  if (m.unclear) return { ...row, checks: [], 'Hard Stop': false, Recommendation: 'UNCLEAR', Reasons: m.unclear };
  const r = R.evaluateSwap(item, schedules);
  return { ...row, checks: r.checks, 'Hard Stop': !!r.hardStop, Recommendation: r.recommendation + (r.manual ? ' (needs manual work-block change)' : ''),
    Reasons: (r.reasons || []).join('; '), weekStrip: R.weekStrips(item, schedules, r) };
}

async function run({ browser, log, dataDir, trigger, now = Date.now(), ctx, match = matchSwaps }) {
  const { hr, discord, textHr, dryRun } = ctx || hrContext({ dataDir, log });
  const today = parts(now, STATIONS.DII5.tz).date;
  const report = { newCount: 0, pendingCount: 0, stations: [], summary: '', error: '' }, notes = [], errors = [];
  let q;
  try { q = await hr.list('swaps', ALL_SWAP); }
  catch (e) { log('hr-swaps: cannot read the swap queue: ' + e.message); return { error: e.message }; }
  const byId = Object.fromEntries((q.items || []).map(i => [i['Item ID'], i])), known = new Set(q.ids || Object.keys(byId));
  const rows = [], marks = [];
  for (const st of ORDER) {
    try {
      const stToday = parts(now, STATIONS[st].tz).date;
      const msgs = await discord.messagesSince(st, now - 7 * 86400000);
      // roster window: 2 weeks back (call-out week, rolling 7 days) to 5 weeks ahead
      let from = R.addDays(R.weekStart(stToday), -14), to = R.addDays(R.weekStart(stToday), 34);
      let ros = await fetchRoster(browser, st, from, to);
      if (ros.signIn) throw new Error('Cortex sign-in needed');
      const roster = Object.values(ros.people).map(p => p.name).filter(Boolean).sort();
      const found = await match({ station: st, today: stToday, tz: STATIONS[st].tz, roster: [...new Set(roster)], messages: msgs });
      const open = found.matches.filter(m => m.status === 'open');
      const far = open.flatMap(m => [m.swapDate, m.tradeDate]).filter(Boolean).sort().pop();
      if (far && R.addDays(far, 13) > to) {   // a swap further out: widen the roster read
        to = R.addDays(R.weekStart(far), 20); ros = await fetchRoster(browser, st, from, to);
        if (ros.signIn) throw new Error('Cortex sign-in needed');
      }
      const schedules = schedulesFrom(ros.people);
      let added = 0;
      for (const m of found.matches) {
        const row = buildRow(st, m, schedules, found.announcements), id = row['Item ID'], cur = byId[id];
        if (m.status !== 'open') {
          if (cur && cur.Status === 'Pending Sam') marks.push({ id, status: m.status === 'withdrawn' ? 'Withdrawn' : 'Handled in channel' });
          continue;
        }
        if (cur && cur.Status !== 'Pending Sam') continue;          // already decided: never touched again
        if (!known.has(id)) { added++; notes.push(`${st} ${row.Type} ${R.label(row['Swap Date'])}`); }
        rows.push(row);
      }
      report.stations.push(st); report.newCount += added;
      log(`hr-swaps ${st}: ${msgs.length} messages, ${found.matches.length} matches (${open.length} open), ${added} new`);
    } catch (e) { errors.push(`${st}: ${e.message}`); log(`hr-swaps ${st}: ${e.message}`); }
  }
  if (rows.length) { const r = await hr.upsert('swaps', rows); log(`hr-swaps: upsert ${rows.length} row(s)` + (r.dryRun ? ' (dry run)' : `: added ${r.added}, updated ${r.updated}`)); }
  for (const i of q.items || []) if (i.Status === 'Pending Sam' && i['Swap Date'] && i['Swap Date'] < today) marks.push({ id: i['Item ID'], status: 'Expired' });
  for (const m of marks) { try { await hr.mark('swaps', m.id, { status: m.status }); } catch (e) { log(`hr-swaps: mark ${m.status} failed: ${e.message}`); } }
  const stillPending = new Set((q.items || []).filter(i => i.Status === 'Pending Sam').map(i => i['Item ID']));
  rows.forEach(r => stillPending.add(r['Item ID'])); marks.forEach(m => stillPending.delete(m.id));
  report.pendingCount = stillPending.size;
  report.summary = ORDER.map(st => `${st}: ${notes.filter(n => n.startsWith(st)).length} new`).join(' · ') + (notes.length ? ` (${notes.map(n => n.slice(5)).join(', ')})` : '');
  if (errors.length) report.error = errors.join('; ').slice(0, 400);
  await hr.call('reportSwapScan', { completedAt: new Date(now).toISOString().slice(0, 19), ...report });
  if (report.newCount > 0) {
    const per = ORDER.map(st => `${st}: ${notes.filter(n => n.startsWith(st)).length}`).join(' · ');
    const text = `BRDZ Robot: ${report.newCount} shift swap(s) waiting for your decision (${per}). Review in the Ops Center → Human Resources → Shift Swaps.`;
    try { await textHr(env('HR_SAM_PHONE'), text); } catch (e) { log('hr-swaps: text to Sam failed: ' + e.message); }
  }
  log(`hr-swaps: done (${trigger || 'auto'}${dryRun ? ', HR dry run' : ''}): ${report.summary}${report.error ? ' ERROR ' + report.error : ''}`);
  return report;
}
module.exports = { run, buildRow };
