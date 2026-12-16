// Minimal in-memory mocks of the Apps Script services used by Code.gs.
const crypto = require('crypto');
function makeSheet(name) {
  const data = []; // array of rows (arrays)
  const sh = {
    name, data, formats: [],
    getName: () => name,
    getMaxRows: () => 1000, getMaxColumns: () => sh.maxCols,
    maxCols: 26, insertColumnsAfter: (_after, n) => { sh.maxCols += n; },
    getLastRow: () => { for (let i = data.length - 1; i >= 0; i--) if (data[i] && data[i].some(v => v !== '' && v !== null && v !== undefined)) return i + 1; return 0; },
    getLastColumn: () => data.reduce((m, r) => { let l = 0; (r || []).forEach((v, j) => { if (v !== '' && v !== undefined) l = j + 1; }); return Math.max(m, l); }, 0),
    appendRow: (vals) => { const i = sh.getLastRow(); data[i] = vals.slice(); },
    getRange: (r, c, nr, nc) => range(r, c, nr || 1, nc || 1),
    getDataRange: () => range(1, 1, Math.max(sh.getLastRow(), 1), Math.max(sh.getLastColumn(), 1))
  };
  function range(r, c, nr, nc) {
    if (typeof r === 'string') { nr = 1000; nc = 26; r = 1; c = 1; }
    const get = () => { const out = []; for (let i = 0; i < nr; i++) { const row = []; for (let j = 0; j < nc; j++) { const v = (data[r - 1 + i] || [])[c - 1 + j]; row.push(v === undefined ? '' : v); } out.push(row); } return out; };
    return {
      getValues: get,
      getDisplayValues: () => get().map(row => row.map(v => v === true ? 'TRUE' : v === false ? 'FALSE' : String(v))),
      setValues: (vals) => { if (vals.length !== nr || vals[0].length !== nc) throw new Error(`setValues size mismatch ${vals.length}x${vals[0].length} vs ${nr}x${nc}`); vals.forEach((row, i) => { data[r - 1 + i] = data[r - 1 + i] || []; row.forEach((v, j) => { data[r - 1 + i][c - 1 + j] = v; }); }); },
      clearContent: () => { for (let i = 0; i < nr; i++) for (let j = 0; j < nc; j++) if (data[r - 1 + i]) data[r - 1 + i][c - 1 + j] = ''; },
      setNumberFormat: () => {}
    };
  }
  return sh;
}
function makeBook(id) {
  const sheets = {};
  return { id, sheets, getSheetByName: (n) => sheets[n] || null, insertSheet: (n) => (sheets[n] = makeSheet(n)) };
}
function install(ctx, opts) {
  const books = opts.books; const props = Object.assign({}, opts.props);
  const cache = {};
  let now = opts.now || new Date('2026-12-07T23:30:00-05:00');
  ctx.__setNow = (d) => { now = d; };
  ctx.__props = props; ctx.__fetches = [];
  ctx.SpreadsheetApp = { openById: (id) => { if (!books[id]) throw new Error('No book ' + id); return books[id]; } };
  ctx.PropertiesService = { getScriptProperties: () => ({ getProperty: (k) => (k in props ? props[k] : null) }) };
  ctx.CacheService = { getScriptCache: () => ({ get: (k) => (k in cache ? cache[k] : null), put: (k, v) => { cache[k] = String(v); }, remove: (k) => { delete cache[k]; } }) };
  ctx.LockService = { getScriptLock: () => ({ waitLock: () => {}, releaseLock: () => {} }) };
  ctx.Utilities = {
    getUuid: () => crypto.randomUUID(),
    formatDate: (d, tz, fmt) => {
      const p = new Intl.DateTimeFormat('en-CA', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false }).formatToParts(d);
      const g = (t) => p.find(x => x.type === t).value;
      const H = g('hour') === '24' ? '00' : g('hour');
      return fmt.replace("'T'", 'T').replace('yyyy', g('year')).replace('MM', g('month')).replace('dd', g('day')).replace('HH', H).replace('mm', g('minute')).replace('ss', g('second'));
    }
  };
  const RealDate = Date;
  ctx.Date = class extends RealDate { constructor(...a) { if (a.length) super(...a); else super(now.getTime()); } static now() { return now.getTime(); } };
  ctx.ContentService = { MimeType: { JSON: 'json' }, createTextOutput: (s) => ({ _s: s, setMimeType() { return this; }, getContent() { return this._s; } }) };
  ctx.UrlFetchApp = { fetch: (url, o) => { ctx.__fetches.push({ url, o }); return { getResponseCode: () => 202, getContentText: () => '{"data":{"id":"AC123"}}' }; } };
}
module.exports = { makeBook, makeSheet, install };
