import assert from 'node:assert/strict';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { startTestServer } from '../support/server.mjs';
import { testBrowser } from '../support/browser.mjs';
import { completeOnboarding } from '../support/onboarding.mjs';
import { FileLibrary } from '../../server/file-library.mjs';
import { ensureNotebooks } from '../../shared/notebooks.mjs';
import { captureBundleContext, createBundleNote } from '../../shared/bundle-context.mjs';

const output = process.env.PANGZHU_TEST_OUTPUT;
if (!output) throw new Error('Set an isolated output directory');
await mkdir(output, { recursive: true });
const materials = ['待删甲', '待删乙', '留存丙', '下层资料', '已完成资料'].map((title, i) => ensureNotebooks({
  id: `bulk-${i}`, title, subtitle: 'Offline removal fixture', filename: `${title}.txt`, kind: 'text', intent: '看懂这篇文章',
  createdAt: i + 1, updatedAt: 1, revision: 0, versions: [], currentChapter: `chapter-${i}`, currentPage: 1,
  pages: [{ number: 1, text: `Synthetic original ${i}. A derivative describes a local rate of change.` }],
  chapters: [{ id: `chapter-${i}`, title, sourcePages: [1], status: 'empty', content: { type: 'doc', content: [] } }],
}));
const collection = { version: 1, folders: [
  { id: 'final', name: '期末复习', kind: 'bundle' }, { id: 'math', name: '数学', kind: 'bundle', parentId: 'final' },
  { id: 'unit', name: '单元', kind: 'bundle', parentId: 'math' }, { id: 'other', name: '其他', kind: 'folder' },
], items: Object.fromEntries(['math', 'math', 'other', 'unit', 'math'].map((folderId, i) => [`bulk-${i}`, { folderId, status: i === 4 ? 'completed' : 'imported', inTree: true }])) };
const note = { ...createBundleNote(captureBundleContext(materials, collection, 'math'), '独立复习笔记'), id: 'bulk-note' };
collection.items[note.id] = { folderId: 'math', status: 'imported', inTree: false };
const documents = [...materials, note], browser = await testBrowser(), checks = [], errors = [], modelCalls = [];
try {
  for (const fileStorage of [true, false]) {
    const server = await startTestServer({ READING_TREE_FILE_STORAGE: fileStorage ? '1' : '0' });
    const page = await browser.newPage(), calls = [];
    let failOnce = fileStorage, holdFirst = fileStorage, loseReply = fileStorage, heldResolve;
    const heldRequest = new Promise(resolve => { heldResolve = resolve; });
    try {
      await page.setViewport({ width: 1440, height: 960 });
      page.on('pageerror', error => errors.push(error.message));
      await page.evaluateOnNewDocument(() => { window.pangzhuDesktop = { onCloseRequest: handler => { window.testClose = handler; return () => {}; } }; });
      await page.setRequestInterception(true);
      page.on('request', request => {
        const url = new URL(request.url());
        if (url.origin !== server.base) return void request.abort();
        if (url.pathname === '/bulk-seed') return void request.respond({ status: 200, contentType: 'text/html', body: '<!doctype html><body></body>' });
        if (url.pathname === '/api/library') return void request.respond({ status: 200, contentType: 'application/json', body: JSON.stringify({ documents }) });
        if (['/api/edit', '/api/test'].includes(url.pathname)) { modelCalls.push(url.pathname); return void request.abort(); }
        if (url.pathname === '/api/storage') {
          const input = JSON.parse(request.postData() || '{}');
          if (input.action === 'retire') {
            calls.push(input.id);
            if (holdFirst) { holdFirst = false; heldResolve(request); return; }
            if (failOnce && input.id === 'bulk-1') { failOnce = false; return void request.respond({ status: 503, contentType: 'application/json', body: JSON.stringify({ error: '测试：此项暂时无法写入' }) }); }
            if (loseReply && input.id === 'bulk-2') {
              loseReply = false;
              // Commit to the real isolated service, then lose only its reply.
              void fetch(request.url(), { method: 'POST', headers: request.headers(), body: request.postData() })
                .then(async response => { assert.equal(response.status, 200); await request.respond({ status: 503, contentType: 'application/json', body: JSON.stringify({ error: '测试：保存成功后的响应丢失' }) }); })
                .catch(error => { errors.push(error.message); void request.abort(); });
              return;
            }
          }
        }
        void request.continue();
      });
      const click = async text => {
        for (const button of await page.$$('button')) if (await button.evaluate((e, text) => e.textContent.trim() === text, text)) { await button.click(); return; }
        throw new Error('Button not found: ' + text);
      };
      const search = async text => page.$eval('[aria-label="搜索学习资料"]', (e, text) => {
        Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(e, text); e.dispatchEvent(new Event('input', { bubbles: true }));
      }, text);
      const index = async () => JSON.parse(await readFile(join(server.directory, 'profile/library-index.json'), 'utf8'));
      let originalEntries;
      if (fileStorage) {
        const store = new FileLibrary({ profile: join(server.directory, 'profile'), defaultDirectory: join(server.directory, 'documents') });
        for (const document of documents) await store.command({ action: 'import', document, ...(document.entryType !== 'note' ? { source: { data: Buffer.from(`original-${document.id}`).toString('base64') } } : {}) });
        await store.command({ action: 'preference-set', key: 'collection', value: collection });
        await store.command({ action: 'preference-set', key: 'active-document', value: 'bulk-0' });
        originalEntries = (await index()).entries;
      } else {
        await page.goto(server.base + '/bulk-seed');
        await page.evaluate(async ({ documents, collection }) => {
          const db = await new Promise(resolve => {
            const request = indexedDB.open('reading-tree', 1);
            request.onupgradeneeded = () => { request.result.createObjectStore('documents', { keyPath: 'id' }); request.result.createObjectStore('files'); request.result.createObjectStore('preferences'); };
            request.onsuccess = () => resolve(request.result);
          });
          await new Promise((resolve, reject) => {
            const tx = db.transaction(['documents', 'files', 'preferences'], 'readwrite');
            for (const document of documents) { tx.objectStore('documents').put(document); tx.objectStore('files').put(new Blob(['fixture']), document.id); }
            tx.objectStore('preferences').put(collection, 'collection'); tx.objectStore('preferences').put('bulk-0', 'active-document');
            tx.oncomplete = resolve; tx.onerror = reject;
          }); db.close();
        }, { documents, collection });
      }
      await page.goto(server.base); await completeOnboarding(page);
      await page.waitForSelector('[aria-label="打开 待删甲"]');
      assert.equal(await page.$('.collection-row-select'), null);
      await page.click('[aria-label="展开文件夹 期末复习"]'); await page.click('[data-folder-id="math"] .collection-folder-link');
      await page.waitForFunction(() => document.querySelector('.collection-title h1')?.textContent === '数学');
      // A standalone note and a file can leave a bundle together. Reload
      // before moving them back into a collapsed branch to check persistence.
      await click('批量管理');
      assert.equal(await page.$eval('.collection-bulk-move', b => b.disabled), true);
      for (const title of ['待删甲', '独立复习笔记']) await page.click(`[aria-label="选择 ${title}"]`);
      await click('移动到');
      assert.equal(await page.$eval('[data-destination="math"]', b => b.disabled), true);
      await page.click('[data-destination=""]');
      await page.click('.batch-move-form .modal-actions .secondary');
      assert.equal((await page.$$('.collection-row.is-selected')).length, 2);
      await click('移动到'); await page.click('[data-destination=""]'); await click('移出文件夹');
      await page.waitForSelector('.collection-move-notice');
      await page.reload(); await page.waitForSelector('[data-folder-id=""] .collection-folder-link');
      await page.click('[data-folder-id=""] .collection-folder-link');
      await page.waitForFunction(() => document.querySelectorAll('.collection-row').length === 2);
      await click('批量管理'); await page.click('[aria-label="全选当前列表"]'); await click('移动到');
      assert.match(await page.$eval('[data-destination="math"]', b => b.textContent), /期末复习.*数学/);
      await page.click('[data-destination="math"]'); await click('确认移动');
      await page.waitForSelector('.collection-move-notice');
      if (await page.$('[aria-label="展开文件夹 期末复习"]')) await page.click('[aria-label="展开文件夹 期末复习"]');
      await page.click('[data-folder-id="math"] .collection-folder-link');
      await page.waitForFunction(() => document.querySelectorAll('.collection-row').length === 4);
      checks.push('bulk move and restore ' + (fileStorage ? 'files' : 'browser'));
      await page.click('[role="tab"][aria-selected="false"]'); // Imported tab is the first inactive tab.
      await page.waitForFunction(() => document.querySelectorAll('.collection-row').length === 3);
      await click('批量管理'); await page.click('[aria-label="选择 待删甲"]');
      assert.equal(await page.$eval('[aria-label="全选当前列表"]', e => e.indeterminate), true);
      assert.equal(await page.$('.learning-article'), null);
      const tab = async label => { for (const button of await page.$$('[role="tab"]')) if (await button.evaluate((e, label) => e.textContent.startsWith(label), label)) { await button.click(); return; } throw new Error('Tab not found: ' + label); };
      await tab('已完成');
      await page.waitForFunction(() => document.querySelector('.collection-bulk-toolbar [role="status"]')?.textContent === '已选 0 项');
      await page.click('[aria-label="全选当前列表"]'); assert.equal((await page.$$('.collection-row.is-selected')).length, 1);
      await tab('已导入'); await page.click('[data-folder-id="all"] .collection-folder-link');
      await page.waitForFunction(() => document.querySelector('.collection-bulk-toolbar [role="status"]')?.textContent === '已选 0 项');
      await page.click('[aria-label="选择 留存丙"]'); await page.click('[data-folder-id="math"] .collection-folder-link');
      await page.waitForFunction(() => document.querySelector('.collection-bulk-toolbar [role="status"]')?.textContent === '已选 0 项');
      await search('待删');
      await page.waitForFunction(() => document.querySelector('.collection-bulk-toolbar [role="status"]')?.textContent === '已选 0 项');
      await page.click('[aria-label="全选当前列表"]'); assert.equal((await page.$$('.collection-row.is-selected')).length, 2);
      await search(''); await page.click('[aria-label="全选当前列表"]');
      assert.equal((await page.$$('.collection-row.is-selected')).length, 3);
      await page.screenshot({ path: join(output, fileStorage ? 'selection.png' : 'legacy-selection.png') });
      await click('删除所选'); await page.waitForSelector('.batch-removal-form');
      assert.equal((await page.$$('.batch-removal-list li')).length, 3);
      await page.keyboard.press('Escape'); await page.mouse.click(2, 2); assert.ok(await page.$('.batch-removal-form'));
      await click('取消'); assert.equal(calls.length, 0);
      await page.setViewport({ width: 390, height: 844 }); await click('删除所选');
      assert.ok(await page.$eval('dialog', e => e.scrollWidth <= e.clientWidth + 1));
      await page.screenshot({ path: join(output, fileStorage ? 'confirmation-mobile.png' : 'legacy-mobile.png') });
      await page.setViewport({ width: 1440, height: 960 });
      await click(fileStorage ? '移入回收站' : '确认删除');
      if (fileStorage) {
        const held = await heldRequest;
        assert.equal(await page.$eval('.batch-removal-form .primary', e => e.disabled), true);
        assert.equal((await page.evaluate(() => window.testClose('status'))).busy, true);
        await page.evaluate(() => { window.dispatchEvent(new Event('pagehide')); document.dispatchEvent(new Event('visibilitychange')); });
        await held.continue();
        await page.waitForFunction(() => document.querySelector('.batch-removal-form [role="alert"]')?.textContent.includes('剩余 1 项'));
        assert.equal((await index()).retired.length, 2);
        assert.equal((await page.$$('.batch-removal-list li')).length, 1);
        assert.match(await page.$eval('.batch-removal-list', e => e.textContent), /待删乙/);
        await page.screenshot({ path: join(output, 'partial-failure.png') });
        await click('移入回收站');
      }
      await page.waitForSelector('.batch-removal-form', { hidden: true });
      await page.reload(); await page.waitForSelector('[aria-label="打开 留存丙"]');
      assert.equal(await page.$('[aria-label="打开 待删甲"]'), null);
      assert.equal(await page.$('[aria-label="打开 独立复习笔记"]'), null);
      assert.equal((await page.$$('.collection-row')).length, 3);
      if (fileStorage) {
        assert.deepEqual(calls.filter(id => id === 'bulk-0'), ['bulk-0']);
        assert.deepEqual(calls.filter(id => id === 'bulk-1'), ['bulk-1', 'bulk-1']);
        assert.deepEqual(calls.filter(id => id === note.id), [note.id]);
        for (const entry of originalEntries) {
          await readFile(entry.notePath);
          if (entry.sourcePath) assert.equal(await readFile(entry.sourcePath, 'utf8'), `original-${entry.id}`);
        }
        await click('批量管理'); await page.click('[aria-label="选择 留存丙"]'); await click('删除所选'); await click('仅移除记录');
        await page.waitForSelector('.batch-removal-form', { hidden: true });
        assert.equal((await index()).retired.find(item => item.entry.id === 'bulk-2').mode, 'record');
        assert.deepEqual(calls.filter(id => id === 'bulk-2'), ['bulk-2'], 'A lost reply is reconciled without replaying the delete');
        const retired = (await index()).retired.find(item => item.entry.id === 'bulk-0');
        await page.evaluate(async id => {
          const config = await (await fetch('/api/config')).json();
          const response = await fetch('/api/storage', { method: 'POST', headers: { 'content-type': 'application/json', 'x-reading-tree-token': config.token }, body: JSON.stringify({ action: 'retired-restore', id, workspaceToken: config.workspaceToken }) });
          if (!response.ok) throw new Error('Restore failed');
        }, retired.id);
        await page.reload(); await page.waitForSelector('[aria-label="打开 待删甲"]');
        const preferences = JSON.parse(await readFile(join(server.directory, 'profile/preferences.json'), 'utf8'));
        assert.deepEqual(preferences.collection.folders, collection.folders);
        assert.equal(preferences.collection.items['bulk-0'].folderId, 'math');
        checks.push('File storage: partial failure, exact retry, active-document deletion, shutdown busy state, original preservation, record removal, lost-reply reconciliation and trash restore');
      } else {
        const state = await page.evaluate(async () => {
          const db = await new Promise(resolve => { const r = indexedDB.open('reading-tree', 1); r.onsuccess = () => resolve(r.result); });
          const read = (store, key) => new Promise(resolve => { const s = db.transaction(store).objectStore(store), r = key ? s.get(key) : s.getAllKeys(); r.onsuccess = () => resolve(r.result); });
          const result = { documents: await read('documents'), files: await read('files'), removed: await read('preferences', 'removed-library-papers'), collection: await read('preferences', 'collection') }; db.close(); return result;
        });
        assert.deepEqual(state.documents.sort(), ['bulk-2', 'bulk-3', 'bulk-4']);
        assert.deepEqual(state.files.sort(), ['bulk-2', 'bulk-3', 'bulk-4']);
        assert.ok(['bulk-0', 'bulk-1', note.id].every(id => state.removed.includes(id) && !state.collection.items[id]));
        checks.push('Legacy browser storage: atomic document/blob/catalog removal and no catalog resurrection on reload');
      }
      checks.push(`${fileStorage ? 'File' : 'Browser'}: filtered select-all excludes completed, nested and other-folder entries; source + standalone note selection; explicit cancellation; mobile layout`);
    } catch (error) { await page.screenshot({ path: join(output, 'failure.png'), fullPage: true }).catch(() => {}); throw error; }
    finally { await page.close(); await server.stop(); }
  }
  assert.deepEqual(errors, []); assert.deepEqual(modelCalls, []);
  await writeFile(join(output, 'report.json'), JSON.stringify({ status: 'pass', checks, modelCalls: 0 }, null, 2));
  console.log('PASS: bulk removal in file-backed and legacy libraries');
} finally { await browser.close(); }
