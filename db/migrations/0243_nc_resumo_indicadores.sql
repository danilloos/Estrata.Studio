-- 0243_nc_resumo_indicadores: resumo semanal de NC por e-mail para quem só acompanha a obra, e os indicadores de NC.
--
-- Resumo semanal: um e-mail por pessoa e por semana, a partir das 7 h de segunda-feira (São Paulo). Traz as NC canceladas e as que
-- voltaram na semana anterior (segunda a domingo) e as que estão vencidas agora. Sem nada a contar, não há e-mail.
--   Quem recebe: papel leitor da concessão, conta ativa, com endereço que não termine em `.invalid` (contas de teste).
--   Rotina parada: ainda envia até quarta-feira. Envio que falhou volta à fila 50 minutos depois. A tabela `nc_resumo_semanal`
--   garante um envio, mesmo com duas instâncias. Quem chama é o aplicativo, de hora em hora (lib/tarefa/nc/resumo_semanal.ts).
--   Alarme: `rotinas_situacao()` ganha `resumo_semanal_nc`. O carimbo inicial evita alarme falso até o aplicativo novo subir.
--   Quem executa: só o dono do banco.
--
-- Indicadores (`nc_indicadores`): roda com a permissão de quem chama, então conta só o que a RLS deixa ver. O laboratório não lê
-- cancelamento nem contestação; a tela já é fechada a ele. Canceladas do mês, categorias e tempo até cancelar são do período; as que
-- voltaram e as contestações são desde o início da obra, porque a volta pode acontecer meses depois.
--
-- Janela entre banco e aplicativo: o aplicativo antigo não usa nada daqui.
-- Desfazer: apagar as funções `nc_resumo*` e `nc_indicadores` e a tabela; repor `rotinas_situacao` e a lista de exceções da 0238.
-- Teste: C1519 a C1523 de db/tests/rls_isolation_test.sql.

create table public.nc_resumo_semanal (
  user_id      uuid not null references public.app_user (id) on delete cascade,
  semana       date not null,
  criado_em    timestamptz not null default now(),
  reservado_em timestamptz not null default now(),
  enviado_em   timestamptz,
  primary key (user_id, semana)
);
create index nc_resumo_semanal_pendente_idx on public.nc_resumo_semanal (criado_em) where enviado_em is null;
alter table public.nc_resumo_semanal enable row level security;
revoke all on table public.nc_resumo_semanal from public, anon, authenticated;
comment on table public.nc_resumo_semanal is
  'Resumo semanal de NC: uma linha por pessoa e por semana (a segunda-feira do envio). Só o dono do banco lê e grava. 0243.';

-- Reserva e devolve os resumos a enviar agora. `p_agora` existe para o teste.
-- `itens`: lista de {grupo, id, numero, titulo, obra, detalhe}; grupo é cancelada, voltou ou vencida; detalhe é o motivo do
-- cancelamento, o número da NC anterior ou o prazo (ISO).
create function public.nc_resumos_semanais_reservar(p_agora timestamptz default now())
    returns table (user_id uuid, semana date, nome text, email text, itens jsonb)
    language plpgsql volatile security definer
    set search_path to 'public'
    as $$
#variable_conflict use_column
declare
  v_local constant timestamp := p_agora at time zone 'America/Sao_Paulo';
  v_hoje constant date := v_local::date;
  v_semana constant date := date_trunc('week', v_local)::date;
  v_de constant timestamptz := (v_semana - 7)::timestamp at time zone 'America/Sao_Paulo';
  v_ate constant timestamptz := v_semana::timestamp at time zone 'America/Sao_Paulo';
