/* =====================================================================
 * CortexPull.gs — Offer Forecast "routes from Cortex": status, on-demand request, and snapshot. (BRDZ Robot project, brdzstummec@gmail.com)
 *   GET  ?key=…&action=cortexPull       -> current pull status (the status line under Refresh polls this)
 *   POST {type:'cortexPullRequest'}     -> Refresh button: starts a pull by POSTing the webhook of the "Cortex route pull (on demand)" routine
 *   POST {type:'cortexPullReport'}      -> the box job reports running / done / partial / failed + a snapshot of what it wrote
 * The route numbers are NOT written here. The box job writes them to the Offer Forecast through the EXISTING Offer Forecast web app
 * (type:'routes', the call the Chrome extension already makes) so Data!A1 and the Weekly Routes tab stay consistent. This file only keeps
 * the status record, an audit snapshot tab ("Cortex Routes") and a log tab ("Cortex Pull Log") in BRDZ Ops Center Data.
 *
 * Script Properties (Project Settings):
 *   CORTEX_WEBHOOK_URL      REQUIRED for Refresh. The webhook URL of the on-demand routine (from the routine panel).
 *   CORTEX_WEBHOOK_SECRET   REQUIRED for Refresh. The routine's sender key (from the routine panel). Never put it in page code.
 *   CORTEX_WEBHOOK_HEADER   optional, default "Authorization".
 *   CORTEX_WEBHOOK_SCHEME   optional, default "Bearer" (header value = "Bearer <secret>"). Set to "none" to send the raw secret.
 * The request sent to the webhook: POST, Content-Type application/json, body
 *   {"event":"cortex-route-pull","requestId":"<8 chars>","trigger":"refresh","stations":["DII4","DII5"],"by":"Operations Center"}
 * ===================================================================== */

var CP_DATA_ID = '1LDgsV5gQsmmbv2Bu-C6PuNvcWYw-pTE5p0owu2fl2AY';   // BRDZ Ops Center Data (edit access)
var CP_STATE_PROP = 'CORTEX_PULL_STATE';
var CP_STALE_MIN = 15;     // a request/run with no result after this long is shown as failed
var CP_FRESH_MIN = 3;      // a pull that finished this recently satisfies a new Refresh press

function cpState_() {
  var s = {}; try { s = JSON.parse(PropertiesService.getScriptProperties().getProperty(CP_STATE_PROP) || '{}'); } catch (e) {}
  var base = { state: 'idle', requestId: '', trigger: '', requestedAt: '', startedAt: '', finishedAt: '', asOf: '', summary: '', error: '', problems: [] };
  s = Object.assign(base, s);
  var t = s.startedAt || s.requestedAt;
  if ((s.state === 'requested' || s.state === 'running') && t && (Date.now() - new Date(t).getTime()) > CP_STALE_MIN * 60000) {
    s.state = 'failed'; s.error = 'The Cortex pull did not finish (no result after ' + CP_STALE_MIN + ' minutes).';
  }
  return s;
}
function cpSave_(s) { PropertiesService.getScriptProperties().setProperty(CP_STATE_PROP, JSON.stringify(s)); }
function cpLog_(event, detail) {
  try {
    var ss = SpreadsheetApp.openById(CP_DATA_ID), sh = ss.getSheetByName('Cortex Pull Log');
    if (!sh) { sh = ss.insertSheet('Cortex Pull Log'); sh.appendRow(['When', 'Event', 'Detail']); sh.setFrozenRows(1); }
    sh.appendRow([new Date(), event, String(detail || '').slice(0, 500)]);
  } catch (e) { /* logging must never break a pull */ }
}
function cpWithLock_(fn) { var lock = LockService.getScriptLock(); lock.waitLock(15000); try { return fn(); } finally { lock.releaseLock(); } }
function cpPublic_(s) { return { state: s.state, requestId: s.requestId, trigger: s.trigger, requestedAt: s.requestedAt, startedAt: s.startedAt, finishedAt: s.finishedAt, asOf: s.asOf, summary: s.summary, error: s.error, problems: s.problems }; }

function cortexPullGet_(e) { return rsJson_(Object.assign({ ok: true, serverTime: new Date().toISOString() }, cpPublic_(cpState_()))); }

