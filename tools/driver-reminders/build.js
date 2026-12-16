/* Inline src/core.js into src/view-template.html -> site/pickup-cdf-codeblock.html */
const fs = require('fs'), path = require('path');
const core = fs.readFileSync(path.join(__dirname, 'src/core.js'), 'utf8');
const body = core.slice(core.indexOf('/*CORE-START*/'), core.indexOf('/*CORE-END*/') + 12).replace("if (typeof module !== 'undefined' && module.exports) module.exports = PRCore;\n", '');
let html = fs.readFileSync(path.join(__dirname, 'src/view-template.html'), 'utf8').replace('/*__CORE__*/', () => body);
if (/\+1\d{10}|\(\d{3}\) ?\d{3}-\d{4}(?<!333-4085)/.test(html.replace(/\(616\) 333-4085|\+16163334085/g, ''))) throw new Error('a phone number is in the page');
const out = path.join(__dirname, process.env.OUT || 'site/pickup-cdf-codeblock.html');
fs.mkdirSync(path.dirname(out), { recursive: true }); fs.writeFileSync(out, html);
console.log('built ' + path.relative(__dirname, out) + ' (' + html.length + ' chars)');
