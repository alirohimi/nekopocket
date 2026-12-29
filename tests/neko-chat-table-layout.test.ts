import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { readFileSync,mkdtempSync,writeFileSync,rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { expect,it } from 'vitest';
import { Markdown } from '../src/components/Markdown';
it.skipIf(process.env.NEKO_LAYOUT_CHROMIUM!=='1')('contains a wide table on mobile and desktop',()=>{
 const dir=mkdtempSync(join(tmpdir(),'neko-table-'));
 try{
  const css=readFileSync('src/theme.css','utf8');
  const table=renderToStaticMarkup(createElement(Markdown,{className:'md',text:'| Asset | Current | Target | Deposit | After |\n| --- | ---: | ---: | ---: | ---: |\n| Long investment asset label | 10.0% | 70.0% | MYR 12,456.00 | 20.0% |'}));
  for(const width of [390,1280]){
   const file=join(dir,'table.html');
   writeFileSync(file,`<html><meta name="viewport" content="width=device-width,initial-scale=1"><style>${css}\nbody{margin:0}.host{width:${width-20}px;max-width:100%;margin:auto;min-width:0}</style><div class="host gem-ai-prose">${table}</div><script>const t=document.querySelector('.md-table-wrap');document.body.dataset.ok=String(t.scrollWidth>=t.clientWidth&&document.documentElement.scrollWidth<=innerWidth);</script></html>`);
   const result=spawnSync('chromium',['--headless','--no-sandbox','--disable-dev-shm-usage','--no-first-run','--no-default-browser-check','--user-data-dir='+join(dir,'profile-'+width),'--window-size='+width+',800','--dump-dom','file://'+file],{encoding:'utf8',timeout:15000});
   expect(result.status).toBe(0);expect(result.stdout).toContain('data-ok="true"');
  }
 }finally{rmSync(dir,{recursive:true,force:true});}
},35000);
