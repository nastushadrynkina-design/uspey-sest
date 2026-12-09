import { verifiedBackup } from './storage.js';
// Публичные учебные данные: это имитация, а не проверка личности.
export const mockEmail = 'demo@example.com';
export const mockPassword = 'Demo2026!';
export const demoAccounts = Object.freeze([
  { id: 'demo-1', email: mockEmail, password: mockPassword },
  { id: 'demo-2', email: 'demo2@example.com', password: mockPassword },
]);
export const accountFor = id => demoAccounts.find(account => account.id === id);
export const mockSessionKey = 'uspey-sest.mock-session';
export const normalizeEmail = value => value.trim().toLowerCase();
export function validateLogin(email, password) {
  const errors = {};
  if (!email.trim()) errors.email = 'Введите email';
  else if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) errors.email = 'Введите email в формате name@example.com';
  if (!password) errors.password = 'Введите пароль';
  return errors;
}
export const matchAccount = (email, password) => demoAccounts.find(account => normalizeEmail(email) === account.email && password === account.password);
export const matchesDemo = (email, password) => Boolean(matchAccount(email, password));
export function readMockSession(storage) {
  try {
    storage ??= globalThis.localStorage;
    const raw = storage.getItem(mockSessionKey);
    if (raw === null) return { signedIn: false, profileId: 'guest', issue: null };
    let value;
    try { value = JSON.parse(raw); } catch { return { signedIn: false, profileId: 'guest', issue: 'corrupt' }; }
    const object = value && typeof value === 'object' && !Array.isArray(value) && Object.keys(value).length === 3;
    const legacy = object && value.version === 1 && value.signedIn === true && value.email === mockEmail;
    const valid = object && value.version === 2 && value.signedIn === true && Boolean(accountFor(value.profileId));
    return legacy || valid ? { signedIn: true, profileId: legacy ? 'demo-1' : value.profileId, issue: null }
      : { signedIn: false, profileId: 'guest', issue: 'corrupt' };
  } catch { return { signedIn: false, profileId: 'guest', issue: 'read' }; }
}
export function saveMockSession(storage, profileId = 'demo-1') {
  storage ??= globalThis.localStorage;
  if (!accountFor(profileId)) throw new Error('Unknown account');
  const current = readMockSession(storage);
  if (current.issue) throw new Error(current.issue);
  const raw = storage.getItem(mockSessionKey);
  if (raw !== null && JSON.parse(raw).version === 1) verifiedBackup(storage, mockSessionKey, raw);
  storage.setItem(mockSessionKey, JSON.stringify({ version: 2, signedIn: true, profileId }));
}
export function removeMockSession(storage) {
  storage ??= globalThis.localStorage;
  storage.removeItem(mockSessionKey);
}
