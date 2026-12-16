// Minimal in-memory mocks of the Apps Script services used by Code.gs.
const crypto = require('crypto');
// "2026-12-11" or "2026-12-04T19:55:00" -> Date at that wall clock in tz; anything else unchanged.
function coerce(v, tz) {
  const m = v.match(/^(\d{4})-(\d{2})-(\d{2})(?:[T ](\d{2}):(\d{2})(?::(\d{2}))?)?$/);
  if (!m) return v;
  const want = Date.UTC(+m[1], +m[2] - 1, +m[3], +(m[4] || 0), +(m[5] || 0), +(m[6] || 0));
  let guess = want;
  for (let k = 0; k < 3; k++) {   // iterate to resolve the tz offset (DST-safe)
    const p = new Intl.DateTimeFormat('en-CA', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false }).formatToParts(new Date(guess));
    const g = (t) => +p.find(x => x.type === t).value;
    const shown = Date.UTC(g('year'), g('month') - 1, g('day'), g('hour') % 24, g('minute'), g('second'));
    guess += want - shown;
  }
  return new Date(guess);
}
function makeSheet(name) {
  const data = []; // array of rows (arrays)
  const formats = {}; // "r,c" -> number format set with setNumberFormat
  const sh = {
    name, data, formats, book: null,
    getName: () => name, getParent: () => sh.book,
    getMaxRows: () => 1000, getMaxColumns: () => 26,
    getLastRow: () => { for (let i = data.length - 1; i >= 0; i--) if (data[i] && data[i].some(v => v !== '' && v !== null && v !== undefined)) return i + 1; return 0; },
    getLastColumn: () => data.reduce((m, r) => { let l = 0; (r || []).forEach((v, j) => { if (v !== '' && v !== undefined) l = j + 1; }); return Math.max(m, l); }, 0),
    deleteRow: (n) => { data.splice(n - 1, 1); },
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
      setValues: (vals) => { if (vals.length !== nr || vals[0].length !== nc) throw new Error(`setValues size mismatch ${vals.length}x${vals[0].length} vs ${nr}x${nc}`); vals.forEach((row, i) => { data[r - 1 + i] = data[r - 1 + i] || []; row.forEach((v, j) => {
        // Optional (book.coerceDates): mimic Sheets turning date-looking strings into date cells unless the cell is plain text ('@').
        // The resulting Date is the cell's wall clock read in the spreadsheet's time zone (as Apps Script getValues does).
        if (sh.book && sh.book.coerceDates && typeof v === 'string' && formats[(r + i) + ',' + (c + j)] !== '@') v = coerce(v, sh.book.timeZone);
        data[r - 1 + i][c - 1 + j] = v; }); }); },
      clearContent: () => { for (let i = 0; i < nr; i++) for (let j = 0; j < nc; j++) if (data[r - 1 + i]) data[r - 1 + i][c - 1 + j] = ''; },
      setNumberFormat: (f) => { for (let i = 0; i < nr; i++) for (let j = 0; j < nc; j++) formats[(r + i) + ',' + (c + j)] = f; },
      getNumberFormat: () => formats[r + ',' + c] || ''
    };
  }
  return sh;
}
function makeBook(id, opts0) {
  opts0 = opts0 || {};
  const sheets = {};
  const book = { id, sheets, timeZone: opts0.tz || 'America/New_York', coerceDates: !!opts0.coerceDates, getName: () => 'Book ' + id, getSheets: () => Object.values(sheets), getSheetByName: (n) => sheets[n] || null,
    getSpreadsheetTimeZone: () => book.timeZone,
    insertSheet: (n) => { const sh = makeSheet(n); sh.book = book; return (sheets[n] = sh); } };
  return book;
}
function install(ctx, opts) {
  const books = opts.books; const props = Object.assign({}, opts.props);
  const cache = {};
  let now = opts.now || new Date('2026-12-07T23:30:00-05:00');
  ctx.__setNow = (d) => { now = d; };
  ctx.__props = props; ctx.__fetches = [];
  ctx.SpreadsheetApp = { openById: (id) => { if (!books[id]) throw new Error('No book ' + id); return books[id]; } };
  ctx.PropertiesService = { getScriptProperties: () => ({ getProperty: (k) => (k in props ? props[k] : null), setProperty: (k, v) => { props[k] = String(v); } }) };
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
  ctx.Logger = { log: (m) => { ctx.__logs = (ctx.__logs || []).concat(String(m)); } };
  ctx.ContentService = { MimeType: { JSON: 'json' }, createTextOutput: (s) => ({ _s: s, setMimeType() { return this; }, getContent() { return this._s; } }) };
  ctx.UrlFetchApp = { fetch: (url, o) => { ctx.__fetches.push({ url, o }); if (opts.fetchThrows) throw new Error(opts.fetchThrows); return { getResponseCode: () => 202, getContentText: () => '{"data":{"id":"AC123"}}' }; } };
  // 1.3.0: Drive / Mail / blobs for the Termination Rationale PDFs (in memory; sharing is recorded so tests can assert it never happens)
  const makeBlob = (bytes, type, name) => ({ _bytes: Buffer.from(bytes.map(b => b & 255)), getBytes: () => Array.from(blobBytes(bytes)).map(b => (b > 127 ? b - 256 : b)), getContentType: () => type, getName: () => name });
  const blobBytes = (bytes) => Buffer.from(bytes.map(b => b & 255));
  ctx.Utilities.base64Decode = (s) => { if (!/^[A-Za-z0-9+/]*={0,2}$/.test(s)) throw new Error('Could not decode string.'); return Array.from(Buffer.from(s, 'base64')).map(b => (b > 127 ? b - 256 : b)); };
  ctx.Utilities.base64Encode = (bytes) => Buffer.from(bytes.map(b => b & 255)).toString('base64');
  ctx.Utilities.newBlob = makeBlob;
  const drive = ctx.__drive = { folders: {}, files: {}, shares: [], n: 0 };
  const makeFolder = (name) => {
    const id = 'FOLDER' + (++drive.n);
    const f = { id, name, trashed: false, files: [], getId: () => id, getName: () => name, isTrashed: () => f.trashed,
      createFile: (blob) => { const fid = 'FILE' + (++drive.n); const file = { id: fid, blob, folder: id, getId: () => fid, getName: () => blob.getName(), getUrl: () => 'https://drive.google.com/file/d/' + fid + '/view?usp=drivesdk', getBlob: () => blob,
        setSharing: () => drive.shares.push(fid), addViewer: () => drive.shares.push(fid), addEditor: () => drive.shares.push(fid) }; drive.files[fid] = file; f.files.push(fid); return file; },
      setSharing: () => drive.shares.push(id), addViewer: () => drive.shares.push(id), addEditor: () => drive.shares.push(id) };
    drive.folders[id] = f; return f;
  };
  ctx.DriveApp = {
    getFolderById: (id) => { if (!drive.folders[id]) throw new Error('No folder ' + id); return drive.folders[id]; },
    getFoldersByName: (n) => { const l = Object.values(drive.folders).filter(f => f.name === n && !f.trashed); let i = 0; return { hasNext: () => i < l.length, next: () => l[i++] }; },
    createFolder: (n) => makeFolder(n),
    getFileById: (id) => { if (!drive.files[id]) throw new Error('No file ' + id); return drive.files[id]; }
  };
  ctx.__mail = [];
  ctx.MailApp = { sendEmail: (o) => { if (opts.mailThrows) throw new Error(opts.mailThrows); ctx.__mail.push(o); } };
}
module.exports = { makeBook, makeSheet, install };
