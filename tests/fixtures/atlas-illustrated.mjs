import { createHash } from 'node:crypto';
import { PDFDocument,rgb,StandardFonts } from 'pdf-lib';
import { atlasNote } from '../../shared/atlas-notes.mjs';
import { fixtureAtlas } from './knowledge-atlas.mjs';

// Original vector drawing. Both the asset and all text are local fixtures.
export async function illustratedAtlas(){
  const pdf=await PDFDocument.create(),font=await pdf.embedFont(StandardFonts.Helvetica);
  const page=pdf.addPage([600,620]);
  const ink=rgb(.12,.28,.22),gold=rgb(.72,.4,.15);
  const label=(text,x,y,size=13,color=ink)=>page.drawText(text,{font,size,x,y,color});
  label('Similarity can favor another meaning of the same word.',50,548,16);
  const data=[['Python habitat',.92,.1],['Python list methods',.76,.97],['Programming basics',.52,.65]];
  label('Similarity',213,480,14);label('Task relevance',395,480,14,gold);
  data.forEach(([name,a,b],i)=>{
    const y=423-i*58;
    label(name,48,y);
    for(const [x,score,color] of [[210,a,ink],[392,b,gold]]){
      page.drawRectangle({x,y:y-3,height:18,width:150,color:rgb(.94,.94,.91)});
      page.drawRectangle({x,y:y-3,height:18,width:150*score,color});
    }
  });
  const caption='Figure 1: Retrieval scores for a Python programming query';
  label(caption,48,251,14);
  label('The example is illustrative. We compare documents for a single query.',48,195);
  const bytes=await pdf.save(),digest=createHash('sha256').update(bytes).digest('hex');
  const id='S'+digest.slice(0,22),source={id,asset:id+'.pdf',digest,level:'body',extent:'PDF 抽样页面',title:'检索示例 · 自制图解',text:'[p.1]\n'+caption};
  const job=structuredClone(fixtureAtlas());
  job.sources=[source];
  job.research={A1:{sources:[{id,title:source.title,excerpts:[{id:'E1',quote:caption}]}]}};
  const paragraph=job.areas.A1.topics[0].summary[0];
  paragraph.text='想查 Python 列表的用法，却搜到一篇介绍蟒蛇栖息地的文章。图 1 左侧按文字相似度打分，右侧按能否解决编程问题打分。第一行的绿条最长，橙条却最短。只看相似度，排在前面的资料恰好最不合用。';
  paragraph.evidence=[{sourceId:id,excerptId:'E1'}];
  const detail=atlasNote(job,'topic/T1/detail/0').content;
  detail.content.push({type:'explanation',attrs:{id:'paper-one',origin:'user',title:'读图时先固定问题'},
    content:[{type:'paragraph',content:[{type:'text',text:'如果查询换成蟒蛇的生活环境，第一行的资料就可能最有帮助。'}]}]});
  job.notes={'topic/T1/detail/0':{revision:1,content:detail}};
  return {job,source,bytes};
}
