#!/usr/bin/env node
'use strict';
// BRDZ collector: one browser, one queue, a fixed timetable.
//   node src/main.js                 run forever (the Mac mini keeps this running)
//   node src/main.js --once dvic DII4    run one job now and exit (testing, or a manual re-check)
const fs = require('fs'), path = require('path');
const envFile = path.join(__dirname, '..', '.env');
if (fs.existsSync(envFile)) process.loadEnvFile(envFile);
const { STATIONS, TIMETABLE, home, env } = require('./config');
const { Queue } = require('./queue');
const { dueSlots } = require('./schedule');
const { Browser } = require('./browser');
const { Sink } = require('./sink');
const JOBS = { dvic: require('./jobs/dvic'), 'late-rts': require('./jobs/late-rts'), 'late-rts-pre': { run: o => require('./jobs/late-rts').runPre(o) }, 'morning-count': require('./jobs/morning-count'), 'van-affinity': require('./jobs/van-affinity'), edv: require('./jobs/edv'), 'edv-charge': { run: o => require('./jobs/edv').chargeRefresh(o) }, 'fleetos-keepalive': require('./jobs/fleetos-keepalive'), roster: require('./jobs/roster'), 'pace-history': require('./jobs/pace-history'), 'lifetime-routes': require('./jobs/lifetime-routes'), 'hr-swaps': require('./jobs/hr-swaps'), 'hr-callouts': require('./jobs/hr-callouts'), 'schedule-history': require('./jobs/schedule-history'), reminders: require('./jobs/reminders'), 'van-history': require('./jobs/van-history'), 'love-letter': require('./jobs/love-letter'), 'offer-routes': require('./jobs/offer-routes'), 'dvic-phones': { run: o => require('./dvic-texts').readPhones(o) }, 'day-of-ops': require('./jobs/day-of-ops'), 'reminders-cdf': { run: o => require('./jobs/reminders').recheck(o) }, 'eff-morning': { run: o => require('./jobs/efficiency').morning(o) }, 'eff-signups': { run: o => require('./jobs/efficiency').signups(o) }, 'eff-eod': { run: o => require('./jobs/efficiency').eod(o) }, 'ninemo-weekly': require('./jobs/ninemo-weekly'), 'ninemo-refresh': { run: o => require('./jobs/ninemo-weekly').run({ ...o, refresh: true }) } };

// HR jobs (moved from Grok's Emeth), kept here so other job additions don't collide with them.
Object.assign(JOBS, { 'hr-swap-exec': require('./jobs/hr-swap-exec'), 'hr-writeups-exec': require('./jobs/hr-writeups-exec'),
  'hr-writeup-texts': { run: o => require('./jobs/hr-writeups-exec').texts(o) },
  'hr-term': require('./jobs/hr-term'), 'hr-drivers': { run: o => require('./jobs/hr-term').drivers(o) } });

// Weekly Ops Manager report email (Mon 6 AM ET).
Object.assign(JOBS, { 'ops-report': require('./jobs/ops-report'), 'ops-report-pull': { run: o => require('./jobs/ops-report').pull(o) } });

// Daily Dispatcher checklist report: --once only builds the page (nothing sent); real sends follow dispatch's Submit, polled below.
JOBS['dispatch-report'] = { run: o => require('./dispatch-report').preview(o) };
JOBS['dispatch-week'] = require('./jobs/dispatch-week');
// Netradyne hits -> Safety Downgrades (HR) on the site.
JOBS['safety-feed'] = require('./jobs/safety-feed');

const DATA_DIR = home(env('DATA_DIR', '~/brdz-collector/data'));
fs.mkdirSync(DATA_DIR, { recursive: true, mode: 0o700 });
const logFile = path.join(DATA_DIR, 'collector.log');
function log(...m) { const line = new Date().toISOString() + ' ' + m.join(' '); console.log(line); try { fs.appendFileSync(logFile, line + '\n'); } catch (e) {} }

// Raw captures hold driver names: keep them private and only for 14 days.
function archive(name, obj) {
  const day = new Date().toISOString().slice(0, 10), dir = path.join(DATA_DIR, 'captures', day);
  fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
  fs.writeFileSync(path.join(dir, new Date().toISOString().slice(11, 19).replace(/:/g, '') + '-' + name), JSON.stringify(obj), { mode: 0o600 });
}
function pruneCaptures() {
  const root = path.join(DATA_DIR, 'captures'); if (!fs.existsSync(root)) return;
  const cutoff = new Date(Date.now() - 14 * 86400000).toISOString().slice(0, 10);
  for (const d of fs.readdirSync(root)) if (d < cutoff) fs.rmSync(path.join(root, d), { recursive: true, force: true });
}

