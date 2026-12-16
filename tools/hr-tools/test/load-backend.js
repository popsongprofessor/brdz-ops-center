const vm = require('vm'), fs = require('fs'), path = require('path');
const { makeBook, install } = require('./mock-gas');
function load(opts = {}) {
  const ctx = { console };
  const data = makeBook('DATA', { tz: opts.dataTz, coerceDates: opts.coerceDates }), log = makeBook('WLOG', { tz: opts.logTz, coerceDates: opts.coerceDates });
  const lsh = log.insertSheet('Untitled');
  (opts.writeupLog || []).forEach((r, i) => { lsh.data[i] = r.slice(); });
  install(ctx, { books: { DATA: data, WLOG: log }, props: Object.assign({ DATA_SHEET_ID: 'DATA', PIN: '135790', ROBOT_KEY: 'REPLACE_ME_OTHER_KEY_2', DISCORD_FLAGS_KEY: 'REPLACE_ME_OTHER_KEY_1', WRITEUP_LOG_ID: 'WLOG' }, opts.props || {}), now: opts.now, fetchThrows: opts.fetchThrows, mailThrows: opts.mailThrows });
  vm.createContext(ctx);
  vm.runInContext(fs.readFileSync(path.join(__dirname, '..', 'apps-script', 'Code.gs'), 'utf8'), ctx, { filename: 'Code.gs' });
  ctx.post = (body) => JSON.parse(ctx.doPost({ postData: { contents: JSON.stringify(body) } }).getContent());
  ctx.data = data;
  return ctx;
}
module.exports = { load };
