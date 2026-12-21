import { confirmedAudit } from './support/review-audit.mjs';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createDemo } from '../src/demo.ts';
import { buildMessages, runModel, validateResult } from '../server/harness.mjs';
import { buildNoteReview, normalizeReviewProtocol, validateNoteReview, noteReviewTriggers } from '../server/note-review.mjs';
import { reviewEvidence, applyReviewEvidenceRepair } from '../server/review-evidence.mjs';
import { applyReviewAudit, buildReviewAudit } from '../server/note-review-audit.mjs';
import { stageExchange, compactReviewContext } from '../server/evidence-exchange.mjs';
import { sourceQuoteLocator } from '../server/source-references.mjs';
import { startWorkflow, workflowRequest } from '../shared/workflow-review.mjs';
import { preparationErrors } from '../shared/note-recovery.mjs';
import { prepareDocument } from '../shared/preparation.mjs';

const sourceText = 'Type I: reject a true null hypothesis. Type II: retain a false null hypothesis. PDF symbols: θ \uE020 0. 学习🕯️';
function fixture() {
  const document = createDemo();
  document.intent = '理解错误率控制';
  document.pages = [{ number: 31, sourcePage: 1, sourceTitle: 'Unit A', text: sourceText },
    { number: 213, sourcePage: 1, sourceTitle: 'Unit B', text: 'An independent reference with another original page 1.' }];
  document.chapters = [{ id: 'c1', title: '错误率', sourcePages: [31, 213], status: 'empty', content: { type: 'doc', content: [] } }];
  document.currentChapter = 'c1';
  const workflow = workflowRequest(startWorkflow(undefined, 1, 'always'), 'c1', 1, 0);
  const request = { action: 'generate', scope: 'chapter', composition: true, instruction: document.intent, revision: document.revision,
    chapterId: 'c1', document, learning: { mode: 'adaptive', template: 'guided-v3' }, workflow };
  const raw = { blocks: [{ type: 'paragraph', text: '第一类错误是没有拒绝错误的零假设。', sourcePages: [31], sourceQuote: sourceText },
    { type: 'paragraph', text: '这一段保留，讨论控制错误率的目的。', sourcePages: [213], sourceQuote: '' }] };
  return { request, raw, candidate: validateResult(request, raw) };
}
function findingReview(context, revise = true) {
  return { candidateDigest: context.binding.candidateDigest, verdict: revise ? 'revise' : 'accept',
    checks: ['goal', 'coverage', 'grounding', 'clarity'].map(dimension => ({ dimension, status: revise && dimension === 'grounding' ? 'issue' : 'pass' })),
    findings: revise ? [{ id: 'f1', dimension: 'grounding', target: { type: 'replace', index: 0 }, noteEvidenceId: context.blocks[0].evidenceId,
      sourceEvidenceIds: [context.source[0].excerpts[0].id], problem: '第一类与第二类错误混淆。', instruction: '只更正错误定义，保留其他内容。' }] : [],
    summary: revise ? '定义方向需要更正。' : '定义与原文一致。' };
}
const response = value => new Response(JSON.stringify({ choices: [{ finish_reason: 'stop', message: { content: JSON.stringify(value) } }] }));
const config = { baseUrl: 'https://api.deepseek.com', model: 'test-only', apiKey: 'test-only' };

test('physical PDF word breaks recover the original span only in an unambiguous cited source',()=>{
  const quote='the gradient accumulated in the network';
  const original='the gradient accu-\r\nmulated in the net- \n work';
  const locate=sourceQuoteLocator([{number:4,text:'Start. '+original+'.'},{number:5,text:original},
    {number:6,text:'the gradient accumulated in the net-work'}]);
  assert.equal(locate(quote,[4]),original);
  assert.equal(locate(quote,[5,4]),'');
  assert.equal(locate(quote,[6]),'');
  assert.equal(locate('the gradient accumulated outside the network',[4]),'');
  assert.equal(locate('network',[4]),'');
  assert.equal(sourceQuoteLocator([{number:1,text:'The expression is 150-\n100'}])('The expression is 150100',[1]),'');
  const {request,raw}=fixture();
  request.document.pages[0].text=original;
  raw.blocks[0].sourceQuote=quote;
  const bound=validateResult(request,raw);
  assert.equal(bound.blocks[0].sourceQuote,original);
  assert.deepEqual(noteReviewTriggers(request,bound,raw),[]);
  request.workflow.priorDiagnoses=['UNSUPPORTED_CLAIM'];
  assert.deepEqual(noteReviewTriggers(request,bound,raw),['ANALYSIS_RISK']);
  raw.blocks[0].sourceQuote='a claim not made by the paper';
  assert.deepEqual(noteReviewTriggers(request,validateResult(request,raw),raw),['SOURCE_QUOTE_MISMATCH']);
});

