'use strict';
// Read-only Slack client for the Amazon EDV channels (bot "BRDZ Collector"). Never posts, reacts or uploads.
// Only conversations.history (list today's files) and a file download into a private folder, deleted after use.
const fs = require('fs'), path = require('path');
const API = 'https://slack.com/api/';

class Slack {
  constructor({ token, fetchImpl = globalThis.fetch } = {}) { this.token = token; this.fetch = fetchImpl; }
  async call(method, params) {
    if (!this.token) throw new Error('no SLACK_BOT_TOKEN set');
    const r = await this.fetch(API + method + '?' + new URLSearchParams(params), { headers: { authorization: 'Bearer ' + this.token } });
    const j = await r.json().catch(() => ({ ok: false, error: 'HTTP ' + r.status }));
    if (!j.ok) throw new Error('slack ' + method + ': ' + (j.error || 'failed'));
    return j;
  }
  // Every file posted in the channel since `oldestMs`, newest first: { id, name, filetype, postedAt (ISO), postedMs, url }.
  async filesSince(channel, oldestMs) {
    const out = []; let cursor = '';
    for (let page = 0; page < 5; page++) {
      const j = await this.call('conversations.history', Object.assign({ channel, oldest: String(oldestMs / 1000), limit: '200' }, cursor ? { cursor } : {}));
      for (const m of j.messages || []) for (const f of m.files || []) {
        const ms = Math.round(Number(m.ts) * 1000);
        out.push({ id: f.id, name: f.name || f.title || '', filetype: f.filetype || '', postedMs: ms, postedAt: new Date(ms).toISOString(), url: f.url_private_download || f.url_private });
      }
      cursor = j.response_metadata && j.response_metadata.next_cursor; if (!cursor) break;
    }
    return out.sort((a, b) => b.postedMs - a.postedMs);
  }
  // Plain messages since oldestMs (oldest first): { user, text, postedMs }. Read-only.
  async messagesSince(channel, oldestMs) {
    const out = []; let cursor = '';
    for (let page = 0; page < 5; page++) {
      const j = await this.call('conversations.history', Object.assign({ channel, oldest: String(oldestMs / 1000), limit: '200' }, cursor ? { cursor } : {}));
      for (const m of j.messages || []) out.push({ user: m.user || m.bot_id || '', text: String(m.text || ''), postedMs: Math.round(Number(m.ts) * 1000) });
      cursor = j.response_metadata && j.response_metadata.next_cursor; if (!cursor) break;
    }
    return out.sort((a, b) => a.postedMs - b.postedMs);
  }
  // Downloads to dir/<fileId>.<ext> (mode 600) with mtime = posted time, so read_miles.py orders by post time.
  async download(file, dir) {
    if (!/^https:\/\/files\.slack\.com\//.test(String(file.url || ''))) throw new Error('unexpected file URL for ' + file.id);
    const r = await this.fetch(file.url, { headers: { authorization: 'Bearer ' + this.token } });
    if (!r.ok) throw new Error('download ' + file.id + ': HTTP ' + r.status);
    const buf = Buffer.from(await r.arrayBuffer());
    if (buf.slice(0, 2).toString() !== 'PK') throw new Error('download ' + file.id + ': not an xlsx (Slack may need files:read)');
    fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
    const f = path.join(dir, file.id + path.extname(file.name || '.xlsx').toLowerCase());
    fs.writeFileSync(f, buf, { mode: 0o600 }); fs.utimesSync(f, new Date(file.postedMs), new Date(file.postedMs));
    return f;
  }
}
module.exports = { Slack };
