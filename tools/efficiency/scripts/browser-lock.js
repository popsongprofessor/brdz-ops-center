#!/usr/bin/env node
/* Shared browser lock for the Discord efficiency jobs. Uses the SAME file as the Late RTS on-road runner:
   /workspace/ops-center-build/late-rts/runs/LOCK.json  (LRTS_RUNS overrides the folder; tests only).
   Only one computerUse may use the browser at a time.
     node scripts/browser-lock.js acquire --job leaderboard-DII5 [--wait-min 30] [--stale-min 25] [--poll-sec 5]
         waits (polls) until the lock is free or stale, then takes it. Exit 0 = LOCK ACQUIRED, 10 = LOCK TIMEOUT (nothing taken).
         RUN THIS IN THE BACKGROUND (a Shell call times out after 13 min) and watch for "LOCK ACQUIRED" / "LOCK TIMEOUT".
     node scripts/browser-lock.js release --job leaderboard-DII5     releases only a lock this job took (never someone else's)
     node scripts/browser-lock.js renew   --job ...                  resets the lock clock (jobs that must hold longer than ~20 min)
     node scripts/browser-lock.js status
   Lock file format is the Late RTS one (runId, startedAt, pid) plus kind/job, so onroad-prep.js waits for it and treats it as stale after 25 min. */
'use strict';
const fs = require('fs'), path = require('path');
const RUNS = process.env.LRTS_RUNS ? path.resolve(process.env.LRTS_RUNS) : '/workspace/ops-center-build/late-rts/runs';
const LOCK = path.join(RUNS, 'LOCK.json');
const TOKENS = path.join(__dirname, '..', 'state');
const a = process.argv.slice(2), cmd = a[0];
const arg = (k, d) => { const i = a.indexOf('--' + k); return i < 0 ? d : (a[i + 1] && !a[i + 1].startsWith('--') ? a[i + 1] : true); };
const job = String(arg('job', '')).replace(/[^A-Za-z0-9_.-]/g, '');
const waitMin = +arg('wait-min', 30), staleMin = +arg('stale-min', 25), pollSec = Math.max(1, +arg('poll-sec', 5));
const sleep = ms => new Promise(r => setTimeout(r, ms));
const stamp = () => new Date().toISOString().slice(11, 19) + 'Z';
const tokenFile = j => path.join(TOKENS, 'lock-' + j + '.json');
function read() { try { return JSON.parse(fs.readFileSync(LOCK, 'utf8')); } catch (e) { return null; } }
function ageMin(l) { return l && l.startedAt ? (Date.now() - l.startedAt) / 60000 : null; }
function describe(l) { return l ? `${l.runId || '?'} (${l.kind || 'late-rts'}${l.job ? ' ' + l.job : ''}, ${ageMin(l) == null ? 'age unknown' : Math.round(ageMin(l) * 10) / 10 + ' min old'})` : 'none'; }
function stale(l) {
  if (!l) return false;
  if (ageMin(l) != null) return ageMin(l) >= staleMin;
  try { return (Date.now() - fs.statSync(LOCK).mtimeMs) / 60000 >= 2; } catch (e) { return true; }   // unreadable/odd lock: stale after 2 min
}
(async () => {
  if (cmd === 'status') { const l = read(); console.log('lock: ' + describe(l) + (l && stale(l) ? ' [STALE]' : '')); process.exit(0); }
  if (!job) { console.error('--job NAME is required'); process.exit(2); }
  fs.mkdirSync(TOKENS, { recursive: true }); fs.mkdirSync(RUNS, { recursive: true });
  if (cmd === 'acquire') {
    const t0 = Date.now(); let said = false;
    for (;;) {
      const runId = 'discord-' + job + '-' + new Date().toISOString().replace(/\D/g, '').slice(0, 14);
      const body = JSON.stringify({ runId, startedAt: Date.now(), pid: 0, kind: 'discord', job });
      try { fs.writeFileSync(LOCK, body, { flag: 'wx' }); fs.writeFileSync(tokenFile(job), JSON.stringify({ runId, at: new Date().toISOString() }));
        console.log(`${stamp()} LOCK ACQUIRED ${runId}` + (said ? ` after waiting ${Math.round((Date.now() - t0) / 1000)} s` : '')); process.exit(0); }
      catch (e) { if (e.code !== 'EEXIST') { console.error('lock error: ' + e.message); process.exit(1); } }
      const l = read();
      if (stale(l)) { console.log(`${stamp()} taking over STALE lock ${describe(l)}`); try { fs.unlinkSync(LOCK); } catch (e) {} continue; }
      if (Date.now() - t0 >= waitMin * 60000) { console.log(`${stamp()} LOCK TIMEOUT after ${waitMin} min; still held by ${describe(l)}. Nothing taken. Do not use the browser; report that this slot was missed.`); process.exit(10); }
      if (!said) { console.log(`${stamp()} browser busy: ${describe(l)}. Waiting up to ${waitMin} min (polling every ${pollSec} s)...`); said = true; }
      await sleep(pollSec * 1000);
    }
  } else if (cmd === 'release' || cmd === 'renew') {
    let tok; try { tok = JSON.parse(fs.readFileSync(tokenFile(job), 'utf8')); } catch (e) { console.log('no lock token for job ' + job + ' (nothing to ' + cmd + ')'); process.exit(0); }
    const l = read();
    if (!l || l.runId !== tok.runId) { console.log(`lock is ${describe(l)}, not ours (${tok.runId}); leaving it alone`); try { fs.unlinkSync(tokenFile(job)); } catch (e) {} process.exit(0); }
    if (cmd === 'renew') { l.startedAt = Date.now(); fs.writeFileSync(LOCK, JSON.stringify(l)); console.log('lock renewed ' + l.runId); process.exit(0); }
    fs.unlinkSync(LOCK); try { fs.unlinkSync(tokenFile(job)); } catch (e) {} console.log(`${stamp()} LOCK RELEASED ${tok.runId}`); process.exit(0);
  } else { console.error('usage: acquire|release|renew|status --job NAME'); process.exit(2); }
})();
