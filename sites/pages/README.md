# Big Red Operations Center

Standalone web app for Big Red Logistics (BRDZ), an Amazon DSP at stations DII4 and DII5. Dispatch, Planning, Human Resources, Onboarding, and Fleet are live, moved off the Squarespace code blocks.

Dispatch stays pointed at the same public Google Sheet and Google Form endpoints the blocks already use. Sheet ids and form field ids live in `src/config/endpoints.ts`. Reads go through `src/lib/gviz.ts`, so a later Cloudflare cache can replace that one client.

## Scripts

```bash
npm install
npm run dev        # http://localhost:5173
npm test           # Vitest
npm run typecheck
npm run lint
npm run build      # outputs dist/
npm run preview
```

## Deploy to Cloudflare Pages

- Build command: `npm run build`
- Output directory: `dist`
- `public/_redirects` is copied into `dist` so client-side routes (`/dispatch/late-rts` and the rest) fall back to `index.html`.
- `wrangler.jsonc` sets `pages_build_output_dir` to `./dist`. Step 2 Pages Functions belong in `/functions`.

Old Squarespace links such as `#/dispatch/dvic` are rewritten to the same path on load.

The station toggle is shared. It is stored in `localStorage` under `brdzStation` (DII4 by default) and also honors `?station=DII4` or `?station=DII5` when nothing is stored yet.

## Dispatch tools

| Path | Tool |
| --- | --- |
| `/dispatch/board` | Daily Dispatch Board (step 1: tomorrow's roster from RosterInputs with nursery / under-30 / finish-vs-plan rules, van types, van shortage check, vans by affinity and a list for Edit Route Assignments; step 4: today's list with dispatcher overrides, route sheet stamping with text recognition, pads by wave, stand-up summary image and Discord text; steps 1-3 link to the current tools) |
| `/dispatch/morning-count` | Morning Route & Shift Count |
| `/dispatch/dvic` | DVIC 90-Second Compliance (Refresh and Text post the existing Google Form) |
| `/dispatch/late-rts` | Late RTS Risk, including the scorecard pace switch, recommended swaps, and on-road Refresh |
| `/dispatch/edv-map` | EDV Mileage Map and charge check |
| `/dispatch/van-affinity` | Van Affinity, including the route-sheet PDF overlay |
| `/dispatch/love-letter` | Love Letter Builder |
| `/dispatch/reminders` | Driver Reminders (practice mode; the page does not send texts) |
| `/dispatch/night-roster` | Nighttime Rostering (reads RosterInputs; writes nothing) |
| `/dispatch/pace-check` | Pace Check v2 (PaceCheck snapshot; texts go out only from the review modal) |

## Planning, HR, Onboarding, Fleet

| Path | Tool |
| --- | --- |
| `/planning/offers` | Offer Forecast |
| `/planning/drivers` | Driver Performance |
| `/planning/vans` | Van Planning |
| `/hr/swaps` | Shift Swaps (no PIN) |
| `/hr/writeups` | Write-Ups (HR PIN) |
| `/hr/discord-flags` | Discord Flags (HR PIN) |
| `/hr/termination` | Termination Rationale (HR PIN) |
| `/onboarding/board` | Pipeline Board (Onboarding PIN). Older flags, intake, and offboard links open the board. |
| `/fleet/vehicle-flags` | Vehicle Flags |
| `/fleet/pave` | PAVE Damage |

Each tool page is the canonical Squarespace block, generated into `public/tools/` at build time and shown in a same-origin iframe. The React header owns the DII4/DII5 toggle and writes `brdzStation`; the block follows that station.

Old hash links (`#/planning/...`, `#/hr/...`, `#/onboarding/...`, `#/fleet/...`, `#/dispatch/...`) redirect to the same path.

## CORS and the live data

- Sheet reads use Google’s `gviz` CSV endpoint. Link-shared sheets respond to browser `fetch` with `Access-Control-Allow-Origin: *`. If a sheet is not shared as “anyone with the link,” the tool shows its error state instead of failing silently.
- DVIC texts and Late RTS Refresh post to Google Forms with `mode: 'no-cors'`. The form response is opaque, so the app confirms the row by reading the Requests sheet, the same way the Squarespace blocks do. Those posts must run in the user’s browser; a Worker cannot see the opaque form response the page is waiting on unless Step 2 changes the write path.
- Maps use Leaflet and OpenStreetMap tiles. Keep the attribution. Heavy tile use should follow the [OpenStreetMap tile usage policy](https://operations.osmfoundation.org/policies/tiles/).
- No new secrets were invented. Apps Script page keys and URLs in `src/config/endpoints.ts` are the same client values already shipped in the Squarespace blocks. The scripts remain the authority. HR and Onboarding use a PIN session (`brdzHrToken`, `brdzOnboardingToken`) and do not send a page key.

## PIN gate

`functions/_middleware.js` is a Pages Function that runs before every file is served. Without the PIN, visitors see a PIN form, and they can't load the app bundle, the tool pages or the keys inside them. After the right PIN, a cookie keeps the browser signed in for 30 days. `/__gate/out` signs out.

The PIN is never stored in the repo. Set it on the Pages project as an encrypted variable:

```bash
npx wrangler pages secret put GATE_PIN --project-name big-red-operations-center
# optional, any long random string; changing it signs everyone out
npx wrangler pages secret put GATE_SECRET --project-name big-red-operations-center
```

If `GATE_PIN` is missing, the site shows "Site locked" instead of opening.

## Deploying (direct upload)

The Cloudflare project is `big-red-operations-center`. It uses direct upload, not Git builds. Dashboard drag-and-drop doesn't support Functions, so deploy with Wrangler from this folder:

```bash
cp .env.example .env      # fill in the four keys
npm ci
npm run build
npx wrangler pages deploy dist --project-name big-red-operations-center --branch main
```

Wrangler picks up `./functions` automatically when it's run from this folder.

## Daily Checklists storage (KV)

`/checklists` (Checklists category: Dispatcher, Ops Manager, Performance Coordinator, HR Manager) saves ticks and edited lists through
`functions/api/checklist.js`, which needs a Workers KV namespace bound to the Pages project as `CHECKLISTS`.
Until it is bound, the page still works but saves on each device only (it says so on the page).

```
npx wrangler kv namespace create brdz-checklists
```

Then in Cloudflare: Workers & Pages > big-red-operations-center > Settings > Bindings > Add > KV namespace,
variable name `CHECKLISTS`, namespace `brdz-checklists`, for Production and Preview. Redeploy after binding.

Only the owner can change a checklist's tasks. Set the owner PIN (separate from the site PIN, reusable by other
tools later) as an encrypted secret, typed by the owner, never pasted in chat:

```
npx wrangler pages secret put OWNER_PIN --project-name big-red-operations-center
```

(or Cloudflare: big-red-operations-center > Settings > Variables and Secrets > Add > Type Secret, name `OWNER_PIN`,
for Production and Preview). Until it is set, Edit list says the owner PIN is not set up yet.

## Weekly Ops Manager report

The Mac mini collector emails the report. It reads the week's Ops Manager check-offs from `/api/checklist` (range read, GET only)
with header `X-Report-Key`, which must equal the Pages secret `REPORT_KEY`. That key opens nothing else. Unset = no access.
