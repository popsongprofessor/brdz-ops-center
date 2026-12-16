/* Pace Check v2 (Dec 11 2026): A.all keeps transporter_id -> personal_phone_number for EVERY associate row, read separately with
   window.__prAllPhones(); the reminder subset logic and window.__prPhones() are unchanged.
   Dec 14 2026 FIX: the Associates page IGNORES station=ALL in its URL and requests only ONE station (DII5), so the page's own request held only DII5 (DII4 reminder phones were missing:
   today's DII4 phones file had 0 entries). window.__prAssocLoad(companyId, ['ALL','DII4','DII5']) makes the same read-only GET the page makes (credentials, same origin) once per station,
   merges by transporter id, and records per-station results. __prPhones() / __prAllPhones() then also return fetched, complete (all three reads returned rows) and stations
   ({ST: {associates, withPhone}}).
   In-page Associates read (injected before Cortex's own code). READ-ONLY. Keeps transporter_id -> personal_phone_number ONLY for the
   transporter ids in window.__prWant (set by the capture script). Read with window.__prPhones(); delete with window.__prPhonesCleanup(). */
(() => {
  if (window.__prA) return;
  const A = window.__prA = { phones: {}, rows: 0, seen: false, all: {}, ids: {}, idsSt: {}, fetched: {} };   // all: every associate's personal phone (Pace Check v2 day file only; read with __prAllPhones)
  const STATIONS = ['ALL', 'DII4', 'DII5'];
  const take = (u, j) => {
    if (!/fetchDSPAssociates/.test(String(u))) return 0;
    const sm = /[?&]station=([A-Za-z0-9_-]+)/.exec(String(u)), stn = sm && sm[1].toUpperCase() !== 'ALL' ? sm[1].toUpperCase() : '';
    const t = j && j.tableData && j.tableData['dsp-associates-table-data']; if (!t || !Array.isArray(t.rows)) return 0;
    A.seen = true; const want = window.__prWant || {}; let n = 0;
    t.rows.forEach(x => { let o = x; if (typeof o === 'string') { try { o = JSON.parse(o); } catch (e) { return; } } n++;
      if (o && o.transporter_id && !A.ids[o.transporter_id]) A.rows++;   // rows = distinct associates (the same associate arrives once per request)
      if (o && o.transporter_id) { A.ids[o.transporter_id] = 1; if (stn) A.idsSt[o.transporter_id] = stn; }
      if (o && o.transporter_id && want[o.transporter_id] && o.personal_phone_number) A.phones[o.transporter_id] = String(o.personal_phone_number); if (o && o.transporter_id && o.personal_phone_number) A.all[o.transporter_id] = String(o.personal_phone_number); });
    return n;
  };
  const of = window.fetch;
  window.fetch = function () { return of.apply(this, arguments).then(r => { try { const u = r.url; r.clone().json().then(j => take(u, j)).catch(() => {}); } catch (e) {} return r; }); };
  const oo = XMLHttpRequest.prototype.open;
  XMLHttpRequest.prototype.open = function (m, u) { this.addEventListener('load', () => { try { take(u, JSON.parse(this.responseText)); } catch (e) {} }); return oo.apply(this, arguments); };
  window.__prAssocLoad = async (company, stations) => {
    for (const st of stations) {
      try {
        const u = '/workforce/api/v1/fetchDSPAssociates?companyId=' + encodeURIComponent(company) + '&operationalStatuses=ACTIVE%2CINACTIVE&station=' + encodeURIComponent(st);
        const r = await of.call(window, u, { credentials: 'include' }), j = await r.json();
        const n = take(u, j); A.fetched[st] = { ok: r.ok !== false && n > 0, n };
      } catch (e) { A.fetched[st] = { ok: false, n: 0 }; }
    }
    return JSON.stringify({ fetched: A.fetched });
  };
  const extra = () => {
    const stations = {};
    ['DII4', 'DII5'].forEach(st => { const ids = Object.keys(A.idsSt).filter(t => A.idsSt[t] === st); stations[st] = { associates: ids.length, withPhone: ids.filter(t => A.all[t]).length }; });
    const complete = STATIONS.every(st => A.fetched[st] && A.fetched[st].ok && A.fetched[st].n > 0) && Object.keys(A.ids).length >= (A.fetched.ALL ? A.fetched.ALL.n : Infinity);
    return { fetched: A.fetched, complete: !!complete, stations };
  };
  window.__prPhones = () => JSON.stringify(Object.assign({ seen: A.seen, rows: A.rows, phones: A.phones }, extra()));
  window.__prAllPhones = () => JSON.stringify(Object.assign({ seen: A.seen, rows: A.rows, all: A.all || {} }, extra()));
  window.__prPhonesCleanup = () => { delete window.__prA; delete window.__prAllPhones; delete window.__prPhones; delete window.__prWant; delete window.__prAssocLoad; return 'clean'; };
})();
