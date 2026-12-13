import test from 'node:test';
import assert from 'node:assert/strict';
import { createProfileStore } from '../src/profileStore.js';
import { emptyState, changeSelection, transferPurchased, toggleFavorite } from '../src/model.js';
import { stateKey, legacyKey } from '../src/storage.js';
import { DataError } from '../src/cloudStorage.js';
const copy = v => structuredClone(v);
const deferred = () => { let resolve, reject; const promise = new Promise((a,b) => {resolve=a;reject=b;}); return {promise,resolve,reject}; };
const tick = () => new Promise(resolve => setImmediate(resolve));
function memory(initial = {}) {
  const map = new Map(Object.entries(initial));
  return { map, getItem:k=>map.get(k)??null, setItem:(k,v)=>map.set(k,v), removeItem:k=>map.delete(k) };
}
function fixture({ initial = null, entries = {}, rows = {}, timeout = 1000, events } = {}) {
  let session = initial ? { user: { id: initial, email: `${initial}@example.test` } } : null, callback;
  const storage = memory(entries), records = new Map(Object.entries(rows).map(([id,state])=>[id,{user_id:id,state:copy(state),revision:1}]));
  const calls = [];
  const auth = {
    onAuthStateChange(fn) { callback=fn; return {data:{subscription:{unsubscribe(){callback=null;}}}}; },
    async getSession() { return {data:{session},error:null}; },
    async getUser() { return {data:{user:session?.user??null},error:null}; },
    async signInWithPassword({email,password}) {
      calls.push(['login',email]);
      if (password !== 'test-only-password') return {error:{code:'invalid_credentials'}};
      session={user:{id:email.split('@')[0],email}}; callback?.('SIGNED_IN',session);
      return {data:{session},error:null};
    },
    async signOut(options) { calls.push(['logout',options]);session=null;callback?.('SIGNED_OUT',null);return {error:null}; },
    async resetPasswordForEmail() { return {data:{},error:null}; },
    async updateUser() { return {data:{user:session?.user},error:null}; },
  };
  const cloud = {
    async read(id) { calls.push(['read',id]);return copy(records.get(id)??null); },
    async write(id,state,revision) {
      calls.push(['write',id,revision]); const row=records.get(id);
      if ((row?.revision??null)!==revision) throw new DataError('conflict');
      const next={user_id:id,state:copy(state),revision:(revision??0)+1};records.set(id,next);return copy(next);
    },
  };
  const store = createProfileStore({client:{auth},storage,cloud,timeout,events});
  return {store,storage,records,calls,auth,cloud,
    emit(event,id) {session=id?{user:{id,email:`${id}@example.test`}}:null;callback?.(event,session);},
    async login(id) {return store.actions().signIn(`${id}@example.test`,'test-only-password');} };
}
const select = (id,status='available') => s=>changeSelection(s,id,status);