test('a missing-anchor review can restore references without extra calls or guessing unavailable excerpts',async()=>{
  const {request,raw}=fixture();
  request.document.pages[0].text=sourceText.repeat(8);
  request.workflow.reviewPolicy='on-anomaly';
  let calls=0;
  const candidate={blocks:raw.blocks.map(({text,type})=>({text,type}))};
  const result=JSON.parse(await runModel(config,buildMessages(request),undefined,async(_,options)=>{
    const {messages}=JSON.parse(options.body),ctx=JSON.parse(messages[1].content);
    if (++calls===1) return response(candidate);
    assert.equal(calls,2);
    assert.ok(ctx.reviewTriggers.includes('NO_SOURCE_ANCHORS'));
    assert.match(messages[0].content,/anchors/);
    return response({...findingReview(ctx,false),anchors:[
      {index:0,sourceEvidenceIds:[ctx.source[0].excerpts[0].id]},
      {index:1,sourceEvidenceIds:['S9999']},
    ]});
  }));
  assert.equal(calls,2);
  assert.deepEqual(result.blocks[0].sourcePages,[31]);
  assert.ok(request.document.pages[0].text.includes(result.blocks[0].sourceQuote) && result.blocks[0].sourceQuote.length);
  assert.deepEqual(result.blocks[1].sourcePages,[]);
  assert.deepEqual(result.blocks.map(b=>b.text),candidate.blocks.map(b=>b.text));
});

test('compact review omits exact repetitions only; writing samples and changed evidence survive where needed',()=>{
  const text='A sentence with an exact quote. '.repeat(30), prior='Earlier draft. '.repeat(30);
  const context={learning:{writingTemplate:{sample:'style sample',organization:'keep'}},
    blocks:[{index:5,text}],source:[{excerpts:[{id:'S1',text}]}],
    settledIssues:[{id:'issue-1',problem:'p',instruction:'i',status:'open'}],
    review:{findings:[{id:'f1',issueId:'issue-1',target:{index:5},sourceQuote:text,sourceEvidenceIds:['S1'],noteQuote:prior,problem:'p',instruction:'i'}]}};
  const projected=compactReviewContext(structuredClone(context),'note-review-audit');
  assert.equal(projected.review.findings[0].noteQuote,prior);
  assert.equal(projected.review.findings[0].sourceQuote,undefined);
  assert.equal(projected.source[0].excerpts[0].text,text);
  assert.equal(projected.settledIssues[0].findingId,'f1');
  assert.deepEqual(projected.learning.writingTemplate,{organization:'keep'});
  context.review.verifyEvidence=['f1'];
  assert.equal(compactReviewContext(structuredClone(context),'note-review-audit').review.findings[0].sourceQuote,text);
  assert.equal(compactReviewContext(structuredClone(context),'note-review-patch').learning.writingTemplate.sample,'style sample');
});

test('review annotations retain instructions, reject conflicting evidence and never override the verdict',()=>{
  const {request,candidate}=fixture(),exchange=stageExchange(buildNoteReview(request,candidate),'note-review');
  const context=JSON.parse(exchange.messages[1].content), draft=findingReview(context);
  const f=draft.findings[0];
  f.sourceEvidenceIdsNote=f.sourceEvidenceIds.join(', ');
  f.instructionNote='只修改原段。';
  draft.summary_note='';
  const normalize=()=>normalizeReviewProtocol(request,exchange.restore(JSON.stringify(draft))).value;
  const accepted=validateNoteReview(request,candidate,normalize());
  assert.equal(accepted.verdict,'revise');
  assert.match(accepted.findings[0].instruction,/只修改原段/);
  f.sourceEvidenceIdsNote='S999';
  assert.throws(()=>validateNoteReview(request,candidate,normalize()));
  delete f.sourceEvidenceIdsNote;
  draft.summary_note='另有未解决的事实问题';
  assert.throws(()=>validateNoteReview(request,candidate,normalize()));
});

test('a contradictory follow-up is decided by the reviewer, not accepted or reconstructed by a planner',async()=>{
  const {request,raw}=fixture();
  let followups=0;
  await runModel(config,buildMessages(request),undefined,async(_,options)=>{
    const {messages}=JSON.parse(options.body),ctx=JSON.parse(messages[1].content),system=messages[0].content;
    if(system.startsWith('note-self-review-v1')){
      const schema=JSON.parse(system.split('\n').find(l=>l.startsWith('{"$schema":')));
      const wire=schema.anyOf?.[0]??schema;
      assert.equal(wire.properties.findings.items.properties.noteEvidenceId,undefined);
      assert.ok(wire.allOf.some(r=>r.if?.properties?.verdict?.const==='revise' && r.then.properties.findings.minItems===1));
      if(!ctx.revisionReview){
        const draft=findingReview(ctx);
        delete draft.findings[0].noteEvidenceId;
        return response(draft);
      }
      const next=findingReview(ctx,false);
      delete next.checks;
      next.resolutions=[{findingId:'f1',status:'resolved',reason:'核对过本次改动和原文的定义。'}];
      if(++followups===1) next.verdict='revise';
      else assert.match(messages.at(-1).content,/重新核对当前正文/);
      return response(next);
    }
    const audit=confirmedAudit(messages);
    if(audit)return response(audit);
    if(system.startsWith('note-review-patch-v1'))
      return response({candidateDigest:ctx.binding,edits:[{...raw.blocks[0],findingId:'f1',text:'第一类错误是拒绝真实的零假设。'}]});
    assert.doesNotMatch(system,/execution-recovery-plan/);
    return response(raw);
  },{action:'generate'});
  assert.equal(followups,2);
});

