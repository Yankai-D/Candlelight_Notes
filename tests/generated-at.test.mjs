import test from 'node:test';
import assert from 'node:assert/strict';
import { ensureNotebooks, commitNotebook, selectNotebook, regenerateNotebook, restoreNotebookVersion } from '../shared/notebooks.mjs';
import { prepareDocument } from '../shared/preparation.mjs';
import { latestGeneration, orderLibraryDocuments, orderLibraryFolders } from '../shared/library.mjs';
import { folderOutline } from '../shared/folders.mjs';
import { restoreBackup } from '../shared/backup.mjs';
import { applyResult } from '../shared/document.mjs';
import { legacy } from './fixtures/merged-paper.mjs';

const run = async (doc, request=async()=>({blocks:[{type:'paragraph',text:'Generated'}]})) =>
  commitNotebook(await prepareDocument({document:doc,save:async()=>{},request}));
test('timestamp belongs to successful whole-notebook generation, including across editions and interrupted regeneration',async()=>{
  const book=legacy();
  assert.equal(latestGeneration(book),0);
  const prior=commitNotebook({...book,preparation:{...book.preparation,completedAt:25}});
  const next=regenerateNotebook(prior);
  assert.equal(latestGeneration(next),25);
  const failed=await run(next,async()=>{throw Error('offline')});
  assert.equal(latestGeneration(failed),25);
  const generated=await run(failed);
  const first=latestGeneration(generated);
  assert.ok(first>25);
  assert.equal(generated.preparation.completedAt,first);
  assert.equal(generated.notebooks.translation.generatedAt,first);
  const restored=restoreNotebookVersion(generated,generated.chapters,first+2000);
  assert.equal(latestGeneration(restored),first);
  const adaptive=selectNotebook(restored,'adaptive');
  assert.equal(adaptive.generatedAt,undefined);
  assert.equal(latestGeneration(adaptive),first);
  const newer=await run(adaptive);
  assert.ok(newer.generatedAt>first);
  const switched=selectNotebook(newer,'translation');
  assert.equal(switched.generatedAt,first);
  const copy=restoreBackup(JSON.stringify({format:'reading-tree-v1',document:switched}));
  assert.equal(latestGeneration(copy),newer.generatedAt);
  assert.equal(latestGeneration(ensureNotebooks({...copy,updatedAt:first+90000})),newer.generatedAt);
});

test('manual edits and annotations cannot bump the generation date',async()=>{
  const doc=await run(regenerateNotebook(legacy()));
  const chapter=doc.chapters[0], block=chapter.content.content[0];
  const withSlip=applyResult(doc,{action:'explain',chapterId:chapter.id,anchorId:block.attrs.id,revision:doc.revision},
    {title:'Explanation',paragraphs:['An explanation'],sourcePages:[]});
  assert.ok(withSlip.chapters[0].content.content.some(n=>n.type==='explanation'));
  assert.equal(latestGeneration(commitNotebook({...withSlip,updatedAt:doc.generatedAt+10000})),doc.generatedAt);
});

test('library and nested folders use the newest completed edition, never edit time or a stale folder cache',()=>{
  const collection={items:{a:{folderId:'old'},b:{folderId:'child'},c:{folderId:'empty'}},
    folders:[{id:'old'},{id:'parent'},{id:'early',parentId:'parent'},{id:'empty'},{id:'child',parentId:'parent'}]};
  const docs=[{id:'a',generatedAt:20,library:{order:0}},{id:'b',notebooks:{adaptive:{preparation:{completedAt:30}}}},
    {id:'c',updatedAt:1000,createdAt:90}];
  const sorted=orderLibraryFolders(collection,docs);
  assert.deepEqual(folderOutline({...collection,folders:sorted}).map(f=>f.id),['empty','parent','child','early','old']);
  assert.deepEqual(orderLibraryDocuments(docs).map(d=>d.id),['c','b','a']);
  assert.equal(collection.folders[0].id,'old');
  collection.items.b.folderId='old';
  assert.equal(orderLibraryFolders(collection,docs)[1].id,'old');
});

test('every ungenerated import leads the generated group even when older, including partial tasks',()=>{
  const docs=[{id:'old',createdAt:1,updatedAt:9000,library:{order:1}},
    {id:'recent',createdAt:10,preparation:{status:'partial'}},
    {id:'done',createdAt:50,generatedAt:100},{id:'other',createdAt:70,generatedAt:90}];
  const order=()=>orderLibraryDocuments(docs).map(d=>d.id);
  assert.deepEqual(order(),['recent','old','done','other']);
  docs[1].generatedAt=120;
  assert.deepEqual(order(),['old','recent','done','other']);
});
