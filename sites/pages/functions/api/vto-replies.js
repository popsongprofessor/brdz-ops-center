/**
 * #VTO replies for the Dispatch Board's VTO step (Clifford Dec 17 2026: no more Grok).
 * GET /api/vto-replies?station=DII5&after=<ms>  -> { channel, messages: [{ id, ms, author, authorId, username, text, edited }] }
 * GET /api/vto-replies?find=1                   -> text channels the bot can see whose name contains "vto" (for setup)
 *
 * Runs behind the site PIN (functions/_middleware.js). Read-only: it only lists messages, never posts.
 * Pages secret: DISCORD_BOT_TOKEN (BRDZ Robot bot). #VTO channel ids are built in (Clifford, 2026-12-17);
 * VTO_CHANNEL_DII4 / VTO_CHANNEL_DII5 settings override them if ever set.
 */
const API = 'https://discord.com/api/v10'
const EPOCH = 1420070400000n

const json = (body, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' } })
const snowAt = (ms) => String((BigInt(Math.max(0, Math.floor(ms))) - EPOCH) << 22n)
const snowMs = (id) => Number((BigInt(id) >> 22n) + EPOCH)

async function discord(env, path) {
  for (let attempt = 0; attempt < 3; attempt++) {
    const res = await fetch(API + path, { headers: { Authorization: `Bot ${env.DISCORD_BOT_TOKEN}`, 'User-Agent': 'BRDZ-Ops-Center (vto, 1.0)' } })
    if (res.status === 429) { const b = await res.json().catch(() => ({})); await new Promise((r) => setTimeout(r, Math.min(5000, (b.retry_after || 1) * 1000))); continue }
    if (!res.ok) {
      const b = await res.json().catch(() => ({}))
      const hint = { 401: 'the bot token is wrong or was reset (re-paste DISCORD_BOT_TOKEN)', 403: 'the bot cannot see this channel (give BRDZ Robot View Channel + Read Message History)', 404: 'channel not found (wrong channel id, or the bot is not in that server)' }[res.status] || ''
      throw new Error(`Discord ${res.status}${b.code ? ' (code ' + b.code + ')' : ''}${hint ? ': ' + hint : ''}`)
    }
    return res.json()
  }
  throw new Error('Discord rate limit')
}

const VTO_CHANNELS = { DII4: '1532467812306649232', DII5: '1510351839239864430' }

export async function onRequestGet({ request, env }) {
  if (!env.DISCORD_BOT_TOKEN) return json({ error: 'DISCORD_BOT_TOKEN is not set in the site settings yet.' }, 503)
  const url = new URL(request.url)
  try {
    if (url.searchParams.get('find')) {
      const guilds = await discord(env, '/users/@me/guilds')
      const out = []
      for (const g of guilds) {
        const chans = await discord(env, `/guilds/${g.id}/channels`)
        for (const c of chans) if ((c.type === 0 || c.type === 5) && /vto/i.test(c.name)) out.push({ guild: g.name, channel: c.name, id: c.id })
      }
      return json({ channels: out })
    }
    const station = String(url.searchParams.get('station') || '').toUpperCase()
    if (!/^DII[45]$/.test(station)) return json({ error: 'station must be DII4 or DII5' }, 400)
    const channel = env[`VTO_CHANNEL_${station}`] || VTO_CHANNELS[station]
    if (!channel) return json({ error: `VTO_CHANNEL_${station} is not set in the site settings yet.` }, 503)
    const afterMs = Number(url.searchParams.get('after')) || Date.now() - 18 * 3600e3
    let after = snowAt(afterMs)
    const all = []
    for (let page = 0; page < 10; page++) {
      const batch = await discord(env, `/channels/${channel}/messages?limit=100&after=${after}`)
      if (!Array.isArray(batch) || !batch.length) break
      for (const m of batch) all.push(m)
      after = batch.reduce((mx, m) => (BigInt(m.id) > BigInt(mx) ? m.id : mx), after)
      if (batch.length < 100) break
    }
    const humans = all.filter((m) => !m.author?.bot)
    // Channel message lists carry no server nickname; look up each author's member record (nick = what dispatch sees).
    const nick = {}
    try {
      const ch = await discord(env, `/channels/${channel}`)
      const ids = [...new Set(humans.map((m) => m.author?.id).filter(Boolean))].slice(0, 80)
      await Promise.all(ids.map(async (id) => { try { const mem = await discord(env, `/guilds/${ch.guild_id}/members/${id}`); if (mem?.nick) nick[id] = mem.nick } catch {} }))
    } catch {}
    const messages = humans
      .map((m) => ({ id: m.id, ms: snowMs(m.id), author: nick[m.author?.id] || m.member?.nick || m.author?.global_name || m.author?.username || '', authorId: m.author?.id || '', username: m.author?.username || '', text: String(m.content || '').slice(0, 400), edited: !!m.edited_timestamp }))
      .sort((a, b) => a.ms - b.ms)
    return json({ channel, station, after: afterMs, count: messages.length, messages })
  } catch (err) {
    return json({ error: err instanceof Error ? err.message : String(err) }, 502)
  }
}