test('an enum retry cannot corrupt other proven locations or suppress independent audit',async()=>{
  const {request,raw}=fixture();
  let checkpoint;
  let attempts=0,verified=0,audited=0;
  const corrected=['第一类错误是拒绝真实的零假设。','错误率控制应指定比较范围。'];
  const result=JSON.parse(await runModel(config,buildMessages(request),undefined,async(_,options)=>{
    const {messages}=JSON.parse(options.body),ctx=JSON.parse(messages[1].content),system=messages[0].content;
    if(system.startsWith('note-self-review-v1')){
      if(ctx.revisionReview)return response(findingReview(ctx,false));
      const draft=findingReview(ctx);
      draft.findings.push({...draft.findings[0],id:'f2',target:{type:'replace',index:1},noteEvidenceId:ctx.blocks[1].evidenceId,
        problem:'未指定比较范围。',instruction:'明确比较的范围。'});
      if(++attempts===1)draft.findings[0].dimension='unsupported-enum';
      else draft.findings[1].noteEvidenceId='n01-123456789abc';
      return response(draft);
    }
    const audit=confirmedAudit(messages);
    if(audit){audited=audit.decisions.length;return response(audit);}
    if(system.startsWith('note-review-patch-v1'))return response({candidateDigest:ctx.binding,
      edits:raw.blocks.map((block,i)=>({...block,findingId:'f'+(i+1),text:corrected[i]}))});
    assert.doesNotMatch(system,/execution-recovery-plan/);
    return response(raw);
  },{action:'generate',saveCheckpoint:state=>{checkpoint=state;},onCompletion:e=>{if(e.normalizations?.some(n=>n.kind==='retained-verified-location'))verified++;}}));
  assert.equal(attempts,2);
  assert.equal(verified,1);
  assert.equal(audited,2);
  assert.deepEqual(result.blocks.map(b=>b.text),corrected);
  const resumed=await runModel(config,buildMessages(request),undefined,async()=>assert.fail('accepted location proof must survive resume'),
    {action:'generate',checkpoint});
  assert.deepEqual(JSON.parse(resumed).blocks,result.blocks);
});

test('the actual follow-up example and wire schema require one resolution per previous finding',()=>{
  const {request,candidate}=fixture();
  const initial=buildNoteReview(request,candidate);
  const prior=findingReview(JSON.parse(initial[1].content)).findings[0];
  const ids=['f2','f5'];
  const previous={findings:ids.map(id=>({...prior,id})),changeMap:ids.map(findingId=>({findingId,currentIndices:[0]}))};
  const review=buildNoteReview(request,candidate,[],previous);
  const before=structuredClone(review);
  const lines=stageExchange(review,'note-review').messages[0].content.split('\n');
  const example=JSON.parse(lines.find(l=>l.startsWith('只输出 JSON：')).split('：')[1].split('。')[0]);
  assert.deepEqual(example.resolutions.map(r=>r.findingId),ids);
  const schema=JSON.parse(lines.find(l=>l.startsWith('{"$schema":')));
  const resolutions=(schema.anyOf?.[0]??schema).properties.resolutions;
  assert.deepEqual(resolutions.items.properties.findingId.enum,ids);
  assert.equal(resolutions.minItems,2);
  assert.equal(resolutions.maxItems,2);
  assert.deepEqual(review,before);
  assert.doesNotMatch(stageExchange(initial,'note-review').messages[0].content.split('\n').find(l=>l.startsWith('只输出 JSON：')),/"resolutions"/);
});

test('audit can recover one explicitly identified span in the current evidence binding, never conflicting or missing verification',()=>{
  const {request,candidate}=fixture();
  request.document.pages[0].text=sourceText.repeat(23);
  const context=JSON.parse(buildNoteReview(request,candidate)[1].content);
  const review=validateNoteReview(request,candidate,findingReview(context));
  const ids=[...reviewEvidence(request).byId.keys()].slice(0,3);
  const wire=stageExchange(buildReviewAudit(request,candidate,review),'note-review-audit');
  const reason='原文（S1–S3）明确说明拒绝真实零假设和保留错误零假设的区别，正文的定义相反。';
  const check=(sourceEvidenceIds,overrides={},subject=review)=>applyReviewAudit(request,candidate,subject,
    wire.restore(JSON.stringify({candidateDigest:review.candidateDigest,decisions:[{findingId:'f1',verdict:'confirm',reason,sourceEvidenceIds,...overrides}]})));
  for (const refs of [[],['S1','S2','3']]){
    const out=check(refs);
    assert.deepEqual(out.audit.decisions[0].sourceEvidenceIds,ids);
    assert.equal(out.audit.normalizations[0].kind,'explicit-audit-range');
    assert.equal(out.review.verdict,'revise');
  }
  for(const [refs,overrides,subject] of [
    [['S1','S2','4']], [['1','2','3']], [[],{reason:reason+'另见 S4'}], [[],{reason:reason+reason}],
    [[],{reason:reason.replace('S1','S2')}],[[],{reason:reason.replace('S3','S99')}],
    [[],{verdict:'dismiss'}], [[],{}, {...review,verifyEvidence:['f1']}],
  ])assert.throws(()=>check(refs,overrides,subject),{code:'REVIEW_AUDIT_CONTRACT'});
});

