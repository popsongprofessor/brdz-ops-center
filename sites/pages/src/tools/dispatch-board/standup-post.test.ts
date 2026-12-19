import { afterEach, describe, expect, it, vi } from 'vitest'
// @ts-expect-error plain JS Pages Function
import { onRequestPost } from '../../../functions/api/standup-post.js'

describe('stand-up post function', () => {
  afterEach(() => vi.unstubAllGlobals())
  const req = (fields: Record<string, string | Blob>) => { const f = new FormData(); for (const [k, v] of Object.entries(fields)) f.append(k, v); return new Request('https://x.test/api/standup-post', { method: 'POST', body: f }) }

  it('refuses without a channel for the station', async () => {
    const res = await onRequestPost({ request: req({ station: 'DII4', text: 'hi' }), env: { DISCORD_BOT_TOKEN: 't' } })
    expect(res.status).toBe(503)
  })

  it('posts the image to the channel with mentions off and returns a link', async () => {
    const calls: { url: string; init: RequestInit }[] = []
    vi.stubGlobal('fetch', vi.fn(async (url: string, init: RequestInit) => { calls.push({ url, init }); return new Response(JSON.stringify({ id: '99', guild_id: '7' }), { status: 200 }) }))
    const res = await onRequestPost({ request: req({ station: 'DII5', text: '**DII5 stand-up**' }), env: { DISCORD_BOT_TOKEN: 't', STANDUP_CHANNEL_DII5: '123' } })
    const j = await res.json() as { ok: boolean; url: string }
    expect(j.ok).toBe(true)
    expect(j.url).toBe('https://discord.com/channels/7/123/99')
    expect(calls[0]?.url).toContain('/channels/123/messages')
    const body = calls[0]?.init.body as FormData
    expect(JSON.parse(String(body.get('payload_json'))).allowed_mentions).toEqual({ parse: [] })
  })
})
