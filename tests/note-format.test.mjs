import { test } from 'node:test';
import assert from 'node:assert/strict';
import { JSDOM } from 'jsdom';
import { createDemo } from '../src/demo.ts';
import { noteInline, noteBlocks, upgradeNoteFormat, NOTE_FORMAT } from '../shared/note-format.mjs';
import { parseMath } from '../shared/math-syntax.mjs';
import { renderMath } from '../shared/math.mjs';
import { renderNoteHTML, mathHTML } from '../shared/note-html.mjs';
import { buildMessages, validateResult, runModel } from '../server/harness.mjs';
import { applyResult, textOf, markdown } from '../shared/document.mjs';
import { printHTML } from '../server/print-document.mjs';
import { ensureNotebooks, selectNotebook, commitNotebook, restoreNotebookVersion } from '../shared/notebooks.mjs';
import { restoreBackup } from '../shared/backup.mjs';

const formula = String.raw`\frac{\hat m_t}{\sqrt{\hat v_t}+\epsilon}`;
const walk = node => [node, ...(node.content || []).flatMap(walk)];
const math = nodes => nodes.flatMap(walk).filter(node => node.type === 'math');
function request(action) {
  const document = createDemo(), chapter = document.chapters[0];
  return { action, scope: 'chapter', revision: document.revision, chapterId: chapter.id, anchorId: chapter.content.content[0].attrs.id, selection: '当前选区', instruction: '解释这一处', document };
}

test('CJK emphasis next to punctuation keeps neighboring spans, escaped stars, code and formulas intact',()=>{
  const text='**结论：**这一步要比较**误差（MAE）**和**“基线”**。**公式**：\\(x_i\\)。`**示例：**代码`';
  const html=renderNoteHTML({type:'doc',content:noteBlocks(text)});
  assert.ok(html.includes('<strong>结论：</strong>这一步要比较<strong>误差（MAE）</strong>和<strong>“基线”</strong>。<strong>公式</strong>：'));
  assert.ok(html.includes('<code>**示例：**代码</code>'));
  for(const next of ['AdamW','5%','α']) {
    const slip=renderNoteHTML({type:'doc',content:noteBlocks('**结论：**'+next)});
    assert.ok(slip.includes('<strong>结论：</strong>'+next),slip);
  }
  assert.ok(html.includes('math-render'));
  assert.ok(!noteInline('\\*\\*结论：\\*\\*文字').some(n=>n.marks));
  assert.equal(textOf({type:'doc',content:noteInline('**单边标记：留在这里')}),'**单边标记：留在这里');
});

test('existing v1 AI explanations can recover CJK bold without touching the author, code or previous snapshot',()=>{
  const raw='**结论：**这一步';
  const slip=origin=>({type:'explanation',attrs:{id:origin,origin,title:'**标题**'},content:[
    {type:'paragraph',attrs:{id:'p-'+origin},content:[{type:'text',text:raw},{type:'text',text:raw,marks:[{type:'code'}]}]}]});
  const doc={...createDemo(),noteFormatVersion:1,generatedAt:30};
  doc.chapters[0].content.content=[slip('ai'),slip('user')];
  const copy=structuredClone(doc);
  const fixed=upgradeNoteFormat(doc);
  const [ai,user]=fixed.chapters[0].content.content;
  assert.equal(ai.attrs.title,'标题');
  assert.equal(ai.attrs.id,'ai');
  assert.match(renderNoteHTML(ai),/<strong>结论：<\/strong>这一步<code>\*\*结论：\*\*这一步<\/code>/);
  assert.deepEqual(user,slip('user'));
  assert.equal(fixed.generatedAt,30);
  assert.deepEqual(fixed.versions[0].chapters,copy.chapters);
  assert.equal(upgradeNoteFormat(fixed),fixed);
  assert.deepEqual(doc,copy);
});

test('a submitted nested paragraph stays the insertion target, even with identical text elsewhere',()=>{
  const doc=createDemo(),chapter=doc.chapters[0];
  const nodes=['first','second','third'].map(id=>({type:'paragraph',attrs:{id},content:[{type:'text',text:'重复'}]}));
  chapter.content.content=[{type:'blockquote',attrs:{id:'quote'},content:nodes}];
  const request={action:'explain',documentId:doc.id,chapterId:chapter.id,anchorId:'quote',revision:doc.revision};
  const result={title:'说明',paragraphs:['纸条'],sourcePages:[]};
  const updated=applyResult(doc,request,result,'second');
  const contents=updated.chapters[0].content.content[0].content;
  assert.deepEqual(contents.map(c=>c.type),['paragraph','paragraph','explanation','paragraph']);
  assert.equal(contents[3].attrs.id,'third');
  assert.throws(()=>applyResult(doc,request,result,'gone'),/原段落/);
  assert.throws(()=>applyResult(doc,{...request,documentId:'another'},result,'first'),/切换笔记/);
});

