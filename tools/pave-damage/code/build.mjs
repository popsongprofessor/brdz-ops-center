// Builds the two generated files from shared/pave-core.js:
//   apps-script/PaveCore.gs                    (copy with a "generated" banner)
//   dashboard/pave-damage-codeblock.html       (dashboard/src/template.html with the core inlined at /*@@PAVECORE@@*/)
// Run: node build.mjs     (no dependencies)
import fs from 'node:fs';
const here = (p) => new URL(p, import.meta.url);
const core = fs.readFileSync(here('./shared/pave-core.js'), 'utf8');
const banner = '/* GENERATED from shared/pave-core.js by build.mjs. Do not edit here: edit the shared file and rebuild. */\n';
fs.writeFileSync(here('./apps-script/PaveCore.gs'), banner + core);
const tplPath = here('./dashboard/src/template.html');
if (fs.existsSync(tplPath)) {
  const tpl = fs.readFileSync(tplPath, 'utf8');
  if (!tpl.includes('/*@@PAVECORE@@*/')) throw new Error('template is missing the /*@@PAVECORE@@*/ marker');
  const inlined = core.replace(/^if \(typeof module[^\n]*\n?/m, '').replace(/<\/script/gi, '<\\/script');
  const out = tpl.replace('/*@@PAVECORE@@*/', () => '/* ---- PaveCore (inlined from shared/pave-core.js by build.mjs) ---- */\n' + inlined);
  fs.writeFileSync(here('./dashboard/pave-damage-codeblock.html'), out);
  console.log('built dashboard/pave-damage-codeblock.html', out.length, 'bytes');
}
console.log('built apps-script/PaveCore.gs');
