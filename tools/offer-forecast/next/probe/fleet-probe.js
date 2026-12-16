#!/usr/bin/env node
/* READ-ONLY probe of the Amazon Logistics Fleet dashboard through the box Chrome (same attach as pull-cdp.js).
 * Opens its own tab, navigates, records the visible text and the JSON requests the page itself makes (URL path + status + response body saved
 * to probe-out/, never headers, cookies or tokens). Clicks and types nothing. Stops and reports if the page is a sign-in page.
 *   node fleet-probe.js DII5 [--port 9229] [--hash dashboard|vehicles] */
const fs = require('fs'), path = require('path');
const { targets, connect } = require('../../box/cdp-lite');
const st = process.argv[2] || 'DII5', args = process.argv.slice(3), opt = (n, d) => { const i = args.indexOf('--' + n); return i < 0 ? d : args[i + 1]; };
const port = +opt('port', 9229), hash = opt('hash', 'dashboard'), OUT = path.join(__dirname, '../../probe-out'); const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
(async () => {
  const v = await (await fetch(`http://127.0.0.1:${port}/json/version`)).json(), br = await connect(v.webSocketDebuggerUrl);
  const { targetId } = await br.send('Target.createTarget', { url: 'about:blank' });
  let pg;
  try {
    const t = (await targets(port)).find((x) => x.id === targetId); pg = await connect(t.webSocketDebuggerUrl);
    await pg.send('Runtime.enable'); await pg.send('Network.enable'); await pg.send('Page.enable');
    const reqs = {}; pg.on((m) => { if (m.method === 'Network.responseReceived') { const r = m.params.response; reqs[m.params.requestId] = { url: r.url.replace(/([?&](token|key|auth)[^&]*)/gi, ''), status: r.status, mime: r.mimeType, type: m.params.type }; } });
    const url = `https://logistics.amazon.com/fleet-management/?station=${st}#${hash}`;
    await pg.send('Page.navigate', { url });
    await sleep(14000);
    const ev = async (e) => (await pg.send('Runtime.evaluate', { expression: e, returnByValue: true, awaitPromise: true })).result.value;
    const href = await ev('location.href'), title = await ev('document.title'), text = await ev('document.body.innerText');
    const signin = /signin|ap\/signin|login/i.test(href) || /sign in|password|verification code|captcha/i.test(String(text).slice(0, 600));
    fs.mkdirSync(OUT, { recursive: true });
    fs.writeFileSync(path.join(OUT, `fleet-${st}-${hash}.txt`), `URL: ${href.split('#')[0].replace(/\?.*/, '')} #${(href.split('#')[1] || '')}\nTITLE: ${title}\n\n${text}`);
    const list = []; for (const [id, r] of Object.entries(reqs)) { if (/json/i.test(r.mime) || /xhr|fetch/i.test(r.type || '')) { let body = null; try { body = (await pg.send('Network.getResponseBody', { requestId: id })).body; } catch (e) {} list.push({ id, ...r, bytes: body ? body.length : 0 }); if (body && /json/i.test(r.mime)) fs.writeFileSync(path.join(OUT, `fleet-${st}-${hash}-${list.length}.json`), body); } }
    console.log(JSON.stringify({ station: st, finalUrl: href.split('?')[0] + '?…#' + (href.split('#')[1] || ''), title, signin, textChars: String(text).length, requests: list.map((r, i) => ({ n: i + 1, status: r.status, mime: r.mime, bytes: r.bytes, url: r.url.replace(/https:\/\/[^/]+/, '').slice(0, 140) })) }, null, 1));
  } finally { try { if (pg) pg.close(); } catch (e) {} try { await br.send('Target.closeTarget', { targetId }); } catch (e) {} try { br.close(); } catch (e) {} }
})().catch((e) => { console.error('probe failed:', e.message || e); process.exit(5); });
