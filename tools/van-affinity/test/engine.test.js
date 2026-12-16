/* Engine tests: REAL routes (Late RTS pre-loadout snapshot, Dec 10) and REAL vans (sign-out TODAY tabs) with FAKE history (test only). */
'use strict';
const assert = require('assert');
const E = require('../src/engine.js');
const L = require('../pipeline/lib.js');
const Fleet = require('../pipeline/build-fleet.js');
let pass = 0, fail = 0;
function t(name, fn) { try { fn(); pass++; console.log('PASS - ' + name); } catch (e) { fail++; console.log('FAIL - ' + name + ' :: ' + e.message); } }
const TODAY = '2026-12-10';
const data = {};
['DII5', 'DII4'].forEach(st => {
  const snap = JSON.parse(L.fs.readFileSync(__dirname + '/fixtures/snap-' + st + '-2026-12-10-pre.json', 'utf8'));
  const fleetRows = Fleet.build(st, L.readGrid(__dirname + '/fixtures/signout-' + st + '-TODAY.read.json'), null, null, Date.parse('2026-12-10T13:00:00Z'));
  data[st] = { routes: E.routesFromSnapshot(snap), fleet: E.fleetFromRows(fleetRows, st) };
});
/* FAKE history: seeded, test only. Each driver drove 2-5 vans of their route's type over the 30 days. */
function rng(seed) { let a = seed >>> 0; return () => { a = (a + 0x6d2b79f5) | 0; let x = Math.imul(a ^ (a >>> 15), 1 | a); x = (x + Math.imul(x ^ (x >>> 7), 61 | x)) ^ x; return ((x ^ (x >>> 14)) >>> 0) / 4294967296; }; }
function fakeHistory(st, seed) {
  const r = rng(seed), out = [], { routes, fleet } = data[st];
  routes.forEach(rt => {
    const rule = E.routeRule(rt); if (!rule.allowed.length) return;
    const pool = fleet.filter(v => rule.allowed.indexOf(v.type) >= 0); if (!pool.length) return;
    const k = 2 + Math.floor(r() * 4), picks = [];
    while (picks.length < Math.min(k, pool.length)) { const v = pool[Math.floor(Math.pow(r(), 1.3) * pool.length)]; if (picks.indexOf(v) < 0) picks.push(v); }
    picks.forEach((v, j) => { const n = Math.max(1, Math.round((12 - j * 3) * (0.6 + r() * 0.8))); for (let d = 1; d <= n; d++) out.push({ date: E.addDays(TODAY, -d - j), tid: rt.tid, name: rt.driver, vin4: v.vin4 }); });
  });
  return out;
}
const H5 = fakeHistory('DII5', 7), H4 = fakeHistory('DII4', 11);
const run = (st, extra) => E.recommend(Object.assign({ today: TODAY, routes: data[st].routes, fleet: data[st].fleet, history: st === 'DII5' ? H5 : H4 }, extra || {}));

