/* Run in Lucy's signed-in Cortex tab (any logistics.amazon.com page). Read-only same-origin GET.
   Endpoint from the handoff: /fleet-management/api/vehicles?vehicleStatuses=ACTIVE,MAINTENANCE,PENDING
   Live payload shape (Dec 7 2026): { meta, data: { vehicles, vehicleIssuesStatusCode, ... } }.
   There is no station/service-area field on those records; station membership comes from the
   sign-out sheet (last four of the VIN). Status is still taken from Cortex (ACTIVE / MAINTENANCE / PENDING).
   Returns ONLY van name (dspVehicleId), last 6 of VIN, status, and a station code if Cortex ever provides one.
   Full VINs are never returned. */
(async function () {
  var r = await fetch('/fleet-management/api/vehicles?vehicleStatuses=ACTIVE,MAINTENANCE,PENDING', { credentials: 'include' });
  if (!r.ok) return JSON.stringify({ error: 'HTTP ' + r.status });
  var j = await r.json();
  var list = Array.isArray(j) ? j
    : (j && j.data && Array.isArray(j.data.vehicles)) ? j.data.vehicles
    : (j && Array.isArray(j.vehicles)) ? j.vehicles
    : (j && Array.isArray(j.data)) ? j.data
    : (j && Array.isArray(j.items)) ? j.items
    : null;
  if (!Array.isArray(list)) {
    var keys = (j && typeof j === 'object') ? Object.keys(j) : [];
    return JSON.stringify({ error: 'unexpected vehicles payload', keys: keys });
  }
  function stationOf(v) {
    var s = v.stationCode || v.station || v.serviceAreaCode || v.deliveryStation || '';
    s = String(s).toUpperCase().match(/DII[45]/); return s ? s[0] : '';
  }
  return JSON.stringify(list.map(function (v) {
    var vin = String(v.vin || v.VIN || '');
    return { name: String(v.dspVehicleId || v.vehicleName || v.name || ''), vin6: vin.slice(-6),
             status: String(v.status || v.vehicleStatus || ''), station: stationOf(v) };
  }).filter(function (v) { return v.vin6.length >= 4; }));
})();