test('guest/А/Б have independent state; reload and repeated login preserve all collections', async () => {
  const f=fixture();await f.store.start();
  await f.store.actions().update(select('bread'));
  await f.login('a');assert.deepEqual(f.store.getSnapshot().state,emptyState());
  await f.store.actions().update(s=>({...s,selection:{eggs:'today'},shopping:{cheese:{purchased:true},lemon:{purchased:false}},favorites:['cheese-omelet']}));
  await f.store.actions().update(transferPurchased);
  const a=copy(f.store.getSnapshot().state);
  assert.equal(a.selection.eggs,'today');assert.equal(a.selection.cheese,'available');assert.deepEqual(a.shopping,{lemon:{purchased:false}});
  await f.store.actions().update(transferPurchased);assert.deepEqual(f.store.getSnapshot().state,a);
  await f.store.actions().signOut();assert.equal(f.store.getSnapshot().state.selection.bread,'available');
  await f.login('b');await f.store.actions().update(s=>toggleFavorite(s,'cheese-toast'));
  await f.store.actions().signOut();await f.login('a');assert.deepEqual(f.store.getSnapshot().state,a);
  const restored=createProfileStore({client:{auth:f.auth},storage:f.storage,cloud:f.cloud});await restored.start();assert.deepEqual(restored.getSnapshot().state,a);
  restored.dispose();f.store.dispose();
});
test('startup and reads never import demo profiles, migrate sessions or write any snapshot', async () => {
  const entries={ [stateKey]:JSON.stringify({...emptyState(),selection:{eggs:'today'}}), [legacyKey]:'{"bread":"today"}',
    'uspey-sest.state.demo-1':'broken','uspey-sest.state.demo-2':'untouched','uspey-sest.mock-session':'{"version":2,"signedIn":true,"profileId":"demo-1"}'};
  const f=fixture({initial:'a',entries});const before=[...f.storage.map];await f.store.start();
  assert.equal(f.store.getSnapshot().profileId,'a');assert.deepEqual(f.store.getSnapshot().state,emptyState());
  assert.deepEqual([...f.storage.map],before);assert.ok(!f.calls.some(c=>c[0]==='write'));
  await f.store.actions().signOut();assert.equal(f.store.getSnapshot().state.selection.eggs,'today');assert.deepEqual([...f.storage.map],before);
});
test('guest legacy read is compatible; explicit empty new snapshot wins', async () => {
  const f=fixture({entries:{[legacyKey]:'{"eggs":"today"}'}});await f.store.start();
  assert.equal(f.store.getSnapshot().state.selection.eggs,'today');assert.equal(f.storage.getItem(stateKey),null);
  await f.store.actions().update(select('cheese'));assert.equal(f.storage.getItem(legacyKey),'{"eggs":"today"}');
  f.storage.setItem(stateKey,JSON.stringify(emptyState()));await f.store.actions().retryRead();assert.deepEqual(f.store.getSnapshot().state,emptyState());
});
test('cloud read error blocks edits and never inserts an empty replacement', async () => {
  const f=fixture({initial:'a'});const read=f.cloud.read;f.cloud.read=async()=>{throw new DataError('read');};
  await f.store.start();assert.equal(f.store.getSnapshot().phase,'error');assert.equal(f.store.actions().update(select('eggs')),false);
  assert.ok(!f.calls.some(c=>c[0]==='write'));f.cloud.read=read;await f.store.actions().retryRead();assert.equal(f.store.getSnapshot().phase,'ready');
});
test('one save in flight, errors retain latest owner draft and block voluntary logout', async () => {
  const f=fixture({initial:'a'});await f.store.start();const gate=deferred(),write=f.cloud.write;
  f.cloud.write=()=>gate.promise;
  const saving=f.store.actions().update(select('eggs'));await tick();
  assert.equal(f.store.getSnapshot().busy,true);assert.equal(f.store.actions().update(select('bread')),false);assert.equal(await f.store.actions().signOut(),false);
  gate.reject(new DataError('write'));await saving;
  assert.equal(f.store.getSnapshot().unsaved,true);assert.equal(await f.store.actions().signOut(),false);
  f.cloud.write=write;assert.equal(await f.store.actions().save(),true);assert.equal(f.records.get('a').state.selection.eggs,'available');
});
test('lost response is reconciled without a duplicate write', async () => {
  const f=fixture({initial:'a'});await f.store.start();const write=f.cloud.write;
  f.cloud.write=async(...args)=>{await write(...args);throw new DataError('write');};
  await f.store.actions().update(select('eggs','today'));assert.equal(f.store.getSnapshot().unsaved,true);
  const writes=f.calls.filter(c=>c[0]==='write').length;
  assert.equal(await f.store.actions().save(),true);assert.equal(f.calls.filter(c=>c[0]==='write').length,writes);
  assert.equal(f.store.getSnapshot().cloudRevision,1);
});
test('concurrent revision conflict preserves server and local draft until explicit reload', async () => {
  const f=fixture({initial:'a',rows:{a:emptyState()}});await f.store.start();
  f.records.set('a',{user_id:'a',revision:2,state:{...emptyState(),selection:{lemon:'today'}}});
  await f.store.actions().update(select('eggs'));assert.equal(f.store.getSnapshot().issue.kind,'conflict');
  assert.equal(f.records.get('a').state.selection.lemon,'today');assert.equal(f.store.getSnapshot().state.selection.eggs,'available');
  assert.equal(await f.store.actions().save(),false);
  await f.store.actions().discardAndReload();assert.equal(f.store.getSnapshot().state.selection.lemon,'today');assert.equal(f.store.getSnapshot().unsaved,false);
});
test('race after read still uses conditional revision and never blind upserts', async () => {
  const f=fixture({initial:'a'});await f.store.start();const write=f.cloud.write;
  f.cloud.write=async(...args)=>{f.records.set('a',{user_id:'a',state:{...emptyState(),favorites:['cheese-toast']},revision:1});return write(...args);};
  await f.store.actions().update(select('eggs'));assert.equal(f.store.getSnapshot().issue.kind,'conflict');
  assert.deepEqual(f.records.get('a').state.favorites,['cheese-toast']);
});
test('forced session switch quarantines draft; old handlers and late responses cannot touch Б', async () => {
  const f=fixture({initial:'a'});await f.store.start();const stale=f.store.actions(),gate=deferred();f.cloud.write=()=>gate.promise;
  const pending=stale.update(select('eggs'));await tick();f.emit('SIGNED_IN','b');await tick();
  assert.equal(f.store.getSnapshot().profileId,'b');assert.deepEqual(f.store.getSnapshot().state,emptyState());
  assert.equal(stale.update(select('bread')),false);gate.resolve({user_id:'a',state:{...emptyState(),selection:{eggs:'available'}},revision:1});await pending;
  assert.deepEqual(f.store.getSnapshot().state,emptyState());f.emit('SIGNED_IN','a');await tick();
  assert.equal(f.store.getSnapshot().unsaved,true);assert.equal(f.store.getSnapshot().state.selection.eggs,'available');
});
test('late read of A never replaces B, including return to A', async () => {
  const f=fixture({initial:'a'}),gate=deferred(),read=f.cloud.read;f.cloud.read=id=>id==='a'?gate.promise:read(id);
  const startup=f.store.start();await tick();f.emit('SIGNED_IN','b');await tick();
  gate.resolve({user_id:'a',state:{...emptyState(),selection:{eggs:'today'}},revision:1});await startup;
  assert.equal(f.store.getSnapshot().profileId,'b');assert.deepEqual(f.store.getSnapshot().state,emptyState());
});
test('token refresh for the same owner does not clear unsaved edits', async () => {
  const f=fixture({initial:'a'});await f.store.start();f.cloud.write=async()=>{throw new DataError('write');};await f.store.actions().update(select('eggs'));
  f.emit('TOKEN_REFRESHED','a');assert.equal(f.store.getSnapshot().unsaved,true);assert.equal(f.store.getSnapshot().state.selection.eggs,'available');
});
test('guest storage conflict does not replace changed disk, recovery verifies backup', async () => {
  const f=fixture({entries:{[stateKey]:'broken',[legacyKey]:'{"eggs":"today"}'}});await f.store.start();
  assert.equal(f.store.getSnapshot().issue.kind,'corrupt');assert.equal(await f.store.actions().recover(true),true);
  assert.ok([...f.storage.map].some(([k,v])=>k.startsWith(stateKey+'.backup.')&&v==='broken'));
  f.storage.setItem(stateKey,JSON.stringify({...emptyState(),selection:{lemon:'today'}}));
  await f.store.actions().update(select('cheese'));assert.equal(f.store.getSnapshot().issue.kind,'conflict');
  assert.equal(JSON.parse(f.storage.getItem(stateKey)).selection.lemon,'today');
});
test('guest backup failure never overwrites original; read failures block edits', async () => {
  const f=fixture({entries:{[stateKey]:'broken'}});await f.store.start();f.storage.setItem=()=>{throw Error('denied');};
  await f.store.actions().recover();assert.equal(f.storage.getItem(stateKey),'broken');assert.equal(f.store.getSnapshot().unsaved,true);
  const g=fixture();g.storage.getItem=()=>{throw Error('denied');};await g.store.start();assert.equal(g.store.actions().update(select('eggs')),false);
});
test('login timeout is finite; uncertain state can be checked; late success adopts only actual session', async () => {
  const f=fixture({timeout:15});await f.store.start();const gate=deferred();f.auth.signInWithPassword=()=>gate.promise;
  const result=await f.login('a');assert.equal(result,false);assert.equal(f.store.getSnapshot().authUncertain,true);
  assert.equal(await f.login('b'),false);
  f.emit('SIGNED_IN','a');gate.resolve({data:{session:{user:{id:'a',email:'a@example.test'}}},error:null});await tick();
  assert.equal(f.store.getSnapshot().profileId,'a');assert.equal(f.store.getSnapshot().authUncertain,false);
});
test('invalid login keeps guest lists; logout failure never announces success', async () => {
  const f=fixture();await f.store.start();await f.store.actions().update(select('bread'));
  assert.equal(await f.store.actions().signIn('a@example.test','wrong'),false);assert.equal(f.store.getSnapshot().profileId,'guest');
  assert.equal(f.store.getSnapshot().state.selection.bread,'available');await f.login('a');
  f.auth.signOut=async()=>({error:{code:'network'}});assert.equal(await f.store.actions().signOut(),false);assert.equal(f.store.getSnapshot().profileId,'a');
});
test('reset response is private for unknown/known email; change password requires recovery', async () => {
  const f=fixture();await f.store.start();await f.store.actions().requestReset('unknown@example.test','http://127.0.0.1:5173/');const message=f.store.getSnapshot().message;
  await f.store.actions().requestReset('known@example.test','http://127.0.0.1:5173/');assert.equal(f.store.getSnapshot().message,message);
  assert.equal(await f.store.actions().changePassword('never-submitted'),false);
  f.emit('PASSWORD_RECOVERY','a');await tick();assert.equal(f.store.getSnapshot().recovery,true);
  assert.equal(await f.store.actions().changePassword('test-only-new-password'),true);assert.equal(f.store.getSnapshot().recovery,false);
});
test('storage events reload clean guest, while dirty guest reports conflict', async () => {
  const events=new EventTarget(),f=fixture({events});await f.store.start();
  const event=()=>{const e=new Event('storage');e.key=stateKey;events.dispatchEvent(e);};
  f.storage.setItem(stateKey,JSON.stringify({...emptyState(),selection:{eggs:'today'}}));event();await tick();assert.equal(f.store.getSnapshot().state.selection.eggs,'today');
  f.storage.setItem=()=>{throw Error('denied');};await f.store.actions().update(select('cheese'));event();assert.equal(f.store.getSnapshot().issue.kind,'conflict');f.store.dispose();
});

