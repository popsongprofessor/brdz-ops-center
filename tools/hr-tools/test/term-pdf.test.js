// node test/term-pdf.test.js — robot/term-pdf generator: validation, facts-only rendering, ordering, escaping, real PDF output.
const assert = require('assert'), fs = require('fs'), path = require('path'), os = require('os'), { execFileSync } = require('child_process');
const G = require('../robot/term-pdf/generate.js');
const DIR = path.join(__dirname, '..', 'robot', 'term-pdf', 'example');
const EX = JSON.parse(fs.readFileSync(path.join(DIR, 'example-bundle.json'), 'utf8'));
const clone = (o) => JSON.parse(JSON.stringify(o));
const results = []; let failed = 0;
async function t(name, fn) { try { await fn(); results.push('ok  ' + name); } catch (e) { failed++; results.push('FAIL ' + name + ': ' + (e.message || e).split('\n')[0]); } }
const html = (b) => G.buildHtml(b, DIR);
const text = (h) => h.replace(/<style>[\s\S]*?<\/style>/, '').replace(/<[^>]+>/g, ' ').replace(/&amp;/g, '&').replace(/\s+/g, ' ');
(async () => {
  await t('Example bundle validates with no errors or warnings', () => { const v = G.validate(EX); assert.deepStrictEqual(v, { errors: [], warnings: [] }); });
  await t('Validation: driver, station, reasons, period', () => {
    const b = clone(EX); delete b.driver.name; b.driver.station = 'XYZ'; b.reasons = ['Safety', 'Attitude']; b.period.from = '12/1/2026';
    const v = G.validate(b); assert.strictEqual(v.errors.length, 4, JSON.stringify(v.errors));
    assert.throws(() => html(b), /Invalid bundle/);
    assert.ok(G.validate(Object.assign(clone(EX), { reasons: [] })).errors.length);
  });
  await t('Warnings when a selected reason has no evidence', () => {
    const b = clone(EX); b.reasons = ['Safety', 'Quality', 'Pace', 'Reliability']; delete b.pace; delete b.reliability; b.scorecard.weeks = [];
    assert.strictEqual(G.validate(b).warnings.length, 3);
  });
  await t('Sections follow the selected reasons only, in fixed order, plus write-ups and sources', () => {
    const h = html(EX);
    const idx = ['Summary of termination reasons', 'Safety: Cortex driver scorecard', 'Pace', 'Reliability: schedule and call-outs', '9MO write-up history', 'Data sources and date range'].map((s) => h.indexOf('<h2>' + s + '</h2>'));
    assert.ok(idx.every((x) => x >= 0), JSON.stringify(idx)); assert.deepStrictEqual(idx.slice().sort((a, b) => a - b), idx);
    assert.ok(h.indexOf('Quality: Cortex driver scorecard') < 0, 'Quality not selected -> no Quality section');
  });
  await t('Summary numbers are computed from the bundle (tiers, pace %, attendance, call-outs, write-ups)', () => {
    const h = text(html(EX));
    assert.ok(/safety tier for 8 weeks \(Oct 11, 2026 to Nov 29, 2026\): Great 1, Fair 3, Poor 4\./.test(h), h.slice(0, 1500));
    assert.ok(/Average pace 17\.8 stops\/hour over 41 routes; station average 24\.6 stops\/hour \(28% below station average\)/.test(h));
    assert.ok(/112 shifts scheduled, 101 worked \(90%\); 11 call-outs \(5 early, 4 late, 2 no-call\/no-show\)/.test(h));
    assert.ok(/5 write-ups on record in the period/.test(h));
  });
  await t('Tables are most recent first even if the bundle is not', () => {
    const b = clone(EX); b.reliability.events.reverse(); b.writeups.items.reverse(); b.pace.routes.reverse(); b.scorecard.weeks.reverse();
    const h = text(html(b));
    assert.ok(h.indexOf('Mon Dec 7, 2026') < h.indexOf('Fri Jul 3, 2026'));
    assert.ok(h.indexOf('Thu Dec 3, 2026') < h.indexOf('Tue Nov 24, 2026') && h.indexOf('Tue Nov 24, 2026') < h.indexOf('Thu Nov 12, 2026'));
    assert.ok(h.indexOf('2026-W49') < h.indexOf('2026-W42'));
  });
  await t('Missing evidence is stated as missing (no filler text)', () => {
    const b = clone(EX); b.reasons = ['Quality', 'Pace', 'Reliability']; b.scorecard.weeks.forEach((w) => delete w.quality); delete b.pace; delete b.reliability; delete b.writeups;
    const h = text(html(b));
    assert.ok(/No scorecard quality data was included in this evidence bundle/.test(h));
    assert.ok(/No pace data was included/.test(h)); assert.ok(/No schedule\/reliability data was included/.test(h));
    assert.ok(/No 9MO write-up data was included/.test(h));
    const b2 = clone(EX); b2.writeups.items = []; assert.ok(/No 9MO write-ups were found for this driver in the period/.test(text(html(b2))));
  });
  await t('All bundle text is HTML-escaped (no markup injection from Cortex/9MO text)', () => {
    const b = clone(EX); b.writeups.items[0].description = '<img src=x onerror=alert(1)><script>bad()</script>'; b.driver.name = 'A <b>B</b>';
    const h = html(b); assert.ok(h.indexOf('<script>bad') < 0 && h.indexOf('<img src=x') < 0); assert.ok(h.indexOf('&lt;script&gt;bad()') >= 0); assert.ok(h.indexOf('A &lt;b&gt;B&lt;/b&gt;') >= 0);
  });
  await t('Screenshots are embedded as data URIs; a missing screenshot file fails loudly', () => {
    const h = html(EX); assert.strictEqual((h.match(/<img src="data:image\/png;base64,/g) || []).length, 2);
    const b = clone(EX); b.pace.routes[0].screenshots = ['does-not-exist.png']; assert.throws(() => html(b), /Screenshot not found/);
  });
  await t('EXAMPLE banner only for example bundles', () => {
    assert.ok(/EXAMPLE · FAKE DATA/.test(html(EX)));
    const b = clone(EX); delete b.example; assert.ok(!/EXAMPLE · FAKE DATA · NOT A REAL DRIVER/.test(html(b)));
  });
  await t('Renders a real multi-page PDF with the BRDZ HR footer (headless Chrome)', async () => {
    const out = path.join(os.tmpdir(), 'brdz-term-test-' + process.pid + '.pdf');
    await G.generate(EX, out, { baseDir: DIR });
    const buf = fs.readFileSync(out); assert.strictEqual(buf.slice(0, 4).toString(), '%PDF');
    const info = execFileSync('pdfinfo', [out]).toString(); const pages = +(info.match(/Pages:\s+(\d+)/) || [])[1]; assert.ok(pages >= 3, 'pages ' + pages);
    const txt = execFileSync('pdftotext', ['-layout', out, '-']).toString();
    assert.ok(/Prepared by BRDZ HR/.test(txt)); assert.ok(/Page 1 of \d/.test(txt)); assert.ok(/Termination Rationale/.test(txt));
    fs.unlinkSync(out);
  });
  await t('CLI: refuses an invalid bundle with exit 1', () => {
    const bad = path.join(os.tmpdir(), 'brdz-bad-' + process.pid + '.json'); fs.writeFileSync(bad, '{"reasons":[]}');
    let code = 0; try { execFileSync('node', [path.join(__dirname, '..', 'robot', 'term-pdf', 'generate.js'), '--bundle', bad, '--out', bad + '.pdf'], { stdio: 'pipe' }); } catch (e) { code = e.status; }
    assert.strictEqual(code, 1); assert.ok(!fs.existsSync(bad + '.pdf')); fs.unlinkSync(bad);
  });
  await t('Coverage: each section shows its actual date range; sources section has the coverage table incl. the 90-day pace note', () => {
    const h = html(EX);
    assert.ok(/Date range covered: Jun 14, 2026 to Dec 5, 2026 \(weekly scorecard, full review period\)/.test(h));
    assert.ok(/Pace period \(date range covered\)<\/th><td>Sep 10, 2026 to Dec 9, 2026 \(last 90 days of the review period; Cortex keeps route history for about 90 days\)/.test(h));
    assert.ok(/Schedule period \(date range covered\)<\/th><td>Jun 10, 2026 to Dec 9, 2026/.test(h));
    const src = h.slice(h.indexOf('<h2>Data sources and date range</h2>'));
    assert.ok(src.indexOf('class="covtab"') >= 0 && src.indexOf('class="covtab"') < src.indexOf('<ol>'), 'coverage table inside sources, before the list');
    ['Scorecard (Safety / Quality)', 'Pace and route history', 'Reliability (schedule / rosters)', '9MO write-ups'].forEach((l) => assert.ok(src.indexOf(l) >= 0, l));
    assert.ok(/Cortex route history only goes back about 90 days/.test(src));
  });
  await t('Coverage: scorecard range derived from weeks when scorecard.period is missing; unselected sections not listed', () => {
    const b = clone(EX); delete b.scorecard.period;
    const h = html(b); assert.ok(/Date range covered: Oct 11, 2026 to Dec 5, 2026 \(weeks with scorecard data\)/.test(h), 'derived');
    const b2 = clone(EX); b2.reasons = ['Reliability'];
    const src = html(b2).slice(html(b2).indexOf('class="covtab"'));
    assert.ok(src.indexOf('Reliability (schedule / rosters)') >= 0 && src.indexOf('Pace and route history') < 0 && src.indexOf('Scorecard (Safety') < 0);
  });
  await t('Coverage: bad section period is an error', () => {
    const b = clone(EX); b.pace.period.from = '9/10/2026'; assert.ok(G.validate(b).errors.some((e) => /pace\.period/.test(e)));
  });
  await t('Pace shows driver average and station average (all drivers, same days), method, and rescue info; warns if an average is missing', () => {
    const h = text(html(EX));
    assert.ok(/Driver average pace 17\.8 stops\/hour/.test(h)); assert.ok(/Station average pace \(all drivers, same days\) 24\.6 stops\/hour/.test(h));
    assert.ok(/How the averages are calculated/.test(h)); assert.ok(/Rescue: sent \(2 helpers\)/.test(h));
    assert.ok(/needed a rescue, or 60\+ minutes behind at the last stop/.test(h));
    const b = clone(EX); delete b.pace.stationAverage; assert.ok(G.validate(b).warnings.some((w) => /stationAverage missing/.test(w)));
    const b2 = clone(EX); b2.pace.routes = b2.pace.routes.concat(b2.pace.routes, b2.pace.routes); assert.ok(G.validate(b2).warnings.some((w) => /more than 5/.test(w)));
  });
  await t('Pace not selected: no pace section and no pace row in the coverage table', () => {
    const b = clone(EX); b.reasons = ['Safety', 'Reliability'];
    const h = html(b); assert.ok(h.indexOf('<h2>Pace</h2>') < 0); assert.ok(h.indexOf('Pace and route history') < 0);
  });
  console.log(results.join('\n')); console.log((results.length - failed) + ' pass, ' + failed + ' fail');
  fs.writeFileSync(path.join(__dirname, 'term-pdf-results.txt'), results.join('\n') + '\n' + (results.length - failed) + ' pass, ' + failed + ' fail\n');
  process.exit(failed ? 1 : 0);
})();
