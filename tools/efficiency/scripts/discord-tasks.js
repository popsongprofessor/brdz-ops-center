#!/usr/bin/env node
/* Plans the Discord browser trip for a run and prints exactly what the routine must do. Never posts, never sends.
     node scripts/discord-tasks.js morning DII5|DII4   morning run (after the lock is held): route plan + opt-in posts; DII4 run also reads DII5's ❤️ reactions.
                                                        exit 6 = NEED CAPTURE (no fresh pre-loadout snapshot yet: do the capture, then run this again)
     node scripts/discord-tasks.js extras              Late RTS 15-minute run hook (after the sheet write): leaderboards, DII4/late enrollment, practice text waves.
                                                        ALWAYS exits 0; a problem prints "EXTRAS ERROR" and must never stop the Late RTS run.
     node scripts/discord-tasks.js finish              stops the message server.
   extras --practice forces PRACTICE text waves. Without it the mode is EFF_TEXTING / config/texting.json (default practice; 'live' = real Quo texts to each enrolled driver's ROUTE-ASSIGNED phone, see RUNBOOK 3.5).
   Output markers the routine looks for:  DISCORD BRIEF: <file>   PRACTICE BLOCK: <file>   LIVE QUO WAVE: <ONE combined transient send file for DII5 + DII4>   LIVE SUMMARY: <file, no phones>   ONE-LINE: <text>   AFTER: <command>   NOTE: <text>   EXTRAS: nothing due */
