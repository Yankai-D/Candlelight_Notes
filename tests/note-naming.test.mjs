import { test } from 'node:test';
import assert from 'node:assert/strict';
import { nameNote } from '../server/note-naming.mjs';
import { namingSample, namingStatus, setNoteName } from '../shared/note-naming.mjs';
import { storedDocumentSchema } from '../shared/backup.mjs';
import { createDemo } from '../src/demo.ts';
import { ensureNotebooks, selectNotebook } from '../shared/notebooks.mjs';
import { paragraph } from '../shared/document.mjs';
import { organizationInput, treeFingerprint } from '../shared/study-tree.mjs';

const title = 'Scaling Decisions in Small Networks';
const sample = { header: title + '\nMaria Lin\nAbstract\nWe introduce LayerCut.', excerpts: 'LayerCut 减少了网络层数。', standalone: false };
const answer = changes => async () => JSON.stringify({ kind: 'method', originalTitle: title, title:'LayerCut', descriptor:'减少网络层数', ...changes });
const response = json => ({bytes: Buffer.from(JSON.stringify(json))});
const paper = (venue, titleText = title, author = 'Maria Lin') => ({content:{ title:{value:titleText}, venue:{value:venue},
  venueid:{value:'dblp.org/conf/ICLR/2021'}, authors:{value:[author]} }});
const offline = async () => { throw new Error('offline'); };
const annotated='LayerCut · 减少网络层数';

test('a split small-caps PDF title and its publication line survive missing model metadata and a failed index',async()=>{
  const original='High-dimensional Analysis of Synthetic Data Selection';
  const header='Published as a conference paper at ICLR 2026 \nH IGH - DIMENSIONAL   A NALYSIS OF   S YNTHETIC   D ATA \nS ELECTION \nParham Rezaei 1 , Filip Kovačević 1\nA BSTRACT\nModel details.';
  const input={...sample,header};
  const suggest=answer({kind:'research',originalTitle:'',title:'合成数据选择:协方差匹配',
    framing:'analysis',approach:'协方差匹配',subject:'合成数据选择',methodName:'',descriptor:'协方差匹配有助于筛选合成数据'});
  const local=await nameNote(input,suggest,undefined,offline);
  assert.equal(local.title,'基于协方差匹配的合成数据选择分析');
  assert.equal(local.subtitle,'ICLR 2026：'+original.toUpperCase());
  assert.equal(local.provider,'原文');
  const make=(label,year='2026')=>{
    const result=paper(label,original,'Parham Rezaei');
    result.content.venueid.value='ICLR.cc/'+year+'/Conference';
    return result;
  };
  const resolved=await nameNote(input,suggest,undefined,async url=>{
    assert.equal(new URL(url).searchParams.get('term'),'"'+original.toUpperCase()+'"');
    return response({notes:[make('ICLR 2025 Poster','2025'),make('ICLR 2026'),make('ICLR 2026 Oral')]});
  });
  assert.equal(resolved.title,local.title);
  assert.equal(resolved.subtitle,'ICLR 2026 Oral：'+original);
  assert.equal(resolved.provider,'OpenReview');
  const named=setNoteName({...createDemo(),demo:false},resolved);
  assert.equal(setNoteName(named,local).subtitle,resolved.subtitle);
  assert.equal(setNoteName(named,{...local,subtitle:'ICLR 2027：'+local.originalTitle}).subtitle,'ICLR 2027：'+local.originalTitle);
  assert.equal(setNoteName(named,{...local,originalTitle:title,subtitle:'ICLR 2026：'+title}).subtitle,'ICLR 2026：'+title);
});

