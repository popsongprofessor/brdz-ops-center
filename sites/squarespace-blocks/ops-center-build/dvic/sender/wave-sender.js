'use strict';
/* Reference implementation (and test target) of the routine's SEND CELL. The saved routine prompt contains the same logic as a TS cell that calls the user-Quo sendMessage tool;
   this module takes the Quo call as an argument so the mocked tests prove the behaviour: one Quo call per text, from the Operations number, content exactly as in the wave file, each result
   saved to the results file IMMEDIATELY (so an approval re-run of the cell never sends the same text twice), nothing printed except request_id=status (never a phone number).
   results[request_id] = 'ok' | 'error: <raw text>'; sender/send-record.js classifies errors: declined / refused (clear Quo refusal, may be pressed again) / unknown (timeout: never retried) */
const S = require('./store.js');
function classifyError(e) {
  const m = String(e && e.message ? e.message : e);
  if (/declin|not approved|denied|rejected by (the )?(owner|user)/i.test(m)) return 'declined';
  if (/invalid|not a valid|must belong|unsupported|not found|bad request|\b40[0-4]\b|\b422\b|too long|opted.?out|unsubscribed|blocked/i.test(m)) return 'refused: ' + S.scrub(m, 90);
  return 'unknown';
}
function classifyResult(res) {
  const t = typeof res === 'string' ? res : JSON.stringify(res || {});
  if (res && (res.error || res.isError || res.success === false)) return classifyError(res.error || res.message || t);
  if (/"error"|"isError":true|"success":false/i.test(t)) return classifyError(t);
  return 'ok';
}
async function runWave(io) {   // io = { read(path)->string|null, write(path,string), sendMessage(input)->Promise, wavePath, resultsPath }
  const wave = JSON.parse(io.read(io.wavePath));
  if (wave.from !== S.QUO.from) throw new Error('wave is not from the Operations number');
  const lines = [], readRes = () => { try { return JSON.parse(io.read(io.resultsPath) || '{}'); } catch (e) { return {}; } };
  for (const c of wave.calls) {
    if (readRes()[c.request_id] !== undefined) { lines.push(c.request_id + '=' + (readRes()[c.request_id] === 'ok' ? 'ok' : 'error') + ' (already done)'); continue; }
    let v;
    if (!/^\+1[2-9]\d{9}$/.test(c.to) || typeof c.content !== 'string' || c.content.length < 10 || c.content.length > 480) v = 'error: bad wave entry (invalid)';
    else {
      try { const res = await io.sendMessage({ from: wave.from, to: c.to, content: c.content }); v = classifyResult(res) === 'ok' ? 'ok' : 'error: ' + String(typeof res === 'string' ? res : JSON.stringify(res)).slice(0, 300); }
      catch (e) { v = 'error: ' + String(e && e.message ? e.message : e).slice(0, 300); }
    }
    const results = readRes(); results[c.request_id] = v; io.write(io.resultsPath, JSON.stringify(results));    // saved NOW: a re-run of the cell never repeats this send
    lines.push(c.request_id + '=' + (v === 'ok' ? 'ok' : 'error'));
  }
  return lines;
}
module.exports = { runWave, classifyError, classifyResult };