begin
  if extract(hour from v_local) < 7 or v_hoje > v_semana + 2 then
    return;
  end if;

  return query
  with nc as (
    select t.id, t.tenant_id, o.projeto_id, o.nome as obra, t.numero, t.titulo, t.criado_em, t.etapa_nc, t.data_fim_planejada,
           n.cancelado_em, n.motivo_cancelamento, n.nc_anterior_id
      from public.tarefa t
      join public.tarefa_nc n on n.tarefa_id = t.id
      join public.obra o on o.id = t.obra_id and o.excluido_em is null
     where t.origem_tipo = 'nc' and t.excluido_em is null
  ), item as (
    select 1 as ordem, 'cancelada' as grupo, nc.*, nc.motivo_cancelamento as detalhe
      from nc where nc.etapa_nc = 'cancelada' and nc.cancelado_em >= v_de and nc.cancelado_em < v_ate
    union all
    select 2, 'voltou', nc.*, (select a.numero from public.tarefa a where a.id = nc.nc_anterior_id)
      from nc where nc.nc_anterior_id is not null and nc.criado_em >= v_de and nc.criado_em < v_ate
    union all
    select 3, 'vencida', nc.*, nc.data_fim_planejada::text
      from nc where nc.etapa_nc not in ('encerrada', 'cancelada') and nc.data_fim_planejada < v_hoje
  ), pessoa as (
    select u.id, u.nome, u.email,
           jsonb_agg(jsonb_build_object('grupo', i.grupo, 'id', i.id, 'numero', i.numero, 'titulo', i.titulo, 'obra', i.obra, 'detalhe', i.detalhe)
                     order by i.ordem, i.data_fim_planejada, i.numero) as itens
      from public.app_user u
      join public.projeto_membership m on m.user_id = u.id and m.role::text = 'leitor'
      join item i on i.projeto_id = m.projeto_id and i.tenant_id = u.tenant_id
     where u.cancelada_em is null and btrim(coalesce(u.email, '')) <> '' and u.email not ilike '%.invalid'
     group by u.id, u.nome, u.email
  ), reservado as (
    insert into public.nc_resumo_semanal as r (user_id, semana, criado_em, reservado_em)
    select p.id, v_semana, p_agora, p_agora from pessoa p
    on conflict (user_id, semana) do update set reservado_em = excluded.reservado_em
      where r.enviado_em is null and r.reservado_em <= excluded.reservado_em - interval '50 minutes'
    returning r.user_id
  )
  select p.id, v_semana, p.nome, p.email, p.itens from reservado r join pessoa p on p.id = r.user_id;
end
$$;
revoke all on function public.nc_resumos_semanais_reservar(timestamptz) from public, anon, authenticated;

create function public.nc_resumo_semanal_confirmar(p_user uuid, p_semana date) returns void
    language sql volatile security definer
    set search_path to 'public'
    as $$
  update public.nc_resumo_semanal set enviado_em = now() where user_id = p_user and semana = p_semana and enviado_em is null
$$;
revoke all on function public.nc_resumo_semanal_confirmar(uuid, date) from public, anon, authenticated;

create function public.nc_resumo_semanal_concluir(p_enviados integer, p_falhas integer) returns void
    language sql volatile security definer
    set search_path to 'public'
    as $$
  insert into public.limpeza_controle (nome, ultima_em, contagens)
  values ('nc_resumo_semanal', now(), jsonb_build_object('enviados', p_enviados, 'falhas', p_falhas))
  on conflict (nome) do update set ultima_em = excluded.ultima_em, contagens = excluded.contagens
$$;
revoke all on function public.nc_resumo_semanal_concluir(integer, integer) from public, anon, authenticated;
select public.nc_resumo_semanal_concluir(0, 0);

-- A mesma da 0238 mais o resumo semanal ('com_falha': resumo dos últimos 7 dias sem sair há mais de 3 horas).
create or replace function public.rotinas_situacao() returns jsonb
    language sql stable security definer
    set search_path to 'public'
    as $$
  select jsonb_build_object(
    'aviso_prazo_nc', case
      when not exists (select 1 from public.limpeza_controle where nome = 'nc_aviso_prazo' and ultima_em > now() - interval '3 hours')
        then 'parada'
      when exists (select 1 from public.nc_aviso_prazo n
                     join public.tarefa t on t.id = n.tarefa_id and t.data_fim_planejada = n.prazo and t.excluido_em is null
                      and t.etapa_nc not in ('encerrada', 'cancelada')
                    where n.enviado_em is null and n.criado_em between now() - interval '7 days' and now() - interval '3 hours')
        then 'com_falha'
      else 'ok' end,
    'resumo_semanal_nc', case
      when not exists (select 1 from public.limpeza_controle where nome = 'nc_resumo_semanal' and ultima_em > now() - interval '3 hours')
        then 'parada'
      when exists (select 1 from public.nc_resumo_semanal
                    where enviado_em is null and criado_em between now() - interval '7 days' and now() - interval '3 hours')
        then 'com_falha'
      else 'ok' end)
