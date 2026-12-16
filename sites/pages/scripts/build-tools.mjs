/**
 * Wrap the canonical Squarespace blocks as same-origin tool pages.
 * Injects the client keys already stored in src/config/endpoints.ts.
 * Does not print those values.
 */
import { copyFileSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const endpoints = readFileSync(resolve(root, 'src/config/endpoints.ts'), 'utf8')

function quoted(source, name) {
  const match = source.match(new RegExp(`${name}:\\s*'([^']+)'`))
  if (!match) throw new Error(`Missing ${name} in endpoints.ts`)
  return match[1]
}

try { process.loadEnvFile(resolve(root, '.env')) } catch { /* no .env: use the shell environment */ }
function envKey(name) {
  const value = process.env[name]
  if (!value) throw new Error(`Missing ${name}: copy .env.example to .env and fill it in`)
  return value
}
const robotBlock = endpoints.match(/robot:\s*\{[^}]+\}/)
if (!robotBlock) throw new Error('Missing robot block in endpoints.ts')
const robotUrl = quoted(robotBlock[0], 'url')
const robotKey = envKey('VITE_ROBOT_KEY')
const offerSharedKey = envKey('VITE_OFFER_SHARED_KEY')
const vehicleFlagsKey = envKey('VITE_VEHICLE_FLAGS_DASH_KEY')
const paveKey = envKey('VITE_PAVE_DASH_KEY')

const tools = [
  ['dispatch/morning-count.html', 'morning-count.html', false],
  ['dispatch/dvic.html', 'dvic.html', false],
  ['dispatch/late-rts.html', 'late-rts.html', false],
  ['dispatch/edv-map.html', 'edv-map.html', false],
  ['dispatch/driver-reminders.html', 'reminders.html', false],
  ['dispatch/pace-check-codeblock.html', 'pace-check.html', false],
  ['planning/offer-forecast.html', 'offers.html', true],
  ['planning/driver-performance-r9.html', 'drivers.html', false],
  ['hr/hr-codeblock-v1.6.2.html', 'hr.html', false],
  ['onboarding/onboarding-pipeline-v1.1.1.html', 'onboarding.html', false],
  ['fleet/vehicle-flags-v2.1.html', 'vehicle-flags.html', false],
  ['fleet/pave-damage.html', 'pave.html', false],
]

const hostCss = `
  :root {
    --red: #C8102E; --ink: #1A1A1A; --muted: #6B7280; --line: #E5E7EB; --bg: #F7F7F8;
    --good: #15803D; --good-bg: #DCFCE7; --bad: #B91C1C; --bad-bg: #FEE2E2; --warn-bg: #FEF3C7;
  }
  html, body { margin: 0; background: #F7F7F8; color: #1A1A1A; max-width: 100%; overflow-x: hidden; }
  body { font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Helvetica, Arial, sans-serif; font-size: 15px; line-height: 1.4; }
  #brdz-dash > .bd-header { display: none !important; }
  #brdz-dash { min-height: 0 !important; padding-bottom: 0 !important; }
  #brdz-host-dash { position: absolute; width: 1px; height: 1px; overflow: hidden; clip: rect(0 0 0 0); }
`

