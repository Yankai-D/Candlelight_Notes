import { pdfSections } from '../../shared/pdf-outline.mjs';
import { ensureNotebooks, commitNotebook } from '../../shared/notebooks.mjs';
import { paragraph } from '../../shared/document.mjs';

const lines = [
  ['Abstract','Overview.','1. Introduction','A sufficiently long paragraph to establish ordinary body type.'],
  ['2. Background','The four optimizers and their state.','3. Do We Need Adam?','The argument about adaptive scaling.'],
  ['On the direction of momentum.','4. Can SGD Match AdamW in RLVR?','Experimental setup.','4.1. How Does SGD Fare?','Measurements.'],
  ['Table 2. Performance','4.2. Do Momentum and Adaptive Learning Rates Help?','Ablation.'],
  ['4.3. Memory Footprint of SGD','Optimizer state.','5. Update Sparsity','Definitions.'],
  ['6. Validation','Longer training.','7. Why are SGD Updates Sparser?','Floating-point rounding.'],
  ['Another cause.','8. Related Work','A long survey of neighboring work.','9. Limitations','Only some tasks.','10. Conclusion','Final remarks.'],
  ['References','An article from 2025.','A. Further details for','the optimization experiment','Additional background.'],
];
export const pages = lines.map((rows,i)=>({number:i+1,text:rows.join('\n')}));
const heights = lines.map(rows=>rows.map(l=>/^(?:\d+\. |A\. |the optimization|Abstract|References)/u.test(l)?12:10));
export const outline = pdfSections(pages,[],heights);

export function legacy(ready=true) {
  const kept = outline.filter(c=>!/[?]$/u.test(c.title));
  const chapters=kept.map((c,i)=>{
    const last=outline[kept[i+1]?outline.indexOf(kept[i+1])-1:outline.length-1];
    const sourcePages=Array.from({length:last.sourcePages.at(-1)-c.sourcePages[0]+1},(_,j)=>c.sourcePages[0]+j);
    return {...c,id:'old-'+i,sourcePages,sourceSpan:{...c.sourceSpan,end:last.sourceSpan.end,lastLength:last.sourceSpan.lastLength},
      content:{type:'doc',content:ready?[paragraph('Saved '+i)]:[]},status:ready?'ready':'empty'};
  });
  const doc=ensureNotebooks({id:'gap-test',kind:'pdf',title:'Example',subtitle:'',filename:'test.pdf',intent:'阅读',createdAt:1,updatedAt:1,
    revision:1,chapters,pages,currentChapter:chapters[0].id,currentPage:1,versions:[]});
  if(!ready) return doc;
  return commitNotebook({...doc,preparation:{settings:{mode:'translation'},status:'complete',startedAt:1,
    errors:{},completedIds:chapters.map(c=>c.id)}});
}
