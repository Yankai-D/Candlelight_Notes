import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {once} from 'node:events';
import {join} from 'node:path';
import {testBrowser} from '../support/browser.mjs';
import {startTestServer} from '../support/server.mjs';
import {FileLibrary} from '../../server/file-library.mjs';
import {ensureNotebooks,commitNotebook} from '../../shared/notebooks.mjs';
import {paragraph} from '../../shared/document.mjs';
import {createDemo} from '../../src/demo.ts';

const errors=[], calls=[];
let resume;
const wait = new Promise(resolve=>{resume=resolve});
const provider=createServer(async(req,res)=>{
  for await(const chunk of req) void chunk;
  await wait;
  const result={summary:'解释选中的实验',title:'**指标的含义**',sourcePages:[6],
    paragraphs:['**结论：**这里比较的是**误差（MAE）**和`基线`。','- 第五章给出了条件\n- 第六章检验这些条件']};
  res.setHeader('Content-Type','application/json');
  res.end(JSON.stringify({choices:[{finish_reason:'stop',message:{content:JSON.stringify(result)}}]}));
});
provider.listen(0,'127.0.0.1');await once(provider,'listening');
let app,browser,page;
try{
  app=await startTestServer({READING_TREE_FILE_STORAGE:'1',DEEPSEEK_API_KEY:'test-only',DEEPSEEK_BASE_URL:'http://127.0.0.1:'+provider.address().port});
  const store=new FileLibrary({profile:join(app.directory,'profile'),defaultDirectory:join(app.directory,'documents')});
  const pages=Array.from({length:6},(_,i)=>({number:i+1,text:'Chapter '+(i+1)+' source. Compare the evaluation error to the baseline.'}));
  const blank=ensureNotebooks({...createDemo(),id:'anchor',title:'选区测试',filename:'selection.txt',kind:'text',demo:false,
    currentChapter:'c1',currentPage:1,pages,chapters:pages.map(p=>({id:'c'+p.number,title:p.number+'. Section',sourcePages:[p.number],status:'empty',content:{type:'doc',content:[]}}))});
  const document=commitNotebook({...blank,chapters:blank.chapters.map((c,i)=>({...c,status:'ready',content:{type:'doc',content:[
    paragraph('第'+(i+1)+'章开头。'),paragraph(i===5?'实验结果差距很小。':'比较的条件。'),paragraph('原来的下一段。'),
    ...Array.from({length:12},(_,n)=>paragraph('对照条件 '+n+'。'))]}}))});
  await store.command({action:'import',document,source:{name:document.filename,data:Buffer.from(pages.map(p=>p.text).join('\n')).toString('base64')}});
  await store.command({action:'learner-save',value:{background:'',foundations:[],materials:[]},step:'complete'});
  browser=await testBrowser();page=await browser.newPage();page.setDefaultTimeout(12000);
  page.on('pageerror',e=>errors.push(e.message));
  await page.setViewport({width:1440,height:900});
  await page.setRequestInterception(true);
  page.on('request',req=>{
    if(req.url().startsWith('http')&&!req.url().startsWith(app.base+'/'))return void req.abort();
    if(req.url().endsWith('/api/edit'))calls.push(JSON.parse(req.postData()));
    void req.continue();
  });
  await page.goto(app.base,{waitUntil:'networkidle0'});
  const open='[aria-label="打开 选区测试"]', sixth='[data-note-chapter="c6"] .note-prose',fifth='[data-note-chapter="c5"] .note-prose';
  await page.waitForSelector(open);await page.click(open);await page.waitForSelector(sixth+' p:nth-child(2)');
  const select=async selector=>page.$eval(selector,el=>{
    el.scrollIntoView({block:'center',behavior:'instant'});
    el.closest('.note-prose').focus({preventScroll:true});
    const range=document.createRange();range.selectNodeContents(el);
    const sel=window.getSelection();sel.removeAllRanges();sel.addRange(range);
    document.dispatchEvent(new Event('selectionchange'));
  });
  await select(sixth+' p:nth-child(2)');
  await page.waitForSelector('.selection-bar');
  await page.type('[aria-label="向 AI 提出编辑诉求"]','请结合第五章的讨论解释。');
  // The viewport changes chapter twice. Neither event changes the insertion point.
  await page.$eval(fifth+' p:nth-child(5)',p=>{
    const root=document.querySelector('.article-scroll');
    root.dispatchEvent(new WheelEvent('wheel',{deltaY:-120,bubbles:true}));
    root.scrollTo({top:root.scrollTop+p.getBoundingClientRect().top-root.getBoundingClientRect().top-36,behavior:'instant'});
    root.dispatchEvent(new Event('scroll'));
  });
  await page.waitForFunction(()=>document.querySelector('.breadcrumb-current')?.textContent.includes('5. Section'));
  assert.match(await page.$eval('.selection-bar',el=>el.innerText),/实验结果/);
  await page.click('[aria-label="发送 AI 编辑请求"]');
  await page.waitForSelector('[aria-label="取消生成"]');
  await page.click('.generation-progress summary');
  assert.equal(await page.$('.progress-dismiss'),null);
  await select(fifth+' p:nth-child(2)');
  resume();
  await page.waitForSelector('.suggestion-note-prose strong');
  assert.equal(calls.length,1);
  assert.equal(calls[0].chapterId,'c6');
  assert.equal(calls[0].anchorId,document.chapters[5].content.content[1].attrs.id);
  assert.match(calls[0].selection,/实验结果/);
  assert.deepEqual(await page.$$eval('.suggestion-note-prose strong',els=>els.map(e=>e.textContent)),['结论：','误差（MAE）']);
  await page.click('.progress-dismiss');
  assert.equal(await page.$('.generation-progress'),null);
  await page.click('.suggestion-footer .primary');
  const verify=async()=>{
    await page.waitForSelector(sixth+' .paper-note-body strong');
    assert.equal(await page.$(fifth+' .paper-note'),null);
    assert.deepEqual(await page.$eval(sixth+' .paper-note',el=>[
      el.closest('.note-prose > *').previousElementSibling.textContent,el.closest('.note-prose > *').nextElementSibling.textContent,el.querySelector('input').value,
      el.querySelectorAll('strong').length,el.querySelectorAll('li').length,el.querySelector('code')?.textContent]),
      ['实验结果差距很小。','原来的下一段。','指标的含义',2,2,'基线']);
  };
  await verify();
  await page.click('[aria-label="调用记录"]');
  await page.waitForFunction(()=>document.querySelector('dialog .record-row')?.innerText.includes('6. Section'));
  await page.click('[aria-label="关闭弹窗"]');
  await page.click('[aria-label="资料库"]');await page.waitForSelector(open);
  await page.evaluate(async()=>{
    const {token,workspaceToken}=await (await fetch('/api/config')).json();
    const command=async body=>{
      const response=await fetch('/api/storage',{method:'POST',headers:{'Content-Type':'application/json','X-Reading-Tree-Token':token},
        body:JSON.stringify({...body,workspaceToken})});
      if(!response.ok)throw Error('Storage operation failed: '+body.action);
      return response.json();
    };
    const {directory}=await command({action:'status'});
    await command({action:'retire',id:'anchor',mode:'record'});
    const scan=await command({action:'scan',directory});
    const match=scan.items.find(item=>item.id==='anchor' && item.ignored);
    if(!match)throw Error('Expected previously removed notebook');
    await command({action:'attach',scanId:scan.id,keys:[match.key]});
  });
  await page.reload({waitUntil:'networkidle0'});await page.waitForSelector(open);await page.click(open);
  await verify();
  assert.equal(await page.$('.generation-progress'),null);
  assert.deepEqual(errors,[]);
  console.log('PASS: selection survives scrolling, a delayed reply and a different cursor, rich slip and records survive reload');
} catch(e){
  console.error(errors,calls.map(c=>[c.action,c.chapterId,c.selection]),await page?.evaluate(()=>[document.querySelector('.breadcrumb-current')?.textContent,document.querySelector('.article-scroll')?.scrollTop,document.body.innerText.slice(-440)]).catch(()=>''));throw e;
} finally {resume();await browser?.close();await app?.stop();provider.close();}
