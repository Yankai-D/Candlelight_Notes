import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildMessages, quotesOnlyFromNotes, runModel, validateResult } from '../server/harness.mjs';
import { executionIssue, executionScope, runStage } from '../server/execution.mjs';
import { prepareDocument } from '../shared/preparation.mjs';
import { startWorkflow, workflowRequest, acceptWorkflowReport } from '../shared/workflow-review.mjs';
import { deferredSummary, noteFailureMetadata } from '../shared/note-recovery.mjs';
import { readLocalJSON } from '../shared/local-api.mjs';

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

function bibliographyAndContents() {
  const r = input();
  const header = 'Published as a conference paper at ICLR 2026\n';
  const prefix = 'The preceding section ends here.\n';
  r.document.pages = [prefix + 'R EFERENCES\n[1] One, 2021.\n[2] Two, 2022.', names, names, names,
    header + 'A PPENDIX   C ONTENTS\nA   Further results   15\nB.1   Setup   . . . .   16\n14',
    header + 'A   F URTHER RESULTS\nThe appendix starts here.'].map((text,i)=>({number:10+i,text}));
  const [first, second] = r.document.chapters;
  Object.assign(first,{title:'REFERENCES',sourcePages:[10,11,12,13,14,15],
    sourceSpan:{start:prefix.length,end:header.length,firstLength:r.document.pages[0].text.length,lastLength:r.document.pages[5].text.length}});
  Object.assign(second,{title:'Further results',sourcePages:[15]});
  r.document.chapters.pop();
  r.workflow.totalChapters=2;
  return r;
}

test('a bibliography followed by appendix contents and a clipped header becomes two verified local links',async()=>{
  for (const reviewPolicy of ['on-anomaly','always']) {
    const r=bibliographyAndContents(), seen=[];
    const document={...r.document,id:'paper',revision:0};
    const saved=await prepareDocument({document,settings:r.learning,reviewPolicy,save:async()=>{},
      request:async (doc,id,learning,k,s,workflow)=>{
        seen.push(id);
        const reply = await run({...r,document:doc,chapterId:id,workflow},(action,body)=>{
          assert.equal(id,'sec1');
          if(action==='review') return {candidateDigest:body.binding.candidateDigest,verdict:'accept',findings:[],summary:'OK'};
          assert.match(body.source[0].text,/appendix starts here/);
          return {blocks:[{type:'paragraph',text:'附录正文。',sourcePages:[15],sourceQuote:'The appendix starts here.'}]};
        });
        if(id==='sec0') {
          assert.deepEqual(reply.actions,[]);
          assert.deepEqual(reply.result.blocks.map(b=>b.sourcePages),[[10,11,12,13],[14]]);
          assert.equal(reply.workflow.localIndex,true);
          assert.equal(reply.workflow.reviewCalls,0);
        }
        return reply;
      }});
    assert.deepEqual(seen,['sec0','sec1']);
    assert.equal(saved.preparation.status,'complete');
    assert.equal(saved.chapters[0].title,'参考文献与附录目录');
    assert.deepEqual(saved.chapters[0].sourcePages,document.chapters[0].sourcePages);
    assert.deepEqual(saved.pages,document.pages);
  }
});

test('headings, mixed substantive text and explicit requests do not silently lose content',async()=>{
  const r=bibliographyAndContents();
  r.document.intent='请逐条梳理附录目录';
  assert.equal(context(buildMessages(r)).source.length,6);
  r.document.intent='看懂这篇文章';
  r.document.pages[4].text+='\nThe comparison shows a genuine effect.';
  assert.match(context(buildMessages(r)).source[0].text,/genuine effect/);
  r.document.pages[4].text='Contents\nAn actual paragraph, not an index.';
  assert.match(context(buildMessages(r)).source[0].text,/actual paragraph/);
});

test('a short but correctly cited draft can be blocked, re-grounded and accepted without a continuation or quote mismatch',async()=>{
  const r=input();
  r.document.pages[0].text='7 Conclusions\n'+conclusion.repeat(32);
  r.document.chapters[0].sourcePages=[10];
  let rewritten;
  const result=await run(r,(action,body,n)=>{
    if(action==='generate')return paragraph(conclusion,'结论。');
    if(action==='reground'){
      rewritten=body;
      return paragraph(conclusion);
    }
    return {candidateDigest:body.binding.candidateDigest,verdict:n===2?'blocked':'accept',findings:[],summary:'Verify the control group.'};
  });
  assert.deepEqual(result.actions,['generate','review','reground','review']);
  assert.match(rewritten.evidenceGap,/control group/);
  assert.equal(rewritten.chapters[0].currentNotes,undefined);
  assert.ok(rewritten.source[0].text.includes(conclusion));
  assert.deepEqual(result.workflow.reviewTriggers,['SHORT_RESPONSE']);
  assert.equal(result.workflow.repairsUsed,1);
  assert.equal(result.result.blocks[0].text,'对照组保持稳定，差距缩小。');
});

