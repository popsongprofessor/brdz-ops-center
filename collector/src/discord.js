'use strict';
// Discord through the BRDZ Robot bot (REST API, no browser). Token in .env DISCORD_BOT_TOKEN, never logged.
// Reads #shift-swaps and posts swap results. post() honours dryRun (kept in DATA_DIR/hr-dry-run/ instead of sent).
const fs = require('fs'), path = require('path');
const API = 'https://discord.com/api/v10';
const SHIFT_SWAPS = {
  DII5: { guild: '1338554115969781834', channel: '1338554116175167594' },
  DII4: { guild: '1532467808103829696', channel: '1532467813644767233' }
};
const sleep = ms => new Promise(r => setTimeout(r, ms));

class Discord {
  constructor({ token, dryRun = true, dataDir, log = () => {}, fetchImpl = globalThis.fetch } = {}) {
    Object.assign(this, { token, dryRun, dataDir, log, fetchImpl }); this.nicks = {};
  }
  async _req(method, p, body) {
    if (!this.token) throw new Error('DISCORD_BOT_TOKEN not set in .env');
    for (let i = 0; i < 4; i++) {
      const r = await this.fetchImpl(API + p, { method, headers: { authorization: 'Bot ' + this.token, 'content-type': 'application/json' }, body: body ? JSON.stringify(body) : undefined });
      if (r.status === 429) { const j = await r.json().catch(() => ({})); await sleep(Math.ceil((j.retry_after || 1) * 1000)); continue; }
      if (r.status === 404 && /\/members\//.test(p)) return null;   // left the server
      if (!r.ok) throw new Error(`Discord ${method} ${p.split('?')[0]}: HTTP ${r.status}`);
      return r.status === 204 ? null : r.json();
    }
    throw new Error('Discord rate limit');
  }
  // Messages newer than sinceMs, oldest first: {id, authorId, author, nick, at, content, replyTo, bot}
  async messagesSince(st, sinceMs) {
    const { guild, channel } = SHIFT_SWAPS[st], out = []; let before = '';
    for (let page = 0; page < 20; page++) {
      const batch = await this._req('GET', `/channels/${channel}/messages?limit=100${before ? '&before=' + before : ''}`);
      if (!batch || !batch.length) break;
      let done = false;
      for (const m of batch) {
        const at = Date.parse(m.timestamp); if (at < sinceMs) { done = true; break; }
        out.push({ id: m.id, authorId: m.author.id, author: m.author.global_name || m.author.username, bot: !!m.author.bot, at: m.timestamp,
          content: String(m.content || ''), replyTo: m.message_reference ? m.message_reference.message_id : '' });
      }
      if (done || batch.length < 100) break;
      before = batch[batch.length - 1].id;
    }
    out.reverse();
    for (const m of out) m.nick = await this.nick(guild, m.authorId, m.author);
    return out;
  }
  async nick(guild, userId, fallback) {
    const k = guild + ':' + userId; if (k in this.nicks) return this.nicks[k];
    let n = fallback; try { const m = await this._req('GET', `/guilds/${guild}/members/${userId}`); if (m && m.nick) n = m.nick; } catch (e) {}
    return (this.nicks[k] = n);
  }
  // One post in the station's #shift-swaps; mentions limited to the given user ids (never @everyone / roles).
  async post(st, content, { replyTo, mentionIds = [] } = {}) {
    const body = { content, allowed_mentions: { parse: [], users: mentionIds.filter(x => /^\d{5,25}$/.test(x)) } };
    if (replyTo) body.message_reference = { message_id: replyTo, fail_if_not_exists: false };
    if (this.dryRun) {
      const dir = path.join(this.dataDir, 'hr-dry-run'); fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
      const f = path.join(dir, `${new Date().toISOString().replace(/[:.]/g, '-')}-discord-${st}.json`);
      fs.writeFileSync(f, JSON.stringify(body, null, 1), { mode: 0o600 }); this.log(`discord: DRY RUN post kept in ${f}`);
      return { dryRun: true };
    }
    return this._req('POST', `/channels/${SHIFT_SWAPS[st].channel}/messages`, body);
  }
}
const messageLink = (st, id) => `https://discord.com/channels/${SHIFT_SWAPS[st].guild}/${SHIFT_SWAPS[st].channel}/${id}`;
module.exports = { Discord, SHIFT_SWAPS, messageLink };