test('one compiler accepts Markdown math variants and paired extra delimiter escapes without touching aligned row breaks', () => {
  const variants = [`\\(${formula}\\)`, `$${formula}$`, `\\\\(${formula}\\\\)`];
  for (const source of variants) {
    const nodes = noteInline(`**关键公式**：${source}，接着解释。`, [], { strict: true });
    assert.deepEqual(math(nodes), [{ type: 'math', attrs: { latex: formula, display: false } }]);
    assert.ok(nodes[0].marks.some(mark => mark.type === 'bold'));
  }
  const aligned = String.raw`\begin{aligned}a&=b+c\\d&=e\end{aligned}`;
  for (const source of [`\\[${aligned}\\]`, `$$${aligned}$$`, `\\\\[${aligned}\\\\]`, '```latex\n'+aligned+'\n```']) {
    const blocks = noteBlocks(source, {}, { strict: true });
    assert.equal(math(blocks).length, 1);
    assert.equal(math(blocks)[0].attrs.latex, aligned);
    assert.equal(math(blocks)[0].attrs.display, true);
    assert.match(renderMath(aligned, true).svg, /mtable/);
  }
});

test('literal code, prices and escaped dollars survive while unclosed explicit math is rejected', () => {
  assert.throws(() => noteInline(String.raw`\\(x\)，解释文字 \(y\\)`, [], { strict: true }), /定界符/);
  const literal = '`\\(example\\)` and $20 and $30 and \\$50';
  const nodes = noteInline(literal, [], { strict: true });
  assert.equal(math(nodes).length, 0);
  assert.ok(nodes.some(n => n.marks?.some(m => m.type === 'code') && n.text === '\\(example\\)'));
  assert.equal(math(noteBlocks('```js\nconst s = "\\(x\\)";\n```', {}, { strict: true })).length, 0);
  for (const source of [String.raw`\(x+1`, String.raw`\[x\)`, '$$x+1', '$x', String.raw`\\(x\)`, String.raw`\frac{x}{y}`]) assert.throws(() => noteInline(source, [], { strict: true }), /定界符/);
  assert.equal(parseMath('价格 $20 和 $30').filter(n => n.type === 'math').length, 0);
  assert.throws(() => noteInline('\frac{x}{y}'.replace('\\f', '\f'), [], { strict: true }), /控制字符/);
});

test('source quotations render balanced MediaWiki TeX through the same math renderer without changing evidence', () => {
  const quote = String.raw`{\textstyle \gamma ^{j}\sum _{n=1}^{\infty }{\frac {\lambda ^{n-1}}{1-\lambda }}\cdot \left(\sum _{k=0}^{n-1}\gamma ^{k}R_{j+k}+\gamma ^{n}V^{\pi _{\theta }}(S_{j+n})-V^{\pi _{\theta }}(S_{j})\right)}` + '\n \n: TD(λ) learning, also known as GAE (generalized advantage estimate).[4]';
  const before=quote, blocks=noteBlocks(quote,{}, {source:true});
  assert.equal(math(blocks).length,1);assert.equal(math(blocks)[0].attrs.latex,quote.split('\n')[0]);assert.equal(math(blocks)[0].attrs.display,true);assert.equal(quote,before);
  const dom=new JSDOM(renderNoteHTML({type:'doc',content:blocks}));
  assert.equal(dom.window.document.querySelectorAll('.math-display svg').length,1);assert.equal(dom.window.document.querySelector('.math-invalid'),null);
  assert.match(dom.window.document.body.textContent,/TD\(λ\) learning/);assert.doesNotMatch(dom.window.document.body.textContent,/\\textstyle|\\frac/);dom.window.close();
  const inline=String.raw`A set {\displaystyle \{x_{i}\}} appears inline.`;
  assert.equal(math(noteBlocks(inline,{}, {source:true}))[0].attrs.display,false);
  assert.equal(math(noteBlocks(quote)).length,0,'compatibility is opt-in for source quotations');
  for(const literal of ['`'+quote.split('\n')[0]+'`','```text\n'+quote+'\n```',String.raw`{\textstyle \frac{x}{y}`,String.raw`plain {x_i} and {\frac{x}{y}}`]) assert.equal(math(noteBlocks(literal,{}, {source:true})).length,0);
  assert.throws(()=>noteBlocks(quote,{}, {strict:true}),/定界符/,'source compatibility does not loosen the model contract');
});

