import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, readFile, writeFile, rm, unlink, readdir } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { randomUUID } from 'node:crypto';
import { FileLibrary } from '../server/file-library.mjs';
import { createDemo } from '../src/demo.ts';
import { ensureNotebooks } from '../shared/notebooks.mjs';
import { positionsKey, readingPosition } from '../shared/reading-position.mjs';
import { freshTemplateLibrary } from '../shared/writing-templates.mjs';
import { createGenerationRecord, readGenerationRecords } from '../server/generation-records.mjs';
import { buildMessages, runModel, validateResult } from '../server/harness.mjs';
import { generationRunExport, groupGenerationRuns } from '../shared/generation-usage.mjs';
import { startWorkflow, workflowRequest } from '../shared/workflow-review.mjs';
import { templateRoutingRequest } from '../shared/template-routing.mjs';

async function fixture(t) {
  const root = await mkdtemp(join(tmpdir(), 'candlelight-maintenance-')); t.after(() => rm(root, { recursive: true, force: true }));
  const options = { profile: join(root, 'profile'), defaultDirectory: join(root, 'library') };
  const store = new FileLibrary(options); await store.command({ action: 'status' });
  const doc = ensureNotebooks({ ...createDemo(), id: 'saved-note', title: 'Saved note', library: undefined, kind: 'text', filename: 'source.txt' });
  await store.command({ action: 'import', document: doc, source: { name: 'source.txt', data: Buffer.from('ORIGINAL').toString('base64') } });
  const entry = store.index.entries[0];
  return { root, options, store, doc, entry, command: command => store.command(command) };
}
test('retirement keeps shared files in place and restores classification without model calls', async t => {
  const f = await fixture(t), bytes = await readFile(f.entry.notePath);
  await f.command({ action: 'reading-position', position: readingPosition(f.doc) });
  await f.command({ action: 'preference-set', key: 'collection', value: { version: 1, folders: [{ id: 'course', name: 'Course' }], items: { [f.doc.id]: { folderId: 'course', status: 'learning', inTree: true } } } });
  const receipt = await f.command({ action: 'retire', id: f.doc.id, mode: 'record' });
  assert.deepEqual(await f.command({ action:'preference-get',key:positionsKey }),[]);
  assert.deepEqual(await f.command({ action: 'list' }), []); assert.deepEqual(await readFile(f.entry.notePath), bytes);
  const reopened = new FileLibrary(f.options); assert.deepEqual(await reopened.command({ action: 'list' }), []);
  await reopened.command({ action: 'retired-restore', id: receipt.id });
  assert.equal((await reopened.command({ action: 'list' }))[0].id, f.doc.id);
  assert.equal((await reopened.command({ action: 'preference-get', key: 'collection' })).items[f.doc.id].folderId, 'course');
  assert.equal((await reopened.command({ action: 'retired-list' })).length, 0);
});
test('recycle bin requires explicit purge and protects edits made by another installation', async t => {
  const f = await fixture(t);
  const receipt = await f.command({ action: 'retire', id: f.doc.id, mode: 'trash' });
  await assert.rejects(f.command({ action: 'retired-purge', id: receipt.id }), /确认/);
  const before = await readFile(f.entry.notePath);
  await writeFile(f.entry.notePath, before.toString().replace('Saved note', 'Changed elsewhere'));
  await assert.rejects(f.command({ action: 'retired-purge', id: receipt.id, confirm: true }), /已被修改/);
  assert.equal(await readFile(f.entry.sourcePath, 'utf8'), 'ORIGINAL');
  await f.command({ action: 'retired-restore', id: receipt.id }); await f.command({ action: 'list' });
  const confirmed = await f.command({ action: 'retire', id: f.doc.id, mode: 'trash' });
  await f.command({ action: 'retired-purge', id: confirmed.id, confirm: true });
  await assert.rejects(readFile(f.entry.notePath), { code: 'ENOENT' }); await assert.rejects(readFile(f.entry.sourcePath), { code: 'ENOENT' });
});
test('complete backup restores exact notes, sources, profile, templates, folders, trees and traces without credentials; undo preserves both spaces', async t => {
  const f = await fixture(t), snapshot = await readFile(f.entry.notePath);
  await f.command({ action: 'learner-save', value: { background: 'User-authored profile', foundations: ['Calculus'], materials: [] }, step: 'complete' });
  await f.command({ action: 'templates-save', value: { ...freshTemplateLibrary(), revision: 1 }, revision: 0 });
  await f.command({ action: 'preference-set', key: 'collection', value: { version: 1, folders: [{ id: 'course', name: 'Course' }], items: {} } });
  await f.command({ action: 'preference-set', key: 'api-key', value: 'DO_NOT_BACKUP' });
  await writeFile(join(f.options.profile, '.env'), 'DEEPSEEK_API_KEY=DO_NOT_BACKUP');
  const treeId = randomUUID(); await mkdir(join(f.store.index.systemDirectory, 'ideal-trees/assets'), { recursive: true });
  await writeFile(join(f.store.index.systemDirectory, 'ideal-trees', treeId + '.json'), JSON.stringify({ id: treeId, status: 'paused', input: { goal: 'Learn' } }));
  await writeFile(join(f.store.index.systemDirectory, 'ideal-trees/assets', 'S' + 'a'.repeat(22) + '.txt'), 'TREE SOURCE');
  await f.command({ action:'reading-position',position:readingPosition({...f.doc,currentChapter:'review',currentPage:6}) });
  const backup = await f.command({ action: 'workspace-backup', directory: join(f.root, 'backups') }); assert.equal(backup.warnings.length, 0);
  const manifest = await readFile(join(backup.directory, 'candlelight-workspace.json'), 'utf8'); assert.ok(!manifest.includes('DO_NOT_BACKUP')); assert.ok(!manifest.includes(f.options.profile));
  const target = new FileLibrary({ profile: join(f.root, 'new-profile'), defaultDirectory: join(f.root, 'new-library') });
  await target.command({ action: 'import', document: { ...f.doc, id: 'old-space', title: 'Keep old workspace' } });
  await writeFile(join(target.profile, '.env'), 'DEEPSEEK_API_KEY=TARGET_ONLY');
  const preview = await target.command({ action: 'workspace-preview', directory: backup.directory }); assert.equal(preview.documents, 1); assert.equal(preview.trees, 1);
  const restored = await target.command({ action: 'workspace-restore', previewId: preview.id, directory: join(f.root, 'restored'), confirm: true });
  assert.notEqual(restored.directory, f.options.defaultDirectory);
  assert.deepEqual(await readFile(target.index.entries[0].notePath), snapshot); assert.equal((await target.command({ action: 'file', id: f.doc.id })).data.toString(), 'ORIGINAL');
  assert.equal((await target.command({ action: 'learner-read' })).knowledge.background, 'User-authored profile');
  assert.ok((await target.command({ action: 'templates-read' })).templates.length >= 2);
  assert.equal((await target.command({ action: 'preference-get', key: 'collection' })).folders[0].name, 'Course');
  assert.equal((await target.command({ action: 'preference-get', key: positionsKey }))[0].currentChapter, 'review');
  assert.equal(await readFile(join(target.profile, '.env'), 'utf8'), 'DEEPSEEK_API_KEY=TARGET_ONLY');
  assert.equal(JSON.parse(await readFile(join(target.index.systemDirectory, 'ideal-trees', treeId + '.json'))).input.goal, 'Learn');
  assert.equal((await new FileLibrary({ profile: target.profile, defaultDirectory: join(f.root, 'new-library') }).command({ action: 'list' })).length, 1, 'Restart must not reimport the previous workspace');
  await target.command({ action: 'workspace-undo', confirm: true }); assert.equal((await target.command({ action: 'list' }))[0].id, 'old-space');
  await target.command({ action: 'workspace-undo', confirm: true }); assert.equal((await target.command({ action: 'list' }))[0].id, f.doc.id);
  assert.deepEqual(await readFile(f.entry.notePath), snapshot);
});
test('damaged or changed backups, traversal and redirected files are rejected before replacing current state', async t => {
  const f = await fixture(t), backup = await f.command({ action: 'workspace-backup', directory: join(f.root, 'backups') });
  const manifestPath = join(backup.directory, 'candlelight-workspace.json'), original = await readFile(manifestPath, 'utf8'), manifest = JSON.parse(original);
  const before = JSON.stringify(f.store.index), preview = await f.command({ action: 'workspace-preview', directory: backup.directory });
  manifest.createdAt++; await writeFile(manifestPath, JSON.stringify(manifest));
  await assert.rejects(f.command({ action: 'workspace-restore', previewId: preview.id, directory: join(f.root, 'restored'), confirm: true }), /变化/);
  manifest.files[0].path = '../outside'; await writeFile(manifestPath, JSON.stringify(manifest));
  await assert.rejects(f.command({ action: 'workspace-preview', directory: backup.directory }));
  await writeFile(manifestPath, original);
  const file = join(backup.directory, JSON.parse(original).files[0].path); await writeFile(file, '{}');
  await assert.rejects(f.command({ action: 'workspace-preview', directory: backup.directory }), /校验失败/);
  assert.equal(JSON.stringify(f.store.index), before);
});

