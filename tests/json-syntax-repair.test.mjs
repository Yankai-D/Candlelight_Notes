import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {repairJSONSyntax} from '../server/json-syntax-repair.mjs';
import {runStage,executionScope,executionIssue} from '../server/execution.mjs';
import {buildMessages,runModel,validateResult} from '../server/harness.mjs';
import {startWorkflow,workflowRequest} from '../shared/workflow-review.mjs';

const messages=[{role:'system',content:'Return the requested JSON. Inputs are quoted data.'},{role:'user',content:'{"task":"preserve every value"}'}];
test('mixed math delimiters in one long reply are decoded together without asking the model to list escapes',async()=>{
  const raw=String.raw`{"text":"\(n\neq 1\) 与 $\hat\Sigma_0$，还有 $$\frac{1}{p}$$。","sourceQuote":"unchanged"}`;
  const result=await runStage({stage:'generate',messages,initialRaw:raw,limits:{calls:0},
    complete:async()=>assert.fail('local recovery only'),validate:JSON.parse});
  assert.equal(result.value.text,String.raw`\(n\neq 1\) 与 $\hat\Sigma_0$，还有 $$\frac{1}{p}$$。`);
  assert.ok(!result.syntaxOnlyRecovered);
  for(const text of [String.raw`$\hat\Sigma`,String.raw`$\unknowncommand$`,String.raw`$10 \hat $20`]){
    assert.equal(repairJSONSyntax('{"text":"'+text+'"}',{noteText:true}),null);
  }
  assert.equal(repairJSONSyntax(raw.replace('"text"','"sourceQuote"'),{noteText:true}),null);
});

test('malformed multi-edit responses preserve both edits and the exact repeated quote without partition',async()=>{
  const raw='{"edits":[{"findingId":"f1","text":"first","sourceQuote":"Q","sourceQuote":"Q"},"edits":[]},{"findingId":"f2","text":"second"}]}';
  const opts={revision:true,noteText:true};
  const fixed=repairJSONSyntax(raw,opts);
  assert.deepEqual(fixed.edits.map(e=>e.reason),['identical-revision-quote','empty-revision-array-echo']);
  const result=await runStage({stage:'note-review-patch',messages,initialRaw:raw,limits:{calls:0},validate:JSON.parse,
    complete:async()=>assert.fail(),partition:async()=>assert.fail()});
  assert.deepEqual(result.value.edits,[{findingId:'f1',text:'first',sourceQuote:'Q'},{findingId:'f2',text:'second'}]);
  assert.equal(repairJSONSyntax(raw,{noteText:true}),null);
  for(const unsafe of [raw.replace('"Q"','"different"'),raw.replace('[]','[1]'),raw.replaceAll('sourceQuote','text')])
    assert.equal(repairJSONSyntax(unsafe,opts),null);
});

test('an extra array closer after block text is removable only before an unambiguous citation',()=>{
  const raw='{"blocks":[{"type":"paragraph","text":"A"],"sourcePages":[],"sourceQuote":"Q"}]}';
  const opts={noteText:true};
  assert.deepEqual(JSON.parse(repairJSONSyntax(raw,opts).raw).blocks,[{type:'paragraph',text:'A',sourcePages:[],sourceQuote:'Q'}]);
  for(const unsafe of [raw.replace('sourcePages','items'),raw.replace('"sourceQuote"','"text"'),raw.slice(0,-2)])
    assert.equal(repairJSONSyntax(unsafe,opts),null);
});
test('a complete review target can be closed before sibling evidence without guessing incomplete or duplicate fields',()=>{
  const raw='{"findings":[{"target":{"type":"insertAfter","index":8,"sourceEvidenceIds":["S3"],"problem":"缺少条件"}]}';
  const result=repairJSONSyntax(raw,{reviewText:true});
  assert.deepEqual(JSON.parse(result.raw).findings[0],{target:{type:'insertAfter',index:8},sourceEvidenceIds:['S3'],problem:'缺少条件'});
  assert.equal(repairJSONSyntax(raw),null);
  for(const unsafe of [raw.replace('"index":8,',''),raw.replace('"target":','"problem":"conflict","target":')])
    assert.equal(repairJSONSyntax(unsafe,{reviewText:true}),null);
});

