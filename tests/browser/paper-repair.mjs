import assert from 'node:assert/strict';
import { join } from 'node:path';
import { PDFDocument } from 'pdf-lib';
import { testBrowser } from '../support/browser.mjs';
import { startTestServer } from '../support/server.mjs';
import { mockWorkflowReceipt } from '../support/workflow-receipt.mjs';
import { FileLibrary } from '../../server/file-library.mjs';
import { validateResult } from '../../server/harness.mjs';
import { templateSettings } from '../../shared/learning-templates.mjs';
import { legacy } from '../fixtures/merged-paper.mjs';

const doc = legacy(), calls = [], errors = [];
const settings=templateSettings('adaptive');
doc.activeNotebookId='adaptive';
doc.preparation={...doc.preparation,settings};
doc.notebooks={adaptive:{...doc.notebooks.translation,id:'adaptive',label:'适应学习',settings,preparation:doc.preparation}};
const pdf = await PDFDocument.create();
for (const page of doc.pages) pdf.addPage().drawText(page.text,{size:10,x:30,y:800});
const app = await startTestServer({READING_TREE_FILE_STORAGE:'1',DEEPSEEK_API_KEY:'test-only',DEEPSEEK_BASE_URL:'http://127.0.0.1:1'});
let browser;
try {
  const store = new FileLibrary({profile:join(app.directory,'profile'),defaultDirectory:join(app.directory,'documents')});
  await store.command({action:'import',document:doc,source:{name:doc.filename,data:Buffer.from(await pdf.save()).toString('base64')}});
  await store.command({action:'learner-save',value:{background:'',foundations:[],materials:[]},step:'complete'});
  browser=await testBrowser();
  const page=await browser.newPage();
  page.setDefaultTimeout(12000);
  await page.setViewport({width:1440,height:900});
  page.on('pageerror',e=>errors.push(e.message));
  await page.setRequestInterception(true);
  page.on('request',req=>{
    if(req.url().startsWith('http') && !req.url().startsWith(app.base+'/')) return void req.abort();
    if(req.url().endsWith('/api/edit')) {
      const input=JSON.parse(req.postData());
      const c=input.document.chapters.find(ch=>ch.id===input.chapterId);
      calls.push(parseInt(c.title));
      const result=validateResult(input,{summary:'修复测试',blocks:[{type:'paragraph',text:'Repaired '+c.title,sourcePages:[c.sourcePages[0]]}]});
      return void req.respond({status:200,contentType:'application/json',body:JSON.stringify({result,workflow:mockWorkflowReceipt(input)})});
    }
    void req.continue();
  });
  try {
    await page.goto(app.base,{waitUntil:'networkidle0'});
    const open='[aria-label="打开 Example"]';
    await page.waitForSelector(open);
    await page.click(open);
    await page.waitForSelector('.preparation-banner button');
    assert.match(await page.$eval('.preparation-banner',b=>b.innerText),/3、4、7/);
    assert.deepEqual(calls,[]);
    await page.click('.preparation-banner button');
    await page.waitForFunction(()=>document.body.innerText.includes('Repaired 7.')&&!document.querySelector('.preparation-banner'));
    assert.deepEqual(calls,[2,3,4,6,7]);
    await page.click('[aria-label="资料库"]');
    await page.waitForSelector('.collection-document time');
    const time=await page.$eval('.collection-document time',el=>el.dateTime);
    assert.ok(Date.parse(time)>0);
    await page.reload({waitUntil:'networkidle0'});
    await page.waitForSelector(open);
    assert.equal(await page.$eval('.collection-document time',el=>el.dateTime),time);
    await page.click(open);
    await page.waitForFunction(()=>document.body.innerText.includes('Repaired 4.'));
    assert.equal(await page.$('.preparation-banner'),null);
    assert.deepEqual(errors,[]);
    assert.deepEqual(calls,[2,3,4,6,7]);
  } catch(e) {console.error(errors,calls,await page.evaluate(()=>document.body.innerText.slice(0,830)));throw e;}
  console.log('PASS: repair only affected sections, display completion time and reload');
} finally {await browser?.close(); await app.stop();}
