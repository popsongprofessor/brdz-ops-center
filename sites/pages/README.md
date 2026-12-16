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
