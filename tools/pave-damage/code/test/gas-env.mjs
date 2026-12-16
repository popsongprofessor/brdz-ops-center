// Shared by appsscript.test.mjs and the dashboard UI test: PaveCore.gs + PaveDamage.gs in a Node VM with mock Google services.
import vm from 'node:vm';
import fs from 'node:fs';
const AS = (f) => fs.readFileSync(new URL('../apps-script/' + f, import.meta.url), 'utf8');
export function makeSheet(name) {
  const grid = [], formats = [];
  return {
    name, grid, formats,
    getLastRow: () => { let n = grid.length; while (n > 0 && (grid[n - 1] || []).every((x) => x === '' || x == null)) n--; return n; },
    getLastColumn: () => grid.reduce((m, r) => Math.max(m, r.length), 0),
    getMaxRows: () => 1000, getMaxColumns: () => 26,
    getRange(r, c, nr = 1, nc = 1) {
      return {
        getValues: () => Array.from({ length: nr }, (_, i) => Array.from({ length: nc }, (_, j) => (grid[r - 1 + i] || [])[c - 1 + j] ?? '')),
        setValues(v) { v.forEach((row, i) => row.forEach((x, j) => { (grid[r - 1 + i] = grid[r - 1 + i] || [])[c - 1 + j] = x; })); return this; },
        clearContent() { for (let i = 0; i < nr; i++) for (let j = 0; j < nc; j++) if (grid[r - 1 + i]) grid[r - 1 + i][c - 1 + j] = ''; return this; },
        setNumberFormat(f) { formats.push(`${r}:${f}`); return this; }, setFontWeight() { return this; }, setBackground() { return this; },
      };
    },
    setFrozenRows() {}, setColumnWidth() {},
    getParent: () => ({ getSpreadsheetTimeZone: () => 'America/Detroit' }),
  };
}
export function makeEnv(props, { standalone = false, folder = [] } = {}) {
  const sheets = {};
  const book = { getName: () => 'BRDZ Ops Center Data (mock)', getSheetByName: (n) => sheets[n] || null, insertSheet: (n) => (sheets[n] = makeSheet(n)) };
  let opened = null;
  const sandbox = {
    JSON, String, Number, Object, Array, Date, Math, RegExp, isFinite, Infinity, logs: [], Logger: { log(s) { sandbox.logs.push(s); } },
    PropertiesService: { getScriptProperties: () => ({ getProperty: (k) => props[k] ?? null }) },
    LockService: { getScriptLock: () => ({ waitLock() {}, releaseLock() {} }) },
    SpreadsheetApp: { openById: (id) => ((opened = id), book) },
    ContentService: { MimeType: { JSON: 'json' }, createTextOutput: (s) => ({ s, setMimeType() { return this; } }) },
    Utilities: {
      formatDate: (d, tz, fmt) => {
        const p = Object.fromEntries(new Intl.DateTimeFormat('en-CA', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false }).formatToParts(d).map((x) => [x.type, x.value]));
        const H = p.hour === '24' ? '00' : p.hour;
        return fmt.replace("yyyy-MM-dd'T'HH:mm:ss", `${p.year}-${p.month}-${p.day}T${H}:${p.minute}:${p.second}`).replace('yyMMdd-HHmmss', `${p.year.slice(2)}${p.month}${p.day}-${H}${p.minute}${p.second}`).replace('yyyy-MM-dd', `${p.year}-${p.month}-${p.day}`);
      },
    },
    DriveApp: {
      getFolderById: (id) => {
        if (id !== props.PAVE_IMPORT_FOLDER_ID) throw new Error('no folder');
        let i = 0;
        return { getFiles: () => ({ hasNext: () => i < folder.length, next: () => { const f = folder[i++]; return { getId: () => f.id, getName: () => f.name, getMimeType: () => f.mime || 'text/plain', getDateCreated: () => new Date(f.created || 0), getBlob: () => ({ getDataAsString: () => f.text }) }; } }) };
      },
    },
  };
  vm.createContext(sandbox);
  vm.runInContext(AS('PaveCore.gs'), sandbox);
  vm.runInContext(AS('PaveDamage.gs'), sandbox);
  if (standalone) vm.runInContext(AS('PaveDamageStandalone.gs'), sandbox);
  const out = (r) => (r ? JSON.parse(r.s) : null);
  return { sandbox, sheets, out, post: (o) => out(sandbox.pdHandlePost_(o)), opened: () => opened };
}