/** Refresh button. Safe against double presses: reuses a pull that is in flight or that finished under CP_FRESH_MIN ago. */
function cortexPullRequest_(body) {
  return cpWithLock_(function () {
    var s = cpState_();
    if (s.state === 'requested' || s.state === 'running') return rsJson_(Object.assign({ ok: true, deduped: 'in-flight' }, cpPublic_(s)));
    if (s.state === 'done' && s.finishedAt && Date.now() - new Date(s.finishedAt).getTime() < CP_FRESH_MIN * 60000) return rsJson_(Object.assign({ ok: true, deduped: 'fresh' }, cpPublic_(s)));
    var props = PropertiesService.getScriptProperties();
    var url = props.getProperty('CORTEX_WEBHOOK_URL'), secret = props.getProperty('CORTEX_WEBHOOK_SECRET');
    if (!url || (!secret && String(url).trim().toLowerCase() !== 'poll')) return rsJson_({ ok: false, error: 'On-demand Cortex pull is not set up yet.' });
    var id = Utilities.getUuid().replace(/-/g, '').slice(0, 8);
    var hdr = props.getProperty('CORTEX_WEBHOOK_HEADER') || 'Authorization', scheme = props.getProperty('CORTEX_WEBHOOK_SCHEME');
    if (scheme === null || scheme === '') scheme = 'Bearer';
    var headers = {}; headers[hdr] = (String(scheme).toLowerCase() === 'none' ? '' : scheme + ' ') + secret;
    var res;
    if (String(url).trim().toLowerCase() === 'poll') {   // Mac mini collector: it reads this state once a minute and runs the pull itself (no webhook)
      s = Object.assign(s, { state: 'requested', requestId: id, trigger: 'refresh', requestedAt: new Date().toISOString(), startedAt: '', finishedAt: '', error: '' });
      cpSave_(s); cpLog_('requested', id + ' (poll)');
      return rsJson_(Object.assign({ ok: true }, cpPublic_(s)));
    }
    try {
      res = UrlFetchApp.fetch(url, { method: 'post', contentType: 'application/json', headers: headers, muteHttpExceptions: true,
        payload: JSON.stringify({ event: 'cortex-route-pull', requestId: id, trigger: 'refresh', stations: ['DII4', 'DII5'], by: String(body.by || 'Operations Center').slice(0, 60) }) });
    } catch (err) { cpLog_('request-failed', err); return rsJson_({ ok: false, error: 'Could not reach the pull service.' }); }
    var code = res.getResponseCode();
    if (code < 200 || code >= 300) { cpLog_('request-failed', 'webhook HTTP ' + code); return rsJson_({ ok: false, error: 'The pull service refused the request (HTTP ' + code + ').' }); }
    s = Object.assign(s, { state: 'requested', requestId: id, trigger: 'refresh', requestedAt: new Date().toISOString(), startedAt: '', finishedAt: '', error: '' });
    cpSave_(s); cpLog_('requested', id);
    return rsJson_(Object.assign({ ok: true }, cpPublic_(s)));
  });
}

/** The box job reports progress. state: running | done | partial | failed. */
function cortexPullReport_(body) {
  return cpWithLock_(function () {
    var s = cpState_(), st = String(body.state || '');
    if (['running', 'done', 'partial', 'failed'].indexOf(st) < 0) return rsJson_({ ok: false, error: 'Bad state' });
    var nowIso = new Date().toISOString();
    if (body.requestId) s.requestId = String(body.requestId).slice(0, 16);
    if (body.trigger) s.trigger = String(body.trigger).slice(0, 16);
    if (st === 'running') { s.state = 'running'; s.startedAt = nowIso; s.finishedAt = ''; s.error = ''; }
    else if (st === 'failed') { s.state = 'failed'; s.finishedAt = nowIso; s.error = String(body.error || 'failed').slice(0, 300); }
    else {
      s.state = 'done'; s.finishedAt = nowIso; s.asOf = String(body.asOf || nowIso).slice(0, 40); s.summary = String(body.summary || '').slice(0, 300);
      s.problems = (body.problems || []).slice(0, 12).map(function (x) { return String(x).slice(0, 200); });
      s.error = st === 'partial' ? 'Only part of Cortex could be written. See the notes.' : '';
      cpWriteSnapshot_(body.weeks || [], s.asOf);
    }
    cpSave_(s); cpLog_(st, (body.summary || body.error || '') + (body.trigger ? ' [' + body.trigger + ']' : ''));
    return rsJson_(Object.assign({ ok: true }, cpPublic_(s)));
  });
}
function cpWriteSnapshot_(weeks, asOf) {
  var ss = SpreadsheetApp.openById(CP_DATA_ID), sh = ss.getSheetByName('Cortex Routes') || ss.insertSheet('Cortex Routes');
  var rows = [['Station', 'Week of (Sun)', 'Route Target (Okami)', 'Flex Up', 'Scheduled routes', 'Routes written (higher of target+flex, scheduled)', 'Flag', 'As of']];
  weeks.forEach(function (w) {
    rows.push([String(w.station), String(w.week), w.target == null ? '' : +w.target, w.flexUp == null ? '' : +w.flexUp, w.scheduled == null ? '' : +w.scheduled, +w.routes, String(w.flag || ''), asOf]);
  });
  sh.clearContents(); sh.getRange(1, 1, rows.length, rows[0].length).setValues(rows); sh.setFrozenRows(1);
  sh.getRange(2, 2, Math.max(1, rows.length - 1), 1).setNumberFormat('@');   // week stays text (avoids the date-as-number problem seen on Weekly Routes)
}

/** Read-only check from the editor (Run → selfTestCortex). Sends nothing; only reports which properties are set. */
function selfTestCortex() {
  var p = PropertiesService.getScriptProperties();
  Logger.log('CORTEX_WEBHOOK_URL ' + (p.getProperty('CORTEX_WEBHOOK_URL') ? 'set' : 'MISSING') + ' · CORTEX_WEBHOOK_SECRET ' + (p.getProperty('CORTEX_WEBHOOK_SECRET') ? 'set' : 'MISSING') +
             ' · header ' + (p.getProperty('CORTEX_WEBHOOK_HEADER') || 'Authorization (default)') + ' · scheme ' + (p.getProperty('CORTEX_WEBHOOK_SCHEME') || 'Bearer (default)'));
  var s = cpState_(); Logger.log('Pull state: ' + s.state + ', last pulled ' + (s.asOf || 'never'));
  try { var ss = SpreadsheetApp.openById(CP_DATA_ID); Logger.log('✓ Ops Center Data opens ("' + ss.getName() + '"); Cortex Routes tab ' + (ss.getSheetByName('Cortex Routes') ? 'exists' : 'not yet created') + '; Cortex Pull Log ' + (ss.getSheetByName('Cortex Pull Log') ? 'exists' : 'not yet created')); }
  catch (e) { Logger.log('✗ cannot open Ops Center Data: ' + e.message); }
}
