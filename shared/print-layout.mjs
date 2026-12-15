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
  if(isAtlas&&height+2>limit){
    const scale=(limit-8)/height;
    const paper=Math.ceil(width*scale);
    const style=document.createElement('style');
    style.textContent='html:root,body{position:relative;overflow:hidden;width:'+paper+'px;height:'+(limit-4)+'px}'+
      'article.learning-article{position:absolute;top:0;left:0;max-width:none;margin:0;transform-origin:0 0;transform:scale('+scale+')}';
    document.head.append(style);
    return {width:paper,height:limit,multiple:false};
  }
  return {width,height:Math.min(limit,Math.max(400,height+2)),multiple:height>limit};
}