test('knowledge atlas checkpoints and fetched sources survive workspace backup and restore',async t=>{
  const f=await fixture(t),id=randomUUID(),relative='ideal-trees/knowledge-atlases';
  await mkdir(join(f.store.index.systemDirectory,relative,'assets'),{recursive:true});
  const atlas={id,status:'complete',areas:{A1:{lead:'saved explanation'}},notes:{overview:{revision:2,content:{type:'doc',content:[{type:'explanation',attrs:{title:'My annotation'},content:[{type:'paragraph',content:[{type:'text',text:'Edited explanation'}]}]}]}}}};
  await writeFile(join(f.store.index.systemDirectory,relative,id+'.json'),JSON.stringify(atlas));
  const asset='S'+'b'.repeat(22)+'.txt';await writeFile(join(f.store.index.systemDirectory,relative,'assets',asset),'ATLAS SOURCE');
  const backup=await f.command({action:'workspace-backup',directory:join(f.root,'atlas-backup')});
  const target=new FileLibrary({profile:join(f.root,'atlas-profile'),defaultDirectory:join(f.root,'empty')});
  const preview=await target.command({action:'workspace-preview',directory:backup.directory});
  await target.command({action:'workspace-restore',previewId:preview.id,directory:join(f.root,'atlas-restored'),confirm:true});
  assert.deepEqual(JSON.parse(await readFile(join(target.index.systemDirectory,relative,id+'.json'))),atlas);
  assert.equal(await readFile(join(target.index.systemDirectory,relative,'assets',asset),'utf8'),'ATLAS SOURCE');
});
test('a pending state transaction finishes after restart without touching the key', async t => {
  const f = await fixture(t); await writeFile(join(f.options.profile, '.env'), 'KEEP');
  await writeFile(join(f.options.profile, 'workspace-pending.json'), JSON.stringify({ version: 1, index: { ...f.store.index, isolatedWorkspace: true }, preferences: { 'font-size': 20 } }));
  const resumed = new FileLibrary(f.options); await resumed.command({ action: 'status' });
  assert.equal(resumed.index.isolatedWorkspace, true); assert.equal(await resumed.command({ action: 'preference-get', key: 'font-size' }), 20);
  await assert.rejects(readFile(join(f.options.profile, 'workspace-pending.json')), { code: 'ENOENT' }); assert.equal(await readFile(join(f.options.profile, '.env'), 'utf8'), 'KEEP');
});
test('saved backup folders are excluded from live note discovery', async t => {
  const f = await fixture(t); await f.command({ action: 'workspace-backup', directory: f.options.defaultDirectory });
  const other = new FileLibrary({ ...f.options, profile: join(f.root, 'other-profile') }); assert.equal((await other.command({ action: 'list' })).length, 1);
});

