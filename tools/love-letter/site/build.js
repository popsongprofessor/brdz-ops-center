/* Inline src/engine.js into src/view-template.html.
   node build.js            -> love-letter-codeblock.html          (production block: "Love Letter Builder", #/dispatch/love-letter, drafts brdzLoveLetter:)
                            -> love-letter-next-codeblock.html     (review block: "Love Letter (review)", #/dispatch/love-letter-next, drafts brdzLoveLetterNext:,
                                                                    copies a day's production draft read-only on first open)
                            -> love-letter-next.html               (review block inside the same Ops Center page wrapper as the live tools/love-letter.html)
   OUT=name.html node build.js builds only the production block under that name (tests). */
const fs = require('fs'), path = require('path');
const eng = fs.readFileSync(__dirname + '/src/engine.js', 'utf8');
const body = eng.slice(eng.indexOf('/*ENGINE-START*/'), eng.indexOf('/*ENGINE-END*/') + 14).replace("if (typeof module !== 'undefined' && module.exports) module.exports = LLEngine;\n", '');
const tpl = fs.readFileSync(__dirname + '/src/view-template.html', 'utf8');
if (tpl.indexOf('/*__ENGINE__*/') < 0) throw new Error('engine placeholder missing');
const VARIANTS = {
  prod: { title: 'Love Letter Builder', route: 'love-letter', routes: ['love-letter'], prefix: 'brdzLoveLetter:', imp: '', badge: '', foot: '' },
  review: { title: 'Love Letter (review)', route: 'love-letter-next', routes: ['love-letter-next', 'love-letter'], prefix: 'brdzLoveLetterNext:', imp: 'brdzLoveLetter:',
    badge: ' <span class="ll-review">REVIEW</span>',
    foot: ' Review copy: its drafts are kept apart from the live Love Letter Builder. The first time you open a day here it copies that day\'s live draft; it never changes the live one.' }
};
function make(v) {
  let html = tpl.replace('/*__ENGINE__*/', () => body)
    .split('__LL_TITLE__').join(v.title).split('__LL_ROUTE__').join(v.route).split('__LL_ROUTES__').join(JSON.stringify(v.routes).replace(/"/g, "'"))
    .split('__LL_PREFIX__').join(v.prefix).split('__LL_IMPORT__').join(v.imp).split('__LL_BADGE__').join(v.badge).split('__LL_FOOTNOTE__').join(v.foot);
  if (/module\.exports/.test(html)) throw new Error('module.exports leaked into the code block');
  if (/__LL_[A-Z]+__/.test(html)) throw new Error('placeholder left unfilled');
  return html;
}
const out = process.env.OUT || 'love-letter-codeblock.html';
const prod = make(VARIANTS.prod);
fs.writeFileSync(path.join(__dirname, out), prod);
console.log('built ' + out + ' (' + prod.length + ' chars)');
if (!process.env.OUT) {
  const rev = make(VARIANTS.review);
  fs.writeFileSync(path.join(__dirname, 'love-letter-next-codeblock.html'), rev);
  const pre = fs.readFileSync(path.join(__dirname, 'wrapper', 'prefix.html'), 'utf8'), suf = fs.readFileSync(path.join(__dirname, 'wrapper', 'suffix.html'), 'utf8');
  if (pre.indexOf('<title>Big Red Operations Center</title>') < 0) throw new Error('wrapper prefix: title not found');
  const page = pre.replace('<title>Big Red Operations Center</title>', '<title>Love Letter (review)</title>') + rev + suf;
  fs.writeFileSync(path.join(__dirname, 'love-letter-next.html'), page);
  /* PRODUCTION page: the live wrapper UNCHANGED (its <title> is "Big Red Operations Center", exactly like tools/love-letter.html b02b3668) + the production block (no REVIEW badge, drafts brdzLoveLetter:) */
  const prodPage = pre + prod + suf;
  fs.writeFileSync(path.join(__dirname, 'love-letter.html'), prodPage);
  console.log('built love-letter.html (' + prodPage.length + ' chars, production page)');
  console.log('built love-letter-next-codeblock.html (' + rev.length + ' chars) and love-letter-next.html (' + page.length + ' chars)');
}