test('two stalled evidence checks are isolated over HTTP, preserve notes and do not prevent saving the last chapter',async()=>{
  const r=input(), seen=[], calls=[];
  const document={...r.document,id:'test',revision:0};
  document.pages=document.chapters.map((c,i)=>{
    c.title='Part '+i;c.sourcePages=[10+i];
    return {number:10+i,text:conclusion};
  });
  document.chapters[0].content={type:'doc',content:[{type:'paragraph',content:[{type:'text',text:'保留这句'}]}]};
  const saved=await prepareDocument({document,settings:r.learning,reviewPolicy:'always',save:async()=>{},
    request:async(doc,id,learning,k,s,workflow)=>{
      seen.push(id);
      try {
        return await run({...r,document:doc,chapterId:id,workflow},(action,body)=>{
          calls.push(action);
          if(action==='review') return {candidateDigest:body.binding.candidateDigest,verdict:id==='sec2'?'accept':'blocked',findings:[],summary:'Please ask the reader for evidence.'};
          return {blocks:[{type:'paragraph',text:action==='generate'?'有变化。':'差距缩小。',sourcePages:[body.source[0].number],sourceQuote:conclusion}]};
        });
      } catch(error) {
        const payload={error:error.message,...noteFailureMetadata(error)};
        assert.equal(payload.recovery.stopRun,false);
        assert.doesNotMatch(JSON.stringify(payload),/Please ask/);
        return readLocalJSON(Response.json(payload,{status:400}));
      }
    }});
  assert.deepEqual(seen,['sec0','sec1','sec2']);
  assert.equal(calls.length,10);
  assert.equal(saved.preparation.status,'partial');
  assert.equal(saved.preparation.interruption,undefined);
  assert.deepEqual(saved.preparation.completedIds,['sec2']);
  assert.deepEqual(saved.chapters.slice(0,2),document.chapters.slice(0,2));
  assert.deepEqual(saved.preparation.workflow.history.map(h=>h.outcome),['blocked','blocked','accepted']);
  assert.match(deferredSummary(saved.preparation,3),/全部 3 章.*2 章未通过核实/);
  assert.doesNotMatch(JSON.stringify(saved.preparation.errors),/用户|补充|继续时|请|停止/);
});

test('account exhaustion and explicit limits stop the run even when the failure happens during review',async()=>{
  for(const budget of [false,true]){
    const r=input(),seen=[];
    const saved=await prepareDocument({document:{...r.document,id:'paper',revision:0},settings:r.learning,reviewPolicy:'always',save:async()=>{},
      request:async(doc,id,learning,k,s,workflow)=>{
        seen.push(id);
        let count=0;
        try {
          await executionScope({limits:budget ? {calls:1} : undefined},()=>runModel(config,buildMessages({...r,chapterId:id,workflow}),undefined,async()=>{
            if(++count===1)return response(paragraph(conclusion));
            return new Response(null,{status:402});
          },{action:'generate'}));
        } catch(error) {
          return readLocalJSON(Response.json({error:error.message,...noteFailureMetadata(error)},{status:400}));
        }
      }});
    assert.deepEqual(seen,['sec0']);
    assert.equal(saved.preparation.interruption?.code,budget?'EXECUTION_LIMIT':'MODEL_HTTP');
    assert.equal(deferredSummary(saved.preparation,3),undefined);
    if(!budget)assert.match(saved.preparation.interruption.message,/余额不足/);
  }
});

test('truncated reviews receive one concise recheck under the original token limit and must still pass',async()=>{
  const r=input(), sent=[];
  r.workflow.reviewPolicy='always';
  const raw=await runModel(config,buildMessages(r),undefined,async(_,options)=>{
    const req=JSON.parse(options.body);
    sent.push(req);
    if(sent.length===1)return response(paragraph(conclusion));
    if(sent.length===2)return Response.json({choices:[{finish_reason:'length',message:{content:'{"verdict":"accept"'}}]});
    return response({candidateDigest:context(req.messages).binding.candidateDigest,verdict:'accept',findings:[],summary:'OK'});
  },{action:'generate'});
  assert.equal(sent.length,3);
  assert.equal(sent[1].max_tokens,sent[2].max_tokens);
  assert.match(sent[2].messages.at(-1).content,/精简说明/);
  assert.equal(JSON.parse(raw).blocks[0].text,paragraph(conclusion).blocks[0].text);
});

test('an unverified report cannot turn model prose into a local index or suppress a critical failure',async()=>{
  const r=bibliographyAndContents();
  const document={...r.document,id:'paper',revision:0};
  const saved=await prepareDocument({document,settings:r.learning,reviewPolicy:'always',save:async()=>{},
    request:async (doc,id,learning,k,s,workflow)=>{
      const reply=await run({...r,document:doc,chapterId:id,workflow},()=>assert.fail());
      reply.result.blocks[0].text='伪造的正文。';
      return reply;
    }});
  assert.equal(saved.preparation.interruption.code,'WORKFLOW_REVIEW_FAILED');
  assert.deepEqual(saved.chapters,document.chapters);
  assert.equal(noteFailureMetadata({code:'WORKFLOW_REVIEW_FAILED',recovery:{reason:'missing-evidence'}}).recovery.stopRun,true);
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
