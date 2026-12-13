-- Prova que o que `npm run instalacao:criar` criou é USÁVEL pelas regras do produto:
-- como o administrador (claims de JWT simulados, papel `authenticated`), a RLS deixa ler a
-- própria empresa e a própria concessão, e as funções de acesso respondem como esperado.
--
--   psql ... -v ON_ERROR_STOP=1 -v uid=<id do usuário> -v slug=<slug> -v concessao='<nome>' \
--        -f db/tests/instalacao_usavel_test.sql
-- Roda em transação com ROLLBACK. Termina com erro se algum caso falhar.
\set ON_ERROR_STOP on
begin;

select set_config('request.jwt.claims',
                  json_build_object('sub', :'uid', 'role', 'authenticated')::text, true) as _;
set local role authenticated;

do $$
declare
  v_uid uuid := current_setting('request.jwt.claims')::json ->> 'sub';
  n int;
begin
  if not public.is_platform_admin() then raise exception 'FALHA: is_platform_admin() deveria ser true'; end if;
  if not public.is_tenant_admin() then raise exception 'FALHA: is_tenant_admin() deveria ser true'; end if;
  if public.current_tenant_id() is null then raise exception 'FALHA: current_tenant_id() nulo'; end if;

  select count(*) into n from public.app_user where id = v_uid;
  if n <> 1 then raise exception 'FALHA: o usuário não lê a própria linha de app_user (%)', n; end if;

  select count(*) into n from public.tenant where id = public.current_tenant_id();
  if n <> 1 then raise exception 'FALHA: o usuário não lê a própria empresa (%)', n; end if;

  select count(*) into n from public.projeto where tenant_id = public.current_tenant_id();
  if n < 1 then raise exception 'FALHA: o usuário não lê a própria concessão (%)', n; end if;

  select count(*) into n from public.projeto_membership where user_id = v_uid and role = 'admin';
  if n < 1 then raise exception 'FALHA: o usuário não lê o próprio vínculo de administrador (%)', n; end if;
end $$;

-- Identidade sem vínculo nenhum não é Master e não vê empresa.
select set_config('request.jwt.claims',
                  json_build_object('sub', '99999999-9999-9999-9999-999999999999', 'role', 'authenticated')::text, true) as _;
do $$
begin
  if public.is_platform_admin() then raise exception 'FALHA: identidade qualquer não pode ser Master'; end if;
  if (select count(*) from public.tenant) <> 0 then raise exception 'FALHA: identidade qualquer leu empresa'; end if;
end $$;

rollback;
\echo 'instalacao_usavel_test: todos os casos passaram.'