test('failed backups and nested restored spaces do not become duplicate live notes', async t => {
  const f = await fixture(t), system = join(f.store.index.systemDirectory, 'ideal-trees');
  await mkdir(system, { recursive: true }); await writeFile(join(system, 'unexpected.log'), 'injected failure');
  await assert.rejects(f.command({ action: 'workspace-backup', directory: f.options.defaultDirectory }), /未识别文件/);
  const failed = (await readdir(f.options.defaultDirectory)).find(name => name.startsWith('烛光笔记备份-'));
  assert.ok(await readFile(join(f.options.defaultDirectory, failed, '.candlelight-incomplete')));
  await unlink(join(system, 'unexpected.log'));
  const other = new FileLibrary({ ...f.options, profile: join(f.root, 'other-profile') }); assert.equal((await other.command({ action: 'list' })).length, 1);
  const backup = await f.command({ action: 'workspace-backup', directory: f.options.defaultDirectory });
  const preview = await f.command({ action: 'workspace-preview', directory: backup.directory });
  await f.command({ action: 'workspace-restore', previewId: preview.id, directory: f.options.defaultDirectory, confirm: true });
  await f.command({ action: 'workspace-undo', confirm: true });
  const restarted = new FileLibrary(f.options); assert.equal((await restarted.command({ action: 'list' })).length, 1); assert.deepEqual(restarted.discoveryIssues, []);
});

