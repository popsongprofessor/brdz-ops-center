# Pace check tool: design notes (read-only, 2026-12-10)
Page: https://cursor.com/canvas/store-27aefdbb-9d5c-4d4a-8df5-370d0547a282/47aeace1-324f-4fca-a59e-dccaa96bb739
- pace.py: replays /workspace/stale-1081-lrts-DII5-live.json (DII5, Dec 8, captured 6:04-6:09 PM ET) at 1:30/3:00/4:30 PM ET.
  Clock-in from lrts-audit/snap-DII5-2026-12-08-live.json; driver names from capture (pre snapshot for multi-driver routes).
- replay.json / page-data.json / d15-compact.txt: outputs. No Dec 10 stop-level capture survives (onroad-cleanup deletes raw files).
- lrts-diag/kit-test/dl.DII*.keep are synthetic (every route 149 drops, ae = pe + constant) and were NOT used.
Rules: min 20 deliveries & 60 min since first; pace = planned min / actual min over last 90 min (>=12 stops, else since first),
25+ min gaps = break (removed); projLast = lastAe + remPlan/pace + idle overrun; clock-out = projLast + planned drive back + 15 + 30 (if no break yet);
limit = shift start + 10 h; slow < 95%; late start = left > 15 min after (shift start + 15 min pre-trip); watch = within 30 min.

## Revision 2026-12-11 (Clifford review)
- Names now follow the 6:04 PM capture's own driver list. Two-driver routes show both names: CX315 Chase Gannon + Ramiro Robles Sorto, CX313, CX309, CX323, CX325.
- Flagged-driver messages end with Clifford's new question; "- BRDZ Robot" kept.
- Added a section explaining late start and "behind from earlier".
