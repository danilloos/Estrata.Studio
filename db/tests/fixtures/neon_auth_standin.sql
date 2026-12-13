-- STAND-IN DE TESTE DO SERVIÇO DE LOGIN (não é parte do produto).
--
-- Em produção, quem cria o esquema `neon_auth` é o serviço de login (Better Auth ou Neon Auth).
-- Os testes que precisam dessas tabelas num banco descartável usam este arquivo, que imita só o
-- formato que o aplicativo lê e grava (`app/lib/neon/usuarios.ts`): id `uuid`, colunas camelCase,
-- `role`/`banned` do plugin admin. Forma conferida contra um servidor de login real no ensaio da
-- Onda 0. Nunca aplique este arquivo num banco de uso real.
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
