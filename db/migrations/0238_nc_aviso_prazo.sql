-- 0238_nc_aviso_prazo: e-mail ao responsável no dia em que o prazo da não conformidade vence.
--
-- Por quê: o prazo só aparecia no quadro. Quem não abria o quadro não sabia que a NC venceu.
--
-- Como funciona: o aplicativo pergunta ao subir e a cada hora (lib/tarefa/nc/aviso_prazo.ts, chamado por
-- instrumentation.ts). O banco decide quem avisar, e a tabela `nc_aviso_prazo` garante um aviso por pessoa e por prazo,
-- mesmo com duas instâncias: a primeira que reserva a linha envia. Prazo mudado é prazo novo: avisa de novo no dia novo.
-- Envio que falhou volta à fila 50 minutos depois.
--
-- Quem recebe: os responsáveis ativos da NC. Sem nenhum, os gestores, administradores e donos da concessão da obra.
-- Quando: a partir das 7 h de São Paulo do dia do prazo. Se a rotina ficou parada, ainda avisa até 3 dias depois. NC vencida
-- há mais tempo não gera aviso: sem esse limite, a primeira execução mandaria um e-mail por NC antiga.
-- Endereço `.invalid` (contas de teste, reservado para nunca existir) não recebe.
--
-- Alarme: `rotinas_situacao()` diz se a rotina parou ou se há aviso que não saiu; a rota /api/rotinas mostra só isso.
-- Quem executa: só o dono do banco (nenhum papel da API).
-- Teste: C1496 a C1501 de db/tests/rls_isolation_test.sql.

create table public.nc_aviso_prazo (
  tarefa_id    uuid not null references public.tarefa (id) on delete cascade,
  user_id      uuid not null references public.app_user (id) on delete cascade,
  prazo        date not null,
  criado_em    timestamptz not null default now(),
  reservado_em timestamptz not null default now(),
  enviado_em   timestamptz,
  primary key (tarefa_id, user_id, prazo)
);
create index nc_aviso_prazo_user_idx on public.nc_aviso_prazo (user_id);
create index nc_aviso_prazo_pendente_idx on public.nc_aviso_prazo (criado_em) where enviado_em is null;
alter table public.nc_aviso_prazo enable row level security;
revoke all on table public.nc_aviso_prazo from public, anon, authenticated;
comment on table public.nc_aviso_prazo is
  'Aviso de prazo vencido da NC: uma linha por pessoa e por prazo (0238). Só o dono do banco lê e grava.';

-- Reserva e devolve os avisos a enviar agora. `p_agora` existe para o teste.
create function public.nc_avisos_prazo_reservar(p_agora timestamptz default now())
    returns table (tarefa_id uuid, user_id uuid, prazo date, vence_hoje boolean, numero text, titulo text, nome text, email text, responsavel boolean)
    language plpgsql volatile security definer
    set search_path to 'public'
    as $$
#variable_conflict use_column
declare
  v_local constant timestamp := p_agora at time zone 'America/Sao_Paulo';
  v_hoje constant date := v_local::date;
