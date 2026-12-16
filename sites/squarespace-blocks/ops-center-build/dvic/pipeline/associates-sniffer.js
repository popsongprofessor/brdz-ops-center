/* DVIC texts: in-page Cortex Associates read (injected BEFORE Cortex's own code; READ-ONLY, nothing is clicked or changed).
   Keeps, for every associate row of the fetchDSPAssociates response: transporter id, display name, personal phone (and an active/inactive status text when the row has one).
   window.__dvAssoc() -> JSON {seen, rows, keys, associates:[{tid,name,phone,status}]}.  window.__dvAssocCleanup() removes every trace from the page.
   Dec 14 2026 fix: the Associates page IGNORES station=ALL in its URL and requests only ONE station (DII5), so the page's own request is not the whole company.
   window.__dvAssocLoad(companyId, ['ALL','DII4','DII5']) therefore makes the same read-only GET the page makes (credentials, same origin) once per station and merges by transporter id;
   rows fetched per station are tagged with that station. Resolves to JSON {fetched:{ST:{ok,n}}}.
   "keys" is the list of field NAMES (never values) of the first row, so a missing name field can be diagnosed without exposing anyone's data. */
(() => {
  if (window.__dvA) return;
  const A = window.__dvA = { seen: false, rows: 0, keys: [], byTid: {}, fetched: {} };
  const str = v => (typeof v === 'string' ? v.trim() : '');
  function nameOf(o) {
    for (const k of ['name', 'full_name', 'fullName', 'transporter_name', 'transporterName', 'associate_name', 'associateName', 'display_name', 'displayName', 'employee_name', 'driver_name']) { const v = str(o[k]); if (v) return v; }
    const f = str(o.first_name) || str(o.firstName), l = str(o.last_name) || str(o.lastName);
    if (f || l) return (f + ' ' + l).trim();
    for (const k of Object.keys(o)) { if (/name/i.test(k) && !/company|station|position|role|type|file|user|dsp|legal_entity/i.test(k)) { const v = str(o[k]); if (/^\S+\s+\S+/.test(v)) return v; } }
    return '';
  }
  const take = (u, j) => {
    if (!/fetchDSPAssociates/.test(String(u))) return 0;
    const sm = /[?&]station=([A-Za-z0-9_-]+)/.exec(String(u)), stn = sm && sm[1].toUpperCase() !== 'ALL' ? sm[1].toUpperCase() : '';
    let n = 0;
    const t = j && j.tableData && j.tableData['dsp-associates-table-data']; if (!t || !Array.isArray(t.rows)) return 0;
    A.seen = true;
    t.rows.forEach(x => {
      let o = x; if (typeof o === 'string') { try { o = JSON.parse(o); } catch (e) { return; } }
      if (!o || typeof o !== 'object') return;
      n++; if (!A.keys.length) A.keys = Object.keys(o).slice(0, 60);
      const tid = str(o.transporter_id) || str(o.transporterId); if (!tid) { A.rows++; return; }
      const old = A.byTid[tid]; if (!old) A.rows++;   // rows = distinct associates seen (the same associate arrives once per request)
      A.byTid[tid] = { tid, name: nameOf(o), phone: str(o.personal_phone_number) || str(o.personalPhoneNumber), status: str(o.status) || str(o.operational_status) || str(o.associate_status), station: stn || (old && old.station) || '' };
    });
    return n;
  };
  const of = window.fetch;
  window.fetch = function () { return of.apply(this, arguments).then(r => { try { const u = r.url; r.clone().json().then(j => take(u, j)).catch(() => {}); } catch (e) {} return r; }); };
  const oo = XMLHttpRequest.prototype.open;
  XMLHttpRequest.prototype.open = function (m, u) { this.addEventListener('load', () => { try { take(u, JSON.parse(this.responseText)); } catch (e) {} }); return oo.apply(this, arguments); };
  window.__dvAssocLoad = async (company, stations) => {
    for (const st of stations) {
      try {
        const u = '/workforce/api/v1/fetchDSPAssociates?companyId=' + encodeURIComponent(company) + '&operationalStatuses=ACTIVE%2CINACTIVE&station=' + encodeURIComponent(st);
        const r = await of.call(window, u, { credentials: 'include' }), j = await r.json();
        const n = take(u, j); A.fetched[st] = { ok: !!(r.ok !== false) && n > 0, n };
      } catch (e) { A.fetched[st] = { ok: false, n: 0 }; }
    }
    return JSON.stringify({ fetched: A.fetched });
  };
  window.__dvAssoc = () => JSON.stringify({ seen: A.seen, rows: A.rows, keys: A.keys, fetched: A.fetched, associates: Object.keys(A.byTid).map(k => A.byTid[k]) });
  window.__dvAssocSeen = () => JSON.stringify({ seen: A.seen, rows: A.rows });
  window.__dvAssocCleanup = () => { delete window.__dvA; delete window.__dvAssoc; delete window.__dvAssocSeen; delete window.__dvAssocLoad; delete window.__dvAssocCleanup; return 'clean'; };
})();
