/* Slow-Cortex resilience helpers (Dec 14 2026, Clifford approved: "Do it").
   1. Late finish: the CDP capture runs in a detached background worker (onroad-capture.js --worker). The foreground call waits up to
      FG_SEC (default 690 s = 11.5 min, under the 13-min Shell limit of a routine call); if the capture is not done it prints PENDING and exits 6.
      The routine then calls onroad-capture.sh --wait (same output as a normal capture when the result arrives). If nobody is waiting when
      the worker finishes, the worker stages the result ("late") and releases the run lock itself; the next manual-refresh watcher tick
      (onroad-request-check.js) posts it, but only if it finished before the next scheduled run (:15/:45 ET) and no newer run has started.
   2. Per-route time limit (capture-onroad.js ROUTE_CAP_MS, default 20 s): a route whose details do not load in time is skipped; onroad-post.js
      carries that route's details from the previous good history file (<= STALE_MAX_MIN old), marked stale.
   3. navigateWithRetry: one retry with backoff when opening the station page fails (net::ERR_TIMED_OUT, run 2026-12-14-1069).
   No Cortex access and no sheet writes in this file. */
'use strict';
const fs = require('fs'), path = require('path'), zlib = require('zlib');
const L = require('./onroad-lib.js');

const FG_SEC = () => +process.env.LRTS_FG_SEC || 690;              // foreground wait per Shell call (routine Shell calls are cut at 13 min)
const CLAIM_GRACE_SEC = () => +process.env.LRTS_CLAIM_GRACE_SEC || 120;   // after the worker finishes: how long a routine waiter gets to claim the result
const SLOT_MM = [15, 45];                                          // scheduled run starts, ET minute of the hour
const ROUTE_CAP_MS = 20000;                                        // per-route detail time limit (see capture-onroad.js)
const STALE_MAX_MIN = 60;                                          // a carried (stale) route's details may be at most this old vs the capture end
const MIN_FRESH_SHARE = 0.75;                                      // at least 75% of CX routes must be fresh in this capture (else refuse)
const NAV_BACKOFF_MS = () => +process.env.CDP_NAV_BACKOFF_MS || 20000;
const POSTING_STALE_MIN = 15;

// ---------- schedule ----------
// The run's own start: lock.preppedAt (prep time) or the minute in its run id (YYYY-MM-DD-MMMM = ET minute of day).
function runStartMs(lock) {
  if (lock && +lock.preppedAt > 1e11) return +lock.preppedAt;
  if (lock && lock.runId && /^\d{4}-\d\d-\d\d-\d{4}$/.test(lock.runId) && +lock.startedAt > 1e11) {
    const m = +lock.runId.slice(-4), s = +lock.startedAt, sm = L.parts(s, 'America/New_York').min;
    return s - ((sm - m + 1440) % 1440) * 60000;
  }
  return lock && +lock.startedAt > 1e11 ? +lock.startedAt : L.nowMs();
}
// Next scheduled run start (:15 or :45 ET) strictly after ms.
function nextSlotMs(ms) {
  const min = L.parts(ms, 'America/New_York').min, secIn = Math.floor(ms / 1000) % 60, base = ms - secIn * 1000 - (ms % 1000);
  for (let d = 1; d <= 60; d++) { const m = (min + d) % 60; if (SLOT_MM.indexOf(m) >= 0) return base + d * 60000; }
  return ms + 30 * 60000;
}
// The run that started at runStart must be done by the next scheduled start; a result that finishes later is discarded.
function slotDeadline(lock) { return nextSlotMs(runStartMs(lock)); }

// ---------- background run files: runs/<ET date>/bg/<runId>.{json,log,result.json,claim,waiter,cleanup,late.json} ----------
function bgDir(runId) { const d = path.join(L.RUNS, /^\d{4}-\d\d-\d\d-/.test(runId) ? runId.slice(0, 10) : L.etDate(L.nowMs()), 'bg'); fs.mkdirSync(d, { recursive: true }); return d; }
function bgPath(runId, ext) { return path.join(bgDir(runId), runId + '.' + ext); }
function readJson(f) { try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch (e) { return null; } }
function writeJsonAtomic(f, o) { const t = f + '.tmp' + process.pid; fs.writeFileSync(t, JSON.stringify(o)); fs.renameSync(t, f); }
// One consumer per result: 'routine' (a waiter that will do the normal post steps), 'late' (staged for the watcher) or 'discard'.
function claim(runId, who) { try { fs.writeFileSync(bgPath(runId, 'claim'), who, { flag: 'wx' }); return true; } catch (e) { return false; } }
function claimedBy(runId) { try { return fs.readFileSync(bgPath(runId, 'claim'), 'utf8'); } catch (e) { return null; } }
function touch(f) { try { const t = new Date(); fs.utimesSync(f, t, t); } catch (e) { try { fs.writeFileSync(f, ''); } catch (e2) {} } }
function ageSec(f) { try { return (Date.now() - fs.statSync(f).mtimeMs) / 1000; } catch (e) { return Infinity; } }
function procAlive(pid, match) {
  if (!pid) return false;
  try { process.kill(pid, 0); } catch (e) { return false; }
  if (!match) return true;
  try { return fs.readFileSync('/proc/' + pid + '/cmdline', 'utf8').indexOf(match) >= 0; } catch (e) { return true; }
}
function bgAlive(meta) { return !!(meta && procAlive(meta.pid, 'onroad-capture.js')); }
// release the run lock only when it is still this run's
function releaseLockIfOurs(runId) {
  const l = L.readLock(); if (!l || l.runId !== runId) return false;
  try { if (l.pid && procAlive(l.pid, 'http.server')) process.kill(l.pid); } catch (e) {}
  try { fs.unlinkSync(L.LOCK); return true; } catch (e) { return false; }
}