test('publication evidence is local to the article, not an arbitrary venue mention, submission or workshop',async()=>{
  for(const label of ['Under review as a conference paper at ICLR 2026','Accepted at ICLR 2026 Workshop',
    'Submitted to ICML 2025','References to ICLR 2026 Oral','Not accepted at ICML 2025']){
    const result=await nameNote({...sample,header:label+'\n'+sample.header},answer(),undefined,offline);
    assert.equal(result.subtitle,title);
  }
  for(const [header,venue] of [['Published as a conference paper at\nICLR 2026','ICLR 2026'],
    ['Accepted at ICML 2025 (Spotlight)','ICML 2025 Spotlight'],['Published in NeurIPS 2024','NeurIPS 2024']]){
    const result=await nameNote({...sample,header:header+'\n'+sample.header},answer({originalTitle:''}),undefined,async()=>response({notes:[paper('ICLR 2021 Poster')]}));
    assert.equal(result.subtitle,venue+'：'+title);
  }
  assert.equal((await nameNote({...sample,header:'No title information'},answer({kind:'research',originalTitle:''}),undefined,offline)).subtitle,'');
  const afterAbstract=await nameNote({...sample,header:sample.header+'\nPublished as a conference paper at ICLR 2026'},answer(),undefined,offline);
  assert.equal(afterAbstract.subtitle,title);
});

test('only the landmark work itself may use its bare name, and new names require support in the source',async()=>{
  for(const [originalTitle,name] of [['Attention Is All You Need','Transformer'],
    ['Deep Residual Learning for Image Recognition','ResNet'],['Decoupled Weight Decay Regularization','AdamW']]){
    const result=await nameNote({...sample,header:originalTitle+'\nMaria Lin\nAbstract\nNew method.'},
      answer({originalTitle,kind:'research',title:'方法：论点',methodName:''}),undefined,offline);
    assert.equal(result.title,name);
    assert.equal(result.subtitle,originalTitle);
  }
  const claim='剪去冗余层能降低推理开销';
  const named=await nameNote(sample,answer({kind:'research',methodName:'LayerCut',descriptor:'LayerCut：'+claim}),undefined,offline);
  assert.equal(named.title,'LayerCut · '+claim);
  const comparison=await nameNote({...sample,header:sample.header+' We propose a test based on ResNet.'},
    answer({kind:'research',title:'网络剪枝：计算开销',methodName:'ResNet',descriptor:claim}),undefined,offline);
  assert.equal(comparison.title,claim);
  await assert.rejects(nameNote(sample,answer({kind:'research',methodName:'',title:'主题：方法',descriptor:'方向:结论'}),undefined,offline),/保留原名/);
});

test('role and year require matching scholarly metadata, including legacy DBLP spellings', async () => {
  for (const venue of ['ICLR (Poster) 2021','ICLR 2021 poster','ICLR 2021 Oral','ICLR 2021']) {
    const urls = [];
    const result = await nameNote(sample,answer(),undefined,async url => {
      urls.push(new URL(url));return response({notes:[paper('ICLR 2021 Oral',title+' continued'),paper(venue)]});
    });
    assert.equal(result.title,annotated);
    assert.equal(result.subtitle, 'ICLR 2021'+(venue.includes('Oral')?' Oral':/poster/i.test(venue)?' Poster':'')+'：'+title);
    assert.equal(urls.length,1);assert.equal(urls[0].searchParams.get('term'),'"'+title+'"');
    assert.doesNotMatch(decodeURIComponent(urls[0].href),/Maria|LayerCut/);
  }
});

test('ambiguous publications, unaccepted submissions and a different author never supply a venue',async()=>{
  for(const note of [paper('ICLR 2021 Submission'),paper('ICLR 2021 Oral',title,'Max Smith'),paper('ICLR 2021 Poster',title+' II')]){
    const result=await nameNote(sample,answer(),undefined,async()=>response({notes:[note]}));
    assert.equal(result.subtitle,title);assert.equal(result.provider,'原文');
  }
  const fallback=await nameNote(sample,answer(),undefined,offline);
  assert.equal(fallback.subtitle,title);
  const workshop=paper('ICLR 2021 Oral');
  workshop.content.venueid.value='ICLR.cc/2021/Workshop/Example';
  const unrelated={...sample,header:sample.header.replace('Maria Lin','James White')};
  for(const [input,entry] of [[sample,workshop],[unrelated,paper('ICLR 2021 Poster')]]) {
    const result=await nameNote(input,answer(),undefined,async()=>response({notes:[entry]}));
    assert.equal(result.subtitle,title);
  }
});

