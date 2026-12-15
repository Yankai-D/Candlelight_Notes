import assert from 'node:assert/strict';
import { join } from 'node:path';
import { mkdir,writeFile } from 'node:fs/promises';
import { startTestServer } from '../support/server.mjs';
import { testBrowser } from '../support/browser.mjs';
import { completeOnboarding } from '../support/onboarding.mjs';
import { illustratedAtlas } from '../fixtures/atlas-illustrated.mjs';
import { paragraph } from '../../shared/document.mjs';
import { templateSettings } from '../../shared/learning-templates.mjs';
import { getDocument,OPS } from 'pdfjs-dist/legacy/build/pdf.mjs';

const server=await startTestServer(),out=process.env.PANGZHU_TEST_OUTPUT||'artifacts/atlas-pdf';
let browser;
try{
  const {job,source,bytes}=await illustratedAtlas();
  const root=join(server.directory,'ideal/knowledge-atlases');
  await mkdir(join(root,'assets'),{recursive:true});
  await mkdir(out,{recursive:true});
  await writeFile(join(root,'assets',source.asset),bytes);
  await writeFile(join(root,job.id+'.json'),JSON.stringify(job));
  browser=await testBrowser();
  const page=await browser.newPage(),errors=[],requests=[];
  page.on('pageerror',e=>errors.push(e.message));
  await page.setViewport({width:1440,height:920});
  await page.setRequestInterception(true);
  page.on('request',r=>{
    if(r.url().startsWith('http')&&!r.url().startsWith(server.base+'/'))return void r.abort();
    if(r.url().endsWith('/api/edit'))requests.push(JSON.parse(r.postData()).command);
    void r.continue();
  });
  await page.goto(server.base,{waitUntil:'networkidle0'});await completeOnboarding(page);
  await page.click('button[aria-label="学习树"]');
  await page.evaluate(()=>[...document.querySelectorAll('button')].find(b=>b.textContent.trim()==='知识体系').click());
  await page.waitForSelector('.atlas-saved-open');await page.click('.atlas-saved-open');
  await page.waitForSelector('.atlas-leaves button');await page.click('.atlas-leaves button');
  const selector='[data-note-key="topic/T1"] .note-prose';
  await page.waitForSelector(selector);
  try{
    await page.waitForFunction(()=>document.querySelector('.source-figure img')?.naturalWidth>150,{timeout:12000});
    assert.equal(await page.$eval(selector+' .source-figure',n=>n.previousElementSibling.tagName),'P');
    assert.match(await page.$eval('.source-figure',n=>n.textContent),/检索示例.*第 1 页/);
    await page.click(selector+' p');await page.keyboard.press('End');await page.keyboard.type(' 先核对任务目标。');
    const done=page.waitForResponse(r=>r.url().endsWith('/api/export/pdf'),{timeout:45000});
    await page.click('[aria-label="导出知识体系"]');
    const response=await done;
    assert.equal(response.status(),200);
    assert.equal(response.headers()['content-type'],'application/pdf');
    const buffer=await response.buffer();
    await writeFile(join(out,'atlas.pdf'),buffer);
    const task=getDocument({data:new Uint8Array(buffer),useSystemFonts:true});
    try{
      const pdf=await task.promise;
      assert.equal(pdf.numPages,1);
      // Chromium paints some positioned headings in a separate pass. Verify
      // the actual reading coordinates, normalizing compatibility ideographs.
      const p=await pdf.getPage(1),words=(await p.getTextContent()).items.filter(x=>x.str)
        .sort((a,b)=>b.transform[5]-a.transform[5]||a.transform[4]-b.transform[4])
        .map(x=>x.str).join('').normalize('NFKC').replace(/\s/g,'');
      const order=['知识全景','表示与匹配','相似度与相关性','先核对任务目标','Figure1','把分数放回比较条件','读图时先固定问题','词项与语义表示','评价与取舍','固定评价条件','资料来源'];
      let pos=-1;
      for(const text of order){
        const next=words.indexOf(text,pos+1);
        assert.ok(next>pos,'Missing or out of order '+text+' in '+words.slice(0,900));pos=next;
      }
      assert.ok(p.view[3]>2*p.view[2]);
      assert.ok((await p.getOperatorList()).fnArray.includes(OPS.paintImageXObject));
      assert.equal(words.split('Figure1').length,2);
      assert.ok(!words.includes('仅用于交互验证'));
      console.log('PDF',buffer.length,'bytes',p.view,'ordered',order.length);
    }finally{await task.destroy()}
    // Exercise the normal reader separately, using a ready, editable local
    // notebook and the same original PDF. No model or external site is needed.
    const doc={id:'graphic-paper',title:'检索配图测试',filename:'graphic-paper.pdf',kind:'pdf',subtitle:'说明',
      intent:'看懂这篇文章',createdAt:1,updatedAt:1,revision:0,currentPage:1,currentChapter:'intro',versions:[],
      pages:[{number:1,text:source.text}],chapters:[{id:'intro',title:'两种排序',sourcePages:[1],status:'ready',
        content:{type:'doc',content:[paragraph('图 1 把两个评分并排放在一起，先比较第一行。',{sourcePages:[1]})]}}]};
    doc.activeNotebookId='adaptive';
    doc.notebooks={adaptive:{id:'adaptive',label:'适应学习',settings:templateSettings('adaptive'),chapters:doc.chapters,versions:[],revision:0,currentChapter:'intro',currentPage:1}};
    await page.evaluate(async({doc,data})=>{
      const db=await new Promise(resolve=>{const q=indexedDB.open('reading-tree',1);q.onsuccess=()=>resolve(q.result)});
      await new Promise((resolve,reject)=>{
        const tx=db.transaction(['files','documents'],'readwrite');
        tx.objectStore('documents').put(doc);
        tx.objectStore('files').put(new Blob([Uint8Array.from(atob(data),c=>c.charCodeAt(0))],{type:'application/pdf'}),doc.id);
        tx.oncomplete=resolve;tx.onabort=reject;
      });db.close();
    },{doc,data:Buffer.from(bytes).toString('base64')});
    await page.goto(server.base,{waitUntil:'networkidle0'});
    const open='.collection-document[aria-label="打开 '+doc.title+'"]';
    await page.waitForSelector(open,{timeout:7000});await page.click(open);
    await page.waitForFunction(()=>document.querySelector('.source-figure img')?.naturalWidth>150,{timeout:10000});
    assert.match(await page.$eval('.source-figure',n=>n.textContent),/检索配图测试.*第 1 页/);
    await page.click('button[aria-label="导出笔记"]');
    const exported=page.waitForResponse(r=>r.url().endsWith('/api/export/pdf'),{timeout:45000});
    await page.click('.export-menu button');
    const ordinary=await exported;
    assert.equal(ordinary.status(),200);
    const ordinaryTask=getDocument({data:new Uint8Array(await ordinary.buffer()),useSystemFonts:true});
    try{
      const p=await (await ordinaryTask.promise).getPage(1);
      assert.ok((await p.getOperatorList()).fnArray.includes(OPS.paintImageXObject));
      assert.match((await p.getTextContent()).items.map(t=>t.str).join(''),/Figure 1/);
      console.log('Ordinary reader and PDF contain the original graphic');
    }finally{await ordinaryTask.destroy()}
    assert.ok(!requests.some(c=>['create','note-edit','resume'].includes(c)));
    assert.deepEqual(errors,[]);
  }catch(e){
    console.log('Browser observations',requests,errors,await page.evaluate(()=>document.querySelector('[role=alert]')?.innerText));
    await page.screenshot({path:join(out,'failure.png')});throw e;
  }
}finally{await browser?.close();await server.stop()}
