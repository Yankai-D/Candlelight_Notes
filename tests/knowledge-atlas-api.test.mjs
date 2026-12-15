import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdir,writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { randomUUID } from 'node:crypto';
import { startTestServer } from './support/server.mjs';
import { fixtureAtlas } from './fixtures/knowledge-atlas.mjs';
import {atlasNote} from '../shared/atlas-notes.mjs';

test('knowledge atlas HTTP reads are available offline while mutations retain local authentication and workspace identity',async t=>{
  const server=await startTestServer();t.after(()=>server.stop());
  const config=await (await fetch(server.base+'/api/config')).json();
  const send=(value,token=config.token)=>fetch(server.base+'/api/edit',{method:'POST',headers:{'content-type':'application/json','x-reading-tree-token':token},body:JSON.stringify({action:'knowledge-atlas',workspaceToken:config.workspaceToken,...value})});
  assert.equal((await send({command:'list'},'')).status,403);
  const list=await send({command:'list'});assert.equal(list.status,200,await list.clone().text());assert.deepEqual((await list.json()).result.atlases,[]);
  const fixture=fixtureAtlas();
  const directory=join(server.directory,'ideal/knowledge-atlases');await mkdir(directory,{recursive:true});await writeFile(join(directory,fixture.id+'.json'),JSON.stringify(fixture));
  const saved=await send({command:'get',id:fixture.id});assert.equal(saved.status,200,await saved.clone().text());assert.ok((await saved.json()).result.atlas.map.overview.length);
  const note=atlasNote(fixture,'overview');
  const edited=await send({command:'note-save',id:fixture.id,key:'overview',revision:0,mutationId:randomUUID(),content:note.content});assert.equal(edited.status,200,await edited.clone().text());assert.equal((await edited.json()).result.note.revision,1);
  const readAgain=await send({command:'get',id:fixture.id});assert.equal((await readAgain.json()).result.atlas.notes.overview.revision,1);
  const stale=await send({command:'list',workspaceToken:'stale'});assert.equal(stale.status,409);
  const create=await send({command:'create',requestId:randomUUID(),input:fixture.input});assert.notEqual(create.status,200);assert.match(await create.text(),/Key|连接|密钥/i);
  const removed=await send({command:'delete',id:fixture.id,confirm:true});assert.equal(removed.status,200,await removed.clone().text());
});
