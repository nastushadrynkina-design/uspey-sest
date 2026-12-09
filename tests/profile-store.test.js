import test from 'node:test';
import assert from 'node:assert/strict';
import { createProfileStore } from '../src/profileStore.js';
import { readStored, writeStored, profileKey, stateKey, legacyKey } from '../src/storage.js';
import { readMockSession, saveMockSession, mockSessionKey, matchAccount } from '../src/mockSession.js';
import { emptyState, changeSelection, addMissing, setPurchased, transferPurchased, toggleFavorite } from '../src/model.js';
import { recipes } from '../src/catalog.js';
function memory(initial = {}) {
  const map = new Map(Object.entries(initial));
  return { map, getItem:k => map.get(k) ?? null, setItem:(k,v) => map.set(k,v), removeItem:k => map.delete(k) };
}
const snapshot = store => structuredClone(store.getSnapshot().state);
const choose = (id, status = 'available') => s => changeSelection(s,id,status);

test('three independent profiles, repeated login/logout, reload; explicit permanent account ids', () => {
  const s = memory(), store = createProfileStore(s);
  assert.equal(matchAccount(' DEMO2@example.com ', 'Demo2026!').id,'demo-2');
  assert.equal(matchAccount('demo2@example.com','demo2026!'),undefined);
  const expected = {};
  for (const [id,product] of [['guest','eggs'],['demo-1','cheese'],['demo-2','bread']]) {
    if (id !== 'guest') assert.ok(store.actions().switchTo(id));
    assert.deepEqual(snapshot(store),emptyState());
    store.actions().update(choose(product,'today'));
    store.actions().update(s => toggleFavorite(s,recipes[id === 'guest' ? 0 : id === 'demo-1' ? 1 : 2].id));
    store.actions().update(s => addMissing(s,recipes[3]));
    expected[id] = snapshot(store);
  }
  for (const id of ['guest','demo-1','guest','demo-2','demo-1']) {
    assert.ok(store.actions().switchTo(id)); assert.deepEqual(snapshot(store),expected[id]);
    assert.deepEqual(snapshot(createProfileStore(s)),expected[id]);
  }
  assert.equal(JSON.stringify([...s.map]).includes('Demo2026!'),false);
});

test('old common snapshot stays guest; old saved session maps demo-1 without reading/writing guest data', () => {
  const raw = JSON.stringify({...emptyState(),selection:{eggs:'today'}});
  const oldSession = '{"version":1,"signedIn":true,"email":"demo@example.com"}';
  const s = memory({[stateKey]:raw,[mockSessionKey]:oldSession,[legacyKey]:'{"bread":"available"}'});
  const before = [...s.map], store = createProfileStore(s);
  assert.equal(store.getSnapshot().profileId,'demo-1');assert.deepEqual(snapshot(store),emptyState());assert.deepEqual([...s.map],before);
  store.actions().update(choose('cheese'));assert.equal(s.getItem(stateKey),raw);
  assert.ok(store.actions().switchTo('guest'));assert.equal(snapshot(store).selection.eggs,'today');assert.equal(s.getItem(legacyKey),before[2][1]);
  s.setItem(mockSessionKey,oldSession);saveMockSession(s,'demo-2');
  assert.ok([...s.map].some(([k,v]) => k.startsWith(mockSessionKey+'.backup.') && v === oldSession));
  assert.equal(readMockSession(s).profileId,'demo-2');
});

test('guest-only legacy import, empty new snapshots win, absent accounts never fall back to guest', () => {
  const s = memory({[legacyKey]:'{"eggs":"today"}'}), before=[...s.map];
  assert.equal(readStored(s).state.selection.eggs,'today');
  for (const id of ['demo-1','demo-2']) assert.deepEqual(readStored(s,id).state,emptyState());
  assert.deepEqual([...s.map],before);
  s.setItem(stateKey,JSON.stringify(emptyState()));assert.deepEqual(readStored(s).state,emptyState());
  assert.throws(() => profileKey('unknown'));
});

test('stale callbacks cannot write or switch a new profile, including same-profile logout/login cycles', () => {
  const s=memory(), store=createProfileStore(s), stale=store.actions();
  stale.update(choose('eggs'));store.actions().switchTo('demo-1');
  const before=[...s.map];
  assert.equal(stale.update(choose('bread')),false);assert.equal(stale.save(),false);assert.equal(stale.switchTo('demo-2'),false);
  assert.deepEqual([...s.map],before);assert.deepEqual(snapshot(store),emptyState());
  store.actions().switchTo('guest');assert.equal(stale.update(choose('lemon')),false);
});

