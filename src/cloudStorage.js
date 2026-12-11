import { validState } from './storage.js';

export class DataError extends Error {
  constructor(kind) { super(kind); this.kind = kind; }
}
export function sameState(a, b) {
  const canonical = value => Array.isArray(value) ? value.map(canonical)
    : value && typeof value === 'object' ? Object.fromEntries(Object.keys(value).sort().map(k => [k, canonical(value[k])])) : value;
  return JSON.stringify(canonical(a)) === JSON.stringify(canonical(b));
}
export function validateRow(row, owner) {
  if (!row || row.user_id !== owner || !validState(row.state)
    || !Number.isSafeInteger(row.revision) || row.revision < 1) throw new DataError('corrupt');
  return row;
}
export function createCloudStorage(client) {
  const columns = 'user_id,state,revision';
  return {
    async read(owner) {
      const { data, error } = await client.from('user_states').select(columns).eq('user_id', owner).maybeSingle();
      if (error) throw new DataError('read');
      return data === null ? null : validateRow(data, owner);
    },
    async write(owner, state, revision) {
      if (!validState(state)) throw new DataError('corrupt');
      const query = revision === null
        ? client.from('user_states').insert({ user_id: owner, state })
        : client.from('user_states').update({ state }).eq('user_id', owner).eq('revision', revision);
      const { data, error } = await query.select(columns).maybeSingle();
      if (error) throw new DataError(error.code === '23505' ? 'conflict' : 'write');
      if (!data) throw new DataError('conflict');
      return validateRow(data, owner);
    },
  };
}