'use strict';
const fs = require('fs'), path = require('path'), cp = require('child_process');
const E = require('../src/efficiency.js'), SCH = require('../src/schedule.js'), B = require('../src/brief.js'), TX = require('../src/texting.js');
const ROOT = path.join(__dirname, '..'), STATE = process.env.EFF_STATE_DIR || path.join(ROOT, 'state'), OUT = process.env.EFF_OUT_DIR || path.join(ROOT, 'out');
const LOCK = path.join(process.env.LRTS_RUNS || '/workspace/ops-center-build/late-rts/runs', 'LOCK.json');
const CD = 'cd ' + ROOT + ' && ';
const nowMs = (() => { const n = process.env.EFF_FAKE_NOW; if (!n) return Date.now(); return /^\d+$/.test(n) ? +n : Date.parse(n); })();
const etDay = E.localDate(nowMs, 'America/New_York');
const cmd = process.argv[2], ST = process.argv[3];
function loadState(st) { const f = path.join(STATE, E.localDate(nowMs, E.STATIONS[st].tz) + '-' + st + '.json'); try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch (e) { return {}; } }
function eff(args) { const r = cp.spawnSync(process.execPath, [path.join(__dirname, 'eff.js')].concat(args), { encoding: 'utf8', env: process.env }); return { code: r.status, out: (r.stdout || '') + (r.stderr || '') }; }
function sendDir(st) { return path.join(OUT, E.localDate(nowMs, E.STATIONS[st].tz), 'send'); }
function firstLine(st, name) { try { const t = fs.readFileSync(path.join(sendDir(st), name), 'utf8'); return t.split('\n').find(l => /\S/.test(l) && !/^```/.test(l)) || ''; } catch (e) { return ''; } }
function serve() {
  if (process.env.EFF_NO_SERVE) return 8811;   // tests
  const r = cp.spawnSync(process.execPath, [path.join(__dirname, 'msg-serve.js'), 'start', '--date', etDay], { encoding: 'utf8', env: process.env });
  const m = (r.stdout || '').match(/127\.0\.0\.1:(\d+)\//); if (!m) throw new Error('message server did not start'); return +m[1];
}
function writeBrief(name, title, tasks, limit) {
  const port = serve(); const d = path.join(OUT, etDay); fs.mkdirSync(d, { recursive: true });
  // the server serves one day folder; route-plan/opt-in/leaderboard files of both stations live in the ET-day folder
  const f = path.join(d, name); fs.writeFileSync(f, B.discordBrief(title, tasks, port, limit)); return f;
}
function guard(st, what, slot) { return eff(['guard', '--station', st, '--what', what].concat(slot ? ['--slot', slot] : [])).code; }
function enrollAfter(st) {
  const day = E.localDate(nowMs, E.STATIONS[st].tz);
  return [`AFTER: ${st} reactions: if REACTORS (lines):  ${CD}printf '%s\\n' '<line 1>' '<line 2>' | node scripts/reactors.js ${st} && node scripts/eff.js enroll --station ${st} --reactors state/reactors-${st}-${day}.json --auto   (then send Clifford its ONE-LINE)`,
          `AFTER: ${st} reactions: if REACTORS NONE:  ${CD}printf '' | node scripts/reactors.js ${st} && node scripts/eff.js enroll --station ${st} --reactors state/reactors-${st}-${day}.json --auto   (ONE-LINE says nobody reacted)`,
          `AFTER: ${st} reactions: if FAILED or SIGN-IN WALL: do nothing (the next run retries); tell Clifford one line only for a sign-in wall.`];
}

function morning() {
  if (!E.STATIONS[ST]) { console.error('usage: discord-tasks.js morning DII5|DII4'); process.exit(2); }
  const s = loadState(ST), tasks = [], after = [];
  const rpFailed = !!(s.routePlan && s.routePlan.status === 'failed' && !process.env.EFF_RETRY_ROUTEPLAN);   // capture failed twice: post the opt-in without the table
  const rpDone = rpFailed || (s.routePlan && (s.routePlan.status === 'posted' || s.routePlan.status === 'deleted')), oiDone = s.optIn && (s.optIn.status === 'posted' || s.optIn.status === 'deleted');   // 'deleted' = posted, later removed (flagged): never repost
  if (rpFailed) console.log('NOTE: ' + ST + ' route plan was recorded as failed today (capture); posting only the opt-in.');
  if (!rpDone) {
    const rp = eff(['routeplan', '--station', ST, '--auto']);
    if (rp.code === 6) { console.log('NEED CAPTURE: no fresh ' + ST + ' Cortex snapshot (none from today, or older than 30 min: the route plan must use a capture made right before posting). Do the capture steps (RUNBOOK 2.2: pre-prep -> Cortex capture -> pre-build), then run this again.'); const why = rp.out.trim().split('\n').filter(l => /STALE DATA|NEED CAPTURE/.test(l)).pop(); if (why) console.log('  reason: ' + why); process.exit(6); }
    if (rp.code !== 0) { console.log('NOTE: route plan could not be built: ' + rp.out.trim().split('\n').pop()); process.exit(4); }
  }
  if (!oiDone) eff(['optin', '--station', ST]);
  const files = fs.existsSync(sendDir(ST)) ? fs.readdirSync(sendDir(ST)).filter(f => f.indexOf(ST + '-routeplan-') === 0).sort((a, b) => parseInt(a.split('-').pop()) - parseInt(b.split('-').pop())) : [];
  if (!rpDone) {
    const g = guard(ST, 'routePlan');
    if (g === 0 || g === 21) { tasks.push({ id: 'T1', type: 'post', station: ST, label: 'the ' + ST + ' route plan (' + files.length + ' messages)', files: files.map(n => ({ name: n, firstLine: firstLine(ST, n) })), checkFirst: g === 21 });
      after.push(`AFTER: T1 POSTED or ALREADY THERE:  ${CD}node scripts/eff.js record --station ${ST} --what routePlan --status posted`,
                 `AFTER: T1 FAILED with NOTHING posted:  ${CD}node scripts/eff.js record --station ${ST} --what routePlan --status failed --note "<reason>"   (if SOME parts posted, record nothing and tell Clifford which)`); }
  } else if (!rpFailed) console.log('NOTE: ' + ST + ' route plan already posted today.');
  if (!oiDone) {
    const g = guard(ST, 'optIn');
    if (g === 0 || g === 21) { tasks.push({ id: 'T2', type: 'post', station: ST, label: 'the ' + ST + ' red-heart opt-in (its own message, right after the table)', files: [{ name: ST + '-optin.txt', firstLine: firstLine(ST, ST + '-optin.txt') }], checkFirst: g === 21 });
      after.push(`AFTER: T2 POSTED or ALREADY THERE:  ${CD}node scripts/eff.js record --station ${ST} --what optIn --status posted --message-id <the opt-in message id>   (it checks the channel: exit 7 / 'NOT RECORDED AS POSTED' = the message is NOT there; say so, do not claim it posted)`,
                 `AFTER: T2 FAILED (not posted):  ${CD}node scripts/eff.js record --station ${ST} --what optIn --status failed --note "<reason>"`); }
  } else console.log('NOTE: ' + ST + ' opt-in already posted today.');
  if (ST === 'DII4') {
    const en = SCH.enrollmentsDue(nowMs, { DII5: loadState('DII5') });
    if (en.length) { tasks.push({ id: 'T3', type: 'reactions', station: 'DII5', messageId: en[0].messageId }); after.push(...enrollAfter('DII5')); }
    else console.log('NOTE: DII5 enrollment not due here (already done, opt-in not posted, or before 11:15 AM ET).');
  }
  if (!tasks.length) { console.log('NOTHING TO POST: everything for this morning run is already done.'); return; }
  const f = writeBrief('DISCORD-BRIEF-morning-' + ST + '.md', ST + ' morning posts' + (tasks.some(t => t.type === 'reactions') ? ' + DII5 sign-up read' : ''), tasks, 10);
  console.log('DISCORD BRIEF: ' + f); after.push(`AFTER: always:  ${CD}node scripts/discord-tasks.js finish`); after.forEach(a => console.log(a));
}

// The Discord trip runs under the Late RTS run's own lock (it is released by onroad-cleanup.sh). Reset its clock so the 25-minute stale rule
// cannot let the next run's prep take the browser mid-post. runStartedAt keeps the original start (used above to pick the run's slot).
function renewLrtsLock() {
  try { const l = JSON.parse(fs.readFileSync(LOCK, 'utf8')); if (!l || l.kind === 'discord') return;
    if (!l.runStartedAt) l.runStartedAt = l.startedAt; l.startedAt = nowMs; fs.writeFileSync(LOCK, JSON.stringify(l)); console.log('NOTE: Late RTS lock clock reset for the Discord trip.'); } catch (e) {}
}
// LIVE text wave: builds the Quo send file (transient, holds the route-assigned phones) + a phone-free summary. Sends NOTHING itself.
/* Dec 12 2026 (Clifford: "combine them"): DII5 and DII4 text waves are built per station (eff.js textwave: per-station claims in state/<date>-<ST>.json, per-station wave file, NO full phones in either),
   then liveWavePrep() reads each station's transient Quo file (and deletes it), and liveCombined() merges them into ONE transient send file lrts-quo-wave-ALL.json
   (0600, the only place the phones live), ONE summary (LIVE-ALL-<slot>.md, last 4 digits only) and per-station AFTER record commands. */
function saveState(st, s) { fs.writeFileSync(path.join(STATE, E.localDate(nowMs, E.STATIONS[st].tz) + '-' + st + '.json'), JSON.stringify(s, null, 1)); }
function liveWavePrep(w) {
  const r = eff(['textwave', '--station', w.station, '--fetch', '--slot', w.slot]);
  if (r.code !== 0) { console.log('NOTE: ' + w.station + ' ' + w.slot + ' LIVE wave not built, nobody was texted: ' + r.out.trim().split('\n').pop()); return null; }
  const m = r.out.match(/saved: (\S+\.json)/); if (!m) return null;
  const waveFile = m[1], wave = JSON.parse(fs.readFileSync(waveFile, 'utf8')), tz = E.STATIONS[w.station].tz;
  const sendable = wave.texts.filter(x => x.body), skipped = wave.texts.filter(x => x.skip);
  if (wave.rematch) console.log('NOTE: ' + w.station + ' ' + w.slot + ' wave RE-MATCH of the opt-ins against the live routes (done once per day, before the first wave; ' + wave.rematch.enrolledBefore + ' -> ' + wave.rematch.enrolledAfter + ' enrolled): ' + (wave.rematch.lines.length ? wave.rematch.lines.join('; ') : 'no changes'));
  const noText = skipped.filter(x => /^NO TEXT/.test(x.skip));
  if (noText.length) console.log('NOTE: ' + w.station + ' ' + w.slot + ' wave, NOT texted (no usable route-assigned phone; personal numbers are never used): ' + noText.map(x => x.code + ' ' + E.shortName(x.driver) + ' (' + x.skip.replace(/^NO TEXT, /, '') + ')').join('; '));
  const dup = skipped.filter(x => /already texted/.test(x.skip)); if (dup.length) console.log('NOTE: ' + w.station + ' ' + w.slot + ' wave, already texted earlier, skipped: ' + dup.map(x => x.code).join(', '));
  const qf = TX.quoFile(w.station); let q = null; try { q = JSON.parse(fs.readFileSync(qf, 'utf8')); } catch (e) {}
  try { fs.unlinkSync(qf); } catch (e) {}   // the per-station file is merged into the combined file below: phone numbers live in ONE transient file only
  if (!sendable.length || !q || !q.calls || !q.calls.length) { console.log('NOTE: ' + w.station + ' ' + w.slot + ' wave: nothing to text (no deliveries yet / routes done / after 10 PM / no usable route phones).'); return noText.length ? { w, waveFile, wave, tz, sendable: [], noText, q: null, empty: true } : null; }   // empty: only its 'Not texted' lines go into the combined summary
  return { w, waveFile, wave, tz, sendable, noText, q };
}
function liveCombined(all) {
  const parts = all.filter(p => !p.empty);
  const cmb = TX.combineQuo(parts.map(p => ({ station: p.w.station, q: p.q })));
  cmb.dropped.forEach(d => {   // the same phone on routes of two stations: ambiguous, nobody is texted; nothing was sent, so release the claim
    const p = parts.find(x => x.w.station === d.station), s = loadState(d.station);
    (s.texts || []).forEach(t => { if (t.code === d.code && t.slot === p.w.slot && t.at === p.wave.at && t.status === 'sending') t.status = 'failed'; });
    saveState(d.station, s);
  });
  if (cmb.dropped.length) console.log('NOTE: combined wave, NOT texted (the same route phone is on routes of both stations, ambiguous): ' + cmb.dropped.map(d => d.station + ' ' + d.code).join(', '));
  if (!cmb.items.length) { console.log('NOTE: combined wave: nothing to text (no usable route phones).'); return; }
  const keep = {}; cmb.items.forEach(x => { keep[x.station + ':' + x.code] = true; });
  const used = parts.filter(p => cmb.items.some(x => x.station === p.w.station));
  const slotMs = Math.min.apply(null, used.map(p => p.w.slotMs)), slotEt = E.t(slotMs, 'America/New_York');
  const lbl = p => p.w.station + ' ' + p.w.slot + ' ' + (p.w.station === 'DII4' ? 'CT' : 'ET');
  const qf = TX.quoAllFile(); try { fs.unlinkSync(qf); } catch (e) {}
  fs.mkdirSync(path.dirname(qf), { recursive: true });
  const waves = {}; used.forEach(p => { waves[p.w.station] = { slot: p.w.slot, waveFile: p.waveFile }; });
  fs.writeFileSync(qf, JSON.stringify({ combined: true, date: etDay, slot: slotEt, stations: used.map(p => p.w.station), from: TX.QUO.from, inbox: TX.QUO.name, inboxId: TX.QUO.inboxId, waves, calls: cmb.calls }, null, 1), { mode: 0o600 });
  try { fs.chmodSync(qf, 0o600); } catch (e) {}
  // ONE summary for Clifford: station sections, names, route codes, texts, last 4 digits only
  const lines = ['LIVE texts, combined ' + slotEt + ' ET wave (' + used.map(lbl).join(' + ') + '), sent in one batch from Quo ' + TX.QUO.name + ' ' + TX.QUO.from + ' to each driver\'s route-assigned work phone:'];
  used.forEach(p => {
    lines.push('', p.w.station + ' ' + p.w.slot + ' ' + (p.w.station === 'DII4' ? 'CT' : 'ET') + ' (data read ' + E.t(Date.parse(p.wave.dataAt), p.tz) + ' ' + (p.w.station === 'DII4' ? 'CT' : 'ET') + '):');
    p.sendable.filter(x => keep[p.w.station + ':' + x.code]).forEach(x => lines.push('• ' + x.code + ' (' + E.shortName(x.driver) + ', ' + x.to.replace('route-assigned work phone ', '') + '): ' + x.body));
  });
  const nt = []; all.forEach(p => p.noText.forEach(x => nt.push(p.w.station + ' ' + x.code + ' ' + E.shortName(x.driver) + ' (' + x.skip.replace(/^NO TEXT, /, '') + ')')));
  cmb.dropped.forEach(d => nt.push(d.station + ' ' + d.code + ' (same route phone on both stations, ambiguous)'));
  if (nt.length) lines.push('', 'Not texted: ' + nt.join('; '));
  const sf = path.join(OUT, etDay, 'LIVE-ALL-' + slotEt.replace(':', '') + '.md'); fs.mkdirSync(path.dirname(sf), { recursive: true }); fs.writeFileSync(sf, lines.join('\n'));
  console.log('LIVE QUO WAVE: ' + qf + '   (' + cmb.calls.map(c => c.tool + ' x' + c.codes.length).join(', ') + '; COMBINED ' + used.map(p => p.w.station).join(' + ') + '; from ' + TX.QUO.from + '; TRANSIENT, has phone numbers: never print it, never copy it, never save it)');
  console.log('LIVE SUMMARY: ' + sf);
  // per-station record commands: always with the exact codes of that station in the call(s), so a code released above is never flipped to sent
  const rec = (st, status, codes) => CD + 'node scripts/eff.js record --station ' + st + ' --what textsSent --status ' + status + ' --wave ' + parts.find(p => p.w.station === st).waveFile + ' --codes ' + codes.join(',');
  const recRefs = (status, refs) => used.map(p => ({ st: p.w.station, codes: refs.filter(r => r.indexOf(p.w.station + ':') === 0).map(r => r.slice(p.w.station.length + 1)) })).filter(x => x.codes.length).map(x => rec(x.st, status, x.codes)).join(' && ');
  const refsOf = c => c.refs || c.codes.map(x => x), allRefs = [].concat.apply([], cmb.calls.map(refsOf));
  const tag = 'ALL ' + slotEt + ' ET';
  if (cmb.calls.length === 1) {
    console.log('AFTER: ' + tag + ' LIVE combined wave: send the ONE call in the QUO FILE through user-Quo with exactly its "args" (never edit to/content/from). When it was accepted:  ' + recRefs('sent', allRefs));
  } else {
    console.log('AFTER: ' + tag + ' LIVE combined wave: send each call in the QUO FILE through user-Quo with exactly its "args" (never edit to/content/from), then run that call\'s record command(s):');
    cmb.calls.forEach((c, i) => console.log('AFTER: ' + tag + ' call ' + (i + 1) + ' (' + c.tool + ', ' + refsOf(c).join(',') + ') accepted:  ' + recRefs('sent', refsOf(c))));
  }
  cmb.calls.forEach((c, i) => console.log('AFTER: ' + tag + (cmb.calls.length > 1 ? ' call ' + (i + 1) : '') + ' was REFUSED with a clear error and nothing was sent (retry is allowed only inside the same run):  ' + recRefs('failed', refsOf(c))));
  console.log('AFTER: ' + tag + ' if the outcome of a call is UNKNOWN (timeout), record nothing for it: its claims stay "sending" and those drivers are never texted again for this wave.');
}
function extras() {
  let runStart = nowMs;
  try { const l = JSON.parse(fs.readFileSync(LOCK, 'utf8')); const st0 = l && (l.runStartedAt || l.startedAt); if (st0 && l.kind !== 'discord' && nowMs - st0 < 40 * 60000) runStart = st0; } catch (e) {}
  if (process.env.EFF_RUN_START) runStart = /^\d+$/.test(process.env.EFF_RUN_START) ? +process.env.EFF_RUN_START : Date.parse(process.env.EFF_RUN_START);
  // Daily check (throttled to 50 min per post): a recorded opt-in / route plan that vanished from its channel becomes 'deleted' + ONE 'FLAG:' line, so it is never retried.
  if (!process.env.EFF_NO_VERIFY) { const v = eff(['verify']); v.out.split('\n').filter(l => /^FLAG:/.test(l)).forEach(l => console.log(l)); }
  // The box watchdog (scripts/watchdog.js) writes state/OVERDUE.json for work it cannot do itself (Quo texts). Print it first: do these NOW.
  try { const od = JSON.parse(fs.readFileSync(path.join(STATE, 'OVERDUE.json'), 'utf8')); (od.items || []).forEach(it => console.log('OVERDUE: ' + it.text)); } catch (e) {}
  const states = { DII5: loadState('DII5'), DII4: loadState('DII4') };
  const d = SCH.due(runStart, nowMs, states);
  const tasks = [], after = []; let n = 0, blocks = 0;
  // 1. text waves: no browser. PRACTICE (default) or LIVE through Quo (the routine sends; this script never does)
  const live = TX.mode({ practiceFlag: process.argv.indexOf('--practice') >= 0 }) === 'live';
  const liveParts = [];
  if (live) { try { fs.unlinkSync(TX.quoAllFile()); } catch (e) {} }   // never leave an earlier combined send file (phone numbers) behind
  d.waves.forEach(w => {
    if (live) { const p = liveWavePrep(w); if (p) liveParts.push(p); return; }
    const r = eff(['textwave', '--station', w.station, '--fetch', '--slot', w.slot, '--practice']);
    if (r.code !== 0) { console.log(`NOTE: ${w.station} ${w.slot} practice wave not drafted: ${r.out.trim().split('\n').pop()}`); return; }
    const m = r.out.match(/saved: (\S+\.json)/); if (!m) return;
    eff(['record', '--station', w.station, '--what', 'textsSent', '--status', 'practice', '--wave', m[1]]);
    const wave = JSON.parse(fs.readFileSync(m[1], 'utf8')), bodies = wave.texts.filter(x => x.body);
    if (wave.rematch) console.log('NOTE: ' + w.station + ' ' + w.slot + ' wave RE-MATCH of the opt-ins against the live routes (once per day, before the first wave; ' + wave.rematch.enrolledBefore + ' -> ' + wave.rematch.enrolledAfter + ' enrolled): ' + (wave.rematch.lines.length ? wave.rematch.lines.join('; ') : 'no changes'));
    if (!bodies.length) { console.log(`NOTE: ${w.station} ${w.slot} wave: nothing to text (no deliveries yet / routes done / after 10 PM).`); return; }
    const tz = E.STATIONS[w.station].tz;
    const text = [`PRACTICE texts, not sent (${w.station} ${w.slot} wave, data read ${E.t(Date.parse(wave.dataAt), tz)} ${w.station === 'DII4' ? 'CT' : 'ET'}). Nothing went to drivers or through Quo.`]
      .concat(bodies.map(x => `• ${x.code} (${E.shortName(x.driver)}): ${x.body}`)).join('\n');
    const f = path.join(OUT, etDay, `PRACTICE-${w.station}-${w.slot.replace(':', '')}.md`); fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, text);
    console.log('PRACTICE BLOCK: ' + f); blocks++;
  });
  if (liveParts.length) liveCombined(liveParts);   // ONE Quo batch + ONE summary for every station due in this run
  // 2. leaderboards (browser): generated from the newest verified Snapshots row, i.e. the one this run just wrote
  d.leaderboards.forEach(lb => {
    const r = eff(['leaderboard', '--station', lb.station, '--slot', lb.slot, '--fetch']);
    if (r.code !== 0) { eff(['record', '--station', lb.station, '--what', 'leaderboard', '--slot', lb.slot, '--status', 'missed', '--note', `${lb.slot} leaderboard missed: ${r.out.trim().split('\n').pop().slice(0, 120)}`]);
      console.log(`NOTE: ${lb.station} ${lb.slot} leaderboard NOT posted (never posted late): ${r.out.trim().split('\n').pop()}`); return; }
    const g = lb.checkFirst ? 21 : guard(lb.station, 'leaderboard', lb.slot); if (g === 20) return;
    const id = 'L' + (++n), name = `${lb.station}-leaderboard-${lb.slot.replace(':', '')}.txt`;
    tasks.push({ id, type: 'post', station: lb.station, label: `the ${lb.station} ${lb.slot} leaderboard`, files: [{ name, firstLine: firstLine(lb.station, name) }], checkFirst: g === 21 });
    after.push(`AFTER: ${id} POSTED or ALREADY THERE:  ${CD}node scripts/eff.js record --station ${lb.station} --what leaderboard --slot ${lb.slot} --status posted`,
               `AFTER: ${id} FAILED (not posted):  ${CD}node scripts/eff.js record --station ${lb.station} --what leaderboard --slot ${lb.slot} --status missed --note "<reason>"   (never repost it in a later run)`);
  });
  // 3. sign-up reads (browser): DII4 after 12:00 CT; DII5 only if its morning read did not happen
  d.enrollments.forEach(en => { const id = 'R' + en.station.slice(-1); tasks.push({ id, type: 'reactions', station: en.station, messageId: en.messageId }); after.push(...enrollAfter(en.station).map(a => a.replace('AFTER: ' + en.station + ' reactions', 'AFTER: ' + id + ' (' + en.station + ' reactions)'))); });
  if (tasks.length) {
    const f = writeBrief('DISCORD-BRIEF-' + E.t(runStart, 'America/New_York').replace(':', '') + '.md', 'Late RTS run extras (' + tasks.map(t => t.id).join(', ') + ')', tasks, 8);
    console.log('DISCORD BRIEF: ' + f); after.push(`AFTER: always:  ${CD}node scripts/discord-tasks.js finish`); after.forEach(a => console.log(a));
    renewLrtsLock();
  }
  if (!tasks.length && !blocks) console.log('EXTRAS: nothing due');
}

try {
  if (cmd === 'morning') morning();
  else if (cmd === 'extras') extras();
  else if (cmd === 'finish') { cp.spawnSync(process.execPath, [path.join(__dirname, 'msg-serve.js'), 'stop'], { stdio: 'inherit' }); }
  else { console.error('usage: discord-tasks.js morning ST | extras | finish'); process.exit(2); }
} catch (e) {
  if (cmd === 'extras') { console.log('EXTRAS ERROR: ' + e.message + ' (the Late RTS run is unaffected; tell Clifford one line if it repeats)'); process.exit(0); }
  console.log('ERROR: ' + e.message); process.exit(1);
}
