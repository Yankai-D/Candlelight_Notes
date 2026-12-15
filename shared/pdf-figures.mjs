import { figureNumbers } from './source-figures.mjs';

// PDF.js text geometry is transformed with the exact render viewport.
// A caption must begin a line. In-text references cannot select a crop.
export function figureLines(items,viewport){
  const parts=[];
  for(const item of items){
    if(!item.str?.trim()||!item.transform)continue;
    const [x,y]=viewport.convertToViewportPoint(item.transform[4],item.transform[5]);
    const h=Math.abs(item.height*viewport.scale);
    if(h>0)parts.push({x,y,h,right:x+item.width*viewport.scale,text:item.str.trim()});
  }
  const lines=[];
  for(const p of parts.sort((a,b)=>a.y-b.y||a.x-b.x)){
    const last=lines.at(-1);
    if(last&&Math.abs(last.y-p.y)<Math.min(p.h,last.h)*.32&&p.x>=last.x&&p.x-last.right<last.h*.94){
      last.text+=' '+p.text;last.right=Math.max(last.right,p.right);
    }else lines.push({...p});
  }
  return lines;
}

export function captionRegion(lines,viewport,number){
  if(viewport.rotation)return null;
  const {width:w,height:h}=viewport;
  const matches=lines.filter(l=>/^(?:fig(?:ure)?\.?|图)\s*[a-z]?\d/iu.test(l.text)&&
    figureNumbers(l.text)[0]===number&&!/^(?:fig(?:ure)?\.?)\s*\d+\s+(?:shows?|illustrates?|depicts?|is|we|gives?)\b/i.test(l.text)&&
    !/^图\s*\d+\s*(?:显示|展示|给出|表明|说明|中|所示|可以看出)/u.test(l.text));
  if(matches.length!==1)return null;
  const caption=matches[0],bottom=Math.floor(caption.y-caption.h*1.05);
  // Restrict a column only when independent text occupies the opposite one.
  const opposite=lines.some(l=>Math.abs(l.y-caption.y)<h*.16&&l.text.length>18&&
    (caption.x>w*.5&&l.right<w*.5||caption.right<w*.5&&l.x>w*.5));
  const left=opposite&&caption.x>w*.5?w*.5:0;
  const right=opposite&&caption.right<w*.5?w*.5:w;
  const prior=lines.filter(l=>l.y<bottom&&l.x<right&&l.right>left&&
    (l.text.length>36||l.text.replace(/[^\u4e00-\u9fff]/g,'').length>17||/^(?:figure|fig\.|图)\s*\d/i.test(l.text)));
  const top=Math.ceil(Math.max(0,...prior.map(l=>l.y+l.h*.4)));
  if(bottom-top<h*.065||bottom-top>h*.9)return null;
  return {x:Math.ceil(left),y:top,width:Math.floor(right-left),height:bottom-top,caption:caption.text.slice(0,300)};
}

// Trim the visible graphic, keeping adjacent labels. Reject blank areas and
// ordinary rows of text. Vector and raster figures share the same renderer.
export function graphicBounds(region,rgba){
  const {x,y,width:w,height:h}=region;
  let left=w,right=0,first=h,last=-1,total=0,occupied=0,continuous=0,longest=0;
  for(let row=0;row<h;row++){
    let pixels=0;
    for(let col=0;col<w;col++){
      const offset=(row*w+col)*4;
      if(rgba[offset+3]<80||Math.min(rgba[offset],rgba[offset+1],rgba[offset+2])>222)continue;
      left=Math.min(left,col);right=Math.max(right,col);pixels++;
    }
    if(pixels>=2){
      first=Math.min(first,row);last=row;total+=pixels;occupied++;longest=Math.max(longest,++continuous);
    }else continuous=0;
  }
  const height=last-first+1,width=right-left+1;
  if(height<48||width<w*.16||total<height*width*.009||occupied<height*.28||longest<Math.min(40,height*.4))return null;
  const l=Math.max(0,left-10),t=Math.max(0,first-10);
  return {x:x+l,y:y+t,width:Math.min(w,right+11)-l,height:Math.min(h,last+11)-t};
}

export async function extractPageFigure(page,number,createCanvas){
  const raw=page.getViewport({scale:1});
  if(!raw.width||!raw.height||raw.rotation)return null;
  const viewport=page.getViewport({scale:Math.min(1500/raw.width,2200/raw.height,3)});
  const lines=figureLines((await page.getTextContent()).items,viewport);
  const region=captionRegion(lines,viewport,number);
  if(!region)return null;
  const canvas=createCanvas(Math.ceil(viewport.width),Math.ceil(viewport.height));
  try{
    const ctx=canvas.getContext('2d',{willReadFrequently:true});
    await page.render({canvas,canvasContext:ctx,viewport,background:'#fff'}).promise;
    const {x,y,width,height}=region;
    const bounds=graphicBounds(region,ctx.getImageData(x,y,width,height).data);
    if(!bounds)return null;
    const crop=createCanvas(bounds.width,bounds.height);
    try{
      crop.getContext('2d').drawImage(canvas,bounds.x,bounds.y,bounds.width,bounds.height,0,0,bounds.width,bounds.height);
      return {image:crop.toDataURL('image/jpeg',.92),caption:region.caption};
    }finally{crop.width=crop.height=0;}
  }finally{canvas.width=canvas.height=0;}
}
