'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { once } = require('node:events');
const { mkdtemp, rm } = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const { centralOrigin, centralSettings } = require('../src/central');
const { callProvider, providerList, keyFor, baseUrlFor } = require('../src/providers');
const { createServer } = require('../src/server');

const model = '32-sosayon';
const key = 'fixture_' + 'x'.repeat(36);
const localUrl = 'http://127.0.0.1:11632/v1';
const httpsUrl = 'https://central-fixture.example/v1';
const user = { role: 'user', content: 'Una pregunta de prueba' };
const answer = (opts = {}) => ({
  model, exact_model: true, choices: [{ message: { content: 'Respuesta privada' } }], ...opts,
});
const json = (data, status = 200) => new Response(JSON.stringify(data), { status });

function adapter(opts = {}) {
  return callProvider({ id: 'central', model, messages: [user], baseUrl: localUrl, ...opts });
}

test('Central is unconfigured and manual-only with no implicit default or public key', () => {
  const cfg = { keys:{central:key},baseUrls:{central:httpsUrl} };
  const central = providerList(cfg,{}).find((item) => item.id === 'central');
  assert.equal(central.ready,false);
  assert.equal(central.manualOnly,true);
  assert.equal(central.fixedModel,true);
  assert.equal(central.baseUrl,'');
  assert.equal(central.hasKey,false);
  assert.equal(baseUrlFor(cfg,'central',{}),'');
  assert.equal(keyFor(cfg,'central',{}),'');
});

test('loopback HTTP or explicitly configured HTTPS only; no endpoint or key shown in metadata', () => {
  for (const value of [
    'file:///etc/passwd', 'http://localhost:11632/v1', 'http://127.0.0.1:11632/v1\n',
    'http://192.168.0.4:11632/v1', 'http://127.0.0.1:80/v1', 'http://127.0.0.1:65536/v1',
    'https://user:key@fixture.example/v1', 'https://fixture.example/v1?token=x',
    'https://fixture.example/api/v1', 'https://fixture.example/v1#private', 'https://127.0.0.1/v1',
    'https://fixture.instabox.tech/v1',
  ]) assert.equal(centralOrigin(value), null, value);
  assert.deepEqual(centralOrigin('http://127.0.0.1:11632'),{root:localUrl,local:true});
  assert.deepEqual(centralOrigin('https://central-fixture.example/'),{root:httpsUrl,local:false});
  assert.equal(centralSettings({FUSION_CENTRAL_URL:httpsUrl}).ready,false);
  const env={FUSION_CENTRAL_URL:httpsUrl,FUSION_CENTRAL_KEY:key};
  assert.equal(centralSettings(env).ready,true);
  const publicConfig=providerList({},env).find(x=>x.id==='central');
  assert.equal(publicConfig.ready,true);
  assert.ok(!JSON.stringify(publicConfig).includes(key));
  assert.ok(!JSON.stringify(publicConfig).includes(httpsUrl));
});

test('local exact alias GET then one POST with only the current message', async () => {
  const actions=[];
  const result=await adapter({
    messages:[{role:'assistant',content:'historial que no se debe enviar'},user],
    fetchImpl: async (url,opts)=>{
      actions.push([url,opts.method,opts.body,opts.redirect,opts.headers]);
      if (opts.method==='GET') return json({data:[{id:model}]});
      return json(answer({exact_model:undefined}));
    },
  });
  assert.equal(result,'Respuesta privada');
  assert.deepEqual(actions.map(a=>a.slice(0,2)), [[localUrl+'/models','GET'],[localUrl+'/chat/completions','POST']]);
  assert.ok(actions.every(a=>a[3]==='error' && !a[4].authorization));
  assert.deepEqual(JSON.parse(actions[1][2]).messages,[user]);
});

test('local alias/single-model mismatch or redirection does not send a prompt', async () => {
  for(const response of [json({data:[{id:'other'}]}),json({data:[{id:model},{id:'other'}]}),json({},307)]){
    const methods=[];
    await assert.rejects(adapter({fetchImpl:async (_url,opts)=>{methods.push(opts.method);return response;}}),/No se envió/);
    assert.deepEqual(methods,['GET']);
  }
});

test('remote key must exist before request; rejects arbitrary model without a request', async () => {
  const fail=async()=>{throw Error('unexpected body escaped');};
  await assert.rejects(adapter({baseUrl:httpsUrl,fetchImpl:fail}),/clave privada/);
  await assert.rejects(adapter({model:'foreign',fetchImpl:fail}),/Solo admite/);
});

