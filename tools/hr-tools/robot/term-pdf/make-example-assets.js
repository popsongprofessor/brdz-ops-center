// Makes the FAKE route screenshots used by example/example-bundle.json (clearly labelled EXAMPLE). Not real Cortex pages.
const fs = require('fs'), path = require('path'), puppeteer = require('puppeteer-core');
const shots = [
  { file: 'example/route-2026-12-03.png', date: 'Thu Dec 3, 2026', route: 'CX-EX12', done: 61, total: 168, planned: '83%', time: '2:45 PM', behind: '58 stops behind plan' },
  { file: 'example/route-2026-11-24.png', date: 'Tue Nov 24, 2026', route: 'CX-EX07', done: 74, total: 175, planned: '79%', time: '3:10 PM', behind: '64 stops behind plan' }
];
const page = (s) => `<!doctype html><html><body style="margin:0;font-family:Arial,sans-serif;background:#f2f4f7;width:1000px;height:560px">
<div style="background:#232f3e;color:#fff;padding:12px 18px;font-size:16px;display:flex;justify-content:space-between"><b>Route progress (mock)</b><span>${s.date}</span></div>
<div style="position:absolute;top:60px;right:20px;border:3px dashed #c00;color:#c00;font-weight:800;padding:6px 12px;font-size:18px;transform:rotate(-4deg)">EXAMPLE · FAKE DATA</div>
<div style="padding:22px 26px"><div style="font-size:26px;font-weight:700">Route ${s.route} · Example Driver</div><div style="color:#555;margin-top:4px">Station DII5 (example) · snapshot ${s.time}</div>
<div style="display:flex;gap:16px;margin-top:22px">${[['Stops delivered', s.done + ' / ' + s.total], ['Planned progress at this time', s.planned], ['Actual progress', Math.round(s.done / s.total * 100) + '%'], ['Status', s.behind]].map(([k, v]) =>
  `<div style="flex:1;background:#fff;border:1px solid #ddd;border-radius:8px;padding:14px"><div style="color:#666;font-size:13px">${k}</div><div style="font-size:22px;font-weight:700;margin-top:6px;${/behind/.test(v) ? 'color:#c00' : ''}">${v}</div></div>`).join('')}</div>
<div style="margin-top:26px;background:#fff;border:1px solid #ddd;border-radius:8px;padding:16px"><div style="color:#666;font-size:13px;margin-bottom:8px">Progress vs plan</div>
<div style="height:22px;background:#e5e7eb;border-radius:11px;position:relative"><div style="width:${Math.round(s.done / s.total * 100)}%;height:22px;background:#c00;border-radius:11px"></div>
<div style="position:absolute;left:${s.planned};top:-6px;height:34px;border-left:3px solid #111"></div></div><div style="font-size:12px;color:#666;margin-top:6px">Red: delivered · black line: planned progress</div></div></div></body></html>`;
(async () => {
  const b = await puppeteer.launch({ executablePath: process.env.CHROME_PATH || '/usr/bin/google-chrome', args: ['--no-sandbox'], headless: 'new' });
  const p = await b.newPage(); await p.setViewport({ width: 1000, height: 560 });
  for (const s of shots) { await p.setContent(page(s)); await p.screenshot({ path: path.join(__dirname, s.file) }); console.log('wrote ' + s.file); }
  await b.close();
})();
