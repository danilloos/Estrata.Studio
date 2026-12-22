-- Shim de plataforma para Postgres VANILLA (+ PostGIS) — SPECS §Migracao-Neon,
-- fase M5. Cria o mínimo que as migrations em `supabase/migrations/` e a suíte
-- `db/tests/rls_isolation_test.sql` esperam encontrar "de fábrica" num
-- Supabase: papéis, schemas `auth`/`storage`/`extensions`, `auth.users`,
-- `auth.uid()/jwt()/role()`, `storage.buckets/objects` e
-- `storage.foldername()`.
--
-- Idempotente e inofensivo onde isso já existe (Supabase local, Neon depois
-- do restore): tudo é `if not exists` / `create or replace`.
--
-- Onde roda: job `rls` do CI (container postgis), `restore-test` do backup e
-- qualquer banco novo. NÃO é migration: migrations são o estado do app; isto
-- é o chão que a plataforma antiga fornecia e a nova não.

-- ---------------------------------------------------------------------------
-- Papéis (os mesmos nomes que as policies citam em `to authenticated` etc.)
-- ---------------------------------------------------------------------------
do $$
declare r text;
begin
  foreach r in array array['anon', 'authenticated', 'service_role', 'authenticator'] loop
    if not exists (select 1 from pg_roles where rolname = r) then
      execute format('create role %I nologin', r);
    end if;
  end loop;
end $$;

-- service_role = o antigo papel privilegiado: ignora RLS. Só um superuser
-- pode dar BYPASSRLS; no Neon (neondb_owner) o papel fica sem o atributo —
-- e não faz falta: lá o caminho admin é a conexão direta do dono do banco.
do $$ begin
  alter role service_role bypassrls;
exception when insufficient_privilege then
  raise notice 'shim: sem privilégio para BYPASSRLS em service_role (Neon) — ignorado';
end $$;
do $$ begin
  grant anon, authenticated, service_role to authenticator;
exception when insufficient_privilege then
  -- `authenticated` é gerido pelo Data API do Neon (sem ADMIN option).
  raise notice 'shim: sem privilégio para conceder papéis a authenticator (Neon) — ignorado';
end $$;

-- ---------------------------------------------------------------------------
-- Schemas e extensões
-- ---------------------------------------------------------------------------
create schema if not exists extensions;
create schema if not exists auth;
create schema if not exists storage;

create extension if not exists pgcrypto with schema extensions;
create extension if not exists "uuid-ossp" with schema extensions;

-- PostGIS fica em `public`, como no Supabase (a 0000 faz `create extension
-- postgis` sem schema), MAS criado por `supabase_admin`, não por `postgres`:
-- o guard da mig 0078 exige `search_path` em toda função de `public` cujo
-- dono seja `postgres`, e as ~30 funções plpgsql/sql do PostGIS não têm.
-- No Supabase elas pertencem a `supabase_admin` e escapam do guard; aqui
-- reproduzimos o mesmo dono. (Movê-lo para `extensions` quebra as funções
-- do app com `search_path = public` fixo — `st_makeline` da 0086, p.ex.)
-- Num banco onde o PostGIS já existe (Supabase local, Neon restaurado) nada
-- muda; no CI o job cria um banco novo justamente para cair aqui.
-- Onda 4 (servidor próprio): com o PostGIS já instalado (imagem postgis/postgis cria o banco inicial com ele),
-- este bloco não faz nada e não exige superusuário. Sem PostGIS, o erro diz o que fazer, em vez de
-- "permission denied" no meio do caminho.
do $$
begin
  if not exists (select 1 from pg_extension where extname = 'postgis') then
    if not exists (select 1 from pg_available_extensions where name = 'postgis') then
      raise exception 'shim: a extensão PostGIS não está instalada neste servidor Postgres. Use uma imagem com PostGIS (por exemplo postgis/postgis:17-3.5) ou instale o pacote postgis do seu Postgres.';
    end if;
    if not exists (select 1 from pg_roles where rolname = current_user and rolsuper) then
      raise exception 'shim: o PostGIS está disponível mas não está instalado no banco %, e o usuário % não é superusuário. Peça a um superusuário para rodar neste banco: create extension postgis with schema public;  Depois repita.', current_database(), current_user;
    end if;
    if not exists (select 1 from pg_roles where rolname = 'supabase_admin') then
      create role supabase_admin nologin superuser;
    end if;
    set local role supabase_admin;
    create extension postgis with schema public;
    reset role;
  end if;
end $$;

