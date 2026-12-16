
const puppeteer = require('/workspace/van-affinity-design/site/test/node_modules/puppeteer-core');
const fs=require('fs');
(async()=>{const b=await puppeteer.launch({executablePath:'/usr/bin/google-chrome',headless:'new',args:['--no-sandbox']});const p=await b.newPage();
await p.setContent(fs.readFileSync('/workspace/love-letter-design/site/love-letter-next.html','utf8'));
const t=await p.evaluate(()=>document.getElementById('ll-root').textContent);
const i=t.search(/override/i); console.log('OV:',JSON.stringify(t.slice(Math.max(0,i-150),i+80)));
await b.close();})();