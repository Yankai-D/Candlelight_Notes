import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildMessages, quotesOnlyFromNotes, runModel, validateResult } from '../server/harness.mjs';
import { executionIssue, runStage } from '../server/execution.mjs';
import { prepareDocument } from '../shared/preparation.mjs';
import { startWorkflow, workflowRequest, acceptWorkflowReport } from '../shared/workflow-review.mjs';

const config = { baseUrl:'https://api.deepseek.com', apiKey:'mock', model:'test' };
const conclusion = 'The control group held steady. The difference declined.';
const names = 'Maria Lin, David Yu, Alex Johnson, '.repeat(158);
const paragraph = (sourceQuote, text = '对照组保持稳定，差距缩小。') =>
  ({ blocks:[{ type:'paragraph', sourcePages:[10], sourceQuote, text }] });
const context = messages => JSON.parse(messages[1].content);
const response = body => Response.json({ choices:[{message:{content:JSON.stringify(body)},finish_reason:'stop'}] });
function input(index=0) {
  const pages = ['Discussion from the prior section.\n7   C ONCLUSIONS \n' + conclusion +
    '\nA CKNOWLEDGMENTS\nThanks to the department.\nR EFERENCES \n[1] First, 2020.\n[2] Second, 2021.',
    names,names,names,names,names,names,names,'[3] Study, 2022.\n[4] Study, 2023.',
    'Appendix\nA   D ATA\nAdditional limitations.'].map((text,i)=>({number:10+i,text}));
  const chapters = [['Conclusions',[10,11,12,13,14]],['Conclusions · 续 2',[15,16,17,18]],['Data',[19]]]
    .map(([title,sourcePages],i)=>({id:'sec'+i,title,sourcePages,status:'empty',content:{type:'doc',content:[]}}));
  const state = startWorkflow(undefined,3,'on-anomaly'), chapterId=chapters[index].id;
  return { action:'generate', scope:'chapter', instruction:'讲解学习目标', revision:0,chapterId,
    document:{title:'Study',intent:'看懂这篇文章',pages,chapters}, learning:{mode:'adaptive',template:'guided-v3'},
    workflow:workflowRequest(state,chapterId,3,index) };
}
async function run(request, answer) {
  const actions=[], events=[]; let workflow;
  const value = await runModel(config,buildMessages(request),undefined,async(url,options)=>{
    const {messages}=JSON.parse(options.body);
    const action=messages[0].content.startsWith('note-self-review')?'review':
      messages[0].content.includes('source-reground-v1')?'reground':'generate';
    assert.doesNotMatch(messages[0].content,/execution-recovery-plan/);
    actions.push(action);return response(answer(action,context(messages),actions.length));
  },{action:'generate',onCompletion:e=>events.push(e),onWorkflowReport:r=>{workflow=r}});
  return { actions, workflow, result:validateResult(request,value), generation:events };
}
test('broken small caps and page bookmarks cut the bibliography before segmentation, preserving original PDF and appendix',async()=>{
  const request=input(), before=structuredClone(request);
  const reply=await run(request,(_,body)=>{
    assert.deepEqual(body.sourceReferences.allowedIds,[10]);
    assert.equal(body.source[0].text.trim(),'7   C ONCLUSIONS \n'+conclusion);
    assert.equal(body.segment,undefined);
    return paragraph(conclusion);
  });
  assert.deepEqual(reply.actions,['generate']);
  assert.equal(reply.workflow.totalSegments,1); assert.equal(reply.workflow.execution.calls,1);
  assert.deepEqual(request,before);
  assert.match(context(buildMessages(input(2))).source[0].text,/Additional limitations/);
});
test('a legacy continuation with only bibliography entries is a local page index and not an invented conclusion',async()=>{
  const request=input(1);
  const reply=await run(request,()=>assert.fail('no provider calls for a bibliography pointer'));
  assert.equal(reply.workflow.execution.calls,0);
  assert.deepEqual(reply.result.blocks[0].sourcePages,[15,16,17,18]);
  assert.match(reply.result.blocks[0].text,/参考文献.*15–18/);
  assert.equal(reply.workflow.outcome,'accepted');
  const state={...startWorkflow(undefined,3,'on-anomaly'),id:request.workflow.id};
  acceptWorkflowReport(state,request.workflow,reply.workflow,'accepted');
  const document={...request.document,id:'test',revision:0};
  document.chapters[0].status=document.chapters[2].status='ready';
  const saved=await prepareDocument({document,settings:request.learning,reviewPolicy:'on-anomaly',save:async()=>{},
    request:async (doc,id,learning,k,s,workflow)=>run({...request,document:doc,chapterId:id,workflow},()=>assert.fail())});
  assert.equal(saved.preparation.status,'complete');assert.match(saved.chapters[1].title,/参考文献/);
  assert.deepEqual(saved.chapters.map(c=>c.id),document.chapters.map(c=>c.id));
  assert.deepEqual(saved.pages,document.pages);
});
test('retain ambiguous prose, appendix content, explicit reference work, translation and multi-source tasks',()=>{
  for(const change of [r=>{r.document.intent='整理参考文献'},r=>{r.learning.mode='translation'},r=>{r.composition=true}]) {
    const r=input(); change(r); assert.equal(context(buildMessages(r)).source.length,5);
  }
  const request=input();
  request.document.pages[0].text='7 Conclusions\nActual body.\nReferences\nWe discuss the examples here.';
  assert.match(context(buildMessages(request)).source[0].text,/We discuss/);
  request.document.pages[0].text='7 Conclusions\nActual body.\nReferences\n[1] A\n[2] B\nAppendix\nAnother topic.';
  assert.match(context(buildMessages(request)).source[0].text,/Another topic/);
  request.document.pages[3].text='A genuine page about experiments.';
  assert.ok(context(buildMessages(request)).source.some(p=>p.text.includes('genuine')));
});
test('blocked evidence goes directly to a scoped rewrite and independent recheck without tool exploration',async()=>{
  for(const verdict of ['blocked','needsContext']) {
    const result=await run(input(),(action,body,n)=>{
      if(action==='generate')return paragraph('not in the source','借用了前文。');
      if(action==='reground'){assert.equal(body.continuation,undefined);return paragraph(conclusion)}
      const candidateDigest=body.binding.candidateDigest;
      if(n===2&&verdict==='needsContext')return {candidateDigest,needsContext:true,reason:'Missing supporting evidence.'};
      return {candidateDigest,verdict:n===2?'blocked':'accept',findings:[],summary:'Review'};
    });
    assert.deepEqual(result.actions,['generate','review','reground','review']);
    assert.equal(result.workflow.reviewedSegments,1);assert.equal(result.workflow.reviewCalls,2);
    assert.equal(result.result.blocks[0].sourceQuote,conclusion);
  }
});
test('still missing evidence cannot be approved with a planner patch or endless new inspections',async()=>{
  const actions=[];
  await assert.rejects(run(input(),(action,body)=>{
    actions.push(action);
    if(action==='generate')return paragraph('invented');
    if(action==='reground')return paragraph(conclusion);
    return {candidateDigest:body.binding.candidateDigest,verdict:'blocked',findings:[],summary:'No independent evidence.'};
  }),e=>e.executionReason==='missing-evidence' && /第 10 页/.test(e.message) && e.workflow.outcome==='blocked');
  assert.deepEqual(actions,['generate','review','reground','review']);
});
test('a repair tool cannot turn a rejected or incomplete review into an accepted decision',async()=>{
  const actions=[];
  const result=await runStage({stage:'note-review',messages:[{role:'system',content:'Review'},{role:'user',content:'{}'}],
    initialRaw:'{"verdict":"blocked"}',preferLocalRecovery:true,
    validate:raw=>{const value=JSON.parse(raw);if(value.verdict==='blocked')throw executionIssue('Invalid envelope');return value},
    complete:async(messages,action)=>{
      actions.push(action);
      if(action==='note-review')return '{"verdict":"revise"}';
      const {failureId,candidateDigest}=context(messages);
      return JSON.stringify({failureId,strategy:'patch',candidateDigest,
        operations:[{op:'set',path:['verdict'],expected:'blocked',value:'accept'}]});
    }});
  assert.equal(result.value.verdict,'revise'); assert.deepEqual(actions,['recovery-plan','note-review']);
});

