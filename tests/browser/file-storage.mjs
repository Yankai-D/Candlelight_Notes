import assert from 'node:assert/strict';
import { mkdir, readFile, writeFile, unlink } from 'node:fs/promises';
import { join } from 'node:path';
import { testBrowser } from '../support/browser.mjs';
import { startTestServer } from '../support/server.mjs';
import { createDemo } from '../../src/demo.ts';
import { FileLibrary } from '../../server/file-library.mjs';
import { docxFixture, pptxFixture, htmlFixture } from '../support/office-fixtures.mjs';

const output = process.env.PANGZHU_TEST_OUTPUT;
if (!output) throw new Error('Set a test evidence directory.');
await mkdir(output, { recursive: true });
const server = await startTestServer({ READING_TREE_FILE_STORAGE: '1' });
const browser = await testBrowser(); const errors = [], modelCalls = [];
try {
  const page = await browser.newPage(); await page.setViewport({ width: 1440, height: 960 });
  page.on('pageerror', error => errors.push(error.message));
  await page.setRequestInterception(true);
  let delayDirectory = false;
  page.on('request', request => {
    const url = new URL(request.url());
    if (url.origin !== server.base) return request.abort();
    if (['/api/edit', '/api/test'].includes(url.pathname)) { modelCalls.push(url.pathname); return request.abort(); }
    if (delayDirectory && url.pathname === '/api/storage' && JSON.parse(request.postData() || '{}').action === 'status') {
      delayDirectory = false;
      return;
    }
    return request.continue();
  });
  await page.goto(server.base + '/api/config');
  const old = { ...createDemo(), id: 'legacy-storage-test', title: '旧资料迁移验收', demo: false, kind: 'text', filename: 'legacy.txt', library: undefined };
  await page.evaluate(async document => {
    const db = await new Promise((resolve, reject) => { const request = indexedDB.open('reading-tree', 1); request.onupgradeneeded = () => { const db = request.result; db.createObjectStore('documents', { keyPath: 'id' }); db.createObjectStore('files'); db.createObjectStore('preferences'); }; request.onsuccess = () => resolve(request.result); request.onerror = () => reject(request.error); });
    const tx = db.transaction(['documents', 'files', 'preferences'], 'readwrite');
    tx.objectStore('documents').put(document); tx.objectStore('files').put(new Blob(['legacy-source-bytes'], { type: 'text/plain' }), document.id);
    tx.objectStore('preferences').put({ background: 'File storage QA', foundations: [], materials: [] }, 'knowledge');
    tx.objectStore('preferences').put({ version: 1, step: 'complete' }, 'learner-setup-v1');
    await new Promise((resolve, reject) => { tx.oncomplete = resolve; tx.onerror = () => reject(tx.error); }); db.close();
  }, old);
  await page.goto(server.base); await page.waitForSelector('[aria-label="打开 旧资料迁移验收"]');
  const indexFile = join(server.directory, 'profile/library-index.json');
  const index = async () => JSON.parse(await readFile(indexFile, 'utf8'));
  const entry = (await index()).entries.find(entry => entry.id === old.id);
  assert.equal(await readFile(entry.sourcePath, 'utf8'), 'legacy-source-bytes');
  assert.equal(JSON.parse(await readFile(entry.notePath, 'utf8')).title, old.title);
  const counts = await page.evaluate(async () => {
    const db = await new Promise(resolve => { const request = indexedDB.open('reading-tree', 1); request.onsuccess = () => resolve(request.result); });
    const counts = []; for (const name of ['documents', 'files', 'preferences']) counts.push(await new Promise(resolve => { const request = db.transaction(name).objectStore(name).count(); request.onsuccess = () => resolve(request.result); })); db.close(); return counts;
  });
  assert.deepEqual(counts, [0, 0, 0]);
  const click = async (text, selector = 'button') => { for (const button of await page.$$(selector)) if (await button.evaluate((element, text) => element.textContent.trim() === text, text)) { await button.click(); return; } throw new Error('Button not found: ' + text); };
  const replace = async (selector, text) => { await page.focus(selector); await page.keyboard.down('Control'); await page.keyboard.press('A'); await page.keyboard.up('Control'); await page.type(selector, text); };
  const pathInput = '[aria-label="资料与笔记保存位置"]';
  await click('导入资料'); await page.waitForSelector(pathInput);
  assert.equal(await page.$eval(pathInput, element => element.value), join(server.directory, 'documents'));
  const source = join(server.directory, 'lecture.txt'); await writeFile(source, '# Descriptive statistics\nA sample mean summarizes the center of a collection of observations.');
  await (await page.$('.import-form input[type="file"]')).uploadFile(source);
  const destination = join(server.directory, '用户选择的资料目录'); await replace(pathInput, destination);
  await page.screenshot({ path: join(output, 'confirm-import.png'), fullPage: true });
  assert.equal((await index()).entries.length, 1, 'Choosing a file and path alone must not import');
  await click('添加到资料库'); await page.waitForSelector('[aria-label="打开 lecture"]');
  assert.equal((await index()).directory, destination);
  const imported = (await index()).entries.find(entry => entry.id !== old.id);
  assert.equal(await readFile(imported.sourcePath, 'utf8'), await readFile(source, 'utf8'));
  await click('导入资料'); await page.waitForSelector(pathInput); assert.equal(await page.$eval(pathInput, element => element.value), destination);
  await replace(pathInput, join(server.directory, 'cancelled')); await page.click('[aria-label="关闭弹窗"]');
  assert.equal((await index()).directory, destination, 'Cancelling must not remember an unconfirmed path');
  await page.click('[aria-label="模型设置"]'); await click('资料存储'); await page.waitForSelector(pathInput);
  const settingsDirectory = join(server.directory, '通过设置选择'); await replace(pathInput, settingsDirectory); await click('保存位置');
  await page.waitForFunction(() => document.querySelector('.success-message')?.textContent.includes('保存位置已更新'));
  await page.screenshot({ path: join(output, 'storage-settings.png'), fullPage: true });
  await page.click('[aria-label="关闭弹窗"]'); await page.reload(); await page.waitForSelector('[aria-label="打开 lecture"]');
  await click('导入资料'); await page.waitForSelector(pathInput); assert.equal(await page.$eval(pathInput, element => element.value), settingsDirectory); await page.click('[aria-label="关闭弹窗"]');
  await unlink(imported.sourcePath); await page.click('[aria-label="打开 lecture"]');
  await page.waitForSelector('.missing-file-path'); assert.ok(await page.$eval('.missing-file-path', element => element.textContent.includes('source.txt')));
  await page.screenshot({ path: join(output, 'missing-source.png'), fullPage: true });
  await click('移除失效记录'); await page.waitForSelector('[aria-label="打开 lecture"]', { hidden: true });
  assert.ok(await readFile(imported.notePath)); assert.ok(await readFile(source));
  assert.equal((await index()).entries.length, 1);
  await page.reload(); await page.waitForSelector('[aria-label="打开 旧资料迁移验收"]'); assert.equal(await page.$('[aria-label="打开 lecture"]'), null);
  const externalDirectory = join(server.directory, '另一安装版的资料'), other = new FileLibrary({ profile: join(server.directory, 'other-profile'), defaultDirectory: externalDirectory });
  const shared = { ...createDemo(), id: 'other-install-note', title: '另一安装版的笔记', demo: false, kind: 'text', filename: 'other.txt', library: undefined };
  await other.command({ action: 'import', document: shared, source: { name: 'other.txt', data: Buffer.from('other source').toString('base64') } });
  const sharedPath = join(externalDirectory, `资料-${shared.id}`, 'note.candlelight.json'), originalShared = await readFile(sharedPath);
  await writeFile(join(server.directory, 'other-profile', '.env'), 'DEEPSEEK_API_KEY=FAKE_OTHER_PROFILE_KEY');
  delayDirectory = true;
  const statusRequest = page.waitForRequest(req => req.url().endsWith('/api/storage') && JSON.parse(req.postData() || '{}').action === 'status');
  await click('识别已有笔记'); await page.waitForSelector('[aria-label="识别目录"]');
  const delayed = await statusRequest;
  await replace('[aria-label="识别目录"]', externalDirectory);
  const statusResponse = page.waitForResponse(response => response.request() === delayed);
  await delayed.continue();
  await (await statusResponse).buffer();
  await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve()))));
  assert.equal(await page.$eval('[aria-label="识别目录"]', input => input.value), externalDirectory, 'Late storage settings must not overwrite an entered path');
  await click('扫描目录');
  await page.waitForSelector('.discovery-item'); assert.equal((await index()).entries.length, 1);
  await page.screenshot({ path: join(output, 'discover-preview.png'), fullPage: true });
  await page.click('[aria-label="关闭弹窗"]'); assert.equal((await index()).entries.length, 1, 'Cancelling discovery never attaches files');
  // Unlike the delayed-response case above, these scans replace an existing
  // default. Ctrl+A on an empty input cannot select a value that arrives later.
  const scanExternalDirectory = async () => {
    const selector = '[aria-label="识别目录"]';
    await click('识别已有笔记');
    await page.waitForFunction((sel, expected) => document.querySelector(sel)?.value === expected, {}, selector, settingsDirectory);
    await replace(selector, externalDirectory);
    assert.equal(await page.$eval(selector, input => input.value), externalDirectory);
    await click('扫描目录');
  };
  await scanExternalDirectory();
  await page.waitForSelector('.discovery-item'); await click('加入 1 份笔记'); await page.waitForSelector('[aria-label="打开 另一安装版的笔记"]');
  assert.equal((await index()).entries.find(item => item.id === shared.id).notePath, sharedPath);
  assert.deepEqual(await readFile(sharedPath), originalShared, 'Recognition links the existing file without changing its content');
  assert.equal((await page.evaluate(async () => (await fetch('/api/config')).json())).configured, false);
  const missing = { ...shared, id: 'missing-original', title: '原文缺失的已有笔记', kind: 'pdf', filename: 'missing.pdf' };
  await other.command({ action: 'import', document: missing });
  await scanExternalDirectory();
  await page.waitForFunction(() => document.querySelectorAll('.discovery-item').length === 2);
  assert.equal(await page.$eval('[aria-label="选择 另一安装版的笔记"]', element => element.disabled), true);
  assert.match(await page.$eval('.discovery-list', element => element.textContent), /原文缺失/);
  await page.setViewport({ width: 390, height: 844 }); await page.screenshot({ path: join(output, 'discover-mobile.png'), fullPage: true });
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1));
  await page.setViewport({ width: 1440, height: 960 }); await click('加入 1 份笔记'); await page.waitForSelector('[aria-label="打开 原文缺失的已有笔记"]');
  await page.click('[aria-label="打开 原文缺失的已有笔记"]'); await page.waitForSelector('.missing-file-path'); await click('只读打开笔记');
  await page.waitForSelector('.note-prose'); assert.ok(await page.$('.tiptap[contenteditable="false"]'));
  assert.match(await page.$eval('.continuous-article', element => element.textContent), /Attention|注意力/);
  await page.click('[aria-label="模型设置"]');await click('资料存储');await page.waitForSelector(pathInput);
  const moveTarget=join(server.directory,'统一资料位置');await replace(pathInput,moveTarget);
  await click('迁移现有资料到这里');await page.waitForSelector('[aria-label="确认资料迁移"]');
  assert.match(await page.$eval('[aria-label="确认资料迁移"]',el=>el.textContent),/3 份资料/);
  await page.screenshot({path:join(output,'migration-preview.png'),fullPage:true});
  await click('取消');assert.notEqual((await index()).directory,moveTarget);
  await click('迁移现有资料到这里');await page.waitForSelector('[aria-label="确认资料迁移"]');
  const oldConfig=await page.evaluate(async()=>(await fetch('/api/config')).json());
  await click('确认迁移全部资料');await page.waitForFunction(()=>document.querySelector('.settings-confirm')?.textContent.includes('资料已迁移'));
  const moved=await index();assert.equal(moved.directory,moveTarget);
  assert.equal(await readFile(moved.entries.find(e=>e.id===old.id).sourcePath,'utf8'),'legacy-source-bytes');
  assert.deepEqual(await readFile(moved.entries.find(e=>e.id===shared.id).notePath),originalShared);
  await assert.rejects(readFile(sharedPath),{code:'ENOENT'});
  assert.equal(await page.evaluate(async config=>(await fetch('/api/storage',{method:'POST',headers:{'content-type':'application/json','x-reading-tree-token':config.token},body:JSON.stringify({action:'preference-set',key:'active-document',value:'stale',workspaceToken:config.workspaceToken})})).status,oldConfig),409);
  await click('打开迁移后的资料库');await page.waitForSelector('[aria-label="打开 另一安装版的笔记"]');
  assert.equal((await index()).directory,moveTarget);assert.equal((await index()).entries.length,3);
  for(const [ext,bytes] of [['docx',docxFixture()],['html',htmlFixture()],['pptx',pptxFixture()]]) {
    const name=`格式验收-${ext}`,file=join(server.directory,`${name}.${ext}`);await writeFile(file,bytes);
    await click('导入资料');await page.waitForSelector(pathInput);
    await (await page.$('.import-form input[type="file"]')).uploadFile(file);
    await replace('.import-form textarea','复习这份资料的核心概念，保留推理关系。');
    await page.mouse.click(2,2);await page.keyboard.press('Escape');
    await page.waitForSelector('dialog[open] .import-form',{visible:true});
    assert.equal(await page.$eval('.import-form textarea',el=>el.value),'复习这份资料的核心概念，保留推理关系。');
    assert.equal(await page.$('dialog [aria-label="关闭弹窗"]'),null);
    if(ext==='docx') {
      const count=(await index()).entries.length;await click('取消');await page.waitForSelector('.import-form',{hidden:true});assert.equal((await index()).entries.length,count);
      await click('导入资料');await page.waitForSelector(pathInput);
      const damaged=join(server.directory,'damaged.docx');await writeFile(damaged,'not an Office file');await (await page.$('.import-form input[type="file"]')).uploadFile(damaged);
      await click('添加到资料库');await page.waitForSelector('.import-form .inline-error');await page.mouse.click(2,2);await page.keyboard.press('Escape');assert.ok(await page.$('.import-form'));
      await (await page.$('.import-form input[type="file"]')).uploadFile(file);
    }
    const count=(await index()).entries.length;
    if(ext==='docx') {
      await page.screenshot({path:join(output,'word-import-preview.png'),fullPage:true});
      await page.setViewport({width:390,height:844});assert.ok(await page.$eval('dialog',el=>el.scrollWidth<=el.clientWidth+1));await page.screenshot({path:join(output,'word-import-mobile.png'),fullPage:true});await page.setViewport({width:1440,height:960});
    }
    await click('添加到资料库');await page.waitForSelector(`[aria-label="打开 ${name}"]`);
    const imported=(await index()).entries.find(e=>e.filename===`${name}.${ext}`);assert.deepEqual(await readFile(imported.sourcePath),bytes);
    assert.equal((await index()).entries.length,count+1);assert.equal(JSON.parse(await readFile(imported.notePath,'utf8')).sourceState,'deferred','Import saves the original without extracting it');
    await page.click(`[aria-label="打开 ${name}"]`);await page.waitForSelector('.preparation-banner');
    await page.waitForFunction(()=>document.querySelector('.preparation-banner')?.textContent.includes('生成'));
    const note=JSON.parse(await readFile(imported.notePath,'utf8'));assert.equal(note.chapters.length,2);assert.ok(note.sourceWarnings.length);assert.ok(note.pages.some(p=>p.text.includes(ext==='html'?'期望':'样本均值')));
    await page.click('[aria-label="资料库"]');await page.waitForSelector(`[aria-label="打开 ${name}"]`);
  }
  await page.reload();await page.waitForSelector('[aria-label="打开 格式验收-docx"]');assert.equal((await index()).entries.length,6);
  assert.equal(modelCalls.length, 0); assert.deepEqual(errors, []);
  await writeFile(join(output, 'report.json'), JSON.stringify({ status: 'pass', modelCalls: 0, checks: ['verified legacy migration and cleared old blobs', 'explicit import location and remembered successful choice', 'cancel leaves default unchanged', 'settings persist across reloads', 'external deletion is detected at open', 'record-only removal preserves remaining note and external source', 'discovery preview and cancel', 'cross-installation recognition preserves exact file bytes without importing credentials', 'known notes are deduplicated', 'missing original preserves read-only notes', 'mobile discovery layout'] }, null, 2));
  console.log('PASS: file-storage browser workflow');
} catch(error) {
  const page=(await browser.pages()).at(-1);
  await page?.screenshot({path:join(output,'failure.png'),fullPage:true});
  console.error(await page?.$$eval('dialog button',buttons=>buttons.map(button=>({text:button.textContent,disabled:button.disabled,rect:button.getBoundingClientRect().toJSON(),display:getComputedStyle(button).display}))));
  throw error;
} finally { await browser.close(); await server.stop(); }