function hostScript() {
  return `
<script>
(function () {
  var q = (location.search.match(/[?&]station=(DII4|DII5)/i) || [])[1];
  var scopeQ = (location.search.match(/[?&]scope=(DII4|DII5|BOTH)/i) || [])[1];
  var saved = '';
  try { saved = localStorage.getItem('brdzStation') || ''; } catch (e) {}
  var station = (q || saved || 'DII4').toUpperCase();
  if (station !== 'DII4' && station !== 'DII5') station = 'DII4';
  var scope = (scopeQ || station).toUpperCase();
  if (scope !== 'DII4' && scope !== 'DII5' && scope !== 'BOTH') scope = station;
  try { localStorage.setItem('brdzStation', station); } catch (e) {}
  document.documentElement.setAttribute('data-scope', scope);
  var dash = document.getElementById('brdz-dash');
  if (dash) dash.setAttribute('data-station', station);
  function report() {
    var body = document.body, html = document.documentElement;
    var content = Math.max(body ? body.scrollHeight : 0, body ? body.offsetHeight : 0, html.offsetHeight || 0);
    var stretched = html.clientHeight === html.scrollHeight && html.scrollHeight > content + 1;
    var h = stretched ? content : Math.max(content, html.scrollHeight);
    if (h > 0) parent.postMessage({ type: 'brdz-height', height: h }, location.origin);
  }
  function overlayOpen() {
    var nodes = document.querySelectorAll('.vf-lightbox, .dv-modal, [role="dialog"]');
    for (var i = 0; i < nodes.length; i++) {
      var n = nodes[i];
      if (n.hasAttribute('hidden')) continue;
      var cs = getComputedStyle(n);
      if (cs.display === 'none' || cs.visibility === 'hidden') continue;
      return true;
    }
    return false;
  }
  function tune(nextStation, nextScope) {
    if (nextStation === 'DII4' || nextStation === 'DII5') station = nextStation;
    if (nextScope === 'DII4' || nextScope === 'DII5' || nextScope === 'BOTH') scope = nextScope;
    try { localStorage.setItem('brdzStation', station); } catch (err) {}
    document.documentElement.setAttribute('data-scope', scope);
    var root = document.getElementById('brdz-dash');
    if (root && root.getAttribute('data-station') !== station) root.setAttribute('data-station', station);
    var offerBtn = document.querySelector('#brdz-dash .bd-station[data-station="' + station + '"]');
    if (offerBtn && offerBtn.getAttribute('aria-pressed') !== 'true') offerBtn.click();
    var pick = scope === 'BOTH' ? 'BOTH' : station;
    var paceBtn = document.querySelector('[data-pc="sel"] button[data-sel="' + pick + '"]');
    if (paceBtn && paceBtn.getAttribute('aria-pressed') !== 'true') paceBtn.click();
    var vanBtn = document.querySelector('.js-view button[data-vv="' + pick + '"]');
    if (vanBtn && vanBtn.getAttribute('aria-pressed') !== 'true') vanBtn.click();
    var dp = document.querySelector('.js-both');
    if (dp && dp.checked !== (scope === 'BOTH')) { dp.checked = scope === 'BOTH'; dp.dispatchEvent(new Event('change', { bubbles: true })); }
    var sel = document.querySelector('select.js-scope');
    if (sel) {
      var bothVal = sel.querySelector('option[value="both"]') ? 'both' : (sel.querySelector('option[value="all"]') ? 'all' : '');
      var want = scope === 'BOTH' ? bothVal : 'station';
      if (want && sel.value !== want) { sel.value = want; sel.dispatchEvent(new Event('change', { bubbles: true })); }
    }
  }
  window.addEventListener('message', function (e) {
    if (e.origin !== location.origin || !e.data) return;
    if (e.data.type !== 'brdz-station' && e.data.type !== 'brdz-scope') return;
    var nextStation = e.data.station;
    var nextScope = e.data.scope || nextStation;
    tune(nextStation, nextScope);
  });
  window.addEventListener('load', function () { tune(station, scope); });
  window.addEventListener('hashchange', function () {
    parent.postMessage({ type: 'brdz-nav', hash: location.hash }, location.origin);
    setTimeout(report, 40);
  });
  var overlayWas = false;
  function tick() {
    var open = overlayOpen();
    if (open !== overlayWas) {
      overlayWas = open;
      parent.postMessage({ type: 'brdz-overlay', open: open }, location.origin);
    }
    report();
  }
  if (window.ResizeObserver) new ResizeObserver(report).observe(document.documentElement);
  window.addEventListener('load', function () { tick(); setTimeout(tick, 600); setTimeout(tick, 1800); });
  setInterval(tick, 800);
})();
</script>`
}

const outDir = resolve(root, 'public/tools')
mkdirSync(outDir, { recursive: true })

let injected = { robot: 0, flags: 0, pave: 0, url: 0 }
for (const [src, out, isShell] of tools) {
  let html = readFileSync(resolve(root, 'canonical', src), 'utf8')
  const before = html
  html = html.split('__ROBOT_API_KEY_REDACTED__').join(robotKey)
  html = html.split('REPLACE_ME_ROBOT_KEY').join(robotKey)
  html = html.split('REPLACE_ME_OFFER_SHARED_KEY').join(offerSharedKey)
  html = html.split('REPLACE_ME_VEHICLE_FLAGS_DASH_KEY').join(vehicleFlagsKey)
  html = html.split('REPLACE_ME_PAVE_DASH_KEY').join(paveKey)
  html = html.split('PASTE_VEHICLE_FLAGS_DASH_KEY_HERE').join(vehicleFlagsKey)
  html = html.split('PASTE_PAVE_DAMAGE_DASH_KEY_HERE').join(paveKey)
  html = html.split('PASTE_OPS_CENTER_WEB_APP_URL_HERE').join(robotUrl)
  if (out === 'pace-check.html') html = html.replace("var sel = 'DII5'", "var sel = document.documentElement.getAttribute('data-scope') === 'BOTH' ? 'BOTH' : 'DII5'")
  injected.robot += before.split('__ROBOT_API_KEY_REDACTED__').length - 1
  injected.flags += before.split('PASTE_VEHICLE_FLAGS_DASH_KEY_HERE').length - 1
  injected.pave += before.split('PASTE_PAVE_DAMAGE_DASH_KEY_HERE').length - 1
  injected.url += before.split('PASTE_OPS_CENTER_WEB_APP_URL_HERE').length - 1
  if (/__ROBOT_API_KEY_REDACTED__|PASTE_OPS_CENTER_WEB_APP_URL_HERE|PASTE_VEHICLE_FLAGS_DASH_KEY_HERE|PASTE_PAVE_DAMAGE_DASH_KEY_HERE/.test(html)) {
    throw new Error(`Placeholder left in ${out}`)
  }
  const dash = isShell ? '' : '<div id="brdz-dash" data-station="DII4" hidden></div>'
  const page = `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>Big Red Operations Center</title>
  <style>${hostCss}</style>
</head>
<body>
${dash}
${hostScript()}
${html}
<script>
(function () {
  var scope = document.documentElement.getAttribute('data-scope') || '';
  if (scope === 'BOTH') {
    var dp = document.querySelector('.js-both');
    if (dp) dp.checked = true;
    return;
  }
  var tries = 0;
  var timer = setInterval(function () {
    var sel = document.querySelector('select.js-scope');
    if (sel && sel.value !== 'station' && (sel.querySelector('option[value="both"]') || sel.querySelector('option[value="all"]'))) {
      sel.value = 'station';
      sel.dispatchEvent(new Event('change', { bubbles: true }));
    }
    if (++tries > 25) clearInterval(timer);
  }, 400);
})();
</script>
</body>
</html>
`
  writeFileSync(resolve(outDir, out), page)
}

