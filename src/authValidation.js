export const normalizeEmail = value => value.trim().toLowerCase();
export function validateLogin(email, password, emailOnly = false) {
  const errors = {};
  if (!email.trim()) errors.email = 'Введите email';
  else if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) errors.email = 'Введите email в формате name@example.com';
  if (!emailOnly && !password) errors.password = 'Введите пароль';
  return errors;
}
export function validatePassword(password, repeat) {
  if (password.length < 12) return { password: 'Используйте не менее 12 символов' };
  if (password !== repeat) return { repeat: 'Пароли не совпадают' };
  return {};
}
