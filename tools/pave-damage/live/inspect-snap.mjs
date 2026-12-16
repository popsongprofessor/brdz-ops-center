import fs from 'node:fs';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const PPT = ['/workspace/hr-term-dropdown/node_modules/puppeteer-core'].find((p) => fs.existsSync(p));
const puppeteer = require(PPT);
const html = fs.readFileSync('/workspace/brdz-ops-center-notes/combined-2026-12-11/live-page-2026-12-11.html', 'utf8');
const browser = await puppeteer.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox'] });
const page = await browser.newPage(); await page.setViewport({ width: 1320, height: 900 });
await page.setRequestInterception(true);
page.on('request', (r) => r.url().startsWith('https://broc.test/') ? r.respond({ status: 200, contentType: 'text/html', body: html }) : r.abort());
page.on('pageerror', (e) => console.log('PAGEERR', e.message.slice(0, 120)));
await page.goto('https://broc.test/operations-center'); await new Promise((r) => setTimeout(r, 2500));
console.log(await page.evaluate(() => {
  const chain = (id) => { let e = document.getElementById(id), o = []; while (e && e !== document.body) { o.push(e.tagName.toLowerCase() + (e.className ? '.' + String(e.className).trim().split(/\s+/).slice(0, 4).join('.') : '') + (e.id ? '#' + e.id : '')); e = e.parentElement; } return o.join(' < '); };
  const roots = ['brdz-dash', 'dp-root', 'vp-root', 'mc-root', 'dv-root', 'lr-root', 'edv-root', 'hr-root', 'ob-root'];
  return JSON.stringify({ chain: chain('ob-root'), present: roots.map((r) => [r, !!document.getElementById(r), (document.getElementById(r) || {}).getAttribute && document.getElementById(r).getAttribute('data-hr-view') || '']),
    codeBlocks: document.querySelectorAll('.sqs-block-code').length, dashH: document.getElementById('brdz-dash') && document.getElementById('brdz-dash').getBoundingClientRect().height, scripts: document.scripts.length,
    sections: [...document.querySelectorAll('section')].map((s) => s.className.slice(0, 60) + ' h=' + Math.round(s.getBoundingClientRect().height)) }, null, 1);
}));
await browser.close();
