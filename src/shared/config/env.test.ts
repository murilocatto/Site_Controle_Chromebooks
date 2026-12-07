import { describe, expect, it } from 'vitest';
import { isSupabaseConfigured, parseAppEnv } from './env';

describe('env config validation', () => {
  it('accepts HTTPS Supabase URL and rejects plaintext HTTP for non-localhost hosts', () => {
    const validHttps = parseAppEnv({
      VITE_SUPABASE_URL: 'https://demo.supabase.co',
      VITE_SUPABASE_ANON_KEY: 'a'.repeat(40),
    });
    expect(isSupabaseConfigured(validHttps)).toBe(true);

    const invalidHttp = parseAppEnv({
      VITE_SUPABASE_URL: 'http://demo.supabase.co',
      VITE_SUPABASE_ANON_KEY: 'a'.repeat(40),
    });
    expect(isSupabaseConfigured(invalidHttp)).toBe(false);

    const validLocalHttp = parseAppEnv({
      VITE_SUPABASE_URL: 'http://127.0.0.1:54321',
      VITE_SUPABASE_ANON_KEY: 'a'.repeat(40),
    });
    expect(isSupabaseConfigured(validLocalHttp)).toBe(true);
  });
});