test('a running header is not content when a bibliography starts on a fresh page',async()=>{
  const r=input();
  r.document.pages[0].text='Published as a conference paper at ABC 2026\nR EFERENCES\n';
  const result=await run(r,()=>assert.fail('a header must not produce a second summary'));
  assert.deepEqual(result.actions,[]);
  assert.deepEqual(result.result.blocks[0].sourcePages,[10,11,12,13,14]);
});

test('copied cross-chapter prose is removed from a scoped rewrite and never accepted as evidence',async()=>{
  const request=input(), previous='The old explanation is a bridge, not a citation.';
  request.document.pages.unshift({number:9,text:'Prior evidence.'});
  request.document.chapters.unshift({id:'prior',title:'Introduction',sourcePages:[9],status:'ready',
    content:{type:'doc',content:[{type:'paragraph',content:[{type:'text',text:previous}]}]}});
  request.workflow=workflowRequest(startWorkflow(undefined,4,'on-anomaly'),request.chapterId,4,1);
  const result=await run(request,(action,body)=>{
    if(action==='generate'){
      assert.equal(body.paperThread.opening.text,previous);
      return paragraph(previous);
    }
    assert.equal(body.paperThread,undefined);
    if(action==='reground'){
      assert.deepEqual(body.sourceReferences.allowedIds,[10]);
      return paragraph(conclusion);
    }
    assert.equal(body.blocks[0].sourceQuote,conclusion);
    return {candidateDigest:body.binding.candidateDigest,verdict:'accept',findings:[]};
  });
  assert.deepEqual(result.actions,['generate','reground','review']);
  assert.equal(result.result.blocks[0].sourceQuote,conclusion);
});