$$;

create or replace function public.leitor_sem_escrita_excecoes() returns text[]
    language sql immutable
    as $$
  select array[
    'app_user', 'auditoria', 'ficha_en_saio_versao', 'conta_cancelada',
    'platform_admin', 'obra_nome_backup_t210', 'obra_nome_backup_t211', 'obra_nome_backup_t282',
    'spatial_ref_sys',
    'limite_tentativa', 'espera_login', 'espera_login_conta', 'espera_login_lugar', 'espera_login_balde',
    'limpeza_controle',
    'testemunho_contador',
    'nc_aviso_prazo',
    'nc_resumo_semanal'
  ]::text[]
$$;

-- `p_mes`: primeiro dia do mês, no calendário de São Paulo.
create function public.nc_indicadores(p_obra uuid, p_mes date) returns jsonb
    language sql stable security invoker
    set search_path to 'public'
    as $$
  with periodo as (
    select p_mes::timestamp at time zone 'America/Sao_Paulo' as de, (p_mes + interval '1 month')::timestamp at time zone 'America/Sao_Paulo' as ate
  ), nc as (
    select t.id, t.criado_em, t.etapa_nc, n.cancelado_em,
           exists (select 1 from public.tarefa_nc s join public.tarefa st on st.id = s.tarefa_id and st.excluido_em is null
                    where s.nc_anterior_id = t.id) as voltou
      from public.tarefa t join public.tarefa_nc n on n.tarefa_id = t.id
     where t.obra_id = p_obra and t.origem_tipo = 'nc' and t.excluido_em is null
  ), canc as (
    select nc.*, (select p.categoria from public.nc_cancelamento_pedido p where p.tarefa_id = nc.id and p.decisao = 'aceito' limit 1) as categoria
      from nc, periodo where nc.etapa_nc = 'cancelada' and nc.cancelado_em >= periodo.de and nc.cancelado_em < periodo.ate
  ), cont as (
    select c.decisao, (c.respondido_em at time zone 'America/Sao_Paulo')::date <= c.prazo as no_prazo,
           c.prazo < (now() at time zone 'America/Sao_Paulo')::date as passou
      from public.nc_contestacao c join nc on nc.id = c.tarefa_id
  )
  select jsonb_build_object(
    'abertas_mes', (select count(*) from nc, periodo where nc.criado_em >= periodo.de and nc.criado_em < periodo.ate),
    'canceladas_mes', (select count(*) from canc),
    'categorias', (select coalesce(jsonb_object_agg(x.categoria, x.n), '{}'::jsonb)
                     from (select coalesce(categoria, 'sem_categoria') as categoria, count(*) as n from canc group by 1) x),
    'dias_ate_cancelar', (select round((avg(extract(epoch from cancelado_em - criado_em)) / 86400)::numeric, 1) from canc),
    'encerradas', (select count(*) from nc where etapa_nc = 'encerrada'),
    'encerradas_voltaram', (select count(*) from nc where etapa_nc = 'encerrada' and voltou),
    'canceladas', (select count(*) from nc where etapa_nc = 'cancelada'),
    'canceladas_voltaram', (select count(*) from nc where etapa_nc = 'cancelada' and voltou),
    'contestacoes', (select count(*) from cont where decisao <> 'pendente' or passou),
    'contestacoes_no_prazo', (select count(*) from cont where decisao <> 'pendente' and no_prazo),
    'contestacoes_esperando', (select count(*) from cont where decisao = 'pendente'))
$$;
revoke all on function public.nc_indicadores(uuid, date) from public, anon;
grant execute on function public.nc_indicadores(uuid, date) to authenticated;
comment on function public.nc_indicadores(uuid, date) is
  'Indicadores de NC da obra: canceladas, categorias e tempo até cancelar no mês; voltas e contestações desde o início. Permissão de quem chama. 0243.';
