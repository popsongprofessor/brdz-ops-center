// minimal CDP client using Node's built-in WebSocket
// 12/15 hang fix: every call has a time limit. A CDP command that never answers (a closed/crashed tab, a stuck browser), a WebSocket that
// closes or never opens, and /json/list that never answers now REJECT instead of waiting forever, so the pull can skip the step and finish.
const CDP_TIMEOUT_MS = +(process.env.CORTEX_CDP_TIMEOUT_MS || 150000);   // one command; the longest normal call (page-table walk) is well under this
async function targets(port){
  const ctl = new AbortController(); const to = setTimeout(() => ctl.abort(), 10000);
  try { const r = await fetch(`http://127.0.0.1:${port}/json/list`, { signal: ctl.signal }); return await r.json(); }
  finally { clearTimeout(to); }
}
function connect(wsUrl){
  return new Promise((res, rej) => {
    const ws = new WebSocket(wsUrl); let id = 0; const pend = {}, handlers = []; let done = false;
    const openTo = setTimeout(() => { if (!done) { done = true; try { ws.close(); } catch (e) {} rej(new Error('CDP WebSocket did not open within 15 s')); } }, 15000);
    const failAll = (why) => { Object.keys(pend).forEach((i) => { pend[i].no(new Error(why)); delete pend[i]; }); };
    ws.onopen = () => { if (done) return; done = true; clearTimeout(openTo); res({
      send: (method, params = {}, ms) => new Promise((ok, no) => {
        const i = ++id, limit = ms || CDP_TIMEOUT_MS;
        const t = setTimeout(() => { if (pend[i]) { delete pend[i]; no(new Error('CDP ' + method + ' got no answer within ' + Math.round(limit / 1000) + ' s')); } }, limit);
        pend[i] = { ok: (v) => { clearTimeout(t); ok(v); }, no: (e) => { clearTimeout(t); no(e); } };
        try { ws.send(JSON.stringify({ id: i, method, params })); } catch (e) { pend[i].no(e); delete pend[i]; }
      }),
      on: (f) => handlers.push(f), close: () => { try { ws.close(); } catch (e) {} } }); };
    ws.onerror = (e) => { clearTimeout(openTo); if (!done) { done = true; rej(e instanceof Error ? e : new Error('CDP WebSocket error')); } failAll('CDP WebSocket error'); };
    ws.onclose = () => { clearTimeout(openTo); if (!done) { done = true; rej(new Error('CDP WebSocket closed before opening')); } failAll('CDP WebSocket closed (tab or browser gone)'); };
    ws.onmessage = (m) => { const d = JSON.parse(m.data); if (d.id && pend[d.id]) { d.error ? pend[d.id].no(new Error(JSON.stringify(d.error))) : pend[d.id].ok(d.result); delete pend[d.id]; } else handlers.forEach((h) => h(d)); };
  });
}
module.exports = { targets, connect };