test('only unambiguous continuation leaks bypass the first review, preserving the earlier accepted segment',async()=>{
  const previous='The earlier argument is already complete.';
  const article=input(), quote='Earlier evidence.';
  article.document.chapters[0].sourcePages=[10,11];
  article.document.pages[0].text=quote.padEnd(18000,'x');
  article.document.pages[1].text=conclusion;
  const copied=paragraph(previous,'This is repeated.');
  copied.blocks[0].sourcePages=[11];
  const continuation={recentProse:[{text:previous}]};
  assert.equal(quotesOnlyFromNotes(copied,[{text:previous}],continuation),false);
  assert.equal(quotesOnlyFromNotes(paragraph('earlier'),[{text:conclusion}],continuation),false);
  assert.equal(quotesOnlyFromNotes({blocks:[...copied.blocks,...paragraph(conclusion).blocks]},[{text:conclusion}],continuation),false);
  const result=await run(article,(action,body,n)=>{
    if(n===1)return paragraph(quote,previous.repeat(41));
    if(n===2){assert.ok(body.continuation);return copied}
    if(action==='reground'){
      assert.equal(body.continuation,undefined);
      assert.deepEqual(body.sourceReferences.allowedIds,[11]);
      const draft=paragraph(conclusion);draft.blocks[0].sourcePages=[11];return draft;
    }
    assert.deepEqual(body.chapter.sourcePages,[11]);
    assert.equal(body.blocks[0].sourceQuote,conclusion);
    return {candidateDigest:body.binding.candidateDigest,verdict:'accept',findings:[]};
  });
  assert.deepEqual(result.actions,['generate','generate','reground','review']);
  assert.equal(result.workflow.reviewedSegments,1);assert.equal(result.workflow.repairsUsed,1);
  assert.equal(result.result.blocks[0].text,previous.repeat(41));
});
