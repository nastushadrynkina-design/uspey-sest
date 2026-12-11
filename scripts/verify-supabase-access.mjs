// Run locally in a real Terminal. Inputs and tokens stay in process memory.
import { emitKeypressEvents } from 'node:readline';
import { mkdir, writeFile } from 'node:fs/promises';
import { emptyState } from '../src/model.js';
try { process.loadEnvFile('.env.local'); } catch { /* Also supports process environment. */ }
const url = process.env.VITE_SUPABASE_URL, key = process.env.VITE_SUPABASE_PUBLISHABLE_KEY;
if (!/^https:\/\/[^/]+\.supabase\.co\/?$/.test(url ?? '') || !key?.startsWith('sb_publishable_')) {
  console.error('Нет публичных настроек VITE_SUPABASE_URL / VITE_SUPABASE_PUBLISHABLE_KEY.'); process.exit(1);
}
if (!process.stdin.isTTY) { console.error('Запустите команду самостоятельно в обычном Терминале: нужен скрытый ввод.'); process.exit(1); }
emitKeypressEvents(process.stdin);
async function hidden(label) {
  process.stdout.write(label + ' (ввод скрыт): ');
  process.stdin.setRawMode(true); process.stdin.resume();
  return new Promise((resolve, reject) => {
    let value = '';
    function finish(error) {
      process.stdin.off('keypress', onKey); process.stdin.setRawMode(false); process.stdin.pause(); process.stdout.write('\n');
      if (error) reject(error); else resolve(value);
    }
    function onKey(text, k = {}) {
      if (k.ctrl && k.name === 'c') return finish(new Error('cancel'));
      if (k.name === 'return' || k.name === 'enter') return finish();
      if (k.name === 'backspace') value = value.slice(0, -1);
      else if (text && !k.ctrl && !k.meta && !text.includes('\u001b')) value += text;
    }
    process.stdin.on('keypress', onKey);
  });
}
const sessions = [], created = new Map(), results = [];
async function request(path, { token, method = 'GET', body, prefer } = {}) {
  const headers = { apikey: key, 'Content-Type': 'application/json' };
  if (token) headers.Authorization = `Bearer ${token}`;
  if (prefer) headers.Prefer = prefer;
  const response = await fetch(url.replace(/\/$/, '') + path, { method, headers,
    body: body === undefined ? undefined : JSON.stringify(body), signal: AbortSignal.timeout(12000) });
  let data; try { data = await response.json(); } catch { data = null; }
  return { ok: response.ok, status: response.status, data };
}
function verify(label, value) { results.push({ check: label, passed: Boolean(value) }); if (!value) throw new Error(label); }
const table = '/rest/v1/user_states';
async function own(session) { return request(`${table}?user_id=eq.${session.id}&select=user_id,state,revision`, { token: session.token }); }
async function unchanged(session, expected) {
  const r = await own(session); return r.ok && r.data?.length === 1 && JSON.stringify(r.data[0].state) === JSON.stringify(expected.state) && r.data[0].revision === expected.revision;
}
try {
  console.log('Проверка прямого API А, Б и гостя. Письма не отправляются. Нужны два пустых тестовых аккаунта.');
  for (const name of ['А', 'Б']) {
    const email = (await hidden(`Email ${name}`)).trim().toLowerCase();
    let password = await hidden(`Пароль ${name}`);
    const r = await request('/auth/v1/token?grant_type=password', { method: 'POST', body: { email, password } });
    password = '';
    verify(`Вход ${name}`, r.ok && r.data?.access_token && r.data?.user?.id);
    sessions.push({ token: r.data.access_token, id: r.data.user.id });
  }
  const [a, b] = sessions;
  verify('У А и Б разные владельцы', a.id !== b.id);
  for (const [i, session] of sessions.entries()) {
    const r = await own(session);
    verify(`Аккаунт ${i ? 'Б' : 'А'} пуст: существующие списки не заменяются`, r.ok && Array.isArray(r.data) && r.data.length === 0);
  }
  const states = [
    { ...emptyState(), selection: { eggs: 'today' }, shopping: { cheese: { purchased: true } }, favorites: ['cheese-omelet'] },
    { ...emptyState(), selection: { bread: 'available' }, favorites: ['cheese-toast'] },
  ];
  for (const [i, session] of sessions.entries()) {
    const r = await request(table, { token: session.token, method: 'POST', prefer: 'return=representation', body: { user_id: session.id, state: states[i] } });
    if (r.ok && r.data?.[0]) created.set(session.id, r.data[0]);
    verify(`INSERT своей строки ${i ? 'Б' : 'А'} и revision=1`, r.ok && r.data?.length === 1 && r.data[0].user_id === session.id && r.data[0].revision === 1);
  }
  const allB = await request(`${table}?select=user_id`, { token: b.token });
  verify('Б без фильтра видит только Б', allB.ok && allB.data?.length === 1 && allB.data[0].user_id === b.id);
  const readB = await request(`${table}?user_id=eq.${a.id}&select=*`, { token: b.token });
  verify('Б не читает А по UID', readB.ok && readB.data?.length === 0);
  for (const [name, token] of [['Б', b.token], ['Гость', undefined]]) {
    if (!token) {
      const r = await request(`${table}?select=*`);
      verify('Гость не читает таблицу', [401,403].includes(r.status) || (r.ok && r.data?.length === 0));
    }
    for (const method of ['POST', 'PATCH', 'DELETE']) {
      const r = await request(method === 'POST' ? table : `${table}?user_id=eq.${a.id}`, {
        token, method, prefer: 'return=representation', body: method === 'POST' ? { user_id: a.id, state: emptyState() }
          : method === 'PATCH' ? { state: emptyState() } : undefined,
      });
      verify(`${name} не выполняет ${method} строки А`, [401,403].includes(r.status) || (method !== 'POST' && r.ok && r.data?.length === 0));
      verify(`Строка А неизменна после ${name}/${method}`, await unchanged(a, created.get(a.id)));
    }
  }
  for (const patch of [{ user_id: a.id }, { revision: 99 }]) {
    const r = await request(`${table}?user_id=eq.${b.id}`, { token: b.token, method: 'PATCH', body: patch, prefer: 'return=representation' });
    verify(`Б не меняет ${Object.keys(patch)[0]}`, [401,403].includes(r.status));
  }
  const bad = await request(`${table}?user_id=eq.${a.id}`, { token: a.token, method: 'PATCH', body: { state: { version: 2 } }, prefer: 'return=representation' });
  verify('База отклоняет неправильную форму JSON', !bad.ok && bad.data?.code === '23514');
  const next = { ...states[0], selection: { eggs: 'today', cheese: 'available' }, shopping: {} };
  const update = await request(`${table}?user_id=eq.${a.id}&revision=eq.1`, { token: a.token, method: 'PATCH', body: { state: next }, prefer: 'return=representation' });
  if (update.ok && update.data?.[0]) created.set(a.id, update.data[0]);
  verify('Условный UPDATE А: revision 1 → 2', update.ok && update.data?.length === 1 && update.data[0].revision === 2);
  const stale = await request(`${table}?user_id=eq.${a.id}&revision=eq.1`, { token: a.token, method: 'PATCH', body: { state: emptyState() }, prefer: 'return=representation' });
  verify('Устаревшая revision не заменяет списки', stale.ok && stale.data?.length === 0 && await unchanged(a, created.get(a.id)));
  const reread = await own(a);
  verify('Повторный GET сохраняет продукты, today, покупки и избранное', reread.ok && reread.data?.[0]?.state?.selection?.cheese === 'available' && reread.data[0].state.selection.eggs === 'today' && reread.data[0].state.favorites.includes('cheese-omelet'));
} catch {
  // Deliberately omit raw errors, HTTP bodies, identifiers, emails and tokens.
  console.error('Проверка остановлена. Смотрите названия PASS/FAIL ниже. Секреты не выводятся.');
  if (!results.some(r => !r.passed)) results.push({ check: 'Сеть или ввод: проверка не завершена', passed: false });
} finally {
  for (const session of sessions) {
    const expected = created.get(session.id);
    if (expected) {
      try {
        if (!await unchanged(session, expected)) throw new Error('changed');
        const r = await request(`${table}?user_id=eq.${session.id}&revision=eq.${expected.revision}`, { token: session.token, method: 'DELETE', prefer: 'return=representation' });
        const after = await own(session);
        results.push({ check: `DELETE своей тестовой строки ${sessions.indexOf(session) ? 'Б' : 'А'}`, passed: r.ok && r.data?.length === 1 && after.ok && after.data?.length === 0 });
      } catch { results.push({ check: 'Очистка тестовой строки не подтверждена; не удалять вручную вслепую', passed: false }); }
    }
    try { await request('/auth/v1/logout?scope=local', { token: session.token, method: 'POST' }); } catch { /* Memory-only tokens are never persisted. */ }
  }
  const passed = results.length > 10 && results.every(r => r.passed);
  const report = { passed, completedAt: new Date().toISOString(), checks: results };
  await mkdir('test-results', { recursive: true });
  await writeFile('test-results/supabase-access.json', JSON.stringify(report, null, 2));
  for (const r of results) console.log(`${r.passed ? 'PASS' : 'FAIL'}: ${r.check}`);
  console.log(passed ? 'ИТОГ: PASS. API-изоляция проверена.' : 'ИТОГ: FAIL. Приёмка API не завершена.');
  console.log('Отчёт без секретов: test-results/supabase-access.json');
  process.exitCode = passed ? 0 : 1;
}
