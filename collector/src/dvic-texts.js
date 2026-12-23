'use strict';
// DVIC under-90 texts (Grok/Lucy watcher, SENDER-ROUTINE.md). Dispatch presses "Send text" on the DVIC page -> a Form row on
// "BRDZ DVIC Requests"; once a minute 10:00 AM-3:30 PM ET we run Grok's own sender/send-check.js (same rules: 2-a-day limit,
// expiry, local claim BEFORE any send, never re-sent), append its RequestStatus rows, send each claimed text from the Quo
// Operations line to the driver's personal phone, then run sender/send-record.js.
// Personal phones: Cortex Administration > Associates, read once a day in the collector's browser (job dvic-phones), kept only
// in DATA_DIR/dvic-private (0700/0600). Phone numbers and message bodies are never logged.
// Sends only when DVIC_TEXTS=live in .env (Clifford's OK). Otherwise the poller does nothing at all (no claims, no rows).
const fs = require('fs'), path = require('path'), cp = require('child_process');
const { LEGACY, env } = require('./config');
const DIR = path.join(LEGACY, 'dvic');
const ORIGIN = 'https://logistics.amazon.com', CO = '46b0bb24-be3c-42d9-8fac-125a799bfdd8';
const URL_ASSOC = ORIGIN + '/workforce?pageId=da_console_associates&station=ALL&companyId=' + CO + '&tabId=da-console-associates-tab';
const QUO_URL = 'https://api.quo.com/v1/messages', OPERATIONS_LINE = 'PNX0ANYmnR';
const sleep = ms => new Promise(r => setTimeout(r, ms));

function privDir(dataDir) { const d = path.join(dataDir, 'dvic-private'); fs.mkdirSync(d, { recursive: true, mode: 0o700 }); return d; }
function store(dataDir) { process.env.DVIC_PRIVATE = privDir(dataDir); process.env.DVIC_NO_PACE_STASH = '1'; return require(path.join(DIR, 'sender', 'store.js')); }
function script(dataDir, rel, args = []) {
  const r = cp.spawnSync(process.execPath, [path.join(DIR, rel)].concat(args), { cwd: DIR, encoding: 'utf8', timeout: 120000, env: Object.assign({}, process.env, { DVIC_PRIVATE: privDir(dataDir), DVIC_NO_PACE_STASH: '1' }) });
  return { code: r.status, out: String(r.stdout || '') + String(r.stderr || '') };
}
const fileOf = (out, tag) => out.split('\n').filter(l => l.startsWith(tag + ': ')).map(l => l.slice(tag.length + 2).split(' (')[0].trim());

// Job: today's personal phones from Cortex Associates (Grok's dvic-associates.js, in the collector's own browser). Read only.
async function readPhones({ browser, log = () => {}, dataDir, now = Date.now(), origin = ORIGIN, budgetSec = 90 }) {
  const S = store(dataDir), day = S.etDay(now), fname = 'personal-phones-' + day + '.json';
  const have = S.readJson(fname, null);
  if (have && have.associates && have.associates.length && have.complete === true) return { ok: true, cached: true };
  const att = S.readJson('associates-attempt-' + day + '.json', { last: 0, n: 0 });
  if (att.last && now - att.last < 8 * 60000) return { later: true };
  S.writeJson('associates-attempt-' + day + '.json', { last: now, n: att.n + 1 });
  const tab = await browser.openTab({ initScript: fs.readFileSync(path.join(DIR, 'pipeline', 'associates-sniffer.js'), 'utf8') });
  try {
    await tab.goto(URL_ASSOC.replace(ORIGIN, origin));
    const end = Date.now() + budgetSec * 1000; let seen = false;
    while (Date.now() < end) {
      await sleep(2000);
      if (tab.signInWall()) { log('dvic-phones: Cortex sign-in needed'); return { signIn: true }; }
      const v = await tab.evaluate('window.__dvAssocSeen ? window.__dvAssocSeen() : null').catch(() => null);
      if (v && JSON.parse(v).seen) { seen = true; await sleep(2500); break; }
    }
    let loadFailed = false;
    if (seen) await tab.evaluate('window.__dvAssocLoad(' + JSON.stringify(CO) + ',' + JSON.stringify(['ALL', 'DII4', 'DII5']) + ')').catch(() => { loadFailed = true; });
    const v = await tab.evaluate('window.__dvAssoc ? window.__dvAssoc() : null').catch(() => null), data = v ? JSON.parse(v) : null;
    await tab.evaluate('window.__dvAssocCleanup && window.__dvAssocCleanup()').catch(() => {});
    if (!seen || !data || !data.rows) { log('dvic-phones: the Associates list did not load'); return { error: 'Associates list did not load' }; }
    const list = (data.associates || []).filter(x => x.tid), named = list.filter(x => x.name);
    if (!named.length) { log('dvic-phones: no name field; row fields: ' + (data.keys || []).join(',')); return { error: 'no names' }; }
    const associates = named.filter(x => S.normalizePhone(x.phone)).map(x => ({ tid: x.tid, name: x.name, phone: S.normalizePhone(x.phone), status: x.status || '', station: x.station || '' }));
    const fx = data.fetched || {}, stations = {};
    ['DII4', 'DII5'].forEach(st => { stations[st] = { associates: list.filter(x => x.station === st).length, withPhone: associates.filter(x => x.station === st).length }; });
    const complete = !loadFailed && ['ALL', 'DII4', 'DII5'].every(st => fx[st] && fx[st].ok && fx[st].n > 0) && list.length >= (fx.ALL ? fx.ALL.n : 1);
    S.writeJson(fname, { day, updatedAt: now, rows: data.rows, complete, stations, associates });
    log(`dvic-phones: ${data.rows} rows, ${associates.length} with a personal phone (DII4 ${stations.DII4.withPhone}, DII5 ${stations.DII5.withPhone}); ${complete ? 'complete' : 'INCOMPLETE'}`);
    return { ok: true, complete };
  } finally { await tab.close(); }
}

