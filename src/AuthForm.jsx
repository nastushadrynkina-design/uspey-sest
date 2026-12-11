import React, { useEffect, useRef, useState } from 'react';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Label } from '@/components/ui/label';
import { validateLogin, validatePassword } from './authValidation.js';
import { recoveryRedirect } from './supabaseClient.js';

export function AuthForm({ profile, actions, onClose }) {
  const [reset, setReset] = useState(false);
  const mode = profile.recovery ? 'password' : reset ? 'reset' : 'login';
  const [email, setEmail] = useState(''), [password, setPassword] = useState(''), [repeat, setRepeat] = useState('');
  const [errors, setErrors] = useState({});
  const pending = useRef(false), heading = useRef(null), emailInput = useRef(null), passwordInput = useRef(null), repeatInput = useRef(null);
  const busy = profile.authBusy;
  useEffect(() => { heading.current?.focus(); setErrors({}); setPassword(''); setRepeat(''); }, [mode]);
  function cancel() {
    if (busy) return;
    setPassword(''); setRepeat('');
    if (mode === 'password') { void actions.signOut(); return; }
    if (reset) setReset(false); else onClose();
  }
  async function submit(event) {
    event.preventDefault();
    if (pending.current || busy || profile.authUncertain) return;
    const next = mode === 'password' ? validatePassword(password, repeat) : validateLogin(email, password, mode === 'reset');
    setErrors(next);
    if (Object.keys(next).length) {
      (next.email ? emailInput : next.password ? passwordInput : repeatInput).current?.focus(); return;
    }
    pending.current = true;
    try {
      const ok = mode === 'password' ? await actions.changePassword(password)
        : mode === 'reset' ? await actions.requestReset(email, recoveryRedirect()) : await actions.signIn(email, password);
      if (ok && mode === 'login') onClose();
    } finally { pending.current = false; setPassword(''); setRepeat(''); }
  }
  const errorProps = name => ({ 'aria-invalid': Boolean(errors[name]), 'aria-describedby': errors[name] ? `${name}-error` : undefined });
  return <section className="auth-login" aria-labelledby="login-title" onKeyDown={e => { if (e.key === 'Escape') cancel(); }}>
    <Card><h2 id="login-title" tabIndex="-1" ref={heading}>{mode === 'password' ? 'Новый пароль' : mode === 'reset' ? 'Восстановить пароль' : 'Вход'}</h2>
      <p className="hint" id="login-help">{mode === 'password' ? 'Задайте новый пароль: не менее 12 символов.'
        : mode === 'reset' ? 'Отправим ссылку для восстановления на email аккаунта.' : 'Войдите в созданный для вас аккаунт. Гостевые списки останутся в этом браузере.'}</p>
      <form noValidate onSubmit={submit} aria-describedby="login-help" aria-busy={busy}>
        {mode !== 'password' && <div className="login-field"><Label htmlFor="login-email">Email</Label>
          <input ref={emailInput} id="login-email" name="email" type="email" autoComplete="username" autoCapitalize="none" spellCheck="false"
            value={email} disabled={busy} {...errorProps('email')} onChange={e => { setEmail(e.target.value); setErrors({}); }} />
          {errors.email && <p id="email-error" className="login-error" role="alert">{errors.email}</p>}</div>}
        {mode !== 'reset' && <div className="login-field"><Label htmlFor="login-password">{mode === 'password' ? 'Новый пароль' : 'Пароль'}</Label>
          <input ref={passwordInput} id="login-password" name="password" type="password" autoComplete={mode === 'password' ? 'new-password' : 'current-password'}
            value={password} disabled={busy} {...errorProps('password')} onChange={e => { setPassword(e.target.value); setErrors({}); }} />
          {errors.password && <p id="password-error" className="login-error" role="alert">{errors.password}</p>}</div>}
        {mode === 'password' && <div className="login-field"><Label htmlFor="password-repeat">Повторите пароль</Label>
          <input ref={repeatInput} id="password-repeat" name="repeat" type="password" autoComplete="new-password" value={repeat} disabled={busy}
            {...errorProps('repeat')} onChange={e => { setRepeat(e.target.value); setErrors({}); }} />
          {errors.repeat && <p id="repeat-error" className="login-error" role="alert">{errors.repeat}</p>}</div>}
        <p role="status">{busy ? 'Ожидаем ответ…' : ''}</p>
        <div className="actions"><Button type="submit" disabled={busy || profile.authUncertain || Boolean(profile.configError)}>
          {mode === 'password' ? 'Сохранить пароль' : mode === 'reset' ? 'Отправить ссылку' : 'Войти'}</Button>
          <Button type="button" variant="secondary" disabled={busy} onClick={cancel}>{mode === 'password' ? 'Выйти' : 'Отмена'}</Button></div>
        {mode === 'login' && <Button type="button" variant="outline" disabled={busy} onClick={() => setReset(true)}>Забыли пароль?</Button>}
      </form>
    </Card>
  </section>;
}
