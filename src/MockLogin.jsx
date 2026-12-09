import React, { useEffect, useRef, useState } from 'react';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Label } from '@/components/ui/label';
import { matchAccount, demoAccounts, validateLogin } from './mockSession.js';

export function MockSessionWarning({ session }) {
  if (!session.issue && !session.removeError) return null;
  return <aside className="storage-warning" role="alert">
    {session.issue === 'read' && <><p>Не удалось проверить сохранённый демонстрационный вход. Основные функции доступны гостю.</p>
      <Button variant="outline" onClick={session.retryRead}>Повторить чтение входа</Button></>}
    {session.issue === 'corrupt' && <><p>Запись демонстрационного входа повреждена или имеет неподдерживаемый формат. Сброс удалит только демонстрационный вход.</p>
      <Button variant="outline" onClick={session.remove}>Сбросить демонстрационный вход</Button></>}
    {session.removeError && <><p>Не удалось удалить демонстрационный вход. Сброс или выход не завершён. Повторите попытку.</p>
      <Button variant="outline" onClick={session.remove}>Повторить удаление входа</Button></>}
  </aside>;
}
export function MockLogin({ session, onClose }) {
  const [email, setEmail] = useState(''), [password, setPassword] = useState('');
  const [errors, setErrors] = useState({}), [message, setMessage] = useState(''), [busy, setBusy] = useState(false);
  const timer = useRef(null), attempt = useRef(0), pending = useRef(false), heading = useRef(null);
  const emailInput = useRef(null), passwordInput = useRef(null);
  function invalidate() { attempt.current += 1; clearTimeout(timer.current); pending.current = false; }
  useEffect(() => { heading.current?.focus(); return invalidate; }, []);
  function cancel() { invalidate(); setPassword(''); onClose(false); }
  function submit(event) {
    event.preventDefault();
    if (pending.current || session.issue) return;
    const next = validateLogin(email, password); setErrors(next); setMessage('');
    if (Object.keys(next).length) { (next.email ? emailInput : passwordInput).current?.focus(); return; }
    pending.current = true; setBusy(true);
    const id = ++attempt.current;
    timer.current = setTimeout(() => {
      if (id !== attempt.current) return;
      pending.current = false; setBusy(false);
      const account = matchAccount(email, password);
      if (!account) { setMessage('Email или пароль не совпадают с демонстрационными данными'); return; }
      if (!session.signIn(account.id)) { setMessage('Вход не выполнен. Проверьте сообщение над формой и повторите попытку.'); return; }
      setPassword(''); onClose(true);
    }, 650);
  }
  return <section className="mock-login" aria-labelledby="login-title" onKeyDown={event => { if (event.key === 'Escape') cancel(); }}>
    <Card><h2 id="login-title" tabIndex="-1" ref={heading}>Демонстрационный вход</h2>
      <p className="hint" id="login-help">Учебный режим. Используйте демонстрационные данные.</p>
      <div className="demo-credentials">{demoAccounts.map(account => <p key={account.id}><a href={`mailto:${account.email}`}>{account.email}</a></p>)}<p>Общий пароль: <strong>{demoAccounts[0].password}</strong></p></div>
      <p className="hint">У каждого аккаунта свой список продуктов, покупок и избранного.</p>
      <form noValidate onSubmit={submit} aria-describedby="login-help" aria-busy={busy}>
        <div className="login-field"><Label htmlFor="login-email">Email</Label>
          <input ref={emailInput} id="login-email" name="email" type="email" autoComplete="off" autoCapitalize="none" spellCheck="false" value={email} disabled={busy}
            aria-invalid={Boolean(errors.email)} aria-describedby={errors.email ? 'email-error' : undefined}
            onChange={e => { setEmail(e.target.value); setErrors(v => ({ ...v, email: undefined })); setMessage(''); }} />
          {errors.email && <p id="email-error" className="login-error" role="alert">{errors.email}</p>}</div>
        <div className="login-field"><Label htmlFor="login-password">Пароль</Label>
          <input ref={passwordInput} id="login-password" name="password" type="password" autoComplete="off" value={password} disabled={busy}
            aria-invalid={Boolean(errors.password)} aria-describedby={errors.password ? 'password-error' : undefined}
            onChange={e => { setPassword(e.target.value); setErrors(v => ({ ...v, password: undefined })); setMessage(''); }} />
          {errors.password && <p id="password-error" className="login-error" role="alert">{errors.password}</p>}</div>
        {message && <p className="login-error" role="alert">{message}</p>}
        <p role="status">{busy ? 'Проверяем…' : ''}</p>
        <div className="actions"><Button type="submit" disabled={busy || Boolean(session.issue)}>Войти</Button>
          <Button type="button" variant="secondary" onClick={cancel}>Отмена</Button></div>
      </form>
    </Card>
  </section>;
}
