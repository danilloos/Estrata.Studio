-- 0188_espera_crescente_login: espera que cresce a cada senha errada seguida, por conta E POR LUGAR de origem, com teto
-- diário por conta. Sem bloqueio de conta: toda espera tem fim (no máximo 15 minutos).
--
-- Hoje o limite é de 10 tentativas por minuto por e-mail (e 30 por IP): quem testa senha de uma conta ainda faz
-- cerca de 14 mil tentativas por dia. Esta migration conta os erros por PAR (conta, lugar): quem erra de propósito é
-- barrado no lugar dele e o dono da conta, de outro lugar, entra normalmente.
--
-- Curva por par (segundos de espera depois da N-ésima falha seguida): 1 a 3 = 0; 4 = 5; 5 = 15; 6 = 30; 7 = 60;
-- 8 = 120; 9 = 300; 10 em diante = 900. Esquece sozinha: par sem falha há mais de 24 h recomeça do zero.
--
-- Teto diário por conta: 50 falhas na janela de 24 h, somando todos os lugares, ligam o "modo cauteloso" da conta, que
-- dura 24 h a contar da última falha. Nele, um lugar SEM sucesso nessa conta nos últimos 30 dias espera 900 s depois de
-- cada falha; lugar que já entrou com sucesso há menos de 30 dias segue a curva normal.
--
-- Limite comum dos lugares desconhecidos: no modo cauteloso, TODOS os lugares desconhecidos juntos têm 10 tentativas
-- por hora por conta, em janela deslizante (cada tentativa conta por 1 hora a partir do próprio instante; não há
-- "virada da hora" para aproveitar). Só conta a falha de senha que chegou a ser conferida (`espera_login_falha`);
-- tentativa recusada pela espera nunca chega à função de falha, então não gasta o limite. Cheio, `espera_login_restante`
-- devolve o tempo até a próxima tentativa caber e a senha nem é conferida. Lugar conhecido fica fora do limite.
--
-- Quem chama é o aplicativo (conexão do dono; nenhum papel da API chama). As chaves são hashes opacos calculados pelo
-- aplicativo (HMAC com o segredo que já protege o e-mail das contas canceladas): nenhuma tabela guarda e-mail nem IP
-- em claro, e nenhuma função consulta usuário, então conta cadastrada e inexistente têm exatamente a mesma história.
--   espera_login_restante(conta, lugar)  — só lê. Segundos que faltam para a próxima tentativa daquele par valer.
--   espera_login_falha(conta, lugar)     — a senha estava errada: soma a falha e devolve a nova espera do par.
--   espera_login_sucesso(conta, lugar)   — entrou: zera o par e guarda o lugar como conhecido (30 dias).
--   espera_login_zerar_conta(conta)      — troca/redefinição de senha concluída: zera todos os pares e o modo cauteloso
--                                          (os lugares conhecidos ficam).
-- Cada chamada que escreve apaga, em lote pequeno (até 20 linhas por tabela), o que já venceu: as tabelas não crescem
-- sem fim e nenhuma chamada paga uma limpeza grande.
-- Teste: C790 a C799 e C810 a C818 de db/tests/rls_isolation_test.sql.

create table public.espera_login (
  conta        text not null,
  lugar        text not null,
  falhas       integer not null check (falhas >= 1),
  ultima_falha timestamptz not null,
  liberar_em   timestamptz not null,
  primary key (conta, lugar)
);
create index espera_login_ultima_falha_idx on public.espera_login (ultima_falha);

create table public.espera_login_conta (
  conta         text primary key,
  falhas        integer not null check (falhas >= 1),
  desde         timestamptz not null,
  cauteloso_ate timestamptz
);
create index espera_login_conta_desde_idx on public.espera_login_conta (desde);

create table public.espera_login_lugar (
  conta          text not null,
  lugar          text not null,
  ultimo_sucesso timestamptz not null,
  primary key (conta, lugar)
);
create index espera_login_lugar_sucesso_idx on public.espera_login_lugar (ultimo_sucesso);

