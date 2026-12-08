import { beforeEach, describe, expect, it } from 'vitest';
import {
  clearRecentSecurityEvents,
  getRecentSecurityEvents,
  logSecurityEvent,
} from './securityLogger';

describe('securityLogger', () => {
  beforeEach(() => {
    clearRecentSecurityEvents();
  });

  it('records structured events with requestId and strips PII keys from meta', () => {
    const entry = logSecurityEvent('auth.login.failure', 'warn', {
      email: 'aluno@anglopinda.com.br',
      password: 'secret',
      token: 'jwt-123',
      ra: '2026001',
      retryAfterSeconds: 30,
      locked: true,
    });

    expect(entry.requestId).toBeTruthy();
    expect(entry.event).toBe('auth.login.failure');
    expect(entry.meta).toEqual({ retryAfterSeconds: 30, locked: true });
    expect(getRecentSecurityEvents()).toHaveLength(1);
  });
});
