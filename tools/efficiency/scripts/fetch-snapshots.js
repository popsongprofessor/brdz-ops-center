// Read-only: pulls the Snapshots tab of "BRDZ Late RTS Data" (link-shared, gviz CSV) and saves unpacked snapshots to data/.
// Never writes to any sheet.
const fs = require('fs'), path = require('path');
const LIB = '/workspace/ops-center-build/late-rts/pipeline/';
const lib = require(LIB + 'onroad-lib.js'), store = require(LIB + 'sheet-store.js');
(async () => {

  const rows0 = await lib.fetchTab(lib.SHEET_ID, "Snapshots");
  const rows = rows0;
  const out = path.join(__dirname, '..', 'data');
  let n = 0;
  rows.slice(1).forEach(r => {
    let s; try { s = store.unpackSnapshot(r); } catch (e) { return; }
    if (!s || !s.station) return;
    const f = path.join(out, `snap-${s.station}-${s.date}-${s.mode}.json`);
    fs.writeFileSync(f, JSON.stringify(s)); n++;
    console.log(f, s.status, s.pulledAt, (s.routes || []).length + ' routes');
  });
  console.log(n + ' snapshots saved');
})().catch(e => { console.error('fetch failed:', e.message); process.exit(1); });