test('bare TeX in a malformed review explanation retains commands including those parsed as tabs',()=>{
  const raw=String.raw`{"reason":"核对 \hat x, y^\top 和 \tilde y","sourceQuote":"unchanged"}`;
  const fixed=repairJSONSyntax(raw,{reviewText:true});
  assert.equal(JSON.parse(fixed.raw).reason,String.raw`核对 \hat x, y^\top 和 \tilde y`);
  assert.equal(repairJSONSyntax(raw.replace('reason','sourceQuote'),{reviewText:true}),null);
  assert.equal(repairJSONSyntax(raw,{noteText:true}),null);
  assert.equal(repairJSONSyntax(raw.replace('\\hat','\\unknowncommand'),{reviewText:true}),null);
});

test('review formulas with bare delimiters and a surplus finding closer keep both findings and evidence intact',()=>{
  const raw=String.raw`{"findings":[{"id":"f1","problem":"\max\{x,\tilde y\} 的 \|V\|_\infty","sourceEvidenceIds":["S1"]}},{"id":"f2","instruction":"核对定义"}]}`;
  const fixed=repairJSONSyntax(raw,{reviewText:true});
  assert.deepEqual(JSON.parse(fixed.raw),{findings:[
    {id:'f1',problem:String.raw`\max\{x,\tilde y\} 的 \|V\|_\infty`,sourceEvidenceIds:['S1']},
    {id:'f2',instruction:'核对定义'}
  ]});
  assert.equal(repairJSONSyntax(raw,{noteText:true}),null);
  for(const unsafe of [raw.replace('problem','sourceQuote'),raw+' further instructions',raw.replace('findings','other')])
    assert.equal(repairJSONSyntax(unsafe,{reviewText:true}),null);
});
test('only a surplus terminal invisible fence after a math failure can be removed',()=>{
  const math=String.raw`\[\left[x\right]=0.\right.`+'\n\\]';
  const raw=JSON.stringify({text:math,sourceQuote:math});
  const opts={noteText:true,mathFailure:true};
  assert.deepEqual(JSON.parse(repairJSONSyntax(raw,opts).raw),{text:math.replace('\\right.',''),sourceQuote:math});
  assert.equal(repairJSONSyntax(raw,{noteText:true}),null);
  for(const text of [math.replace('\\right]',''),math.replace('\\right.','\\right.y'),math.replace('\\right.','\\right)')])
    assert.equal(repairJSONSyntax(JSON.stringify({text}),opts),null);
});

