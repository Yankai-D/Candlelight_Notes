import test from 'node:test';
import assert from 'node:assert/strict';
import { illustratedAtlas } from './fixtures/atlas-illustrated.mjs';
import { publicAtlas,ATLAS_WRITING_POLICY } from '../shared/knowledge-atlas.mjs';
import { atlasMessages } from '../server/knowledge-atlas/prompts.mjs';
import { figureInstruction } from '../shared/source-figures.mjs';
import { atlasBook } from '../shared/atlas-book.mjs';
import { paragraph,textOf } from '../shared/document.mjs';
import { figurePlan,figureNumbers } from '../shared/source-figures.mjs';
import { captionRegion,graphicBounds } from '../shared/pdf-figures.mjs';
import { printHTML } from '../server/print-document.mjs';

test('atlas writing and rewriting use the same visual rule only when the supplied evidence contains a figure',async()=>{
  const {job}=await illustratedAtlas();
  const context={area:job.plan.areas[0],writingPolicy:ATLAS_WRITING_POLICY,sources:job.research.A1.sources};
  for(const stage of ['synthesize','revise']){
    const input={...context,target:'topic',current:job.areas.A1.topics[0]};
    assert.ok(atlasMessages(stage,input)[0].content.includes(figureInstruction));
    assert.ok(!atlasMessages(stage,{...input,sources:[]})[0].content.includes(figureInstruction));
  }
});

test('book follows planned reading order, prints each relation once and keeps edited notes and slips',async()=>{
  const {job}=await illustratedAtlas();
  job.areas.A1.topics.reverse();
  job.notes.overview={revision:1,content:{type:'doc',content:[paragraph('编辑后的全景')]}};
  const book=atlasBook(publicAtlas(job));
  assert.deepEqual(book.chapters.map(c=>c.id),['overview','area/A1','topic/T1','topic/T1/detail/0','topic/T2','area/A2','relation/1','topic/T3','relation/0','references']);
  assert.equal(textOf(book.chapters[0].content),'编辑后的全景');
  assert.match(textOf(book.chapters[3].content),/蟒蛇的生活环境/);
  assert.match(textOf(book.chapters.at(-1).content),/自制图解/);
  assert.doesNotMatch(JSON.stringify(book),/仅用于交互验证|隐藏答案|\.pdf/);
  assert.throws(()=>atlasBook({...job,status:'running'}),/整理完成/);
});

test('atlas figures require matching evidence and an available source, independent of chapter order',async()=>{
  const {job,source}=await illustratedAtlas();
  const atlas=publicAtlas(job);
  const [item]=figurePlan(atlas,true);
  assert.equal(item.id,source.id);
  assert.equal(item.anchor,'topic/T1:0');
  assert.equal(item.digest,source.digest);
  assert.equal(item.number,'1');
  atlas.sources[0].importable=false;
  assert.deepEqual(figurePlan(atlas,true),[]);
  atlas.sources[0].importable=true;
  atlas.sources[0].pdf=false;
  assert.deepEqual(figurePlan(atlas,true),[]);
  atlas.sources[0].pdf=true;
  atlas.evidence[0].excerpts[0].quote='Figure 10: another plot';
  assert.deepEqual(figurePlan(atlas,true),[]);
  assert.deepEqual(figurePlan({...atlas,status:'paused'},true),[]);
});

test('adaptive blocks keep the source page and reject ambiguous bundle matches and fabricated numbers',()=>{
  const p=paragraph('图 1 中两组分数的排序不同。',{sourcePages:[3]});
  const doc={id:'m',title:'资料',pages:[{number:3,text:'Figure 1: Scores'}],chapters:[{
    id:'c',sourcePages:[3,4],content:{type:'doc',content:[p,paragraph('图 12'),paragraph('再看图 1',{sourcePages:[3]})]}
  }]};
  assert.deepEqual(figurePlan(doc),[{id:'m',source:'资料',pages:[3],number:'1',chapter:'c',anchor:p.attrs.id,after:0}]);
  Object.assign(doc.pages[0],{sourceId:'a',sourceTitle:'论文 A',sourcePage:8});
  doc.pages.push({number:4,sourceId:'b',sourceTitle:'课件 B',sourcePage:1,text:'Fig. 1: Rankings'});
  doc.chapters[0].content.content[2].attrs.sourcePages=[4];
  assert.deepEqual(figurePlan(doc).map(t=>[t.source,t.pages]),[['论文 A',[8]],['课件 B',[1]]]);
  doc.chapters[0].content.content=[paragraph('看图 1。'),paragraph('无需看图。',{sourceQuote:'图 1',sourcePages:[4]})];
  assert.deepEqual(figurePlan(doc),[]);
  assert.deepEqual(figureNumbers('图 １，Fig. 1, Figure A2.3, 图 2-3'),['1','a2.3','2-3']);
});

test('reject prose references, duplicate captions, blank and rotated regions',()=>{
  const page={width:800,height:1200,rotation:0};
  const line={x:70,y:470,h:16,right:500,text:'Figure 2: Accuracy'};
  const region=captionRegion([line],page,'2');
  assert.equal(region.caption,line.text);
  assert.equal(captionRegion([line,line],page,'2'),null);
  assert.equal(captionRegion([line],{...page,rotation:90},'2'),null);
  assert.equal(captionRegion([{...line,text:'Figure 2 shows a decrease.'}],page,'2'),null);
  assert.equal(captionRegion([{...line,text:'图 2 展示了本次实验的结果。'}],page,'2'),null);
  assert.equal(graphicBounds(region,new Uint8Array(region.width*region.height*4)),null);
});

test('print escapes figure labels and ignores stale paragraph anchors',async()=>{
  const {job}=await illustratedAtlas(),book=atlasBook(publicAtlas(job));
  const fig={chapter:'topic/T1',after:0,anchor:'topic/T1:0',image:'data:image/jpeg;base64,/9j/',page:2,caption:'<script>bad()</script>',source:'A & B'};
  book.figures=[fig,{...fig,anchor:'old',caption:'wrong paragraph'}];
  const html=await printHTML(book);
  assert.match(html,/&lt;script&gt;bad\(\)&lt;\/script&gt;/);
  assert.match(html,/A &amp; B · 第 2 页/);
  assert.doesNotMatch(html,/wrong paragraph|<script>bad/);
});