-- postgis_raster (coluna `raster` de `superficie_ladrilho`, mig 0215): mesmo dono e mesmo schema do PostGIS.
-- Só cria quando o servidor oferece a extensão e o usuário é superusuário; a mig 0215 faz `create extension if not exists`.
do $$
begin
  if not exists (select 1 from pg_extension where extname = 'postgis_raster')
     and exists (select 1 from pg_available_extensions where name = 'postgis_raster')
     and exists (select 1 from pg_roles where rolname = current_user and rolsuper) then
    if not exists (select 1 from pg_roles where rolname = 'supabase_admin') then
      create role supabase_admin nologin superuser;
    end if;
    set local role supabase_admin;
    create extension postgis_raster with schema public;
    reset role;
  end if;
end $$;

grant usage on schema extensions, auth, storage to anon, authenticated, service_role;
grant execute on all functions in schema extensions to anon, authenticated, service_role;

-- ---------------------------------------------------------------------------
-- auth.users — só as colunas que migrations/triggers/testes tocam.
-- No destino (Neon) a identidade vive em `neon_auth.user`; esta tabela fica
-- vazia e as triggers de `handle_new_user` continuam inertes.
-- ---------------------------------------------------------------------------
create table if not exists auth.users (
  instance_id          uuid,
  id                   uuid primary key,
  aud                  varchar(255),
  role                 varchar(255),
  email                varchar(255),
  encrypted_password   varchar(255),
  email_confirmed_at   timestamptz,
  invited_at           timestamptz,
  confirmation_sent_at timestamptz,
  last_sign_in_at      timestamptz,
  raw_app_meta_data    jsonb,
  raw_user_meta_data   jsonb,
  is_super_admin       boolean,
  created_at           timestamptz,
  updated_at           timestamptz,
  banned_until         timestamptz,
  deleted_at           timestamptz
);
create unique index if not exists users_email_partial_key on auth.users (lower(email)) where deleted_at is null;

-- As 3 funções que as ~170 policies usam. Mesma definição do Supabase: leem o
-- GUC `request.jwt.claims` que o PostgREST/Data API popula (e que a suíte RLS
-- seta com `set request.jwt.claims`).
create or replace function auth.jwt() returns jsonb
language sql stable as $$
  select coalesce(
    nullif(current_setting('request.jwt.claim', true), ''),
    nullif(current_setting('request.jwt.claims', true), '')
  )::jsonb
$$;

create or replace function auth.uid() returns uuid
language sql stable as $$
  select coalesce(
    nullif(current_setting('request.jwt.claim.sub', true), ''),
    (nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'sub')
  )::uuid
$$;

create or replace function auth.role() returns text
language sql stable as $$
  select coalesce(
    nullif(current_setting('request.jwt.claim.role', true), ''),
    (nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'role')
  )::text
$$;

grant execute on function auth.jwt(), auth.uid(), auth.role() to anon, authenticated, service_role;

-- ---------------------------------------------------------------------------
-- storage — buckets/objects + foldername(), para as policies das migs
-- 0008/0025/0088/0089 e os casos C174 da suíte. No destino os arquivos vivem
-- no R2 (§Migracao-Neon §4); estas tabelas ficam só como contrato das
-- migrations antigas.
-- ---------------------------------------------------------------------------
create table if not exists storage.buckets (
  id                 text primary key,
  name               text not null unique,
  owner              uuid,
  public             boolean default false,
  file_size_limit    bigint,
  allowed_mime_types text[],
  created_at         timestamptz default now(),
  updated_at         timestamptz default now()
);

create table if not exists storage.objects (
  id               uuid primary key default extensions.gen_random_uuid(),
  bucket_id        text references storage.buckets(id),
  name             text,
  owner            uuid,
  owner_id         text,
  version          text,
  metadata         jsonb,
  path_tokens      text[] generated always as (string_to_array(name, '/')) stored,
  created_at       timestamptz default now(),
  updated_at       timestamptz default now(),
  last_accessed_at timestamptz default now()
);
create unique index if not exists bucketid_objname on storage.objects (bucket_id, name);

alter table storage.objects enable row level security;
alter table storage.buckets enable row level security;

create or replace function storage.foldername(name text) returns text[]
language plpgsql immutable as $$
declare _parts text[];
begin
  select string_to_array(name, '/') into _parts;
  return _parts[1:array_length(_parts, 1) - 1];
end $$;

create or replace function storage.filename(name text) returns text
language plpgsql immutable as $$
declare _parts text[];
begin
  select string_to_array(name, '/') into _parts;
  return _parts[array_length(_parts, 1)];
end $$;

grant all on storage.buckets, storage.objects to anon, authenticated, service_role;

-- pgcrypto (`crypt`, `gen_salt`) e PostGIS (`geometry`) resolvem sem prefixo,
-- como no Supabase. No banco CORRENTE (o nome varia: postgres, pavicycle,
-- pavicycle_ci) e já nesta sessão, para as migrations que vierem no mesmo
-- `psql` enxergarem o tipo.
do $$ begin
  execute format('alter database %I set search_path = "$user", public, extensions', current_database());
end $$;
set search_path = "$user", public, extensions;
