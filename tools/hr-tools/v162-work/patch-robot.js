
const fs = require('fs');
const D = '/workspace/brdz-hr-tools/v162-work/';
const p = '/workspace/brdz-hr-tools/ROBOT.md';
let s = fs.readFileSync(p, 'utf8');
function rep(a, b) { if (!s.includes(a)) throw new Error('missing: ' + a.slice(0, 70)); if (s.split(a).length !== 2) throw new Error('not unique: ' + a.slice(0, 70)); s = s.replace(a, () => b); }
const unesc = t => t.replace(/\\\x60/g, '\x60');
// top note
rep("**v1.4.0 Shift Swaps upgrade (Clifford, Dec 12 2026)** — see Jobs A and B below:",
"**v1.6.2 Unsigned tab Dismiss (Clifford, Dec 14 2026):** each card on Write-Ups → **Unsigned** has a **Dismiss** button. It asks the web app to delete that pending write-up from 9mo; the robot does the deletion in the next\nTue/Fri 12:00 AM ET batch (Job D **step 8**). Job C's unsigned sync respects dismissals (Job C step 6). New robot actions: \x60robotListDismissals\x60, \x60robotMarkDismissal\x60 (statuses Dismissed / Processing / Deleted / Failed). Needs Code.gs 1.6.2.\n\n**v1.4.0 Shift Swaps upgrade (Clifford, Dec 12 2026)** — see Jobs A and B below:");
// table rows: after robotMark row
const marker = "| \x60robotMark\x60 | \x60{queue, id, status?, result?, executedAt?, issuedAt?, notes?, discordPostedAt?, copiedToLog?}\x60 | \x60{ok, item}\x60 or \x60{ok:false, error}\x60 if the move isn't allowed |\n";
rep(marker, marker + unesc(fs.readFileSync(D + 'robot-table.txt', 'utf8')));
// Job C step 6
rep("   Never text a driver from this job: texts only go out after a person clicks **Send text** on an Unsigned card (see Job D step 7).\n",
"   Never text a driver from this job: texts only go out after a person clicks **Send text** on an Unsigned card (see Job D step 7).\n" + unesc(fs.readFileSync(D + 'robot-jobc.txt', 'utf8')));
rep("7. Run report for Cliff: latest 9MO attendance date per station, window reviewed, call-outs per station per day, added (driver, date, type, repeat?), skipped, any unclear call-outs treated as early, unsigned write-ups per station.",
"7. Run report for Cliff: latest 9MO attendance date per station, window reviewed, call-outs per station per day, added (driver, date, type, repeat?), skipped, any unclear call-outs treated as early, unsigned write-ups per station (and \x60keptDismissed\x60 from the unsigned sync).");
// Job D step 7 note + step 8
rep("   (Backend support for the unsigned list and queueWriteupText is not deployed yet; v1.5.0 is waiting on Clifford's review of the screenshot.)\n",
"   (Backend support for the unsigned list and queueWriteupText is not deployed yet; v1.5.0 is waiting on Clifford's review of the screenshot.)\n   **v1.6.2:** skip any queued text whose unsigned item is dismissed (\x60dismissed:true\x60 / dismissStatus Dismissed or Processing); the web app also refuses to queue new texts for them.\n" + unesc(fs.readFileSync(D + 'robot-jobd.txt', 'utf8')));
rep("| D Write-up executor | Mon & Thu after 12:00 PM |", "| D Write-up executor | Mon & Thu after 12:00 PM (v1.6.2: also deletes dismissed Unsigned write-ups from 9mo, Job D step 8; the batch is the Tue / Fri 12:00 AM ET run) |");
rep("- Cortex: SHIFTS only. Never unassign, move or delete WORK BLOCKS.",
"- v1.6.2: the only thing the robot may ever delete in 9mo is one Awaiting-Signature discipline record that appears on \x60robotListDismissals\x60 and matched driver + incident date + violation uniquely (Job D step 8). Nothing else in 9mo is deleted, edited or voided.\n- Cortex: SHIFTS only. Never unassign, move or delete WORK BLOCKS.");
fs.writeFileSync(p, s);
