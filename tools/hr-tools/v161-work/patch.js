
const fs = require('fs');
const F = '/workspace/brdz-hr-tools/codeblock/hr-codeblock-v1.6.1.html';
let s = fs.readFileSync(F, 'utf8');
function rep(a, b) { const n = s.split(a).length - 1; if (n !== 1) throw new Error('expected 1 match, got ' + n + ': ' + a.slice(0, 80)); s = s.replace(a, () => b); }

// 1. header comment
rep("     - Sam decides here; the BRDZ Robot carries out ONLY approved items",
"     1.6.1 (Clifford, Dec 14 2026): Attendance Write Ups gets an \"Approved\" tab (Pending / Approved / Unsigned / History, #/hr/writeups?tab=approved):\n           a read-only list of write-ups Sam approved that are still waiting to be issued in 9mo (WriteupQueue Status \"Approved\" and an empty\n           \"Issued in 9mo (date/time)\"), read from the existing write-ups list response (history). Each card shows station, driver, incident date, final\n           violation and level (Final Violation / Final Level, else 9mo Violation / 9mo Level), who decided and when, Sam's note, and the next issue time\n           (the upcoming Tue or Fri 12:00 AM ET). The tab shows a count. Only the selected station (DII4 or DII5) is shown, never both.\n     - Sam decides here; the BRDZ Robot carries out ONLY approved items");

// 2. css
rep("    .hr-item.wu-unsigned { border-left-color: #D97706; }\n",
"    .hr-item.wu-unsigned { border-left-color: #D97706; }\n    /* 1.6.1 Write-Ups: Approved tab (approved, waiting to be issued in 9mo) */\n    .hr-item.wu-approved { border-left-color: #16A34A; }\n    .hr-item.wu-approved .hr-grid2 .k { font-weight: 700; }\n");

// 3. tabs
rep("    function wuTabs(pendingN, unsignedN) {\n      var tab = tabParam(), base = '#/hr/writeups', cur = tab === 'history' ? 'history' : tab === 'unsigned' ? 'unsigned' : 'pending';\n      return '<div class=\"hr-tabs\"><a href=\"' + base + '\" aria-current=\"' + (cur === 'pending') + '\">Pending' + (pendingN != null ? ' (' + pendingN + ')' : '') + '</a>' +\n        '<a href=\"' + base + '?tab=unsigned\"",
"    function wuTabs(pendingN, unsignedN, approvedN) {\n      var tab = tabParam(), base = '#/hr/writeups', cur = tab === 'history' ? 'history' : tab === 'unsigned' ? 'unsigned' : tab === 'approved' ? 'approved' : 'pending';\n      return '<div class=\"hr-tabs\"><a href=\"' + base + '\" aria-current=\"' + (cur === 'pending') + '\">Pending' + (pendingN != null ? ' (' + pendingN + ')' : '') + '</a>' +\n        '<a href=\"' + base + '?tab=approved\" aria-current=\"' + (cur === 'approved') + '\">Approved' + (approvedN > 0 ? ' (' + approvedN + ')' : '') + '</a>' +\n        '<a href=\"' + base + '?tab=unsigned\"");

// 4. render
rep("        var h = head(title, lede, j.pending.length, '', wuTabs(j.pending.length, unsigned.length));\n        if (tab === 'history') h += historyWriteups(j.history, j.older);\n        else if (tab === 'unsigned') h += unsignedHtml(unsigned);",
"        var approved = approvedWaiting(j.history);\n        var h = head(title, lede + ' The Approved tab lists write-ups Sam approved that are waiting to be issued in 9mo.', j.pending.length, '', wuTabs(j.pending.length, unsigned.length, approved.length));\n        if (tab === 'history') h += historyWriteups(j.history, j.older);\n        else if (tab === 'unsigned') h += unsignedHtml(unsigned);\n        else if (tab === 'approved') h += approvedHtml(approved);");

