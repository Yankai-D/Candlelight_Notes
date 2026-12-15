import { randomUUID, createHash } from 'node:crypto';
import { setTimeout as delay } from 'node:timers/promises';
import { IdealStore } from '../ideal-tree/runner.mjs';
import { createResearchTools, evidenceExcerpts } from '../ideal-tree/research.mjs';
import { executionScope, runStage } from '../execution.mjs';
import { recoveryDecision } from '../recovery.mjs';
import { atlasMessages } from './prompts.mjs';
import { applyAtlasRevision } from './revision.mjs';
import { basisCase,checkCase,readingBatches,validateChecks } from './reading-check.mjs';
import { tryTransferRepairs,transferSummary,transferSignal } from './transfer.mjs';
import { atlasNote } from '../../shared/atlas-notes.mjs';
import { editAtlasNote } from './notes.mjs';
import { ATLAS_VERSION, ATLAS_WRITING_POLICY, atlasCommandSchema, atlasSummary, publicAtlas, separateChallenges, validateReadings, validateAtlasPlan, validateAtlasArea, validateAtlasMap, validateAtlasReview, atlasDraftTopic } from '../../shared/knowledge-atlas.mjs';

const hash=v=>createHash('sha256').update(JSON.stringify(v)).digest('hex');
export class AtlasRunner {
  constructor({directory,tools,store,maxCalls=Infinity,retryDelay=1000}={}) {
    this.store=store||new IdealStore(directory||'.local-knowledge-atlases');
    this.tools=tools||createResearchTools(this.store.directory);
    this.active=new Map();this.control=Promise.resolve();this.maxCalls=maxCalls;this.retryDelay=retryDelay;
  }
  command(input,complete,model){
    // Suggestions do not mutate the atlas or hold the persistence queue while
    // waiting for a provider. Saving remains serialized and revision checked.
    if(input.command==='note-edit')return this.dispatch(atlasCommandSchema.parse(input),complete,model);
    const next=this.control.catch(()=>{}).then(()=>this.dispatch(atlasCommandSchema.parse(input),complete,model));this.control=next;return next;
  }
  async recover(job){
    if(job.status==='running'&&!this.active.has(job.id)){job.status='paused';job.error='服务曾中断，已保存的正文可继续整理。';await this.save(job);}
    return job;
  }
  async dispatch(req,complete,model){
    if(req.command==='list')return {atlases:await Promise.all((await this.store.list()).map(async j=>atlasSummary(await this.recover(j))))};
    if(['create','rebuild'].includes(req.command)){
      const intent=hash(req),previous=(await this.store.list()).find(j=>j.requestId===req.requestId);
      if(previous){if(previous.intent!==intent)throw new Error('请求编号已用于不同的目标');return {atlas:publicAtlas(await this.recover(previous))};}
      if(this.active.size)throw new Error('请先暂停正在整理的知识体系');
      const source=req.command==='rebuild'?await this.store.read(req.id):null;
      if(source&&(source.revision!==req.revision||source.status!=='complete'))throw new Error('原版本已变化或尚未完成，请重新打开后重建');
      const now=Date.now(),job={id:randomUUID(),version:ATLAS_VERSION,writingPolicy:ATLAS_WRITING_POLICY,requestId:req.requestId,intent,input:source?structuredClone(source.input):req.input,
        model,provider:complete.identity,status:'paused',stage:'准备知识问题',createdAt:now,updatedAt:now,revision:0,edition:(source?.edition||0)+1,
        ...(source?{rebuild:{sourceId:source.id,feedback:req.feedback}}:{}),areas:{},sources:[],research:{},lookups:{},events:[],metrics:{modelCalls:0,completionTokens:0,toolCalls:0,repairs:0}};
      await this.save(job);await this.start(job,complete);return {atlas:publicAtlas(job)};
    }
    const job=await this.recover(await this.store.read(req.id));
    if(req.command==='note-save'||req.command==='note-edit'){
      if(this.active.has(job.id))throw new Error('请先暂停整理，再编辑已完成的正文');
      const current=atlasNote(job,req.key);
      if(req.command==='note-edit')return editAtlasNote(job,req,complete);
      if(current.mutationId===req.mutationId){if(hash(current.content)!==hash(req.content))throw new Error('保存编号已用于不同正文');return {note:current,atlasRevision:job.revision};}
      if(current.revision!==req.revision)throw new Error('另一处已修改这段笔记；本地草稿已保留，请重新打开后核对');
      job.noteHistory ||= {};job.noteHistory[req.key]=[...(job.noteHistory[req.key]||[]),{revision:current.revision,content:current.content,at:Date.now()}].slice(-10);
      job.notes ||= {};job.notes[req.key]={revision:current.revision+1,content:req.content,mutationId:req.mutationId,updatedAt:Date.now()};
      await this.save(job);return {note:job.notes[req.key],atlasRevision:job.revision};
    }
    if(req.command==='get')return {atlas:publicAtlas(job)};
    if(req.command==='export')return {artifact:publicAtlas(job)};
    if(req.command==='pause'||req.command==='delete'){
      const active=this.active.get(job.id);if(active){active.controller.abort();await active.promise;}
      if(req.command==='delete'){await this.store.remove(job.id);return {deletedId:job.id};}
      return {atlas:publicAtlas(await this.store.read(job.id))};
    }
    if(req.command==='resource'){
      const source=job.sources.find(s=>s.id===req.sourceId);
      if(!source)throw new Error('这份资料不属于当前知识体系');
      return this.tools.asset(source);
    }
    if(req.command==='resume'){
      if(job.status==='complete'||this.active.has(job.id))return {atlas:publicAtlas(job)};
      if(this.active.size)throw new Error('请先暂停另一个知识体系');
      if(job.version!==ATLAS_VERSION)throw new Error('构建协议已变化，请保留当前版本并重新建立目标');
      if(job.provider&&hash(job.provider)!==hash(complete.identity))throw new Error('模型连接已变化，请恢复原连接后继续，避免混用检查点');
      await this.start(job,complete);return {atlas:publicAtlas(job)};
    }
    throw new Error('未知知识体系操作');
  }
  async save(job,event){job.revision++;job.updatedAt=Date.now();if(event)job.events.push({at:job.updatedAt,...event});await this.store.save(job);}
  async start(job,complete){
    job.status='running';job.error='';await this.save(job);
    const controller=new AbortController(),entry={controller,promise:null};this.active.set(job.id,entry);
    entry.promise=this.run(job,complete,controller.signal).catch(async error=>{
      job.status=controller.signal.aborted||['BUDGET','STORAGE_BUSY'].includes(error.code)?'paused':'failed';
      job.error=controller.signal.aborted?'已暂停，已完成内容保留。':error.message;
      await this.save(job,{type:'stopped',stage:job.stage,code:error.code||'ERROR'}).catch(()=>{});
    }).finally(()=>this.active.delete(job.id));
  }
  async run(job,complete,signal){
    return executionScope({binding:{id:job.id,version:job.version,input:job.input,provider:job.provider},state:job.execution,
      save:async state=>{job.execution=state;await this.save(job)},limits:{calls:this.maxCalls}},async()=>{
      const ask=async(stage,context,validate)=>{
        let retries=0;
        const result=await runStage({stage:`atlas-${stage}`,messages:atlasMessages(stage,{...job.input,...context,...(job.writingPolicy?{writingPolicy:job.writingPolicy}:{}),...(job.rebuild?{feedback:job.rebuild.feedback}: {})}),signal,validate,
          onRecovery:()=>{job.metrics.repairs++},complete:async(messages,action)=>{
            for(;;){
              signal.throwIfAborted();let requests=0;job.metrics.modelCalls++;await this.save(job);
              try{return await complete(messages,{stage:action,signal:AbortSignal.any([signal,AbortSignal.timeout(300000)]),
                onRequest:()=>{if(++requests>1)job.metrics.modelCalls++},onCompletion:info=>{job.metrics.completionTokens+=info.completionTokens||0}})}
              catch(error){signal.throwIfAborted();if(recoveryDecision(error,'transport',signal)!=='retry'||retries++)throw error;await delay(this.retryDelay,undefined,{signal});}
            }
          }});
        await this.save(job,{type:'accepted',stage,reused:result.reused});return result.value;
      };
      const stage=async label=>{job.stage=label;await this.save(job)};
      if(!job.proposed){await stage('规划问题与解释路线');job.proposed=await ask('plan',{},raw=>validateAtlasPlan(raw,!!job.writingPolicy));await this.save(job);}
      if(!job.plan){
        await stage('核对知识覆盖与理解起点');
        if(job.writingPolicy===ATLAS_WRITING_POLICY){
          const checked=await ask('structure',{proposed:job.proposed},separateChallenges);
          job.plan=checked.plan;job.challenges=checked.challenges;
        }else job.plan=await ask('structure',{proposed:job.proposed},raw=>validateAtlasPlan(raw,!!job.writingPolicy));
        await this.save(job);
      }
      const lookup=async(kind,value)=>{
        const key=hash({kind,value});if(job.lookups[key])return job.lookups[key];
        signal.throwIfAborted();job.metrics.toolCalls++;
        let result;
        try{const raw=await this.tools[kind](value,signal);result=kind==='read'?{sources:raw.id?[raw]:[],problems:raw.problems||[]}:raw;}
        catch(error){signal.throwIfAborted();result={sources:[],problems:[error.message]};}
        const ids=[];for(const s of result.sources||[]){if(!s.id)continue;ids.push(s.id);const old=job.sources.findIndex(v=>v.id===s.id);if(old<0)job.sources.push(s);else if(s.level==='body'||job.sources[old].level!=='body')job.sources[old]=s;}
        job.lookups[key]={ids,problems:result.problems||[]};await this.save(job);return job.lookups[key];
      };
      for(const area of job.plan.areas){
        signal.throwIfAborted();
        if(!job.research[area.id]){
          await stage(`读取并比较依据 · ${area.title}`);
          const topicSources={},problems=[];
          for(const topic of area.topics){
            const ids=new Set();
            for(const [kind,value] of [...topic.queries.map(q=>['search',q]),...topic.urls.map(u=>['read',u])]){
              const result=await lookup(kind,value);result.ids.forEach(id=>ids.add(id));problems.push(...result.problems);
            }
            const terms=topic.queries.join(' ').toLowerCase().match(/[a-z]{3,}|[\u4e00-\u9fff]{2,}/g)||[];
            topicSources[topic.id]=job.sources.filter(s=>ids.has(s.id)&&s.text?.trim()&&s.level!=='metadata').map(s=>({s,score:terms.reduce((n,t)=>n+(s.title+' '+s.text).toLowerCase().includes(t),0)})).sort((a,b)=>b.score-a.score).slice(0,3).map(v=>v.s.id);
          }
          const ids=new Set(Object.values(topicSources).flat());
          const sources=job.sources.filter(s=>ids.has(s.id)).map(s=>{
            const excerpts=new Map();for(const topic of area.topics.filter(t=>topicSources[t.id].includes(s.id)))for(const e of evidenceExcerpts(s,[topic.title,topic.question,...topic.queries,...(topic.teaching?.mustExplain||[])].join(' ')).slice(0,5)){
              const existing=excerpts.get(e.quote);if(existing)existing.topicIds.push(topic.id);else excerpts.set(e.quote,{id:'E'+hash(e.quote).slice(0,16),quote:e.quote,topicIds:[topic.id]});
            }
            return {id:s.id,title:s.title,url:s.url,level:s.level,extent:s.extent,excerpts:[...excerpts.values()]};
          });
          job.research[area.id]={topicSources,sources,problems:[...new Set(problems)]};await this.save(job);
        }
        const missing=area.topics.filter(t=>!job.areas[area.id]?.topics.some(c=>c.id===t.id));
        const batchSize=job.writingPolicy?2:area.topics.length;
        for(let start=0;start<missing.length;start+=batchSize){
          const topics=missing.slice(start,start+batchSize),scopedArea={...area,topics},scopedPlan={...job.plan,areas:job.plan.areas.map(a=>a.id===area.id?scopedArea:a)};
          const sourceIds=new Set(topics.flatMap(t=>job.research[area.id].topicSources[t.id]));
          const sources=job.research[area.id].sources.filter(s=>sourceIds.has(s.id)).map(s=>({...s,excerpts:s.excerpts.filter(e=>!e.topicIds||e.topicIds.some(id=>topics.some(t=>t.id===id)))}));
          await stage(`综合知识解释 · ${area.title}`);
          const written=await ask('synthesize',{globalPlan:job.plan,area:scopedArea,areaOutline:area,existingLead:job.areas[area.id]?.lead,
            sources,topicSources:Object.fromEntries(topics.map(t=>[t.id,job.research[area.id].topicSources[t.id]])),problems:job.research[area.id].problems,
            previousAreas:Object.values(job.areas).map(a=>({areaId:a.areaId,lead:a.lead}))},raw=>validateAtlasArea(scopedPlan,area.id,sources,raw));
          const previous=job.areas[area.id];job.areas[area.id]={...written,lead:previous?.lead||written.lead,topics:[...(previous?.topics||[]),...written.topics]};
          await this.save(job);
        }
      }
      const allEvidence=()=>Object.values(job.research).flatMap(r=>r.sources);
      const summaries=()=>Object.values(job.areas).map(a=>({areaId:a.areaId,lead:a.lead,topics:a.topics.map(t=>({id:t.id,summary:t.summary,detailQuestions:t.details.map(d=>d.question)}))}));
      const compose=async issues=>{
        await stage(issues?'修正全局解释与关系':'把局部认识连成整体');
        job.map=await ask('map',{plan:job.plan,areas:summaries(),sources:allEvidence(),...(issues?{previous:job.map,issues}: {})},raw=>validateAtlasMap(job,allEvidence(),raw));if(issues)job.repair.pending=['map/overview'];await this.save(job);
      };
      if(!job.map)await compose();
      const checkReading=async targets=>{
        if(!job.challenges)return;
        job.readings||={};
        const topics=targets.filter(t=>t.target==='topic');
        const items=topics.map(t=>({id:t.id,question:job.challenges[t.id].question,paragraphs:t.content.summary.map(b=>b.text)}));
        const approved=item=>job.readings[item.id]?.transfer?.approvedFor===hash({item,challenge:job.challenges[item.id]});
        const optional=async(name,cases,validate)=>{
          await stage({'reading':'核对主文能否解释新的情形','reading-check':'核对新条件下的判断','reading-basis':'定位主文中的推理依据',
            'transfer-apply':'对照新情境重新推断','transfer-assess':'分别核对判断和理由',
            'transfer-diagnose':'定位新情境下的理解偏差','transfer-explain':'试补原例中的关键一步','transfer-verify':'验证补写是否改善理解'}[name]);
          try{return await ask(name,{cases},validate);}
          catch(error){
            signal.throwIfAborted();
            // Never treat a budget, pause or storage failure as an inconclusive check.
            if(error.code!=='EXECUTION_BLOCKED'||error.stage!=='atlas-'+name||error.reason==='budget')throw error;
            await this.save(job,{type:'reading-unavailable',stage:name,ids:cases.map(c=>c.id)});
          }
        };
        const runBatches=async(name,pending,validate,record)=>{
          for(const cases of readingBatches(pending)){
            const results=await optional(name,cases,raw=>validate(cases,raw));
            for(const item of cases)record(item,results?.find(r=>r.id===item.id));
            await this.save(job);
          }
        };
        await runBatches('reading',items.filter(item=>!approved(item)&&job.readings[item.id]?.digest!==hash(item)),validateReadings,(item,reader)=>{
          job.readings[item.id]={digest:hash(item),reader,unavailable:!reader};
        });
        const grades=[],bases=[];
        for(const [i,item] of items.entries()){
          const entry=job.readings[item.id],challenge=job.challenges[item.id];
          // Older checkpoints kept the raw answer under "result".
          if(!entry.reader&&entry.result?.answer)entry.reader=entry.result;
          if(!entry.reader||approved(item))continue;
          grades.push(checkCase(item,challenge,entry.reader));
          bases.push(basisCase(item,topics[i].teaching.mustExplain[challenge.criterion],topics[i].teaching.approach));
        }
        for(const [name,key,requests] of [['reading-check','check',grades],['reading-basis','basis',bases]]){
          const pending=requests.filter(item=>job.readings[item.id][key+'Digest']!==hash(item));
          await runBatches(name,pending,(cases,raw)=>validateChecks(name,cases,raw),(item,value)=>{
            Object.assign(job.readings[item.id],{[key+'Digest']:hash(item),[key]:value});
          });
        }
        // Try a reversible explanation only during the first review. A later
        // editorial change cannot start another transfer-repair cycle.
        if(!job.review){
          const trials=await tryTransferRepairs(items.flatMap((item,i)=>{
            const {reader,check,basis,transfer}=job.readings[item.id],challenge=job.challenges[item.id];
            return transfer?[]:[{item,reader,check,basis,challenge,criterion:topics[i].teaching.mustExplain[challenge.criterion]}];
          }),optional);
          signal.throwIfAborted();
          for(const trial of trials){
            const entry=job.readings[trial.id];
            entry.transfer=trial;
            if(trial.outcome==='understood'){
              entry.transfer.approvedFor=hash({item:items.find(item=>item.id===trial.id),challenge:job.challenges[trial.id]});
              continue;
            }
            if(trial.outcome!=='improved')continue;
            const i=items.findIndex(item=>item.id===trial.id),item=items[i],target=topics[i];
            const area=Object.values(job.areas).find(a=>a.topics.some(t=>t.id===trial.id));
            const body=area.topics.find(t=>t.id===trial.id);
            const summary=transferSummary(body.summary,trial);
            validateAtlasArea(job.plan,area.areaId,job.research[area.areaId].sources,
              {...area,topics:area.topics.map(t=>t===body?{...t,summary}:t)});
            body.summary=target.content.summary=summary;
            item.paragraphs=summary.map(b=>b.text);
            // Keep both sets of observations. The insertion is after the
            // verified passage, so its number and text are unchanged.
            entry.transfer.approvedFor=hash({item,challenge:job.challenges[trial.id]});
          }
        }
        for(const [i,t] of topics.entries()){
          const entry=job.readings[t.id];
          const applicable=entry.transfer?.approvedFor?approved(items[i]):entry.digest===hash(items[i]);
          entry.result=transferSignal(items[i],entry.check,entry.basis,applicable?entry.transfer:null);
          entry.unavailable=!entry.result;
          t.challenge=job.challenges[t.id];t.reading=entry.result;
          if(!t.reading)t.readingUnavailable=true;
        }
        await stage('核对解释、证据与适用条件');
      };
      const review=async keys=>{
        const all=summaries(),targets=[{target:'map',id:'overview',content:job.map},...all.flatMap(a=>[{target:'area',id:a.areaId,content:a.lead},...a.topics.map(t=>({target:'topic',id:t.id,content:{summary:t.summary,detailQuestions:t.detailQuestions}}))])];
        const reviewTargets=targets.filter(t=>!keys||keys.includes(`${t.target}/${t.id}`)).map(target=>{
          if(!job.writingPolicy||target.target!=='topic')return target;
          const planned=job.plan.areas.flatMap(a=>a.topics).find(t=>t.id===target.id),body=Object.values(job.areas).flatMap(a=>a.topics).find(t=>t.id===target.id);
          return {...target,question:planned.question,teaching:planned.teaching,content:{summary:body.summary,details:body.details}};
        });
        await checkReading(reviewTargets);
        return ask('review',{plan:job.plan,reviewTargets,referenceContext:keys?{map:job.map,areas:all}:undefined,sources:allEvidence(),previousIssues:keys?job.review?.issues.filter(i=>keys.includes(`${i.target}/${i.id}`)):undefined,scope:keys||(job.writingPolicy?'overview, area leads, complete topic prose and expanded details':'overview, all area leads and topic summaries; details questions only')},raw=>validateAtlasReview(job,raw,keys));
      };
      job.repair ||= {attempts:[],versions:[]};
      if(!job.review){await stage('核对内容收益、证据与关系');job.review=await review();await this.save(job);}
      for(;;){
        signal.throwIfAborted();
        if(job.repair.pending){
          await stage('复核刚刚修改的解释');const keys=job.repair.pending,result=await review(keys);
          job.review={summary:result.summary,issues:[...job.review.issues.filter(i=>!keys.includes(`${i.target}/${i.id}`)),...result.issues],...(job.writingPolicy?{coverage:[...(job.review.coverage||[]).filter(c=>!keys.includes(`topic/${c.id}`)),...(result.coverage||[])]}:{})};delete job.repair.pending;await this.save(job);
        }
        const issues=job.review.issues.filter(i=>i.severity==='important');if(!issues.length)break;
        const first=issues[0],key=`${first.target}/${first.id}`,related=issues.filter(i=>`${i.target}/${i.id}`===key);
        const current=first.target==='map'?job.map:first.target==='area'?job.areas[first.id].lead:Object.values(job.areas).flatMap(a=>a.topics).find(t=>t.id===first.id);
        const signature=hash({key,current,related});
        if(job.repair.attempts.includes(signature)){job.repair.noProgress=true;break;}
        const before=structuredClone(current),beforeHash=hash(current);
        if(first.target==='map')await compose(related);
        else{
          const area=job.plan.areas.find(a=>a.id===first.id||a.topics.some(t=>t.id===first.id));
          await stage(`定向修订 · ${area.title}`);
          const understandingGaps=(job.review.coverage||[]).filter(c=>c.id===first.id&&c.status==='gap').map(c=>({question:area.topics.find(t=>t.id===c.id)?.teaching?.mustExplain[c.criterion],reason:c.reason}));
          const updated=await ask('revise',{globalPlan:job.plan,area,target:first.target,current,issues:related,understandingGaps,sources:job.research[area.id].sources},raw=>{
            const value=first.target==='topic'&&job.challenges?applyAtlasRevision(current,related,raw,job.research[area.id].sources):typeof raw==='string'?JSON.parse(raw):raw,copy=structuredClone(job.areas[area.id]);
            if(first.target==='topic'){if(value.id!==first.id)throw new Error('修订不能修改其他节点');copy.topics=copy.topics.map(t=>t.id===first.id?atlasDraftTopic(value):t);}
            else copy.lead=value.lead;
            return validateAtlasArea(job.plan,area.id,job.research[area.id].sources,copy);
          });job.areas[area.id]=updated;
        }
        const after=first.target==='map'?job.map:first.target==='area'?job.areas[first.id].lead:Object.values(job.areas).flatMap(a=>a.topics).find(t=>t.id===first.id);
        const version=`${key}/${hash(after)}`;
        job.repair.attempts.push(signature);job.repair.versions.push(`${key}/${beforeHash}`);
        if(job.repair.versions.includes(version)){
          if(first.target==='map')job.map=before;
          else if(first.target==='area')job.areas[first.id].lead=before;
          else for(const area of Object.values(job.areas))area.topics=area.topics.map(t=>t.id===first.id?before:t);
          delete job.repair.pending;job.repair.noProgress=true;await this.save(job);break;
        }
        job.repair.pending=[...new Set([key,'map/overview'])];await this.save(job);
      }
      signal.throwIfAborted();job.status='complete';job.stage='知识体系已保存';await this.save(job,{type:'finished'});
    });
  }
}