test('duplicate local finding labels do not overwrite separate issues or previous revision IDs',()=>{
  const {request,candidate}=fixture();
  const draft=findingReview(JSON.parse(buildNoteReview(request,candidate)[1].content));
  draft.findings.push({...draft.findings[0],priorFindingId:'f1',problem:'第二个问题'}, {...draft.findings[0],id:'f2'});
  const {value}=normalizeReviewProtocol(request,draft);
  assert.deepEqual(value.findings.map(f=>f.id),['f1','f3','f2']);
  assert.equal(value.findings[1].priorFindingId,'f1');
  assert.equal(value.findings[1].problem,'第二个问题');
  assert.equal(draft.findings[1].id,'f1');
});

test('broken review separators and redundant glyph transcriptions go directly to an independent evidence check', async()=>{
  const {request,raw}=fixture(), sequence=[],events=[];
  const result=JSON.parse(await runModel(config,buildMessages(request),undefined,async(_,options)=>{
    const {messages}=JSON.parse(options.body), context=JSON.parse(messages[1].content);
    const system=messages[0].content;
    if(system.startsWith('note-self-review-v1')){
      sequence.push('review');
      if(context.revisionReview)return response(findingReview(context,false));
      const review=findingReview(context);
      Object.assign(review.findings[0],{sourceQuote:'Incorrect hand transcription.',sourcePages:[213]});
      const content=JSON.stringify(review).replace(',"sourceQuote":','sourceQuote":').replace(',"sourcePages":','sourcePages":');
      return Response.json({choices:[{finish_reason:'stop',message:{content}}]});
    }
    const audit=confirmedAudit(messages);
    if(audit){
      sequence.push('audit');
      assert.deepEqual(context.review.verifyEvidence,['f1']);
      assert.equal(context.review.findings[0].sourceQuote,sourceText);
      assert.deepEqual(context.review.findings[0].sourcePages,[31]);
      const d=audit.decisions[0];
      d.verdict='refine';d.refinement={problem:'定义颠倒。',instruction:'更正拒绝的方向。',sourceEvidenceIds:d.sourceEvidenceIds};
      return response(audit);
    }
    if(system.startsWith('note-review-patch-v1')){
      sequence.push('revise');
      assert.equal(context.review.findings[0].sourceQuote,sourceText);
      return response({candidateDigest:context.binding,edits:[{...raw.blocks[0],findingId:'f1',text:'第一类错误是拒绝真实的零假设。'}]});
    }
    assert.ok(!system.startsWith('execution-recovery-plan-v1'));
    sequence.push('generate');return response(raw);
  },{action:'generate',onCompletion:event=>events.push(event)}));
  assert.deepEqual(sequence,['generate','review','audit','revise','review']);
  assert.ok(events.some(e=>e.strategy==='syntax-patch'));
  assert.equal(result.blocks[0].text,'第一类错误是拒绝真实的零假设。');
});

test('required audit references strengthen only the outbound schema and preserve checkpoint messages',()=>{
  const {request,candidate}=fixture();
  const review=validateNoteReview(request,candidate,findingReview(JSON.parse(buildNoteReview(request,candidate)[1].content)));
  const messages=buildReviewAudit(request,candidate,review), original=structuredClone(messages);
  const wire=stageExchange(messages,'note-review-audit');
  const schema=JSON.parse(wire.messages[0].content.split('\n').find(line=>line.startsWith('{"$schema":')));
  const decision=schema.anyOf[0].properties.decisions.items;
  assert.ok(decision.required.includes('sourceEvidenceIds'));
  assert.equal(decision.properties.sourceEvidenceIds.minItems,1);
  assert.equal(decision.properties.sourceEvidenceIds.default,undefined);
  assert.deepEqual(messages,original);
});

test('a missing source reference is checked by the mandatory auditor, without consulting a planner or inferring IDs from prose',async()=>{
  const {request,raw,candidate}=fixture(), sequence=[];
  let writerFinding;
  const draft=findingReview(JSON.parse(buildNoteReview(request,candidate)[1].content));
  draft.findings[0].sourceEvidenceIds=[];
  assert.throws(()=>validateNoteReview(request,candidate,draft), error=>{
    assert.deepEqual(error.issues[0].path,['findings',0,'sourceEvidenceIds']);
    return error.code==='REVIEW_EVIDENCE_INVALID';
  });
  const audit={candidateDigest:draft.candidateDigest,decisions:[{findingId:'f1',verdict:'confirm',
    reason:'The reference needs to be independently selected for this factual claim.',sourceEvidenceIds:[]}]};
  const pending={...draft,verifyEvidence:['f1']};
  for(const ids of [[],['S99'],['e1-0-invalid']]){
    audit.decisions[0].sourceEvidenceIds=ids;
    assert.throws(()=>applyReviewAudit(request,candidate,pending,audit),{code:'REVIEW_AUDIT_CONTRACT'});
  }
  const result=JSON.parse(await runModel(config,buildMessages(request),undefined,async(_,options)=>{
    const {messages}=JSON.parse(options.body), context=JSON.parse(messages[1].content);
    const system=messages[0].content;
    if(system.startsWith('note-self-review-v1')){
      sequence.push('review');
      if(context.revisionReview)return response(findingReview(context,false));
      const review=findingReview(context);
      review.findings[0].sourceEvidenceIds=[];
      review.findings[0].problem+='请核对来源 S2。';
      return response(review);
    }
    const decision=confirmedAudit(messages);
    if(decision){
      sequence.push('audit');
      assert.deepEqual(context.review.verifyEvidence,['f1']);
      assert.deepEqual(context.review.findings[0].sourceEvidenceIds,[]);
      assert.equal(context.review.findings[0].sourceQuote,'');
      decision.decisions[0].sourceEvidenceIds=[context.source[0].excerpts[0].id];
      return response(decision);
    }
    if(system.startsWith('note-review-patch-v1')){
      sequence.push('revise');
      writerFinding=context.review.findings[0];
      return response({candidateDigest:context.binding,edits:[{...raw.blocks[0],findingId:'f1',text:'第一类错误是拒绝真实的零假设。'}]});
    }
    assert.ok(!system.startsWith('execution-recovery-plan-v1'));
    sequence.push('generate');return response(raw);
  },{action:'generate'}));
  assert.deepEqual(sequence,['generate','review','audit','revise','review']);
  assert.equal(writerFinding.sourceQuote,sourceText);
  assert.deepEqual(writerFinding.relatedFindings[0].sourcePages,[31]);
  assert.equal(result.blocks[0].text,'第一类错误是拒绝真实的零假设。');
});

