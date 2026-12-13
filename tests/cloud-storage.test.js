import test from 'node:test';
import assert from 'node:assert/strict';
import { createCloudStorage, sameState, validateRow } from '../src/cloudStorage.js';
import { emptyState } from '../src/model.js';
import { validateLogin, validatePassword } from '../src/authValidation.js';
function fake(response) {
  const calls=[],chain={};
  for(const name of ['select','eq','insert','update']) chain[name]=(...args)=>{calls.push([name,...args]);return chain;};
  chain.maybeSingle=async()=>response;
  return {client:{from(name){calls.push(['from',name]);return chain;}},calls};
}
test('adapter validates owner, version, collections and revision of cloud rows',()=>{
  const row={user_id:'a',state:emptyState(),revision:1};assert.equal(validateRow(row,'a'),row);
  for(const bad of [{...row,user_id:'b'},{...row,revision:0},{...row,revision:'1'},{...row,state:{...emptyState(),favorites:['unknown']}}]) assert.throws(()=>validateRow(bad,'a'));
  assert.ok(sameState({a:1,b:{c:2}},{b:{c:2},a:1}));
});
test('adapter uses owner and revision filters; inserts only user_id/state; missing affected row is conflict',async()=>{
  const f=fake({data:{user_id:'a',state:emptyState(),revision:2},error:null}),cloud=createCloudStorage(f.client);
  await cloud.write('a',emptyState(),1);assert.ok(f.calls.some(c=>c[0]==='eq'&&c[1]==='revision'&&c[2]===1));
  assert.deepEqual(f.calls.find(c=>c[0]==='update')[1],{state:emptyState()});
  const g=fake({data:{user_id:'a',state:emptyState(),revision:1},error:null});await createCloudStorage(g.client).write('a',emptyState(),null);
  assert.deepEqual(g.calls.find(c=>c[0]==='insert')[1],{user_id:'a',state:emptyState()});
  await assert.rejects(createCloudStorage(fake({data:null,error:null}).client).write('a',emptyState(),1),e=>e.kind==='conflict');
});
test('successful absent row differs from failed read; unique violation is first-insert conflict',async()=>{
  assert.equal(await createCloudStorage(fake({data:null,error:null}).client).read('a'),null);
  await assert.rejects(createCloudStorage(fake({data:null,error:{code:'42501'}}).client).read('a'),e=>e.kind==='read');
  await assert.rejects(createCloudStorage(fake({data:null,error:{code:'23505'}}).client).write('a',emptyState(),null),e=>e.kind==='conflict');
});
test('real login validation and password confirmation do not contain a mock credential bypass',()=>{
  assert.deepEqual(validateLogin('', ''),{email:'Введите email',password:'Введите пароль'});
  assert.ok(validateLogin('bad','some password').email);assert.deepEqual(validateLogin(' user@example.test ','anything'),{});
  assert.deepEqual(validateLogin('user@example.test','',true),{});
  assert.ok(validatePassword('short','short').password);assert.ok(validatePassword('long-test-password','different').repeat);
  assert.deepEqual(validatePassword('long-test-password','long-test-password'),{});
});

test('network timeout aborts fetch; caller abort signal is propagated', async () => {
  const {boundedFetch}=await import('../src/supabaseClient.js');
  const fetcher=(_input,{signal})=>new Promise((resolve,reject)=>{
    const abort=()=>reject(new DOMException('Aborted','AbortError'));
    if(signal.aborted) abort(); else signal.addEventListener('abort',abort,{once:true});
  });
  await assert.rejects(boundedFetch(fetcher,5)('https://example.test'),e=>e.name==='AbortError');
  const controller=new AbortController();const request=boundedFetch(fetcher,100)('https://example.test',{signal:controller.signal});controller.abort();
  await assert.rejects(request,e=>e.name==='AbortError');
});

test('callback cleanup removes credentials from query and fragment before SDK network work', async () => {
  const {consumeAuthCallback,callbackHasError}=await import('../src/supabaseClient.js');
  for(const suffix of [
    '?error_description=synthetic&refresh_token=synthetic&keep=1#error_code=otp_expired&access_token=synthetic',
    '?access_token=synthetic&refresh_token=synthetic&expires_in=3600&token_type=bearer&type=recovery&keep=1',
    '?keep=1#access_token=synthetic&refresh_token=synthetic&type=recovery',
  ]) {
    const url=new URL('https://example.test/uspey-sest/'+suffix);
    const params=Object.fromEntries([...new URLSearchParams(url.hash.slice(1)),...url.searchParams]);
    let replaced;const history={state:{test:true},replaceState(state,_title,href){assert.deepEqual(state,this.state);replaced=href;}};
    assert.equal(consumeAuthCallback(url,params,history),true);
    const clean=new URL(replaced);assert.equal(clean.pathname,'/uspey-sest/');assert.equal(clean.search,'?keep=1');assert.equal(clean.hash,'');
    assert.equal(params.refresh_token,'synthetic'); // The SDK's captured params remain usable.
  }
  assert.equal(callbackHasError({href:'https://example.test/?error_description=synthetic'}),true);
  assert.equal(callbackHasError({href:'https://example.test/#error_code=otp_expired'}),true);
  let calls=0;assert.equal(consumeAuthCallback(new URL('https://example.test/?keep=1'),{}, {replaceState(){calls++;}}),false);assert.equal(calls,0);
});