test('startup INITIAL_SESSION cannot bypass validation with Auth', async () => {
  const f=fixture({initial:'a'}),get=f.auth.getSession;let verified=0;
  f.auth.getSession=async()=>{f.emit('INITIAL_SESSION','a');return get();};
  f.auth.getUser=async()=>{verified++;return {data:{user:null},error:{code:'network'}};};
  await f.store.start();assert.equal(verified,1);assert.equal(f.store.getSnapshot().authUncertain,true);
  assert.ok(!f.calls.some(c=>c[0]==='write'));
});
test('late successful sign-in reconciles actual Б instead of adopting response А', async () => {
  const f=fixture();await f.store.start();const gate=deferred();f.auth.signInWithPassword=()=>gate.promise;
  const login=f.login('a');await tick();f.emit('SIGNED_IN','b');
  gate.resolve({data:{session:{user:{id:'a',email:'a@example.test'}}},error:null});
  await login;assert.equal(f.store.getSnapshot().profileId,'b');assert.deepEqual(f.store.getSnapshot().state,emptyState());
});
test('two guest controllers sharing disk cannot overwrite the first writer', async () => {
  const storage=memory(),one=createProfileStore({storage}),two=createProfileStore({storage});await one.start();await two.start();
  const [a,b]=await Promise.all([one.actions().update(select('eggs')),two.actions().update(select('lemon'))]);
  assert.equal(Number(a)+Number(b),1);assert.ok(one.getSnapshot().issue?.kind==='conflict'||two.getSnapshot().issue?.kind==='conflict');
  const saved=JSON.parse(storage.getItem(stateKey));assert.equal(Object.keys(saved.selection).length,1);
});

