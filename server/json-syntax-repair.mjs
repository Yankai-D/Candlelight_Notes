import { isMathCommand } from '../shared/math.mjs';

// Scan the wire, before JSON.parse can turn \bar into a backspace. Pair
// delimiters within a single prose string and leave quotes, real newlines,
// encoded commands and matrix row separators alone.
function mathEscapes(token, start, edit, validJSON, reviewText) {
  let open, code;
  const delimiter = match => {
    if (match[1].length === 1) edit(start+match.index,'\\','\\\\','missing-math-delimiter-escape');
    if (match[1].length > 2) edit(start+match.index,match[1].slice(2),'','extra-math-delimiter-escape');
  };
  for (const match of token.matchAll(/(\\+)([A-Za-z]+|[^\r\n])|`+|~{3,}|\$+/g)) {
    const [,slashes,name] = match;
    if (!slashes) {
      if (match[0][0] === '$') {
        if (code || validJSON || match[0].length>2) continue;
        if (open?.close === match[0]) {
          if (!/\s/.test(token[match.index-1]))
            for (const pos of open.commands) edit(start+pos,'\\','\\\\','missing-math-command-escape');
          open=undefined;
        } else if (!open && !/[\d\s]/.test(token[match.index+match[0].length] || ' ')) {
          open={close:match[0],commands:[]};
        }
        continue;
      }
      if (!code || code === match[0]) { code = code ? undefined : match[0]; open = undefined; }
      continue;
    }
    if (code || slashes.length > 4) continue;
    if (name === '(' || name === '[') {
      // In an existing formula, a doubled backslash can be a row break
      // followed by optional spacing (e.g. matrix rows separated by \\[2pt]).
      if (open && slashes.length === 4) continue;
      open = { match, close: name === '(' ? ')' : ']', commands: [], fences: 0 };
    } else if (name === ')' || name === ']') {
      if (open?.close === name) {
        // Both \\(…\\) and \\\\(…\\\\) are valid wire formats. Only
        // reconcile differing widths or an invalid odd number of slashes.
        const fixPair = open.match[1].length !== slashes.length || slashes.length % 2;
        if (fixPair) delimiter(open.match);
        for (const pos of open.commands) edit(start+pos,'\\','\\\\','missing-math-command-escape');
        // Only after a failed math validation. TeX's invisible \right.
        // cannot close anything if all preceding fence pairs balance.
        if (validJSON && open.extraRight !== undefined &&
            /^\\\\right\.(?:\s|\\[nr])*$/.test(token.slice(open.extraRight,match.index)))
          edit(start+open.extraRight,'\\\\right.','','extra-math-invisible-fence');
        if (fixPair) delimiter(match);
      }
      open = undefined;
    } else if (validJSON && open && slashes.length === 2 && !reviewText) {
      if (name === 'left') open.fences++;
      if (name === 'right' && --open.fences === -1 && open.extraRight === undefined) open.extraRight = match.index;
    } else if (!validJSON && open && slashes.length === 1 && !/^["/\\]$/.test(name)) {
      if (open.close.startsWith('$') && !isMathCommand(name)) continue;
      if (name === 'u' && /^[a-f0-9]{4}/i.test(token.slice(match.index+2))) continue;
      if (/^[bfnrtu]/.test(name) && (name.length === 1 || !isMathCommand(name))) continue;
      open.commands.push(match.index);
    } else if (reviewText && !validJSON && !open && slashes.length === 1 &&
               /^(?:[A-Za-z]{2,}|[{}|])$/.test(name) && isMathCommand(name)) {
      // Review explanations may cite bare TeX without a math wrapper.
      // Only repair a known command in that prose, never a quoted source.
      edit(start+match.index,'\\','\\\\','missing-math-command-escape');
    }
  }
}

// Edits are emitted in parser order. A missing comma and an opening quote
// can share one offset. Build the result once even for hundreds of commands.
function applyEdits(text, edits, start=0) {
  let cursor = 0;
  const parts = [];
  for (const {offset,before,after} of edits) {
    const index = offset - start;
    parts.push(text.slice(cursor,index),after);
    cursor = index + before.length;
  }
  parts.push(text.slice(cursor));
  return parts.join('');
}

const proseFields = new Set(['text','paragraphs','items','summary']);
const reviewFields = new Set(['summary','problem','instruction','reason']);
export function repairJSONSyntax(raw, { noteText = false, reviewText = false, revision = false, mathFailure = false, onConflict } = {}) {
  if (typeof raw !== 'string') return null;
  let validJSON = false;
  try { JSON.parse(raw); validJSON = true; } catch { /* inspect the malformed wire */ }
  if (validJSON && !mathFailure) return null;
  let at=0,depth=0;const edits=[];
  const stop=()=>{throw new Error('Ambiguous or unsupported JSON syntax');};
  const space=()=>{while(/[\t\r\n ]/.test(raw[at]||'\0'))at++;};
  const edit=(offset,before,after,reason)=>edits.push({offset,before,after,reason});
  function string(field) {
    const start=at;if(raw[at++]!=='"')stop();
    for(;at<raw.length;at++){
      if(raw[at]==='"'){
        at++;let token=raw.slice(start,at);
        if ((noteText && proseFields.has(field)) || (reviewText && reviewFields.has(field))) {
          const first=edits.length;
          mathEscapes(token,start,edit,validJSON,reviewText);
          if(edits.length!==first)token=applyEdits(token,edits.slice(first),start);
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
      const revisionItem=revision && object && arrayItem && field==='edits' && depth===3;
      if(raw[at]===end){at++;depth--;return;}
      for(;;){
        space();
        let name;
        if(object){
          name=key();if(keys.has(name))stop();keys.add(name);
          space();if(raw[at]!==':')stop();at++;
        }
        const valueStart=at;
        value(!object,object ? name : field);space();
        // A writer may repeat a quoted source or echo the empty edits
        // template in the middle of an array. Only strip identical tokens
        // and empty scaffolding, never choose between different payloads.
        if (revisionItem && name==='sourceQuote') {
          const quote=raw.slice(valueStart,at).trim();
          if (quote.startsWith('"')) {
            const duplicate=/^,\s*"sourceQuote"\s*:\s*/.exec(raw.slice(at));
            if (duplicate && raw.startsWith(quote,at+duplicate[0].length)) {
              const repeated=duplicate[0]+quote;
              edit(at,repeated,'','identical-revision-quote');at+=repeated.length;space();
            }
          }
        }
        if (revisionItem && keys.has('findingId') && raw[at]==='}') {
          const echo=/^}\s*,\s*"edits"\s*:\s*\[\s*\]\s*}(?=\s*,\s*\{\s*"findingId"\s*:)/.exec(raw.slice(at));
          if (echo) {
            edit(at+1,echo[0].slice(1),'','empty-revision-array-echo');at+=echo[0].length;break;
          }
          if (/^}\s*,\s*"edits"\s*:/.test(raw.slice(at))) stop();
        }
        // A complete revision target has a closed vocabulary. A finding
        // property cannot be inside it. Leave the comma to the parent,
        // which still checks for duplicates, schema and target validity.
        if (reviewText && object && field === 'target' && keys.has('type') && keys.has('index') &&
            /^,\s*"(?:sourceEvidenceIds|noteEvidenceId|priorFindingId|introducedBy|problem|instruction)"\s*:/.test(raw.slice(at))) {
          edit(at,'','}','missing-review-target-close');break;
        }
        // An object member cannot be a sibling array element. Only remove
        // this premature brace when the next token is a quoted key + colon
        // and the remaining input supplies an actual closing brace. The same
        // key set still checks for duplicates across the repaired boundary.
        const reviewRoot = reviewText && depth === 1;
        if(object && (arrayItem || reviewRoot) && raw[at]==='}' && /^}\s*,\s*"(?:[^"\\]|\\.)*"\s*:/.test(raw.slice(at))){
          edit(at,'}','',reviewRoot ? 'premature-review-close' : 'premature-array-object-close');at++;space();
        }
        if(raw[at]===end){at++;break;}
        // A completed finding followed by a second } and the next labelled
        // finding is still inside the same array. Keep every finding; a
        // missing array terminator or any other ambiguity still fails.
        if (reviewText && !object && field === 'findings' && depth === 2 &&
            raw.slice(valueStart,at).trimStart().startsWith('{') &&
            /^}\s*,\s*\{\s*"id"\s*:\s*"f[1-8]"/.test(raw.slice(at))) {
          edit(at,'}','','surplus-finding-close');at++;space();
        }
        // Block text is scalar. An array cannot close between that scalar
        // and a following citation in the same still-open object. All later
        // keys and the real container boundaries must still parse uniquely.
        if (noteText && object && arrayItem && name==='text' && raw[valueStart]==='"' &&
            raw[at]===']' && /^\]\s*,\s*"(?:sourcePages|sourceQuote)"\s*:/.test(raw.slice(at))) {
          edit(at,']','','surplus-block-text-bracket');at++;space();
        }
        // An incorrect closer can also mean a missing container boundary.
        // Report the location, never discard or merge the following fields.
        if(raw[at]===']'||raw[at]==='}'){
          onConflict?.({offset:at,expected:end,actual:raw[at]});
          stop();
        }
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
    const repaired=applyEdits(raw,edits);
    JSON.parse(repaired);
    return {raw:repaired,edits,protocol:'json-syntax-v1'};
  }catch{return null;}
}