test('explicit private HTTPS sends only one POST and requests no secondary model', async () => {
  const calls=[];
  const result=await adapter({baseUrl:httpsUrl,apiKey:key,fetchImpl:async (url,opts)=>{
    calls.push([url,opts]);
    return json(answer());
  }});
  assert.equal(result,'Respuesta privada');
  assert.equal(calls.length,1);
  assert.equal(calls[0][0],httpsUrl+'/chat/completions');
  const o=calls[0][1];
  assert.equal(o.method,'POST');
  assert.equal(o.redirect,'error');
  assert.equal(o.headers.authorization,'Bearer '+key);
  assert.deepEqual(JSON.parse(o.body),{model,messages:[user],stream:false,max_tokens:160});
});

test('HTTPS refuses model substitution and never retries an uncertain POST', async () => {
  for(const response of [answer({model:'other'}),answer({exact_model:false}),answer({exact_model:undefined}),null]){
    let calls=0;
    await assert.rejects(adapter({baseUrl:httpsUrl,apiKey:key,fetchImpl:async ()=>{
      calls++;
      if (!response) throw Error('error contains '+key+' and '+httpsUrl);
      return json(response);
    }}),(err)=>{
      assert.equal(err.name,'ProviderError');
      assert.ok(!err.message.includes(key) && !err.message.includes(httpsUrl));
      return /exacto|confirmar la respuesta/.test(err.message);
    });
    assert.equal(calls,1);
  }
});

test('rejects oversized input, output and secret echoes', async () => {
  let calls=0;
  await assert.rejects(adapter({messages:[{role:'user',content:'z'.repeat(1201)}],fetchImpl:async()=>{calls++}}),/1200/);
  assert.equal(calls,0);
  await assert.rejects(adapter({baseUrl:httpsUrl,apiKey:key,fetchImpl:async()=>json(answer({
    choices:[{message:{content:'x'.repeat(65537)}}],
  }))}),/tamaño permitido/);
  await assert.rejects(adapter({baseUrl:httpsUrl,apiKey:key,fetchImpl:async()=>json(answer({
    choices:[{message:{content:'No mostrar '+key}}],
  }))}),(err)=>{
    assert.match(err.message,/descartó/);
    assert.ok(!err.message.includes(key));
    return true;
  });
});

async function withServer(t,env,callProvider) {
  const dataDir=await mkdtemp(path.join(os.tmpdir(),'fusion-central-mock-'));
  const server=createServer({dataDir,env,callProvider,logger:{error(){}}});
  server.listen(0,'127.0.0.1');
  await once(server,'listening');
  t.after(async()=>{
    server.closeAllConnections();
    await new Promise(resolve=>server.close(resolve));
    await rm(dataDir,{recursive:true,force:true});
  });
  return 'http://127.0.0.1:'+server.address().port;
}

const target={provider:'central',model};
async function chatApi(url,body){
  return fetch(url+'/api/chat',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(body)});
}

test('Fusion API refuses mixed compare, synth or altered aliases before calling anyone', async t => {
  const called=[];
  const url=await withServer(t,{},async args=>{called.push(args);return 'no';});
  for (const body of [
    {targets:[target,{provider:'openai'}],mode:'compare'},
    {targets:[target],mode:'fuse',synthesizer:{provider:'openai'}},
    {targets:[{provider:'ollama'}],mode:'fuse',synthesizer:target},
    {targets:[{provider:'central',model:'wrong'}],mode:'compare'},
  ]) assert.equal((await chatApi(url,{...body,messages:[user]})).status,400);
  assert.deepEqual(called,[]);
});

test('Fusion API calls only Central and returns exact reply using fake private transport', async t => {
  const actions=[];
  const env={FUSION_CENTRAL_URL:httpsUrl,FUSION_CENTRAL_KEY:key};
  const mock=async request=>callProvider({...request,fetchImpl:async (url,options)=>{
    actions.push([url, options.method]);
    assert.equal(options.headers.authorization,'Bearer '+key);
    return json(answer());
  }});
  const url=await withServer(t,env,mock);
  const response=await chatApi(url,{targets:[target],mode:'compare',messages:[user]});
  assert.equal(response.status,200);
  const payload=await response.json();
  assert.equal(payload.results[0].model,model);
  assert.equal(payload.results[0].text,'Respuesta privada');
  assert.equal(payload.fused,null);
  assert.deepEqual(actions,[[httpsUrl+'/chat/completions','POST']]);
  const config=await (await fetch(url+'/api/config')).text();
  assert.ok(!config.includes(key) && !config.includes(httpsUrl));
  const providers=await (await fetch(url+'/api/providers')).text();
  assert.ok(!providers.includes(key) && !providers.includes(httpsUrl));
});