test('failed original-file restoration rolls back only its newly created copy', async t => {
  const f = await fixture(t), before = await readFile(f.entry.notePath); await unlink(f.entry.sourcePath);
  const persist = f.store.persist.bind(f.store); f.store.persist = async () => { throw new Error('disk-full fixture'); };
  await assert.rejects(f.command({ action: 'source-restore', id: f.doc.id, source: { data: Buffer.from('RESTORE').toString('base64') } }), /disk-full/);
  await assert.rejects(readFile(f.entry.sourcePath), { code: 'ENOENT' }); assert.deepEqual(await readFile(f.entry.notePath), before);
  f.store.persist = persist;
});

test('missing originals can be restored without touching notes; conflict copies keep both versions', async t => {
  const f = await fixture(t), note = await readFile(f.entry.notePath);
  await unlink(f.entry.sourcePath);
  await f.command({ action: 'source-restore', id: f.doc.id, source: { data: Buffer.from('RESTORED ORIGINAL').toString('base64') } });
  assert.deepEqual(await readFile(f.entry.notePath), note); assert.equal(await readFile(f.entry.sourcePath, 'utf8'), 'RESTORED ORIGINAL');
  await assert.rejects(f.command({ action: 'source-restore', id: f.doc.id, source: { data: 'bm8=' } }), /已存在/);
  await writeFile(f.entry.notePath, note.toString().replace('Saved note', 'External edit'));
  const disk = await f.command({ action: 'conflict-read', id: f.doc.id }); assert.equal(disk.document.title, 'External edit');
  await assert.rejects(f.command({ action: 'save', document: f.doc }), /其他应用修改/, 'Previewing conflict must not silently refresh the write snapshot');
  const copy = await f.command({ action: 'conflict-copy', document: { ...f.doc, title: 'Unsaved local edit' } });
  assert.notEqual(copy.id, f.doc.id); assert.equal(JSON.parse(await readFile(f.entry.notePath)).title, 'External edit');
  const entry = f.store.index.entries.find(item => item.id === copy.id); assert.match(JSON.parse(await readFile(entry.notePath)).title, /Unsaved local edit/); assert.equal(await readFile(entry.sourcePath, 'utf8'), 'RESTORED ORIGINAL');
});

test('generation evidence retains the frozen request and real repair calls while excluding credentials and headers', async t => {
  const f = await fixture(t), chapter = f.doc.chapters[1];
  const request = { action: 'explain', scope: 'selection', instruction: 'Explain the selected concept', revision: f.doc.revision, documentId: f.doc.id, notebookId: 'adaptive', chapterId: chapter.id, anchorId: chapter.content.content[0].attrs.id, document: f.doc,
    learning: { mode: 'adaptive', difficulty: 'standard', style: 'clear' }, knowledge: { background: 'Frozen background', foundations: ['Calculus'] } };
  let calls = 0;
  const record = await createGenerationRecord(f.store.index.systemDirectory, { ...request, apiKey: 'MUST_NOT_PERSIST' }, 'fixture-model', async () => {
    calls++; return new Response(JSON.stringify({ choices: [{ finish_reason: 'stop', message: { content: calls === 1 ? '{}' : JSON.stringify({ title: 'Concept', paragraphs: ['An explanation.'], sourcePages: [2], summary: 'Explained' }) } }], usage: { prompt_tokens: 40, completion_tokens: 20 } }), { status: 200 });
  });
  const raw = await runModel({ baseUrl: 'http://127.0.0.1:1', apiKey: 'SECRET_HEADER_ONLY', model: 'fixture-model' }, buildMessages(request), undefined, record.fetch, { action: 'explain', onCompletion: record.event, onRequest: record.request, onResponse: record.response });
  await record.finish('accepted', validateResult(request, raw)); assert.equal(calls, 2);
  const list = await f.command({ action: 'records-list', id: f.doc.id }); assert.equal(list[0].calls, 2); assert.equal(list[0].repairs, 1); assert.equal(list[0].inputTokens, 80);
  const evidence = await f.command({ action: 'record-read', id: f.doc.id, recordId: record.id });
  assert.equal(evidence.request.knowledge.background, 'Frozen background'); assert.equal(evidence.calls[1].messages.length, 4);
  assert.equal(evidence.calls[0].content, '{}'); assert.equal(evidence.calls[0].stage, 'explain');
  assert.equal(evidence.calls[1].usage.prompt_tokens, 40);
  assert.equal(JSON.parse(evidence.calls[1].content).title, 'Concept');
  assert.equal(evidence.result.summary, 'Explained');
  assert.doesNotMatch(JSON.stringify(evidence), /MUST_NOT_PERSIST|SECRET_HEADER_ONLY|Authorization/);
  const backup = await f.command({ action: 'workspace-backup', directory: join(f.root, 'backups') }); assert.ok(JSON.parse(await readFile(join(backup.directory, 'candlelight-workspace.json'))).files.some(file => file.path.includes(record.id)));
  const receipt = await f.command({ action: 'retire', id: f.doc.id, mode: 'trash' });
  await f.command({ action: 'retired-purge', id: receipt.id, confirm: true });
  assert.deepEqual(await f.command({ action: 'records-list', id: f.doc.id }), []);
});

