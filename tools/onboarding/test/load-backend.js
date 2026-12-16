const vm = require('vm'), fs = require('fs'), path = require('path');
const { makeBook, install } = require('./mock-gas');
const DEFAULT_DIR = path.join(__dirname, '..', 'apps-script');
function csvParse(text) {
  const rows = []; let row = [], cur = '', q = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (q) { if (ch === '"' && text[i + 1] === '"') { cur += '"'; i++; } else if (ch === '"') q = false; else cur += ch; }
    else if (ch === '"') q = true; else if (ch === ',') { row.push(cur); cur = ''; }
    else if (ch === '\n') { row.push(cur); rows.push(row); row = []; cur = ''; } else if (ch !== '\r') cur += ch;
  }
  if (cur || row.length) { row.push(cur); rows.push(row); }
  return rows;
}
/** checklist: {DII5: grid, DII4: grid} */
function load(opts = {}) {
  const ctx = { console };
  const DIR = opts.dir || DEFAULT_DIR;   // opts.dir = load a different Code.gs/Logic.gs (e.g. the v1.0.0 backup) ; opts.books = reuse an existing data book
  const data = (opts.books && opts.books.DATA) || makeBook('DATA'), checklist = (opts.books && opts.books.CHECK) || makeBook('CHECK');
  if (!opts.books) Object.entries(opts.checklist || {}).forEach(([st, grid]) => { const sh = checklist.insertSheet(st + ' ONBOARDING'); grid.forEach((r, i) => { sh.data[i] = r.slice(); }); });
  const books = { DATA: data, CHECK: checklist };
  install(ctx, { books, props: Object.assign({ DATA_SHEET_ID: 'DATA', PIN: '2468', SYNC_TOKEN: 'sync-secret', CHECKLIST_ID: 'CHECK' }, opts.props || {}), now: opts.now });
  vm.createContext(ctx);
  ['Logic.gs', 'Code.gs'].forEach(f => vm.runInContext(fs.readFileSync(path.join(DIR, f), 'utf8'), ctx, { filename: f }));
  ctx.post = (body) => JSON.parse(ctx.doPost({ postData: { contents: JSON.stringify(body) } }).getContent());
  ctx.books = books;
  return ctx;
}
module.exports = { load, csvParse };