test('member-access dollars stay literal beside formulas in notes, inline explanations and print output', async () => {
  const source = String.raw`比较 sample(data$value) 与 data$group，summary(model)$statistic[1] 对应 \(F\)。对象表[1] 不变；frame[1]$estimate 对应 $x^2$，区间为 \[a < b\]。`;
  const expected = ['F', 'x^2', 'a < b'];
  const inline = noteInline(source, [], { strict: true });
  assert.deepEqual(math(inline).map(n => n.attrs.latex), expected);
  for (const action of ['generate', 'explain', 'rewrite', 'style']) {
    const input = request(action);
    const payload = action === 'generate' ? { blocks: [{ type: 'paragraph', text: source }] }
      : action === 'explain' ? { title: '代码与公式', paragraphs: [source], sourcePages: [1] }
        : action === 'rewrite' ? { text: source } : { edits: [{ id: input.anchorId, text: source }] };
    const result = validateResult(input, { ...payload, summary: '保留代码和公式。' });
    const nodes = result.rendering.blocks || result.rendering.inline || result.rendering.edits.flatMap(e => e.content);
    assert.deepEqual(math(nodes).map(n => n.attrs.latex), expected);
    const html = renderNoteHTML({ type: 'doc', content: [{ type: 'paragraph', content: inline }] });
    assert.match(html, /data\$value/);
    assert.match(html, /summary\(model\)\$statistic/);
    if (action === 'generate') {
      const printed = new JSDOM(await printHTML(applyResult(input.document, input, result)));
      assert.match(printed.window.document.body.textContent, /data\$value/);
      assert.equal(printed.window.document.querySelectorAll('.math-invalid').length, 0);
      printed.window.close();
    }
  }
  // Code recognition does not hide malformed explicit formulas or math dollars.
  for (const invalid of [String.raw`data$value 与 \(x`, 'data$value 与 $x_1', String.raw`summary(model)$value 与 \[x\)`]) {
    assert.throws(() => noteInline(invalid, [], { strict: true }), /定界符/);
  }
  assert.equal(math(noteInline('结果$x^2$。', [], { strict: true })).length, 1);
});

test('format recovery receives the exact field and syntax location without regenerating valid output', async () => {
  const input = request('generate'), source = String.raw`保留 data$value。坏公式 \(x`;
  const rejected = { blocks: [{ type: 'paragraph', text: '已有说明。' }, { type: 'paragraph', text: source }] };
  assert.throws(() => validateResult(input, rejected), error => {
    assert.deepEqual(error.issues[0].path, ['blocks', 1, 'text']);
    assert.equal(error.issues[0].offset, source.indexOf('\\('));
    assert.equal(error.issues[0].expected, '\\)');
    assert.match(error.issues[0].context, /data\$value/);
    return true;
  });
  const messages = buildMessages(input); let calls = 0;
  const fixed = { blocks: [rejected.blocks[0], { type: 'paragraph', text: source + String.raw`\)` }] };
  const raw = await runModel({ apiKey: 'offline', baseUrl: 'https://model.invalid', model: 'fixture' }, messages, undefined,
    async (_url, options) => {
      const body = JSON.parse(options.body); calls++;
      if (calls === 2) {
        const context = JSON.parse(body.messages.at(-1).content);
        assert.deepEqual(context.failure.issues[0].path, ['blocks', 1, 'text']);
        assert.equal(context.failure.issues[0].offset, source.indexOf('\\('));
        assert.match(context.failure.issues[0].context, /data\$value/);
      }
      return new Response(JSON.stringify({ choices: [{ message: { content: JSON.stringify(calls === 1 ? rejected : fixed) }, finish_reason: 'stop' }] }),
        { status: 200, headers: { 'content-type': 'application/json' } });
    });
  const result = validateResult(input, raw);
  assert.equal(calls, 2);
  assert.deepEqual(result.blocks[0], validateResult(input, fixed).blocks[0]);
  assert.deepEqual(math(result.rendering.blocks).map(n => n.attrs.latex), ['x']);
});

