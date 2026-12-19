'use strict';
// 9mo (app.9mo.ai) Coaching & Discipline, through the signed-in page of the collector's Chrome (cookie sess-9mo on api.9mo.ai).
// Same API the page uses (read-only recon 2026-12-18, Mac ~/brdz-collector/data/recon/9mo-api.md). Open /scorecard/daily first:
// the homepage always asks to log in (Clifford). People data holds phones/emails: keep it in memory only, never log or store it.
const API = 'https://api.9mo.ai/api';
const ENTRY = 'https://app.9mo.ai/scorecard/daily';

class NineMo {
  constructor(tab) { this.tab = tab; this.tenant = null; }
  static async open(browser, { entry = ENTRY } = {}) {
    const tab = await browser.openTab(); await tab.goto(entry);
    const n = new NineMo(tab);
    const s = await n.req('GET', '/auths/session', null, { raw: true });
    const t = (((s && s.tenantAndUsers) || [])[0] || {}).tenant;
    n.tenant = t && t.id; n.session = s;
    return n;
  }
  async close() { await this.tab.close(); }
  async req(method, path, body, { raw } = {}) {
    const headers = { accept: 'application/json' }; if (this.tenant) headers['X-Tenant-ID'] = this.tenant; if (body) headers['content-type'] = 'application/json';
    const r = await this.tab.evaluate(`fetch(${JSON.stringify(API + path)}, { method: ${JSON.stringify(method)}, credentials: 'include', headers: ${JSON.stringify(headers)}${body ? ', body: ' + JSON.stringify(JSON.stringify(body)) : ''} })
      .then(async r => ({ status: r.status, body: await r.text().catch(() => '') })).catch(e => ({ status: 0, error: String(e) }))`);
    if (r.status === 401) throw new Error('9MO_SIGNIN');
    let j = null; try { j = r.body ? JSON.parse(r.body) : null; } catch (e) {}
    if (r.status < 200 || r.status >= 300) throw new Error(`9mo ${method} ${path.split('?')[0]}: HTTP ${r.status}${j && j.message ? ' ' + j.message : ''}`);
    if (raw) return j;
    if (j && j.status && j.status !== 'success') throw new Error(`9mo ${method} ${path.split('?')[0]}: ${j.message || j.status}`);
    return j ? j.data : null;
  }
  // All discipline rows for the filters (pageSize max 200). Unknown params are silently ignored by 9mo, so only use known ones.
  async disciplines(params = {}) {
    const rows = [];
    for (let page = 1; page < 50; page++) {
      const q = new URLSearchParams({ page, pageSize: 200, sortKey: 'incidentDate', sortDir: 'desc' });
      for (const [k, v] of Object.entries(params)) for (const x of [].concat(v)) q.append(k, x);
      const d = await this.req('GET', '/disciplines?' + q);
      rows.push(...(d.rows || [])); if (!d.next) break;
    }
    return rows;
  }
  async people() {   // id -> {id, name, station, transporterId, phone}; includes OFFBOARDED so old records still join
    const d = await this.req('GET', '/peoples?status=ACTIVE,INACTIVE,SUSPENDED,OFFBOARDED'), out = {};
    for (const p of (Array.isArray(d) ? d : (d && d.rows) || [])) out[p.id] = { id: p.id, name: p.fullName || p.name || '', preferred: p.preferredName || '', station: p.station || '', transporterId: p.transporterId || '', status: p.operationalStatus || '', phone: p.phone || p.phoneNumber || p.mobile || '' };
    return out;
  }
  areas() { return this.req('GET', '/disciplines/areas-with-sub-areas'); }
  users() { return this.req('GET', '/users/?includeInactive=true'); }
  signature() { return this.req('GET', '/users/me/signature'); }
  detail(id) { return this.req('GET', '/disciplines/' + encodeURIComponent(id)); }
  prior(driverId, before) { return this.req('GET', `/disciplines/prior?driverId=${encodeURIComponent(driverId)}&before=${before}`); }
  createDraft(body) { return this.req('POST', '/disciplines', { ...body, status: 'draft' }); }
  send(id) { return this.req('POST', `/disciplines/${encodeURIComponent(id)}/send`); }
  remove(id) { return this.req('DELETE', '/disciplines/' + encodeURIComponent(id)); }
}

const norm = s => String(s || '').toLowerCase().normalize('NFKD').replace(/[^a-z ]/g, ' ').replace(/\s+/g, ' ').trim();
// Cortex driver -> 9mo person: transporter id first, then exact full name, then first + last name; unique matches only.
function matchPerson(people, { name, tid, station }) {
  const all = Object.values(people);
  if (tid) { const m = all.filter(p => p.transporterId && p.transporterId === tid); if (m.length === 1) return m[0]; }
  const n = norm(name), fl = x => { const w = norm(x).split(' '); return w.length > 1 ? w[0] + ' ' + w[w.length - 1] : w[0]; };
  for (const test of [p => norm(p.name) === n, p => fl(p.name) === fl(name), p => p.preferred && fl(p.preferred + ' ' + p.name.split(' ').pop()) === fl(name)]) {
    let m = all.filter(test); if (m.length > 1 && station) m = m.filter(p => p.station === station);
    if (m.length === 1) return m[0];
    if (m.length > 1) return null;
  }
  return null;
}
const statusLabel = s => ({ sent: 'Awaiting Signature', signed: 'Signed', draft: 'Draft', refused_to_sign: 'Refused to Sign', coached_verbally: 'Coached Verbally' })[s] || s;
module.exports = { NineMo, matchPerson, statusLabel, norm, ENTRY };