if (injected.pave < 1 || injected.url < 1) {
  throw new Error('Key injection did not reach every tool that needs it')
}
const verbatim = [
  ['dispatch/night-roster.html', 'night-roster.html'],
  ['dispatch/van-affinity.html', 'van-affinity.html'],
  ['dispatch/night-roster-next.html', 'night-roster-next.html'],
  ['dispatch/van-affinity-next.html', 'van-affinity-next.html'],
  ['dispatch/love-letter-next.html', 'love-letter-next.html'],
  // Production Love Letter is this prebuilt page, not a wrapped code block.
  // To roll back, copy big-red-ops-center-inbox/love-letter-prod/rollback-love-letter-b02b3668.html
  // over dist/tools/love-letter.html. Do not publish that rollback file as its own route.
  ['dispatch/love-letter.html', 'love-letter.html'],
  ['dispatch/vto.html', 'vto.html'],
  // Production Van Planning is this prebuilt page, not a wrapped code block.
  // To roll back, copy big-red-ops-center-inbox/vans-prod/rollback-vans-live-dec15.html
  // over dist/tools/vans.html. Do not publish that rollback file as its own route.
  ['planning/vans.html', 'vans.html'],
]
// Prebuilt pages are copied as they are, except that their key placeholders are filled in.
const placeholderLeft = /__ROBOT_API_KEY_REDACTED__|REPLACE_ME_[A-Z_]*KEY|PASTE_[A-Z_]*_HERE/
for (const [src, out] of verbatim) {
  let html = readFileSync(resolve(root, 'canonical', src), 'utf8')
  html = html.split('__ROBOT_API_KEY_REDACTED__').join(robotKey)
  html = html.split('REPLACE_ME_ROBOT_KEY').join(robotKey)
  html = html.split('REPLACE_ME_OFFER_SHARED_KEY').join(offerSharedKey)
  html = html.split('REPLACE_ME_VEHICLE_FLAGS_DASH_KEY').join(vehicleFlagsKey)
  html = html.split('REPLACE_ME_PAVE_DASH_KEY').join(paveKey)
  html = html.split('PASTE_VEHICLE_FLAGS_DASH_KEY_HERE').join(vehicleFlagsKey)
  html = html.split('PASTE_PAVE_DAMAGE_DASH_KEY_HERE').join(paveKey)
  html = html.split('PASTE_OPS_CENTER_WEB_APP_URL_HERE').join(robotUrl)
  if (placeholderLeft.test(html)) throw new Error(`Placeholder left in ${out}`)
  writeFileSync(resolve(outDir, out), html)
}
const vansPage = readFileSync(resolve(outDir, 'vans.html'), 'utf8')
if (/__ROBOT_API_KEY_REDACTED__|PASTE_OPS_CENTER_WEB_APP_URL_HERE|PASTE_VEHICLE_FLAGS_DASH_KEY_HERE|PASTE_PAVE_DAMAGE_DASH_KEY_HERE/.test(vansPage)) {
  throw new Error('Placeholder left in vans.html')
}
console.log(`Wrote ${tools.length} tool pages (robot ${injected.robot}, flags ${injected.flags}, pave ${injected.pave}, url ${injected.url})`)
console.log(`Copied ${verbatim.length} prebuilt pages (keys filled in)`)
