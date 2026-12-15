import assert from 'node:assert/strict';
import { readFile, stat } from 'node:fs/promises';
import { join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { testBrowser } from '../support/browser.mjs';
import { startTestServer } from '../support/server.mjs';
import { FileLibrary } from '../../server/file-library.mjs';
import { createDemo } from '../../src/demo.ts';
import { ensureNotebooks, selectNotebook, commitNotebook } from '../../shared/notebooks.mjs';
import { paragraph } from '../../shared/document.mjs';
import { positionsKey } from '../../shared/reading-position.mjs';

const server=await startTestServer({READING_TREE_FILE_STORAGE:'1'});
let browser;
try {
  const profile=join(server.directory,'profile');
  const store=new FileLibrary({profile,defaultDirectory:join(server.directory,'documents')});
  const original=createDemo();
  const base=selectNotebook(ensureNotebooks({...original,id:'position-qa',title:'翻页测试',kind:'text',filename:'pages.txt',
    demo:false,library:undefined,currentChapter:'intro',currentPage:1}),'adaptive');
  const doc=commitNotebook({...base,chapters:original.chapters.map(c=>({...c,status:'ready',content:{type:'doc',
    content:Array.from({length:24},(_,i)=>paragraph(c.title+' 样例第 '+(i+1)+' 段。'.repeat(24),{sourcePages:c.sourcePages}))}}))});
  await store.command({action:'import',document:doc,source:{data:Buffer.from('Synthetic text').toString('base64')}});
  await store.command({action:'learner-save',value:{background:'',foundations:[],materials:[]},step:'complete'});
  const path=store.index.entries[0].notePath;
  browser=await testBrowser();
  const page=await browser.newPage(),requests=[],errors=[];
  await page.setViewport({width:1440,height:920});
  await page.emulateMediaFeatures([{name:'prefers-reduced-motion',value:'reduce'}]);
  page.on('pageerror',e=>errors.push(e.message));
  await page.setRequestInterception(true);
  page.on('request',r=>{
    if(r.url().startsWith('http')&&!r.url().startsWith(server.base+'/'))return void r.abort();
    if(r.url().endsWith('/api/storage'))requests.push(JSON.parse(r.postData()));
    if(r.url().endsWith('/api/edit'))errors.push('Unexpected model request');
    void r.continue();
  });
  const open=async()=>{
    await page.goto(server.base,{waitUntil:'networkidle0'});
    const title='[aria-label="打开 翻页测试"]';
    await page.waitForSelector(title);await page.click(title);
    await page.waitForSelector('.tiptap[contenteditable="true"]');
    await delay(610);
  };
  const jump='[aria-label="跳转到章节"]';
  const chapter=()=>page.$eval(jump,n=>n.value);
  await open();
  const unchanged=await stat(path),bytes=await readFile(path);
  requests.length=0;
  await page.evaluate(()=>{
    const indicator=document.querySelector('.save-indicator');
    window.statusLog=[];
    new MutationObserver(()=>window.statusLog.push(indicator.innerText)).observe(indicator,{characterData:true,childList:true,subtree:true});
  });
  await page.click('[aria-label="后一章节"]');
  assert.equal(await chapter(),'attention');
  await delay(550);
  await page.click('[aria-label="前一章节"]');
  await page.select(jump,'formula');
  await page.mouse.move(870,540);
  for(let i=0;i<5;i++){await page.mouse.wheel({deltaY:90});await delay(60)}
  await delay(1350);
  assert.equal(await chapter(),'formula');
  assert.deepEqual(await page.evaluate(()=>window.statusLog),[]);
  const moves=requests.filter(r=>r.action==='reading-position');
  assert.equal(moves.length,1);
  assert.ok(!('document' in moves[0])&&JSON.stringify(moves[0]).length<1000);
  const point=JSON.parse(await readFile(join(profile,'preferences.json'),'utf8'))[positionsKey][0];
  assert.equal(point.currentChapter,'formula');
  assert.ok(point.readingAnchor.blockId);
  await page.click('[aria-label="资料库"]');
  await delay(300);
  assert.equal(requests.filter(r=>r.action==='save').length,0);
  assert.equal((await stat(path)).mtimeMs,unchanged.mtimeMs);
  assert.deepEqual(await readFile(path),bytes);
  console.log('Chapter navigation and scrolling: one bookmark, zero document saves, unchanged bytes and mtime');
  requests.length=0;
  await open();
  assert.equal(await chapter(),'formula');
  assert.equal(requests.filter(r=>r.action==='save').length,0,'Restoring a bookmark must not rewrite the notebook');
  assert.equal((await stat(path)).mtimeMs,unchanged.mtimeMs);
  requests.length=0;
  const selector='[data-note-chapter="formula"] .tiptap p';
  await page.click(selector);
  await page.keyboard.type('EditMarker');
  await page.click('[aria-label="后一章节"]');
  await delay(750);
  assert.equal(requests.filter(r=>r.action==='save').length,1);
  assert.match(await readFile(path,'utf8'),/EditMarker/);
  assert.match(await page.$eval('.save-indicator',n=>n.innerText),/已保存到本机/);
  await page.click('[aria-label="后一章节"]');
  await page.click('[aria-label="资料库"]');
  await delay(350);
  assert.equal(requests.filter(r=>r.action==='save').length,1);
  assert.deepEqual(errors,[]);
  console.log('Position restored. Edit + immediate navigation + leave: one durable edit');
} finally { await browser?.close(); await server.stop() }
