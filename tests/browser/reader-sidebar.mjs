import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { PDFDocument, StandardFonts } from 'pdf-lib';
import { testBrowser } from '../support/browser.mjs';
import { completeOnboarding } from '../support/onboarding.mjs';
import { captureBundleContext, createBundleNote } from '../../shared/bundle-context.mjs';
import { paragraph } from '../../shared/document.mjs';

const base=process.env.PANGZHU_TEST_URL,output=process.env.PANGZHU_TEST_OUTPUT;
if(!base||!output)throw new Error('Run with an isolated test server.');
await mkdir(output,{recursive:true});
const longTitle='从假设检验到方差分析：适用条件、操作流程、例题与课内变体的系统复习—'+'LongUnbrokenChapterTitle'.repeat(12);
const pdf=await PDFDocument.create(),font=await pdf.embedFont(StandardFonts.Helvetica);
for(let n=1;n<=6;n++)pdf.addPage([400,550]).drawText(`Original source page ${n}. A complete synthetic example.`,{font,x:20,y:500,size:10});
const quotes=Array.from({length:12},(_,i)=>'Column '+(i<6?'left':'right')+' line '+i);
quotes.forEach((quote,i)=>pdf.getPage(0).drawText(quote,{font,x:i<6?20:220,y:460-83*(i%6),size:10}));
const pdfData=Buffer.from(await pdf.save()).toString('base64');
const material=id=>({id,title:`${id} ${longTitle}`,subtitle:'Synthetic source',filename:`${id}.pdf`,kind:'pdf',intent:'看懂这篇文章',createdAt:1,updatedAt:1,revision:0,currentPage:1,currentChapter:`${id}-1`,versions:[],
  pages:Array.from({length:6},(_,i)=>({number:i+1,text:`Original source page ${i+1}. A complete synthetic example.`})),
  chapters:Array.from({length:6},(_,i)=>({id:`${id}-${i+1}`,title:`${i+1}. ${longTitle}`,sourcePages:[i+1],status:'ready',content:{type:'doc',content:[paragraph('阅读笔记中的完整讲解。'.repeat(35))]}}))});
const sources=[material('source-a'),material('source-b')];
sources[0].chapters[0].content.content=quotes.map(sourceQuote=>paragraph('双栏页的原文需要连续对照。'.repeat(9),{sourcePages:[1],sourceQuote}));
sources[0].pages[0].text=quotes.join('\n');
sources[0].generatedAt=100;
sources[1].createdAt=10;
const collection={version:1,folders:[{id:'final',name:'期末复习',kind:'bundle'},{id:'math',name:'数学',kind:'bundle',parentId:'final'}],items:{'source-a':{folderId:'final',status:'imported',inTree:false},'source-b':{folderId:'math',status:'imported',inTree:false}}};
const note=createBundleNote(captureBundleContext(sources,collection,'final'),'期末复习讲义 '+longTitle);
note.chapters=Array.from({length:6},(_,i)=>({id:`note-${i+1}`,title:`${i+1}. ${longTitle}`,subtitle:longTitle,sourcePages:[i*2+1,i*2+2],status:'ready',content:{type:'doc',content:[paragraph('先识别问题的条件，再选择方法并检查结果。'.repeat(40))]}}));
note.currentChapter='note-1';note.composition.planned=true;note.noteFormatVersion=1;
collection.items[note.id]={folderId:null,status:'studying',inTree:false};
const legacy=material('legacy');
legacy.title='旧版论文';legacy.noteFormatVersion=1;
legacy.pages[0].text='Abstract\nAn open problem.\n1 Introduction\nThe original objective.';
legacy.pages[1].text='2 Methods\nA residual shortcut.';
legacy.pages[2].text='3 Results\nA test score.';
const intro=paragraph('引言正文。'.repeat(200),{sourcePages:[1],sourceQuote:'original objective'});
legacy.chapters=[{...legacy.chapters[0],title:'第 1–3 页',sourcePages:[1,2,3],content:{type:'doc',content:[
  paragraph('摘要正文。'.repeat(200),{sourcePages:[1],sourceQuote:'An open problem.'}),intro,
  paragraph('方法正文。'.repeat(200),{sourcePages:[2]}),paragraph('结果正文。'.repeat(200),{sourcePages:[3]})]}},
  {...legacy.chapters[3],title:'第 4–6 页',sourcePages:[4,5,6]}];
