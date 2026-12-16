#!/usr/bin/env node
/* Test double for /workspace/brdz-discord-bot/discord-cli.mjs. Channels live in the JSON file FAKE_DISCORD_DB: { "<channelId>": [ { id, content, timestamp } ... ] } (oldest first).
   read <ch> [--limit N] [--after id] --json ; post <ch> --text-file f --json (FAKE_DISCORD_POST_FAIL=403 makes it fail; FAKE_DISCORD_DOWN=1 fails every call). Every call is appended to FAKE_DISCORD_DB + '.calls'. */
'use strict';
const fs = require('fs');
const a = process.argv.slice(2), db = process.env.FAKE_DISCORD_DB;
fs.appendFileSync(db + '.calls', a.join(' ') + '\n');
if (process.env.FAKE_DISCORD_DOWN) { console.error('Discord API down'); process.exit(1); }
const get = n => { const i = a.indexOf('--' + n); return i >= 0 ? a[i + 1] : null; };
const data = JSON.parse(fs.existsSync(db) ? fs.readFileSync(db, 'utf8') : '{}'); const ch = a[1]; data[ch] = data[ch] || [];
if (a[0] === 'read') {
  let ms = data[ch].slice(); const after = get('after'); if (after) ms = ms.filter(m => BigInt(m.id) > BigInt(after));
  const lim = +get('limit') || 50; ms = after ? ms.slice(0, lim) : ms.slice(-lim);
  console.log(JSON.stringify({ channel_id: ch, count: ms.length, messages: ms }));
} else if (a[0] === 'post') {
  if (process.env.FAKE_DISCORD_POST_FAIL) { console.error('Discord API error ' + process.env.FAKE_DISCORD_POST_FAIL + ': Missing Access'); process.exit(1); }
  const id = String(2000000000000000000n + BigInt(data[ch].length + 1)); const m = { id, content: fs.readFileSync(get('text-file'), 'utf8'), timestamp: process.env.FAKE_DISCORD_NOW || new Date().toISOString() };
  data[ch].push(m); fs.writeFileSync(db, JSON.stringify(data)); console.log(JSON.stringify(m));
} else { console.error('unsupported'); process.exit(2); }
