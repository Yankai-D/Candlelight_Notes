import test from 'node:test';
import assert from 'node:assert/strict';
import { ensureNotebooks,selectNotebook,commitNotebook } from '../shared/notebooks.mjs';
import { forgetPositions,readingPosition,rememberPosition,restorePositions } from '../shared/reading-position.mjs';
import { readerPersistence } from '../src/readerPersistence.ts';
import { createDemo } from '../src/demo.ts';

const sample=()=>selectNotebook(ensureNotebooks(createDemo()),'adaptive');
const options={save:async()=>{},remember:async()=>{},status:()=>{},positionError:()=>{}};

test('reading alone never writes notebook content and bookmarks contain only location data',async()=>{
  const moves=[],statuses=[],saves=[];
  const writer=readerPersistence({...options,save:async d=>saves.push(d),remember:async p=>moves.push(p),status:s=>statuses.push(s)});
  const doc=sample();
  for(let i=0;i<80;i++)writer.move({...doc,readingAnchor:{chapterId:doc.currentChapter,blockId:'example',fraction:i/100}});
  await writer.flush();await writer.flush();
  assert.deepEqual(statuses,[]);
  assert.equal(saves.length,0);
  assert.equal(moves.length,1);
  assert.equal(moves[0].readingAnchor.fraction,.79);
  assert.deepEqual(Object.keys(moves[0]).sort(),['createdAt','currentChapter','currentPage','id','notebook','readingAnchor','revision']);
});

test('positions are separate for adaptive reading and translation, and cannot override a new revision',()=>{
  const doc=sample();
  const adaptive=readingPosition({...doc,currentChapter:'multihead',currentPage:5});
  const translation=readingPosition({...selectNotebook(doc,'translation'),currentChapter:'formula',currentPage:4});
  const records=rememberPosition(rememberPosition([],adaptive),translation);
  const [saved]=restorePositions([doc],records);
  assert.equal(saved.currentChapter,'multihead');
  assert.equal(selectNotebook(saved,'translation').currentChapter,'formula');
  const next=commitNotebook({...doc,revision:doc.revision+1});
  assert.equal(restorePositions([next],records)[0].currentChapter,doc.currentChapter);
  assert.equal(restorePositions([{...doc,createdAt:doc.createdAt+1}],records)[0].currentChapter,doc.currentChapter);
  assert.equal(restorePositions([doc],[null,{...adaptive,currentChapter:'deleted'}])[0],doc);
  assert.deepEqual(forgetPositions(records,doc.id),[]);
});

test('an edit survives immediate navigation, overlapping flushes and another edit during the first save',async()=>{
  const first=Promise.withResolvers(),writes=[],states=[];
  const writer=readerPersistence({...options,save:async d=>{writes.push(d.revision);if(writes.length===1)await first.promise},status:s=>states.push(s)});
  const doc=sample();
  writer.edit({...doc,revision:1});
  const saving=writer.flush();
  writer.move({...doc,revision:1,currentChapter:'multihead',currentPage:5});
  writer.edit({...doc,revision:2});
  const leaving=writer.flush();
  first.resolve();
  await Promise.all([saving,leaving]);
  assert.deepEqual(writes,[1,2]);
  assert.equal(states.at(-1),'saved');
  assert.equal(states.filter(s=>s==='saved').length,1);
});

test('a bookmark failure never reports an edit failure or acknowledges a failed save',async()=>{
  const states=[];let attempts=0,positionErrors=0;
  const writer=readerPersistence({save:async()=>{if(++attempts===1)throw new Error('conflict')},
    remember:async()=>{throw new Error('bookmark')},positionError:()=>positionErrors++,status:s=>states.push(s)});
  const doc=sample();
  writer.edit(doc);
  await assert.rejects(writer.flush(),/conflict/);
  writer.move(doc);
  assert.deepEqual(states,['saving','failed']);
  await writer.flush();
  assert.equal(attempts,2);
  assert.equal(positionErrors,0);
  await writer.flush();await writer.flush();
  assert.equal(positionErrors,1);
  assert.deepEqual(states,['saving','failed','saved']);
});

test('automatic position retry is bounded and a newer location wins over an in-flight failure',async t=>{
  t.mock.timers.enable({apis:['setTimeout']});
  const gate=Promise.withResolvers(),pages=[],doc=sample();
  let errors=0;
  const writer=readerPersistence({...options,remember:async point=>{
    pages.push(point.currentPage);
    if(pages.length===1)await gate.promise;
    else if(pages.length===2)throw new Error('locked');
  },positionError:()=>errors++});
  writer.move({...doc,currentPage:2});
  t.mock.timers.tick(1000);
  writer.move({...doc,currentPage:4});
  let finished=false;
  const leaving=writer.flush().then(()=>{finished=true});
  await Promise.resolve();
  assert.equal(finished,false);
  gate.reject(new Error('temporary'));
  await leaving;
  assert.deepEqual(pages,[2,4]);
  t.mock.timers.tick(800);
  await writer.flush();
  assert.deepEqual(pages,[2,4,4]);
  assert.equal(errors,0);
});

test('a conflict parks just one document, remains visible on return and protects exit until resolved',async()=>{
  const saved=[],doc=sample(),other={...doc,id:'other'};
  const writer=readerPersistence({...options,save:async d=>{
    saved.push(d.id);
    if(d.id===doc.id)throw Object.assign(new Error('Revision mismatch'),{code:'NOTE_WRITE_CONFLICT'});
  }});
  writer.edit(doc);
  await writer.flush('navigation');
  assert.ok(writer.hasConflict(doc.id));
  writer.activate(other.id);
  writer.edit(other);
  await writer.flush({id:other.id});
  writer.activate(doc.id);
  writer.edit(doc);
  await assert.rejects(writer.flush(),/处理保存冲突/);
  assert.deepEqual(saved,[doc.id,other.id]);
  writer.resolved(doc.id);
  await writer.flush();
  assert.equal(writer.unresolved(),false);
});
