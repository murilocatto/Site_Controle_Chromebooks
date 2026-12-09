import assert from 'node:assert/strict';
import { readdir, readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { resolve } from 'node:path';

const packageDirectory = process.argv[2];
if (!packageDirectory) {
  throw new Error('Informe a pasta com @electric-sql/pglite@0.6.3 instalada.');
}

const require = createRequire(resolve(packageDirectory, 'package.json'));
const { PGlite } = require('@electric-sql/pglite');
const { pgcrypto } = require('@electric-sql/pglite/contrib/pgcrypto');
const db = await PGlite.create({ extensions: { pgcrypto } });
const sqlFile = (path) => readFile(new URL(path, import.meta.url), 'utf8');

try {
  // Local PostgreSQL stand-ins for the parts of Auth and Storage used by SQL.
  await db.exec(`
    create role anon;
    create role authenticated;
    create role service_role;
    create schema auth;
    create table auth.users (id uuid primary key, email text);
    create function auth.jwt() returns jsonb language sql stable as $$
      select nullif(current_setting('request.jwt.claims', true), '')::jsonb
    $$;
    create function auth.uid() returns uuid language sql stable as $$
      select (auth.jwt()->>'sub')::uuid
    $$;
    grant usage on schema auth to anon, authenticated;
    create schema storage;
    create table storage.buckets (
      id text primary key, name text not null, public boolean, file_size_limit bigint,
      allowed_mime_types text[]
    );
    create table storage.objects (
      id uuid primary key default gen_random_uuid(), bucket_id text references storage.buckets(id),
      name text not null, owner uuid
    );
    alter table storage.objects enable row level security;
    grant usage on schema storage to anon, authenticated;
    grant select, insert, update, delete on storage.objects to anon, authenticated;
  `);

  const migrations = await readdir(new URL('../migrations/', import.meta.url));
  for (const migration of migrations.filter((file) => file.endsWith('.sql')).sort()) {
    await db.exec(await sqlFile(`../migrations/${migration}`));
    console.log(`OK ${migration}`);
  }

  await db.exec(await sqlFile('./rls_smoke.sql'));
  console.log('OK rls_smoke.sql');

  await db.exec(await sqlFile('../rollbacks/0011_serialize_delivery_retries.down.sql'));
  const originalDelivery = await db.query(`
    select to_regproc('public.deliver_equipment') is not null as restored,
           to_regproc('public.apply_equipment_delivery') is null as removed
  `);
  assert.deepEqual(originalDelivery.rows, [{ restored: true, removed: true }]);
  console.log('OK rollback de serialização');

  await db.exec(await sqlFile('../rollbacks/0010_require_admin_mfa.down.sql'));
  const originalMfaPolicy = await db.exec(`
    insert into auth.users (id, email)
      values ('00000000-0000-4000-8000-000000000005', 'rollback@example.test');
    insert into public.profiles (id, email, full_name, role)
      values ('00000000-0000-4000-8000-000000000005', 'rollback@example.test', 'Rollback', 'admin');
    select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-000000000005","role":"authenticated","aal":"aal1"}', false);
    set role authenticated;
    select public.is_active_admin() as admin, public.is_active_staff() as staff;
  `);
  assert.deepEqual(originalMfaPolicy.at(-1).rows, [{ admin: true, staff: true }]);
  console.log('OK rollback de MFA');
} finally {
  await db.close();
}
