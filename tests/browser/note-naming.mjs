import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { once } from 'node:events';
import { join } from 'node:path';
import { readFile, mkdir } from 'node:fs/promises';
import { testBrowser } from '../support/browser.mjs';
import { startTestServer } from '../support/server.mjs';
import { FileLibrary } from '../../server/file-library.mjs';
import { createDemo } from '../../src/demo.ts';
import { paragraph } from '../../shared/document.mjs';
import { ensureNotebooks } from '../../shared/notebooks.mjs';
import { setNoteName } from '../../shared/note-naming.mjs';
import { validateResult } from '../../server/harness.mjs';
import { mockWorkflowReceipt } from '../support/workflow-receipt.mjs';

const calls = [], errors = [];
let chapterRunId;
const model = createServer(async (req, res) => {
  let text = ''; for await (const part of req) text += part;
  const body = JSON.parse(text), input = JSON.parse(body.messages[1].content);
  if (body.messages[0].content.includes('template-routing-v2')) {
    assert.doesNotMatch(text, /generationTrace|workspaceToken/);
    const route = { task: 'understand', material: 'course', fit: 'direct', adaptation: '', templateId: 'lecture', reason: '按知识点组织的教学资料。' };
    res.setHeader('Content-Type', 'application/json');
    return res.end(JSON.stringify({ choices: [{ finish_reason: 'stop', message: { content: JSON.stringify(route) } }] }));
  }
  calls.push(body);
  const result = { kind: 'lecture', originalTitle: input.header, title: input.header.includes('Mean') ? '均值' : '中位数' };
  res.setHeader('Content-Type', 'application/json');
  res.end(JSON.stringify({ choices: [{ finish_reason: 'stop', message: { content: JSON.stringify(result) } }] }));
});
model.listen(0, '127.0.0.1'); await once(model, 'listening');
let app, browser;
try {
  app = await startTestServer({ READING_TREE_FILE_STORAGE: '1', DEEPSEEK_API_KEY: 'test-only',
    DEEPSEEK_BASE_URL: 'http://127.0.0.1:' + model.address().port });
  const store = new FileLibrary({ profile: join(app.directory, 'profile'), defaultDirectory: join(app.directory, 'documents') });
  const paper = 'Batch Normalization: Accelerating Deep Network Training by Reducing Internal Covariate Shift';
  const paperPage = paper + '\nSergey Ioffe\nChristian Szegedy\nAbstract\nNormalization.';
  for (const [id, ready, source] of [['old', true, 'Finding the Median'], ['new', false, 'The Sample Mean'], ['off', false, 'The Range'], ['classic', true, paperPage]]) {
    const demo = createDemo(), chapter = { ...demo.chapters[0], status: ready ? 'ready' : 'empty',
      content: { type: 'doc', content: [paragraph(ready ? '把数据从小到大排好，找中间位置。' : '')] }, sourcePages: [1] };
    const document = ensureNotebooks({ ...demo, id, title: id, filename: id + '.txt', demo: false,
      kind: 'text', pages: [{number:1, text:source}], chapters: [chapter], currentChapter: chapter.id, currentPage: 1 });
    const stored = id === 'classic' ? setNoteName(document, {title:'按小批量统计量归一化输入以加速训练',subtitle:paper,originalTitle:paper,kind:'method',provider:'原文'}) : document;
    await store.command({ action: 'import', document:stored, source: { name: document.filename, data: Buffer.from(source).toString('base64') } });
  }
  await store.command({action:'learner-save',value:{background:'',foundations:[],materials:[]},step:'complete'});
  const savedFile = store.index.entries.find(e => e.id === 'old').sourcePath;
  browser = await testBrowser();
  const page = await browser.newPage();
  page.setDefaultTimeout(9000);
  await page.setViewport({width:1440,height:900});
  await page.emulateMediaFeatures([{name:'prefers-reduced-motion',value:'reduce'}]);
  page.on('pageerror',e=>errors.push(e.message));
  await page.setRequestInterception(true);
  page.on('request', request => {
    if (request.url().startsWith('http') && !request.url().startsWith(app.base + '/')) return void request.abort();
    if (request.url().endsWith('/api/edit')) {
      const input = JSON.parse(request.postData());
      if (input.action === 'select-template') return void request.continue();
      chapterRunId = input.workflow.id;
      const result = validateResult(input,{summary:'离线生成',blocks:[{type:'paragraph',text:'新生成的均值笔记。',sourcePages:[1]}]});
      return void request.respond({status:200,contentType:'application/json',body:JSON.stringify({result,workflow:mockWorkflowReceipt(input)})});
    }
    void request.continue();
  });
  const click = async text => {
    for (const button of await page.$$('dialog button')) if (await button.evaluate((b,t)=>b.textContent.trim()===t,text)) return button.click();
    throw new Error('Missing button ' + text);
  };
  const settings = async () => {
    await page.click('[aria-label="模型设置"]'); await page.waitForSelector('.settings-sections'); await click('笔记命名');
    await page.waitForSelector('.note-naming');
  };
  const close = async () => { await page.click('dialog [aria-label="关闭弹窗"]'); await page.waitForSelector('dialog',{hidden:true}); };
  await page.goto(app.base,{waitUntil:'networkidle0'});
  await page.waitForSelector('[aria-label="打开 old"]');
  assert.equal(calls.length,0);
  await page.click('[aria-label="整理 按小批量统计量归一化输入以加速训练"]');
  await page.waitForSelector('.naming-origin');
  await click('重新核对题名');
  await page.waitForFunction(()=>document.querySelector('dialog [aria-label="修改名称"]')?.value==='BatchNorm');
  await close();
  await page.reload({waitUntil:'networkidle0'});
  await page.waitForSelector('[aria-label="打开 BatchNorm"]');
  assert.ok((await page.$eval('[aria-label="打开 BatchNorm"]',el=>el.textContent)).includes('ICML 2015：'+paper));
  assert.equal(calls.length,0);
  assert.equal(await readFile(store.index.entries.find(e=>e.id==='classic').sourcePath,'utf8'),paperPage);
  await settings();
  assert.match(await page.$eval('.note-naming',el=>el.textContent),/待命名 1 份/);
  await click('对已生成笔记一键重命名');
  await page.waitForFunction(()=>document.querySelector('.note-naming')?.textContent.includes('已命名 1 份'));
  assert.equal(calls.length,1);
  assert.equal(calls[0].max_tokens,512);
  await close();
  await page.reload({waitUntil:'networkidle0'});
  await page.waitForSelector('[aria-label="打开 中位数"]');
  assert.match(await page.$eval('[aria-label="打开 中位数"]',e=>e.textContent),/Finding the Median/);
  await page.click('[aria-label="打开 new"]');
  await page.waitForFunction(()=>document.querySelector('.article-title')?.textContent==='均值');
  assert.equal(calls.length,2);
  assert.match(calls[1].messages[1].content,/新生成的均值笔记/);
  assert.doesNotMatch(JSON.stringify(calls), /generationTrace|workspaceToken/);
  const records = await store.command({ action: 'records-list', id: 'new' });
  assert.deepEqual(records.map(row => row.action).sort(), ['note-name', 'select-template']);
  assert.ok(records.every(row => row.runId === chapterRunId && row.calls === 1));
  await page.click('[aria-label="资料库"]');
  await page.waitForSelector('[aria-label="整理 中位数"]');
  await page.click('[aria-label="整理 中位数"]'); await page.waitForSelector('.naming-origin');
  await click('重新核对题名');
  await page.waitForFunction(()=>[...document.querySelectorAll('dialog button')].some(b=>b.textContent.trim()==='重新核对题名'&&!b.disabled));
  assert.equal(calls.length,3);
  assert.equal(JSON.parse(calls[2].messages[1].content).header,'Finding the Median');
  assert.match(await page.$eval('dialog',el=>el.textContent),/Finding the Median/);
  await click('恢复原名'); await page.waitForSelector('[aria-label="打开 old"]'); await close();
  await page.setViewport({ width:390,height:844 }); await settings();
  await page.click('.note-naming .startup-option input');
  await page.waitForFunction(()=>!document.querySelector('.note-naming .startup-option input').disabled);
  assert.ok(await page.$eval('dialog',d=>d.scrollWidth<=d.clientWidth+1));
  await mkdir('artifacts/browser/note-naming',{recursive:true});
  await page.screenshot({path:'artifacts/browser/note-naming/settings.png'});
  await close(); await page.reload({waitUntil:'networkidle0'}); await settings();
  assert.equal(await page.$eval('.note-naming .startup-option input', i=>i.checked),false);
  await close(); await page.setViewport({width:1440,height:900});
  await page.click('[aria-label="打开 off"]');
  await page.waitForFunction(()=>document.querySelector('.article-title')?.textContent==='off'
    && document.querySelector('[data-note-chapter]')?.textContent.includes('新生成的均值笔记。')
    && !document.querySelector('.preparation-banner'));
  assert.equal(await page.$eval('.article-title',el=>el.textContent),'off');
  await page.click('[aria-label="资料库"]'); await page.waitForSelector('[aria-label="打开 off"]');
  await settings();
  assert.match(await page.$eval('.note-naming',el=>el.textContent),/待命名 1 份/);
  assert.equal(calls.length,3);
  assert.equal(await readFile(savedFile,'utf8'),'Finding the Median');
  assert.deepEqual(errors,[]);
  console.log('PASS: completed notes only, real local HTTP, file persistence, title restore, automatic naming and mobile opt-out');
} finally { await browser?.close(); await app?.stop(); model.close(); }
