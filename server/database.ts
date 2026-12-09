import { createClient } from '@supabase/supabase-js';
import { z } from 'zod';

const databaseEnvSchema = z.object({
  SUPABASE_URL: z.url().refine((value) => {
    const url = new URL(value);
    return !url.username && !url.password && !url.search && !url.hash &&
      (url.protocol === 'https:' ||
        (url.protocol === 'http:' && url.hostname === '127.0.0.1'));
  }),
  SUPABASE_PUBLISHABLE_KEY: z.string().regex(/^sb_publishable_[a-zA-Z0-9_-]+$/),
  KIOSK_OPERATOR_EMAIL: z.email(),
  KIOSK_OPERATOR_PASSWORD: z.string().min(20),
});

export function createKioskDatabase(env: Record<string, string | undefined>) {
  const config = databaseEnvSchema.safeParse(env);
  if (!config.success) {
    return async () => null;
  }

  const settings = config.data;
  const client = createClient(settings.SUPABASE_URL, settings.SUPABASE_PUBLISHABLE_KEY, {
    auth: { persistSession: false, detectSessionInUrl: false, autoRefreshToken: false },
    global: {
      fetch: (input, init) => {
        const timeout = AbortSignal.timeout(15_000);
        const signal = init?.signal ? AbortSignal.any([init.signal, timeout]) : timeout;
        return fetch(input, { ...init, signal });
      },
    },
  });

  let verifiedUser: string | undefined;
  let retryAt = 0;
  let pending: Promise<typeof client | null> | undefined;

  async function connect() {
    const { data } = await client.auth.getSession();
    if (data.session?.user.id && data.session.user.id === verifiedUser) return client;
    if (Date.now() < retryAt) return null;
    retryAt = Date.now() + 15_000;

    const { data: signedIn, error } = await client.auth.signInWithPassword({
      email: settings.KIOSK_OPERATOR_EMAIL,
      password: settings.KIOSK_OPERATOR_PASSWORD,
    });
    if (error || !signedIn.user) return null;

    const { data: profile } = await client.from('profiles').select('role, active')
      .eq('id', signedIn.user.id).maybeSingle();
    if (profile?.role !== 'operator' || profile.active !== true) return null;
    verifiedUser = signedIn.user.id;
    return client;
  }

  return () => {
    pending ??= connect().finally(() => { pending = undefined; });
    return pending;
  };
}