-- Uma linha por falha de senha de lugar desconhecido em modo cauteloso (o "limite comum"); some em 1 hora.
create table public.espera_login_balde (
  conta text not null,
  em    timestamptz not null
);
create index espera_login_balde_conta_em_idx on public.espera_login_balde (conta, em desc);

alter table public.espera_login enable row level security;
alter table public.espera_login_conta enable row level security;
alter table public.espera_login_lugar enable row level security;
alter table public.espera_login_balde enable row level security;
revoke all on table public.espera_login, public.espera_login_conta, public.espera_login_lugar, public.espera_login_balde
  from public, anon, authenticated;
comment on table public.espera_login_balde is
  'Falhas de lugares desconhecidos por conta em modo cauteloso, para o limite comum de 10 por hora (0188). Chave é hash.';

comment on table public.espera_login is
  'Espera crescente por par (conta, lugar) nas tentativas de senha (0188). Chaves são hashes. Só o aplicativo (dono) acessa.';
comment on table public.espera_login_conta is
  'Falhas de senha por conta em janela de 24 h e fim do modo cauteloso (0188). Chave é hash.';
comment on table public.espera_login_lugar is
  'Lugares onde a conta entrou com sucesso nos últimos 30 dias (0188). Só hash do lugar e a data; nunca IP em claro.';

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

-- Espera do par e, no modo cauteloso, em lugar desconhecido, o limite comum de 10 por hora (janela deslizante): se já há
-- 10 falhas contadas na última hora, a próxima só cabe quando a 10ª mais recente completar 1 hora.
create function public.espera_login_restante(p_conta text, p_lugar text) returns integer
    language plpgsql stable security definer
    set search_path to 'public'
    as $$
declare
  v_par integer;
  v_balde integer;
begin
  select max(greatest(0, ceil(extract(epoch from (e.liberar_em - now())))::integer)) into v_par
    from public.espera_login e
   where e.conta = p_conta and e.lugar = p_lugar and e.ultima_falha > now() - interval '24 hours';

  if exists (select 1 from public.espera_login_conta c where c.conta = p_conta and c.cauteloso_ate > now())
     and not exists (select 1 from public.espera_login_lugar l
                      where l.conta = p_conta and l.lugar = p_lugar and l.ultimo_sucesso > now() - interval '30 days') then
    select ceil(extract(epoch from (b.em + interval '1 hour' - now())))::integer into v_balde
      from (select em from public.espera_login_balde
             where conta = p_conta and em > now() - interval '1 hour'
             order by em desc offset 9 limit 1) b;
  end if;

  return greatest(coalesce(v_par, 0), coalesce(v_balde, 0));
end
$$;

-- Apaga o que venceu, em lote pequeno. Chamada só por dentro das funções que escrevem.
create function public.espera_login_limpar() returns void
    language plpgsql volatile security definer
    set search_path to 'public'
    as $$
begin
  delete from public.espera_login where ctid in (
    select ctid from public.espera_login where ultima_falha < now() - interval '24 hours' limit 20);
  delete from public.espera_login_conta where ctid in (
    select ctid from public.espera_login_conta
     where desde < now() - interval '24 hours' and (cauteloso_ate is null or cauteloso_ate < now()) limit 20);
  delete from public.espera_login_lugar where ctid in (
    select ctid from public.espera_login_lugar where ultimo_sucesso < now() - interval '30 days' limit 20);
  delete from public.espera_login_balde where ctid in (
    select ctid from public.espera_login_balde where em < now() - interval '1 hour' limit 20);
end
$$;

create function public.espera_login_falha(p_conta text, p_lugar text) returns integer
    language plpgsql volatile security definer
    set search_path to 'public'
    as $$
declare
  c_teto_diario constant integer := 50;
  v_falhas_conta integer;
  v_cauteloso boolean;
  v_conhecido boolean;
  v_falhas_par integer;
  v_espera integer;