test('missing citations, missing resolutions and mismatched change positions share one targeted followup',async()=>{
  const {request,raw}=fixture(), sequence=[];
  let instruction;
  await runModel(config,buildMessages(request),undefined,async(_,options)=>{
    const {messages}=JSON.parse(options.body), context=JSON.parse(messages[1].content);
    if(messages[0].content.startsWith('note-self-review-v1')){
      sequence.push('review');
      if(!context.revisionReview)return response(findingReview(context));
      if(messages.length>2){
        instruction=JSON.parse(messages.at(-1).content).instruction;
        return response(findingReview(context,false));
      }
      const followup=findingReview(context);
      Object.assign(followup.findings[0],{priorFindingId:'f1',sourceEvidenceIds:[],
        target:{type:'replace',index:1},noteEvidenceId:context.blocks[1].evidenceId});
      return response(followup);
    }
    const decision=confirmedAudit(messages);
    if(decision){sequence.push('audit');return response(decision);}
    if(messages[0].content.startsWith('note-review-patch-v1')){
      sequence.push('revise');
      return response({candidateDigest:context.binding,edits:[{...raw.blocks[0],findingId:'f1',text:'第一类错误是拒绝真实的零假设。'}]});
    }
    sequence.push('generate');return response(raw);
  },{action:'generate'});
  assert.deepEqual(sequence,['generate','review','audit','revise','review','review']);
  assert.match(instruction,/resolutions/);
  assert.match(instruction,/f1.*sourceEvidenceIds/);
  assert.match(instruction,/目标段 1.*修改位置 \[0\]/);
});

test('receiving a missing resolution then a conflicting status is forward progress without a diagnostic call',async()=>{
  const {request,raw}=fixture(), instructions=[];
  await runModel(config,buildMessages(request),undefined,async(_,options)=>{
    const {messages}=JSON.parse(options.body), context=JSON.parse(messages[1].content);
    if(messages[0].content.startsWith('note-self-review-v1')){
      if(!context.revisionReview)return response(findingReview(context));
      if(messages.length>2) instructions.push(JSON.parse(messages.at(-1).content).instruction);
      if(instructions.length===2)return response(findingReview(context,false));
      const review=findingReview(context);
      review.findings[0].priorFindingId='f1';
      if(instructions.length)review.resolutions=[{findingId:'f1',status:'resolved',reason:'已核对定义与原文完全一致。'}];
      return response(review);
    }
    const decision=confirmedAudit(messages);
    if(decision)return response(decision);
    if(messages[0].content.startsWith('note-review-patch-v1'))
      return response({candidateDigest:context.binding,edits:[{...raw.blocks[0],findingId:'f1',text:'第一类错误是拒绝真实的零假设。'}]});
    assert.doesNotMatch(messages[0].content,/execution-recovery-plan/);
    return response(raw);
  },{action:'generate'});
  assert.equal(instructions.length,2);
  assert.match(instructions[1],/已收到逐项 resolutions/);
});

test('only a unique actual change can tie a new clarity defect to a resolved factual edit',()=>{
  const {request}=fixture();
  const prior={findings:[{id:'f1',dimension:'grounding'}],changeMap:[{findingId:'f1',currentIndices:[0]}]};
  const issue={id:'f2',priorFindingId:'f1',dimension:'clarity',target:{type:'replace',index:0},
    sourceEvidenceIds:['S1'],noteEvidenceId:'B1',problem:'修订后的定义缺少判断条件。'};
  const review={verdict:'revise',resolutions:[{findingId:'f1',status:'resolved'}],findings:[issue]};
  const normalized=normalizeReviewProtocol(request,review,prior).value;
  assert.deepEqual(normalized.findings[0].introducedBy,['f1']);
  assert.equal(normalized.findings[0].priorFindingId,undefined);
  assert.ok(normalized.findings[0].instruction.includes(issue.problem));
  assert.deepEqual(normalized.resolutions,review.resolutions);
  for(const changeMap of [[{findingId:'f1',currentIndices:[1]}],[...prior.changeMap,{findingId:'f3',currentIndices:[0]}]]){
    const finding=normalizeReviewProtocol(request,review,{...prior,changeMap}).value.findings[0];
    assert.equal(finding.introducedBy,undefined);
    assert.equal(finding.priorFindingId,'f1');
  }
});

