const p=require('/workspace/ops-center-build/test/node_modules/puppeteer-core');
(async()=>{const b=await p.launch({executablePath:'/usr/bin/google-chrome',args:['--no-sandbox']});
const pg=await b.newPage();await pg.setViewport({width:1320,height:900,deviceScaleFactor:1});
await pg.goto('file:///workspace/pave-damage-tool/mockup.html');
await pg.screenshot({path:'/workspace/pave-damage-tool/mockup.png',fullPage:true});await b.close();})();
