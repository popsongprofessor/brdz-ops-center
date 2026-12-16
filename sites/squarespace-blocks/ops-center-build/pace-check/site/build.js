/* Inline src/pc.css + src/pc-shared.js into src/view-template.html -> pace-check-codeblock.html.
   PC_SHEET_ID=<id> PC_FORM_URL=<.../formResponse> PC_ENTRY='{"request_id":"123",...}' OUT=<file> node build.js
   Defaults: sheet id = "BRDZ Pace Check Data"; Form empty (text sending shows "isn't connected yet"). */
const fs = require('fs'), path = require('path');
const D = __dirname, SRC = path.join(D, 'src');
let html = fs.readFileSync(path.join(SRC, 'view-template.html'), 'utf8');
html = html.replace('/*__CSS__*/', () => fs.readFileSync(path.join(SRC, 'pc.css'), 'utf8').replace(/\s+$/, ''));
html = html.replace('/*__SHARED__*/', () => fs.readFileSync(path.join(D, '..', 'src', 'pc-shared.js'), 'utf8').replace(/\s+$/, ''));
const id = process.env.PC_SHEET_ID === undefined ? '1vL_RuEbMppLA07juO8ztXLbyMNjpzBHIYekg3dDneQo' : process.env.PC_SHEET_ID;
if (id) html = html.replace("var PC_SHEET_ID = '';", "var PC_SHEET_ID = '" + id + "';");
/* Text requests reuse the existing "BRDZ Late RTS requests" Form (anonymous, all short-answer, no validation): nothing new for dispatchers to sign in to.
   Pace Check field -> Form question: driver_key -> rescuer, phone_type -> mode, message -> status. PC_FORM_URL='' builds with sending off. */
const LRTS_FORM = 'https://docs.google.com/forms/d/e/1FAIpQLSeIeeHbMcmjc2lhjxXbq2MyFAUyp0jqce4I_hfysEZomhgomQ/formResponse';
const LRTS_ENTRY = { request_id: '1354800079', type: '1652042874', station: '491494939', route_code: '899486395', driver_key: '642649876', phone_type: '979747064', message: '92776573', requested_by: '1068644355', client_epoch: '693955874' };
const formUrl = process.env.PC_FORM_URL === undefined ? LRTS_FORM : process.env.PC_FORM_URL;
const entry = process.env.PC_ENTRY ? process.env.PC_ENTRY : (process.env.PC_FORM_URL === undefined ? JSON.stringify(LRTS_ENTRY) : '');
if (formUrl) html = html.replace("var PC_FORM_URL = '';", "var PC_FORM_URL = '" + formUrl + "';");
if (formUrl && entry) { const e = JSON.parse(entry); html = html.replace(/var PC_ENTRY = \{[^}]*\};/, 'var PC_ENTRY = ' + JSON.stringify(e).replace(/"/g, "'") + ';'); }
if (/<\/script>/i.test(fs.readFileSync(path.join(D, '..', 'src', 'pc-shared.js'), 'utf8'))) throw new Error('pc-shared.js must not contain a closing script tag');
const out = process.env.OUT || 'pace-check-codeblock.html';
fs.writeFileSync(path.join(D, out), html);
console.log('built ' + out + ' (' + html.length + ' chars)' + (id ? ' sheet ' + id : ' (no sheet id)') + (formUrl ? ', Form wired: ' + (formUrl === LRTS_FORM ? 'Late RTS Form' : formUrl) : ', Form NOT wired (sending off)'));
