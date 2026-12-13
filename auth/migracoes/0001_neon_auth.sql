-- Tabelas do serviço de login (Better Auth com os plugins admin e jwt), no esquema neon_auth.
-- É o mesmo nome de esquema que o login gerenciado usa; o aplicativo lê e grava aqui (app/lib/neon/usuarios.ts).
-- Fica em auth/ e não em db/migrations/ de propósito: no caminho hospedado estas tabelas são do provedor do login,
-- e uma migration numerada do produto colidiria com elas. Quem versiona este arquivo é o serviço de login; a
-- verificação de que ele acompanha o Better Auth é auth/test/schema.test.mjs.
--
-- Ids uuid (o aplicativo compara u.id = any($1::uuid[])). Colunas em camelCase, como o Better Auth as nomeia.
-- Idempotente.
create schema if not exists neon_auth;

create table if not exists neon_auth."user" (
  id uuid primary key default gen_random_uuid(),
  name text not null default '',
  email text not null unique,
  "emailVerified" boolean not null default false,
  image text,
  "createdAt" timestamptz not null default now(),
  "updatedAt" timestamptz not null default now(),
  role text,
  banned boolean default false,
  "banReason" text,
  "banExpires" timestamptz
);

create table if not exists neon_auth.session (
  id uuid primary key default gen_random_uuid(),
  "expiresAt" timestamptz not null,
  token text not null unique,
  "createdAt" timestamptz not null default now(),
  "updatedAt" timestamptz not null default now(),
  "ipAddress" text,
  "userAgent" text,
  "userId" uuid not null references neon_auth."user"(id) on delete cascade,
  "impersonatedBy" text
);

create table if not exists neon_auth.account (
  id uuid primary key default gen_random_uuid(),
  "accountId" text not null,
  "providerId" text not null,
  "userId" uuid not null references neon_auth."user"(id) on delete cascade,
  "accessToken" text,
  "refreshToken" text,
  "idToken" text,
  "accessTokenExpiresAt" timestamptz,
  "refreshTokenExpiresAt" timestamptz,
  scope text,
  password text,
  "createdAt" timestamptz not null default now(),
  "updatedAt" timestamptz not null default now()
);

create table if not exists neon_auth.verification (
  id uuid primary key default gen_random_uuid(),
  identifier text not null,
  value text not null,
  "expiresAt" timestamptz not null,
  "createdAt" timestamptz not null default now(),
  "updatedAt" timestamptz not null default now()
);

create table if not exists neon_auth.jwks (
  id uuid primary key default gen_random_uuid(),
  "publicKey" text not null,
  "privateKey" text not null,
  "createdAt" timestamptz not null default now(),
  "expiresAt" timestamptz,
  alg text,
  crv text
);

create index if not exists session_user_id_idx on neon_auth.session ("userId");
create index if not exists account_user_id_idx on neon_auth.account ("userId");
create index if not exists verification_identifier_idx on neon_auth.verification (identifier);
