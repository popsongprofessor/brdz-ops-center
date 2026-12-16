# Driver Performance · report (12/11/2026; v5 round 3, updated for v6 round 4)
See HANDOFF.md for the rules, deploy steps and file hashes. Data: scorecard as read 12/10 (window W44–W49, 10/25–12/5), 214 active ranked drivers. Staged only; nothing deployed.

## Severity on 12/10 data, with all round-3 rules
| | Severity 1 | Severity 2 | Severity 3 | Listed |
|---|---|---|---|---|
| Before (v4 rules, scorecard station) | 21 | 38 | 3 | 62 (DII5 48, DII4 14) |
| After (round 3, assigned station) | 23 | 31 | 1 | 55 (DII5 43, DII4 12) |

By station after: DII5 severity 1 = 18, 2 = 25, 3 = 0; DII4 severity 1 = 5, 2 = 6, 3 = 1.

## Who changed severity, and why
| Driver | Before → after | Why |
|---|---|---|
| Deja Harris | 3 → 2 | efficiency +105 → +99 (days capped), so efficiency is yellow, not red |
| Haley Jones | 3 → 2 | AT routes ignored leave 1 route day, so efficiency is not counted; reliability red remains |
| Montana Cates | 2 → 1 | efficiency +105 → +98 (yellow) |
| Brandon Ramos | 2 → 1 | efficiency +104 → +94 (yellow); no 9mo rating, S&Q 88.6% is yellow |
| Anthony Williamson | 2 → 1 | efficiency +108 → +92 (yellow) |
| Denver Desmond | 2 → 1 | efficiency +112 → +87 (yellow) |
| Anthony Cherry | 2 → 0 | efficiency +110 → +99 (yellow only) |
| Samuel Pinedo | 2 → 0 | efficiency +100 → +98 (yellow only) |
| James Quast | 2 → 0 | efficiency +118 → +95 (yellow only) |
| Enoch Sibande | 2 → 0 | efficiency +116 → +91 (yellow only) |
| Jonathon Wise | 2 → 0 | see below |
| Johnterrious Christapher Lee Vaughn | 1 → 0 | efficiency +64 → +58 (ok) |
| James Jones | 1 → 0 | efficiency +75 → +56 (ok) |
| Joseph Fisher | 1 → 0 | efficiency +62 → +56 (ok) |
| Jacob Figueroa | 1 → 0 | efficiency +67 → +48 (his +514 day is capped) |
| Eric Bayer | 0 → 1 | no 9mo rating; S&Q 87.2% yellow plus efficiency yellow |
| Jeffery Griggs | 0 → 1 | no 9mo rating; S&Q 89.95% (shown 90.0%) yellow plus reliability yellow |

- **Jonathon Wise:** severity 2 → 0. His AT28 route on 11/15 (+515.5) is ignored, and his +372.8 day on 11/1 is capped at +150. Efficiency +141 → +41.5, route days 7 → 6.
- **Brianne Clayton:** stays severity 0. Her −744.4 on CX296 11/23 is dropped as impossible. Efficiency −16.7 → +21.6, route days 20 → 19.
- **Dakota Mendez:** stays severity 2. Her out-of-order CX296 on 11/23 counts as +12 instead of the sheet value, and some other days are capped. Efficiency +132.8 → +107.9, still red.

## Station
Exactly 7 drivers move from the DII4 label to DII5 (DII4 / DII5 route days): Montana Cates 0/19, Shelby Fredenburg 0/18, David Myers 0/17, Jaymin Velez 1/16, Jeison Hernandez Padilla 1/20, Rodney Mitchell Jr 2/18, Masha Nolte 3/16. Nobody moves to DII4.

## Thresholds chosen (confirmed)
| Rule | Value |
|---|---|
| Station | station with ≥ 75% of counted route days; otherwise DII5 |
| AT routes | ignore all routes whose name starts with `AT` |
| Impossible efficiency | drop days with Min Over below −300 |
| Single-day cap | ±150 (capped, not dropped) |
| Out of order | last stop completed − planned last stop; built-in fix Dakota Mendez CX296 11/23 = +12; optional "Driver Tool Route Fixes" tab |
| S&Q standing in for missing 9mo | Blue 94+, Green 90+, Yellow 80+, Red under 80 (from Settings) |
| Trend "about the same" | efficiency ±5 min, reliability ±0.05, awareness any change, S&Q ±1 |

Adjustments in the window: 76 AT route days ignored, 4 impossible values dropped, 297 days capped, 1 out-of-order fix.

