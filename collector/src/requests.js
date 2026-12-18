'use strict';
// Site buttons, answered by the collector instead of Grok's 5-minute watchers (Grok: late-rts onroad-request-check.js and
// edv-map edv-charge-request-check.js). The page buttons still write one Google Form row to "BRDZ Late RTS Requests";
// once a minute we read that tab (gviz, read-only, the sheet is link-shared), decide with the same rules as Grok, append the
// status rows the page shows (RequestStatus on Late RTS Data, RefreshStatus on EDV Data) and queue the pull.
//   Late RTS "Update" in the on-road view (type refresh, mode live)   -> late-rts <station>
//   Late RTS "Update" in the pre-loadout view (mode pre)              -> late-rts-pre <station>
//   EDV "Refresh charge" (type edv-refresh, mode charge)              -> edv-charge <station>
//   EDV "Refresh map"    (mode full)                                  -> edv <station> with force
const path = require('path');
const { LEGACY } = require('./config');
const L = require(path.join(LEGACY, 'late-rts', 'pipeline', 'onroad-lib.js'));
const R = require(path.join(LEGACY, 'edv-map', 'pipeline', 'edv-refresh-lib.js'));
const S = L.S;
const PRE_RUNNING_FAIL_MIN = 30, RUNNING_FAIL_MIN = 20, SCHEDULE_MM = [15, 45], DEFER_TO_SCHEDULED_MIN = 5;

// Late RTS live Update requests. busy(st) = a late-rts pull for st is queued or running (it answers the request).
// Same rules as Grok's onroad-request-check.js. -> { marks: [[id,'refresh',st,date,status,iso,detail]], run: [st], lines }
function lateRtsPlan({ req, stat, snap, now, busy = () => false }) {
  const iso = new Date(now).toISOString(), marks = [], run = [], lines = [];
  const lastStat = {}; S.objects(stat).forEach(r => { if (r.request_id) lastStat[r.request_id] = r; });
  const runPre = [];
  L.ST_LIST.forEach(st => {
    const tz = L.TZ[st], today = L.parts(now, tz).date, w = L.windowStatus(st, now);
    // ---- pre-loadout Update requests (Grok, Dec 13 2026) ----
    const openPre = L.preRequests(req, stat, st, now).filter(q => q.date === today || q.expired);
    if (openPre.length) {
      const pw = L.preWindowStatus(st, now), preRow = (snap || []).slice(1).filter(r => r[0] === st && r[1] === today && r[2] === 'pre').pop();
      const pPulled = preRow ? Date.parse(String(preRow[3] || '')) : NaN;
      const markP = (q, status, detail) => marks.push([q.id, 'refresh', st, q.date, status, iso, detail]);
      let runP = false;
      openPre.forEach(q => {
        const cur = lastStat[q.id] && String(lastStat[q.id].status), curAt = lastStat[q.id] ? Date.parse(lastStat[q.id].status_at_iso) : NaN;
        if (q.expired) return markP(q, 'expired', 'not answered within ' + L.REFRESH_EXPIRE_MIN + ' min');
        if (isFinite(pPulled) && pPulled >= q.ms) return markP(q, 'done', 'answered by the pre-loadout update captured ' + L.clockTxt(pPulled, tz));
        if (cur === 'running') {
          if (isFinite(curAt) && now - curAt > PRE_RUNNING_FAIL_MIN * 60000) return markP(q, 'failed', 'the pre-loadout Update started ' + L.clockTxt(curAt, tz) + ' did not publish a new snapshot');
          return;
        }
        if (!pw.inWindow) return markP(q, 'rejected', pw.noRoute ? 'no-route day (' + pw.noRoute + ')' : 'outside pre-loadout Update hours (' + pw.windowTxt + ')');
        if (!preRow) return markP(q, 'rejected', 'no pre-loadout map yet today (it is built at 8:47 AM)');
        if (isFinite(pPulled) && q.ms - pPulled < L.MANUAL_MIN_GAP_MIN * 60000) return markP(q, 'rejected', 'updated ' + Math.max(0, Math.round((q.ms - pPulled) / 60000)) + ' min before the request (capture ' + L.clockTxt(pPulled, tz) + '); Update is allowed from ' + L.clockTxt(pPulled + L.MANUAL_MIN_GAP_MIN * 60000, tz));
        if (busy(st, 'pre')) { lines.push(`${st}: pre ${q.id} left for the pull already queued`); return; }
        runP = true; markP(q, 'running', 'pre-loadout Update: pulling Cortex now');
      });
      if (runP) runPre.push(st);
    }
    const open = L.liveRequests(req, stat, st, now).filter(q => q.date === today || q.expired);
    if (!open.length) return;
    const liveRow = (snap || []).slice(1).filter(r => r[0] === st && r[1] === today && r[2] === 'live').pop();
    const pulled = liveRow ? Date.parse(String(liveRow[3] || '')) : NaN;
    // the collector's own on-road pull for this station runs at :15 and :45 station time
    const lm = L.parts(now, tz).min, nextSched = SCHEDULE_MM.map(m => { let t = Math.floor(lm / 60) * 60 + m; if (t < lm) t += 60; return t; }).sort((a, b) => a - b)[0];
    const schedSoon = w.inWindow && nextSched - lm <= DEFER_TO_SCHEDULED_MIN && nextSched <= L.WINDOW[st][1];
    const mark = (q, status, detail) => marks.push([q.id, 'refresh', st, q.date, status, iso, detail]);
    let runIt = false;
    open.forEach(q => {
      const cur = lastStat[q.id] && String(lastStat[q.id].status), curAt = lastStat[q.id] ? Date.parse(lastStat[q.id].status_at_iso) : NaN;
      if (q.expired) return mark(q, 'expired', 'not answered within ' + L.REFRESH_EXPIRE_MIN + ' min');
      if (isFinite(pulled) && pulled >= q.ms) return mark(q, 'done', 'answered by the update captured ' + L.clockTxt(pulled, tz));
      if (cur === 'running') {
        if (isFinite(curAt) && now - curAt > RUNNING_FAIL_MIN * 60000) return mark(q, 'failed', 'the Update started ' + L.clockTxt(curAt, tz) + ' did not publish a new snapshot');
        return;
      }
      if (!w.inWindow) return mark(q, 'rejected', w.noRoute ? 'no-route day (' + w.noRoute + ')' : 'outside on-road hours (' + w.windowTxt + ')');
      if (isFinite(pulled) && q.ms - pulled < L.MANUAL_MIN_GAP_MIN * 60000) {
        const mins = Math.max(0, Math.round((q.ms - pulled) / 60000));
        return mark(q, 'rejected', 'updated ' + mins + ' min before the request (capture ' + L.clockTxt(pulled, tz) + '); Update is allowed from ' + L.clockTxt(pulled + L.MANUAL_MIN_GAP_MIN * 60000, tz));
      }
      if (busy(st, 'live')) { lines.push(`${st}: ${q.id} left for the pull already queued`); return; }
      if (schedSoon) { lines.push(`${st}: ${q.id} left for the scheduled pull at ${L.minTxt(nextSched)}`); return; }
      runIt = true; mark(q, 'running', 'Update: pulling Cortex now');
    });
    if (runIt) run.push(st);
  });
  return { marks, run, runPre, lines };
}

