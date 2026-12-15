import { join } from 'node:path';
import { atlasCommandSchema } from '../../shared/knowledge-atlas.mjs';
import { AtlasRunner } from './runner.mjs';

const key=Symbol.for('candlelight.knowledgeAtlasRunner'),operations=new WeakMap();
function runner(){
  const directory=join(process.env.READING_TREE_IDEAL_DIR||'.local-ideal-trees','knowledge-atlases');
  const previous=globalThis[key];
  if(previous&&previous.directory!==directory&&previous.runner.active.size)throw new Error('知识体系仍在整理，请先暂停后切换存储位置');
  if(!previous||previous.directory!==directory)globalThis[key]={directory,runner:new AtlasRunner({directory})};
  return globalThis[key].runner;
}
export function buildAtlasOperation(input){const envelope=[];operations.set(envelope,atlasCommandSchema.parse(input));return envelope;}
export const atlasOperationFor=messages=>operations.get(messages);
export async function runAtlasOperation(request,config,complete,signal){complete.identity={model:config.model,endpoint:config.baseUrl};complete.signal=signal;return JSON.stringify(await runner().command(request,complete,config.model));}
export const atlasActivity=()=>globalThis[key]?.runner.active.size||0;
export async function atlasForPrint(id,revision){
  const {artifact}=await runner().command({action:'knowledge-atlas',command:'export',id});
  if(artifact.revision!==revision)throw new Error('知识体系内容已变化，请重新导出。');
  return artifact;
}
export async function pauseAtlases(){const r=globalThis[key]?.runner;if(!r)return;await r.control.catch(()=>{});const entries=[...r.active.values()];entries.forEach(e=>e.controller.abort());await Promise.all(entries.map(e=>e.promise));}
