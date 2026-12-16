/* Injected before Cortex's own code on the scheduling page (READ-ONLY). Keeps only what the Night Roster needs from the page's OWN
   responses: rosters (names, shifts, work blocks), work-buckets (block counts by service type) and shift definitions.
   Emails, phone numbers and employee ids are dropped here, inside the page, and never leave it. */
(() => {
  if (window.__nrCap) return;
  const S = window.__nrCap = { people: {}, buckets: {}, shiftDefs: {}, rosterHits: 0, bucketHits: 0, weeks: {} };
  const keepShift = a => ({ n: String(a.shiftName || '').trim(), m: a.mappingStatus || '', c: a.comment ? String(a.comment).slice(0, 120) : '' });
  const keepRes = r => ({ svc: r.serviceTypeName || '', min: r.durationInMinutes || null, st: r.status || '' });
  const take = (u, j) => {
    u = String(u);
    if (/\/rosters\?/.test(u) && j && Array.isArray(j.data)) {
      S.rosterHits++; const q = new URLSearchParams(u.split('?')[1] || ''); S.weeks[q.get('fromDate') + '_' + q.get('toDate')] = j.data.length;
      j.data.forEach(d => {
        const id = d.driverPersonId; if (!id) return;
        const p = S.people[id] = S.people[id] || { id, name: d.driverName || '', first: d.driverFirstName || '', last: d.driverLastName || '', status: d.driverOperationalStatus || '', sa: d.serviceAreaId || '', pos: d.positions || [], quals: d.qualifications || [], shifts: {}, res: {} };
        Object.keys(d.shiftAssignmentsMap || {}).forEach(k => { p.shifts[k] = (d.shiftAssignmentsMap[k] || []).map(keepShift); });
        Object.keys(d.reservationsMap || {}).forEach(k => { p.res[k] = (d.reservationsMap[k] || []).map(keepRes); });
      });
    }
    if (/\/work-buckets\?/.test(u) && j && j.data && typeof j.data === 'object') {
      S.bucketHits++;
      Object.keys(j.data).forEach(k => { S.buckets[k] = (j.data[k] || []).map(b => ({ svc: b.serviceTypeName || '', pos: b.requiredPosition || '', start: b.startTimeInMinutes, offered: b.offeredQuantity || 0, assigned: b.assignedQuantity || 0, primary: !!b.primary, rescue: !!b.rescueServiceType })); });
    }
    if (/\/api\/v2\/shifts\?/.test(u) && j && Array.isArray(j.data)) j.data.forEach(s => { S.shiftDefs[String(s.shiftName || '').trim()] = { type: s.shiftType || '', color: s.colorCode || '', pos: s.shiftPosition || '', status: s.status || '' }; });
  };
  const of = window.fetch; window.fetch = function () { return of.apply(this, arguments).then(r => { try { const u = r.url; r.clone().json().then(j => take(u, j)).catch(() => {}); } catch (e) {} return r; }); };
  const oo = XMLHttpRequest.prototype.open; XMLHttpRequest.prototype.open = function (m, u) { this.addEventListener('load', () => { try { take(u, JSON.parse(this.responseText)); } catch (e) {} }); return oo.apply(this, arguments); };
  window.__nrState = () => JSON.stringify({ people: Object.keys(S.people).length, rosterHits: S.rosterHits, bucketHits: S.bucketHits, weeks: S.weeks, bucketDays: Object.keys(S.buckets) });
  window.__nrExport = () => JSON.stringify(S);
  window.__nrCleanup = () => { delete window.__nrCap; delete window.__nrState; delete window.__nrExport; return 'clean'; };
})();
