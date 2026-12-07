import { describe, expect, it } from 'vitest';
import { isOriginAllowed, normalizeOrigin } from './cors';

describe('CORS origin allowlist', () => {
  it('allows explicitly configured origins regardless of case or path', () => {
    const allowlist = ['http://127.0.0.1:5173', 'https://chromecontrol.anglopinda.com.br'];
    expect(isOriginAllowed('http://127.0.0.1:5173', allowlist)).toBe(true);
    expect(isOriginAllowed('HTTPS://CHROMECONTROL.ANGLOPINDA.COM.BR', allowlist)).toBe(true);
  });

  it('rejects wildcard entries and unlisted origins', () => {
    expect(isOriginAllowed('https://evil.example', ['*', 'http://127.0.0.1:5173'])).toBe(false);
    expect(isOriginAllowed('http://192.168.0.10:5173', ['http://127.0.0.1:5173'])).toBe(false);
    expect(isOriginAllowed(null, ['http://127.0.0.1:5173'])).toBe(false);
  });

  it('rejects non-http(s) and malformed origins', () => {
    expect(normalizeOrigin('javascript:alert(1)')).toBeNull();
    expect(normalizeOrigin('not-a-url')).toBeNull();
    expect(isOriginAllowed('file:///etc/passwd', ['file:///etc/passwd'])).toBe(false);
  });
});
