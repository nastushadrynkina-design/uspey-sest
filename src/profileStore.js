import { emptyState } from './model.js';
import { readStored, writeStored } from './storage.js';
import { accountFor, readMockSession, removeMockSession, saveMockSession } from './mockSession.js';

export const profileLabel = id => id === 'guest' ? 'Гость' : `Демо: ${accountFor(id).email}`;

// One owner for both identity and data. No effects save on mount or profile changes.
export function createProfileStore(storage) {
  const session = readMockSession(storage);
  let snapshot = { ...readStored(storage, session.profileId), profileId: session.profileId,
    sessionIssue: session.issue, unsaved: false, transitionError: '', pendingRecovery: null, revision: 0 };
  const listeners = new Set();
  const publish = patch => { snapshot = { ...snapshot, ...patch }; listeners.forEach(fn => fn()); };
  const current = revision => revision === snapshot.revision;
  function switchTo(profileId, revision, reset = false) {
    if (!current(revision)) return false;
    if (snapshot.unsaved) { publish({ transitionError: 'Сначала сохраните изменения текущего профиля: используйте повтор сохранения или восстановление с резервной копией.' }); return false; }
    if (snapshot.sessionIssue && !reset) { publish({ transitionError: 'Сначала повторите чтение или сбросьте повреждённый демонстрационный вход.' }); return false; }
    const target = readStored(storage, profileId);
    if (target.issue) {
      publish({ transitionError: `Не удалось открыть данные профиля «${profileLabel(profileId)}». Переключение не выполнено. ${target.issue.kind === 'corrupt' ? 'Запись повреждена; доступно явное восстановление с резервной копией.' : 'Повторите попытку после восстановления доступа к хранилищу.'}`,
        pendingRecovery: target.issue.kind === 'corrupt' ? profileId : null, pendingLegacy: Boolean(target.issue?.legacy) });
      return false;
    }
    try {
      if (profileId === 'guest') removeMockSession(storage);
      else saveMockSession(storage, profileId);
    } catch {
      publish({ transitionError: 'Не удалось сохранить смену демонстрационного входа. Текущий профиль и его данные сохранены на экране. Повторите попытку.', pendingRecovery: null });
      return false;
    }
    publish({ ...target, profileId, sessionIssue: null, unsaved: false, transitionError: '', pendingRecovery: null, revision: snapshot.revision + 1 });
    return true;
  }
  function save(state, recover, revision) {
    if (!current(revision)) return false;
    try {
      writeStored(state, snapshot.issue, recover, storage, snapshot.profileId);
      publish({ state, issue: null, unsaved: false, transitionError: '' }); return true;
    } catch { publish({ unsaved: true }); return false; }
  }
  return {
    getSnapshot: () => snapshot,
    subscribe(fn) { listeners.add(fn); return () => listeners.delete(fn); },
    // Each render gets actions bound to a generation. Late callbacks cannot write another profile.
    actions() {
      const revision = snapshot.revision;
      return {
        prepareSwitch() {
          if (!current(revision)) return false;
          if (snapshot.unsaved) { publish({ transitionError: 'Сначала сохраните изменения текущего профиля: используйте повтор сохранения или восстановление с резервной копией.' }); return false; }
          return true;
        },
        switchTo: (id, reset = false) => switchTo(id, revision, reset),
        update(transform) {
          if (!current(revision) || snapshot.issue?.kind === 'read') return false;
          const next = transform(snapshot.state); publish({ state: next }); return save(next, false, revision);
        },
        save: () => save(snapshot.state, false, revision),
        recover(legacy = false) {
          if (!current(revision) || snapshot.issue?.kind !== 'corrupt') return false;
          if (legacy && snapshot.profileId !== 'guest') return false;
          const next = legacy ? snapshot.issue.legacy : snapshot.state;
          return Boolean(next) && save(next, true, revision);
        },
        retryRead() {
          if (!current(revision) || snapshot.unsaved) return false;
          const result = readStored(storage, snapshot.profileId);
          publish(result); return !result.issue;
        },
        retrySession() {
          if (!current(revision) || snapshot.unsaved) { publish({ transitionError: 'Сначала сохраните изменения текущего профиля.' }); return false; }
          const next = readMockSession(storage);
          if (next.issue) { publish({ sessionIssue: next.issue }); return false; }
          // Read only: never migrate, save or remove a session during retry.
          const result = readStored(storage, next.profileId);
          publish({ ...result, profileId: next.profileId, sessionIssue: null, transitionError: '', pendingRecovery: null, revision: snapshot.revision + 1 });
          return true;
        },
        recoverTarget(legacy = false) {
          if (!current(revision) || snapshot.unsaved || !snapshot.pendingRecovery) return false;
          const id = snapshot.pendingRecovery;
          if (legacy && id !== 'guest') return false;
          const result = readStored(storage, id);
          try {
            if (result.issue?.kind === 'read') throw Error('Read unavailable');
            if (result.issue?.kind === 'corrupt') {
              const state = legacy && id === 'guest' ? result.issue.legacy : emptyState();
              if (!state) throw Error('No legacy data');
              writeStored(state, result.issue, true, storage, id);
            }
            publish({ pendingRecovery: null, transitionError: `Данные профиля «${profileLabel(id)}» готовы. Повторите вход или выход. При восстановлении повреждённый исходник сохранён в резервной копии.` }); return true;
          } catch { publish({ transitionError: `Не удалось восстановить профиль «${profileLabel(id)}». Исходная запись не заменена. Повторите попытку.` }); return false; }
        },
      };
    },
  };
}