test('a partial edit keeps valid work, asks only for the missing target and rechecks the combined result',async()=>{
  const {request,raw}=fixture(),targets=[];
  const corrected=['第一类错误是拒绝真实的零假设。','控制错误率需要指定比较范围。'];
  const result=JSON.parse(await runModel(config,buildMessages(request),undefined,async(_,options)=>{
    const {messages}=JSON.parse(options.body),ctx=JSON.parse(messages[1].content),system=messages[0].content;
    if(system.startsWith('note-self-review-v1')){
      if(ctx.revisionReview){
        assert.deepEqual(ctx.blocks.map(b=>b.text),corrected);
        return response(findingReview(ctx,false));
      }
      const review=findingReview(ctx);
      review.findings.push({...review.findings[0],id:'f2',target:{type:'replace',index:1},
        noteEvidenceId:ctx.blocks[1].evidenceId,problem:'范围不明确。',instruction:'明确比较范围。'});
      return response(review);
    }
    const audit=confirmedAudit(messages);
    if(audit){audit.decisions[0].refinement=null;return response(audit);}
    if(system.startsWith('note-review-patch-v1')){
      targets.push(ctx.review.findings.map(f=>f.id));
      const i=targets.length-1;
      const part={candidateDigest:ctx.binding,invalid:null,edits:[{...raw.blocks[i],findingId:'f'+(i+1),text:corrected[i]}]};
      if (i) return response(part);
      // Both a wire typo and an omitted target must be handled in one pass.
      const content=JSON.stringify(part).replace(',"invalid":','invalid":');
      return Response.json({choices:[{finish_reason:'stop',message:{content}}]});
    }
    assert.ok(!system.startsWith('execution-recovery-plan-v1'));
    return response(raw);
  },{action:'generate'}));
  assert.deepEqual(targets,[['f1','f2'],['f2']]);
  assert.deepEqual(result.blocks.map(b=>b.text),corrected);
});

test('review evidence preserves complete PDF text, glyphs and distinct cross-file source IDs', () => {
  const { request } = fixture();
  request.document.pages[0].text = `${'x'.repeat(799)}🕯️ ${sourceText.repeat(60)}`;
  const evidence = reviewEvidence(request);
  for (const [index, page] of evidence.source.entries()) {
    assert.equal(page.excerpts.map(span => span.text).join(''), request.document.pages[index].text);
    assert.ok(page.excerpts.every(span => span.text.length <= 800 && !/[\uD800-\uDBFF]$/.test(span.text)));
    assert.ok(page.excerpts.every(span => evidence.byId.get(span.id).page === page.number));
  }
  assert.deepEqual(reviewEvidence(request).source, evidence.source);
  assert.notEqual(evidence.source[0].excerpts[0].id, evidence.source[1].excerpts[0].id);
});

test('review resolves selected evidence itself and rejects foreign, stale, duplicate or contradictory evidence', () => {
  const { request, candidate } = fixture(), context = JSON.parse(buildNoteReview(request, candidate)[1].content);
  const original = findingReview(context), resolved = validateNoteReview(request, candidate, original);
  assert.equal(resolved.findings[0].sourceQuote, sourceText);
  assert.deepEqual(resolved.findings[0].sourcePages, [31]);
  assert.deepEqual(validateNoteReview(request, candidate, resolved), resolved);
  assert.equal(resolved.findings[0].noteQuote, candidate.blocks[0].text);
  for (const mutation of [
    r => { r.findings[0].target.index = 1; },
    r => { r.findings[0].noteEvidenceId = 'n0-stale'; },
    r => { r.findings[0].noteQuote = 'a rewritten formula'; },
  ]) {
    const invalid = structuredClone(original); mutation(invalid);
    assert.throws(() => validateNoteReview(request, candidate, invalid), /正文片段/);
  }
  for (const mutate of [
    r => { r.findings[0].sourceEvidenceIds = ['invented-id']; },
    r => { r.findings[0].sourceEvidenceIds.push(r.findings[0].sourceEvidenceIds[0]); },
    r => { r.findings[0].sourcePages = [1]; },
    r => { r.findings[0].sourceQuote = 'The model rewrote PDF symbols.'; },
  ]) {
    const invalid = structuredClone(original); mutate(invalid);
    assert.throws(() => validateNoteReview(request, candidate, invalid), { code: 'REVIEW_EVIDENCE_INVALID', findingId: 'f1' });
  }
  const changed = structuredClone(request); changed.document.pages[0].text += ' updated';
  assert.throws(() => validateNoteReview(changed, candidate, original), { code: 'REVIEW_EVIDENCE_INVALID' });
  const segment = structuredClone(request); segment.document.pages = [segment.document.pages[1]];
  assert.throws(() => validateNoteReview(segment, candidate, original), { code: 'REVIEW_EVIDENCE_INVALID' });
});

