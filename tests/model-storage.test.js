import test from 'node:test';
import assert from 'node:assert/strict';
import { products, recipes } from '../src/catalog.js';
import { emptyState, getMatches, changeSelection, addMissing, setPurchased, transferPurchased, toggleFavorite } from '../src/model.js';
import { readStored, writeStored, stateKey, legacyKey, validState } from '../src/storage.js';
const memory = (initial = {}) => {
  const data = new Map(Object.entries(initial));
  return { data, getItem: key => data.has(key) ? data.get(key) : null,
    setItem: (key, value) => data.set(key, value) };
};
test('catalog ids, legacy compositions, portions, amounts and total time', () => {
  assert.equal(Object.keys(products).length, 15); assert.equal(recipes.length, 12);
  assert.equal(new Set(recipes.map(r => r.id)).size, 12);
  const legacy = [['bread','cheese'],['eggs','cheese'],['eggs','tomatoes'],['eggs','tomatoes','onion']];
  const ids = ['cheese-toast','cheese-omelet','tomato-eggs','tomato-onion-omelet'];
  for (const [i, ingredients] of legacy.entries()) {
    assert.equal(recipes[i].id, ids[i]); assert.deepEqual(recipes[i].ingredients, ingredients);
  }
  for (const r of recipes) {
    assert.equal(r.preparationMinutes + r.cookingMinutes, r.minutes);
    assert.ok(r.servings > 0 && Number.isInteger(r.servings));
    assert.equal(new Set(r.ingredients).size, r.ingredients.length);
    assert.deepEqual(Object.keys(r.amounts).sort(), [...r.ingredients].sort());
    for (const id of r.ingredients) { assert.ok(Object.hasOwn(products,id)); assert.ok(r.amounts[id]); }
    assert.ok(r.steps.length > 0 && r.equipment && r.image);
  }
});
test('all 243 original selections: grouping, priority, stable order; quick boundary', () => {
  const ids = ['bread','cheese','eggs','tomatoes','onion'];
  for (let code=0; code<243; code++) {
    let n=code; const selection={};
    for (const id of ids) { const digit=n%3; n=Math.floor(n/3); if(digit) selection[id]=digit===1?'available':'today'; }
    for (const quick of [false,true]) {
      const {available,almostAvailable}=getMatches(selection,quick);
      const expected=recipes.filter(r=>!quick||r.minutes<=15).map((r,index)=>({r,index,missing:r.ingredients.filter(id=>!selection[id]).length,p:r.ingredients.filter(id=>selection[id]==='today').length}));
      assert.deepEqual(available.map(m=>m.recipe.id),expected.filter(m=>m.missing===0).sort((a,b)=>b.p-a.p||a.index-b.index).map(m=>m.r.id));
      assert.deepEqual(almostAvailable.map(m=>m.recipe.id),expected.filter(m=>m.missing===1).map(m=>m.r.id));
    }
  }
  const all=Object.fromEntries(Object.keys(products).map(id=>[id,'available']));
  assert.ok(getMatches(all,true).available.some(m=>m.recipe.minutes===15));
  assert.ok(getMatches(all,true).available.every(m=>m.recipe.minutes<=15));
  assert.ok(getMatches(all,false).available.some(m=>m.recipe.minutes>15));
  assert.deepEqual(getMatches(all,true,[{...recipes[0],minutes:15},{...recipes[1],minutes:16}]).available.map(m=>m.recipe.id),['cheese-toast']);
});
test('shopping deduplicates across recipes; transfer idempotent and preserves other data and today', () => {
  let s={...emptyState(),selection:{eggs:'today',bread:'available'},shopping:{lemon:{purchased:false},cheese:{purchased:true}},favorites:['cheese-omelet']};
  s=addMissing(s,recipes[1]); s=addMissing(s,recipes[0]);
  assert.deepEqual(s.shopping,{lemon:{purchased:false},cheese:{purchased:true}});
  s=changeSelection(s,'cheese','today');
  const before=structuredClone(s), after=transferPurchased(s);
  assert.equal(after.selection.cheese,'today'); assert.equal(after.selection.eggs,'today'); assert.equal(after.selection.bread,'available');
  assert.deepEqual(after.shopping,{lemon:{purchased:false}}); assert.deepEqual(after.favorites,before.favorites);
  assert.deepEqual(transferPurchased(after),after); assert.deepEqual(s,before);
  let next=addMissing(emptyState(),recipes[1]); next=setPurchased(next,'eggs',true);
  const one=transferPurchased(next); assert.equal(one.selection.eggs,'available'); assert.ok(one.shopping.cheese); assert.ok(!one.shopping.eggs);
  next=toggleFavorite(next,'cheese-omelet'); next=toggleFavorite(next,'cheese-omelet'); assert.deepEqual(next.favorites,[]);
});
test('legacy selection migrates in memory, source unchanged; empty new state authoritative', () => {
  const raw='{"eggs":"today","cheese":"available"}', storage=memory({[legacyKey]:raw});
  const result=readStored(storage); assert.equal(result.issue,null); assert.equal(result.state.selection.eggs,'today');
  assert.equal(storage.getItem(stateKey),null); writeStored(result.state,null,false,storage);
  assert.equal(storage.getItem(legacyKey),raw); assert.deepEqual(readStored(storage).state,result.state);
  writeStored(emptyState(),null,false,storage); assert.deepEqual(readStored(storage).state.selection,{});
});
test('malformed types, ids, versions and purchased status are rejected without writes', () => {
  for (const raw of ['{','null','[]','"hello"','5','{"eggs":false}','{"unknown":"available"}','{"eggs":"yes"}']) {
    const storage=memory({[legacyKey]:raw}), result=readStored(storage);
    assert.equal(result.issue.kind,'corrupt'); assert.equal(storage.getItem(legacyKey),raw); assert.equal(storage.getItem(stateKey),null);
  }
  for(const bad of [{...emptyState(),version:2},{...emptyState(),shopping:{eggs:{purchased:'yes'}}},{...emptyState(),favorites:['unknown']},{...emptyState(),favorites:['cheese-toast','cheese-toast']}]) {
    assert.equal(validState(bad),false);
    assert.equal(readStored(memory({[stateKey]:JSON.stringify(bad)})).issue.kind,'corrupt');
  }
});
test('corrupt new state: explicit legacy recovery, verified backup before replacement', () => {
  const storage=memory({[stateKey]:'broken',[legacyKey]:'{"eggs":"today"}'}), result=readStored(storage);
  assert.equal(result.issue.legacy.selection.eggs,'today');
  assert.throws(()=>writeStored(result.state,result.issue,false,storage)); assert.equal(storage.getItem(stateKey),'broken');
  writeStored(result.issue.legacy,result.issue,true,storage);
  assert.ok([...storage.data.entries()].some(([key,val])=>key.startsWith(`${stateKey}.backup.`)&&val==='broken'));
  assert.equal(readStored(storage).state.selection.eggs,'today');
});
test('read/write/backup failures do not modify original; retry writes complete latest state', () => {
  const readFailure={getItem(){throw Error('denied');}};
  assert.equal(readStored(readFailure).issue.kind,'read');
  const storage=memory(), originalSet=storage.setItem;
  storage.setItem=()=>{throw Error('quota');};
  const state={...emptyState(),selection:{eggs:'today'},shopping:{cheese:{purchased:true}},favorites:['cheese-omelet']};
  assert.throws(()=>writeStored(state,null,false,storage)); assert.equal(storage.getItem(stateKey),null);
  storage.setItem=originalSet; writeStored(state,null,false,storage); assert.deepEqual(readStored(storage).state,state);
  const broken=memory({[stateKey]:'broken'}), result=readStored(broken);
  broken.setItem=()=>{throw Error('quota');};
  assert.throws(()=>writeStored(emptyState(),result.issue,true,broken)); assert.equal(broken.getItem(stateKey),'broken');
});