async function quoSend({ to, content }, { key = env('QUO_API_KEY'), fetchImpl = globalThis.fetch } = {}) {
  if (!key) return 'error: QUO_API_KEY not set';
  try {
    const r = await fetchImpl(QUO_URL, { method: 'POST', headers: { authorization: key, 'content-type': 'application/json' }, body: JSON.stringify({ from: OPERATIONS_LINE, to: [to], content }) });
    if (r.status === 202 || r.ok) return 'ok';
    const t = await r.text().catch(() => ''); return 'error: HTTP ' + r.status + ' ' + t.slice(0, 200);
  } catch (e) { return 'error: ' + String(e.message || e).slice(0, 200); }
}

// One sender pass. sink.write(DATA_ID, appendRows RequestStatus). enqueuePhones() when today's phone list is missing.
async function tick({ dataDir, sink, log = () => {}, enqueuePhones = () => {}, send = quoSend, live = env('DVIC_TEXTS') === 'live' }) {
  if (!live) return { off: true };
  const S = store(dataDir);
  const appendFrom = async out => { for (const f of fileOf(out, 'SHEET ROWS')) { const rows = JSON.parse(fs.readFileSync(f, 'utf8')); if (rows.length) await sink.write(S.DATA_ID, [{ op: 'appendRows', tab: 'RequestStatus', values: rows }], 'dvic-text-status'); } };
  const c = script(dataDir, 'sender/send-check.js');
  const notes = c.out.split('\n').filter(l => /^(NOTE|BUSY|SHEETS NOT|REQUESTS SHEET|send-check failed)/.test(l));
  notes.forEach(l => log('dvic-texts: ' + S.scrub(l, 160)));
  await appendFrom(c.out);                                               // RequestStatus rows FIRST (sending / rejected / ...)
  if (/^PHONES MISSING/m.test(c.out)) enqueuePhones();
  let sent = 0, failed = 0;
  for (const waveF of fileOf(c.out, 'SEND WAVE')) {
    const wave = JSON.parse(fs.readFileSync(waveF, 'utf8')), resF = waveF.replace('/wave-', '/results-');
    let results = {}; try { results = JSON.parse(fs.readFileSync(resF, 'utf8')); } catch (e) {}
    if (wave.from !== S.QUO.from) throw new Error('wave is not from the Operations number');
    for (const call of wave.calls) {
      if (results[call.request_id] !== undefined) continue;                // never twice
      let v;
      if (!/^\+1[2-9]\d{9}$/.test(call.to) || typeof call.content !== 'string' || call.content.length < 10 || call.content.length > 480) v = 'error: bad wave entry (invalid)';
      else v = await send({ to: call.to, content: call.content });
      results[call.request_id] = v; fs.writeFileSync(resF, JSON.stringify(results), { mode: 0o600 });
      if (v === 'ok') sent++; else failed++;
    }
    const rec = script(dataDir, 'sender/send-record.js', [waveF, resF]);
    log('dvic-texts: ' + S.scrub((rec.out.split('\n').find(l => /^RECORD/.test(l)) || 'recorded'), 160));
    await appendFrom(rec.out);
    try { fs.unlinkSync(resF); } catch (e) {}
  }
  if (sent || failed) log(`dvic-texts: ${sent} sent, ${failed} not sent`);
  return { sent, failed, phonesMissing: /^PHONES MISSING/m.test(c.out) };
}
module.exports = { readPhones, tick, quoSend, fileOf, URL_ASSOC };
