/* Inline src/engine.js into src/view-template.html -> van-affinity-codeblock.html */
const fs = require('fs');
const eng = fs.readFileSync(__dirname + '/src/engine.js', 'utf8');
const body = eng.slice(eng.indexOf('/*ENGINE-START*/'), eng.indexOf('/*ENGINE-END*/') + 14).replace("if (typeof module !== 'undefined' && module.exports) module.exports = VAEngine;\n", '');
let html = fs.readFileSync(__dirname + '/src/view-template.html', 'utf8');
html = html.replace('/*__ENGINE__*/', () => body);
const ov = fs.readFileSync(__dirname + '/src/overlay.js', 'utf8');
const ovBody = ov.slice(ov.indexOf('/*OVERLAY-START*/'), ov.indexOf('/*OVERLAY-END*/') + 15).replace("if (typeof module !== 'undefined' && module.exports) module.exports = VAOverlay;\n", '');
html = html.replace('/*__OVERLAY__*/', () => ovBody);
const id = process.env.VA_SHEET_ID || '';
if (id) html = html.replace("var VA_SHEET_ID = '';", "var VA_SHEET_ID = '" + id + "';");
fs.writeFileSync(__dirname + '/' + (process.env.OUT || 'van-affinity-codeblock.html'), html);
console.log('built ' + (process.env.OUT || 'van-affinity-codeblock.html') + ' (' + html.length + ' chars)' + (id ? ' with sheet id' : ' (VA_SHEET_ID empty: shows "isn\'t connected yet")'));
