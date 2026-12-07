import { z } from 'zod';

function isAllowedSupabaseUrl(value: string): boolean {
  if (!value) return true;
  try {
    const parsed = new URL(value);
    if (parsed.protocol === 'https:') return true;
    return (
      parsed.protocol === 'http:' &&
      (parsed.hostname === '127.0.0.1' || parsed.hostname === 'localhost')
    );
  } catch {
    return false;
  }
}

const envSchema = z.object({
  VITE_SUPABASE_URL: z
    .string()
    .refine(isAllowedSupabaseUrl, 'Supabase URL deve usar HTTPS (ou HTTP apenas em localhost).')
    .optional()
    .or(z.literal('')),
  VITE_SUPABASE_ANON_KEY: z.string().min(20).optional().or(z.literal('')),
  VITE_ALLOWED_ORIGINS: z
    .string()
    .optional()
    .default('http://127.0.0.1:5173,http://localhost:5173'),
});

export interface AppEnv {
  supabaseUrl: string | null;
  supabaseAnonKey: string | null;
  allowedOrigins: string[];
}

export function parseAppEnv(raw: Record<string, string | undefined>): AppEnv {
  const parsed = envSchema.safeParse({
    VITE_SUPABASE_URL: raw.VITE_SUPABASE_URL?.trim() ?? '',
    VITE_SUPABASE_ANON_KEY: raw.VITE_SUPABASE_ANON_KEY?.trim() ?? '',
    VITE_ALLOWED_ORIGINS: raw.VITE_ALLOWED_ORIGINS?.trim() || undefined,
  });

  if (!parsed.success) {
    return {
      supabaseUrl: null,
      supabaseAnonKey: null,
      allowedOrigins: ['http://127.0.0.1:5173', 'http://localhost:5173'],
    };
  }

  const supabaseUrl = parsed.data.VITE_SUPABASE_URL || null;
  const supabaseAnonKey = parsed.data.VITE_SUPABASE_ANON_KEY || null;
  const allowedOrigins = parsed.data.VITE_ALLOWED_ORIGINS.split(',')
    .map((origin) => origin.trim())
    .filter(Boolean);

  return {
    supabaseUrl,
    supabaseAnonKey,
    allowedOrigins,
  };
}

export function getAppEnv(): AppEnv {
  return parseAppEnv(import.meta.env as Record<string, string | undefined>);
}

export function isSupabaseConfigured(env: AppEnv = getAppEnv()): boolean {
  return Boolean(env.supabaseUrl && env.supabaseAnonKey);
}