// ---------- 1069: one retry with backoff when opening the station page fails ----------
const RETRYABLE_NAV = /net::ERR_(TIMED_OUT|CONNECTION_(TIMED_OUT|RESET|CLOSED|REFUSED|FAILED)|NETWORK_CHANGED|INTERNET_DISCONNECTED|PROXY_CONNECTION_FAILED|TUNNEL_CONNECTION_FAILED|EMPTY_RESPONSE|NAME_NOT_RESOLVED|ADDRESS_UNREACHABLE)|timed? ?out/i;
async function navigateWithRetry(tab, url, res, log, sleep) {
  sleep = sleep || (ms => new Promise(r => setTimeout(r, ms)));
  try { return await tab.navigate(url); }
  catch (e) {
    if (!RETRYABLE_NAV.test(String(e && e.message))) throw e;
    const wait = NAV_BACKOFF_MS();
    if (res) res.navRetries = (res.navRetries || 0) + 1;
    if (log) log('opening the station page failed (' + String(e.message).slice(0, 60) + '); retrying once in ' + Math.round(wait / 1000) + ' s');
    await sleep(wait);
    return await tab.navigate(url);   // a second failure propagates (EXCEPTION:navigate failed ... after 1 retry)
  }
}

// ---------- per-route time limit: carry slow routes from the previous good history file ----------
function latestHistory(st, beforeMs, stationDate) {
  const days = [L.etDate(beforeMs), L.etDate(beforeMs - 86400000)];
  const files = [];
  days.forEach(d => { const dir = path.join(L.HISTORY, d); try { fs.readdirSync(dir).filter(f => f.indexOf(st + '-') === 0 && /\.json\.gz$/.test(f)).forEach(f => files.push(path.join(dir, f))); } catch (e) {} });
  let best = null;
  files.forEach(f => {
    let h; try { h = JSON.parse(zlib.gunzipSync(fs.readFileSync(f)).toString('utf8')); } catch (e) { return; }
    const at = Date.parse((h.meta || {}).capturedAt || '');
    if (!isFinite(at) || at >= beforeMs || (h.meta || {}).station !== st || (stationDate && h.meta.stationDate !== stationDate)) return;
    if (!best || at > best.at) best = { file: f, at, rec: h };
  });
  return best;
}
// capture: parsed capture JSON (mutated copy returned). Only CX routes without details are carried; stale details keep their ORIGINAL capturedAt,
// so the core computes the route exactly as of its last real read ("keep the previous values"). Returns {capture, carried, tooOld, source}.
function carryStale(opts) {
  const st = opts.station, c0 = opts.capture, capEnd = opts.capEnd, maxAge = (opts.maxAgeMin || STALE_MAX_MIN) * 60000;
  const cap = Object.assign({}, c0, { details: Object.assign({}, c0.details || {}) });
  const missing = (cap.routes || []).filter(r => !/^TX/i.test(r.routeCode) && !cap.details[r.routeCode]).map(r => r.routeCode);
  const out = { capture: cap, carried: [], tooOld: [], source: null, missing };
  if (!missing.length) return out;
  const h = latestHistory(st, capEnd, opts.stationDate);
  if (!h) { out.tooOld = missing.slice(); return out; }
  out.source = h.file;
  const hd = ((h.rec.capture || {}).details) || {};
  missing.forEach(code => {
    const d = hd[code], at = d && +d.capturedAt;
    if (!d || !(at > 1e11) || capEnd - at > maxAge) { out.tooOld.push(code); return; }
    cap.details[code] = Object.assign({}, d, { stale: true });
    out.carried.push(code);
  });
  cap.captureMeta = Object.assign({}, cap.captureMeta || {}, { staleCarried: out.carried.slice(), staleSource: path.basename(h.file) });
  return out;
}
// coverage: fresh = details read in THIS capture; stale = carried. Never publish when too little is fresh.
function coverage(cap) {
  const cx = (cap.routes || []).filter(r => !/^TX/i.test(r.routeCode));
  const fresh = cx.filter(r => cap.details && cap.details[r.routeCode] && !cap.details[r.routeCode].stale).length;
  const stale = cx.filter(r => cap.details && cap.details[r.routeCode] && cap.details[r.routeCode].stale).length;
  const n = cx.length;
  let refuse = null;
  if (!n) refuse = 'no CX routes in the capture';
  else if (fresh / n < MIN_FRESH_SHARE) refuse = 'fresh stop details for only ' + fresh + ' of ' + n + ' CX routes (need at least ' + Math.round(MIN_FRESH_SHARE * 100) + '% fresh; ' + stale + ' more could only be carried from the previous update)';
  else if ((fresh + stale) / n < L.MIN_DETAIL_SHARE) refuse = 'stop details for only ' + (fresh + stale) + ' of ' + n + ' CX routes (' + fresh + ' fresh + ' + stale + ' carried from the previous update; need at least ' + Math.round(L.MIN_DETAIL_SHARE * 100) + '%)';
  return { cx: n, fresh, stale, refuse };
}

