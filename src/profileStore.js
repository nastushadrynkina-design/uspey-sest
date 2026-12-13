import { emptyState } from './model.js';
import { readStored, writeStored, validState, stateKey, legacyKey } from './storage.js';
import { createCloudStorage, sameState, DataError } from './cloudStorage.js';
import { normalizeEmail } from './authValidation.js';

export const profileLabel = profile => profile.profileId === 'guest' ? 'Гость' : profile.email || 'Проверяем вход…';
export function deadline(promise, ms = 15000) {
  let timer;
  return Promise.race([promise, new Promise((_, reject) => {
    timer = setTimeout(() => reject(new DataError('timeout')), ms);
  })]).finally(() => clearTimeout(timer));
}
const textFor = kind => ({
  conflict: 'Списки изменились в другой вкладке или на другом устройстве. Серверные данные не заменены.',
  corrupt: 'Сохранённые данные имеют неподдерживаемый формат. Исходная запись не изменена.',
  read: 'Не удалось загрузить списки. Изменения заблокированы; повторите загрузку.',
  write: 'Изменения не сохранены. Они остались в памяти; повторите сохранение до выхода или перезагрузки.',
}[kind] || 'Не удалось выполнить действие. Повторите попытку.');
export const issueText = issue => issue ? textFor(issue.kind) : '';