begin
  -- Teto diário da conta, somando todos os lugares (janela de 24 h desde a primeira falha da janela).
  insert into public.espera_login_conta as c (conta, falhas, desde)
  values (p_conta, 1, now())
  on conflict (conta) do update
     set falhas = case when c.desde <= now() - interval '24 hours' then 1 else least(c.falhas + 1, 100000) end,
         desde  = case when c.desde <= now() - interval '24 hours' then now() else c.desde end
  returning c.falhas into v_falhas_conta;

  update public.espera_login_conta
     set cauteloso_ate = now() + interval '24 hours'
   where conta = p_conta and (v_falhas_conta >= c_teto_diario or cauteloso_ate > now());

  select coalesce(cauteloso_ate > now(), false) into v_cauteloso from public.espera_login_conta where conta = p_conta;

  select exists (
    select 1 from public.espera_login_lugar l
     where l.conta = p_conta and l.lugar = p_lugar and l.ultimo_sucesso > now() - interval '30 days'
  ) into v_conhecido;

  -- Par (conta, lugar).
  insert into public.espera_login as e (conta, lugar, falhas, ultima_falha, liberar_em)
  values (p_conta, p_lugar, 1, now(), now())
  on conflict (conta, lugar) do update
     set falhas = case when e.ultima_falha <= now() - interval '24 hours' then 1 else least(e.falhas + 1, 1000) end,
         ultima_falha = now()
  returning e.falhas into v_falhas_par;

  v_espera := case when v_cauteloso and not v_conhecido then 900 else public.espera_login_curva(v_falhas_par) end;

  -- Limite comum: só a falha de lugar desconhecido em modo cauteloso gasta uma das 10 tentativas por hora da conta.
  if v_cauteloso and not v_conhecido then
    insert into public.espera_login_balde (conta, em) values (p_conta, now());
  end if;

  update public.espera_login
     set liberar_em = now() + make_interval(secs => v_espera)
   where conta = p_conta and lugar = p_lugar;

  perform public.espera_login_limpar();
  return v_espera;
end
$$;

create function public.espera_login_sucesso(p_conta text, p_lugar text) returns void
    language plpgsql volatile security definer
    set search_path to 'public'
    as $$
begin
  delete from public.espera_login where conta = p_conta and lugar = p_lugar;
  insert into public.espera_login_lugar as l (conta, lugar, ultimo_sucesso)
  values (p_conta, p_lugar, now())
  on conflict (conta, lugar) do update set ultimo_sucesso = now();
  perform public.espera_login_limpar();
end
$$;

create function public.espera_login_zerar_conta(p_conta text) returns void
    language sql volatile security definer
    set search_path to 'public'
    as $$
  with pares as (delete from public.espera_login where conta = p_conta),
       balde as (delete from public.espera_login_balde where conta = p_conta)
  delete from public.espera_login_conta where conta = p_conta
$$;

-- Tabelas internas do aplicativo, sem tenant_id (como `limite_tentativa`): entram na lista de exceções da trava de leitor.
create or replace function public.leitor_sem_escrita_excecoes() returns text[]
    language sql immutable
    as $$
  select array[
    'app_user', 'auditoria', 'ficha_en_saio_versao', 'conta_cancelada',
    'platform_admin', 'obra_nome_backup_t210', 'obra_nome_backup_t211', 'obra_nome_backup_t282',
    'spatial_ref_sys',
    'limite_tentativa', 'espera_login', 'espera_login_conta', 'espera_login_lugar', 'espera_login_balde'
  ]::text[]
$$;

revoke all on function public.espera_login_curva(integer) from public, anon, authenticated;
revoke all on function public.espera_login_restante(text, text) from public, anon, authenticated;
revoke all on function public.espera_login_limpar() from public, anon, authenticated;
revoke all on function public.espera_login_falha(text, text) from public, anon, authenticated;
revoke all on function public.espera_login_sucesso(text, text) from public, anon, authenticated;
revoke all on function public.espera_login_zerar_conta(text) from public, anon, authenticated;
