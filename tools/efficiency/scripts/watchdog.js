#!/usr/bin/env node
/* Box-side backup watchdog (Dec 13 2026, Clifford approved). Runs on the box with NO agent: every few minutes it
     1. posts a due-but-unposted LEADERBOARD itself through the BRDZ Robot bot API (never a posted slot, never a stale one; see src/watchdog.js for the rules);
     2. writes state/OVERDUE.json + OVERDUE.md for what only an agent run can do: Quo text waves, unrecorded 'sending' claims, unreported FLAGs
        (the routine's 'discord-tasks.js extras' prints each item as an 'OVERDUE:' / 'FLAG:' line first thing);
     3. runs the daily 'verify' check (opt-in / route plan still in the channel?).
   It NEVER texts: Quo is reachable only through the MCP connector inside an agent run (the box has no Quo login). It never reads the Discord token itself (discord-cli does).
   Commands:  run (loop, what the launcher starts) | once [--dry] [--now ISO] | status | ensure (start it if it is not running; safe to call from anywhere) | stop
   Env: EFF_STATE_DIR EFF_OUT_DIR EFF_DISCORD_CLI LRTS_RUNS EFF_WATCHDOG_INTERVAL_SEC (default 180) EFF_WATCHDOG_DISABLE=1 (ensure does nothing; also state/watchdog.disabled) EFF_FAKE_NOW */
'use strict';
const fs = require('fs'), path = require('path'), cp = require('child_process');
const E = require('../src/efficiency.js'), TX = require('../src/texting.js'), DC = require('../src/discord.js'), W = require('../src/watchdog.js');
const ROOT = path.join(__dirname, '..');
const STATE = process.env.EFF_STATE_DIR || path.join(ROOT, 'state');
const OUT = process.env.EFF_OUT_DIR || path.join(ROOT, 'out');
const LOCK = path.join(process.env.LRTS_RUNS || '/workspace/ops-center-build/late-rts/runs', 'LOCK.json');
const f = n => path.join(STATE, n);
const argv = process.argv.slice(2), cmd = argv[0];
const flag = n => argv.indexOf('--' + n) >= 0, opt = n => { const i = argv.indexOf('--' + n); return i >= 0 ? argv[i + 1] : null; };
const nowMs = () => { const n = opt('now') || process.env.EFF_FAKE_NOW; if (!n) return Date.now(); return /^\d+$/.test(n) ? +n : Date.parse(n); };
const ET = 'America/New_York';
const stamp = () => new Date().toISOString();
const log = m => console.log('[' + stamp() + '] ' + m);
const readJson = p => { try { return JSON.parse(fs.readFileSync(p, 'utf8')); } catch (e) { return null; } };
const alive = pid => { try { process.kill(pid, 0); return true; } catch (e) { return false; } };
const isWatchdog = pid => { try { return /watchdog\.js/.test(fs.readFileSync('/proc/' + pid + '/cmdline', 'utf8')); } catch (e) { return false; } };

function eff(args, now) { const r = cp.spawnSync(process.execPath, [path.join(__dirname, 'eff.js')].concat(args, opt('now') ? ['--now', String(now)] : []), { encoding: 'utf8', env: process.env, timeout: 120000 }); return { code: r.status, out: (r.stdout || '') + (r.stderr || '') }; }
function loadStates(now) {
  const o = {}; ['DII5', 'DII4'].forEach(st => { o[st] = readJson(path.join(STATE, E.localDate(now, E.STATIONS[st].tz) + '-' + st + '.json')) || { station: st, leaderboards: [], waves: [], texts: [], enrolled: [], flags: [] }; });
  return o;
}
function lockStart() { const l = readJson(LOCK); if (!l) return null; const t = l.runStartedAt || l.startedAt; if (!t) return null; if (l.pid && !alive(l.pid)) return null; return t; }

