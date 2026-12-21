// Run with the project's Electron binary. Use a disposable profile and a
// hidden print window, never the installed application or its workspace.
import { app } from 'electron';
import assert from 'node:assert/strict';
import { mkdtempSync,writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { renderDesktopPDF } from '../../desktop/pdf.mjs';
import { illustratedAtlas } from '../fixtures/atlas-illustrated.mjs';
import { publicAtlas } from '../../shared/knowledge-atlas.mjs';
import { atlasBook } from '../../shared/atlas-book.mjs';
import { paragraph } from '../../shared/document.mjs';
import { PDFDocument } from 'pdf-lib';

app.setPath('userData',mkdtempSync(join(tmpdir(),'atlas-pdf-')));
app.disableHardwareAcceleration();
// Rendering destroys each hidden window. Stay alive for the next specimen.
app.on('window-all-closed',()=>{});
function report(value){
  if(process.env.PANGZHU_TEST_OUTPUT)writeFileSync(join(process.env.PANGZHU_TEST_OUTPUT,'desktop-pdf.json'),JSON.stringify(value));
}
report({status:'starting'});
setTimeout(()=>{console.error('Desktop PDF smoke test timed out');app.exit(1)},70000).unref();
app.whenReady().then(async()=>{
  const {job}=await illustratedAtlas();
  const book=atlasBook(publicAtlas(job));
  const render=async()=>{
    const data=await renderDesktopPDF(book,{articleWidth:920,viewportWidth:1440,fontSize:17,theme:'sage'});
    const pdf=await PDFDocument.load(data);
    assert.equal(pdf.getPageCount(),1);
    const {width,height}=pdf.getPage(0).getSize();
    assert.ok(height<14400&&height>width*2);
    console.log('Electron PDF',width,height);
    return height;
  };
  const short=await render();
  report({status:'short',short});
  book.chapters[0].content.content.push(...Array.from({length:400},(_,i)=>paragraph('段落 '+i+' 保留细节。'.repeat(36))));
  const long=await render();
  assert.ok(long>short*2);
  const paragraphs=Array.from({length:370},(_,i)=>paragraph('Boundary-'+i+' 连续长文保留每一段正文。'));
  const note={title:'末页测试',chapters:[{id:'c',title:'正文',sourcePages:[1],content:{type:'doc',content:paragraphs}}]};
  const bytes=await renderDesktopPDF(note,{articleWidth:920,viewportWidth:1440,fontSize:17,theme:'sage'});
  const pdf=await PDFDocument.load(bytes);
  assert.equal(pdf.getPageCount(),2);
  const last=pdf.getPage(1), lastHeight=last.getSize().height;
  assert.ok(pdf.getPage(0).getSize().height>12000 && lastHeight>100 && lastHeight<5000);
  assert.ok(!last.node.Annots()?.size());
  report({status:'complete',short,long,pages:1,noteLastHeight:lastHeight});
  app.exit(0);
}).catch(error=>{report({error:String(error)});console.error(error);app.exit(1)})