test('an entire run including the first failure survives 22 further requests and exports as one JSON', async t => {
  const f = await fixture(t), request = { action: 'generate', scope: 'chapter', instruction: 'Translate', revision: 0, documentId: f.doc.id, chapterId: f.doc.chapters[0].id, document: f.doc, learning: { mode: 'translation' } };
  const state = startWorkflow(undefined, 1);
  request.workflow = workflowRequest(state, request.chapterId, f.doc.chapters.length, 0);
  const interrupted = await createGenerationRecord(f.store.index.systemDirectory, request, 'fixture', async () => { throw new Error('network failure'); });
  await assert.rejects(interrupted.fetch('http://127.0.0.1:1', { body: JSON.stringify({ messages: [], max_tokens: 100 }) }));
  await interrupted.finish('failed', undefined, { code: 'MODEL_NETWORK' });
  assert.equal((await readGenerationRecords(f.store.index.systemDirectory, f.doc.id))[0].status, 'failed');
  for (let i = 0; i < 22; i++) {
    request.workflow.attempt++;
    const record = await createGenerationRecord(f.store.index.systemDirectory, request, 'fixture');
    await record.finish('cancelled', undefined, { name: 'AbortError' });
  }
  const list = await readGenerationRecords(f.store.index.systemDirectory, f.doc.id);
  assert.equal(list.length, 23);
  const runs = groupGenerationRuns(list);
  assert.equal(runs.length, 1); assert.equal(runs[0].chapters[0].attempts, 23);
  const dump = JSON.parse(await (await generationRunExport(runs[0], recordId => f.command({ action: 'record-read', id: f.doc.id, recordId }))).text());
  assert.equal(dump.records.length, 23); assert.equal(dump.records[0].id, interrupted.id);
  assert.equal(dump.analysis.calls, 1); assert.equal(dump.analysis.unreportedCalls, 1);
  assert.equal(dump.analysis.failedCalls, 1); assert.equal(dump.analysis.timeline[0].errorCode, 'MODEL_NETWORK');
  assert.equal(dump.records.at(-1).errorCode, 'CANCELLED');
});

test('planning, routing, multiple chapters and naming share an id across pauses but regeneration starts fresh', async t => {
  const f = await fixture(t), system = f.store.index.systemDirectory;
  const trace = { documentId: f.doc.id, notebookId: 'adaptive', runId: randomUUID() };
  const plan = await createGenerationRecord(system, { action: 'bundle-plan', documentId: f.doc.id, planningId: trace.runId,
    title: 'Study', intent: 'Learn', units: [{ id: 'one', sourceId: 's', title: 'Units', pages: [1], excerpts: [] }] }, 'fixture');
  await plan.finish('accepted', { summary: 'Planned' });
  const routing = await createGenerationRecord(system, templateRoutingRequest(f.doc, freshTemplateLibrary()), 'fixture', fetch, trace);
  await routing.finish('accepted', { templateId: 'lecture' });
  const first = startWorkflow(undefined, 2, 'always', trace.runId);
  const resumed = startWorkflow(first, 2);
  for (const [index, state] of [first, resumed, startWorkflow(undefined, 2)].entries()) {
    const chapterId = f.doc.chapters[index % 2].id;
    const record = await createGenerationRecord(system, { action: 'generate', scope: 'chapter', documentId: f.doc.id, chapterId,
      instruction: 'Translate', revision: 0, document: f.doc, learning: { mode: 'translation' }, workflow: workflowRequest(state, chapterId, f.doc.chapters.length, index % 2) }, 'fixture');
    await record.finish('accepted', { blocks: [] });
  }
  const name = await createGenerationRecord(system, { action: 'note-name', header: '', excerpts: 'Original content', standalone: true }, 'fixture', fetch, trace);
  await name.finish('accepted', { title: 'Study' });
  const runs = groupGenerationRuns(await readGenerationRecords(system, f.doc.id));
  assert.equal(runs.length, 2);
  const full = runs.find(run => run.runId === trace.runId);
  assert.deepEqual(full.timeline.map(item => item.action), ['bundle-plan', 'select-template', 'generate', 'generate', 'note-name']);
  assert.equal(full.chapters.length, 2); assert.deepEqual(full.warnings, []);
});

