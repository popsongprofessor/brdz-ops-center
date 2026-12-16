# Tests (EXAMPLE DATA ONLY; no live site, sheet, script, Slack, Cortex or FleetOS is contacted)
- `node unit.test.js`: builder rules (100+ mi long routes, maintenance stays in counts but is not recommended, shortfall notes, privacy, read_miles.py).
- `node page.test.js`: real existing Operations Center block + Morning Count block + EDV block in headless Chrome, fake gviz sheet, offline placeholder map tiles. Screenshots in `screenshots/` (all show the yellow "EXAMPLE DATA" banner).
- `sample/make-sample.js`: deterministic fake routes/vans ("EX-…" van names, made-up VIN digits). EX-BISON is the in-maintenance example.
- `node refresh.test.js`: on-demand refresh pipeline (request watcher charge/full/dedupe/cooldowns, FleetOS-only prep, charge post/verify/cleanup, status marking). CSV fixtures only.
- `node refresh-ui.test.js`: headless Chrome test of the Refresh charge status / Refresh map buttons (EDV block alone, Form + sheets faked, screenshots refresh-*.png). `page.test.js` needs puppeteer-core at /workspace/ops-center-build/test/node_modules (symlink to any puppeteer-core copy).
