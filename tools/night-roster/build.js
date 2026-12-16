/* Inline src/engine.js into src/view-template.html -> site/night-roster-codeblock.html */
const fs = require('fs'), path = require('path');
const eng = fs.readFileSync(path.join(__dirname, 'src/engine.js'), 'utf8');
const body = eng.slice(eng.indexOf('/*ENGINE-START*/'), eng.indexOf('/*ENGINE-END*/') + 14).replace("  if (typeof module !== 'undefined' && module.exports) module.exports = api;\n", '');
let html = fs.readFileSync(path.join(__dirname, 'src/view-template.html'), 'utf8').replace('/*__ENGINE__*/', () => body);
// guards: nothing private may end up in the page
if (/\+1\d{10}|\(\d{3}\) ?\d{3}-\d{4}|\b\d{3}-\d{3}-\d{4}\b/.test(html)) throw new Error('a phone number is in the page');
if (/\bA[0-9A-Z]{12,14}\b/.test(html)) throw new Error('something that looks like a transporter id is in the page');
if (/@gmail\.com|api[_-]?key|secret|token/i.test(html)) throw new Error('an email, key or token word is in the page');
const out = path.join(__dirname, process.env.OUT || 'site/night-roster-codeblock.html');
fs.mkdirSync(path.dirname(out), { recursive: true }); fs.writeFileSync(out, html);
console.log('built ' + path.relative(__dirname, out) + ' (' + html.length + ' chars)');
