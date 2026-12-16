/**
 * BRDZ Ops Center — shared data for the Big Red Operations Center.
 * Lives inside the "BRDZ Ops Center Data" Google Sheet (Extensions > Apps Script).
 * The Operations Center page and the BRDZ Cortex Sync extension read and write here.
 * Requests must carry this key.
 */
const KEY = PropertiesService.getScriptProperties().getProperty('SHARED_KEY');

const OBC_ID = '1TAdmIE77cCQnuWyEHU0m0gXecHic7m4xTnsnIR03wig';   // Onboarding Checklist

function doGet(e) {
  if (!e || !e.parameter || e.parameter.key !== KEY) return out_({ ok: false, error: 'bad key' });
  if (e.parameter.action === 'obc') return out_(refreshFromObc_());
  return out_({ ok: true, data: readAll_() });
}

// Reads Real FTE, Training Process FTE and Onboarding Process FTE for both stations
// from the Onboarding Checklist and saves them as each station's roster.
function refreshFromObc_() {
  const ss = SpreadsheetApp.openById(OBC_ID);
  const found = {};
  ['DII4', 'DII5'].forEach(function (st) {
    found[st] = {
      realFte: labelNumber_(ss, st + ' CURRENT', /^FTE\s+([\d.]+)/),
      trainees: belowLabel_(ss, st + ' ONBOARDING', 'TRAINING PROCESS'),
      offersInProgress: belowLabel_(ss, st + ' ONBOARDING', 'ONBOARDING PROCESS')
    };
  });
  const lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    const all = readAll_();
    const app = all.offerForecast || (all.offerForecast = {});
    const asOf = Utilities.formatDate(sundayOf_(new Date()), 'America/Detroit', 'yyyy-MM-dd');
    Object.keys(found).forEach(function (st) {
      const f = found[st], s = app[st] || (app[st] = {});
      s.roster = s.roster || {};
      ['realFte', 'trainees', 'offersInProgress'].forEach(function (k) { if (f[k] !== null) s.roster[k] = f[k]; });
      s.roster.asOf = asOf;
      s.roster.source = 'Onboarding Checklist';
      s.roster.obcAt = new Date().toISOString();
    });
    all.updatedAt = new Date().toISOString();
    writeAll_(all);
    log_('DII4+DII5', 'obc', 'Operations Center', JSON.stringify(found));
    return { ok: true, found: found, data: all };
  } finally {
    lock.releaseLock();
  }
}

// A cell in column B whose text matches pattern, e.g. "FTE 161.75".
function labelNumber_(ss, tab, pattern) {
  const sh = ss.getSheetByName(tab);
  if (!sh) return null;
  const vals = sh.getRange(1, 2, Math.min(sh.getLastRow(), 60), 1).getDisplayValues();
  for (let i = 0; i < vals.length; i++) {
    const m = String(vals[i][0]).trim().match(pattern);
    if (m) return parseFloat(m[1]);
  }
  return null;
}

// The number two rows under a label in column B ("TRAINING PROCESS" / "FTE" / 13).
function belowLabel_(ss, tab, label) {
  const sh = ss.getSheetByName(tab);
  if (!sh) return null;
  const vals = sh.getRange(1, 2, Math.min(sh.getLastRow(), 80), 1).getDisplayValues();
  for (let i = 0; i < vals.length - 2; i++) {
    if (String(vals[i][0]).trim().toUpperCase() === label) {
      const n = parseFloat(String(vals[i + 2][0]).replace(/,/g, ''));
      return isNaN(n) ? null : n;
    }
  }
  return null;
}

function sundayOf_(d) { const x = new Date(d.getFullYear(), d.getMonth(), d.getDate()); x.setDate(x.getDate() - x.getDay()); return x; }

function doPost(e) {
  let body;
  try { body = JSON.parse(e.postData.contents); } catch (err) { return out_({ ok: false, error: 'bad json' }); }
  if (body.key !== KEY) return out_({ ok: false, error: 'bad key' });
  const st = body.station;
  if (st !== 'DII4' && st !== 'DII5') return out_({ ok: false, error: 'bad station' });

  const lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    const all = readAll_();
    const app = all.offerForecast || (all.offerForecast = {});
    let note = '';
    if (body.type === 'station') {            // whole station saved from the Operations Center page
      app[st] = body.data;
      note = 'Saved from Operations Center';
    } else if (body.type === 'routes') {      // weekly routes sent by the Chrome extension
      const s = app[st] || (app[st] = {});
      s.weeks = s.weeks || {};
      const at = Utilities.formatDate(new Date(), 'America/Detroit', 'M/d/yy');
      (body.entries || []).forEach(function (en) {
        const w = s.weeks[en.date] || (s.weeks[en.date] = {});
        w.routes = Math.round(+en.routes || 0); w.src = 'Cortex'; w.at = at;
      });
      note = (body.entries || []).length + ' week(s) of routes from Cortex';
    } else {
      return out_({ ok: false, error: 'bad type' });
    }
    all.updatedAt = new Date().toISOString();
    writeAll_(all);
    log_(st, body.type, body.by || '', note);
    writeReadable_(app);
    return out_({ ok: true, data: all });
  } finally {
    lock.releaseLock();
  }
}

function readAll_() {
  const sh = sheet_('Data');
  const v = sh.getRange('A1').getValue();
  try { return v ? JSON.parse(v) : {}; } catch (e) { return {}; }
}

function writeAll_(all) {
  sheet_('Data').getRange('A1').setValue(JSON.stringify(all));
}

function log_(station, type, by, note) {
  const sh = sheet_('Log');
  if (sh.getLastRow() === 0) sh.appendRow(['When', 'Station', 'Change', 'By', 'Details']);
  sh.appendRow([new Date(), station, type, by, note]);
}

// A plain table of the weekly numbers, for anyone who wants to look in the sheet.
function writeReadable_(app) {
  const sh = sheet_('Weekly Routes');
  sh.clearContents();
  const rows = [['Station', 'Week of (Sun)', 'Routes', 'Flex-up', 'VTO %', 'Seasonal VTO %', 'Routes / driver', 'Source', 'Updated']];
  ['DII4', 'DII5'].forEach(function (st) {
    const weeks = (app[st] && app[st].weeks) || {};
    Object.keys(weeks).sort().forEach(function (k) {
      const w = weeks[k];
      const v = function (x) { return (x === 0 || x) ? x : ''; };
      rows.push([st, k, w.routes || '', v(w.flex), v(w.vto), v(w.seasonal), v(w.days), w.src || '', w.at || '']);
    });
  });
  sh.getRange(1, 1, rows.length, rows[0].length).setValues(rows);
}

function sheet_(name) {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  return ss.getSheetByName(name) || ss.insertSheet(name);
}

function out_(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON);
}