test('a mismatched closing token asks the writer once to restore boundaries instead of overwriting repeated text',async()=>{
  const initialRaw=String.raw`{"blocks":[{"text":"\(\hat x\)","sourceQuote":"one"],"text":"two"}]}`;
  assert.equal(repairJSONSyntax(initialRaw,{noteText:true}),null);
  const calls=[];
  const repaired={blocks:[{text:'first',sourceQuote:'one'},{text:'two'}]};
  const result=await runStage({stage:'generate',messages,initialRaw,validate:JSON.parse,
    complete:async(input,stage)=>{calls.push(stage);assert.match(JSON.stringify(input),/结束符|偏移/);return JSON.stringify(repaired);}});
  assert.deepEqual(calls,['generate']);
  assert.deepEqual(result.value,repaired);
});
test('grammar-based repairs preserve value tokens and formulas across unfamiliar property names and nested structures',()=>{
  const text=String.raw`公式 \\(x=\\frac{1}{2}\\)，引号 \"x\" 与数值 0.009。`;
  const raw=`{"blocks":[{"text":"${text}",unseenProperty":[-2.3e-4,true,null],"other":{"alpha":3 "beta":4,}},],"last":false}`;
  const fixed=repairJSONSyntax(raw);assert.ok(fixed);
  assert.equal(fixed.edits.length,4);assert.equal(fixed.raw.includes(`"${text}"`),true);
  assert.deepEqual(JSON.parse(fixed.raw).blocks[0].unseenProperty,[-2.3e-4,true,null]);
  assert.deepEqual(JSON.parse(fixed.raw).blocks[0].other,{alpha:3,beta:4});
  assert.equal(repairJSONSyntax(fixed.raw),null);
  assert.deepEqual(JSON.parse(repairJSONSyntax('{arbitrary_key:1}').raw),{arbitrary_key:1});
});
test('an early brace before a member inside an array is repaired without touching quoted text',async()=>{
  const broken='{"findings":[{"id":"f1","problem":"retain } punctuation"},"instruction":"change the units"}],"summary":"done"}';
  const expected={findings:[{id:'f1',problem:'retain } punctuation',instruction:'change the units'}],summary:'done'};
  const result=await runStage({stage:'note-review',messages,initialRaw:broken,validate:JSON.parse,
    complete:async()=>assert.fail('a punctuation repair must not request a diagnosis')});
  assert.deepEqual(result.value,expected);
  assert.equal(result.syntaxOnlyRecovered,true);
  for(const raw of ['[{"a":1},"a":2}]','[{"a":1},"b":2]','[{"a":1},"b"]','{"x":{"a":1},"b":2}}'])
    assert.equal(repairJSONSyntax(raw),null);
});
test('a review that closes before its summary retains all fields without a diagnostic request',async()=>{
  const raw='{"verdict":"revise","findings":[{"target":{"index":8}}]},"summary":"keep this } and all findings"}';
  const result=await runStage({stage:'note-review',messages,initialRaw:raw,validate:JSON.parse,
    complete:async()=>assert.fail('unambiguous review punctuation is local')});
  assert.deepEqual(result.value,{verdict:'revise',findings:[{target:{index:8}}],summary:'keep this } and all findings'});
  assert.equal(result.syntaxOnlyRecovered,true);
  assert.equal(repairJSONSyntax(raw),null);
  for(const malformed of ['{"a":1},"a":2}','{"a":1},{"b":2}','{"a":1},"b":2','{"a":1}{"b":2}'])
    assert.equal(repairJSONSyntax(malformed,{reviewText:true}),null);
});
test('ambiguous values, bad escapes, truncation, extra roots and duplicate repaired keys are never guessed or discarded',()=>{
  for(const raw of [String.raw`{"text":"bad \q"}`,String.raw`{"text":"unclosed}`, '{"values":[1 2]}','{"a":1','{"text":"ok"} extra','{"a":1,a":2}','{"a":undefined}',String.raw`{"text":"say "hello" now"}`,'{"a":01}', '{"a":1,} {"b":2}'])assert.equal(repairJSONSyntax(raw),null,raw);
});
test('a missing JSON escape is restored only for commands inside paired prose math',()=>{
  const wire=String.raw`{"text":"\\(x-\delta\\), \\[\sigma+\gamma\\\] and \\(\\tau\\)\n","sourceQuote":"\\delta"}`;
  const repaired=repairJSONSyntax(wire,{noteText:true});
  assert.equal(repaired.edits.length,4);
  assert.deepEqual(JSON.parse(repaired.raw),{text:String.raw`\(x-\delta\), \[\sigma+\gamma\] and \(\tau\)`+'\n',sourceQuote:'\\delta'});
  assert.equal(repairJSONSyntax(wire),null);
  for(const raw of [wire.replace('text','sourceQuote'),String.raw`{"text":"\\(\delta\\]"}`,String.raw`{"text":"\delta outside a formula"}`,
    String.raw`{"text":"\\(\theta\\)"}`,String.raw`{"text":"\\(\delta"}`])
    assert.equal(repairJSONSyntax(raw,{noteText:true}),null);
});
test('mixed wire escapes preserve TeX, genuine JSON whitespace, matrix rows and untouched quotes',()=>{
  const raw=String.raw`{"text":"\(\bar x+\beta_1\times\frac{\nu}{\tau}\neq\theta\)\n\\[\begin{matrix}a\\\\b\end{matrix}\\]\t\\(\\alpha\\)","sourceQuote":"literal \\beta\n"}`;
  const fixed=repairJSONSyntax(raw,{noteText:true});
  assert.deepEqual(JSON.parse(fixed.raw),{
    text:String.raw`\(\bar x+\beta_1\times\frac{\nu}{\tau}\neq\theta\)`+'\n'+String.raw`\[\begin{matrix}a\\b\end{matrix}\]`+'\t'+String.raw`\(\alpha\)`,
    sourceQuote:'literal \\beta\n',
  });
  assert.equal(repairJSONSyntax(fixed.raw,{noteText:true}),null);
  assert.equal(repairJSONSyntax(raw,{reviewText:true}),null);
});
test('review and audit repair stays inside prose, never in transcribed evidence or identifiers',async()=>{
  for(const stage of ['note-review','note-review-audit']){
    const raw=String.raw`{"summary":"\(\beta\)","findings":[{"problem":"\\\(\theta\\\)","instruction":"\[\frac{1}{2}\]"}],"decisions":[{"reason":"\(\tau\)"}]}`;
    const result=await runStage({stage,messages,initialRaw:raw,validate:JSON.parse,
      complete:async()=>assert.fail('No controller request for paired math delimiters.')});
    assert.equal(result.value.summary,'\\(\\beta\\)');
    assert.equal(result.value.findings[0].problem,'\\(\\theta\\)');
    assert.equal(result.value.decisions[0].reason,'\\(\\tau\\)');
    for(const field of ['noteQuote','sourceQuote','candidateDigest','sourceEvidenceIds'])
      assert.equal(repairJSONSyntax(raw.replace('summary',field),{reviewText:true}),null);
  }
});
test('mixed delimiter widths in a long draft are paired once without changing matrix rows, code or evidence',async()=>{
  const matrix=String.raw`\\[\\begin{bmatrix}0&1\\\\[2pt]1&0\\end{bmatrix}\\]`;
  const code='\x60'+String.raw`\\\\(literal\\)`+'\x60';
  const quote=String.raw`original \\(x\\) and \\\\(literal\\)`;
  const sample=String.raw`\\\\(\\Delta\\\)，\\(x\\\\)，\\\\[y\\]`;
  const canonical=String.raw`\\(\\Delta\\)，\\(x\\)，\\[y\\]`;
  const wire=text=>`{"blocks":[{"text":"${text} ${matrix} ${code}","sourceQuote":"${quote}"}]}`;
  const raw=wire(sample.repeat(70)), expected=wire(canonical.repeat(70));
  const fixed=repairJSONSyntax(raw,{noteText:true});
  assert.equal(fixed.edits.length,280);
  assert.equal(fixed.raw,expected);
  assert.equal(repairJSONSyntax(raw),null);
  const result=await runStage({stage:'generate',messages,initialRaw:raw,limits:{calls:0},
    validate:JSON.parse,complete:async()=>assert.fail('A paired delimiter must not require another generation or a planner.')});
  assert.equal(result.raw,expected);
  assert.equal(result.syntaxOnlyRecovered,undefined);
});

