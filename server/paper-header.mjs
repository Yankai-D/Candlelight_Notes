// Work on a copy of the first page. Page offsets used by the reader and
// evidence bindings must continue to refer to the original PDF text.
export function cleanPaperHeader(header) {
  return header.normalize('NFKC').replace(/\u00ad/g,'').split(/\r?\n/).map(line=>{
    const text=line.trim();
    if (!/[A-Z]{2}/.test(text) || /[a-z@]/.test(text)) return text;
    // Small capitals are often separate PDF text runs ("S ELECTION").
    const smallCaps=/\b[B-Z] [A-Z]{2,}\b/.test(text) || /\bA BSTRACT\b/.test(text) || /\s{2,}/.test(text);
    return (smallCaps ? text.replace(/\b([A-Z]) (?=[A-Z]{2,}\b)/g,'$1') : text)
      .replace(/\s*-\s*/g,'-').replace(/\s+/g,' ');
  }).join('\n');
}

const venues = ['ICLR','ICML','NeurIPS','NIPS','CVPR','ICCV','ECCV','AAAI','IJCAI','ACL','EMNLP','NAACL',
  'COLM','AISTATS','UAI','KDD','SIGIR','ICRA','IROS','CoRL','MLSys','ICASSP','ICSE','SIGGRAPH','WWW','WSDM'];
const conference = new RegExp('^('+venues.join('|')+')\\s*[,\\u00b7-]?\\s*((?:19|20)\\d{2})(?:\\s*[(\\[]?(Oral|Spotlight|Poster)[)\\]]?)?[. ]*$','i');
const publication = /^(?:published\s+(?:as\s+(?:an?\s+)?(?:conference\s+)?paper\s+)?(?:at|in)|accepted\s+(?:as\s+(?:an?\s+)?(?:conference\s+)?paper\s+)?(?:at|to|by|for)|(?:in\s+)?proceedings\s+of(?:\s+the)?)\s+/i;
const roles = ['Oral','Poster','Spotlight'];

export function paperHeader(header) {
  const lines=cleanPaperHeader(header).split('\n').filter(Boolean);
  const front=lines.slice(0,10);
  const index=front.findIndex(line=>/^(?:abstract\b|摘要|introduction\b)/i.test(line));
  const prefix=front.slice(0,index<0?front.length:index);
  if (prefix.some(line=>/^(?:under review|submitted (?:to|as)|withdrawn|rejected|not accepted)\b/i.test(line))) return;
  for (const i of prefix.keys()) {
    for (const length of [1,2]) {
      const banner=prefix.slice(i,i+length).join(' ').replace(/\s+/g,' ');
      if (!publication.test(banner)) continue;
      const match=conference.exec(banner.replace(publication,''));
      if (!match) continue;
      const venue=venues.find(v=>v.toLowerCase()===match[1].toLowerCase());
      const role=roles.find(r=>r.toLowerCase()===match[3]?.toLowerCase());
      // Recover a small-caps title block before the byline, or a single
      // title-case line with an explicit byline/abstract boundary.
      const following=lines.slice(i+length,i+length+5);
      const titleLines=[];
      for (const part of following) {
        if (!/^[A-Z0-9][A-Z0-9 :()'’.,&/–—-]*$/.test(part) || /^(?:ABSTRACT|INTRODUCTION|KEYWORDS)\b/.test(part)) break;
        titleLines.push(part);
      }
      const byline=following[titleLines.length];
      const mixedTitle=!titleLines.length && /^[A-Z][\p{L}\d :()'’&–—-]+$/u.test(following[0] || '') &&
        (/^abstract\b/i.test(following[1] || '') ||
          (/^\p{Lu}\p{Ll}+\s+\p{Lu}[\p{L}'’-]+(?:\s*(?:,|\d|[*†])|$)/u.test(following[1] || '') &&
           following.slice(2).some(line=>/^abstract\b/i.test(line))));
      const title=mixedTitle ? following[0] : titleLines.join(' ').replace(/-\s+/g,'-');
      const boundary=mixedTitle || byline && (/^[\p{Lu}][\p{Ll}]+[ .-]/u.test(byline) || /^abstract\b/i.test(byline));
      const original=boundary && title.length>=12 && title.length<=260 &&
        !/\b(?:UNIVERSITY|INSTITUTE|DEPARTMENT|AUTHORS?|ANONYMOUS)\b/.test(title) ? title : '';
      return {venue,year:match[2],role,original};
    }
  }
}
