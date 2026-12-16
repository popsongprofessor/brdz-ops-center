# Handoff for Puddleglum: Van Planning block, DII5 PCS rates (12/8/2026)

**Do not edit the live Squarespace site from the planning-tools side.** This change is ready for you to back up, merge and publish.

## Which block
- The **Van Planning** Squarespace Code Block on the hidden page "Big Red Operations Center". It sits directly **below** the main `<div id="brdz-dash">` block (and below the Driver Performance block). It renders `#/planning/vans`.
- It does **not** touch the main block, the Driver Performance block or the Offer Forecast.
- Replace the whole Van Planning Code Block contents with:
  `/workspace/brdz-robot-script/blocks/vans-block.NEXT.html`
- Diff against the current block (`blocks/vans-block.html`, which matches the live block as installed 12/7):
  `/workspace/brdz-robot-script/blocks/vans-block.NEXT.diff` (7 added or changed lines)
- The URL and key lines (`VP_URL`, `VP_KEY`) are unchanged and already filled in. Don't edit them.
- Before publishing, check that the live Van Planning block still matches `blocks/vans-block.html`. If it doesn't, apply the .diff by hand instead of replacing the whole block.

## What changes
1. **Engine:** adds `PCS_STATION.DII5`, the DII5 PCS rates per van per month from the DII5 card (printed 9/9/2026). `defaults()` applies them for DII5 only, the same way the shop allowance already differs by station. The shared `PARAMS.pcs` stays the DII4 card (9/28/2026), so DII4 is unchanged.

   | Tool field | DII4 (unchanged) | DII5 (new) |
   |---|---|---|
   | Rivian (Amazon-owned) | 730 | 600 |
   | Standard (Amazon-owned) | 670 | 550 |
   | CDV (Amazon-owned) | 650 | 525 |
   | LMR | 1,550 | 1,400 |
   | DSP leased van | 1,200 | 1,125 |
   | DSP owned van | 1,200 | 1,125 |
   | Rental, branded (the line used for rentals) | 2,070 | 1,950 |
   | Rental, unbranded | 1,200 | 1,125 |

   A rate someone typed and saved in Assumptions for a station still overrides the default (saved state wins, as before).
2. **Assumptions header:** "Amazon PCS, per van per month (DII4 card, 9/28/2026)" now shows the station's card: "(DII5 card, 9/9/2026)" or "(DII4 card, 9/28/2026)".
3. **Footnote:** "The DII5 PCS has not been found; DII5 uses the same rates until it is." is replaced with "PCS rates: DII5 uses the DII5 PCS (printed 9/9/2026); DII4 uses the DII4 PCS (printed 9/28/2026). A rate typed in Assumptions for a station overrides its card default."

No Apps Script change and no sheet change. The saved "Van Planning" state in BRDZ Ops Center Data has no station overrides (version 0, checked 12/8 10:44 AM ET).

## How to test (after publish, hard-refresh /operations-center → Planning → Van Planning)
1. Toggle **DII5**. Under Assumptions → "Amazon PCS, per van per month (DII5 card, 9/9/2026)", the values should read Rivian 600, Standard 550, CDV 525, LMR 1400, DSP leased 1125, DSP owned 1125, Rental branded 1950, Rental unbranded 1125. None should be highlighted as edited.
2. Toggle **DII4**. The header should read "(DII4 card, 9/28/2026)", with 730 / 670 / 650 / 1550 / 1200 / 1200 / 2070 / 1200.
3. Savings vs keeping today's fleet:
   - DII5: **$156,219** (was $156,356)
   - DII4: **$101,603** (unchanged)
   - Both: **$257,822** (was $257,959)
4. DII5 forecast net W50–W10: **$5,712** (was $34,548). The past-weeks P&L for DII5 W41–W49 now totals net $26,111 (was $50,351), and W41 turns slightly negative (−$101).
5. Footnote: the PCS sentence names both cards.
6. The browser console shows no red errors.

## Rollback
Put back the previous Van Planning block contents, which are identical to `blocks/vans-block.html`.