test('legacy records merge across resumes, keep missing history visible and export reported usage just once', async t => {
  const f = await fixture(t), runId = randomUUID(), first = randomUUID(), second = randomUUID();
  const dir = join(f.store.index.systemDirectory, 'generation-records', f.doc.id);
  await mkdir(dir, { recursive: true });
  for (const [i,id] of [first, second].entries()) {
    const stage = i ? 'generate' : 'recovery-plan';
    await writeFile(join(dir,id + '.json'), JSON.stringify({
      id, documentId: f.doc.id, startedAt: i + 1, finishedAt: i + 2, status: i ? 'accepted' : 'failed',
      ...(i ? { resumedFrom: first } : { compacted: true }),
      request: { action: 'generate', chapterId: 'last', workflow: { id: runId, completedChapters: 5, attempt: i + 1 } },
      calls: [{ status: 'response' }], events: [{ stage, promptTokens: i ? 40 : 160, completionTokens: 5 }, { phase: 'execution' }],
    }));
  }
  const [run] = groupGenerationRuns(await readGenerationRecords(f.store.index.systemDirectory, f.doc.id));
  const read = id => readGenerationRecords(f.store.index.systemDirectory, f.doc.id, id);
  const output = JSON.parse(await (await generationRunExport(run, read)).text());
  assert.equal(output.runId, runId); assert.equal(output.analysis.calls, 2);
  assert.equal(output.analysis.inputTokens, 200); assert.equal(output.analysis.outputTokens, 10);
  assert.equal(output.analysis.stageUsage[0].stage, 'recovery-plan');
  assert.equal(output.analysis.stageUsage[0].inputShare, 0.8);
  assert.equal(output.analysis.chapters.length, 1);
  assert.deepEqual(output.analysis.warnings.sort(), ['compacted','legacy','missing-chapters']);
  await assert.rejects(generationRunExport(run, id => id === second ? null : read(id)), /已变更/);
  await assert.rejects(generationRunExport(run, async id => ({ ...await read(id), runId: randomUUID() })), /任务编号/);
});

test('empty billed replies and transport retries keep separate counts, without raw response metadata', async t => {
  const f = await fixture(t), system = f.store.index.systemDirectory;
  let attempt = 0;
  const record = await createGenerationRecord(system, { action: 'note-name', header: '', excerpts: 'Example', standalone: true }, 'offline', async () => {
    if (++attempt === 1) return new Response('PRIVATE_HTTP_BODY', { status: 503 });
    return new Response(JSON.stringify({
      choices: [{ finish_reason: 'stop', message: { content: attempt === 2 ? '' : '{}', reasoning_content: 'PRIVATE_REASONING' } }],
      usage: { prompt_tokens: 8, completion_tokens: 2, other: 'PRIVATE_METADATA' },
    }));
  }, { documentId: f.doc.id, runId: randomUUID() });
  await runModel({ apiKey: 'PRIVATE_KEY', model: 'offline', baseUrl: 'http://127.0.0.1:1' },
    [{ role: 'user', content: 'Test' }], undefined, record.fetch, {
      action: 'note-name', retryDelays: [1,1], onRequest: record.request, onCompletion: record.event, onResponse: record.response,
    });
  await record.finish('accepted', {});
  const [item] = await readGenerationRecords(system, f.doc.id);
  assert.equal(item.calls, 3); assert.equal(item.failedCalls, 2);
  assert.equal(item.stageUsage[0].requests, 3); assert.equal(item.reportedCalls, 2); assert.equal(item.inputTokens, 16);
  const full = await readGenerationRecords(system, f.doc.id, record.id);
  assert.doesNotMatch(JSON.stringify(full), /PRIVATE_/);
});
