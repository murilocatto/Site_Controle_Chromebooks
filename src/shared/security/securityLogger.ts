export type SecurityEventType =
  | 'auth.login.success'
  | 'auth.login.failure'
  | 'auth.login.locked'
  | 'auth.logout'
  | 'auth.logout.idle'
  | 'auth.password_reset.requested'
  | 'auth.password_recovery.completed'
  | 'auth.password.changed'
  | 'auth.email.change_requested'
  | 'auth.mfa.enrolled'
  | 'auth.mfa.verified'
  | 'auth.mfa.unenrolled'
  | 'auth.mfa.challenge_failed'
  | 'ui.error_boundary';

export interface StructuredSecurityEvent {
  timestamp: string;
  requestId: string;
  event: SecurityEventType;
  level: 'info' | 'warn' | 'error';
  meta?: Record<string, string | number | boolean | null>;
}

const MAX_BUFFER_EVENTS = 100;
const PII_KEY_PATTERN = /(email|password|senha|token|secret|cpf|ra|borrower|name|phone|address)/i;
const recentEvents: StructuredSecurityEvent[] = [];

function sanitizeMeta(
  meta?: Record<string, string | number | boolean | null>
): Record<string, string | number | boolean | null> | undefined {
  if (!meta) return undefined;
  const clean: Record<string, string | number | boolean | null> = {};
  for (const [key, value] of Object.entries(meta)) {
    if (PII_KEY_PATTERN.test(key)) continue;
    clean[key] = value;
  }
  return Object.keys(clean).length > 0 ? clean : undefined;
}

function createRequestId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `req_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
}

/**
 * Records structured JSON security events in memory without PII (never logs emails, passwords, tokens, RA, or names).
 */
export function logSecurityEvent(
  event: SecurityEventType,
  level: 'info' | 'warn' | 'error' = 'info',
  meta?: Record<string, string | number | boolean | null>
): StructuredSecurityEvent {
  const safeMeta = sanitizeMeta(meta);
  const entry: StructuredSecurityEvent = {
    timestamp: new Date().toISOString(),
    requestId: createRequestId(),
    event,
    level,
    ...(safeMeta ? { meta: safeMeta } : {}),
  };

  recentEvents.push(entry);
  if (recentEvents.length > MAX_BUFFER_EVENTS) {
    recentEvents.shift();
  }

  return entry;
}

export function getRecentSecurityEvents(): readonly StructuredSecurityEvent[] {
  return recentEvents;
}

export function clearRecentSecurityEvents(): void {
  recentEvents.length = 0;
}