const firedFile = path.join(DATA_DIR, 'fired.json');
function loadFired() { try { return new Set(JSON.parse(fs.readFileSync(firedFile, 'utf8'))); } catch (e) { return new Set(); } }
function saveFired(set) {
  const keep = new Date(Date.now() - 2 * 86400000).toISOString().slice(0, 10);
  const arr = [...set].filter(k => k.split(':')[2] >= keep); fs.writeFileSync(firedFile, JSON.stringify(arr));
}

const browser = new Browser({ profileDir: home(env('CHROME_PROFILE_DIR', '~/brdz-collector/chrome-profile')), executablePath: env('CHROME_PATH'), headless: env('HEADLESS') === '1', log });
const sink = new Sink({ url: env('SINK_URL'), key: env('SINK_KEY'), dryRun: env('DRY_RUN', '1') !== '0', dataDir: DATA_DIR, log });
const queue = new Queue({ log });

const TIME_LIMIT_MIN = { dvic: 8, 'late-rts': 15, 'morning-count': 4, 'van-affinity': 5, edv: 8, 'fleetos-keepalive': 2, roster: 10, 'pace-history': 3, 'lifetime-routes': 8, 'hr-swaps': 10, 'hr-callouts': 6, 'edv-charge': 4, 'schedule-history': 6, 'late-rts-pre': 12, reminders: 15, 'van-history': 3, 'love-letter': 15, 'offer-routes': 20, 'dvic-phones': 4, 'day-of-ops': 3, 'reminders-cdf': 2, 'eff-morning': 12, 'eff-signups': 3, 'eff-eod': 1, 'ninemo-weekly': 5, 'ninemo-refresh': 5 };
Object.assign(TIME_LIMIT_MIN, { 'hr-swap-exec': 10, 'hr-writeups-exec': 20, 'hr-writeup-texts': 5, 'hr-term': 40, 'hr-drivers': 4, 'ops-report': 10, 'ops-report-pull': 10, 'dispatch-week': 3, 'safety-feed': 6 });
// opts: extra job options (e.g. force), and onResult(r) for button runs (marks the request failed when the pull gave nothing).
function enqueue(job, station, trigger, slot, opts = {}) {
  const { onResult, ...extra } = opts;
  return queue.add(`${job}:${station}`, async () => {
    let r;
    try { r = await JOBS[job].run({ browser, sink, station, trigger, log, archive, slot, dataDir: DATA_DIR, ...extra }); }
    catch (e) { r = { error: e.message }; throw e; }
    finally { if (onResult) await Promise.resolve(onResult(r || {})).catch(e => log('request status: ' + e.message)); }
    if (r && r.signIn) log('*** CORTEX SIGN-IN NEEDED: open the collector Chrome window on the Mac mini and sign in. ***');
  }, { timeoutMs: (TIME_LIMIT_MIN[job] || 8) * 60000 });
}