test('unsaved edits block entering/exiting profiles; retry saves original owner and latest state', () => {
  const s=memory(),store=createProfileStore(s),write=s.setItem;
  s.setItem=()=>{throw Error('quota');};store.actions().update(choose('eggs'));
  assert.equal(store.actions().prepareSwitch(),false);assert.equal(store.actions().switchTo('demo-1'),false);assert.equal(store.actions().retrySession(),false);
  assert.equal(store.getSnapshot().profileId,'guest');assert.equal(snapshot(store).selection.eggs,'available');
  s.setItem=write;assert.ok(store.actions().save());assert.ok(store.actions().switchTo('demo-1'));
  s.setItem=()=>{throw Error('quota');};store.actions().update(choose('cheese','today'));
  assert.equal(store.actions().switchTo('guest'),false);assert.equal(readMockSession(s).profileId,'demo-1');
  s.setItem=write;store.actions().save();store.actions().switchTo('guest');
  assert.equal(snapshot(store).selection.eggs,'available');assert.equal(readStored(s,'demo-1').state.selection.cheese,'today');
});

test('target read, session write/remove and backup failures keep active profile and source records', () => {
  const oldSession='{"version":1,"signedIn":true,"email":"demo@example.com"}', s=memory(),store=createProfileStore(s);
  store.actions().update(choose('eggs'));const before=[...s.map],get=s.getItem,set=s.setItem,remove=s.removeItem;
  s.getItem=k=>{if(k===profileKey('demo-1'))throw Error('read');return get(k);};
  assert.equal(store.actions().switchTo('demo-1'),false);assert.deepEqual([...s.map],before);s.getItem=get;
  s.setItem=()=>{throw Error('write');};assert.equal(store.actions().switchTo('demo-1'),false);assert.deepEqual([...s.map],before);s.setItem=set;
  store.actions().switchTo('demo-1');s.removeItem=()=>{throw Error('remove');};assert.equal(store.actions().switchTo('guest'),false);assert.equal(store.getSnapshot().profileId,'demo-1');s.removeItem=remove;
  s.setItem(mockSessionKey,oldSession);s.setItem=(k,v)=>{if(k.includes('.backup.'))throw Error('backup');return set(k,v);};
  assert.throws(()=>saveMockSession(s,'demo-2'));assert.equal(s.getItem(mockSessionKey),oldSession);
});

test('corrupt target recovery is scoped, guest legacy never offered/imported to accounts', () => {
  const s=memory({[legacyKey]:'{"eggs":"today"}',[profileKey('demo-1')]:'broken'}),store=createProfileStore(s);
  assert.equal(store.actions().switchTo('demo-1'),false);assert.equal(store.getSnapshot().pendingLegacy,false);
  assert.equal(store.actions().recoverTarget(true),false);assert.equal(s.getItem(profileKey('demo-1')),'broken');
  assert.ok(store.actions().recoverTarget());assert.ok([...s.map].some(([k,v])=>k.startsWith(profileKey('demo-1')+'.backup.')&&v==='broken'));
  assert.equal(s.getItem(legacyKey),'{"eggs":"today"}');assert.ok(store.actions().switchTo('demo-1'));assert.deepEqual(snapshot(store),emptyState());
  const issue=readStored(memory({[stateKey]:'broken'})).issue;
  assert.throws(()=>writeStored(emptyState(),issue,true,s,'demo-2'));assert.equal(s.getItem(profileKey('demo-2')),null);
});

test('active corrupt account recovery and failed backup preserve original, reload read errors disable edits', () => {
  const s=memory({[mockSessionKey]:'{"version":2,"signedIn":true,"profileId":"demo-2"}',[profileKey('demo-2')]:'broken',[legacyKey]:'{"eggs":"today"}'}),store=createProfileStore(s);
  assert.equal(store.getSnapshot().issue.legacy,null);assert.equal(store.actions().recover(true),false);
  const set=s.setItem;s.setItem=()=>{throw Error('backup');};assert.equal(store.actions().recover(),false);assert.equal(s.getItem(profileKey('demo-2')),'broken');s.setItem=set;
  assert.ok(store.actions().recover());assert.deepEqual(readStored(s,'demo-2').state,emptyState());
  const get=s.getItem;s.getItem=k=>{if(k===profileKey('demo-2'))throw Error('read');return get(k);};
  const failed=createProfileStore(s);assert.equal(failed.getSnapshot().issue.kind,'read');assert.equal(failed.actions().update(choose('bread')),false);
  s.getItem=get;assert.ok(failed.actions().retryRead());
});

test('shopping transfer changes only active profile and preserves unrelated purchases, today and favorites', () => {
  const s=memory(),store=createProfileStore(s);store.actions().update(choose('bread'));const guest=s.getItem(stateKey);
  store.actions().switchTo('demo-2');store.actions().update(choose('lemon'));const second=s.getItem(profileKey('demo-2'));
  store.actions().switchTo('demo-1');store.actions().update(state=>({...state,selection:{eggs:'today'},shopping:{cheese:{purchased:true},lemon:{purchased:false}},favorites:['cheese-omelet']}));
  store.actions().update(transferPurchased);const expected=snapshot(store);store.actions().update(transferPurchased);
  assert.deepEqual(snapshot(store),expected);assert.equal(expected.selection.eggs,'today');assert.equal(expected.selection.cheese,'available');assert.deepEqual(expected.shopping,{lemon:{purchased:false}});assert.deepEqual(expected.favorites,['cheese-omelet']);
  assert.equal(s.getItem(stateKey),guest);assert.equal(s.getItem(profileKey('demo-2')),second);
});
