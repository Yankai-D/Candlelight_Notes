import { createHash } from 'node:crypto';

// Short references are a wire format, never a new source of truth. Each
// request owns its exact bijection; validators and checkpoints keep the
// content-bound IDs. Prose, quotes and unknown references are never rewritten.
export function evidenceExchange(messages, enabled = true) {
  if (!enabled) return { messages, restore: value => value };
  const decoded = messages.map(message => {
    try { return JSON.parse(message.content); } catch { return undefined; }
  });
  const sourceIds = new Map(), noteIds = new Map();
  for (const context of decoded) {
    for (const page of Array.isArray(context?.source) ? context.source : []) {
      for (const excerpt of Array.isArray(page.excerpts) ? page.excerpts : []) {
        if (/^e\d+-\d+-[a-f0-9]{12}$/.test(excerpt.id) && !sourceIds.has(excerpt.id)) sourceIds.set(excerpt.id, `S${sourceIds.size + 1}`);
      }
    }
    for (const block of Array.isArray(context?.blocks) ? context.blocks : []) {
      if (/^n\d+-[a-f0-9]{12}$/.test(block.evidenceId) && !noteIds.has(block.evidenceId)) noteIds.set(block.evidenceId, `B${noteIds.size + 1}`);
    }
  }
  if (!sourceIds.size && !noteIds.size) return { messages, restore: value => value };
  const reverseSource = new Map([...sourceIds].map(([key, value]) => [value, key]));
  const reverseNote = new Map([...noteIds].map(([key, value]) => [value, key]));
  const refs = (value, sources, notes) => {
    if (Array.isArray(value)) return value.map(item => refs(item, sources, notes));
    if (!value || typeof value !== 'object') return value;
    return Object.fromEntries(Object.entries(value).map(([key, item]) => [key,
      key === 'sourceEvidenceIds' && Array.isArray(item) ? item.map(id => sources.get(id) || id)
        : key === 'noteEvidenceId' && typeof item === 'string' ? notes.get(item) || item : refs(item, sources, notes)]));
  };
  return {
    messages: messages.map((message, index) => {
      if (!decoded[index]) return message;
      const value = refs(decoded[index], sourceIds, noteIds);
      for (const page of Array.isArray(value.source) ? value.source : []) {
        for (const excerpt of Array.isArray(page.excerpts) ? page.excerpts : []) excerpt.id = sourceIds.get(excerpt.id) || excerpt.id;
      }
      for (const block of Array.isArray(value.blocks) ? value.blocks : []) {
        if (block.evidenceId) block.evidenceId = noteIds.get(block.evidenceId) || block.evidenceId;
      }
      return { ...message, content: JSON.stringify(value) };
    }),
    restore(raw) {
      try { return JSON.stringify(refs(JSON.parse(raw), reverseSource, reverseNote)); }
      catch { return raw; } // Malformed JSON belongs to the recovery workbench.
    },
  };
}