begin
  if extract(hour from v_local) < 7 then
    return;
  end if;

  return query
  with nc as (
    select t.id, t.tenant_id, o.projeto_id, t.data_fim_planejada as prazo, t.numero, t.titulo
      from public.tarefa t
      join public.obra o on o.id = t.obra_id and o.excluido_em is null
     where t.origem_tipo = 'nc' and t.excluido_em is null
       and t.etapa_nc not in ('encerrada', 'cancelada')
       and t.data_fim_planejada between v_hoje - 3 and v_hoje
  ), pessoa as (
    select u.id, u.tenant_id, u.nome, u.email
      from public.app_user u
     where u.cancelada_em is null and btrim(coalesce(u.email, '')) <> '' and u.email not ilike '%.invalid'
  ), resp as (
    select nc.id as tarefa_id, p.id as user_id
      from nc
      join public.tarefa_atribuicao a on a.tarefa_id = nc.id and a.papel = 'responsavel' and a.removido_em is null
      join pessoa p on p.id = a.user_id and p.tenant_id = nc.tenant_id
  ), alvo as (
    select r.tarefa_id, r.user_id, true as responsavel from resp r
    union all
    select nc.id, p.id, false
      from nc
      join public.projeto_membership m on m.projeto_id = nc.projeto_id and m.role::text in ('gestor', 'admin', 'owner')
      join pessoa p on p.id = m.user_id and p.tenant_id = nc.tenant_id
     where not exists (select 1 from resp r where r.tarefa_id = nc.id)
  ), reservado as (
    insert into public.nc_aviso_prazo as n (tarefa_id, user_id, prazo, criado_em, reservado_em)
    select a.tarefa_id, a.user_id, nc.prazo, p_agora, p_agora from alvo a join nc on nc.id = a.tarefa_id
    on conflict (tarefa_id, user_id, prazo) do update set reservado_em = excluded.reservado_em
      where n.enviado_em is null and n.reservado_em <= excluded.reservado_em - interval '50 minutes'
    returning n.tarefa_id, n.user_id, n.prazo
  )
  select r.tarefa_id, r.user_id, r.prazo, r.prazo = v_hoje, nc.numero, nc.titulo, p.nome, p.email, a.responsavel
    from reservado r
    join nc on nc.id = r.tarefa_id
    join pessoa p on p.id = r.user_id
    join alvo a on a.tarefa_id = r.tarefa_id and a.user_id = r.user_id;
end
$$;
revoke all on function public.nc_avisos_prazo_reservar(timestamptz) from public, anon, authenticated;

create function public.nc_aviso_prazo_confirmar(p_tarefa uuid, p_user uuid, p_prazo date) returns void
    language sql volatile security definer
    set search_path to 'public'
    as $$
  update public.nc_aviso_prazo set enviado_em = now()
   where tarefa_id = p_tarefa and user_id = p_user and prazo = p_prazo and enviado_em is null
$$;
revoke all on function public.nc_aviso_prazo_confirmar(uuid, uuid, date) from public, anon, authenticated;

-- Carimbo da última volta completa, na mesma tabela de controle da limpeza diária.
create function public.nc_aviso_prazo_concluir(p_enviados integer, p_falhas integer) returns void
    language sql volatile security definer
    set search_path to 'public'
    as $$
  insert into public.limpeza_controle (nome, ultima_em, contagens)
  values ('nc_aviso_prazo', now(), jsonb_build_object('enviados', p_enviados, 'falhas', p_falhas))
  on conflict (nome) do update set ultima_em = excluded.ultima_em, contagens = excluded.contagens
$$;
revoke all on function public.nc_aviso_prazo_concluir(integer, integer) from public, anon, authenticated;

-- 'parada': nenhuma volta completa nas últimas 3 horas. 'com_falha': aviso dos últimos 7 dias sem sair há mais de 3 horas,
-- de NC que ainda está aberta com o mesmo prazo.
create function public.rotinas_situacao() returns jsonb
    language sql stable security definer
    set search_path to 'public'
    as $$
  select jsonb_build_object('aviso_prazo_nc', case
    when not exists (select 1 from public.limpeza_controle where nome = 'nc_aviso_prazo' and ultima_em > now() - interval '3 hours')
      then 'parada'
    when exists (select 1 from public.nc_aviso_prazo n
                   join public.tarefa t on t.id = n.tarefa_id and t.data_fim_planejada = n.prazo and t.excluido_em is null
                    and t.etapa_nc not in ('encerrada', 'cancelada')
                  where n.enviado_em is null and n.criado_em between now() - interval '7 days' and now() - interval '3 hours')
      then 'com_falha'
    else 'ok' end)
$$;
revoke all on function public.rotinas_situacao() from public, anon, authenticated;

comment on table public.limpeza_controle is
  'Última execução das rotinas diárias do aplicativo (limpeza da proteção de acesso, 0192; aviso de prazo da NC, 0238). Só contagens, nenhum identificador.';

-- Tabela interna do aplicativo, sem tenant_id: entra na lista de exceções da trava de leitor (a lista da 0225 mais ela).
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
    'nc_aviso_prazo'
  ]::text[]
$$;
