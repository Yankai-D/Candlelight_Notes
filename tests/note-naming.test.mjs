import { test } from 'node:test';
import assert from 'node:assert/strict';
import { nameNote } from '../server/note-naming.mjs';
import { canNameWithoutModel, namingSample, namingStatus, setNoteName } from '../shared/note-naming.mjs';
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
const batchTitle='Batch Normalization: Accelerating Deep Network Training by Reducing Internal Covariate Shift';
const batchHeader=batchTitle.replace('Internal','\nInternal')+'\nSergey Ioffe\nChristian Szegedy\nAbstract\nTraining data.';

test('BatchNorm uses a verified title and byline without a model or network, even for a legacy automatic name',async()=>{
  const doc=ensureNotebooks({...createDemo(),demo:false,pages:[{number:1,text:batchHeader}],title:'imported',filename:'imported.pdf'});
  const old=setNoteName(doc,{kind:'method',title:'按小批量统计量归一化输入以加速训练',subtitle:batchTitle,originalTitle:batchTitle,provider:'原文'});
  assert.equal(canNameWithoutModel(old),true);
  const sample=namingSample(old), unexpected=async()=>assert.fail('unexpected call');
  const result=await nameNote(sample,unexpected,undefined,unexpected);
  assert.deepEqual(result,{kind:'method',title:'BatchNorm',subtitle:'ICML 2015：'+batchTitle,originalTitle:batchTitle,provider:'PMLR'});
  assert.deepEqual(await nameNote(sample),result);
  const updated=setNoteName(old,result);
  assert.equal(namingStatus(updated),'auto');
  assert.equal(storedDocumentSchema.parse(updated).naming.provider,'PMLR');
  assert.equal(setNoteName(updated,null).title,'imported');
  for(const field of ['filename','revision','pages','chapters','notebooks','id'])assert.equal(updated[field],doc[field]);
});

test('recognize split titles, publisher lines and classic community names without guessing from the notes',async()=>{
  for(const [header,name] of [
    ['Journal of Machine Learning Research 15 (2014) 1929-1958   Submitted 11/13; Published 6/14\nDropout: A Simple Way to Prevent Neural Networks from\nOverfitting\nNitish Srivastava','Dropout'],
    ['ImageNet Classification with Deep Convolutional Neural Networks Alex Krizhevsky','AlexNet'],
    ['Efficient Estimation of Word Representations in Vector Space\nTomáš Mikolov','word2vec'],
    ['arXiv:1502.03167v3 [cs.LG] 2 Mar 2015\n'+batchHeader,'BatchNorm'],
    ['Published as a conference paper at ICLR 2019\nD ECOUPLED W EIGHT D ECAY R EGULARIZATION\nIlya Loshchilov','AdamW'],
    ['Layer Normalization\nJimmy Lei Ba','LayerNorm'],
  ])assert.equal((await nameNote({...sample,header},undefined)).title,name);
  const conf=await nameNote({...sample,header:'Published in ICML 2015 (Oral)\n'+batchHeader},undefined);
  assert.equal(conf.subtitle,'ICML 2015 Oral：'+batchTitle);
  for(const header of [
    'Lecture on '+batchHeader, 'A Comparative Study\nMaria Lin\nAbstract\n'+batchHeader,
    'A Comparative Study\nReferences\n'+batchHeader, batchHeader.replace('Shift','Shift Revisited'),
    'Layer Normalization for Deep Networks\nJimmy Lei Ba', 'Layer Normalization\nOther Authors',
  ])await assert.rejects(nameNote({...sample,header},undefined),/连接模型/);
  await assert.rejects(nameNote({...sample,header:batchHeader,standalone:true},undefined),/连接模型/);
});

test('verified abstracts can supply missing aliases without a second model call or a note in the query',async()=>{
  const claim='动态路由减少重复计算';
  for(const index of ['OpenReview','Crossref']){
    let calls=0;
    const result=await nameNote({...sample,header:title+'\nMaria Lin\nAbstract\nRouting depends on the input.'},async()=>{
      calls++;
      return JSON.stringify({originalTitle:title,kind:'method',title:'动态路由',methodName:'',descriptor:claim});
    },undefined,async url=>{
      const lookup=new URL(url);
      assert.doesNotMatch(decodeURIComponent(url),/Lin|LayerCut|减少|路由/);
      if(index==='OpenReview'){
        const note=paper('ICLR 2021');
        note.content.abstract={value:'We propose Dynamic Routing Networks (DRN) to save computation.'};
        return response({notes:[note]});
      }
      if(!lookup.hostname.includes('crossref'))return response({notes:[]});
      return response({message:{items:[{type:'proceedings-article',title:[title],author:[{family:'Lin'}],
        'container-title':['Conference on Routing'],abstract:'<jats:p>We introduce <b>DRN</b> to save computation.</jats:p>'}]}});
    });
    assert.equal(result.title,'DRN · '+claim);
    assert.equal(result.provider,index);
    assert.equal(calls,1);
    assert.doesNotMatch(JSON.stringify(result),/jats|We introduce|We propose/);
  }
});

test('trust the newly introduced method, not a baseline or mismatched index result',async()=>{
  const claim='保留少量关键特征';
  for(const [original,abstract,methodName,name] of [
    ['FastGate: Learning Sparse Gates','We compare with BatchNorm.','','FastGate'],
    ['Sparse Feature Routing','We introduce Adaptive Feature Selection (AFS).','','AFS'],
    ['Sparse Feature Routing','We propose a new method called RouteNet.','','RouteNet'],
    ['Sparse Feature Routing','We call this model RouteNet.','','RouteNet'],
    ['Gradient Projection: Sparse Features','Projected features.','Gradient Projection','Gradient Projection'],
    ['Training Small Networks','We introduce an approach based on Batch Normalization (BN).','',''],
    ['Training Small Networks','We compare against ResNet and BatchNorm.','BatchNorm',''],
    ['Training Small Networks','We compare against a baseline called BatchNorm.','BatchNorm',''],
    ['Training Small Networks','Other Author showed a speedup with BatchNorm.','',''],
  ]){
    const item=paper('ICLR 2021',original,'Other Author');
    item.content.abstract={value:'We propose FalseName.'};
    const result=await nameNote({...sample,header:original+'\nMaria Lin\nAbstract\n'+abstract},
      answer({originalTitle:original,methodName,descriptor:claim}),undefined,async()=>response({notes:[item]}));
    assert.equal(result.title,name ? name+' · '+claim : claim);
    assert.equal(result.provider,'原文');
  }
  const plain=await nameNote(sample,answer({kind:'research',methodName:'',title:'神经网络的缩放规律',
    descriptor:'很长的描述'.repeat(9),framing:'analysis'}),undefined,offline);
  assert.equal(plain.title,'神经网络的缩放规律');
});

test('a full landmark citation in an abstract does not give the citing paper its name',async()=>{
  const cited={...sample,header:title+'\nMaria Lin\nAbstract\nWe compare to the method in '+batchHeader};
  const result=await nameNote(cited,answer({kind:'research',originalTitle:batchTitle,methodName:'BatchNorm',descriptor:'网络宽度影响归一化效果'}),
    undefined,async()=>assert.fail('do not send a cited title'));
  assert.equal(result.title,'网络宽度影响归一化效果');
  assert.equal(result.subtitle,'');
});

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
