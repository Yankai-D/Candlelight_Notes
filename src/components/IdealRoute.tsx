import { ArrowLeft, ArrowRight, ArrowUpRight, X } from 'lucide-react'

export type RouteStep = { branchId:string; nodeId:string; title?:string; also?:{branchId:string;nodeId:string}[]; reason:string; focus:string; readyWhen:string; materials:{sourceId:string;focus:string}[] }
export const routeMembers = (step:RouteStep) => [{branchId:step.branchId,nodeId:step.nodeId},...(step.also||[])]
export type LearningRoute = { strategy:string; steps:RouteStep[]; deferred:{topic:string;reason:string}[] }
type Props = { route:LearningRoute; title:(step:RouteStep)=>string; onOpen:(step:RouteStep)=>void; onClose:()=>void }
export function IdealRoute({route,title,onOpen,onClose}:Props) {
  return <aside className="ideal-paper ideal-route" aria-label="建议学习主线">
    <button className="icon-button ideal-close" aria-label="收起学习主线" onClick={onClose}><X size={16}/></button>
    <span className="ideal-kicker">建议学习主线 · {route.steps.length} 个阶段</span><h2>从这里开始</h2><p>{route.strategy}</p>
    <ol>{route.steps.map((step,i)=><li key={`${step.branchId}/${step.nodeId}`}><button onClick={()=>onOpen(step)}><span>{String(i+1).padStart(2,'0')}</span><strong>{title(step)}</strong><ArrowUpRight size={14}/></button><p>{step.reason}</p></li>)}</ol>
    {!!route.deferred.length && <details><summary>暂时略过的内容</summary>{route.deferred.map((item,i)=><p key={i}><strong>{item.topic}</strong><br/>{item.reason}</p>)}</details>}
  </aside>
}
export function IdealRouteStep({route,index,onOpen,title}:{route:LearningRoute;index:number;onOpen:(step:Pick<RouteStep,'branchId'|'nodeId'>)=>void;title:(step:Pick<RouteStep,'branchId'|'nodeId'>)=>string}) {
  const step=route.steps[index]
  return <section className="ideal-route-step" aria-label="这一步怎么学"><span className="ideal-kicker">主线 {index+1} / {route.steps.length}</span>
    {step.title && <p className="ideal-route-stage-title">{step.title}</p>}
    <h3>先学什么</h3><p>{step.focus}</p><h3>为什么在这里学</h3><p>{step.reason}</p><h3>学到什么程度可以继续</h3><p>{step.readyWhen}</p>
    {!!step.also?.length && <details className="ideal-route-details"><summary>本阶段涉及的细节</summary>{routeMembers(step).map(n=><button key={`${n.branchId}/${n.nodeId}`} onClick={()=>onOpen(n)}>{title(n)}<ArrowUpRight size={12}/></button>)}</details>}
    <nav aria-label="沿学习主线导航"><button disabled={index===0} onClick={()=>onOpen(route.steps[index-1])}><ArrowLeft size={13}/>上一步</button><button disabled={index===route.steps.length-1} onClick={()=>onOpen(route.steps[index+1])}>下一步<ArrowRight size={13}/></button></nav>
  </section>
}