test('all harness actions return the same trusted node format and applying paper notes keeps its rendering unchanged', async () => {
  const source = `**重点**：\\\\(${formula}\\\\)，保持解释连贯。`;
  const outputs = {};
  for (const action of ['generate', 'explain', 'rewrite', 'style']) {
    const input = request(action);
    const raw = { summary: '格式统一', ...(action === 'generate' ? { blocks: [{ type: 'paragraph', text: source }] }
      : action === 'explain' ? { title: '理解更新幅度', paragraphs: [source], sourcePages: [1] }
        : action === 'rewrite' ? { text: source } : { edits: [{ id: input.anchorId, text: source }] }), rendering: { format: NOTE_FORMAT, inline: [{ type: 'text', text: 'untrusted' }] } };
    const result = validateResult(input, raw);
    assert.equal(result.rendering.format, NOTE_FORMAT);
    const nodes = result.rendering.blocks || result.rendering.inline || result.rendering.edits.flatMap(edit => edit.content);
    assert.deepEqual(math(nodes), [{ type: 'math', attrs: { latex: formula, display: false } }]);
    assert.doesNotMatch(JSON.stringify(result.rendering), /untrusted/);
    assert.match(buildMessages(input)[0].content, /reading-tree-note-v1/);
    outputs[action] = { input, result };
  }
  const { input, result } = outputs.explain;
  const updated = applyResult(input.document, input, result);
  const note = updated.chapters[0].content.content[1];
  const preview = renderNoteHTML({ type: 'doc', content: result.rendering.blocks });
  const dom = new JSDOM(await printHTML(updated));
  assert.equal(dom.window.document.querySelector('.paper-note-body').innerHTML, new JSDOM(preview).window.document.body.innerHTML);
  assert.equal(dom.window.document.querySelector('.paper-note-body .math-node').innerHTML, mathHTML(note.content[0].content.find(n => n.type === 'math').attrs));
  assert.ok(markdown(updated).includes(`\\(${formula}\\)`));
  assert.equal(textOf(note).includes('\\\\('), false);
});

test('invalid formula notation uses the existing bounded repair without committing broken output', async () => {
  const input = request('explain'); let calls = 0;
  const invalid = { title: '解释', paragraphs: [String.raw`定义 \(x^2`], sourcePages: [1], summary: '补充' };
  const fixed = { ...invalid, paragraphs: [String.raw`定义 \(x^2\)`] };
  const fetcher = async (_url, init) => {
    calls++;
    if (calls === 2) assert.match(JSON.parse(init.body).messages.at(-1).content, /定界符/);
    return new Response(JSON.stringify({ choices: [{ finish_reason: 'stop', message: { content: JSON.stringify(calls === 1 ? invalid : fixed) } }] }));
  };
  const raw = await runModel({ baseUrl: 'http://localhost', model: 'mock', apiKey: 'mock' }, buildMessages(input), undefined, fetcher);
  assert.equal(calls, 2);
  assert.equal(math(validateResult(input, raw).rendering.blocks).length, 1);
});

test('stored note compatibility preserves IDs, source, code, other editions and undo across backup', () => {
  let document = ensureNotebooks(createDemo());
  document = selectNotebook(document, 'adaptive');
  const content = document.chapters[0].content;
  content.content = [{ type: 'explanation', attrs: { id: 'personal-note', title: '保留我的纸条', origin: 'user', sourcePages: [1] }, content: [
    { type: 'paragraph', attrs: { id: 'paragraph', sourceQuote: String.raw`\\(original\\)` }, content: [{ type: 'text', text: `**重点** \\\\(${formula}\\\\)` }] },
    { type: 'paragraph', content: [{ type: 'text', text: String.raw`\(literal\)`, marks: [{ type: 'code' }] }] },
  ] }];
  const before = structuredClone(document);
  const updated = commitNotebook(upgradeNoteFormat(document, 123));
  assert.equal(updated.chapters[0].content.content[0].attrs.id, 'personal-note');
  assert.equal(updated.chapters[0].content.content[0].content[0].attrs.sourceQuote, before.chapters[0].content.content[0].content[0].attrs.sourceQuote);
  assert.deepEqual(updated.chapters[0].content.content[0].content[1], before.chapters[0].content.content[0].content[1]);
  assert.equal(math(updated.chapters[0].content.content).length, 1);
  assert.deepEqual(updated.pages, before.pages);
  assert.deepEqual(updated.notebooks.translation, before.notebooks.translation);
  assert.deepEqual(updated.versions[0].chapters, before.chapters);
  assert.equal(upgradeNoteFormat(updated), updated);
  const restored = restoreBackup(JSON.stringify({ format: 'reading-tree-v1', document: updated }));
  assert.equal(restored.noteFormatVersion, 1);
  const undone = restoreNotebookVersion(restored, restored.versions[0].chapters);
  assert.equal(upgradeNoteFormat(undone), undone);
  assert.deepEqual(document, before);
});
