// Parser tests on the two real sample condition reports, through BOTH word sources:
//   pdftotext -bbox (box helper) and pdf.js 3.11.174 (what the dashboard runs in the browser).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { execFileSync } from 'node:child_process';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const C = require('../shared/pave-core.js');
const pdfjs = require('./node_modules/pdfjs-dist/legacy/build/pdf.js');
const DIR = process.env.PAVE_SAMPLE_DIR || '/home/box/Downloads';
const AD = DIR + '/AMWT-AD6OHD06GT_en.pdf', KO = DIR + '/AMWT-KONBQAT7IA_en.pdf';
const have = fs.existsSync(AD) && fs.existsSync(KO);

const viaPdftotext = (f) => C.parseReportWords(C.wordsFromBboxHtml(execFileSync('pdftotext', ['-bbox', f, '-']).toString('utf8')));
async function viaPdfjs(f) {
  const doc = await pdfjs.getDocument({ data: new Uint8Array(fs.readFileSync(f)), disableFontFace: true, verbosity: 0 }).promise;
  let words = [];
  for (let i = 1; i <= doc.numPages; i++) {
    const pg = await doc.getPage(i), vp = pg.getViewport({ scale: 1 }), tc = await pg.getTextContent();
    words = words.concat(C.wordsFromPdfjsItems(tc.items, i - 1, vp.height));
  }
  return C.parseReportWords(words);
}

const EXPECT_AD = [   // id, component, score ('I' = Included), priority, new, method
  ['4', 'Right Quarter Panel', 4, false, false, 'Replace'], ['2', 'Right Quarter Panel', 'I', true, false, 'Replace'], ['3', 'Right Quarter Panel', 'I', true, false, 'Replace'],
  ['5', 'Right Quarter Panel', 'I', false, false, 'Repair & Refinish'], ['6', 'Right Quarter Panel', 'I', false, false, 'Repair & Refinish'],
  ['7', 'Right Quarter Panel', 'I', false, false, 'Replace'], ['13', 'Right Quarter Panel', 'I', false, false, 'Replace'], ['14', 'Right Quarter Panel', 'I', false, false, 'Replace'],
  ['16', 'Right Quarter Panel', 'I', false, false, 'Repair & Refinish'], ['11', 'Right Roof Line', 4, false, false, 'Replace'],
  ['9', 'Right Roof Line', 'I', true, false, 'Replace'], ['10', 'Right Roof Line', 'I', true, false, 'Replace'], ['12', 'Right Roof Line', 'I', true, false, 'Replace'],
  ['8', 'Right Taillight', 2, false, false, 'Replace'], ['17', 'Front Right Door Body Side Molding', 1, true, true, 'Replace'],
  ['15', 'Front Right Fender Trim', 1, true, false, 'Replace'], ['18', 'Rear Right Quarter Side Molding', 1, false, true, 'Replace'], ['19', 'Center Rear Light', 2, false, true, 'Replace'],
];

for (const [name, run] of [['pdftotext', async (f) => viaPdftotext(f)], ['pdf.js', viaPdfjs]]) {
  test(`${name}: AMWT-AD6OHD06GT (Poor, priority damages) parses exactly`, { skip: !have && 'sample PDFs not on this box' }, async () => {
    const r = await run(AD);
    assert.deepEqual([r.sessionKey, r.ymm, r.vinMasked, r.inspectionDate], ['AMWT-AD6OHD06GT', '2025 Rivian Delivery', '7FCEHEB2*N***0244', 'December 02, 2026 @ 14:33 UTC']);
    assert.deepEqual([r.grade, r.gradeName, r.fcsTotal, r.fcsFromRows, r.priorityDetected, r.groundingRisk], [2, 'POOR', 15, 15, true, true]);
    assert.deepEqual(r.sides, { front: 0, back: 2, left: 0, right: 13 });
    assert.deepEqual([r.prevSessionKey, r.prevInspectionDate], ['AMWT-UO234CUSTN', 'July 18, 2026 @ 00:33']);
    assert.deepEqual(r.newIds, ['19', '17', '18']);
    assert.deepEqual(r.warnings, []);
    assert.equal(r.damages.length, 18);
    assert.deepEqual(r.damages.map((d) => [d.id, d.component, d.included ? 'I' : d.score, d.priority, d.isNew, d.method]), EXPECT_AD);
    assert.equal(r.damages.filter((d) => d.priority).length, 7);
    const roof = r.damages.find((d) => d.id === '9');
    assert.deepEqual([roof.damageType, roof.severity], ['Has Severe Dent - Not Through Paint', '> 20 inches']);
    // the plan Clifford's team would make by hand: every priority component, nothing else -> FCS 5, grade 4 Good
    const plan = C.cheapestPath(C.repairUnits(r));
    assert.deepEqual(plan.fixKeys, ['right quarter panel', 'right roof line', 'front right door body side molding', 'front right fender trim']);
    assert.deepEqual([plan.fcsBefore, plan.gradeBefore, plan.fcsAfter, plan.gradeAfter, plan.cost], [15, 2, 5, 4, 900 + 900 + 150 + 150]);
    assert.equal(C.scoreSession({ csvFcs: 15, csvGrade: 2 }, r).warnings.length, 0);
  });
  test(`${name}: AMWT-KONBQAT7IA (Great, no damage) parses clean`, { skip: !have && 'sample PDFs not on this box' }, async () => {
    const r = await run(KO);
    assert.deepEqual([r.sessionKey, r.ymm, r.vinMasked, r.inspectionDate], ['AMWT-KONBQAT7IA', '2027 RIVIAN EDV', '7FCEHBD2*N***0119', 'December 07, 2026 @ 15:43 UTC']);
    assert.deepEqual([r.grade, r.gradeName, r.fcsTotal, r.priorityDetected, r.groundingRisk, r.damages.length], [5, 'GREAT', 0, false, false, 0]);
    assert.deepEqual([r.prevSessionKey, r.prevInspectionDate], ['AMWT-RIQWRN3RAP', 'November 11, 2026 @ 20:26']);
    assert.deepEqual(r.warnings, []);
  });
}
test('parser flags a mismatch instead of guessing', () => {
  const r = C.parseReportWords([]);
  assert.ok(r.warnings.length);
});