// Any open request of either kind? (cheap check on the Requests + status tabs before reading the big data tabs)
function anyOpen({ req, lrStat, edvStat, now }) {
  return L.ST_LIST.some(st => L.liveRequests(req, lrStat, st, now).length || L.preRequests(req, lrStat, st, now).length || R.openRequests(req, edvStat, st, now).length);
}

class RequestPoller {
  // read(sheetId, tab) -> rows; write(sheetId, ops, label); enqueue(job, st, trigger, opts); busy(job, st) -> bool
  constructor({ read = L.fetchTab, write, enqueue, busy = () => false, log = () => {}, dryRun = false }) {
    Object.assign(this, { read, write, enqueue, busy, log, dryRun }); this.handled = new Set();   // dry run: the status rows aren't written, so remember
  }
  async tick(now = Date.now()) {
    const [req, lrStat, edvStat] = await Promise.all([this.read(S.REQ_SHEET_ID, 'Requests'), this.read(S.SHEET_ID, 'RequestStatus'), this.read(R.E.SHEET_ID, R.STATUS_TAB)]);
    if (!req.length || String(req[0][1]).trim() !== 'request_id') throw new Error('Requests tab header not readable');
    if (!lrStat.length || lrStat[0][0] !== 'request_id') throw new Error('RequestStatus header not readable');
    if (!edvStat.length || edvStat[0][0] !== 'request_id') throw new Error('RefreshStatus header not readable');
    const fresh = q => !this.handled.has(q[0]);
    if (!anyOpen({ req, lrStat, edvStat, now })) return { idle: true };
    const out = { lateRts: null, edv: null };
    // Late RTS
    if (L.ST_LIST.some(st => L.liveRequests(req, lrStat, st, now).length || L.preRequests(req, lrStat, st, now).length)) {
      const snap = await this.read(S.SHEET_ID, 'Snapshots');
      const p = lateRtsPlan({ req, stat: lrStat, snap, now, busy: (st, m) => this.busy(m === 'pre' ? 'late-rts-pre' : 'late-rts', st) });
      const marks = p.marks.filter(fresh);
      p.lines.forEach(l => this.log('requests: late-rts ' + l));
      if (marks.length) {
        await this.write(S.SHEET_ID, [{ op: 'appendRows', tab: 'RequestStatus', values: marks }], 'late-rts-requests');
        this.log('requests: late-rts ' + marks.map(m => `${m[2]} ${m[0]}=${m[4]}`).join(', '));
        if (this.dryRun) marks.forEach(m => this.handled.add(m[0]));
      }
      const started = (st, pre) => marks.some(m => m[2] === st && m[4] === 'running' && /^pre-loadout/.test(m[6]) === pre);
      p.runPre.filter(st => started(st, true)).forEach(st => this.enqueue('late-rts-pre', st, 'button'));
      p.run.filter(st => started(st, false)).forEach(st => this.enqueue('late-rts', st, 'button'));
      out.lateRts = p;
    }
    // EDV
    if (L.ST_LIST.some(st => R.openRequests(req, edvStat, st, now).length)) {
      const [d5, d4] = await Promise.all([this.read(R.E.SHEET_ID, 'DII5'), this.read(R.E.SHEET_ID, 'DII4')]);
      const p = R.plan({ req, stat: edvStat, tabs: { DII5: d5, DII4: d4 }, now });
      const marks = p.marks.filter(fresh);
      p.lines.forEach(l => this.log('requests: edv ' + l));
      if (marks.length) {
        await this.write(R.E.SHEET_ID, [{ op: 'appendRows', tab: R.STATUS_TAB, values: marks }], 'edv-requests');
        this.log('requests: edv ' + marks.map(m => `${m[1]} ${m[0]} ${m[3]}=${m[4]}`).join(', '));
        if (this.dryRun) marks.forEach(m => this.handled.add(m[0]));
      }
      for (const st of Object.keys(p.run)) {
        if (!marks.some(m => m[1] === st && m[4] === 'running')) continue;
        if (p.run[st] === 'full') this.enqueue('edv', st, 'button', { force: true });
        else this.enqueue('edv-charge', st, 'button');
      }
      out.edv = p;
    }
    return out;
  }
  // After a button pull: if it published nothing, mark that station's running requests failed now (with the reason)
  // instead of leaving the page on "pulling Cortex now" until the 20/25/50-minute timeout. A success is marked done by the next tick.
  async answer(job, st, r, now = Date.now()) {
    if (r && (r.snap || r.row)) return;
    const reason = (r && (r.refused || r.error)) || 'the pull did not finish', iso = new Date(now).toISOString();
    const edv = !/^late-rts/.test(job), pre = job === 'late-rts-pre', sheet = edv ? R.E.SHEET_ID : S.SHEET_ID, tab = edv ? R.STATUS_TAB : 'RequestStatus';
    const stat = await this.read(sheet, tab);
    const running = R.runningFor(stat, st).filter(s => edv ? String(s.mode) === (job === 'edv' ? 'full' : 'charge') : String(s.type) === 'refresh' && /^pre-loadout/.test(String(s.detail)) === pre);
    const rows = running.filter(s => !this.handled.has(s.request_id + ':failed')).map(s => edv
      ? [s.request_id, st, s.date, s.mode, 'failed', iso, reason]
      : [s.request_id, 'refresh', st, s.date, 'failed', iso, reason]);
    if (this.dryRun) { rows.forEach(x => this.handled.add(x[0] + ':failed')); }
    if (!rows.length) return;
    await this.write(sheet, [{ op: 'appendRows', tab, values: rows }], (edv ? 'edv' : 'late-rts') + '-requests');
    this.log(`requests: ${job} ${st} failed (${reason}): ${rows.map(x => x[0]).join(', ')}`);
  }
}

module.exports = { lateRtsPlan, anyOpen, RequestPoller, L, R, S };