// ---------- late results (staged for the watcher) ----------
function lateRecords(now) {
  const out = [], days = [L.etDate(now), L.etDate(now - 86400000)];
  days.forEach(d => { const dir = path.join(L.RUNS, d, 'bg'); try { fs.readdirSync(dir).filter(f => /\.late\.json$/.test(f)).forEach(f => { const r = readJson(path.join(dir, f)); if (r) { r._file = path.join(dir, f); out.push(r); } }); } catch (e) {} });
  return out;
}
// newer run started? (a prep logged after this run's prep, or the run lock now belongs to another on-road run)
function newerRunStarted(rec, now) {
  const lk = L.readLock();
  if (lk && lk.runId && lk.runId !== rec.runId && lk.kind !== 'discord' && L.lockFresh(lk, now)) return 'run ' + lk.runId + ' holds the lock';
  const days = [L.etDate(now), rec.runId.slice(0, 10)].filter((v, i, a) => a.indexOf(v) === i);
  for (const d of days) {
    let lines = []; try { lines = fs.readFileSync(path.join(L.RUNS, d, 'run-log.jsonl'), 'utf8').split('\n'); } catch (e) {}
    for (const ln of lines) { if (ln.indexOf('"event":"prep"') < 0) continue; let o; try { o = JSON.parse(ln); } catch (e) { continue; }
      if (o.runId && o.runId !== rec.runId && Date.parse(o.at) > rec.preppedAt && Date.parse(o.at) <= now) return 'run ' + o.runId + ' started at ' + o.at; }
  }
  return null;
}
function lateStatus(rec, now) {   // 'post' | 'discard:<why>' | 'wait'
  if (rec.status === 'posted' || rec.status === 'discarded') return 'done';
  if (!(rec.finishedAt <= rec.deadline)) return 'discard:finished after the next scheduled run started';
  const nr = newerRunStarted(rec, now); if (nr) return 'discard:a newer run started (' + nr + ')';
  if (rec.status === 'posting' && now - (rec.postingAt || 0) < POSTING_STALE_MIN * 60000) return 'wait';
  if (now - rec.finishedAt > 25 * 60000) return 'discard:older than 25 min';
  return 'post';
}
function setLate(rec, patch) { const f = rec._file; const o = Object.assign({}, rec, patch); delete o._file; writeJsonAtomic(f, o); return Object.assign(o, { _file: f }); }
function deleteCaptures(stations) {
  let n = 0; (stations || []).forEach(st => { try { fs.readdirSync(L.DOWNLOADS).filter(f => new RegExp('^lrts-' + st + '-live.*\\.json$').test(f)).forEach(f => { fs.unlinkSync(path.join(L.DOWNLOADS, f)); n++; }); } catch (e) {} });
  return n;
}

module.exports = { FG_SEC, CLAIM_GRACE_SEC, SLOT_MM, ROUTE_CAP_MS, STALE_MAX_MIN, MIN_FRESH_SHARE, NAV_BACKOFF_MS, RETRYABLE_NAV,
  runStartMs, nextSlotMs, slotDeadline, bgDir, bgPath, readJson, writeJsonAtomic, claim, claimedBy, touch, ageSec, procAlive, bgAlive, releaseLockIfOurs,
  navigateWithRetry, latestHistory, carryStale, coverage, lateRecords, newerRunStarted, lateStatus, setLate, deleteCaptures };
