
const fs = require('fs');
const D = '/workspace/brdz-hr-tools/v162-work/';
const p = '/workspace/brdz-hr-tools/apps-script/Code.gs';
let s = fs.readFileSync(p, 'utf8');
function rep(a, b) { if (!s.includes(a)) throw new Error('missing: ' + a.slice(0, 70)); if (s.split(a).length !== 2) throw new Error('not unique: ' + a.slice(0, 70)); s = s.replace(a, () => b); }
rep("var HR_VERSION = '1.6.0';", "var HR_VERSION = '1.6.2';");
rep(" * ===================================================================== */\n\nvar HR_VERSION", fs.readFileSync(D + 'header.txt', 'utf8') + "\nvar HR_VERSION");
rep("'Created At', 'Updated At', 'Updated By'],\n  Log:", "'Created At', 'Updated At', 'Updated By',\n    // 1.6.2 Dismiss (appended at the far right automatically)\n    'Dismiss Status', 'Dismissed By', 'Dismissed At', 'Dismiss Note', 'Dismiss Processed At'],\n  Log:");
rep("  robotMarkWriteupText: ['robot', hrRobotMarkWriteupText_, true]\n};", "  robotMarkWriteupText: ['robot', hrRobotMarkWriteupText_, true],\n  // 1.6.2 Write-Ups: Dismiss on the Unsigned tab (deleted from 9mo by the Tue/Fri batch)\n  dismissUnsigned:     ['session', hrDismissUnsigned_, true],\n  undoDismissUnsigned: ['session', hrUndoDismissUnsigned_, true],\n  robotListDismissals: ['robot',   hrRobotListDismissals_, false],\n  robotMarkDismissal:  ['robot',   hrRobotMarkDismissal_, true]\n};");
rep("textError: r['Pending Text Error'], textMessage: r['Pending Text Message'], textQueuedAt: r['Pending Text Queued At'] };",
"textError: r['Pending Text Error'], textMessage: r['Pending Text Message'], textQueuedAt: r['Pending Text Queued At'],\n    dismissStatus: String(r['Dismiss Status'] || ''), dismissed: hrIsDismissed_(r), dismissedBy: r['Dismissed By'] || '', dismissedAt: r['Dismissed At'] || '',\n    dismissNote: r['Dismiss Note'] || '', dismissProcessedAt: r['Dismiss Processed At'] || '' };");
rep("  return t.rows.filter(function (r) { return r['Unsigned ID'] && (!st || r.Station === st); })\n    .sort(",
"  return t.rows.filter(function (r) { return r['Unsigned ID'] && (!st || r.Station === st) && String(r['Dismiss Status'] || '') !== 'Deleted'; })   // 1.6.2: Deleted rows drop off the tab\n    .sort(");
rep("  if (st && r.Station !== st) return { ok: false, error: 'Station does not match this write-up.' };\n  var now = hrNow_();\n  r['Pending Text Message']",
"  if (st && r.Station !== st) return { ok: false, error: 'Station does not match this write-up.' };\n  if (hrIsDismissed_(r)) return { ok: false, error: 'This write-up is dismissed (waiting to be deleted from 9mo). Undo the dismissal first.' };   // 1.6.2\n  var now = hrNow_();\n  r['Pending Text Message']");
rep("  var gone = t.rows.filter(function (r) { return r['Unsigned ID'] && r.Station === st && !keep[r['Unsigned ID']]; })",
"  // 1.6.2: a Dismissed / Processing row is never removed by the mirror (the Tue/Fri batch settles it); every other row 9mo no longer lists is removed as before\n  var keptDismissed = t.rows.filter(function (r) { return r['Unsigned ID'] && r.Station === st && !keep[r['Unsigned ID']] && hrIsDismissed_(r); }).length;\n  var gone = t.rows.filter(function (r) { return r['Unsigned ID'] && r.Station === st && !keep[r['Unsigned ID']] && !hrIsDismissed_(r); })");
rep("unchanged: unchanged, removed: removed, count: want.length };", "unchanged: unchanged, removed: removed, count: want.length, keptDismissed: keptDismissed };");
s = s.replace(/\s*$/, '\n') + fs.readFileSync(D + 'append.txt', 'utf8');
fs.writeFileSync(p, s);
