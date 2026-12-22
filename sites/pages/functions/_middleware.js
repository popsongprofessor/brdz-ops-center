/**
 * Site-wide PIN gate (Cloudflare Pages Function).
 *
 * Runs on the server before any file is served, so the app bundle and the
 * tool pages (which carry the Apps Script client keys) are not readable
 * without the PIN.
 *
 * Set the PIN as a Pages environment variable (encrypted): GATE_PIN.
 * Optional: GATE_SECRET, any long random string, so the cookie can't be
 * guessed from the PIN alone. Changing either one signs everyone out.
 */

const COOKIE = 'brdz_gate'
const MAX_AGE = 60 * 60 * 24 * 30 // 30 days

async function token(env) {
  const data = new TextEncoder().encode(`brdz-gate:${env.GATE_SECRET || ''}:${env.GATE_PIN}`)
  const digest = await crypto.subtle.digest('SHA-256', data)
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('')
}

function readCookie(request, name) {
  const header = request.headers.get('Cookie') || ''
  for (const part of header.split(';')) {
    const [k, ...v] = part.trim().split('=')
    if (k === name) return v.join('=')
  }
  return ''
}

function gatePage(message, next) {
  const safeNext = next.replace(/[^\w\-/?=&.%#]/g, '')
  return `<!doctype html><html lang="en"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="robots" content="noindex">
<title>Big Red Operations Center</title>
<style>
  body{margin:0;min-height:100vh;display:flex;align-items:center;justify-content:center;background:#F7F7F8;
    font-family:-apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,Helvetica,Arial,sans-serif;color:#1A1A1A}
  form{background:#fff;border:1px solid #E5E7EB;border-radius:12px;padding:28px;width:280px;box-shadow:0 1px 3px rgba(0,0,0,.06)}
  h1{font-size:16px;letter-spacing:.04em;color:#C8102E;margin:0 0 4px}
  p{font-size:13px;color:#6B7280;margin:0 0 16px}
  input{width:100%;box-sizing:border-box;font-size:20px;letter-spacing:.3em;text-align:center;padding:10px;border:1px solid #E5E7EB;border-radius:8px}
  button{margin-top:12px;width:100%;padding:10px;border:0;border-radius:8px;background:#C8102E;color:#fff;font-weight:600;font-size:14px;cursor:pointer}
  .err{color:#B91C1C;font-size:13px;margin-top:10px}
</style></head><body>
<form method="post" action="/__gate">
  <h1>BIG RED OPERATIONS CENTER</h1>
  <p>Enter the PIN to continue.</p>
  <input name="pin" type="password" inputmode="numeric" autocomplete="current-password" autofocus required>
  <input name="next" type="hidden" value="${safeNext}">
  <button type="submit">Open</button>
  ${message ? `<div class="err">${message}</div>` : ''}
</form></body></html>`
}

/**
 * The weekly Ops Manager report runs on the Mac mini, which has no PIN cookie. It may read one thing:
 * a date range of the Ops Manager check-offs, with header X-Report-Key equal to the Pages secret REPORT_KEY.
 * GET only: the Ops Manager range read, and the Dispatcher range read / submitted check per station. Without REPORT_KEY set, this door stays shut.
 */
async function isReportRead(request, url, env) {
  if (!env.REPORT_KEY || request.method !== 'GET' || url.pathname !== '/api/checklist') return false
  const q = url.searchParams
  const opsRange = q.get('list') === 'ops-manager' && q.get('from') && q.get('to')
  // Dispatcher daily report (Mac mini): a station's range read, or its "was today submitted?" check.
  const dispatch = q.get('list') === 'dispatcher' && /^DII[45]$/.test(q.get('station') || '') && ((q.get('from') && q.get('to')) || (q.get('date') && q.get('submitted') === '1'))
  if (!opsRange && !dispatch) return false
  return sameKey(request, env)
}

/** The Mac mini's Netradyne feed (POST /api/safety, action 'feed'). functions/api/safety.js checks again that a key caller does nothing else. */
async function isSafetyFeed(request, url, env) {
  if (!env.REPORT_KEY || request.method !== 'POST' || url.pathname !== '/api/safety') return false
  if (!(await sameKey(request, env))) return false
  try { return (await request.clone().json())?.action === 'feed' } catch { return false }
}
async function sameKey(request, env) {
  const hash = async (t) => [...new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(t)))].join()
  return (await hash(request.headers.get('X-Report-Key') || '')) === (await hash(String(env.REPORT_KEY)))
}

function html(body, status = 200, extra = {}) {
  return new Response(body, {
    status,
    headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store', ...extra },
  })
}

export async function onRequest(context) {
  const { request, env, next } = context
  const url = new URL(request.url)

  // Not configured: fail closed rather than leave the site open.
  if (!env.GATE_PIN) return html('Site locked: GATE_PIN is not set.', 503)

  if ((await isReportRead(request, url, env)) || (await isSafetyFeed(request, url, env))) return next()

  const expected = await token(env)

  if (url.pathname === '/__gate' && request.method === 'POST') {
    const form = await request.formData()
    const pin = String(form.get('pin') || '')
    let dest = String(form.get('next') || '/')
    if (!dest.startsWith('/') || dest.startsWith('//')) dest = '/'
    if (pin !== String(env.GATE_PIN)) return html(gatePage('Wrong PIN.', dest), 401)
    return new Response(null, {
      status: 303,
      headers: {
        Location: dest,
        'Set-Cookie': `${COOKIE}=${expected}; Path=/; Max-Age=${MAX_AGE}; HttpOnly; Secure; SameSite=Lax`,
        'Cache-Control': 'no-store',
      },
    })
  }

  if (url.pathname === '/__gate/out') {
    return new Response(null, {
      status: 303,
      headers: { Location: '/', 'Set-Cookie': `${COOKIE}=; Path=/; Max-Age=0; HttpOnly; Secure; SameSite=Lax` },
    })
  }

  if (readCookie(request, COOKIE) === expected) {
    const response = await next()
    const out = new Response(response.body, response)
    out.headers.set('X-Robots-Tag', 'noindex')
    return out
  }

  return html(gatePage('', url.pathname + url.search), 401)
}
