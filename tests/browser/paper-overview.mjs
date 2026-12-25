import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { once } from 'node:events';
import { join } from 'node:path';
import { testBrowser } from '../support/browser.mjs';
import { startTestServer } from '../support/server.mjs';
import { mockWorkflowReceipt } from '../support/workflow-receipt.mjs';
import { FileLibrary } from '../../server/file-library.mjs';
import { createDemo } from '../../src/demo.ts';
import { ensureNotebooks } from '../../shared/notebooks.mjs';
import { validateResult } from '../../server/harness.mjs';

const title = 'Do We Need Adam? Surprisingly Strong and Sparse Reinforcement Learning with SGD in LLMs';
const calls = [], errors = [], chapters = ['Abstract','Method','Results'];
const notes = ['论文的标题直接抛出两个判断。','先固定对照的条件。','结论有适用范围。'];
let overviewCalls = 0, runId;
const model = createServer(async (req,res) => {
  let text = ''; for await (const part of req) text += part;
  const body = JSON.parse(text), system = body.messages[0].content;
  let result;
  if (system.includes('template-routing-v2')) result = {task:'understand', material:'argument',fit:'direct',adaptation:'',templateId:'narrative',reason:'论文论证'};
  else if (system.includes('paper-overview-v3')) {
    overviewCalls++;
    calls.push({ stage: 'overview', input: JSON.parse(body.messages[1].content) });
    result = overviewCalls === 2 || overviewCalls === 3 ? {} : {title, paragraphs:[
      {text:'训练目标变了，优化器的选择是否也要改变？',refs:[0]},
      {text:'固定对照条件，才能判断结论的适用范围。',refs:[2,1]},
    ]};
  } else result = { kind:'research', originalTitle:title, title:'比较优化器', descriptor:'比较优化器' };
  res.setHeader('Content-Type','application/json');
  res.end(JSON.stringify({ choices:[{finish_reason:'stop',message:{content:JSON.stringify(result)}}] }));
});
model.listen(0,'127.0.0.1'); await once(model,'listening');
let app, browser;
try {
  app = await startTestServer({READING_TREE_FILE_STORAGE:'1',DEEPSEEK_API_KEY:'test-only',
    DEEPSEEK_BASE_URL:'http://127.0.0.1:'+model.address().port});
  const store = new FileLibrary({ profile: join(app.directory,'profile'), defaultDirectory:join(app.directory,'documents') });
  const pages = [title+'\nAuthor Name\nAbstract\nTwo claims.','Method\nControlled.','Results\nLimited.'].map((text,i)=>({number:i+1,text}));
  for (const id of ['overview','fallback']) {
    const document = ensureNotebooks({...createDemo(), id, demo:false, kind:'text', title:id, filename:'fixture.txt', subtitle:'ICML 2026 Spotlight：'+title+' · 来源：https://arxiv.org/pdf/2602.07729v1.pdf', pages,
      currentPage:1, currentChapter:'part0', chapters:chapters.map((title,i)=>({title,id:'part'+i,status:'empty',sourcePages:[i+1],content:{type:'doc',content:[]}}))});
    await store.command({action:'import',document,source:{name:document.filename,data:Buffer.from(pages.map(p=>p.text).join('\n')).toString('base64')}});
  }
  await store.command({action:'learner-save',value:{background:'',foundations:[],materials:[]},step:'complete'});
  browser = await testBrowser();
  const page=await browser.newPage();
  page.setDefaultTimeout(9000);
  page.on('pageerror',e=>errors.push(e.message));
  await page.setViewport({width:1440,height:900});
  await page.evaluateOnNewDocument(()=>Object.defineProperty(navigator,'clipboard',{value:{writeText:async text=>{window.copied=text;}}}));
  await page.setRequestInterception(true);
  page.on('request',request=>{
    if (request.url().startsWith('http') && !request.url().startsWith(app.base+'/')) return void request.abort();
    if (request.url().endsWith('/api/edit')) {
      const input = JSON.parse(request.postData());
      if (input.action === 'select-template') return void request.continue();
      const i=Number(input.chapterId.slice(4));
      runId=input.workflow.id;
      calls.push({stage:chapters[i]});
      const result = validateResult(input,{summary:'离线生成',blocks:[{type:'paragraph',text:notes[i],sourcePages:[i+1]}]});
      return void request.respond({status:200,contentType:'application/json',body:JSON.stringify({result,workflow:mockWorkflowReceipt(input)})});
    }
    void request.continue();
  });
  const open = async id=>{
    await page.waitForSelector('[aria-label="打开 '+id+'"]');
    await page.click('[aria-label="打开 '+id+'"]');
  };
  const waitForAction = async text=>{
    try { await page.waitForFunction(t=>document.querySelector('.overview-action')?.textContent===t,{},text); }
    catch (error) { console.error(errors,calls.map(c=>c.stage),await page.evaluate(()=>document.body.innerText.slice(-520))); throw error; }
  };
  await page.goto(app.base,{waitUntil:'networkidle0'});
  await open('overview');
  await waitForAction('复制速览');
  assert.deepEqual(calls.map(v=>v.stage),[...chapters,'overview']);
  assert.deepEqual(calls[3].input.evidence.map(row=>row.text),notes);
  await page.click('.overview-action');
  assert.equal(await page.evaluate(()=>window.copied),'ICML 2026 Spotlight：'+title+'\n\n训练目标变了，优化器的选择是否也要改变？\n\n固定对照条件，才能判断结论的适用范围。\n\nhttps://arxiv.org/abs/2602.07729');
  await page.waitForSelector('.preparation-banner',{hidden:true});
  const records=await store.command({action:'records-list',id:'overview'});
  assert.ok(records.some(r=>r.action==='paper-overview' && r.runId===runId && r.calls===1));
  await page.reload({waitUntil:'networkidle0'});
  await open('overview');
  await waitForAction('复制速览');
  await page.evaluate(()=>{
    navigator.clipboard.writeText=async()=>{ throw new Error('permission denied'); };
    document.execCommand=command=>{
      if (command !== 'copy') return false;
      window.copied=document.activeElement.value;
      return true;
    };
  });
  await page.click('.overview-action');
  await page.waitForFunction(()=>window.copied?.startsWith('ICML 2026 Spotlight：Do We Need Adam?'));
  assert.equal(overviewCalls,1);
  await page.click('[aria-label="资料库"]');
  await open('fallback');
  await waitForAction('生成速览');
  assert.equal(overviewCalls,3);
  assert.doesNotMatch(await page.evaluate(()=>document.body.innerText),/可在摘要处单独生成速览/);
  assert.match(await page.$eval('[data-note-chapter="part0"]',el=>el.textContent),/论文的标题直接抛出两个判断/);
  await page.click('.overview-action');
  await waitForAction('复制速览');
  assert.equal(overviewCalls,4);
  assert.equal(calls.filter(v=>v.stage==='Abstract').length,2);
  assert.deepEqual(errors,[]);
  console.log('PASS: first draft, after-last-chapter overview, log, copy, reload and independent recovery');
} finally { await browser?.close(); await app?.stop(); model.close(); }
