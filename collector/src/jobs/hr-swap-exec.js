'use strict';
// HR Job B, swap executor (Grok/Emeth: tools/hr-tools/ROBOT.md "Job B"). Woken by the collector's poll whenever the swap
// queue has decided work: Approved with no Executed At, or Denied with no Discord Posted At.
//   Approved: re-read both drivers' Cortex roster, re-run the rules; hard block / giver work block -> Could not make;
//             already moved (manager did it) -> Done; else move the SHIFT in Cortex (hr/cortex-shifts.js), re-read, Done.
//   Denied:   no Cortex change.
//   Then one post per decided swap in that station's #shift-swaps as BRDZ Robot, tagging both drivers, and mark it posted.
// HR_CORTEX_WRITES=1 is needed before any Cortex change is made; otherwise Approved swaps are left Approved (logged).
const { STATIONS, env } = require('../config');
const { parts } = require('../time');
const R = require('../hr/rules');
const { fetchRoster, schedulesFrom } = require('../hr/roster');
const { hrContext } = require('../hr/context');

const mention = (id, name) => /^\d{5,25}$/.test(String(id || '')) ? `<@${id}>` : String(name || '');
const day = d => { const t = new Date(d + 'T12:00:00Z'); return ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'][t.getUTCDay()] + ' ' + (t.getUTCMonth() + 1) + '/' + t.getUTCDate(); };
const msgId = link => (String(link || '').match(/\/(\d{5,25})$/) || [])[1] || '';

// Emeth's post wording (ROBOT.md Job B step 4).
function postText(it, outcome) {
  const g = mention(it.giverDiscordId, it.Giver), r = mention(it.receiverDiscordId, it.Receiver), sd = day(it['Swap Date']);
  if (outcome === 'Done' && it.Type === 'Trade') return `Shift swap update: ${g} ${r} your trade is APPROVED — ${sd} / ${day(it['Trade Date'])}. Schedules are updated in Cortex. ~BRDZ Robot`;
  if (outcome === 'Done') return `Shift swap update: ${g} ${r} your swap is APPROVED — ${r} picks up ${g}'s ${sd} shift. Schedules are updated in Cortex. ~BRDZ Robot`;
  if (outcome === 'Denied') return `Shift swap update: ${g} ${r} your swap for ${sd} was NOT approved. Your schedules stay as they were. ~BRDZ Robot`;
  return `Shift swap update: ${g} ${r} your swap for ${sd} could not be made in Cortex, so your schedules stay as they were. Please check with dispatch. ~BRDZ Robot`;
}

const etNow = now => { const p = parts(now, STATIONS.DII5.tz); return `${p.date} ${((p.h + 11) % 12) + 1}:${String(p.mi).padStart(2, '0')} ${p.h < 12 ? 'AM' : 'PM'} ET`; };

async function run({ browser, log, dataDir, now = Date.now(), ctx, mover }) {
  const { hr, discord } = ctx || hrContext({ dataDir, log });
  const writes = env('HR_CORTEX_WRITES', '0') === '1';
  mover = mover || (writes ? require('../hr/cortex-shifts') : null);
  const todo = (await hr.list('swaps')).items || [];
  // Done / Could not make swaps whose Discord post failed in an earlier run (the default list leaves them out).
  const today = parts(now, STATIONS.DII5.tz).date, have = new Set(todo.map(i => i['Item ID']));
  try {
    for (const i of (await hr.list('swaps', ['Done', 'Could not make'])).items || [])
      if (!i['Discord Posted At'] && i['Swap Date'] >= R.addDays(today, -1) && !have.has(i['Item ID'])) todo.push(i);
  } catch (e) { log('hr-swap-exec: retry list: ' + e.message); }
  const out = { done: 0, couldNot: 0, denied: 0, posted: 0, waiting: 0 };
  for (const it of todo) {
    const st = it.Station, id = it['Item ID'];
    let outcome = it.Status === 'Denied' ? 'Denied' : (it['Executed At'] ? it.Status : null);
    if (!outcome && it.Status === 'Approved') {
      if (!mover) { out.waiting++; log(`hr-swap-exec: ${id} approved, waiting (HR_CORTEX_WRITES is off)`); continue; }
      const item = { type: it.Type, giver: it.Giver, receiver: it.Receiver, swapDate: it['Swap Date'], tradeDate: it['Trade Date'] || '' };
      try {
        const dates = [item.swapDate, item.tradeDate].filter(Boolean).sort();
        const from = R.addDays(R.weekStart(dates[0]), -14), to = R.addDays(R.weekStart(dates[dates.length - 1]), 20);
        const ros = await fetchRoster(browser, st, from, to);
        if (ros.signIn) { log('hr-swap-exec: Cortex sign-in needed'); return { signIn: true }; }
        const sch = schedulesFrom(ros.people), legs = [{ from: item.giver, to: item.receiver, date: item.swapDate }];
        if (String(item.type).toLowerCase() === 'trade' && item.tradeDate) legs.push({ from: item.receiver, to: item.giver, date: item.tradeDate });
        const moved = legs.every(l => !((sch[l.from] || {})[l.date] || {}).work && ((sch[l.to] || {})[l.date] || {}).work);
        const r = R.evaluateSwap(item, sch), block = (r.checks || []).find(c => c.severity === 'block' && c.result !== 'pass');
        const wb = legs.find(l => ((sch[l.from] || {})[l.date] || {}).block);
        let mark;
        if (moved) mark = { status: 'Done', result: `already in Cortex (manager); checked ${etNow(now)}` };
        else if (block) mark = { status: 'Could not make', result: `${block.label}: ${block.detail} (re-check ${etNow(now)})` };
        else if (wb) mark = { status: 'Could not make', result: `would require unassigning ${wb.from}'s work block on ${wb.date}` };
        else {
          const res = await mover.moveSwap({ browser, station: st, legs, people: ros.people, log });
          mark = res.ok ? { status: 'Done', result: `Shift moved in Cortex; roster re-checked ${etNow(now)}` } : { status: 'Could not make', result: String(res.reason || 'Cortex change failed').slice(0, 300) };
        }
        await hr.mark('swaps', id, { ...mark, executedAt: new Date(now).toISOString().slice(0, 19) });
        outcome = mark.status; out[outcome === 'Done' ? 'done' : 'couldNot']++;
        log(`hr-swap-exec: ${id} -> ${mark.status}`);
      } catch (e) { log(`hr-swap-exec: ${id} failed, left Approved: ${e.message}`); continue; }
    }
    if (outcome === 'Denied') out.denied++;
    if (!outcome || it['Discord Posted At']) continue;
    try {
      await discord.post(st, postText(it, outcome), { replyTo: msgId(it['Discord Link']), mentionIds: [it.giverDiscordId, it.receiverDiscordId] });
      await hr.mark('swaps', id, { discordPostedAt: new Date(now).toISOString().slice(0, 19) });
      out.posted++;
    } catch (e) { log(`hr-swap-exec: Discord post for ${id} failed: ${e.message}`); }
  }
  log(`hr-swap-exec: done ${out.done}, could not ${out.couldNot}, denied ${out.denied}, posted ${out.posted}, waiting ${out.waiting}`);
  return out;
}
module.exports = { run, postText };