test('evidence-only repair cannot change the verdict, finding, note target or candidate binding', () => {
  const { request, candidate } = fixture(), context = JSON.parse(buildNoteReview(request, candidate)[1].content), review = findingReview(context);
  const failure = { findingId: 'f1' }, valid = { candidateDigest: review.candidateDigest, edits: [{ findingId: 'f1', sourceEvidenceIds: review.findings[0].sourceEvidenceIds }] };
  const repaired = applyReviewEvidenceRepair(review, valid, failure);
  assert.equal(repaired.verdict, review.verdict);
  assert.deepEqual(repaired.findings[0].target, review.findings[0].target);
  assert.equal(repaired.findings[0].problem, review.findings[0].problem);
  for (const patch of [
    { ...valid, verdict: 'accept' }, { ...valid, candidateDigest: 'a'.repeat(64) }, { ...valid, edits: [] },
    { ...valid, edits: [{ ...valid.edits[0], findingId: 'f2' }] },
    { ...valid, edits: [{ ...valid.edits[0], instruction: 'Delete the problem' }] },
    { ...valid, edits: [valid.edits[0], valid.edits[0]] },
  ]) assert.throws(() => applyReviewEvidenceRepair(review, patch, failure));
});

test('an altered PDF quote is repaired as evidence, then the real content error is patched and rechecked within budget', async () => {
  const { request, raw } = fixture(), phases = [], events = []; let reviews = 0, report;
  const corrected = { ...raw.blocks[0], text: '第一类错误是拒绝真实的零假设；第二类错误是没有拒绝错误的零假设。' };
  const result = JSON.parse(await runModel(config, buildMessages(request), undefined, async (_, options) => {
    const messages = JSON.parse(options.body).messages, context = JSON.parse(messages[1].content), system = messages[0].content;
    const audit = confirmedAudit(messages); if (audit) return response(audit);
    if (system.startsWith('execution-recovery-plan-v1')) {
      phases.push('diagnose');
      assert.equal(context.failure.code,'REVIEW_EVIDENCE_INVALID');
      return response({failureId:context.failureId,strategy:'patch',targetDigest:context.toolState.targetDigest,
        operations:[{op:'set',path:['findings',0,'sourceQuote'],expected:sourceText.replace('\uE020','='),value:sourceText}]});
    }
    if (system.startsWith('note-self-review-v1')) {
      phases.push('review'); const review = findingReview(context, ++reviews <= 1);
      if (reviews === 1) {
        delete review.findings[0].sourceEvidenceIds;
        review.findings[0].sourcePages = [31];
        review.findings[0].sourceQuote = sourceText.replace('\uE020', '=');
      }
      return response(review);
    }
    if (system.startsWith('note-review-patch-v1')) {
      phases.push('patch');
      assert.equal(context.review.findings[0].sourceQuote, sourceText);
      return response({ candidateDigest: context.binding, changes: [{ findingId: 'f1', blocks: [corrected] }] });
    }
    phases.push('generate'); return response(raw);
  }, { action: 'generate', onWorkflowReport: value => { report = value; }, onCompletion: event => events.push(event) }));
  assert.deepEqual(phases, ['generate', 'review', 'diagnose', 'patch', 'review']);
  assert.equal(report.repairsUsed, 1); assert.equal(report.execution.recoveryActions, 1); assert.equal(report.outcome, 'accepted'); assert.equal(report.reviewCalls, 3);
  assert.equal(result.blocks[0].text, corrected.text);
  assert.deepEqual(result.blocks[1], validateResult(request, raw).blocks[1]);
  assert.ok(events.some(event => event.stage === 'note-review' && event.status === 'recovering'));
});

test('unresolvable evidence records the exact validator reason and stops without losing the finding or looping', async () => {
  const { request, raw } = fixture(), events = []; let calls = 0;
  await assert.rejects(runModel(config, buildMessages(request), undefined, async (_, options) => {
    calls++; const messages = JSON.parse(options.body).messages, context = JSON.parse(messages[1].content);
    const audit = confirmedAudit(messages); if (audit) return response(audit);
    if (messages[0].content.startsWith('note-review-evidence-repair-v1'))
      return response({ candidateDigest: context.binding, edits: [{ findingId: 'f1', sourceEvidenceIds: ['unknown'] }] });
    if (messages[0].content.startsWith('note-self-review-v1')) {
      const review = findingReview(context); review.findings[0].sourceEvidenceIds = ['unknown']; return response(review);
    }
    return response(raw);
  }, { action: 'generate', onCompletion: event => events.push(event) }), error => error.code === 'WORKFLOW_REVIEW_FAILED' && error.workflow.repairsUsed === 0);
  assert.equal(calls, 7);
  assert.ok(events.some(event => event.status === 'validation-failed' && event.code === 'REVIEW_EVIDENCE_INVALID'));
});

