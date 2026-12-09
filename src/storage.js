import { products, recipes } from './catalog.js';
import { emptyState } from './model.js';

export const stateKey = 'uspey-sest.state';
export const legacyKey = 'uspey-sest.products';
export function profileKey(profileId = 'guest') {
  if (!['guest', 'demo-1', 'demo-2'].includes(profileId)) throw new Error('Unknown profile');
  return profileId === 'guest' ? stateKey : `${stateKey}.${profileId}`;
}
export function verifiedBackup(storage, sourceKey, raw) {
  const prefix = `${sourceKey}.backup.${Date.now()}`;
  let key = prefix, suffix = 0;
  while (storage.getItem(key) !== null) key = `${prefix}.${++suffix}`;
  storage.setItem(key, raw);
  if (storage.getItem(key) !== raw) throw new Error('Backup not verified');
}
const object = value => value !== null && typeof value === 'object' && !Array.isArray(value);
const own = (obj, key) => Object.hasOwn(obj, key);
const recipeIds = new Set(recipes.map(r => r.id));
export function validSelection(value) {
  return object(value) && Object.entries(value).every(([id, status]) =>
    own(products, id) && (status === 'available' || status === 'today'));
}
export function validState(value) {
  return object(value) && value.version === 1 && validSelection(value.selection)
    && object(value.shopping) && Object.entries(value.shopping).every(([id, item]) =>
      own(products, id) && object(item) && typeof item.purchased === 'boolean')
    && Array.isArray(value.favorites) && value.favorites.every(id => recipeIds.has(id))
    && new Set(value.favorites).size === value.favorites.length;
}
function parse(raw, validate) {
  try { const value = JSON.parse(raw); return validate(value) ? value : null; } catch { return null; }
}
export function readStored(storage, profileId = 'guest') {
  try {
    storage ??= globalThis.localStorage;
    const key = profileKey(profileId);
    const raw = storage.getItem(key);
    if (raw !== null) {
      const value = parse(raw, validState);
      if (value) return { state: value, issue: null };
      // Старую запись читаем только как явно предложенный вариант восстановления.
      let legacy = null;
      try { const old = profileId === 'guest' ? storage.getItem(legacyKey) : null; legacy = old === null ? null : parse(old, validSelection); } catch { /* Основная ошибка уже показана. */ }
      return { state: emptyState(), issue: { kind: 'corrupt', key, raw,
        legacy: legacy ? { ...emptyState(), selection: legacy } : null } };
    }
    if (profileId !== 'guest') return { state: emptyState(), issue: null };
    const old = storage.getItem(legacyKey);
    if (old === null) return { state: emptyState(), issue: null };
    const selection = parse(old, validSelection);
    if (!selection) return { state: emptyState(), issue: { kind: 'corrupt', key: legacyKey, raw: old, legacy: null } };
    const state = { ...emptyState(), selection };
    if (!validState(state)) throw new Error('Invalid conversion');
    return { state, issue: null };
  } catch {
    return { state: emptyState(), issue: { kind: 'read' } };
  }
}
// Вся запись сохраняется одним setItem. Старый ключ никогда не перезаписывается.
export function writeStored(state, issue = null, allowRecovery = false, storage, profileId = 'guest') {
  if (!validState(state)) throw new Error('Invalid state');
  if (issue?.kind === 'read') throw new Error('Read unavailable');
  if (issue?.kind === 'corrupt' && !allowRecovery) throw new Error('Recovery required');
  storage ??= globalThis.localStorage;
  const key = profileKey(profileId);
  if (issue?.kind === 'corrupt') {
    if (issue.key !== key && !(profileId === 'guest' && issue.key === legacyKey)) throw new Error('Wrong recovery profile');
    if (storage.getItem(issue.key) !== issue.raw) throw new Error('Source changed; retry reading');
    verifiedBackup(storage, issue.key, issue.raw);
  }
  const raw = JSON.stringify(state);
  if (!validState(JSON.parse(raw))) throw new Error('Invalid serialized state');
  storage.setItem(key, raw);
}
