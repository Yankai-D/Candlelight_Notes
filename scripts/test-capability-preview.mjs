import assert from 'node:assert/strict';
import { readFile, writeFile } from 'node:fs/promises';
import { resolve, join } from 'node:path';
import { createHash } from 'node:crypto';
import { testBrowser } from '../tests/support/browser.mjs';

const output = resolve('artifacts/capability-path-2026-12-02');
const html = await readFile(join(output, 'preview.html'), 'utf8');
const report = JSON.parse(await readFile(join(output, 'review.json'), 'utf8'));
const checks = [], failures = [], requests = [];
const browser = await testBrowser();
try {
  const page = await browser.newPage();
  page.on('pageerror', error => failures.push(error.message));
  await page.setRequestInterception(true);
  page.on('request', request => { requests.push(request.url()); void request.abort(); });
  await page.setViewport({ width: 1280, height: 900, deviceScaleFactor: 1 });
  await page.setContent(html, { waitUntil: 'load' });
  const text = selector => page.$eval(selector, node => node.textContent);
  assert.equal(await text('#reward-result'), '1 · 通过');
  assert.equal(await text('#task-result'), '0 · 未满足');
  checks.push('默认直接呈现高评分与任务失败，无需先答题或点击');
  await page.click('[data-scenario="repair"]');
  assert.equal(await text('#task-result'), '1 · 满足');
  assert.match(await text('#scenario-code'), / \/ /);
  await page.click('[data-scenario="initial"]');
  assert.equal(await text('#reward-result'), '0 · 未通过');
  assert.equal(await text('#task-result'), '0 · 未满足');
  await page.click('[data-scenario="loophole"]');
  assert.equal(await text('#reward-result'), '1 · 通过');
  assert.equal(await text('#task-result'), '0 · 未满足');
  assert.equal(await page.$$eval('[data-scenario][aria-pressed="true"]', nodes => nodes.length), 1);
  checks.push('三个修改状态的代码、评分、任务结果与选择状态保持一致');
  await page.click('#math-detail summary');
  for (const percent of [0, 25, 100]) {
    await page.$eval('#repair-probability', (node, value) => { node.value = value; node.dispatchEvent(new Event('input', { bubbles: true })); }, percent);
    assert.equal(await text('#expected-reward'), '1.00');
    assert.equal(await text('#expected-success'), `${percent}%`);
  }
  checks.push('原评分下好修改占比变化不改变期望奖励，成功率随之变化');
  await page.click('#isolated-grading');
  for (const percent of [0, 25, 100]) {
    await page.$eval('#repair-probability', (node, value) => { node.value = value; node.dispatchEvent(new Event('input', { bubbles: true })); }, percent);
    assert.equal(await text('#expected-reward'), (percent / 100).toFixed(2));
    assert.equal(await text('#expected-success'), `${percent}%`);
  }
  checks.push('隔离测试评分后，两种行为的期望分数可区分，并保留适用范围说明');
  assert.equal(await page.$$eval('.math-invalid', nodes => nodes.length), 0);
  assert.ok(await page.$$eval('[role="math"]', nodes => nodes.length) >= 3);
  checks.push('行内公式由现有笔记编译器渲染，无失败占位');
  await page.click('#math-detail summary');
  await page.screenshot({ path: join(output, 'desktop.png'), fullPage: true });
  for (const width of [320, 360, 736, 1280]) {
    await page.setViewport({ width, height: 900, deviceScaleFactor: 1 });
    await page.evaluate(() => document.querySelectorAll('details').forEach(node => { node.open = true; }));
    const overflow = await page.evaluate(() => ({ width: innerWidth, scroll: document.documentElement.scrollWidth,
      containers: [...document.querySelectorAll('pre,.demonstration,.code-grid,.result-grid')].filter(node => node.scrollWidth > node.clientWidth + 1).map(node => node.className || node.tagName) }));
    assert.ok(overflow.scroll <= width + 1, JSON.stringify(overflow));
    assert.deepEqual(overflow.containers, [], JSON.stringify(overflow));
    if (width === 360) {
      await page.screenshot({ path: join(output, 'mobile-expanded.png'), fullPage: true });
      await (await page.$('.demonstration')).screenshot({ path: join(output, 'mobile-example.png') });
      await (await page.$('.probability-demo')).screenshot({ path: join(output, 'mobile-math.png') });
    }
  }
  checks.push('320/360/736/1280 宽度展开所有内容无水平溢出');
  await page.setViewport({ width: 1280, height: 900, deviceScaleFactor: 1 });
  await page.setContent(await readFile(join(output, 'review.html'), 'utf8'), { waitUntil: 'load' });
  assert.ok((await page.$eval('main', node => node.textContent)).includes('不是实际模型输出'));
  assert.ok(await page.$('a[href="preview.html"]'));
  checks.push('调整依据独立呈现，明确对照来源与未验证边界');
  assert.deepEqual(failures, []);
  assert.deepEqual(requests, []);
  checks.push('离线页面没有外部资源请求或浏览器运行错误');
  for (const file of report.inspected) {
    assert.equal(createHash('sha256').update(await readFile(resolve(file.path))).digest('hex'), file.sha256, file.path);
  }
  checks.push('核对过的现有产品代码指纹保持不变');
} finally { await browser.close(); }
await writeFile(join(output, 'verification.json'), JSON.stringify({ status: 'passed', checks, liveModelCalls: 0,
  measured: 'prototype interaction and rendering only', learningEfficacy: 'not_evaluated' }, null, 2) + '\n');
console.log(JSON.stringify({ output, checks: checks.length, status: 'passed', liveModelCalls: 0 }));