## Names
Matched by Driver ID (no guessing): DeWayne Jr ↔ DeWayne Jackson Jr; Jeremy Lopez ↔ Jeremy Feliciano Lopez; Trinity Beasley ↔ Trinity Michele Dawson Beasley; Shawn Regenos ↔ Shawn Colter Regenos;
"Brandon Johnson" in Route Days ↔ Brandon Alexander Johnson (Sr., A9X93ZST4EURY) and ↔ Brandon Damarco Johnson (AKPDWXEKOHHNQ), kept separate. Gerardo Alarcon is also spelled "Gerardo Moran Alarcon" in the weekly S&Q tab (matched by ID).
Awareness Log "Shawn Colter" (11/8, 1 pt) → Shawn Regenos by fuzzy match. A bare "Brandon Johnson" is flagged, not assigned.

## Populate, Remove, Close
- The button is **Populate** again. It adds newly flagged drivers and greys out drivers who no longer qualify (not severity 1–3, or not in the data). It never removes anyone.
- A greyed driver who qualifies again becomes active again, which is a new stay.
- Remove and Close are per-row buttons. Close records the closed date (entered in this tool, default today Detroit) and a reason, or, with one click, the completion date of a completed matched Asana task ("Asana task completed <date> – close?"). The Asana read returns `completed_at`.

## Open questions / notes
- Many AT routes look full-size (planned 65–434 min, median ~310; only 13 under 200 min). All are ignored, as Clifford said "you can always ignore those".
- The +12 out-of-order value is on the "last stop vs planned last stop" scale, while the other days are "clocked − plan+60" (median +49). It is used as given.
- The 9mo trend arrow uses the S&Q average as a stand-in, because weekly 9mo ratings are not kept.
- Out-of-order detection for other routes needs last-stop times, which Route Days does not have. The weekly run would need to capture per-route actual and planned last-stop times (or an out-of-order flag).
- History starts 11/1, so longer stretches can be understated.
- A Remove lasts for the current data week only; from the next data week Populate may add the driver again if they qualify.
- Manually added drivers are never greyed by Populate.

## Tests
`bash test/run-tests.NEXT.sh` → `ALL NEXT CHECKS OK`: backend 150, router 25, cortex 22, UI 82 + 6 (saved list unreadable) + 6 (deep link).

## Round 4 (Clifford 12/11, pt63u) · staged only
- **Filter cards:** all 8 top cards are clickable filter buttons. "All on list" shows every row on the list for the station view. Severity 3/2/1, Overdue or due today, Due tomorrow, Greyed out and Closed each show only matching rows. Card counts and filters use the same helpers. An empty filter shows a message with **Show all**.
- **Actions column:** the 5 earlier action choices are back, as multi-select and never pre-ticked. Old automatic suggestions are ignored. Picks are saved through per-row ops. The Asana title is `<Driver> – <Issue> – <Chosen actions>`, and the body starts with "Actions chosen: …".
- **Privacy:** the bottom "Cliff Assigned Tasks · by person" table is removed. The Asana read returns only tool-created and driver-linked tasks, with no by-person grouping.
- **Tests:** `bash test/run-tests.NEXT.sh` → `ALL NEXT CHECKS OK`: backend 160, router 25, cortex 22, UI 81 + 6 + 6 + 31 (round 4).
- **Files:** `next/DriverTool.NEXT.gs` 79925 B `d26d50a0fee4037a14d7ebef3f19041e32d23b0ada849f8619e325d8fc15b518`; `blocks/drivers-block.NEXT.html` 63646 B `923b32dbf9afd4a9a9fbdd5d1115636a48683c54a4899bc48dcb131b049bfb74`; `next/drivers-block.template.html` 63506 B `e19c33de1c60e98e1bdc78fb9454fb8881992dae4aadf6e47279802ef38463a3`.

## Round 4b (Clifford 12/11, pt66u) · staged only
- **Close is removed** from the page: the Close button and form, the Closed section, the Closed card and the Asana "close?" prompt are gone. 7 filter cards remain, and the first column header is "Remove".
- **Remove** is now the only way off the list. It works on sent rows too and still offers Undo. The server's `dismiss` op now accepts sent rows; the version is `2026-12-11-round4b`.
- Rows closed in an earlier version show as ordinary rows.
- **Tests:** `ALL NEXT CHECKS OK`: backend 163, router 25, cortex 22, UI 79 + 6 + 6 + 32.
- **Files:** `next/DriverTool.NEXT.gs` 79938 B `0942df85812c85e7c9eceaf15cef07abd27bd17bb1d07d7f9b8343f0517d8c20`; `blocks/drivers-block.NEXT.html` 56162 B `2e94dcf13e6f202fa83359623ffaf5b028af9dfb6e90c22e41aff4013d01eee7`; `next/drivers-block.template.html` 56022 B `3fed9763b94fee92f0d0fe7c6c70a293a280fd9643f26606112c421f7d88c2c2`.