function doLeaderboard(a, now, dry) {
  const st = a.station, tag = st + ' ' + a.slot + ' leaderboard', day = E.localDate(now, E.STATIONS[st].tz);
  if (dry) { log('DRY: would post ' + tag + (a.reclaim ? ' (reclaim)' : '')); return 'dry'; }
  const rec = (...x) => eff(['record', '--station', st, '--what', 'leaderboard', '--slot', a.slot].concat(x), now);
  const g = eff(['leaderboard', '--station', st, '--slot', a.slot, '--fetch'], now);
  if (g.code !== 0) {
    const why = g.out.trim().split('\n').pop().slice(0, 140);
    if (a.giveUp) { rec('--status', 'missed', '--note', a.slot + ' leaderboard missed: ' + why + ' (the watchdog never posts late)'); log(tag + ': gave up, recorded missed (' + why + ')'); return 'missed'; }
    log(tag + ': not ready (' + why + '); will retry'); return 'waiting';
  }
  const file = path.join(OUT, day, 'send', st + '-leaderboard-' + a.slot.replace(':', '') + '.txt');
  if (!fs.existsSync(file)) { log(tag + ': send file missing'); return 'error'; }
  if (a.reclaim) {
    const v = DC.verifyPost(st, 'leaderboard', {}, { nowMs: now, first: DC.firstLine(fs.readFileSync(file, 'utf8')) });
    if (v.status === 'present') { rec('--status', 'posted', '--message-id', v.id, '--by', 'watchdog'); log(tag + ': earlier claim was actually posted (' + v.id + '); recorded'); return 'recorded'; }
    if (v.status === 'unknown') { log(tag + ': claim check failed (' + v.note + '); will retry'); return 'waiting'; }
  } else {
    const gd = eff(['guard', '--station', st, '--what', 'leaderboard', '--slot', a.slot], now);
    if (gd.code !== 0) { log(tag + ': guard says ' + gd.code + ' (the routine has it); skipping'); return 'skipped'; }
  }
  const p = DC.postFile(st, file);
  if (p.ok) { const r = rec('--status', 'posted', '--message-id', p.id, '--by', 'watchdog'); log(tag + ': POSTED by the watchdog (' + p.id + '); ' + r.out.trim().split('\n').pop()); return 'posted'; }
  if (p.permission) { rec('--status', 'missed', '--note', a.slot + ' leaderboard missed: Discord permission error (' + p.error.slice(0, 80) + ')'); log(tag + ': permission failure, recorded missed'); return 'missed'; }
  rec('--status', a.giveUp ? 'missed' : 'missing', '--note', a.slot + ' leaderboard post failed: ' + p.error.slice(0, 100)); log(tag + ': post failed (' + p.error.slice(0, 100) + ')'); return 'failed';
}

function writeOverdue(items, now) {
  const jf = f('OVERDUE.json'), mf = f('OVERDUE.md');
  if (!items.length) { try { fs.unlinkSync(jf); } catch (e) {} try { fs.unlinkSync(mf); } catch (e) {} return; }
  const prev = readJson(jf) || { items: [] };
  items.forEach(it => { const p = prev.items.find(x => x.key === it.key); it.firstSeen = p ? p.firstSeen : new Date(now).toISOString(); });
  fs.mkdirSync(STATE, { recursive: true });
  fs.writeFileSync(jf, JSON.stringify({ updatedAt: new Date(now).toISOString(), items }, null, 2));
  fs.writeFileSync(mf, '# OVERDUE (written by the box watchdog ' + E.t(now, ET) + ' ET)\n\nDo these now, in order. The marker clears itself once each is recorded.\n\n' + items.map(i => '- ' + i.text).join('\n') + '\n');
}

function tick(now, dry) {
  const res = { at: new Date(now).toISOString(), leaderboards: [], overdue: 0 };
  const hrET = +E.hour24(now, ET);
  if (hrET >= 8 && hrET < 23) {
    if (!dry && !process.env.EFF_NO_VERIFY) { const v = cp.spawnSync(process.execPath, [path.join(__dirname, 'eff.js'), 'verify'].concat(opt('now') ? ['--now', String(now)] : []), { encoding: 'utf8', env: Object.assign({}, process.env, { EFF_NO_REPORT: '1' }), timeout: 120000 }); (v.stdout || '').split('\n').filter(l => /^VERIFY .*MISSING/.test(l)).forEach(l => log(l)); }
    let states = loadStates(now);
    const pl = W.plan(now, states, { lockStartedAt: lockStart(), mode: TX.mode({}) });
    pl.leaderboards.forEach(a => { try { res.leaderboards.push({ station: a.station, slot: a.slot, result: doLeaderboard(a, now, dry) }); } catch (e) { log('ERROR ' + a.station + ' ' + a.slot + ': ' + e.message); } });
    states = loadStates(now);
    const items = W.overdue(now, states, TX.mode({})).map(i => Object.assign({ key: i.kind + ':' + i.station + ':' + i.slot }, i));
    ['DII5', 'DII4'].forEach(st => (states[st].flags || []).filter(x => !x.reported).forEach(x => items.push({ key: 'flag:' + st + ':' + x.kind + ':' + x.what + ':' + (x.ref || ''), kind: 'flag', station: st, slot: '', text: 'TELL CLIFFORD (flag, then run  node scripts/eff.js flags --ack): ' + st + ' ' + x.note })));
    if (!dry) writeOverdue(items, now); res.overdue = items.length; res.items = items.map(i => i.text.slice(0, 90));
  }
  return res;
}
function heartbeat(extra) { fs.mkdirSync(STATE, { recursive: true }); fs.writeFileSync(f('watchdog-status.json'), JSON.stringify(Object.assign({ pid: process.pid, updatedAt: stamp() }, extra || {}), null, 2)); }

