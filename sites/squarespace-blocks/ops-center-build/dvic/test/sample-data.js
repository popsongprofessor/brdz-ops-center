// ======================= SAMPLE / FAKE DATA FOR TESTS ONLY =======================
// Every name, VIN, route code and route id below is invented. Nothing here is real BRDZ data.
const SA5 = 'ee398185-5f7b-4242-b63b-7defc3651b01', SA4 = '010acaed-66b1-44e8-983f-2165ee4604e3';
function build(now) {
  const H = 3600e3, m = 60e3;
  // "now" is e.g. 11:00 ET; local midnight ET computed by caller
  return {
    SA5, SA4,
    stats: { data: [
      { vehicleIdentifier: 'TESTVIN00000A1111', inspectionDetails: [{ reportType: 'PRE_TRIP_DVIC', serviceAreaId: SA5 }] },
      { vehicleIdentifier: 'TESTVIN00000B2222', inspectionDetails: [{ reportType: 'PRE_TRIP_DVIC', serviceAreaId: SA5 }] },
      { vehicleIdentifier: 'TESTVIN00000C3333', inspectionDetails: [{ reportType: 'PRE_TRIP_DVIC', serviceAreaId: SA5 }, { reportType: 'POST_TRIP_DVIC', serviceAreaId: SA5 }] },
      { vehicleIdentifier: 'TESTVIN00000D4444', inspectionDetails: [{ reportType: 'PRE_TRIP_DVIC', serviceAreaId: SA4 }] },     // other station
      { vehicleIdentifier: 'TESTVIN00000E5555', inspectionDetails: [{ reportType: 'POST_TRIP_DVIC', serviceAreaId: SA5 }] },    // post-trip only
      { vehicleIdentifier: 'TESTVIN00000F6666', inspectionDetails: [{ reportType: 'PRE_TRIP_DVIC', serviceAreaId: SA5 }] },
      { vehicleIdentifier: 'TESTVIN00000G7777', inspectionDetails: [{ reportType: 'PRE_TRIP_DVIC', serviceAreaId: SA5 }] }
    ] },
    byVin: (t0) => ({   // t0 = local midnight ms
      TESTVIN00000A1111: { data: [
        { reportType: 'PRE_TRIP_DVIC', reporterName: 'Sample Alpha Tester', startDate: t0 + 9 * H, endDate: t0 + 9 * H + 75e3 },        // 75s (old)
        { reportType: 'PRE_TRIP_DVIC', reporterName: 'Sample Alpha Tester', startDate: t0 + 9 * H + 20 * m, endDate: t0 + 9 * H + 20 * m + 130e3 } // redo 130s -> newest wins (pass)
      ] },
      TESTVIN00000B2222: { data: [
        { reportType: 'PRE_TRIP_DVIC', reporterName: 'Fake Bravo Jr', startDate: (t0 + 9.5 * H) / 1000, endDate: (t0 + 9.5 * H + 61e3) / 1000 } // seconds timestamps, 61s
      ] },
      TESTVIN00000C3333: { data: [
        { reportType: 'POST_TRIP_DVIC', reporterName: 'Demo Charlie', startDate: t0 + 9 * H, endDate: t0 + 9 * H + 10e3 },    // post-trip ignored
        { reportType: 'PRE_TRIP_DVIC', reporterName: 'Demo Charlie', startDate: t0 + 9.2 * H, endDate: null }                 // unavailable
      ] },
      TESTVIN00000D4444: { data: [{ reportType: 'PRE_TRIP_DVIC', reporterName: 'Other Station Person', startDate: t0 + 9 * H, endDate: t0 + 9 * H + 20e3 }] },
      TESTVIN00000E5555: { data: [{ reportType: 'POST_TRIP_DVIC', reporterName: 'Post Only', startDate: t0 + 9 * H, endDate: t0 + 9 * H + 20e3 }] },
      TESTVIN00000F6666: { data: [
        { reportType: 'PRE_TRIP_DVIC', reporterName: 'Mock Sweeper Person', startDate: t0 + 9.1 * H, endDate: t0 + 9.1 * H + 200e3 },     // sweeper, pass
        { reportType: 'PRE_TRIP_DVIC', reporterName: 'Late Logged', startDate: t0 + 19 * H, endDate: t0 + 19 * H + 30e3 },                // 7 PM start: after the 11 AM check, so not counted then
        { reportType: 'PRE_TRIP_DVIC', reporterName: 'Yesterday Person', startDate: t0 - 3 * H, endDate: t0 - 3 * H + 30e3 }              // yesterday -> ignored
      ] },
      TESTVIN00000G7777: { data: [
        { reportType: 'PRE_TRIP_DVIC', reporterName: 'Echo Q Delta', startDate: t0 + 9.3 * H, endDate: t0 + 9.3 * H + 89e3 }              // 89s -> under
      ] }
    }),
    routes: [
      { routeCode: 'CX901', routeId: 'TEST-R-1', driver: 'Sample Alpha Tester' },
      { routeCode: 'CX902', routeId: 'TEST-R-2', driver: 'Fake Middle Bravo' },     // matches inspector "Fake Bravo Jr"
      { routeCode: 'CX903', routeId: 'TEST-R-3', driver: 'Demo Charlie' },
      { routeCode: 'CX904', routeId: 'TEST-R-4', driver: 'Echo Delta' },
      { routeCode: 'CX905', routeId: 'TEST-R-5', driver: 'Nobody Yet Inspected' },
      { routeCode: 'CX906', routeId: 'TEST-R-6', driver: '' }                      // unassigned
    ]
  };
}
module.exports = { build };
