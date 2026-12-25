import assert from 'node:assert/strict';
import { mkdir } from 'node:fs/promises';
import { testBrowser } from '../support/browser.mjs';
import { completeOnboarding } from '../support/onboarding.mjs';
import { fixtureAtlas } from '../fixtures/knowledge-atlas.mjs';
import { noteBlocks } from '../../shared/note-format.mjs';
const base=process.env.PANGZHU_TEST_URL,output=process.env.PANGZHU_TEST_OUTPUT;
if(!base||!output)throw new Error('Use an isolated browser test server');
await mkdir(output,{recursive:true});const browser=await testBrowser();
let job=fixtureAtlas(),exists=false,configured=true,failSave=false;const requests=[],errors=[],unexpected=[];
let transientSave=true;
try{
  const page=await browser.newPage();await page.setViewport({width:1440,height:1000});page.on('pageerror',e=>errors.push(e.message));
  page.on('dialog',dialog=>void dialog.accept());
  await page.emulateMediaFeatures([{name:'prefers-reduced-motion',value:'reduce'}]);
  await page.setRequestInterception(true);
  page.on('request',req=>{const url=req.url(),send=v=>void req.respond({status:200,contentType:'application/json',body:JSON.stringify(v)});
    if(url.startsWith('https://fonts.googleapis.com/'))return void req.respond({status:200,contentType:'text/css',body:''});
    if(url.endsWith('/api/config'))return send({configured,model:'offline fixture',token:'fixture',baseUrl:'https://example.test'});
    if(url.endsWith('/api/library'))return send({documents:[]});
    if(url.endsWith('/api/edit')){const r=JSON.parse(req.postData());requests.push(r);if(r.action!=='knowledge-atlas'){unexpected.push(r);return void req.abort()}
      if(r.command==='list')return send({result:{atlases:exists?[{...job,title:job.plan.title}]:[]}});
      if(r.command==='create'){exists=true;return send({result:{atlas:job}})}
      if(r.command==='get'||r.command==='resume'||r.command==='pause')return send({result:{atlas:job}});
      if(r.command==='rebuild'){job={...job,id:'20000000-0000-4000-8000-000000000003',edition:2,revision:2};return send({result:{atlas:job}})}
      if(r.command==='delete'){exists=false;return send({result:{deletedId:r.id}})}
      if(r.command==='export')return send({result:{artifact:job}});
      if(r.command==='note-save'&&transientSave){
        transientSave=false;
        return void req.respond({status:503,contentType:'application/json',body:JSON.stringify({error:'临时中断'})});
      }
      if(r.command==='note-save'){if(failSave)return void req.respond({status:400,contentType:'application/json',body:JSON.stringify({error:'保存失败测试'})});job.notes||={};assert.equal(r.revision,job.notes[r.key]?.revision||0);job.notes[r.key]={revision:r.revision+1,content:r.content};job.revision++;return send({result:{note:job.notes[r.key],atlasRevision:job.revision}})}
      if(r.command==='note-edit'){const paragraphs=r.mode==='rewrite'?['任务相关性']:['这是对所选概念的简短回答。公式 \\(s=q^Td\\) 只表示向量的比较。'];return send({result:{proposal:{...r,title:'一个简短解释',paragraphs,content:{type:'doc',content:paragraphs.flatMap(p=>noteBlocks(p))}}}})}
    }
    if(!url.startsWith(base+'/')||url.includes('/api/')){unexpected.push(url);return void req.abort()}
    void req.continue();
  });
  const click=async text=>{for(const el of await page.$$('button'))if((await el.evaluate(e=>e.textContent.trim()))===text){await el.click();return}throw new Error('Missing '+text)};
  await page.goto(base,{waitUntil:'networkidle0'});await completeOnboarding(page);await page.click('button[aria-label="学习树"]');await click('知识体系');await page.waitForSelector('.atlas-empty');
  await click('建立知识体系');await page.type('[aria-label="知识体系目标"]','理解检索中的表示与评价');await click('开始整理');await page.waitForSelector('.atlas-reading .note-prose');
  assert.ok(await page.$eval('.atlas-reading',e=>e.textContent.includes('三者连接起来')));
  assert.equal((await page.$$('.atlas-leaves button')).length,3,'every knowledge leaf is directly reachable');
  const modelCommands=()=>requests.filter(r=>['create','rebuild','resume'].includes(r.command)).length;
  const before=modelCommands();await click('相似度与相关性');
  await page.waitForSelector('[data-note-key="topic/T1"] .note-prose');assert.ok(await page.$eval('.atlas-reading .note-prose',e=>e.textContent.includes('相似度衡量')));
  const width=await page.$eval('.atlas-reading',e=>e.clientWidth);await page.click('[aria-label="折叠资料夹"]');assert.ok(await page.$eval('.atlas-reading',e=>e.clientWidth)>width);assert.equal(await page.$eval('.collection-sidebar',e=>getComputedStyle(e).visibility),'hidden');await page.click('[aria-label="展开资料夹"]');
  const editor='[data-note-key="topic/T1"] .note-prose';
  await page.click(editor);await page.keyboard.press('End');await page.keyboard.type(' 手动补充。');await page.keyboard.press('Enter');await page.keyboard.type('原来的下一段。');await page.waitForFunction(()=>document.querySelector('[data-note-key="topic/T1"] [role="status"]')?.textContent==='已保存');
  assert.ok(JSON.stringify(job.notes['topic/T1']).includes('手动补充'));
  const initialWrites=requests.filter(r=>r.command==='note-save');
  assert.equal(initialWrites.length,2);
  assert.deepEqual(initialWrites[1],initialWrites[0],'Retry must preserve both the payload and mutation ID');
  const selectText=async()=>{await page.$eval(editor,e=>{e.focus();const n=e.querySelector('p').firstChild;const r=document.createRange();r.setStart(n,0);r.setEnd(n,3);const s=getSelection();s.removeAllRanges();s.addRange(r);document.dispatchEvent(new Event('selectionchange'))});await page.waitForFunction(()=>document.querySelector('.ai-selection-highlight'))};
  await selectText();await page.click('[data-note-key="topic/T1"] .atlas-note-tools button');await page.type('[aria-label="知识笔记要求"]','解释选中概念');assert.ok(await page.$('.ai-selection-highlight'));await click('发送请求');await page.waitForSelector('.atlas-note-preview .math-inline');assert.equal((await page.$$(editor+' .paper-note')).length,0);
  await page.click(editor+' > p:last-of-type');
  await click('贴入小纸条');await page.waitForSelector(editor+' .paper-note .math-inline');
  assert.ok(await page.$eval(editor,e=>e.firstElementChild.nextElementSibling.querySelector('.paper-note') &&
    e.firstElementChild.nextElementSibling.nextElementSibling.textContent.includes('原来的下一段')));
  await page.waitForFunction(()=>document.querySelector('[data-note-key="topic/T1"] [role="status"]')?.textContent==='已保存');assert.ok(JSON.stringify(job.notes['topic/T1']).includes('explanation'));
  await selectText();await page.click('[data-note-key="topic/T1"] .atlas-note-tools button');await page.select('[aria-label="知识笔记操作"]','rewrite');await page.type('[aria-label="知识笔记要求"]','只替换这几个字');await click('发送请求');await page.waitForSelector('.atlas-note-preview');await click('写入正文');await page.waitForFunction(()=>document.querySelector('[data-note-key="topic/T1"] .note-prose')?.textContent.includes('任务相关性'));await page.waitForFunction(()=>document.querySelector('[data-note-key="topic/T1"] [role="status"]')?.textContent==='已保存');
  assert.equal((await page.$$(editor+' .paper-note')).length,1);await page.screenshot({path:output+'/collaborative-note.png'});
  await click('固定评价条件');await click('相似度与相关性');await page.waitForSelector(editor+' .paper-note');assert.ok(await page.$eval(editor,e=>e.textContent.includes('手动补充')));
  failSave=true;await page.click(editor+' p');await page.keyboard.press('End');await page.keyboard.type(' 断线草稿。');await page.waitForSelector('.atlas-note-error');assert.ok(await page.evaluate(()=>Object.keys(localStorage).some(k=>k.startsWith('candlelight.atlas-draft.'))));
  const failedWrites=requests.filter(r=>r.command==='note-save').length;
  await click('固定评价条件');await page.waitForSelector('[data-note-key="topic/T3"]');
  await click('相似度与相关性');await page.waitForSelector('.atlas-draft');
  assert.equal(requests.filter(r=>r.command==='note-save').length,failedWrites,'Navigation must not replay a failed mutation');
  await page.reload({waitUntil:'networkidle0'});await page.click('button[aria-label="学习树"]');await click('知识体系');await page.waitForSelector('.atlas-saved-open');await page.click('.atlas-saved-open');await page.waitForSelector('.atlas-leaves button');await click('相似度与相关性');await page.waitForSelector('.atlas-draft');failSave=false;await click('恢复草稿');await page.waitForFunction(()=>document.querySelector('[data-note-key="topic/T1"] [role="status"]')?.textContent==='已保存');assert.ok(await page.$eval(editor,e=>e.textContent.includes('断线草稿')));
  assert.equal(await page.$eval('.atlas-details details',e=>e.open),false);await page.click('.atlas-details summary');await page.waitForSelector('.atlas-details .math-inline');
  assert.ok(await page.$eval('.atlas-details',e=>e.textContent.includes('不能脱离表示方法')));
  const count=requests.length;await page.click('.atlas-evidence summary');assert.ok(await page.$eval('.atlas-evidence',e=>e.textContent.includes('没有可展示的来源')));assert.equal(requests.length,count);
  for(const size of [{width:1440,height:1000},{width:1280,height:720},{width:390,height:844}]){
    await page.setViewport(size);assert.equal(await page.$eval('.knowledge-atlas',e=>e.scrollWidth>e.clientWidth||e.scrollHeight>e.clientHeight),false);
    assert.equal(await page.$eval('.atlas-reading',e=>e.scrollWidth>e.clientWidth),false);await page.$eval('.atlas-reading',e=>{e.scrollTop=0});await page.screenshot({path:output+`/reading-${size.width}.png`});
  }
  await page.click('.atlas-mobile-map');await page.waitForSelector('.atlas-map.open');await click('固定评价条件');assert.equal(await page.$eval('.atlas-map',e=>e.classList.contains('open')),false);
  assert.ok(await page.$eval('.atlas-reading',e=>e.textContent.includes('固定查询及相关性判断')));await page.screenshot({path:output+'/mobile-topic.png'});
  await page.setViewport({width:1440,height:1000});await page.type('[aria-label="搜索知识问题"]','另一种根本不存在的概念');assert.equal((await page.$$('.atlas-leaves button')).length,0);await page.click('[aria-label="清除搜索"]');assert.equal((await page.$$('.atlas-leaves button')).length,3);
  await page.click('.atlas-relation-links button');await page.waitForSelector(editor);assert.ok(await page.$eval('.atlas-reading',e=>e.textContent.includes('任务相关性衡量')));assert.equal(modelCommands(),before);
  await click('已保存的方向');await page.waitForSelector('.atlas-saved-open');await page.click('.atlas-saved-open');await page.waitForSelector('.atlas-reading');assert.equal(modelCommands(),before);
  await click('重新整理');await page.type('[aria-label="知识体系调整要求"]','更精炼地比较方法');await click('生成新版本');await page.waitForFunction(()=>document.querySelector('.atlas-article-top small')?.textContent==='第 2 版');
  assert.equal(requests.find(r=>r.command==='rebuild').feedback,'更精炼地比较方法');
  configured=false;await page.reload({waitUntil:'networkidle0'});await page.click('button[aria-label="学习树"]');await click('知识体系');await page.waitForSelector('.atlas-saved-open');await page.click('.atlas-saved-open');await page.waitForSelector('.atlas-reading');
  await page.click('[aria-label="删除当前知识体系"]');await click('确认删除');await page.waitForSelector('.atlas-empty');
  assert.deepEqual(errors,[]);assert.deepEqual(unexpected,[]);console.log(JSON.stringify({passed:true,mockedRequests:requests.length,actualModelCalls:0,screenshots:output}));
}catch(error){const page=(await browser.pages()).at(-1);if(page){await page.screenshot({path:output+'/failure.png'}).catch(()=>{});console.error((await page.$eval('body',e=>e.innerText)).slice(-1200))}throw error}
finally{await browser.close()}
