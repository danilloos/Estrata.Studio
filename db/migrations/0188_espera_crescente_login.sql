-- 0188_espera_crescente_login: espera que cresce a cada senha errada seguida, por e-mail. Sem bloqueio de conta.
--
-- Hoje o limite é de 10 tentativas por minuto por e-mail (e 30 por IP): quem testa senha de uma conta ainda faz
-- cerca de 14 mil tentativas por dia. Esta migration acrescenta uma espera por e-mail que cresce a cada senha
-- errada seguida e nunca passa de 15 minutos (nada de bloqueio permanente).
--
-- Curva (segundos de espera depois da N-ésima falha seguida): 1 a 3 = 0; 4 = 5; 5 = 15; 6 = 30; 7 = 60;
-- 8 = 120; 9 = 300; 10 em diante = 900. Esquece sozinha: sem falha há mais de 24 h, a contagem recomeça.
--
-- Regras de uso (quem chama é o aplicativo, com a conexão do dono; nenhum papel da API chama):
--   espera_login_restante(email) — só lê. Segundos que faltam para a próxima tentativa valer (0 = livre).
--   espera_login_falha(email)    — a senha estava errada: soma uma falha e devolve a nova espera em segundos.
--   espera_login_zerar(email)    — entrou com sucesso ou concluiu troca/redefinição de senha: apaga a espera.
-- A chave é o hash do e-mail em minúsculas e sem espaços nas pontas: a tabela não guarda o e-mail em claro e
-- não consulta usuário nenhum, então e-mail cadastrado e e-mail inexistente têm exatamente a mesma espera.
-- Teste: C790 a C795 de db/tests/rls_isolation_test.sql.

create table public.espera_login (
  chave        text primary key,
  falhas       integer not null check (falhas >= 1),
  ultima_falha timestamptz not null,
  liberar_em   timestamptz not null
);

alter table public.espera_login enable row level security;
revoke all on table public.espera_login from public, anon, authenticated;

comment on table public.espera_login is
  'Espera crescente por e-mail nas tentativas de senha (0188). Chave = hash do e-mail. Só o aplicativo (dono) acessa.';

-- Espera em segundos depois da N-ésima falha seguida. Função pura (a curva fica num só lugar).
create function public.espera_login_curva(p_falhas integer) returns integer
    language sql immutable
    set search_path to 'public'
    as $$
  select case
    when p_falhas <= 3 then 0
    when p_falhas = 4 then 5
    when p_falhas = 5 then 15
    when p_falhas = 6 then 30
    when p_falhas = 7 then 60
    when p_falhas = 8 then 120
    when p_falhas = 9 then 300
    else 900
  end
$$;

create function public.espera_login_chave(p_email text) returns text
    language sql immutable
    set search_path to 'public'
    as $$
  select encode(sha256(convert_to(lower(btrim(coalesce(p_email, ''))), 'UTF8')), 'hex')
$$;

create function public.espera_login_restante(p_email text) returns integer
    language sql stable security definer
    set search_path to 'public'
    as $$
  select coalesce(
    (select greatest(0, ceil(extract(epoch from (e.liberar_em - now())))::integer)
       from public.espera_login e
      where e.chave = public.espera_login_chave(p_email)
        and e.ultima_falha > now() - interval '24 hours'),
    0)
$$;

create function public.espera_login_falha(p_email text) returns integer
    language plpgsql volatile security definer
    set search_path to 'public'
    as $$
declare
  v_espera integer;
begin
  insert into public.espera_login as e (chave, falhas, ultima_falha, liberar_em)
  values (public.espera_login_chave(p_email), 1, now(), now() + make_interval(secs => public.espera_login_curva(1)))
  on conflict (chave) do update
     set falhas = case when e.ultima_falha <= now() - interval '24 hours' then 1 else least(e.falhas + 1, 1000) end,
         ultima_falha = now(),
         liberar_em = now() + make_interval(secs => public.espera_login_curva(
           case when e.ultima_falha <= now() - interval '24 hours' then 1 else least(e.falhas + 1, 1000) end))
  returning public.espera_login_curva(e.falhas) into v_espera;

  if random() < 0.01 then
    delete from public.espera_login where ultima_falha < now() - interval '24 hours';
  end if;

  return v_espera;
end
$$;

create function public.espera_login_zerar(p_email text) returns void
    language sql volatile security definer
    set search_path to 'public'
    as $$
  delete from public.espera_login where chave = public.espera_login_chave(p_email)
$$;

-- Tabela interna do aplicativo, sem tenant_id (como `limite_tentativa`): entra na lista de exceções da trava de leitor.
create or replace function public.leitor_sem_escrita_excecoes() returns text[]
    language sql immutable
    as $$
  select array[
    'app_user', 'auditoria', 'ficha_en_saio_versao', 'conta_cancelada',
    'platform_admin', 'obra_nome_backup_t210', 'obra_nome_backup_t211', 'obra_nome_backup_t282',
    'spatial_ref_sys',
    'limite_tentativa', 'espera_login'
  ]::text[]
$$;

revoke all on function public.espera_login_curva(integer) from public, anon, authenticated;
revoke all on function public.espera_login_chave(text) from public, anon, authenticated;
revoke all on function public.espera_login_restante(text) from public, anon, authenticated;
revoke all on function public.espera_login_falha(text) from public, anon, authenticated;
revoke all on function public.espera_login_zerar(text) from public, anon, authenticated;
