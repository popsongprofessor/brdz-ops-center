# BRDZ Ops Center

Code for the Big Red Logistics (BRDZ) Operations Center at ops.bigreddelivery.com, for stations DII4 and DII5.

This repo was seeded on 2026-12-16 from the working folders that Grok's bots kept on their shared machine. It is the starting point for the rebuild. It is not yet the live copy.

## Layout

| Folder | What it is |
|---|---|
| `sites/squarespace-blocks/` | Squarespace Code Block pages plus the DVIC, Late RTS, EDV map and Pace Check pipelines (from `ops-center-build`). |
| `sites/pages/` | Source of the live Cloudflare Pages site (project `big-red-operations-center`, serves ops.bigreddelivery.com). Copy `.env.example` to `.env` before building. |
| `tools/` | One folder per tool: Apps Script back ends, page blocks, scripts and tests. |
| `workers/` | Cloudflare Workers, including the Discord "Flag for HR" / "Flag Vehicle Issue" program. |
| `docs/` | Grok's runbooks and notes, the routine list, and the new architecture plan. |

## Keys and personal data

No keys are stored in this repo. Each key value Grok had written into the code was replaced with `REPLACE_ME_<NAME>`. The real values live in Apps Script Script Properties, Cloudflare secrets, or a local `.env` file, which is git-ignored. Phone numbers in tests were replaced with fake 555 numbers.

Since those keys were copied across many of Grok's backups, replace them with new ones as each tool is rebuilt.

## Left out of this repo

Backups, rollbacks, dry runs, design mockups, `node_modules`, images and spreadsheets, and personal records. They are still in the original zips.
