// Runs in the isolated print renderer. Keep it free of module-scope references.
export function freezePrintLayout() {
  function activeRules(rules) {
    return [...rules].map(rule => rule instanceof CSSMediaRule
      ? (matchMedia(rule.conditionText).matches ? activeRules(rule.cssRules) : '')
      : rule.cssText).join('\n');
  }
  const css = [...document.styleSheets].map(sheet => activeRules(sheet.cssRules)).join('\n');
  document.querySelectorAll('style').forEach(style => style.remove());
  const style = document.createElement('style'); style.textContent = css; document.head.append(style);
}

// Fit an oversized atlas on one proportional PDF canvas while preserving the
// original text layout and vector glyphs. Both print backends run this in-page.
export function measurePrintLayout(isAtlas,width){
  const article=document.querySelector('article');
  const height=Math.ceil(article.getBoundingClientRect().height);
  const limit=18000;
  width=Math.ceil(width);
  if(height+2<=limit) return {width,height:height+2};
  if(isAtlas){
    const scale=(limit-8)/height;
    const paper=Math.ceil(width*scale);
    const style=document.createElement('style');
    style.textContent='html:root,body{position:relative;overflow:hidden;width:'+paper+'px;height:'+(limit-4)+'px}'+
      'article.learning-article{position:absolute;top:0;left:0;max-width:none;margin:0;transform-origin:0 0;transform:scale('+scale+')}';
    document.head.append(style);
    return {width:paper,height:limit};
  }

  // Chromium gives all continuation pages the same height. A non-navigated,
  // empty link records the actual end *after* page breaks, including images,
  // equations and widow/orphan handling. It is removed from the final PDF.
  const margin=parseFloat(getComputedStyle(article).paddingBottom);
  const style=document.createElement('style');
  style.textContent='@page{margin:'+margin+'px 0}';
  document.head.append(style);
  article.style.paddingBottom='0';
  const marker=document.createElement('a');
  marker.href='https://candlelight.invalid/print-end';
  marker.setAttribute('aria-hidden','true');
  marker.tabIndex=-1;
  marker.style.cssText='display:block;width:6px;height:3px;margin-top:-3px;break-before:avoid';
  article.append(marker);
  return {width,height:limit,endMarker:marker.href,margin};
}

// Runs in Node, shared by Electron and the browser server. Keep the original
// PDF coordinate space and vector content; only raise the last page's bottom.
export async function finishPrintPDF(bytes,paper){
  if(!paper.endMarker) return Buffer.from(bytes);
  const {PDFDocument,PDFName,PDFArray,PDFNumber}=await import('pdf-lib');
  const pdf=await PDFDocument.load(bytes,{updateMetadata:false});
  const last=pdf.getPage(pdf.getPageCount()-1);
  const annotations=last.node.Annots();
  for(let i=(annotations?.size()??0)-1;i>=0;i--){
    const annotation=annotations.lookup(i);
    const action=annotation.lookup(PDFName.of('A'));
    if(action?.lookup(PDFName.of('URI'))?.decodeText?.()!==paper.endMarker) continue;
    const rect=annotation.lookup(PDFName.of('Rect'),PDFArray);
    const end=rect.lookup(1,PDFNumber).asNumber();
    annotations.remove(i);
    annotation.delete(PDFName.of('A'));
    if(!annotations.size()) last.node.delete(PDFName.of('Annots'));
    const {x,y,width,height}=last.getMediaBox();
    const bottom=Math.floor(end-paper.margin*72/96);
    if(bottom>y && bottom<y+height){
      last.setMediaBox(x,bottom,width,y+height-bottom);
      last.setCropBox(x,bottom,width,y+height-bottom);
    }
    return Buffer.from(await pdf.save({updateFieldAppearances:false}));
  }
  // If a different print engine omits annotations, never guess a crop point.
  return Buffer.from(bytes);
}
