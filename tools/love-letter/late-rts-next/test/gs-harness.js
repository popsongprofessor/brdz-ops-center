// UNUSED: replaced by sheet-harness.js when the store moved off Apps Script.
// Runs the REAL apps-script/Code.gs in Node with in-memory fakes of SpreadsheetApp, PropertiesService, etc.
// TEST ONLY. Keys are throwaway test values. The fake scorecard and sign-out sheets hold EXAMPLE rows, and they
// are READ-ONLY fakes: any write to them throws, so the tests prove Code.gs never edits Clifford's source sheets.
const fs = require('fs'), vm = require('vm'), crypto = require('crypto');
function makeEnv(opts) {
  opts = opts || {};
  const sheets = {}, props = {}, logs = [], sourceReads = [];
  function Sheet(name) {
    const data = sheets[name];
    return {
      getLastRow: () => data.length,
      appendRow: r => { data.push(r.slice()); },
      getDataRange: () => ({ getValues: () => data.map(r => r.slice()) }),
      getRange: (row, col, nr, nc) => ({
        setValue: v => { const r = data[row - 1]; while (r.length < col) r.push(''); r[col - 1] = v; },
        setValues: vals => { vals.forEach((vr, i) => { const r = data[row - 1 + i] || (data[row - 1 + i] = []); vr.forEach((v, j) => { r[col - 1 + j] = v; }); }); }
      })
    };
  }
  const store = { getId: () => 'TEST_STORE', getUrl: () => 'https://example.invalid/test-store',
    getSheetByName: n => sheets[n] ? Sheet(n) : null, insertSheet: n => { sheets[n] = []; return Sheet(n); } };
  function ReadOnly(tabs, id) {   // tabs: name -> 2D display values
    return { getSheetByName: n => tabs[n] ? {
      getDataRange: () => ({ getDisplayValues: () => { sourceReads.push(id + ':' + n); return tabs[n].map(r => r.slice()); }, getValues: () => tabs[n].map(r => r.slice()) }),
      getRange: a1 => ({ getDisplayValues: () => tabs[n].slice(0, 8).map(r => r.slice(0, 2)) })
    } : null };
  }
  const sources = opts.sources || {};
  const ctx = {
    SpreadsheetApp: { create: () => store, openById: id => id === 'TEST_STORE' ? store : (sources[id] ? ReadOnly(sources[id], id) : (() => { throw new Error('no access to ' + id); })()) },
    PropertiesService: { getScriptProperties: () => ({ getProperty: k => props[k] || null, setProperty: (k, v) => { props[k] = v; } }) },
    LockService: { getScriptLock: () => ({ waitLock() {}, releaseLock() {} }) },
    ContentService: { MimeType: { JSON: 'json' }, createTextOutput: s => ({ _s: s, setMimeType() { return this; } }) },
    Utilities: {
      getUuid: () => crypto.randomUUID(),
      formatDate: (d, tz) => new Intl.DateTimeFormat('en-CA', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit' }).format(d)
    },
    Logger: { log: s => logs.push(s) },
    Date, JSON, Math, String, Object, Array, Number, Intl, console, parseFloat, isNaN
  };
  vm.createContext(ctx);
  vm.runInContext(fs.readFileSync(__dirname + '/../apps-script/Code.gs', 'utf8'), ctx);
  ctx.setup();
  const call = (method, payload) => {
    const res = method === 'GET' ? ctx.doGet({ parameter: payload }) : ctx.doPost({ postData: { contents: JSON.stringify(payload) } });
    return JSON.parse(res._s);
  };
  return { ctx, sheets, props, logs, call, sourceReads };
}
module.exports = { makeEnv };
