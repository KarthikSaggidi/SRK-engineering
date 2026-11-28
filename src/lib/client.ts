import { configureFormatting } from './format';
import type { Preferences } from '@/types/preferences';
export async function api<T = unknown>(url: string, options: RequestInit = {}): Promise<T> {
  const response = await fetch(url, {
    ...options,
    signal: options.signal ?? AbortSignal.timeout(30000),
    headers: {
      ...(options.body instanceof FormData ? {} : { 'Content-Type': 'application/json' }),
      ...options.headers,
    },
  });
  const value = await response.json();
  if (!response.ok) throw new Error(value.error?.message ?? 'Request failed');
  if (
    url === '/api/settings/general' &&
    options.method === 'PUT' &&
    typeof window !== 'undefined'
  ) {
    configureFormatting(value.data as Preferences);
    window.dispatchEvent(new CustomEvent('srk-preferences', { detail: value.data }));
  }
  return value.data as T;
}
export const send = (method: string, body: unknown): RequestInit => ({
  method,
  body: JSON.stringify(body),
});