test('generation and patch format recover without consuming the content correction budget or restarting prose', async () => {
  const { request, raw } = fixture(), events = []; let generates = 0, patches = 0, reviews = 0, calls = 0, report;
  const malformed = content => new Response(JSON.stringify({ choices: [{ finish_reason: 'stop', message: { content } }] }));
  const corrected = { ...raw.blocks[0], text: '第一类错误是拒绝真实的零假设。' };
  const result = JSON.parse(await runModel(config, buildMessages(request), undefined, async (_, options) => {
    calls++; const messages = JSON.parse(options.body).messages, context = JSON.parse(messages[1].content), system = messages[0].content;
    const audit = confirmedAudit(messages); if (audit) return response(audit);
    if (system.startsWith('execution-recovery-plan-v1')) return response({failureId:context.failureId,strategy:'repair',
      cause:'修订返回含一个完整 JSON 后的多余内容。',instruction:'按原修订目标返回一个合法 JSON 对象，保留正确的修订内容。'});
    if (system.startsWith('note-self-review-v1')) return response(findingReview(context, reviews++ === 0));
    if (system.startsWith('note-review-patch-v1')) {
      const patch = { candidateDigest: context.binding, changes: [{ findingId: 'f1', blocks: [corrected] }] };
      if (++patches === 1) return malformed(JSON.stringify(patch) + ',{"findingId":"f2"}');
      assert.equal(JSON.parse(messages.at(-1).content).execution, 'stage-recovery-v1');
      assert.match(messages.at(-1).content, /Unexpected non-whitespace character/);
      return response(patch);
    }
    return ++generates === 1 ? malformed('{"blocks":[}') : response(raw);
  }, { action: 'generate', onCompletion: event => events.push(event), onWorkflowReport: value => { report = value; } }));
  assert.equal(calls, 8); assert.equal(generates, 2); assert.equal(patches, 2); assert.equal(reviews, 2);
  assert.equal(report.repairsUsed, 1); assert.equal(report.execution.recoveryActions, 2); assert.equal(report.outcome, 'accepted');
  assert.equal(result.blocks[0].text, corrected.text);
  assert.equal(result.blocks[1].text, raw.blocks[1].text);
  assert.ok(events.some(event => event.stage === 'note-review-patch' && event.status === 'validation-failed'));
});

test('older internal stop messages offer the available resume action without mutating stored diagnostics',()=>{
  const message='当前步骤需要补充信息或处理外部问题；阶段检查点已保存。';
  const preparation={errors:{c1:message,c2:'读取原文失败。'},currentErrorIds:['c1']};
  const {current,previous}=preparationErrors(preparation);
  assert.match(current[0][1],/继续未完成部分/);
  assert.doesNotMatch(current[0][1],/补充信息|检查点/);
  assert.equal(preparation.errors.c1,message);
  assert.deepEqual(previous,[['c2','读取原文失败。']]);
});

test('a persistently fabricated patch cannot bypass reference checks through recovery', async () => {
  const { request, raw } = fixture(); let calls = 0;
  await assert.rejects(runModel(config, buildMessages(request), undefined, async (_, options) => {
    calls++; const messages = JSON.parse(options.body).messages, context = JSON.parse(messages[1].content);
    const audit = confirmedAudit(messages); if (audit) return response(audit);
    if (messages[0].content.startsWith('note-self-review-v1')) return response(findingReview(context));
    if (messages[0].content.startsWith('note-review-patch-v1'))
      return response({ candidateDigest: context.binding, changes: [{ findingId: 'f1', blocks: [{ ...raw.blocks[0], sourcePages: [999] }] }] });
    return response(raw);
  }, { action: 'generate' }), error => error.code === 'WORKFLOW_REVIEW_FAILED' && error.workflow.repairsUsed === 1);
  assert.equal(calls, 9);
});

test('preparation distinguishes this attempt from inherited errors, including legacy records and ordinary failures', async () => {
  const { request } = fixture();
  const errors = Object.fromEntries(Array.from({ length: 8 }, (_, i) => [`c${i + 1}`, i ? '旧页码错误' : '本轮审查错误']));
  const state = startWorkflow(undefined, 8);
  const legacy = { errors, workflow: state, interruption: { chapterId: 'c1' } };
  assert.deepEqual(preparationErrors(legacy).current, [['c1', errors.c1]]);
  assert.equal(preparationErrors(legacy).previous.length, 7);
  assert.equal(preparationErrors({ errors, workflow: startWorkflow(state, 8) }).current.length, 0);
  let latest = { ...request.document, preparation: { startedAt: 1, settings: request.learning, completedIds: [], status: 'partial', errors: { c1: 'old' } } };
  const controller = new AbortController();
  await prepareDocument({ document: latest, settings: request.learning, getLatest: () => latest, save: async doc => { latest = doc; },
    request: async () => { throw new Error('Connection failed'); } });
  assert.deepEqual(latest.preparation.currentErrorIds, ['c1']);
  assert.deepEqual(preparationErrors(latest.preparation).current, [['c1', 'Connection failed']]);
  controller.abort();
  await prepareDocument({ document: latest, signal: controller.signal, getLatest: () => latest, save: async doc => { latest = doc; },
    request: async () => { assert.fail('No request after cancellation'); } });
  assert.equal(preparationErrors(latest.preparation).current.length, 0);
  assert.equal(preparationErrors(latest.preparation).previous.length, 1);
  await prepareDocument({ document: latest, getLatest: () => latest, save: async doc => { latest = doc; }, request: async () => fixture().candidate });
  assert.equal(latest.preparation.status, 'complete');
  assert.deepEqual(preparationErrors(latest.preparation), { current: [], previous: [] });
});
