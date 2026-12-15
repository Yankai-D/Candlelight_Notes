import { ArrowUpRight, X } from 'lucide-react'
import { CourseSamplePreview } from './CourseSamplePreview'

type Evidence = { sourceId:string; excerptId:string }
export type KnowledgeGuide = {
  overview:{body:string;evidence:Evidence[]};
  branches:{branchId:string;question:string;body:string;evidence:Evidence[]}[];
  relations:{from:string;to:string;kind:'prerequisite'|'alternative'|'complement'|'extends';explanation:string}[];
  concepts:{term:string;meaning:string;introducedIn:string}[];
}
export type KnowledgeSource = {id:string;title:string;url?:string;level:string;extent?:string;excerpts:{id:string;quote:string}[]}
type Branch = {id:string;title:string}
type Node = {id:string;title:string;body:string;question?:string;parentId:string|null}
const relationNames = {prerequisite:'提供前置理解',alternative:'不同解法',complement:'相互补充',extends:'延伸与改进'}

export function IdealKnowledge({guide,sources,title,branches,branchId,parent,nodes,onBranch,onNode,onClose}: {
  guide:KnowledgeGuide;sources:KnowledgeSource[];title:string;branches:Branch[];branchId:string;
  parent?:Node;nodes:Node[];onBranch:(id:string)=>void;onNode:(id:string)=>void;onClose:()=>void
}) {
  const section=guide.branches.find(b=>b.branchId===branchId)
  const body=parent?.body || section?.body || guide.overview.body
  const evidence=parent ? [] : (section || guide.overview).evidence
  const relations=guide.relations.filter(r=>!branchId || r.from===branchId || r.to===branchId)
  const branchTitle=(id:string)=>branches.find(b=>b.id===id)?.title || ''
  return <aside className="ideal-paper ideal-knowledge" aria-label="知识体系导读" key={`${branchId}/${parent?.id || ''}`}>
    <button className="icon-button ideal-close" aria-label="收起知识导读" onClick={onClose}><X size={16}/></button>
    <span className="ideal-kicker">{parent ? '继续深入' : section ? '主干导读' : '知识全景'}</span>
    <h2>{parent?.title || (section ? branchTitle(branchId) : title)}</h2>
    {(parent?.question || section?.question) && <p className="ideal-knowledge-question">{parent?.question || section?.question}</p>}
    <CourseSamplePreview paragraphs={[{id:'guide',text:body}]}/>
    {!!relations.length && <section className="ideal-knowledge-relations" aria-label="知识之间的联系"><h3>把它们联系起来</h3>
      {relations.map(r=><div key={`${r.from}/${r.to}/${r.kind}`}><span className="ideal-kicker">{relationNames[r.kind]}</span>
        <div className="ideal-relation-pair"><button onClick={()=>onBranch(r.from)}>{branchTitle(r.from)}</button><span aria-hidden="true">{['alternative','complement'].includes(r.kind)?'↔':'→'}</span><button onClick={()=>onBranch(r.to)}>{branchTitle(r.to)}</button></div>
        <CourseSamplePreview paragraphs={[{id:`${r.from}-${r.to}`,text:r.explanation}]}/>
      </div>)}
    </section>}
    <nav className="ideal-knowledge-next" aria-label="逐层深入"><h3>{section ? '接着可以弄懂' : '展开这些问题'}</h3>
      {section ? nodes.filter(n=>n.parentId===(parent?.id || null)).map(n=><button key={n.id} onClick={()=>onNode(n.id)}><span><strong>{n.question || n.title}</strong>{n.question && <small>{n.title}</small>}</span><ArrowUpRight size={14}/></button>) : guide.branches.map(b=><button key={b.branchId} onClick={()=>onBranch(b.branchId)}><span><strong>{b.question}</strong><small>{branchTitle(b.branchId)}</small></span><ArrowUpRight size={14}/></button>)}
    </nav>
    <details className="ideal-knowledge-evidence"><summary>解释依据与边界</summary><p>这是 AI 整理的知识导读。来源仅支持所列摘录范围；浅层导读与层次衔接的审查，不等于全部推导和结论均已验证。</p>
      {evidence.map(e=>{const s=sources.find(s=>s.id===e.sourceId),excerpt=s?.excerpts.find(x=>x.id===e.excerptId);return s && excerpt ? <div key={`${e.sourceId}/${e.excerptId}`}><strong>{s.url?.startsWith('https://')?<a href={s.url} target="_blank" rel="noreferrer">{s.title}</a>:s.title}</strong><small>{s.level==='abstract'?'摘要摘录':'有限正文摘录'} · {s.extent}</small><CourseSamplePreview source paragraphs={[{id:e.excerptId,text:excerpt.quote}]}/></div>:null})}
      {!evidence.length && <p>本段未附来源摘录，可在具体节点继续核对相关资料。</p>}
    </details>
  </aside>
}
