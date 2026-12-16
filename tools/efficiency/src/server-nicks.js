/* Server nicknames for ❤️ reactors (Dec 12 2026).
   The browser read of Discord's "View Reactions" list often records the GLOBAL display name in the "server nickname" column
   (Dec 12 DII5: luke03187 came back as "Luke | Luke", but his DII5 server nickname is "Luke Calnan"; Dec 10 it was captured correctly).
   The BRDZ Robot bot keeps a member list per server (id, nick = server nickname, global_name, username). This fills each reactor's
   server nickname from that list, matched ONLY by exact username (never by name), so same-first-name drivers can be told apart.
   Read-only and offline: it reads the cached member files and never calls Discord. Pure apart from reading those files. */
'use strict';
const fs = require('fs'), path = require('path');
const GUILD = { DII5: '1338554115969781834', DII4: '1532467808103829696' };
const BOT_DIR = process.env.BRDZ_DISCORD_BOT_DIR || '/workspace/brdz-discord-bot';

/** Returns { members: [...], updatedAt, file } or null when no member list is available. */
function loadMembers(station, dir) {
  const f = path.join(dir || BOT_DIR, 'members-' + GUILD[station] + '.json');
  try { const m = JSON.parse(fs.readFileSync(f, 'utf8')); const list = Array.isArray(m) ? m : m.members;
    return Array.isArray(list) ? { members: list, updatedAt: Array.isArray(m) ? null : m.updated_at || null, file: f } : null; } catch (e) { return null; }
}
const lc = s => String(s || '').trim().toLowerCase();
/** reactors: [{ display, nickname?, username? }]. Returns { reactors: enriched copies, filled: [{ username, was, nick }], missing: bool, updatedAt } */
function fillServerNicks(reactors, station, opts) {
  opts = opts || {};
  const ml = opts.members ? { members: opts.members, updatedAt: null } : loadMembers(station, opts.dir);
  if (!ml) return { reactors: reactors.map(r => Object.assign({}, r)), filled: [], missing: true, updatedAt: null };
  const byUser = {};
  ml.members.forEach(m => { if (m && m.username) (byUser[lc(m.username)] = byUser[lc(m.username)] || []).push(m); });
  const filled = [];
  const out = reactors.map(r => {
    const c = Object.assign({}, r);
    const hits = r.username ? byUser[lc(r.username)] || [] : [];
    if (hits.length !== 1) return c;                                  // unknown or ambiguous username: leave as captured
    const m = hits[0], nick = m.nick && String(m.nick).trim();
    if (!nick) return c;                                              // no server nickname set: nothing to add
    if (lc(c.nickname) === lc(nick)) return c;
    // Replace the captured "nickname" only when it is missing or is just the global display name / username copied over
    // (the browser read's usual miss). A captured nickname that differs from both is kept, and the member-list nick is added as serverNick.
    const copied = !c.nickname || lc(c.nickname) === lc(c.display) || lc(c.nickname) === lc(r.username) || lc(c.nickname) === lc(m.global_name);
    if (copied) { filled.push({ username: r.username, was: c.nickname || null, nick }); c.nickname = nick; }
    else if (lc(c.nickname) !== lc(nick)) c.serverNick = nick;
    return c;
  });
  return { reactors: out, filled, missing: false, updatedAt: ml.updatedAt };
}
module.exports = { fillServerNicks, loadMembers, GUILD };
