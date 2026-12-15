// Research and figure lookup must stay inside the same set of source pages.
export function researchPDFPages(count){
  const first=Array.from({length:Math.min(count,8)},(_,i)=>i+1);
  const spread=Array.from({length:8},(_,i)=>Math.max(1,Math.round(count*(i+1)/8)));
  return [...new Set([...first,...spread])].sort((a,b)=>a-b);
}
