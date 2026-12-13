-- Papéis do banco do servidor próprio. Roda depois do shim (que cria anon, authenticated, service_role e authenticator
-- sem senha e sem login). As senhas vêm de variáveis do psql (-v senha_rest, -v senha_auth), nunca de texto fixo.
-- Idempotente: repetir só reaplica as senhas.

-- Papel de entrada da API de dados (PostgREST): faz login, não herda privilégio, troca para anon/authenticated.
select format('alter role authenticator login noinherit password %L', :'senha_rest') \gexec

-- Papel do serviço de login: só vê o esquema neon_auth (o serviço de login concede em `npm run migrar`).
select format('create role auth_servico login password %L', :'senha_auth')
 where not exists (select 1 from pg_roles where rolname = 'auth_servico') \gexec
select format('alter role auth_servico login noinherit password %L', :'senha_auth') \gexec
