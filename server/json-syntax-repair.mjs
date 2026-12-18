// A conservative JSON grammar repair, not a permissive content decoder.
// Repairs structural punctuation without filling values or closing truncated
// containers. Opt-in prose fields also allow an invalid extra math escape.
// Every proposed result must still pass the caller's ORIGINAL validator.
export function repairJSONSyntax(raw, { noteText = false } = {}) {
  if (typeof raw !== 'string') return null;
  try { JSON.parse(raw); return null; } catch { /* inspect the malformed wire */ }
  let at=0,depth=0;const edits=[];
  const stop=()=>{throw new Error('Ambiguous or unsupported JSON syntax');};
  const space=()=>{while(/[\t\r\n ]/.test(raw[at]||'\0'))at++;};
  const edit=(offset,before,after,reason)=>edits.push({offset,before,after,reason});
  function string(field) {
    const start=at;if(raw[at++]!=='"')stop();
    for(;at<raw.length;at++){
      if(raw[at]==='"'){
        at++;let token=raw.slice(start,at);
        // Only remove an invalid third escape opposite a matching escaped
        // math opener in the same prose field. Never edit a source quote.
        if (noteText && field === 'text') {
          let open;
          token=token.replace(/(?<!\\)(\\{2,3})([()[\]])/g,(match,slashes,mark,pos)=>{
            if (slashes.length===2 && (mark==='('||mark==='[')) { open=mark==='('?')':']';return match; }
            if (mark!==open) {open=undefined;return match;}
            open=undefined;
            if(slashes.length===2)return match;
            edit(start+pos,'\\','','extra-math-delimiter-escape');
            return match.slice(1);
          });
        }
        JSON.parse(token);return token;
      }
      if(raw[at]==='\\')at++; // JSON.parse checks all escapes, including unicode.
    }
    stop(); // No guessing where a string should end.
  }
  function key() {
    if(raw[at]==='"')return JSON.parse(string());
    // Only an already present identifier directly followed by colon, or a
    // closing quote and colon, may be enclosed. No source-specific key names.
    const start=at,match=/^[A-Za-z_$][A-Za-z0-9_$]*/.exec(raw.slice(at));
    if(!match)stop();at+=match[0].length;
    const closing=raw[at]==='"';if(closing)at++;
    space();if(raw[at]!==':')stop();
    edit(start,'','"','property-opening-quote');
    if(!closing)edit(start+match[0].length,'','"','property-closing-quote');
    return match[0];
  }
  function value(arrayItem=false,field) {
    space();if(++depth>256)stop();
    const char=raw[at];
    if(char==='"')string(field);
    else if(char==='{'||char==='['){
      const object=char==='{',end=object?'}':']',keys=new Set();at++;space();
      if(raw[at]===end){at++;depth--;return;}
      for(;;){
        space();
        let name;
        if(object){
          name=key();if(keys.has(name))stop();keys.add(name);
          space();if(raw[at]!==':')stop();at++;
        }
        value(!object,name);space();
        // An object member cannot be a sibling array element. Only remove
        // this premature brace when the next token is a quoted key + colon
        // and the remaining input supplies an actual closing brace. The same
        // key set still checks for duplicates across the repaired boundary.
        if(object && arrayItem && raw[at]==='}' && /^}\s*,\s*"(?:[^"\\]|\\.)*"\s*:/.test(raw.slice(at))){
          edit(at,'}','','premature-array-object-close');at++;space();
        }
        if(raw[at]===end){at++;break;}
        if(raw[at]===','){
          const comma=at++;space();
          if(raw[at]===end){edit(comma,',','','trailing-comma');at++;break;}
        }else if(object&&(raw[at]==='"'||/^[A-Za-z_$][A-Za-z0-9_$]*"\s*:/.test(raw.slice(at)))){
          // A complete member followed by a quoted member is a missing comma.
          // Array scalar boundaries and unquoted adjacency remain ambiguous.
          edit(at,'',',','member-separator');
        }else stop();
      }
    }else{
      const token=/^(?:true|false|null|-?(?:0|[1-9]\d*)(?:\.\d+)?(?:[eE][+-]?\d+)?)/.exec(raw.slice(at));
      if(!token)stop();at+=token[0].length;
    }
    depth--;
  }
  try {
    value();space();if(at!==raw.length||!edits.length)return null;
    let repaired=raw;
    // The separator and the next key's opening quote can be missing at the
    // same offset. Replay in reverse parser order, including tied offsets.
    for(const e of [...edits].reverse())repaired=repaired.slice(0,e.offset)+e.after+repaired.slice(e.offset+e.before.length);
    JSON.parse(repaired);
    return {raw:repaired,edits,protocol:'json-syntax-v1'};
  }catch{return null;}
}
