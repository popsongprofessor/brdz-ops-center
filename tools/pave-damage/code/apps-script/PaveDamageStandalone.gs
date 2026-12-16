/* OPTION B ONLY. Use this file only if PAVE Damage is deployed as its OWN Apps Script project (not hooked into the existing
 * Ops Center project). It supplies the doGet/doPost that the hooks would otherwise add to. If you hooked PaveDamage.gs into the
 * existing Ops Center doGet/doPost, DO NOT add this file (two doPost functions would clash).
 * Create the standalone project while signed in as the account that owns the data sheet (or has edit access to it). */
function doGet(e) { return pdHandleGet_(e) || pdOut_({ ok: true, app: 'BRDZ PAVE Damage', version: PD_VERSION }); }
function doPost(e) {
  var body;
  try { body = JSON.parse((e && e.postData && e.postData.contents) || '{}'); } catch (err) { return pdOut_({ ok: false, error: 'bad json' }); }
  return pdHandlePost_(body) || pdOut_({ ok: false, error: 'unknown action' });
}