async function main() {
  const a = process.argv.slice(2);
  if (a[0] === '--signin') {   // opens Cortex in the collector's own Chrome and waits (up to 15 min) for a person to sign in
    const tab = await browser.openTab(), fleetos = a[1] === 'fleetos';
    const SITE = fleetos ? { name: 'Rivian FleetOS', url: 'https://business.rivian.com/vehicles/tracker', host: 'business.rivian.com', ok: p => /^\/vehicles/.test(p) }
      : { name: 'Cortex', url: 'https://logistics.amazon.com/operations/execution/dv', host: 'logistics.amazon.com', ok: p => !/signin|\/ap\/|login/i.test(p) };
    await tab.goto(SITE.url);
    console.log(`Chrome is open on ${SITE.name}. Sign in there; this waits up to 15 minutes.`);
    const t0 = Date.now(); let ok = false;
    while (Date.now() - t0 < 15 * 60000) {
      await new Promise(r => setTimeout(r, 3000));
      let u; try { u = new URL(tab.url()); } catch (e) { continue; }
      if (u.host === SITE.host && SITE.ok(u.pathname)) { ok = true; break; }
    }
    await new Promise(r => setTimeout(r, 5000));
    if (ok && fleetos) await new Promise(r => setTimeout(r, 25000));   // let FleetOS finish its sign-in redirects and save the session
    console.log(ok ? `SIGNED IN: ${SITE.name} is open in the collector profile.` : 'NOT SIGNED IN after 15 minutes.');
    await browser.close(); return;
  }
  if (a[0] === '--check-sink') {   // reads one row from each sheet the collector uses; writes nothing
    const { SHEETS } = require('./config');
    const S = require(require('path').join(require('./config').LEGACY, 'late-rts', 'pipeline', 'sheet-store.js'));
    const checks = [['DVIC Data', SHEETS.dvic, 'Status'], ['Late RTS Data', SHEETS.lateRts, 'Snapshots'], ['Driver scorecard', S.SCORECARD_ID, 'Drivers'], ['DII5 sign-out', S.SIGNOUT.DII5, 'TODAY'], ['DII4 sign-out', S.SIGNOUT.DII4, 'TODAY'],
      ['Morning Count', SHEETS.morningCount, 'DII5'], ['Van Affinity', SHEETS.vanAffinity, 'Fleet'], ['Van Affinity', SHEETS.vanAffinity, 'VanHistory'], ['EDV Data', SHEETS.edv, 'DII5'],
      ['Late RTS Data', SHEETS.lateRts, 'RosterInputs'], ['Late RTS Data', SHEETS.lateRts, 'PaceHistory'], ['Late RTS Data', SHEETS.lateRts, 'LifetimeRoutes']];
    for (const [name, id, tab] of checks) {
      try { const v = await sink.read(id, tab); console.log(`OK   ${name} / ${tab}: ${v.length} rows, header: ${(v[0] || []).slice(0, 4).join(', ')}`); }
      catch (e) { console.log(`FAIL ${name} / ${tab}: ${e.message}`); }
    }
    return;
  }
  if (a[0] === '--check-slack') {   // read-only: newest xlsx of the last 2 days per EDV channel -> download, read miles, delete. Prints counts only.
    const fs = require('fs'), path = require('path'), { Slack } = require('./slack'), EDV = require('./jobs/edv'), { parts } = require('./time');
    const slack = new Slack({ token: env('SLACK_BOT_TOKEN') });
    for (const st of ['DII5', 'DII4']) {
      try {
        const files = (await slack.filesSince(EDV.CHANNEL[st], Date.now() - 2 * 86400000)).filter(f => f.filetype === 'xlsx' || /\.xlsx$/i.test(f.name));
        if (!files.length) { console.log(`${st}: no xlsx in the last 2 days`); continue; }
        const f = files[0], day = parts(f.postedMs, STATIONS[st].tz).date;
        fs.mkdirSync(path.join(DATA_DIR, 'edv'), { recursive: true, mode: 0o700 });
        const dir = fs.mkdtempSync(path.join(DATA_DIR, 'edv', 'chk-'));
        try { const p = await slack.download(f, dir); const m = EDV.readMiles(st, [p], day);
          console.log(`${st}: ${files.length} xlsx; newest posted ${f.postedAt}: ` + (m.ok ? `OK, ${m.rows.length} rows, ${m.rows.filter(r => /electric/i.test(r.svc)).length} EDV, sheet "${m.sheet}"` : (m.notYet ? 'not yet: ' : 'REFUSED: ') + m.reason)); }
        finally { fs.rmSync(dir, { recursive: true, force: true }); }
      } catch (e) { console.log(`${st}: FAIL ${e.message}`); }
    }
    return;
  }
  if (a[0] === '--once') {
    const job = a[1], st = a[2];
    if (!JOBS[job] || !STATIONS[st]) { console.error('usage: --once <' + Object.keys(JOBS).join('|') + '> <DII4|DII5>'); process.exit(2); }
    enqueue(job, st, 'manual'); await queue.drain(); await browser.close(); return;
  }
  log(`collector started (${sink.dryRun ? 'DRY RUN, nothing written to sheets' : 'writing to sheets'})`);
  const fired = loadFired();
  const tick = () => {
    for (const s of dueSlots(TIMETABLE, STATIONS, Date.now(), fired)) { fired.add(s.key); enqueue(s.job, s.station, 'auto', s.slot); log(`due: ${s.key}`); }
    saveFired(fired);
  };
  tick(); setInterval(tick, 30000);
  // HR: the Shift Swaps "Check Discord" button. The HR web app (1.7.0, SWAP_SCAN_WEBHOOK_URL=poll) marks the scan 'running';
  // we look once a minute and queue hr-swaps. Only when HR_URL / HR_ROBOT_KEY are set.
  const { hrContext } = require('./hr/context'); const { hr } = hrContext({ dataDir: DATA_DIR, log });
  if (hr.configured() && env('HR_POLL', '1') !== '0') {
    let lastScan = '';
    const poll = async () => {
      try { const w = await hr.call('robotWork'); const s = w.scan || {};
        if (s.state === 'running' && s.startedAt && s.startedAt !== lastScan) { lastScan = s.startedAt; log(`hr: scan requested by ${s.triggeredBy || 'Shift Swaps page'}`); enqueue('hr-swaps', 'DII5', 'button'); }
      } catch (e) { if (!/Unknown action/.test(e.message)) log('hr poll: ' + e.message); }
    };
    setInterval(poll, 60000);
    // Swap decisions (Approve / Deny on the dashboard): look every 2 minutes, 6 AM - 11:30 PM ET, and queue the executor when
    // anything decided is still to do (replaces Grok's decide webhook and its 20-minute fallback).
    const { parts } = require('./time');
    setInterval(async () => {
      const p = parts(Date.now(), STATIONS.DII5.tz); if (p.mins < 360 || p.mins > 1410) return;
      try { const l = await hr.list('swaps'); if ((l.items || []).length) enqueue('hr-swap-exec', 'DII5', 'decided'); }
      catch (e) { log('hr decide poll: ' + e.message); }
      // Reminder texts queued on the Write-Ups Unsigned tab (replaces Grok's text-sender webhook), 8 AM - 9 PM ET only.
      if (p.mins >= 480 && p.mins <= 1260) {
        try { const u = await hr.call('robotListUnsigned', { textStatuses: ['Queued'] }); if ((u.items || []).some(i => !i.dismissed)) enqueue('hr-writeup-texts', 'DII5', 'queued'); }
        catch (e) { log('hr text poll: ' + e.message); }
      }
    }, 120000);
    // Termination Rationale requests (replaces Grok's TERM webhook): look every 5 minutes, 6 AM - 11:30 PM ET; one request per run.
    setInterval(async () => {
      const p = parts(Date.now(), STATIONS.DII5.tz); if (p.mins < 360 || p.mins > 1410 || queue.has('hr-term:DII5')) return;
      try { const t = await hr.call('robotTermList', { statuses: ['Queued'] }); if ((t.items || []).length) enqueue('hr-term', 'DII5', 'queued'); }
      catch (e) { log('hr term poll: ' + e.message); }
    }, 300000);
  }
  // Offer Forecast Refresh button: the BRDZ Robot web app marks the Cortex route pull 'requested'; checked once a minute, 7 AM to midnight ET.
  if (require('./jobs/offer-routes').keys().ok && env('OFFER_POLL', '1') !== '0') {
    const OR = require('./jobs/offer-routes'); const { parts } = require('./time'); let lastRid = '';
    setInterval(async () => {
      if (parts(Date.now(), 'America/New_York').mins < 7 * 60) return;
      try { const rid = await OR.pollRequest(); if (rid && rid !== lastRid && !queue.has('offer-routes:DII5')) { lastRid = rid; log(`offer-routes: Refresh requested (${rid})`); enqueue('offer-routes', 'DII5', 'button', null, { requestId: rid }); } }
      catch (e) { log('offer-routes poll: ' + e.message.slice(0, 120)); }
    }, 60000);
  }
  // Site buttons (Late RTS Update, EDV Refresh charge / Refresh map): checked once a minute, 7 AM to midnight ET.
  if (env('REQUEST_POLL', '1') !== '0') {
    const { RequestPoller } = require('./requests'); const { parts } = require('./time');
    const poller = new RequestPoller({ write: (id, ops, label) => sink.write(id, ops, label), dryRun: sink.dryRun, log,
      busy: (job, st) => queue.has(`${job}:${st}`),
      enqueue: (job, st, trigger, o = {}) => enqueue(job, st, trigger, null, { ...o, onResult: r => poller.answer(job, st, r) }) });
    let polling = false;
    setInterval(async () => {
      const h = parts(Date.now(), 'America/New_York').mins; if (h < 7 * 60 || polling) return;
      polling = true; try { await poller.tick(); } catch (e) { log('requests: ' + e.message); } finally { polling = false; }
    }, 60000);
  }
  // DVIC under-90 texts (dispatch's "Send text" button): once a minute 10:00 AM-3:30 PM ET, only with DVIC_TEXTS=live.
  if (env('DVIC_TEXTS') === 'live') {
    const DT = require('./dvic-texts'), { parts } = require('./time'); let busyTexts = false;
    log('dvic-texts: LIVE (texts go to drivers from the Quo Operations line)');
    setInterval(async () => {
      const m = parts(Date.now(), 'America/New_York').mins; if (m < 10 * 60 || m > 15 * 60 + 30 || busyTexts) return;
      busyTexts = true;
      try { await DT.tick({ dataDir: DATA_DIR, sink, log, enqueuePhones: () => enqueue('dvic-phones', 'DII5', 'texts') }); }
      catch (e) { log('dvic-texts: ' + e.message); } finally { busyTexts = false; }
    }, 60000);
  }
  // Pace Check texts (dispatch's Send on the Pace Check page): once a minute 12:00-11:55 PM ET, only with PACE_TEXTS=live.
  if (env('PACE_TEXTS') === 'live') {
    const PT = require('./pace-texts'), { parts } = require('./time'), Lr = require('./requests').L; let busyPace = false;
    log('pace-texts: LIVE (texts go to drivers from the Quo Operations line)');
    setInterval(async () => {
      const m = parts(Date.now(), 'America/New_York').mins; if (m < 12 * 60 || busyPace) return;
      busyPace = true;
      try { await PT.tick({ dataDir: DATA_DIR, read: Lr.fetchTab, sink, log, enqueuePhones: () => enqueue('dvic-phones', 'DII5', 'texts') }); }
      catch (e) { log('pace-texts: ' + e.message); } finally { busyPace = false; }
    }, 60000);
    setInterval(() => PT.prune(DATA_DIR), 6 * 3600000);
  }
  // Driver Reminder texts (dispatch's Text / Re-check CDF on the Driver Reminders page): once a minute 10:30 AM-8:00 PM ET.
  // Practice (records what would be sent, sends nothing) unless REMINDER_TEXTS=live. REMINDER_TEXTS=off stops it.
  if (env('REMINDER_TEXTS', 'practice') !== 'off') {
    const RT = require('./reminder-texts'), { parts } = require('./time'), Lr = require('./requests').L; let busyRem = false;
    log('reminder-texts: ' + (env('REMINDER_TEXTS') === 'live' ? 'LIVE (texts go to drivers from the Quo Operations line)' : 'practice mode (nothing is sent)'));
    setInterval(async () => {
      const m = parts(Date.now(), 'America/New_York').mins; if (m < 10 * 60 + 30 || m > 20 * 60 || busyRem) return;
      busyRem = true;
      try { await RT.tick({ dataDir: DATA_DIR, read: Lr.fetchTab, sink, log, enqueue: (job, st) => enqueue(job, st, 'button'), enqueuePhones: () => enqueue('dvic-phones', 'DII5', 'texts') }); }
      catch (e) { log('reminder-texts: ' + e.message); } finally { busyRem = false; }
    }, 60000);
    setInterval(() => RT.prune(DATA_DIR), 6 * 3600000);
  }
  // Dispatcher checklist Submit (Clifford, 2026-12-21): once a minute; each station's submitted day -> one email + a short text. Off unless DISPATCH_REPORT=live.
  if (env('DISPATCH_REPORT') === 'live') {
    const DR = require('./dispatch-report'); let busyReport = false;
    log('dispatch-report: LIVE (emails the Dispatcher checklist report after Submit)');
    setInterval(async () => {
      if (busyReport) return;
      busyReport = true; try { await DR.tick({ dataDir: DATA_DIR, sink, log }); } catch (e) { log('dispatch-report: ' + e.message); } finally { busyReport = false; }
    }, 60000);
  }
  pruneCaptures(); setInterval(pruneCaptures, 6 * 3600000);
  const stop = async () => { log('collector stopping'); await browser.close(); process.exit(0); };
  process.on('SIGINT', stop); process.on('SIGTERM', stop);
}
main().catch(e => { log('collector crashed: ' + e.stack); process.exit(1); });