t('inputs are the real files (DII5 74 CX routes, DII4 25; vans from sign-out)', () => {
  assert.strictEqual(data.DII5.routes.length, 74); assert.strictEqual(data.DII4.routes.length, 25);
  assert.ok(data.DII5.fleet.length > 100 && data.DII4.fleet.length > 35);
});
t('route rules: nursery + On-Road Experience -> XL or L; standard -> own type; CDV tracked', () => {
  assert.deepStrictEqual(E.routeRule({ code: 'CX1', svc: 'Nursery Route Level 3', nurseryLevel: 3 }).allowed, ['XL', 'L']);
  assert.deepStrictEqual(E.routeRule({ code: 'CX1', svc: 'Standard Parcel - On-Road Experience: Driver' }).allowed, ['XL', 'L']);
  assert.deepStrictEqual(E.routeRule({ code: 'CX1', svc: 'Standard Parcel Electric - Rivian MEDIUM' }).allowed, ['EDV']);
  assert.deepStrictEqual(E.routeRule({ code: 'CX1', svc: 'Standard Parcel - Custom Delivery Van 14ft' }).allowed, ['CDV']);
  assert.deepStrictEqual(E.routeRule({ code: 'CX1', svc: 'Standard Parcel - Extra Large Van - US' }).allowed, ['XL']);
  assert.strictEqual(E.routeRule({ code: 'TX71', svc: 'Standard Parcel - Large Van' }).kind, 'CYCLE0');
});
['DII5', 'DII4'].forEach(st => {
  const res = run(st);
  t(st + ': every recommended van is service-type compliant, never grounded/unavailable, never given twice', () => {
    const used = {};
    res.rows.forEach(r => {
      if (!r.vin4) return;
      const v = res.byVin[r.vin4];
      assert.ok(r.rule.allowed.indexOf(v.type) >= 0, r.code + ' got ' + v.type + ' for ' + r.rule.label);
      assert.ok(!v.grounded && !v.unavailable, r.code + ' got grounded/unavailable ' + v.name);
      assert.ok(!used[r.vin4], v.name + ' given twice'); used[r.vin4] = r.code;
    });
  });
  t(st + ': rows without a van are flagged "Not service-type compliant"', () => {
    res.rows.filter(r => !r.vin4).forEach(r => assert.ok(/^Not service-type compliant: no /.test(r.flag) || r.kind === 'unknownType', r.code + ' blank without flag'));
  });
  t(st + ': Last Resort van only when no other van of an allowed type is free', () => {
    res.rows.filter(r => r.kind === 'lastResort').forEach(r => {
      const free = res.rows[0] && Object.values(res.byVin).filter(v => r.rule.allowed.indexOf(v.type) >= 0 && !v.grounded && !v.unavailable && !v.lastResort && !res.owner[v.vin4]);
      assert.strictEqual(free.length, 0, r.code + ' got a Last Resort van while ' + free.length + ' normal vans were free');
      assert.ok(/LAST RESORT/.test(r.why));
    });
  });
  console.log('   ' + st + ' summary: ' + JSON.stringify(res.summary));
});
t('grounded fallback: making a driver\'s #1 van grounded moves them to their next van, with the reason', () => {
  const base = run('DII5');
  const row = base.rows.find(r => r.kind === 'top' && r.cand.length >= 2);
  const top = row.vin4;
  const fleet = data.DII5.fleet.map(v => v.vin4 === top ? Object.assign({}, v, { grounded: true, status: 'Grounded (Cortex)' }) : v);
  const res = E.recommend({ today: TODAY, routes: data.DII5.routes, fleet, history: H5 });
  const r2 = res.rows.find(r => r.code === row.code);
  assert.notStrictEqual(r2.vin4, top);
  assert.ok(Object.values(res.owner).length && !Object.keys(res.owner).includes(top), 'grounded van still assigned');
  assert.ok(r2.why.indexOf('#1 ' + base.byVin[top].name + ' grounded') === 0, r2.why);
  console.log('   ' + row.code + ' ' + row.driver + ': ' + r2.why);
});
t('conflict: highest run count wins a shared #1 van; the other driver falls back and the reason names the winner', () => {
  const v = data.DII4.fleet.find(x => x.type === 'EDV' && !x.grounded && !x.lastResort && !x.unavailable);
  const v2 = data.DII4.fleet.filter(x => x.type === 'EDV' && !x.grounded && !x.lastResort && !x.unavailable)[1];
  const edv = data.DII4.routes.filter(r => E.routeRule(r).kind === 'EDV').slice(0, 2);
  const h = [];
  for (let d = 1; d <= 9; d++) h.push({ date: E.addDays(TODAY, -d), tid: edv[0].tid, name: edv[0].driver, vin4: v.vin4 });
  for (let d = 1; d <= 5; d++) h.push({ date: E.addDays(TODAY, -d), tid: edv[1].tid, name: edv[1].driver, vin4: v.vin4 });
  for (let d = 6; d <= 8; d++) h.push({ date: E.addDays(TODAY, -d), tid: edv[1].tid, name: edv[1].driver, vin4: v2.vin4 });
  const res = E.recommend({ today: TODAY, routes: data.DII4.routes, fleet: data.DII4.fleet, history: h });
  const a = res.rows.find(r => r.code === edv[0].code), b = res.rows.find(r => r.code === edv[1].code);
  assert.strictEqual(a.vin4, v.vin4); assert.strictEqual(a.kind, 'top');
  assert.strictEqual(b.vin4, v2.vin4); assert.strictEqual(b.kind, 'fallback');
  assert.ok(b.why.indexOf('taken by ' + edv[0].driver + ' (9 vs 5)') > 0, b.why);
  console.log('   ' + b.code + ': ' + b.why);
});
t('30-day window: runs older than 30 days and today are ignored', () => {
  const r = data.DII4.routes[0], v = data.DII4.fleet[0];
  const A = E.buildAffinity([{ date: E.addDays(TODAY, -31), tid: r.tid, vin4: v.vin4 }, { date: E.addDays(TODAY, -30), tid: r.tid, vin4: v.vin4 }, { date: TODAY, tid: r.tid, vin4: v.vin4 }], TODAY);
  assert.strictEqual(A.aff[E.driverKey(r.tid)][v.vin4].runs, 1);
});
t('compliance flag: with every EDV grounded, EDV routes stay blank and are flagged (no XL/L substitute)', () => {
  const fleet = data.DII4.fleet.map(v => v.type === 'EDV' ? Object.assign({}, v, { grounded: true }) : v);
  const res = E.recommend({ today: TODAY, routes: data.DII4.routes, fleet, history: H4 });
  const edv = res.rows.filter(r => r.rule.kind === 'EDV');
  assert.ok(edv.length > 10);
  edv.forEach(r => { assert.strictEqual(r.vin4, ''); assert.strictEqual(r.flag, 'Not service-type compliant: no EDV van available'); });
});
t('real shortage today: DII5 EDV routes vs operational EDVs', () => {
  const res = run('DII5');
  const edvRoutes = res.rows.filter(r => r.rule.kind === 'EDV').length;
  const edvOk = data.DII5.fleet.filter(v => v.type === 'EDV' && !v.grounded && !v.unavailable && !v.lastResort).length;
  const edvLR = data.DII5.fleet.filter(v => v.type === 'EDV' && !v.grounded && !v.unavailable && v.lastResort).length;
  const lr = res.rows.filter(r => r.rule.kind === 'EDV' && r.kind === 'lastResort').length, nc = res.rows.filter(r => r.rule.kind === 'EDV' && r.kind === 'notCompliant').length;
  assert.strictEqual(lr, Math.min(edvLR, Math.max(0, edvRoutes - edvOk)));
  assert.strictEqual(nc, Math.max(0, edvRoutes - edvOk - edvLR));
  console.log('   DII5: ' + edvRoutes + ' EDV routes, ' + edvOk + ' normal EDVs, ' + edvLR + ' Last Resort EDVs -> ' + lr + ' on Last Resort, ' + nc + ' not compliant');
});
t('override conflict: giving Bob a van another driver holds blanks that row with a clear flag', () => {
  const res = run('DII5');
  const holders = res.rows.filter(r => r.vin4 && r.rule.kind === 'EDV');
  const bob = holders[0], alice = holders[1], van = alice.vin4, bobOld = bob.vin4;
  const out = E.applyOverride(res, bob.code, van);
  assert.ok(out.blanked && out.blanked.code === alice.code);
  const a2 = res.rows.find(r => r.code === alice.code), b2 = res.rows.find(r => r.code === bob.code);
  assert.strictEqual(a2.vin4, ''); assert.strictEqual(a2.kind, 'conflictBlank');
  assert.ok(a2.flag.indexOf('Blanked: ' + res.byVin[van].name + ' was given to ' + bob.driver + ' (' + bob.code + ')') === 0, a2.flag);
  assert.strictEqual(b2.vin4, van); assert.strictEqual(b2.kind, 'override');
  assert.ok(!res.owner[bobOld], 'Bob\'s old van should be free');
  console.log('   ' + a2.code + ': ' + a2.flag);
});
t('override rules: grounded and non-compliant vans are refused; choices list only compliant types', () => {
  const res = run('DII5');
  const edvRow = res.rows.find(r => r.rule.kind === 'EDV');
  const xl = data.DII5.fleet.find(v => v.type === 'XL' && !v.grounded);
  assert.ok(/not service-type compliant/.test(E.applyOverride(res, edvRow.code, xl.vin4).error));
  const g = data.DII5.fleet.find(v => v.type === 'EDV' && v.grounded);
  assert.ok(/grounded/.test(E.applyOverride(res, edvRow.code, g.vin4).error));
  const ch = E.choicesFor(res, edvRow.code);
  assert.ok(ch.length && ch.every(c => c.type === 'EDV'));
  assert.ok(ch.filter(c => c.disabled).every(c => c.state === 'grounded' || c.state));
});
t('Submit with saved overrides: overrides are fixed first, everyone else is re-recommended around them', () => {
  const base = run('DII5');
  const holders = base.rows.filter(r => r.vin4 && r.rule.kind === 'EDV');
  const ov = [{ code: holders[0].code, vin4: holders[1].vin4, at: 1 }];
  const res = run('DII5', { overrides: ov });
  const b = res.rows.find(r => r.code === holders[0].code), a = res.rows.find(r => r.code === holders[1].code);
  assert.strictEqual(b.vin4, holders[1].vin4); assert.strictEqual(b.kind, 'override');
  assert.notStrictEqual(a.vin4, holders[1].vin4);
  assert.ok(a.vin4 || a.kind === 'notCompliant');
});
t('saved override on a van that became grounded is dropped with a note', () => {
  const base = run('DII4');
  const r = base.rows.find(x => x.vin4);
  const fleet = data.DII4.fleet.map(v => v.vin4 === r.vin4 ? Object.assign({}, v, { grounded: true }) : v);
  const res = E.recommend({ today: TODAY, routes: data.DII4.routes, fleet, history: H4, overrides: [{ code: r.code, vin4: r.vin4, at: 1 }] });
  assert.ok(res.notes.some(n => n.indexOf(r.code + ': saved override') === 0 && /grounded/.test(n)));
  assert.notStrictEqual(res.rows.find(x => x.code === r.code).vin4, r.vin4);
});
t('CDV routes get CDV affinity like any other type', () => {
  const res = run('DII5');
  const cdv = res.rows.filter(r => r.rule.kind === 'CDV');
  assert.strictEqual(cdv.length, 2);
  cdv.forEach(r => { if (r.vin4) assert.strictEqual(res.byVin[r.vin4].type, 'CDV'); else assert.ok(/no CDV van/.test(r.flag)); });
  console.log('   CDV: ' + cdv.map(r => r.code + ' ' + (r.vin4 ? res.byVin[r.vin4].name + ' (' + r.kind + ')' : r.flag)).join('; '));
});
t('name-keyed history (no transporter ID) still matches the route driver', () => {
  const r = data.DII4.routes.find(x => E.routeRule(x).kind === 'EDV'), v = data.DII4.fleet.find(x => x.type === 'EDV' && !x.grounded);
  const res = E.recommend({ today: TODAY, routes: [r], fleet: data.DII4.fleet, history: [{ date: E.addDays(TODAY, -2), tid: '', name: r.driver.toUpperCase(), vin4: v.vin4 }] });
  assert.strictEqual(res.rows[0].vin4, v.vin4);
});
/* Last Resort rule (Clifford, Dec 11 2026): never recommend a Last Resort van while another compliant van is free;
   use one only when nothing else fits; the row is marked LAST RESORT. Small synthetic fleet, test only. */