collection.items[legacy.id]={folderId:null,status:'studying',inTree:false};
const documents=[note,legacy,...sources],browser=await testBrowser(),page=await browser.newPage(),errors=[],unexpected=[],checks=[];
try {
  await page.setViewport({width:1440,height:900});await page.emulateMediaFeatures([{name:'prefers-reduced-motion',value:'reduce'}]);
  page.on('pageerror',error=>errors.push(error.message));await page.setRequestInterception(true);
  page.on('request',request=>{
    const url=request.url(),json=value=>void request.respond({status:200,contentType:'application/json',body:JSON.stringify(value)});
    if(url===base+'/sidebar-seed')return void request.respond({status:200,contentType:'text/html',body:'<!doctype html><body></body>'});
    if(url.endsWith('/api/config'))return json({configured:false,token:'fixture',model:'offline'});
    if(url.endsWith('/api/library'))return json({documents});
    if(url.includes('/api/')){unexpected.push(url);return void request.abort();}
    if(!url.startsWith(base+'/'))return void request.abort();
    void request.continue();
  });
  await page.goto(base+'/sidebar-seed');
  await page.evaluate(async({collection,pdfData,ids})=>{
    const db=await new Promise(resolve=>{const q=indexedDB.open('reading-tree',1);q.onupgradeneeded=()=>{q.result.createObjectStore('documents',{keyPath:'id'});q.result.createObjectStore('files');q.result.createObjectStore('preferences');};q.onsuccess=()=>resolve(q.result);});
    const bytes=Uint8Array.from(atob(pdfData),char=>char.charCodeAt(0));
    await new Promise(resolve=>{const tx=db.transaction(['preferences','files'],'readwrite');tx.objectStore('preferences').put(collection,'collection');for(const id of ids)tx.objectStore('files').put(new Blob([bytes],{type:'application/pdf'}),id);tx.oncomplete=resolve;});db.close();
  },{collection,pdfData,ids:[legacy,...sources].map(source=>source.id)});
  await page.goto(base+'/',{waitUntil:'networkidle0'});await completeOnboarding(page);
  async function open(title){
    await page.waitForSelector('.collection-document');
    for(const button of await page.$$('.collection-document'))if(await button.evaluate((el,title)=>el.getAttribute('aria-label')===`打开 ${title}`,title)){await button.click();break;}
    await page.waitForSelector('.reading-route');
    await page.waitForFunction(()=>!!document.querySelector('.sidebar-source canvas')?.width);
  }
  async function fitted(kind,size){
    await page.setViewport(size);
    if(size.width<=780){const hidden=await page.$eval('.study-sidebar',el=>getComputedStyle(el).visibility==='hidden');if(hidden)await page.click('[aria-label="展开章节导航"]');}
    await page.waitForFunction(()=>{const viewport=document.querySelector('.sidebar-source .source-context-viewport'),canvas=viewport?.querySelector('canvas');return canvas&&canvas.getBoundingClientRect().width<=viewport.clientWidth+1;});
    const result=await page.evaluate(()=>{
      const side=document.querySelector('.study-sidebar'),rect=side.getBoundingClientRect(),style=getComputedStyle(side),right=rect.right-parseFloat(style.paddingRight)-parseFloat(style.borderRightWidth),left=rect.left+parseFloat(style.paddingLeft),issues=[];
      for(const selector of ['.document-meta','.reading-route','.sidebar-source','.bundle-source-reader','.source-context-viewport','.page-controls','.source-heading','select[aria-label="选择参考原文"]','.chapter-link','.chapter-label'])for(const el of side.querySelectorAll(selector)){
        const box=el.getBoundingClientRect(),slack=selector==='.chapter-link'?10:1;
        if(box.right>right+slack||box.left<left-slack||box.bottom>rect.bottom+1)issues.push({selector,right:box.right,left:box.left,bottom:box.bottom,limit:right});
      }
      const title=side.querySelector('.chapter-label>span'),source=side.querySelector('.source-context-viewport');
      const article=document.querySelector('.article-scroll');
      return {issues,sidebarOverflow:side.scrollWidth>side.clientWidth+1,sidebarScroll:side.scrollHeight>side.clientHeight+1,sourceOverflow:source.scrollWidth>source.clientWidth+1,articleOverflow:article.scrollWidth>article.clientWidth+1,titleEllipsis:getComputedStyle(title).textOverflow,titleTruncated:title.scrollWidth>title.clientWidth,fullTitle:title.closest('button').title,sourceWidth:source.clientWidth};
    });
    await page.screenshot({path:`${output}/${kind}-${size.width}.png`});
    assert.deepEqual(result.issues,[],`${kind} ${size.width}: all modules must fit`);
    assert.equal(result.sidebarOverflow,false);assert.equal(result.sidebarScroll,false);assert.equal(result.sourceOverflow,false);
    assert.equal(result.articleOverflow,false);
    assert.equal(result.titleEllipsis,'ellipsis');assert.equal(result.titleTruncated,true);assert.ok(result.fullTitle.includes('LongUnbrokenChapterTitle'));
    checks.push({kind,...size,...result});
  }
  await page.waitForSelector('.collection-document');
  const rows=await page.$$eval('.collection-document',items=>items.map(el=>[el.getAttribute('aria-label'),el.querySelector('time')?.innerText]));
  const positions=sources.map(source=>rows.findIndex(r=>r[0]==='打开 '+source.title));
  assert.ok(positions[1]>=0 && positions[1]<positions[0],JSON.stringify(positions));
  assert.match(rows[positions[1]][1],/导入于/);
  assert.match(rows[positions[0]][1],/生成于/);
  await open(note.title);
  for(const size of [{width:1920,height:1080},{width:1440,height:900},{width:1280,height:720},{width:1000,height:700},{width:390,height:844}])await fitted('bundle',size);
  await page.setViewport({width:1440,height:900});await page.select('select[aria-label="选择参考原文"]','source-b');
  await page.waitForSelector('.sidebar-source canvas');await fitted('bundle-other-source',{width:1440,height:900});
  await page.select('select[aria-label="跳转到章节"]','note-6');
  await page.waitForFunction(()=>document.querySelector('.chapter-link.current')?.title.startsWith('6.'));
  await fitted('bundle-last-chapter',{width:1280,height:720});
  await page.click('[aria-label="展开原文"]');await page.waitForSelector('.source-modal-content .source-context-viewport');
  const expanded='.source-modal-content .source-context-viewport';
  await page.waitForFunction(()=>!!document.querySelector('.source-modal-content canvas')?.width);
  await page.click('.source-modal-content [aria-label="放大原文"]');
  await page.click('.source-modal-content [aria-label="放大原文"]');
  assert.equal(await page.$eval('.source-scale',e=>e.innerText),'125%');
  await page.click('.source-modal-content [aria-label="跳到第 3 页"]');
  await page.waitForFunction(()=>{
    const root=document.querySelector('.source-modal-content .source-context-viewport'),slot=root.querySelector('[data-source-page="3"]');
    return root.dataset.followPage==='3'&&slot.querySelector('canvas')?.width>root.clientWidth&&Math.abs(slot.getBoundingClientRect().top-root.getBoundingClientRect().top)<3
  });
  await page.$eval(expanded,root=>{root.dispatchEvent(new WheelEvent('wheel',{deltaY:500}));root.scrollTop=root.scrollHeight});
  await page.waitForFunction(()=>!!document.querySelector('.source-modal-content [data-source-page="6"] canvas')?.width);
  await page.click('.source-scale');
  await page.waitForFunction(()=>{
    const root=document.querySelector('.source-modal-content .source-context-viewport'),page=root.querySelector('[data-source-page="6"]');
    return page.querySelector('canvas')?.width&&page.getBoundingClientRect().top<root.getBoundingClientRect().bottom&&root.scrollWidth<=root.clientWidth+1
  });
  assert.equal(await page.$eval('dialog',el=>el.scrollWidth>el.clientWidth+1),false);await page.click('dialog [aria-label="关闭弹窗"]');
  await page.click('[aria-label="资料库"]');
  await open(legacy.title);
  const labels=await page.$$eval('.route-jump option',items=>items.map(el=>el.textContent));
  assert.deepEqual(labels.slice(0,4),['1. Abstract','2. 1 Introduction','3. 2 Methods','4. 3 Results']);
  assert.doesNotMatch(labels.join(' '),/第\s*\d/);
  await page.click('[aria-label="后一章节"]');
  await page.waitForFunction(id=>{
    const reader=document.querySelector('.article-scroll'),block=document.querySelector('[data-block-id="'+id+'"]');
    const top=block?.getBoundingClientRect().top-reader.getBoundingClientRect().top;
    return document.querySelector('.chapter-link.current')?.title==='1 Introduction'&&reader.scrollTop>100&&top>=0&&top<100;
  },{},intro.attrs.id);
  await page.click('[aria-label="后一章节"]');
  await page.waitForFunction(()=>document.querySelector('.chapter-link.current')?.title==='2 Methods'&&
    document.querySelector('.sidebar-source .source-context-viewport')?.dataset.followPage==='2');
  await page.click('[aria-label="资料库"]');
  // Also verify an ordinary paper with equally long chapter titles.
  for(const button of await page.$$('.collection-folder-link'))if(await button.evaluate(el=>el.textContent.includes('期末复习'))){await button.click();break;}
  await open(sources[0].title);await fitted('paper',{width:1280,height:720});
  const samples=[];
  for(const step of [1,2,3,4,5,6,7,8,9,8,7]){
    await page.evaluate(step=>{
      const root=document.querySelector('.article-scroll'),rect=root.getBoundingClientRect();
      const [first,next]=root.querySelectorAll('[data-note-chapter]');
      const start=first.getBoundingClientRect().top,end=next.getBoundingClientRect().top;
      root.dispatchEvent(new WheelEvent('wheel',{deltaY:5,bubbles:true}));
      root.scrollTo({top:root.scrollTop+start-rect.top- Math.min(88,root.clientHeight*.18)+(end-start)*step/10,behavior:'instant'});
    },step);
    await new Promise(resolve=>setTimeout(resolve,285));
    const sample=await page.$eval('.sidebar-source .source-context-viewport',el=>[+el.dataset.followPage,+el.dataset.followFraction,el.scrollTop]);
    assert.equal(sample[0],1);
    assert.ok(Math.abs(sample[1]-step/10)<.01,JSON.stringify({step,sample}));
    samples.push(sample[2]);
  }
  const stride=(samples[8]-samples[0])/8;
  assert.ok(stride>0 && samples.every((y,i)=>Math.abs(y-samples[0]-(i<=8?i:16-i)*stride)<3),JSON.stringify(samples));
  console.log('Two-column PDF scroll positions',samples);
  await page.click('.reading-finished');
  await page.waitForFunction(()=>document.querySelector('.toast')?.textContent==='已完成');
  assert.deepEqual(errors,[]);assert.deepEqual(unexpected,[]);
  await writeFile(`${output}/report.json`,JSON.stringify({passed:true,checks,actualModelCalls:0},null,2));
  console.log(JSON.stringify({passed:true,checks:checks.length,actualModelCalls:0,output}));
} finally {await browser.close();}
