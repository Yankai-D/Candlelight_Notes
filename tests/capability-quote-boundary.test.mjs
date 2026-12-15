import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { digest } from '../server/ideal-tree/capability.mjs';
import { validateTaskFit } from '../server/ideal-tree/capability-task-fit.mjs';
const observed=JSON.parse(await readFile(new URL('./fixtures/capability-quote-boundary-observed-v1.json',import.meta.url),'utf8'));
test('actual final review accepts a unique terminal punctuation boundary without altering its semantic judgment',()=>{
  const {input,candidate,raw}=observed,before=JSON.parse(raw),result=validateTaskFit(input,candidate.frame,candidate.unit,before);
  const original=before.checks.find(c=>c.target==='block.transfer').premise[0],resolved=result.checks.find(c=>c.target==='block.transfer').premise[0];
  assert.equal(original.quote.at(-1),'。');assert.equal(resolved.quote.at(-1),'；');assert.ok(input.goal.includes(resolved.quote));
  assert.deepEqual(result.checks.map(({premise,...rest})=>rest),before.checks.map(({premise,...rest})=>rest));
  assert.ok(result.checks.every(c=>c.status==='sufficient'));assert.deepEqual(before,JSON.parse(raw));
});
test('quote normalization never accepts changed words, interior punctuation, numbers, or ambiguous matches',()=>{
  const {input,candidate,raw}=observed;
  for(const mutate of [q=>q.replace('RL','RAG'),q=>q.replace('没有','已有'),q=>q.replace('工程','工，程')]){
    const bad=JSON.parse(raw);bad.checks.find(c=>c.target==='block.transfer').premise[0].quote=mutate(bad.checks.find(c=>c.target==='block.transfer').premise[0].quote);
    assert.throws(()=>validateTaskFit(input,candidate.frame,candidate.unit,bad));
  }
  const duplicated={...input,goal:input.goal+' '+input.goal},bad=JSON.parse(raw);bad.binding=digest({input:duplicated,...candidate});
  assert.throws(()=>validateTaskFit(duplicated,candidate.frame,candidate.unit,bad));
});