(() => {
  const V = (vin4, type, o) => Object.assign({ vin4, name: 'V' + vin4, type, grounded: false, lastResort: false, unavailable: false, status: 'Operational' }, o || {});
  const R = (code, driver, svc, nurseryLevel) => ({ code, driver, tid: 'T' + code, svc: svc || 'Standard Parcel Electric - Rivian MEDIUM', nurseryLevel: nurseryLevel || 0 });
  const hist = (code, vin4, n) => Array.from({ length: n }, (_, i) => ({ date: E.addDays(TODAY, -1 - i), tid: 'T' + code, name: 'D' + code, vin4 }));
  t('Last Resort: a driver whose favorite van is Last Resort still gets a normal van while one is free', () => {
    const res = E.recommend({ today: TODAY, routes: [R('CX1', 'D1')], fleet: [V('L1', 'EDV', { lastResort: true }), V('N1', 'EDV')], history: hist('CX1', 'L1', 10) });
    assert.strictEqual(res.rows[0].vin4, 'N1'); assert.notStrictEqual(res.rows[0].kind, 'lastResort');
  });
  t('Last Resort: used only when no normal compliant van is free, and the row says LAST RESORT', () => {
    const res = E.recommend({ today: TODAY, routes: [R('CX1', 'D1'), R('CX2', 'D2')], fleet: [V('L1', 'EDV', { lastResort: true }), V('N1', 'EDV')], history: hist('CX1', 'N1', 5).concat(hist('CX2', 'L1', 8)) });
    const r2 = res.rows.find(r => r.code === 'CX2');
    assert.strictEqual(res.rows.find(r => r.code === 'CX1').vin4, 'N1');
    assert.strictEqual(r2.vin4, 'L1'); assert.strictEqual(r2.kind, 'lastResort'); assert.ok(/LAST RESORT/.test(r2.why), r2.why);
  });
  t('Last Resort: nursery route takes a normal Large before a Last Resort Extra large', () => {
    const res = E.recommend({ today: TODAY, routes: [R('CX1', 'D1', 'Nursery Route Level 2', 2)], fleet: [V('L1', 'XL', { lastResort: true }), V('N1', 'L')], history: hist('CX1', 'L1', 9) });
    assert.strictEqual(res.rows[0].vin4, 'N1');
  });
  t('Last Resort: a grounded/unavailable normal van does not count as free; LR used and marked', () => {
    const res = E.recommend({ today: TODAY, routes: [R('CX1', 'D1')], fleet: [V('L1', 'EDV', { lastResort: true }), V('G1', 'EDV', { grounded: true }), V('U1', 'EDV', { unavailable: true })], history: [] });
    assert.strictEqual(res.rows[0].vin4, 'L1'); assert.strictEqual(res.rows[0].kind, 'lastResort'); assert.ok(/LAST RESORT/.test(res.rows[0].why));
  });
  t('Last Resort: dispatch override onto a Last Resort van is marked "(Last Resort van)"', () => {
    const res = E.recommend({ today: TODAY, routes: [R('CX1', 'D1')], fleet: [V('L1', 'EDV', { lastResort: true }), V('N1', 'EDV')], history: [] });
    E.applyOverride(res, 'CX1', 'L1');
    assert.strictEqual(res.byVin[res.rows[0].vin4].lastResort, true); assert.ok(/Last Resort/.test(res.rows[0].why), res.rows[0].why);
  });
  t('Last Resort: real DII5 fleet with no history: nursery routes move to free Large vans, so no Extra large route is put on Last Resort', () => {
    const res = E.recommend({ today: TODAY, routes: data.DII5.routes, fleet: data.DII5.fleet, history: [] });
    const xlNormalFree = Object.values(res.byVin).filter(v => v.type === 'XL' && !v.grounded && !v.unavailable && !v.lastResort && !res.owner[v.vin4]).length;
    res.rows.filter(r => r.vin4 && res.byVin[r.vin4].lastResort).forEach(r => {
      const freeNormal = Object.values(res.byVin).filter(v => r.rule.allowed.indexOf(v.type) >= 0 && !v.grounded && !v.unavailable && !v.lastResort && !res.owner[v.vin4]);
      assert.strictEqual(freeNormal.length, 0, r.code + ' on Last Resort while normal vans of its type are free');
      assert.strictEqual(r.kind, 'lastResort');
    });
    /* station-wide: no LR row while a flexible route holds a normal van of the LR row's type and a normal van of the flexible type is free */
    res.rows.filter(r => r.kind === 'lastResort').forEach(r => {
      const t0 = res.byVin[r.vin4].type;
      res.rows.filter(f => f.rule.allowed.length > 1 && f.vin4 && !f.override && res.byVin[f.vin4].type === t0 && !res.byVin[f.vin4].lastResort).forEach(f => {
        const alt = Object.values(res.byVin).filter(v => f.rule.allowed.indexOf(v.type) >= 0 && v.type !== t0 && !v.grounded && !v.unavailable && !v.lastResort && !res.owner[v.vin4]);
        assert.strictEqual(alt.length, 0, r.code + ' on Last Resort while ' + f.code + ' could move');
      });
    });
    console.log('   DII5 no history: ' + JSON.stringify(res.summary) + ', free normal XL left ' + xlNormalFree);
  });
  t('Last Resort: synthetic, nursery on normal XL moves to free normal L so the XL route avoids Last Resort', () => {
    const routes = [R('CX1', 'D1', 'Nursery Route Level 1', 1), R('CX2', 'D2', 'Standard Parcel - Extra Large Van - US')];
    const res = E.recommend({ today: TODAY, routes, fleet: [V('X1', 'XL'), V('L9', 'XL', { lastResort: true }), V('G1', 'L')], history: [] });
    const n = res.rows.find(r => r.code === 'CX1'), x = res.rows.find(r => r.code === 'CX2');
    assert.strictEqual(x.vin4, 'X1'); assert.notStrictEqual(x.kind, 'lastResort');
    assert.strictEqual(n.vin4, 'G1');
  });
  t('Last Resort: synthetic, a nursery route already on a familiar XL is moved to a free L so the XL route avoids Last Resort', () => {
    const routes = [R('CX1', 'D1', 'Nursery Route Level 1', 1), R('CX2', 'D2', 'Standard Parcel - Extra Large Van - US')];
    const res = E.recommend({ today: TODAY, routes, fleet: [V('X1', 'XL'), V('L9', 'XL', { lastResort: true }), V('G1', 'L')], history: hist('CX1', 'X1', 6) });
    const n = res.rows.find(r => r.code === 'CX1'), x = res.rows.find(r => r.code === 'CX2');
    assert.strictEqual(x.vin4, 'X1'); assert.notStrictEqual(x.kind, 'lastResort');
    assert.strictEqual(n.vin4, 'G1'); assert.ok(/moved from Extra large so CX2 does not need a Last Resort van/.test(n.why), n.why);
  });
  t('Last Resort: synthetic, when no L is free the XL route gets the Last Resort XL, marked', () => {
    const routes = [R('CX1', 'D1', 'Nursery Route Level 1', 1), R('CX2', 'D2', 'Standard Parcel - Extra Large Van - US')];
    const res = E.recommend({ today: TODAY, routes, fleet: [V('X1', 'XL'), V('L9', 'XL', { lastResort: true })], history: hist('CX1', 'X1', 6) });
    const x = res.rows.find(r => r.code === 'CX2');
    assert.strictEqual(res.rows.find(r => r.code === 'CX1').vin4, 'X1');
    assert.strictEqual(x.vin4, 'L9'); assert.strictEqual(x.kind, 'lastResort'); assert.ok(/LAST RESORT/.test(x.why));
  });
  t('Last Resort: real fleets, no recommended row sits on a Last Resort van without the LAST RESORT mark', () => {
    ['DII5', 'DII4'].forEach(st => run(st).rows.forEach(r => {
      if (r.vin4 && r.kind !== 'override' && r.byVin) return;
      const res = run(st); const rr = res.rows.find(x => x.code === r.code);
      if (rr.vin4 && res.byVin[rr.vin4].lastResort) { assert.strictEqual(rr.kind, 'lastResort', st + ' ' + rr.code); assert.ok(/LAST RESORT/.test(rr.why)); }
    }));
  });
})();
console.log('\n' + pass + ' passed, ' + fail + ' failed');
L.fs.writeFileSync(__dirname + '/engine-results.json', JSON.stringify({ pass, fail, at: new Date().toISOString() }));
process.exit(fail ? 1 : 0);