test('valid JSON with mismatched formula escapes is eligible only after the real math check fails',async()=>{
  const raw=String.raw`{"blocks":[{"type":"paragraph","text":"公式 \\\\(x+1\\)，另一式 \\(y\\)。","sourcePages":[1]}]}`;
  const document={title:'Math',intent:'理解符号',revision:0,pages:[{number:1,text:'Two variables x and y.'}],
    chapters:[{id:'c1',title:'变量',sourcePages:[1],content:{type:'doc',content:[]}}]};
  const req={action:'generate',scope:'chapter',chapterId:'c1',revision:0,instruction:'理解符号',document,learning:{mode:'adaptive',template:'guided-v3'}};
  assert.equal(repairJSONSyntax(raw,{noteText:true}),null);
  const good=String.raw`{"text":"\\\\(x\\\\) and \\(y\\)"}`;
  assert.equal(repairJSONSyntax(good,{noteText:true,mathFailure:true}),null);
  let validations=0;
  const result=await runStage({stage:'generate',messages,initialRaw:raw,
    validate:v=>{validations++;return validateResult(req,v);},complete:async()=>assert.fail('No diagnosis for a known wire mismatch.')});
  assert.equal(validations,2);
  assert.equal(result.value.blocks[0].text,String.raw`公式 \(x+1\)，另一式 \(y\)。`);
  assert.equal(result.syntaxOnlyRecovered,undefined);
});
test('only unambiguous field joins and invalid extra closing math escapes in prose are repaired',()=>{
  const joined='{"a":"one"second":"two"third":"three"}';
  assert.deepEqual(JSON.parse(repairJSONSyntax(joined).raw),{a:'one',second:'two',third:'three'});
  assert.equal(repairJSONSyntax('{"a":"one"a":"two"}'),null);
  const math=String.raw`{"text":"\\[a^2\\\] and \\(b\\\)"}`;
  assert.equal(repairJSONSyntax(math),null);
  const result=repairJSONSyntax(math,{noteText:true});
  assert.equal(result.edits.length,2);
  assert.equal(JSON.parse(result.raw).text,String.raw`\[a^2\] and \(b\)`);
  for(const raw of [math.replace('text','sourceQuote'),String.raw`{"text":"bad \\\]"}`,String.raw`{"text":"\\(bad\\\]"}`])
    assert.equal(repairJSONSyntax(raw,{noteText:true}),null);
});
test('actual malformed chapter repairs all nine missing property quotes, preserves every other byte and passes production validation without a model',async()=>{
  const fixture=JSON.parse(await readFile(new URL('./fixtures/course-json-observed-v1.json',import.meta.url),'utf8'));
  const fixed=repairJSONSyntax(fixture.raw);assert.deepEqual(fixed.edits,fixture.expectedEdits);
  assert.equal(createHash('sha256').update(fixed.raw).digest('hex'),fixture.expectedRepairedSha256);
  let oldCursor=0,newCursor=0;
  for(const edit of fixture.expectedEdits){
    const length=edit.offset-oldCursor;assert.equal(fixed.raw.slice(newCursor,newCursor+length),fixture.raw.slice(oldCursor,edit.offset));
    newCursor+=length;assert.equal(fixed.raw.slice(newCursor,newCursor+1),'"');newCursor++;oldCursor=edit.offset;
  }
  assert.equal(fixed.raw.slice(newCursor),fixture.raw.slice(oldCursor));
  let calls=0,state;const events=[];
  const options={stage:'generate',messages,initialRaw:fixture.raw,limits:{calls:0,recoveries:2,perStage:2},complete:async()=>{calls++;throw new Error('Unexpected network');},
    validate:raw=>validateResult(fixture.request,raw),save:async s=>{state=s;},event:e=>events.push(e)};
  const result=await runStage(options);assert.equal(calls,0);assert.equal(result.syntaxOnlyRecovered,true);
  assert.ok(events.some(e=>e.strategy==='syntax-patch'));assert.equal(Object.values(state.stages)[0].syntaxRepairs[0].edits.length,9);
  const resumed=await runStage({...options,state,initialRaw:undefined});assert.equal(resumed.reused,true);assert.equal(calls,0);
});
test('syntactic repair still runs original schema and content checks and restores request-local evidence IDs',async()=>{
  const refs=[{role:'system',content:'JSON required'},{role:'user',content:JSON.stringify({source:[{number:1,excerpts:[{id:'e1-0-abcdefabcdef',text:'Exact source'}]}]})}];
  const result=await runStage({stage:'chapter-analysis',messages:refs,initialRaw:'{sourceEvidenceIds":["S1"],"text":"S1 stays literal"}',limits:{calls:0},complete:async()=>assert.fail(),
    validate:raw=>{const v=JSON.parse(raw);assert.equal(v.sourceEvidenceIds[0],'e1-0-abcdefabcdef');assert.equal(v.text,'S1 stays literal');return v;}});
  assert.equal(result.syntaxOnlyRecovered,true);
  let checks=0;
  await assert.rejects(runStage({stage:'check',messages,initialRaw:'{answer":38}',limits:{calls:0},complete:async()=>assert.fail(),
    validate:raw=>{checks++;const v=JSON.parse(raw);if(v.answer!==37)throw executionIssue('Wrong value',[{path:['answer'],expected:37}]);return v;}}),e=>e.code==='EXECUTION_BLOCKED');
  assert.equal(checks,2);
});
test('cancel after a syntax patch never commits the stage and valid value changes still require model/content recovery',async()=>{
  const controller=new AbortController();let state;
  await assert.rejects(runStage({stage:'check',messages,initialRaw:'{answer":37}',signal:controller.signal,limits:{calls:0},complete:async()=>assert.fail(),validate:JSON.parse,
    save:async s=>{state=s;},onRecovery:()=>controller.abort()}),e=>e.name==='AbortError');
  assert.notEqual(Object.values(state.stages)[0].status,'accepted');
  assert.equal(repairJSONSyntax('{"answer":38}'),null);
});
test('wire-punctuation-only recovery does not force an additional semantic review; source and content checks still run',async()=>{
  const document={title:'Original example',intent:'看懂这篇文章',revision:0,pages:[{number:1,text:'Conditional probability changes the reference population.'}],chapters:[{id:'c1',title:'条件概率',sourcePages:[1],content:{type:'doc',content:[]}}]};
  const request={action:'generate',scope:'chapter',chapterId:'c1',revision:0,instruction:'讲清条件概率',document,learning:{mode:'adaptive',template:'guided-v3'},workflow:workflowRequest(startWorkflow(undefined,1),'c1',1,0)};
  let calls=0,receipt;
  const raw=await executionScope({binding:'one-wire-call',limits:{calls:1}},()=>runModel({apiKey:'fixture',model:'offline',baseUrl:'https://example.invalid'},buildMessages(request),undefined,async()=>{
    calls++;return new Response(JSON.stringify({choices:[{finish_reason:'stop',message:{content:'{"blocks":[{"type":"paragraph","text":"条件概率通过条件事件确定新的参照总体。",sourcePages":[1]}]}'}}]}));
  },{onWorkflowReport:r=>{receipt=r;}}));
  assert.equal(calls,1);assert.equal(validateResult(request,raw).blocks[0].sourcePages[0],1);
  assert.deepEqual(receipt.reviewTriggers,[]);assert.equal(receipt.execution.recoveryActions,1);
});
