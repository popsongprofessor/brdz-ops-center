#!/usr/bin/env node
/* Serves today's message files (out/<date>/send/*.txt) as text/plain; charset=utf-8 on 127.0.0.1, so the browser agent can open one in a tab,
   Ctrl+A, Ctrl+C and paste it into Discord (typing long text with emoji is slow and error-prone).
     node scripts/msg-serve.js start [--date YYYY-MM-DD]   prints the base URL and pid (server runs in the background)
     node scripts/msg-serve.js stop                         stops it (always do this after posting)
   The server lists only files in that one send/ folder. Nothing leaves the box. */
'use strict';
const fs = require('fs'), path = require('path'), http = require('http'), cp = require('child_process'), net = require('net');
const ROOT = path.join(__dirname, '..'), PIDF = path.join(ROOT, 'state', 'msg-serve.json');
const a = process.argv.slice(2), cmd = a[0];
const date = (() => { const i = a.indexOf('--date'); return i >= 0 ? a[i + 1] : new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Detroit' }).format(new Date()); })();
const dir = path.join(process.env.EFF_OUT_DIR || path.join(ROOT, 'out'), date, 'send');
if (cmd === 'serve') {      // internal: the background process
  const port = +a[1];
  http.createServer((q, r) => {
    const name = decodeURIComponent((q.url || '/').split('?')[0].slice(1));
    if (!name) { r.writeHead(200, { 'Content-Type': 'text/plain; charset=utf-8' }); return r.end(fs.readdirSync(dir).join('\n')); }
    const f = path.join(dir, path.basename(name));
    if (!/^[\w.-]+\.txt$/.test(path.basename(name)) || !fs.existsSync(f)) { r.writeHead(404); return r.end('not found'); }
    r.writeHead(200, { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store' }); r.end(fs.readFileSync(f));
  }).listen(port, '127.0.0.1');
} else if (cmd === 'start') {
  try { const o = JSON.parse(fs.readFileSync(PIDF, 'utf8')); try { process.kill(o.pid); } catch (e) {} } catch (e) {}
  fs.mkdirSync(dir, { recursive: true });
  const free = start => new Promise(res => { const t = p => { const s = net.createServer(); s.once('error', () => t(p + 1)); s.once('listening', () => s.close(() => res(p))); s.listen(p, '127.0.0.1'); }; t(start); });
  (async () => {
    const port = await free(8811);
    const c = cp.spawn(process.execPath, [__filename, 'serve', String(port), '--date', date], { detached: true, stdio: 'ignore', env: process.env }); c.unref();
    fs.mkdirSync(path.dirname(PIDF), { recursive: true }); fs.writeFileSync(PIDF, JSON.stringify({ pid: c.pid, port, date }));
    await new Promise(r => setTimeout(r, 400));
    console.log(`serving ${dir} at http://127.0.0.1:${port}/  (pid ${c.pid})`); fs.readdirSync(dir).forEach(f => console.log(`  http://127.0.0.1:${port}/${f}`));
  })();
} else if (cmd === 'stop') {
  try { const o = JSON.parse(fs.readFileSync(PIDF, 'utf8')); try { process.kill(o.pid); console.log('stopped pid ' + o.pid); } catch (e) { console.log('already stopped'); } fs.unlinkSync(PIDF); } catch (e) { console.log('not running'); }
} else { console.error('usage: msg-serve.js start|stop'); process.exit(2); }
