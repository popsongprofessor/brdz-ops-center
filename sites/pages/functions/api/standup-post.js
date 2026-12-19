/**
 * Stand-up post for the Dispatch Board's Step 4 (Clifford Dec 19 2026).
 * POST /api/standup-post  multipart: station=DII4|DII5, text=<message>, image=<png>  -> { ok, channel, messageId, url }
 * GET  /api/standup-post?find=1   -> text channels the bot can see (name contains "stand", "dispatch" or "driver"), for setup
 *
 * Runs behind the site PIN (functions/_middleware.js). Posts only when a dispatcher presses "Post to Discord" on the board.
 * Pages secret: DISCORD_BOT_TOKEN (BRDZ Robot bot; needs View Channel, Send Messages, Attach Files there).
 * Channels: STANDUP_CHANNEL_DII4 / STANDUP_CHANNEL_DII5 settings, else the ids built in below.
 */
const API = 'https://discord.com/api/v10'
// Clifford Dec 19 2026: the stand-up goes to each station's #VTO channel.
const STANDUP_CHANNELS = { DII4: '1532467812306649232', DII5: '1510351839239864430' }
const json = (body, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' } })
const HINT = { 401: 'the bot token is wrong or was reset (re-paste DISCORD_BOT_TOKEN)', 403: 'the bot cannot post in this channel (give BRDZ Robot View Channel, Send Messages and Attach Files)', 404: 'channel not found (wrong channel id, or the bot is not in that server)' }

async function discord(env, path, init = {}) {
  for (let attempt = 0; attempt < 3; attempt++) {
    const res = await fetch(API + path, { ...init, headers: { Authorization: `Bot ${env.DISCORD_BOT_TOKEN}`, 'User-Agent': 'BRDZ-Ops-Center (standup, 1.0)', ...(init.headers || {}) } })
    if (res.status === 429) { const b = await res.json().catch(() => ({})); await new Promise((r) => setTimeout(r, Math.min(5000, (b.retry_after || 1) * 1000))); continue }
    if (!res.ok) { const b = await res.json().catch(() => ({})); throw new Error(`Discord ${res.status}${b.code ? ' (code ' + b.code + ')' : ''}${HINT[res.status] ? ': ' + HINT[res.status] : ''}`) }
    return res.json()
  }
  throw new Error('Discord rate limit')
}

export function channelFor(env, station) { return env[`STANDUP_CHANNEL_${station}`] || STANDUP_CHANNELS[station] || '' }

export async function onRequestGet({ request, env }) {
  if (!env.DISCORD_BOT_TOKEN) return json({ error: 'DISCORD_BOT_TOKEN is not set in the site settings yet.' }, 503)
  const url = new URL(request.url)
  try {
    if (url.searchParams.get('find')) {
      const out = []
      for (const g of await discord(env, '/users/@me/guilds')) for (const c of await discord(env, `/guilds/${g.id}/channels`)) if ((c.type === 0 || c.type === 5) && /stand|dispatch|driver|announce/i.test(c.name)) out.push({ guild: g.name, channel: c.name, id: c.id })
      return json({ channels: out })
    }
    return json({ channels: { DII4: channelFor(env, 'DII4'), DII5: channelFor(env, 'DII5') } })
  } catch (e) { return json({ error: String(e.message || e) }, 502) }
}

export async function onRequestPost({ request, env }) {
  if (!env.DISCORD_BOT_TOKEN) return json({ error: 'DISCORD_BOT_TOKEN is not set in the site settings yet.' }, 503)
  let form
  try { form = await request.formData() } catch { return json({ error: 'expected a form with station, text and image' }, 400) }
  const station = String(form.get('station') || '').toUpperCase()
  if (!/^DII[45]$/.test(station)) return json({ error: 'station must be DII4 or DII5' }, 400)
  const channel = channelFor(env, station)
  if (!channel) return json({ error: `No stand-up channel set for ${station} yet.` }, 503)
  const text = String(form.get('text') || '').slice(0, 1900)
  const image = form.get('image')
  const body = new FormData()
  body.append('payload_json', JSON.stringify({ content: text, allowed_mentions: { parse: [] }, ...(image ? { attachments: [{ id: 0, filename: `${station}-standup.png` }] } : {}) }))
  if (image && typeof image !== 'string') body.append('files[0]', image, `${station}-standup.png`)
  try {
    const m = await discord(env, `/channels/${channel}/messages`, { method: 'POST', body })
    const guild = m.guild_id || (await discord(env, `/channels/${channel}`).catch(() => ({}))).guild_id || '@me'
    return json({ ok: true, channel, messageId: m.id, url: `https://discord.com/channels/${guild}/${channel}/${m.id}` })
  } catch (e) { return json({ error: String(e.message || e) }, 502) }
}