// 5. approved helpers, before "var state = { older: false };"
rep("    var state = { older: false };\n",
"    /* ---------- 1.6.1: Approved tab (read-only) ---------- */\n" +
"    function approvedWaiting(history) {\n" +
"      var list = (Array.isArray(history) ? history : []).filter(function (w) {\n" +
"        return w && String(w.Status || '').trim() === 'Approved' && !String(w['Issued in 9mo (date/time)'] || '').trim() && (!w.Station || String(w.Station).trim().toUpperCase() === station);\n" +
"      });\n" +
"      return list.sort(function (a, b) { return String(a['Incident Date'] || '').localeCompare(String(b['Incident Date'] || '')) || String(a.Driver || '').localeCompare(String(b.Driver || '')); });\n" +
"    }\n" +
"    /* Next issue time: BRDZ Robot issues approved write-ups Monday and Thursday nights after 12:00 AM ET, i.e. Tue / Fri 12:00 AM ET.\n" +
"       Returns the upcoming Tue or Fri 12:00 AM in Eastern time (at exactly that midnight, that midnight). */\n" +
"    function nextIssueTime(now) {\n" +
"      var p = {}; new Intl.DateTimeFormat('en-US', { timeZone: 'America/New_York', weekday: 'short', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23' })\n" +
"        .formatToParts(now || new Date()).forEach(function (x) { p[x.type] = x.value; });\n" +
"      var wd = DOW.indexOf(p.weekday), midnight = (+p.hour % 24) === 0 && +p.minute === 0 && +p.second === 0;\n" +
"      var add = 8;\n" +
"      [2, 5].forEach(function (t) { var d = (t - wd + 7) % 7; if (d === 0 && !midnight) d = 7; if (d < add) add = d; });\n" +
"      var dt = new Date(Date.UTC(+p.year, +p.month - 1, +p.day + add));\n" +
"      return DOW[dt.getUTCDay()] + ' ' + (dt.getUTCMonth() + 1) + '/' + dt.getUTCDate() + ' 12:00 AM ET';\n" +
"    }\n" +
"    function approvedHtml(list) {\n" +
"      var next = nextIssueTime();\n" +
"      if (!list.length) return '<div class=\"hr-empty\">No approved write-ups waiting to be issued in 9mo at ' + station + '.</div>';\n" +
"      return '<p class=\"hr-hint\">Write-ups Sam approved that BRDZ Robot hasn\\'t issued in 9mo yet (read-only). Approved write-ups are issued Monday &amp; Thursday nights after 12:00 AM ET; the next issue time is <b>' + esc(next) + '</b>.</p>' +\n" +
"        list.map(function (w) { return approvedCard(w, next); }).join('');\n" +
"    }\n" +
"    function approvedCard(w, next) {\n" +
"      var viol = w['Final Violation'] || w['9mo Violation'] || 'Call out', level = w['Final Level'] || w['9mo Level'] || '';\n" +
"      var st = String(w.Station || station).trim().toUpperCase(), by = w['Decided By'] || '', at = w['Decided At'] || '', note = w[\"Sam's Note\"] || '';\n" +
"      return '<div class=\"hr-item wu-approved\" data-aid=\"' + esc(w['Log ID']) + '\" data-station=\"' + esc(st) + '\">' +\n" +
"        '<div class=\"top\"><div><div class=\"what\">' + esc(w.Driver) + ' – ' + esc(viol) + (w['Incident Date'] ? ' ' + fmtDay(w['Incident Date']) : '') + '</div>' +\n" +
"        '<div class=\"meta\">' + esc(st) + ' · Incident ' + (w['Incident Date'] ? fmtDay(w['Incident Date']) : '—') + '</div></div>' +\n" +
"        '<span class=\"hr-pill green\">Approved · waiting for 9mo</span></div>' +\n" +
"        '<div class=\"hr-grid2\"><div><div class=\"k\">Station</div>' + esc(st) + '</div>' +\n" +
"        '<div><div class=\"k\">Final violation</div>' + esc(viol) + '</div>' +\n" +
"        '<div><div class=\"k\">Final level</div>' + esc(level || '—') + '</div>' +\n" +
"        '<div><div class=\"k\">Decided by</div>' + (by || at ? esc(by || '—') + (at ? ' · ' + fmtWhen(at) : '') : '—') + '</div>' +\n" +
"        '<div><div class=\"k\">Next issue time</div>' + esc(next) + '</div>' +\n" +
"        (note ? '<div style=\"grid-column:1/-1\"><div class=\"k\">Sam\\'s note</div>' + esc(note) + '</div>' : '') + '</div></div>';\n" +
"    }\n" +
"    var state = { older: false };\n");

fs.writeFileSync(F, s);
console.log('patched');
