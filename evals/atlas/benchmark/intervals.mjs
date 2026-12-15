// An independent arithmetic witness for explicit changes in the two endpoints
// of *one* interval. Do not infer wait times from an unknown submission time.
const offset=/^(?:(?:比之前|比原来)?(?:只)?(晚|早|推迟|延后|提前)(?:了)?(\d{1,6})(分钟|小时|毫秒|秒)|与(?:之前|原来)相同|保持不变|不变)$/u;
const duration=/^(?:而|但|所以|因此|则|说明)?(?:执行|打印|运行)(?:时间|时长|耗时)(?:可能|应当|应该|应)?(?:(增加|缩短|减少|延长)(?:了)?(\d{1,6})(分钟|小时|毫秒|秒)|保持不变|不变)$/u;
const parse=m=>({
  change:m[1]?Number(m[2])*(['早','提前','减少','缩短'].includes(m[1])?-1:1):0,unit:m[3]
});
export function checkIntervals(paragraphs){
  const checks=[];
  for(const [i,p] of paragraphs.entries())for(const text of p.split(/[。！？；\n]/u)){
    const parts=text.normalize('NFKC').replace(/\s+/gu,'').split(',');
    if(parts.length<3||parts.length>5||/误以为|错误|未必|不一定|有人说|不能说|假说|说法/.test(text))continue;
    const first=parts.findIndex(s=>/^(?:如果|若|假如)?(?:一个作业的|作业的|任务的)?开始/u.test(s));
    if(first<0||first>1||first===1&&!['例如','与上次相比','与之前相比'].includes(parts[0]))continue;
    const clauses=parts.slice(first);
    const start=clauses[0].match(/^(?:如果|若|假如)?(?:一个作业的|作业的|任务的)?开始(?:打印|执行|运行)?(?:时刻|时间)?(.+)$/u);
    const end=clauses[1]?.match(/^(?:但|而)?(?:完成|结束)(?:打印|执行|运行)?(?:时刻|时间)?(.+)$/u);
    if(!start||!end||clauses.length>4||clauses.length===4&&!/^(?:那么)?(?:这)?(?:表明|说明)等待时间/u.test(clauses[2]))continue;
    const values=[offset.exec(start[1]),offset.exec(end[1]),duration.exec(clauses.at(-1))];
    if(values.some(m=>!m))continue;
    const parsed=values.map(parse),units=new Set(parsed.map(v=>v.unit).filter(Boolean));
    if(units.size!==1)continue;
    const [a,b,c]=parsed.map(v=>v.change);
    checks.push({paragraph:i+1,text,unit:[...units][0],start:a,end:b,claimed:c,computed:b-a,conflict:b-a!==c});
  }
  return checks;
}
