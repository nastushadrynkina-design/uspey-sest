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
// Read callback errors before the SDK consumes the URL. Never display raw URL/token values.
const callback = new URLSearchParams(globalThis.location?.hash?.slice(1) ?? '');
export const callbackError = callback.has('error') || callback.has('error_code');
export const supabase = configError ? null : createClient(url, key, {
  auth: { storageKey: 'uspey-sest.supabase-auth', persistSession: true, autoRefreshToken: true,
    detectSessionInUrl: true, flowType: 'implicit' },
  global: { fetch: boundedFetch() },
});
export function recoveryRedirect(location = globalThis.location) {
  return new URL(import.meta.env?.BASE_URL ?? '/', location.origin).href;
}
