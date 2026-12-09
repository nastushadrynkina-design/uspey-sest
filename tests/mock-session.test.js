import test from 'node:test';
import assert from 'node:assert/strict';
import { matchesDemo, validateLogin, readMockSession, saveMockSession, removeMockSession, mockSessionKey } from '../src/mockSession.js';
function storage(entries = {}) {
  const map = new Map(Object.entries(entries));
  return { map, getItem: k => map.get(k) ?? null, setItem: (k, v) => map.set(k, v), removeItem: k => map.delete(k) };
}
test('demo credentials: empty/format errors, normalization and exact password', () => {
  assert.deepEqual(validateLogin('', ''), {email:'Введите email', password:'Введите пароль'});
  assert.ok(validateLogin('bad', 'x').email);
  assert.deepEqual(validateLogin(' demo@example.com ', 'x'), {});
  assert.ok(matchesDemo(' DEMO@example.com ', 'Demo2026!'));
  for (const p of ['demo2026!', 'Demo2026! ', '']) assert.equal(matchesDemo('demo@example.com', p), false);
});
test('session persists without password; removal touches only session, no backups', () => {
  const s = storage({'uspey-sest.state':'application', 'uspey-sest.products':'legacy'});
  assert.deepEqual(readMockSession(s), {signedIn:false,profileId:'guest',issue:null});
  saveMockSession(s);
  assert.deepEqual(JSON.parse(s.getItem(mockSessionKey)), {version:2,signedIn:true,profileId:'demo-1'});
  assert.equal(readMockSession(s).signedIn, true);
  removeMockSession(s); removeMockSession(s);
  assert.deepEqual([...s.map], [['uspey-sest.state','application'],['uspey-sest.products','legacy']]);
});
test('corrupt or unknown session cannot be overwritten; explicit reset only', () => {
  for (const raw of ['{', 'null', '[]', '{}', '{"version":2,"signedIn":true,"email":"demo@example.com"}', '{"version":1,"signedIn":true,"email":"other@example.com"}', '{"version":1,"signedIn":true,"email":"demo@example.com","password":"x"}']) {
    const s = storage({[mockSessionKey]:raw});
    assert.equal(readMockSession(s).issue,'corrupt');
    assert.throws(() => saveMockSession(s)); assert.equal(s.getItem(mockSessionKey),raw);
    removeMockSession(s); assert.equal(s.map.size,0);
  }
});
test('read, write, remove failures preserve data; operations can be retried', () => {
  const s = storage({'uspey-sest.state':'original'});
  const read = s.getItem; s.getItem = () => {throw Error('read');};
  assert.equal(readMockSession(s).issue,'read'); assert.throws(() => saveMockSession(s)); s.getItem = read;
  const write = s.setItem; s.setItem = () => {throw Error('write');};
  assert.throws(() => saveMockSession(s)); assert.equal(s.getItem(mockSessionKey),null); s.setItem = write; saveMockSession(s);
  const remove = s.removeItem; s.removeItem = () => {throw Error('remove');};
  assert.throws(() => removeMockSession(s)); assert.equal(readMockSession(s).signedIn,true);
  s.removeItem=remove; removeMockSession(s); assert.equal(s.getItem('uspey-sest.state'),'original');
});
