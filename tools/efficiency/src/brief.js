/* Builds the browser brief for Discord tasks (posts and ❤️ reaction reads). Text only; no I/O. */
'use strict';
const E = require('./efficiency.js');
const SNIPPET = `[...document.querySelectorAll('li[id^="chat-messages-"]')].slice(-12).map(li=>li.id.split('-').pop()+' | '+(li.querySelector('time')?.getAttribute('datetime')||'')+' | '+(li.querySelector('[id^=message-username]')?.innerText||'')+' | '+(li.querySelector('[id^=message-content]')?.innerText||'').replace(/\\s+/g,' ').slice(0,80)).join('\\n')`;
const SERVER = { DII5: 'BIG RED DII5', DII4: 'BIG RED DII4' };
const IDS = { DII5: ['1338554115969781834', '1338554116175167592'], DII4: ['1532467808103829696', '1532467811341828309'] };

/** tasks: [{ id, type:'post', station, label, files:[{name, firstLine}], checkFirst } | { id, type:'reactions', station, messageId }] */
function discordBrief(title, tasks, port, limitMin) {
  const L = [];
  L.push('# Discord brief: ' + title);
  L.push('Signed in as BRDZ Robot in the box Chrome. Post ONLY the files named below, ONLY in the channel named for each task. Never post anything else, never reply, never react, never click a reaction pill, never edit or delete a message, never use Slack. Never type a password. Time limit ' + (limitMin || 8) + ' minutes.');
  L.push('If Discord shows a login page, account picker, "Welcome back" or a captcha: stop at once and report "SIGN-IN WALL".');
  L.push('Message files are served at http://127.0.0.1:' + port + '/ (UTF-8). "Listing" below means: open DevTools (F12) > Console (first time type `allow pasting` and Enter), run this line, copy its output into your report, close DevTools:');
  L.push('```\n' + SNIPPET + '\n```');
  tasks.forEach(t => {
    const ch = E.STATIONS[t.station];
    L.push('');
    if (t.type === 'post') {
      L.push(`## ${t.id}: POST ${t.label} in ${SERVER[t.station]} > #🕗-efficiency-aka-daily-progress`);
      L.push(`1. Open ${ch.url} . Confirm the server name "${SERVER[t.station]}", the channel header "🕗-efficiency-aka-daily-progress", and BRDZ Robot in the bottom-left user panel.`);
      L.push('2. Run the Listing ("before").' + (t.checkFirst ? ' THIS ITEM MAY ALREADY BE POSTED: if a message from today whose text starts like the first file below is in the listing, do NOT post anything for this task; report "ALREADY THERE <message id>".' : ' If a message from today that starts like the first file below is already there, do not post this task; report "ALREADY THERE <message id>".'));
      L.push('3. For each file, in this order:');
      t.files.forEach((f, i) => L.push(`   ${i + 1}) http://127.0.0.1:${port}/${f.name}   (starts: "${f.firstLine.slice(0, 70)}")`));
      L.push('   For each: open it in a new tab, click the page, Ctrl+A, Ctrl+C, close the tab. Click the Discord message box, Ctrl+V. Check the box matches the file (first and last line; tables stay inside the ``` marks; no "Â" or "â€"). Press Enter ONCE. Wait 3 seconds before the next file. Never type the text yourself. Never press Enter twice. If the box looks wrong, clear it (Ctrl+A, Delete) and paste again; if still wrong, stop this task and report FAILED.');
      L.push('4. Run the Listing again ("after"). Each file must appear exactly once, in order, from BRDZ Robot. Report: "POSTED" with the message id of EACH file in order (the last one is the most important when it is the opt-in), or "FAILED <reason>" saying which files did post.');
    } else {
      L.push(`## ${t.id}: READ red-heart reactions on the ${t.station} opt-in in ${SERVER[t.station]} > #🕗-efficiency-aka-daily-progress (read only)`);
      L.push(t.messageId ? `1. Open https://discord.com/channels/${IDS[t.station][0]}/${IDS[t.station][1]}/${t.messageId} (jumps to the opt-in post). Confirm server and channel.`
        : `1. Open ${ch.url} , confirm server and channel, and find today's BRDZ Robot post that starts "Do you want to track how closely your deliveries follow Amazon's plan?".`);
      L.push('2. Do NOT click the reaction pills under the message (that would add or remove BRDZ Robot\'s own reaction). Right-click the opt-in message and choose "View Reactions". In the dialog click the red heart ❤️ tab only (ignore every other emoji and every other kind of heart). Scroll the list to the end.');
      L.push('3. Write one line per person: `display name | server nickname | username` (use - if unknown). The reactions list usually shows each person\'s GLOBAL display name, which is often just a first name or a handle; the SERVER nickname (often the full first + last name, e.g. Luke Calnan) is what tells drivers apart. So for EVERY person, even when the display name looks like a real name, click the name to open the profile popout and read the server nickname shown for this server (labelled with the server name, or shown above the username); if the popout shows no separate server nickname, write the name it shows. Also record the username from the popout. Skip BRDZ Robot. Close the dialog.');
      L.push('4. Report "REACTORS" followed by those lines, or "REACTORS NONE".');
    }
  });
  L.push('');
  L.push('## Report (exactly this shape)');
  tasks.forEach(t => L.push(`${t.id}: ${t.type === 'post' ? 'POSTED <id1> <id2> ... | ALREADY THERE <id> | FAILED <reason>' : 'REACTORS <lines> | REACTORS NONE | FAILED <reason>'}`));
  L.push('Plus the "before" and "after" listings for each post task.');
  return L.join('\n');
}
module.exports = { discordBrief, SNIPPET };
