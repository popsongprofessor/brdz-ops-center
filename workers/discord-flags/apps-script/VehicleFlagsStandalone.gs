/* OPTION B ONLY. Use this file only if Vehicle Flags is deployed as its OWN Apps Script project (not hooked into the
 * existing Ops Center project). It supplies the doGet/doPost that the hooks would otherwise add to. If you hooked
 * VehicleFlags.gs into the existing Ops Center doGet/doPost, DO NOT add this file (two doPost functions would clash).
 * The standalone project must be created while signed in as the account that owns the data sheet (or have edit access to it). */
function doGet(e) { return vfHandleGet_(e) || vfOut_({ ok: true, app: 'BRDZ Vehicle Flags', version: VF_VERSION }); }
function doPost(e) {
  var body;
  try { body = JSON.parse((e && e.postData && e.postData.contents) || '{}'); } catch (err) { return vfOut_({ ok: false, error: 'bad json' }); }
  return vfHandlePost_(body) || vfOut_({ ok: false, error: 'unknown action' });
}