test('survey dates come from the matching record, not a guessed year or related result',async()=>{
  const item={type:'journal-article',title:[title],author:[{family:'Lin'}],published:{'date-parts':[[2020]]},'container-title':['Journal of Learning']};
  const proposal=answer({kind:'survey',title:'Survey of RL (2024)'});
  const result=await nameNote(sample,proposal,undefined,async url=>url.includes('crossref')?
    response({message:{items:[{...item,title:[title+' Part II']},item]}}):response({notes:[]}));
  assert.equal(result.title,'Survey of RL (2020)');assert.equal(result.subtitle,'Journal of Learning 2020：'+title);
  assert.equal((await nameNote(sample,proposal,undefined,offline)).title,'Survey of RL');
});

test('no unsupported eponym, conference label or injected query enters the title',async()=>{
  const preprint=await nameNote({...sample,header:'Under review\\n'+sample.header},answer(),undefined,offline);
  assert.equal(preprint.title,'减少网络层数');
  const method=await nameNote(sample,answer({title:'ImaginaryNet'}),undefined,offline);
  assert.equal(method.title,'减少网络层数');
  let hits=0;
  for (const data of [sample,{...sample,standalone:true},{...sample,header:'Course Lecture'}]) {
    const result=await nameNote(data,answer({originalTitle:'Do not send this text',title:'ICLR poster: something'}),undefined,async()=>{hits++});
    assert.doesNotMatch(result.subtitle,/Do not send|ICLR/);
    assert.equal(result.title,'减少网络层数');
  }
  assert.equal(hits,0);
  await assert.rejects(nameNote(sample,async()=>'invalid'),/保留原名/);
  const controller=new AbortController();
  await assert.rejects(nameNote(sample,answer(),controller.signal,async()=>{controller.abort();throw Error('abort')}),{name:'AbortError'});
});

test('only completed books qualify, sampling omits annotations, file paths, goals, and other versions',()=>{
  const demo=createDemo(),document=ensureNotebooks({...demo,demo:false,filename:'source.pdf',title:'source',intent:'private goal',
    chapters:demo.chapters.map(c=>({...c,content:{type:'doc',content:[paragraph('public note '.repeat(250)),{type:'explanation',content:[paragraph('private question')]}]}}))});
  const other=selectNotebook(document,'adaptive');
  assert.equal(namingStatus(other),'new');
  const data=namingSample(other);
  assert.ok(data.excerpts.length<=2200 && data.header.length<=2000);
  assert.match(data.excerpts,/public note/);
  assert.equal(namingSample({...other,pages:[{text:'  '},{text:title}]}).header,title);
  assert.doesNotMatch(JSON.stringify(data),/private question|source\.pdf|private goal/);
  for(const flags of [{demo:true},{sourceState:'deferred'},{storageIssue:{missing:['pdf']}},{notebooks:undefined,preparation:{status:'partial'}},
    {notebooks:undefined,chapters:document.chapters.map(c=>({...c,status:'empty'}))}]) {
    assert.equal(namingSample({...document,...flags}),undefined);
  }
});

test('title metadata survives disk validation, versions and restore without changing source identity',async()=>{
  const document=ensureNotebooks({...createDemo(),demo:false,subtitle:'来源：https://example.org/paper',
    library:{id:'paper',label:'catalog',group:'Methods',order:0,year:'2021',authors:'Lin'}});
  const next=setNoteName(document,await nameNote(sample,answer(),undefined,offline));
  assert.equal(namingStatus(next),'auto');assert.equal(next.library.label,annotated);
  assert.ok(next.subtitle.includes('来源：https://example.org/paper'));
  for (const key of ['filename','revision','pages','chapters','notebooks','id']) assert.equal(document[key],next[key]);
  const loaded=storedDocumentSchema.parse(next);
  assert.equal(treeFingerprint([loaded]),treeFingerprint([document]));
  assert.equal(organizationInput([loaded]).documents[0].title,annotated);
  assert.equal(namingStatus(setNoteName(loaded,'Manual')),'manual');
  const renamed=setNoteName(setNoteName(loaded,'Manual'),await nameNote(sample,answer(),undefined,offline));
  assert.equal(setNoteName(renamed,null).title,'Manual');
  const original=setNoteName(loaded,null);
  assert.equal(original.title,document.title);assert.equal(original.subtitle,document.subtitle);assert.equal(original.library.label,'catalog');
});