// Identity and data change together. Drafts never become another owner's state.
export function createProfileStore({ client = null, storage, cloud = client && createCloudStorage(client),
  events = globalThis.window, timeout = 15000, configError = '', callbackError = false,
  guestLock = globalThis.navigator?.locks } = {}) {
  let s = { profileId: 'checking', email: '', state: emptyState(), phase: 'checking',
    issue: null, unsaved: false, busy: false, authBusy: false, authUncertain: false,
    recovery: false, revision: 0, cloudRevision: null, message: callbackError ? 'Ссылка восстановления недействительна или устарела. Запросите новое письмо.' : '', configError };
  let base = emptyState(), baseline = null, authFlight = null, authTransition = false, started = false, disposed = false;
  let readId = 0, authEventId = 0, subscription;
  const drafts = new Map(), listeners = new Set();
  const publish = patch => { if (!disposed) { s = { ...s, ...patch }; listeners.forEach(fn => fn()); } };
  const current = generation => !disposed && generation === s.revision;
  const disk = () => storage ?? globalThis.localStorage;
  function guestRead() {
    const result = readStored(disk(), 'guest');
    if (result.issue?.kind === 'read') return { ...result, baseline: null };
    try { return { ...result, baseline: { raw: disk().getItem(stateKey),
      legacy: disk().getItem(stateKey) === null ? disk().getItem(legacyKey) : null } }; }
    catch { return { state: emptyState(), issue: { kind: 'read' }, baseline: null }; }
  }
  function guestUnchanged(expected) {
    return expected && disk().getItem(stateKey) === expected.raw
      && (expected.raw !== null || disk().getItem(legacyKey) === expected.legacy);
  }
  function quarantine() {
    if (s.unsaved && s.profileId !== 'checking') drafts.set(s.profileId, {
      state: s.state, base, baseline, cloudRevision: s.cloudRevision, issue: s.issue });
  }
  async function load({ discard = false } = {}) {
    if (s.busy || (s.unsaved && !discard)) return false;
    const generation = s.revision, owner = s.profileId, ticket = ++readId;
    publish({ phase: 'loading', issue: null });
    try {
      let state, issue = null, remoteRevision = null, nextBaseline = null;
      if (owner === 'guest') {
        const result = guestRead(); state = result.state; issue = result.issue; nextBaseline = result.baseline;
      } else {
        const row = await deadline(cloud.read(owner), timeout);
        state = row?.state ?? emptyState(); remoteRevision = row?.revision ?? null;
      }
      if (!current(generation) || ticket !== readId) return false;
      base = state; baseline = nextBaseline;
      const draft = discard ? null : drafts.get(owner);
      if (discard) drafts.delete(owner);
      if (draft && !issue) {
        drafts.delete(owner);
        if (sameState(state, draft.state)) {
          publish({ state, cloudRevision: remoteRevision, phase: 'ready', issue: null, unsaved: false });
        } else {
          const unchanged = owner === 'guest' ? guestUnchanged(draft.baseline)
            : remoteRevision === draft.cloudRevision && sameState(state, draft.base);
          base = draft.base; baseline = draft.baseline;
          publish({ state: draft.state, cloudRevision: draft.cloudRevision, phase: 'ready', unsaved: true,
            issue: { kind: unchanged ? 'write' : 'conflict' }, message: 'Восстановлены несохранённые правки этого владельца из памяти.' });
        }
      } else publish({ state, cloudRevision: remoteRevision, phase: 'ready', issue, unsaved: false });
      return !issue;
    } catch (error) {
      if (current(generation) && ticket === readId) publish({ phase: 'error', issue: { kind: error.kind === 'corrupt' ? 'corrupt' : 'read' } });
      return false;
    }
  }
  async function adopt(session, recovery = false, force = false) {
    const owner = session?.user?.id ?? 'guest';
    if (owner === s.profileId && !force) {
      publish({ email: session?.user?.email ?? '', recovery: recovery || s.recovery });
      return true;
    }
    const message = s.profileId === 'checking' ? s.message : '';
    quarantine(); ++readId;
    publish({ profileId: owner, email: session?.user?.email ?? '', state: emptyState(),
      revision: s.revision + 1, phase: 'loading', busy: false, unsaved: false, issue: null,
      recovery, cloudRevision: null, authUncertain: false, authBusy: false, message });
    return load();
  }
  async function checkSession() {
    if (!client) return adopt(null, false, s.profileId === 'checking');
    if (s.unsaved && !s.authUncertain) { publish({ message: 'Сначала сохраните изменения.' }); return false; }
    const eventTicket = authEventId;
    publish({ authBusy: true });
    try {
      const { data, error } = await deadline(client.auth.getSession(), Math.min(timeout, 10000));
      if (error) throw error;
      if (eventTicket !== authEventId) return false;
      if (data.session) {
        const verified = await deadline(client.auth.getUser(), Math.min(timeout, 10000));
        if (verified.error || !verified.data.user || verified.data.user.id !== data.session.user.id) throw new DataError('session');
      }
      if (eventTicket !== authEventId) return false;
      await adopt(data.session, s.recovery, s.profileId === 'checking');
      publish({ authUncertain: Boolean(authFlight) });
      return true;
    } catch {
      publish({ authUncertain: true, message: 'Не удалось подтвердить сеанс. Повторите проверку. Изменение списков временно недоступно.' });
      return false;
    } finally { publish({ authBusy: false }); }
  }
  function canLeave() {
    if (s.busy || s.unsaved) { publish({ message: 'Сначала сохраните изменения текущего владельца.' }); return false; }
    return !s.authBusy && !authFlight && !authTransition;
  }
  async function authOperation(operation, failureText) {
    if (!client || !canLeave() || s.authUncertain) return false;
    authTransition = true;
    publish({ authBusy: true, message: '' });
    const operationPromise = Promise.resolve().then(operation);
    authFlight = operationPromise;
    const settlement = operationPromise.then(async result => {
      authFlight = null;
      // The response's session may already be stale after a cross-tab Auth change.
      // Always reconcile against the SDK's actual current session instead.
      const checked = await checkSession();
      if (result.error) { publish({ message: failureText }); return false; }
      if (checked && !s.authUncertain) { publish({ message: '' }); return true; }
      return false;
    }, async () => {
      authFlight = null; await checkSession(); publish({ message: failureText }); return false;
    }).catch(() => {
      publish({ authUncertain: true, message: failureText }); return false;
    }).finally(() => { authTransition = false; publish({ authBusy: false }); });
    try { return await deadline(settlement, timeout); }
    catch {
      publish({ authBusy: false, authUncertain: true, message: 'Вход или выход занял слишком много времени. Проверьте фактический сеанс; повторная отправка пока заблокирована.' });
      void checkSession(); return false;
    }
  }
  async function save({ recover = false, legacy = false } = {}) {
    if (s.busy || !s.unsaved || s.authBusy || s.authUncertain) return false;
    if (s.issue?.kind === 'conflict') return false;
    const generation = s.revision, owner = s.profileId, expectedRevision = s.cloudRevision;
    const next = legacy ? s.issue?.legacy : s.state;
    if (!validState(next) || (legacy && owner !== 'guest')) return false;
    const previousBase = base, previousBaseline = baseline;
    publish({ busy: true });
    try {
      let row;
      if (owner === 'guest') {
        const writeGuest = async () => {
          if (!current(generation)) throw new DataError('stale');
          if (!guestUnchanged(previousBaseline)) throw new DataError('conflict');
          writeStored(next, s.issue?.kind === 'write' ? null : s.issue, recover, disk(), 'guest');
          baseline = { raw: disk().getItem(stateKey), legacy: null };
        };
        // The lock makes compare + write atomic between current-app tabs on this origin.
        // In a browser lacking Web Locks do not silently risk overwriting another tab.
        if (guestLock) await guestLock.request('uspey-sest.guest-write', writeGuest);
        else if (typeof window !== 'undefined') throw new DataError('write');
        else await writeGuest(); // Isolated in-memory Node tests, no browser tabs.
      } else {
        const remote = await deadline(cloud.read(owner), timeout);
        if (!current(generation)) return false;
        if (remote && sameState(remote.state, next)) row = remote;
        else {
          if ((remote?.revision ?? null) !== expectedRevision || !sameState(remote?.state ?? emptyState(), previousBase)) throw new DataError('conflict');
          row = await deadline(cloud.write(owner, next, expectedRevision), timeout);
        }
      }
      if (!current(generation)) return false;
      base = next; drafts.delete(owner);
      publish({ state: next, cloudRevision: row?.revision ?? null, issue: null, unsaved: false, message: 'Изменения сохранены.' });
      return true;
    } catch (error) {
      if (current(generation)) {
        baseline = previousBaseline;
        const kind = error.kind === 'conflict' ? 'conflict' : owner === 'guest' && s.issue?.kind === 'corrupt' ? 'corrupt' : 'write';
        publish({ issue: kind === 'corrupt' ? s.issue : { kind }, unsaved: true, message: textFor(kind) });
      }
      return false;
    } finally { if (current(generation)) publish({ busy: false }); }
  }
  function update(transform) {
    if (s.phase !== 'ready' || s.busy || s.unsaved || s.authBusy || s.authUncertain || s.recovery || s.issue) return false;
    const next = transform(s.state);
    if (!validState(next)) return false;
    ++readId; publish({ state: next, unsaved: true, message: '' });
    return save();
  }
  function changed(event) {
    if (s.profileId !== 'guest' || ![stateKey, legacyKey, null].includes(event.key)) return;
    if (s.unsaved || s.busy) publish({ issue: { kind: 'conflict' }, message: textFor('conflict') });
    else void load();
  }
  function focus() {
    if (s.phase === 'ready' && !s.unsaved && !s.busy && !s.authBusy && !s.authUncertain) void load();
  }
  function beforeUnload(event) {
    if (s.unsaved || s.busy || drafts.size) { event.preventDefault(); event.returnValue = ''; }
  }
  return {
    getSnapshot: () => s,
    subscribe(fn) { listeners.add(fn); return () => listeners.delete(fn); },
    async start() {
      if (started) return; started = true;
      if (client) subscription = client.auth.onAuthStateChange((event, session) => {
        // start() verifies INITIAL_SESSION through getSession + getUser itself.
        if (event === 'INITIAL_SESSION') return;
        ++authEventId;
        if (event === 'PASSWORD_RECOVERY') publish({ recovery: true });
        if (authFlight) {
          // Even during our own pending login/logout, an event may come from
          // another tab. Hide the previous owner now; reconcile after settlement.
          // Do not await Auth calls inside the SDK callback.
          quarantine(); ++readId;
          publish({ profileId: 'checking', email: '', state: emptyState(),
            revision: s.revision + 1, phase: 'checking', busy: false, unsaved: false,
            issue: null, cloudRevision: null, authBusy: true, authUncertain: true,
            recovery: event === 'PASSWORD_RECOVERY', message: '' });
          return;
        }
        if (event === 'SIGNED_OUT' || (session?.user?.id && session.user.id !== s.profileId)) {
          void adopt(session, event === 'PASSWORD_RECOVERY');
        } else if (event === 'PASSWORD_RECOVERY') void adopt(session, true);
      }).data.subscription;
      events?.addEventListener('storage', changed); events?.addEventListener('focus', focus);
      events?.addEventListener('beforeunload', beforeUnload);
      await checkSession();
    },
    dispose() {
      disposed = true; subscription?.unsubscribe(); listeners.clear();
      events?.removeEventListener('storage', changed); events?.removeEventListener('focus', focus);
      events?.removeEventListener('beforeunload', beforeUnload);
    },
    actions() {
      const generation = s.revision;
      const bound = fn => (...args) => current(generation) ? fn(...args) : false;
      return {
        update: bound(update), save: bound(() => save()),
        recover: bound((legacy = false) => {
          if (s.profileId !== 'guest' || s.issue?.kind !== 'corrupt') return false;
          publish({ unsaved: true }); return save({ recover: true, legacy });
        }),
        retryRead: bound(() => load()),
        discardAndReload: bound(() => { if (s.busy) return false; return load({ discard: true }); }),
        prepareSwitch: bound(canLeave), checkSession: bound(checkSession),
        signIn: bound((email, password) => authOperation(() => client.auth.signInWithPassword({ email: normalizeEmail(email), password }), 'Не удалось войти. Проверьте email, пароль и соединение.')),
        signOut: bound(() => authOperation(() => client.auth.signOut({ scope: 'local' }), 'Не удалось завершить выход. Проверьте сеанс и повторите.')),
        async requestReset(email, redirectTo) {
          if (!current(generation) || !client || s.authBusy || authFlight || authTransition || s.unsaved || s.busy) return false;
          publish({ authBusy: true, message: '' });
          try {
            const result = await deadline(client.auth.resetPasswordForEmail(normalizeEmail(email), { redirectTo }), timeout);
            if (result.error) throw result.error;
            if (!current(generation)) return false;
            publish({ message: 'Если для этого адреса есть аккаунт, вы получите письмо. Проверьте входящие и спам.' }); return true;
          } catch { if (current(generation)) publish({ message: 'Не удалось запросить письмо. Проверьте соединение и повторите позднее: возможен лимит отправки.' }); return false; }
          finally { if (current(generation)) publish({ authBusy: false }); }
        },
        async changePassword(password) {
          if (!current(generation) || !client || !s.recovery || s.authBusy || s.profileId === 'guest') return false;
          publish({ authBusy: true, message: '' });
          try {
            const result = await deadline(client.auth.updateUser({ password }), timeout);
            if (result.error) throw result.error;
            if (!current(generation)) return false;
            publish({ recovery: false, message: 'Пароль изменён.' }); return true;
          } catch (error) { if (current(generation)) publish({ message: error.kind === 'timeout'
            ? 'Подтверждение смены пароля не получено вовремя. Пароль мог измениться: проверьте вход или запросите новую ссылку.'
            : 'Не удалось изменить пароль. Проверьте требования к паролю или запросите новую ссылку.' }); return false; }
          finally { if (current(generation)) publish({ authBusy: false }); }
        },
      };
    },
  };
}
