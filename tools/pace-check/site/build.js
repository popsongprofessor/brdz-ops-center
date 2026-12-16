/* Inline src/pc.css into src/view-template.html -> pace-check-codeblock.html.  PC_SHEET_ID=<id> node build.js */
const fs = require('fs');
let html = fs.readFileSync(__dirname + '/src/view-template.html', 'utf8');
html = html.replace('/*__CSS__*/', () => fs.readFileSync(__dirname + '/src/pc.css', 'utf8').replace(/\s+$/, ''));
const id = process.env.PC_SHEET_ID === undefined ? '1vL_RuEbMppLA07juO8ztXLbyMNjpzBHIYekg3dDneQo' : process.env.PC_SHEET_ID;
if (id) html = html.replace("var PC_SHEET_ID = '';", "var PC_SHEET_ID = '" + id + "';");
const out = process.env.OUT || 'pace-check-codeblock.html';
fs.writeFileSync(__dirname + '/' + out, html);
console.log('built ' + out + ' (' + html.length + ' chars)' + (id ? ' with sheet id ' + id : ' (PC_SHEET_ID empty: shows "isn\'t connected yet")'));