function loopPid() { const p = parseInt(fs.existsSync(f('watchdog.pid')) ? fs.readFileSync(f('watchdog.pid'), 'utf8') : '', 10); return p && alive(p) && isWatchdog(p) ? p : 0; }
function ensure() {
  if (process.env.EFF_WATCHDOG_DISABLE || fs.existsSync(f('watchdog.disabled'))) { console.log('watchdog: disabled'); return; }
  const p = loopPid(); if (p) { console.log('watchdog: running (pid ' + p + ')'); return; }
  fs.mkdirSync(STATE, { recursive: true });
  try { if (fs.statSync(f('watchdog.log')).size > 2e6) fs.renameSync(f('watchdog.log'), f('watchdog.log.1')); } catch (e) {}
  const fd = fs.openSync(f('watchdog.log'), 'a');
  const script = path.join(__dirname, 'watchdog.js');
  // bash loop = the launcher: restarts the node loop if it crashes or exits to pick up new code. setsid + nohup: survives the agent run / shell that started it.
  const c = cp.spawn('setsid', ['nohup', 'bash', '-c', 'echo $$ > "' + f('watchdog.pid') + '"; while true; do node "' + script + '" run; sleep 15; done'], { detached: true, stdio: ['ignore', fd, fd], env: process.env });
  c.unref();
  console.log('watchdog: started');
}
function stop() {
  const p = loopPid(); if (!p) { console.log('watchdog: not running'); return; }
  try { process.kill(-p, 'SIGTERM'); } catch (e) { try { process.kill(p, 'SIGTERM'); } catch (e2) {} }
  try { fs.unlinkSync(f('watchdog.pid')); } catch (e) {}
  console.log('watchdog: stopped (pid ' + p + ')');
}
function status() {
  const p = loopPid(), hb = readJson(f('watchdog-status.json')), od = readJson(f('OVERDUE.json'));
  console.log(JSON.stringify({ running: !!p, launcherPid: p || null, heartbeat: hb, overdue: od ? od.items.map(i => i.text) : [] }, null, 2));
}

async function run() {
  const interval = Math.max(5, +process.env.EFF_WATCHDOG_INTERVAL_SEC || 180) * 1000;
  const mt = () => ['scripts/watchdog.js', 'src/watchdog.js', 'src/discord.js'].map(x => { try { return fs.statSync(path.join(ROOT, x)).mtimeMs; } catch (e) { return 0; } }).join(',');
  const m0 = mt(), started = Date.now(); let ticks = 0, last = null;
  log('watchdog started, pid ' + process.pid + ', every ' + interval / 1000 + 's');
  for (;;) {
    try { last = tick(nowMs(), false); ticks++; heartbeat({ startedAt: new Date(started).toISOString(), ticks, lastTick: last }); } catch (e) { log('TICK ERROR: ' + e.message); heartbeat({ error: e.message, ticks }); }
    await new Promise(r => setTimeout(r, interval));
    if (mt() !== m0) { log('code changed; restarting'); process.exit(0); }
    if (Date.now() - started > 20 * 3600 * 1000) { log('20h uptime; restarting'); process.exit(0); }
  }
}

if (cmd === 'run') run();
else if (cmd === 'once') { const r = tick(nowMs(), flag('dry')); console.log(JSON.stringify(r, null, 2)); if (!flag('dry')) heartbeat({ once: true, lastTick: r }); }
else if (cmd === 'status') status();
else if (cmd === 'ensure') ensure();
else if (cmd === 'stop') stop();
else { console.error('usage: watchdog.js run | once [--dry] [--now ISO] | status | ensure | stop'); process.exit(2); }
