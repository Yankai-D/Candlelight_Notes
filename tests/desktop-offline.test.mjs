import test from 'node:test';
import assert from 'node:assert/strict';
import net from 'node:net';
import http from 'node:http';
import { mkdtemp, mkdir, writeFile, rm, realpath } from 'node:fs/promises';
import { join, dirname } from 'node:path';
import { tmpdir } from 'node:os';
import { createLocalBridge } from '../desktop/local-bridge.mjs';
import { readLocalJSON } from '../shared/local-api.mjs';
import { createDemo } from '../src/demo.ts';

test('Windows desktop boots, reads and saves notes with all TCP blocked; unreachable model does not break local services',
  { skip: process.platform !== 'win32', timeout: 30000 }, async () => {
  const parent = await realpath(tmpdir()), root = await mkdtemp(join(parent, 'candlelight-offline-'));
  const before = { ...process.env }, listen = net.Server.prototype.listen, connect = net.Socket.prototype.connect;
  let service, tcpAttempts = 0, tcpListeners = 0;
  const socketPath = args => { const value = Array.isArray(args[0]) ? args[0][0] : args[0]; return typeof value === 'string' ? value : value?.path; };
  net.Server.prototype.listen = function (...args) {
    if (!socketPath(args)?.startsWith('\\\\.\\pipe\\')) { tcpListeners++; throw new Error('TCP listening deliberately disabled'); }
    return listen.apply(this, args);
  };
  net.Socket.prototype.connect = function (...args) {
    if (!socketPath(args)?.startsWith('\\\\.\\pipe\\')) {
      tcpAttempts++;
      queueMicrotask(() => this.destroy(Object.assign(new Error('TCP deliberately disabled'), { code:'ECONNREFUSED' })));
      return this;
    }
    return connect.apply(this, args);
  };
  try {
    for (const key of Object.keys(process.env)) if (/^(DEEPSEEK_|READING_TREE_)/.test(key)) delete process.env[key];
    Object.assign(process.env, { PORT:'0', READING_TREE_DESKTOP:'1', READING_TREE_ENV_FILE:join(root,'.env'),
      READING_TREE_STORAGE_PROFILE_DIR:join(root,'profile'), READING_TREE_STORAGE_DIR:join(root,'library'),
      READING_TREE_LIBRARY_DIR:join(root,'builtin'), READING_TREE_STATIC_DIR:join(root,'dist'), READING_TREE_DIAGNOSTIC_DIR:join(root,'logs'),
      DEEPSEEK_API_KEY:'OFFLINE_FIXTURE_ONLY', DEEPSEEK_BASE_URL:'http://127.0.0.1:49271', DEEPSEEK_MODEL:'offline-test' });
    await mkdir(join(root,'builtin')); await mkdir(join(root,'dist'));
    await writeFile(join(root,'.env'),''); await writeFile(join(root,'dist/index.html'),'<title>Offline library</title>');
    service = await import('../server/index.mjs');
    const endpoint = await service.serviceReady;
    assert.equal(typeof endpoint.socketPath, 'string');
    const bridge = createLocalBridge(endpoint);
    const get = path => bridge(new Request('pangzhu://app' + path));
    const config = await readLocalJSON(await get('/api/config'));
    assert.equal(config.configured, true);
    assert.doesNotMatch(JSON.stringify(config), new RegExp(endpoint.token + '|OFFLINE_FIXTURE_ONLY|socketPath'));
    assert.match(await (await get('/')).text(), /Offline library/);
    const post = (path, value, token = config.token) => bridge(new Request('pangzhu://app' + path, {
      method:'POST', signal:AbortSignal.timeout(15000), headers:{'content-type':'application/json','x-reading-tree-token':token}, body:JSON.stringify(value)
    }));
    const storage = value => post('/api/storage', value).then(readLocalJSON);
    const doc = { ...createDemo(), id:'offline-note', demo:false, library:undefined, kind:'text', filename:'local.txt' };
    const source = Buffer.from('Local source with 数学 and θ');
    await storage({action:'import', document:doc, source:{name:'local.txt',data:source.toString('base64')}});
    assert.ok((await storage({action:'list'})).some(row => row.id === doc.id));
    assert.deepEqual(Buffer.from(await (await post('/api/storage',{action:'file',id:doc.id})).arrayBuffer()), source);
    await storage({action:'preference-set', key:'font-size', value:19});
    assert.equal(await storage({action:'preference-get',key:'font-size'}),19);
    assert.equal((await post('/api/storage',{action:'list'},'invalid')).status,403);
    assert.equal(tcpAttempts,0,'Opening, reading and saving must not attempt a model or TCP connection');
    assert.equal(tcpListeners,0,'The desktop must not listen on a network port');
    const untrusted = await new Promise((resolve,reject) => {
      const request = http.get({socketPath:endpoint.socketPath,path:'/api/config',headers:{host:'candlelight.internal'}}, response => {
        response.resume(); response.once('end',()=>resolve(response.statusCode));
      }); request.once('error',reject);
    });
    assert.equal(untrusted,403,'Knowing the pipe name must not expose config or session tokens');
    await assert.rejects(readLocalJSON(await post('/api/test',{})), error =>
      error.status === 400 && /无法连接模型服务/.test(error.message) && error.code !== 'LOCAL_SERVICE_UNAVAILABLE');
    assert.ok(tcpAttempts > 0,'Only explicit model operations may try the blocked network');
    assert.equal((await get('/api/config')).status,200);
    assert.ok((await storage({action:'list'})).some(row => row.id === doc.id));
    assert.equal(service.serviceActivity(),0);
    await service.shutdownService();
    assert.equal((await get('/api/config')).status,503,'Shutdown closes the private pipe');
  } finally {
    await service?.shutdownService();
    net.Server.prototype.listen = listen; net.Socket.prototype.connect = connect;
    for (const key of Object.keys(process.env)) if (!(key in before)) delete process.env[key];
    Object.assign(process.env,before);
    assert.equal(dirname(await realpath(root)),parent); await rm(root,{recursive:true,force:true});
  }
});