test('external sign-in during reset clears old busy state and ignores late reset completion', async () => {
  const f=fixture();await f.store.start();const gate=deferred();f.auth.resetPasswordForEmail=()=>gate.promise;
  const pending=f.store.actions().requestReset('a@example.test','http://127.0.0.1:5173/');
  assert.equal(f.store.getSnapshot().authBusy,true);f.emit('SIGNED_IN','b');await tick();
  assert.equal(f.store.getSnapshot().profileId,'b');assert.equal(f.store.getSnapshot().authBusy,false);
  gate.resolve({data:{},error:null});await pending;
  assert.equal(f.store.getSnapshot().profileId,'b');assert.equal(f.store.getSnapshot().message,'');
});

test('Auth events hide previous owner immediately while logout is still pending', async () => {
  const f=fixture({initial:'a',rows:{a:{...emptyState(),selection:{eggs:'today'}}}});
  await f.store.start();const gate=deferred();f.auth.signOut=()=>gate.promise;
  const stale=f.store.actions(),logout=stale.signOut();await tick();
  f.emit('SIGNED_IN','b');
  assert.deepEqual(f.store.getSnapshot().state,emptyState());
  assert.notEqual(f.store.getSnapshot().profileId,'a');
  assert.equal(stale.update(select('bread')),false);
  gate.resolve({error:null});await logout;
  assert.equal(f.store.getSnapshot().profileId,'b');
  assert.deepEqual(f.store.getSnapshot().state,emptyState());
  assert.equal(f.records.get('a').state.selection.eggs,'today');f.store.dispose();
});
