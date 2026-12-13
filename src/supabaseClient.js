import { createClient } from '@supabase/supabase-js';

// Every network request is bounded, including SDK refresh and email requests.
export function boundedFetch(fetcher = globalThis.fetch, timeout = 12000) {
  return async (input, init = {}) => {
    const controller = new AbortController();
    const abort = () => controller.abort();
    const signal = init.signal ?? (typeof Request !== 'undefined' && input instanceof Request ? input.signal : null);
    if (signal?.aborted) abort();
    signal?.addEventListener('abort', abort, { once: true });
    const timer = setTimeout(abort, timeout);
    try { return await fetcher(input, { ...init, signal: controller.signal }); }
    finally { clearTimeout(timer); signal?.removeEventListener('abort', abort); }
  };
}
const env = import.meta.env ?? {};
const url = env.VITE_SUPABASE_URL;
const key = env.VITE_SUPABASE_PUBLISHABLE_KEY;
export const configError = !url || !key || !/^https:\/\/[^/]+\.supabase\.co\/?$/.test(url) || !key.startsWith('sb_publishable_')
  ? 'Вход недоступен: не заданы корректные публичные настройки Supabase. Гостевые списки работают локально.' : '';
const authParameters = ['access_token', 'refresh_token', 'provider_token', 'provider_refresh_token',
  'expires_in', 'expires_at', 'token_type', 'type', 'error', 'error_code', 'error_description', 'code', 'sb_flow_id'];
export function callbackHasError(location = globalThis.location) {
  if (!location) return false;
  const url = new URL(location.href);
  const hash = new URLSearchParams(url.hash.slice(1));
  return ['error', 'error_code', 'error_description'].some(name => url.searchParams.has(name) || hash.has(name));
}
// The SDK has already copied params when calling this hook. Scrub the address
// before any network wait, including failed/expired callbacks. Keep unrelated URL params.
export function consumeAuthCallback(url, params, history = globalThis.history) {
  const recognized = authParameters.some(name => Object.hasOwn(params, name));
  if (recognized && history) {
    const clean = new URL(url.href), hash = new URLSearchParams(clean.hash.slice(1));
    for (const name of authParameters) { clean.searchParams.delete(name); hash.delete(name); }
    clean.hash = hash.toString();
    history.replaceState(history.state, '', clean.href);
  }
  return Boolean(params.access_token || params.error || params.error_description || params.error_code);
}
// Never display raw URL/token values, including query-string callback errors.
export const callbackError = callbackHasError();
if (configError && globalThis.location) {
  const url = new URL(globalThis.location.href);
  consumeAuthCallback(url, Object.fromEntries([...new URLSearchParams(url.hash.slice(1)), ...url.searchParams]));
}
export const supabase = configError ? null : createClient(url, key, {
  auth: { storageKey: 'uspey-sest.supabase-auth', persistSession: true, autoRefreshToken: true,
    detectSessionInUrl: consumeAuthCallback, flowType: 'implicit' },
  global: { fetch: boundedFetch() },
});
export function recoveryRedirect(location = globalThis.location) {
  return new URL(import.meta.env?.BASE_URL ?? '/', location.origin).href;
}