// The transport and the post-syntax-repair path must decode the same wire
// format. Keep the full digest in the original prompts, cache and validators.
export function stageExchange(messages, stage) {
  const evidence = evidenceExchange(messages, ['knowledge-index', 'chapter-analysis', 'lecture-outline', 'note-review', 'note-review-audit'].includes(stage));
  if (!['note-review', 'note-review-audit', 'note-review-patch'].includes(stage)) return evidence;
  const [system, input, ...rest] = evidence.messages;
  // An auditor can append additional evidence requirements after the schema.
  const lines = system.content.split('\n');
  const schemaLine = lines.findLastIndex(line => line.startsWith('{"$schema":'));
  if (schemaLine === -1 || !input) return evidence;
  let context, schema;
  try {
    context = JSON.parse(input.content);
    schema = JSON.parse(lines[schemaLine]);
  } catch { return evidence; }
  const binding = context?.binding;
  const digest = typeof binding === 'string' ? binding : binding?.candidateDigest;
  if (typeof digest !== 'string' || !/^[a-f0-9]{64}$/.test(digest) ||
      (context.review && context.review.candidateDigest !== digest)) return evidence;
  const variants = schema?.anyOf ?? [schema];
  if (!variants.every(v => v?.properties?.candidateDigest?.type === 'string')) return evidence;

  // Bind the reference to this task as well as this draft. Separate patch
  // groups may refer to different targets on the same unchanged draft.
  const ref = 'D' + createHash('sha256').update(JSON.stringify([stage, { ...context, workflow: undefined }])).digest('hex').slice(0, 16);
  if (typeof binding === 'string') context.binding = ref;
  else binding.candidateDigest = ref;
  if (context.review) context.review.candidateDigest = ref;
  // The decoder accepts older audit replies with optional arrays. Tighten
  // only the outbound schema so completed checkpoints keep their identity.
  const findings = context.review?.findings;
  const requireSources = stage === 'note-review-audit' && Array.isArray(findings) && findings.length &&
    findings.every(f => ['grounding', 'coverage'].includes(f.dimension) || context.review.verifyEvidence?.includes(f.id));
  const targets = context.revisionTargets;
  const writing = stage === 'note-review-patch' && Array.isArray(targets) && targets.length > 0;
  const canDelete = writing && targets.some(t=>t.target?.type === 'delete');
  // Give the reviewer the actual obligations in its example and schema.
  // Keep this projection on the wire so stored draft identities still match.
  const priorIds = stage === 'note-review' ? context.revisionReview?.findings?.map(f=>f.id) : undefined;
  // target.index already selects a visible, digest-bound block. Keep
  // supporting explicit IDs from old checkpoints, but don't ask a reviewer
  // to transcribe a second identifier for the same paragraph.
  if (stage==='note-review') {
    for (let i=0;i<schemaLine;i++) lines[i]=lines[i]
      .replace('noteEvidenceId 选择该块的 evidenceId，','程序按原始段落编号绑定正文，')
      .replace(',"noteEvidenceId":"blocks[0].evidenceId 的实际值"','');
  }
  if (priorIds?.length) {
    const example = lines.findIndex(line=>line.startsWith('只输出 JSON：{"candidateDigest"'));
    const slots = priorIds.map(findingId=>({findingId,status:'resolved 或 unresolved',reason:'根据本次实际改动说明判断依据'}));
    if (example !== -1) lines[example] = lines[example].replace(',"findings":',`,"resolutions":${JSON.stringify(slots)},"findings":`);
  }
  // Previously a recurring issue told the writer to consider deletion
  // even when the auditor had authorized only a replacement. Enforce the
  // operation contract at the provider boundary, including the JSON schema.
  if (writing) context.repairStrategy = '只执行 revisionTargets 的操作和位置，逐组落实已确认问题。替换时写出准确且不与相邻段重复的正文，不擅自合并或删除。';
  for (const v of variants) {
    v.properties.candidateDigest = { type: 'string', pattern: '^D[a-f0-9]{16}$' };
    const resolutions = v.properties.resolutions;
    if (stage==='note-review' && v.properties.findings?.items?.properties) {
      delete v.properties.findings.items.properties.noteEvidenceId;
      v.allOf = [...(v.allOf || []), {
        if: { properties: { verdict: { const: 'revise' } } },
        then: { properties: { findings: { minItems: 1 } } },
        else: { if: { properties: { verdict: { const: 'accept' } } }, then: { properties: { findings: { maxItems: 0 } } } },
      }];
    }
    if (priorIds?.length && resolutions?.items?.properties?.findingId) {
      resolutions.minItems = resolutions.maxItems = priorIds.length;
      resolutions.items.properties.findingId.enum = priorIds;
    }
    const edits = v.properties.edits?.items;
    if (writing && !canDelete && Array.isArray(edits?.anyOf))
      edits.anyOf = edits.anyOf.filter(item=>item.properties?.type?.const !== 'delete');
    const decision = v.properties.decisions?.items;
    if (requireSources && decision?.properties?.sourceEvidenceIds) {
      const ids = decision.properties.sourceEvidenceIds;
      delete ids.default;
      ids.minItems = 1;
      decision.required = [...new Set([...(decision.required || []), 'sourceEvidenceIds'])];
    }
  }
  const operation = stage === 'note-review'
    ? '当前 findings 的 id 从 f1 起逐条编号，不得重复。按 blocks[].index 指明段落，不另填 noteEvidenceId。删除重复段时 delete 指向应删段。先核实问题再给结论，revise 必须有具体 finding；没有待修问题且全部核实通过才用 accept。'
    : stage === 'note-review-audit'
      ? '引用原文时把每个片段的完整编号单独填入 sourceEvidenceIds，保留 S 前缀，不能只在 reason 里写范围。确认前检查 instruction 的动作及位置与 target 完全一致。若要求替换却指示删除，或要求修改别段，不能 confirm；用 refine 给出在原目标内可执行的正确修订。'
      : writing ? '本轮允许的操作仅为 ' + targets.map(t=>t.findingId+'='+t.target.type+'('+t.target.index+')').join('、') + '。' : '';
  const rule = operation + 'candidateDigest 使用当前 binding 中 D 开头的短编号，逐字复制即可。不要自行计算或补全编号。';
  lines.splice(schemaLine, 1, rule, JSON.stringify(schema));
  const prior = rest.map(message => {
    if (message.role !== 'assistant') return message;
    let response;
    try { response = JSON.parse(message.content); } catch { return message; }
    if (response?.candidateDigest !== digest) return message;
    return { ...message, content: JSON.stringify({ ...response, candidateDigest: ref }) };
  });
  return {
    expectedDigest: digest,
    messages: [
      { ...system, content: lines.join('\n') },
      { ...input, content: JSON.stringify(context) }, ...prior,
    ],
    restore(raw) {
      const restored = evidence.restore(raw);
      if (typeof restored !== 'string') return restored;
      let result;
      try { result = JSON.parse(restored); } catch { return restored; }
      if (result?.candidateDigest !== ref) return restored;
      result.candidateDigest = digest;
      return JSON.stringify(result);
    },
  };
}
