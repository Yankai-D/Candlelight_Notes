import assert from 'node:assert/strict';
import { mkdir } from 'node:fs/promises';
import { testBrowser } from '../support/browser.mjs';
import { completeOnboarding } from '../support/onboarding.mjs';
import { createDemo } from '../../src/demo.ts';
import { reconcileCollection } from '../../shared/collection.mjs';
import { treeFingerprint } from '../../shared/study-tree.mjs';

const base=process.env.PANGZHU_TEST_URL, output=process.env.PANGZHU_TEST_OUTPUT;
if(!base||!output)throw new Error('Use the isolated browser test runner.');
await mkdir(output,{recursive:true});
const documents=Array.from({length:28},(_,i)=>{
  const sample=createDemo(), id='tree-doc-'+i;
  const title=['卷积网络结构分析','Residual Connection','Transformer','Word Embeddings','生成式模型与时序分析'][i%5]+' '+i;
  return {...sample,id,title,demo:false,filename:id+'.txt',
    library:{id,label:title,group:'示例',year:'2026',order:i,...(i<20?{placement:{folder:{id:'ml',name:'机器学习'},inTree:true}}:{})}};
});
const collection=reconcileCollection(null,documents);
for(const [i,d] of documents.entries()){
  collection.items[d.id].inTree=true;
  if(i>=20)collection.items[d.id].folderId=null;
}
let start=0;
const branches=[2,4,4,2,2,1,3,2,2,1,1,1,1,2].map((n,i)=>{
  const entries=documents.slice(start,start+=n);
  return {label:['序列建模与注意力机制','训练优化与正则化方法','扩散模型','多模态表示与学习'][i%4]+(i+1),
    description:'',documentIds:entries.map(d=>d.id)};
});
collection.tree={version:'study-tree-v1',model:'fixture',generatedAt:Date.now(),fingerprint:treeFingerprint(documents,collection),
  branches,documents:documents.map(d=>({documentId:d.id,description:'',concepts:[]}))};
const browser=await testBrowser();
try {
  const page=await browser.newPage(), errors=[];
  page.on('pageerror',e=>errors.push(e.message));
  await page.setRequestInterception(true);
  page.on('request',r=>{
    const url=r.url(),json=value=>r.respond({status:200,contentType:'application/json',body:JSON.stringify(value)});
    if(url===base+'/seed')return void r.respond({status:200,contentType:'text/html',body:'<!doctype html>'});
    if(url.endsWith('/api/library'))return void json({documents});
    if(url.endsWith('/api/config'))return void json({configured:false,token:'fixture',model:'fixture'});
    if(url.includes('/api/')||!url.startsWith(base+'/'))return void r.abort();
    void r.continue();
  });
  await page.goto(base+'/seed');
  await page.evaluate(async collection=>{
    const db=await new Promise(resolve=>{
      const req=indexedDB.open('reading-tree',1);
      req.onupgradeneeded=()=>{req.result.createObjectStore('documents',{keyPath:'id'});req.result.createObjectStore('files');req.result.createObjectStore('preferences')};
      req.onsuccess=()=>resolve(req.result);
    });
    await new Promise(resolve=>{const tx=db.transaction('preferences','readwrite');tx.objectStore('preferences').put(collection,'collection');tx.oncomplete=resolve});
    db.close();
  },collection);
  await page.setViewport({width:1536,height:864});
  await page.goto(base+'/');await completeOnboarding(page);
  await page.click('[aria-label="学习树"]');
  await page.waitForSelector('.garden-leaf');
  await page.emulateMediaFeatures([{name:'prefers-reduced-motion',value:'reduce'}]);
  for(const [width,height] of [[1536,864],[987,640],[1280,720],[390,844],[987,490],[1440,960]]){
    await page.setViewport({width,height});
    await page.evaluate(theme=>{document.documentElement.dataset.theme=theme},width===987||width===1536?'dark':'sage');
    await page.evaluate(async()=>{await document.fonts.ready;for(let i=0;i<5;i++)await new Promise(requestAnimationFrame)});
    const info=await page.evaluate(()=>{
      const crown=document.querySelector('.garden-crown'), box=crown.getBoundingClientRect();
      const controls=[...document.querySelectorAll('.garden-domain,.garden-root-anchor')];
      const leaves=[...document.querySelectorAll('.garden-leaf,.garden-topic')].map(el=>el.getBoundingClientRect());
      return {density:document.querySelector('.garden-canvas').dataset.density,width:box.width,height:box.height,
        scroll:crown.scrollHeight-crown.clientHeight,leaves:leaves.length,
        folders:controls.map(el=>el.innerText.split('\n')[0]),
        rootsVisible:controls.every(el=>{const r=el.getBoundingClientRect();return r.top>=box.bottom-1&&r.bottom<=innerHeight&&el.contains(document.elementFromPoint(r.x+r.width/2,r.y+r.height/2))}),
        outside:leaves.filter(r=>r.left<box.left||r.right>box.right||r.top<box.top||r.bottom>box.bottom+1).length,
        overlaps:leaves.filter((a,i)=>leaves.slice(i+1).some(b=>a.left<b.right-1&&b.left<a.right-1&&a.top<b.bottom-1&&b.top<a.bottom-1)).length};
    });
    console.log(width,height,info);
    await page.screenshot({path:output+'/tree-'+width+'x'+height+'.png'});
    assert.equal(info.folders.length,3);
    assert.equal(info.leaves,42);
    assert.ok(info.rootsVisible);
    assert.equal(info.overlaps,0);
    if(height===490){
      assert.ok(info.scroll>0);
      const scroll=await page.evaluate(()=>{
        const crown=document.querySelector('.garden-crown'), folder=document.querySelector('.garden-domain');
        const y=folder.getBoundingClientRect().y;
        crown.scrollTop=crown.scrollHeight;
        const rect=folder.getBoundingClientRect();
        return [crown.scrollTop>0,rect.y===y,folder.contains(document.elementFromPoint(rect.x+10,rect.y+10))];
      });
      assert.deepEqual(scroll,[true,true,true]);
    }else{assert.equal(info.scroll,0);assert.equal(info.outside,0)}
    for(const folder of await page.$$('.garden-domain')){
      await folder.click();await page.waitForSelector('.garden-inspector');
      await page.keyboard.press('Escape');await page.waitForSelector('.garden-inspector',{hidden:true});
    }
  }
  assert.deepEqual(errors,[]);
}finally{await browser.close()}
