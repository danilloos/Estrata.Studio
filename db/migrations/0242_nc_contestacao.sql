-- 0242_nc_contestacao: contestação e pedido de reabertura de NC, com resposta em prazo do cliente, e a linha do tempo da NC
-- (decisões do dono de 2026-12: quem fiscaliza contesta por escrito, sem mudar a etapa; o gestor responde por escrito; NC encerrada ou
-- cancelada nunca muda de estado: o pedido aceito abre uma NC nova, ligada à antiga).
--
--   1. `tenant.prazo_resposta_contestacao_dias`: dias corridos para responder. Padrão 7, de 1 a 90. Sem norma por trás: regra do cliente.
--   2. `nc_contestacao`: só se acrescenta; a resposta grava uma vez. `etapa_no_pedido` diz se era contestação (NC em andamento) ou pedido
--      de reabertura (NC encerrada ou cancelada). Sem GRANT de escrita: só as funções gravam.
--   3. `pode_contestar_nc(obra)`: vê a NC e não escreve na obra (papel leitor). Quem escreve na obra trata a NC, não a contesta.
--   4. `nc_contestar`, `nc_contestacao_responder`: travam a NC primeiro e o pedido depois, como o cancelamento (0230).
--   5. `nc_linha_do_tempo(NC)`: abertura, etapas com motivo e NC ligadas, lidas da trilha de auditoria. `nc_linha_do_tempo_dados` é a
--      mesma lista sem a conferência de quem pede e não é aberta à API.
--
-- Janela entre banco e aplicativo: o aplicativo antigo não usa nada daqui; o novo, antes do banco, não mostra a contestação.
-- Desfazer: apagar as funções `nc_contest*`, `nc_linha_do_tempo*` e `pode_contestar_nc`, a tabela e a coluna de `tenant`.
-- Teste: C1513 a C1518 de db/tests/rls_isolation_test.sql.

alter table public.tenant
  add column prazo_resposta_contestacao_dias integer not null default 7;
alter table public.tenant
  add constraint tenant_prazo_resposta_contestacao_dias_range check (prazo_resposta_contestacao_dias between 1 and 90);
comment on column public.tenant.prazo_resposta_contestacao_dias is
  'Dias corridos, a partir da data de São Paulo, para responder contestação ou pedido de reabertura de NC. Padrão 7, de 1 a 90. Regra do cliente, sem norma por trás. 0242.';
grant update (prazo_resposta_contestacao_dias) on table public.tenant to authenticated;

create table public.nc_contestacao (
    id uuid primary key default gen_random_uuid(),
    tenant_id uuid not null references public.tenant(id) on delete cascade,
    obra_id uuid not null references public.obra(id) on delete cascade,
    tarefa_id uuid not null,
    etapa_no_pedido text not null,
    texto text not null,
    feito_por uuid references public.app_user(id) on delete set null,
    feito_em timestamp with time zone not null default now(),
    prazo date not null,
    decisao text not null default 'pendente',
    respondido_por uuid references public.app_user(id) on delete set null,
    respondido_em timestamp with time zone,
    resposta text,
    nc_nova_id uuid,
    constraint nc_contestacao_tarefa_fk foreign key (tarefa_id, tenant_id, obra_id) references public.tarefa (id, tenant_id, obra_id),
    constraint nc_contestacao_nova_fk foreign key (nc_nova_id, tenant_id, obra_id) references public.tarefa (id, tenant_id, obra_id),
    constraint nc_contestacao_texto_check check (length(btrim(texto)) > 0 and char_length(texto) <= 2000),
    constraint nc_contestacao_resposta_check check (char_length(resposta) <= 2000),
    constraint nc_contestacao_decisao_check check (decisao = any (array['pendente', 'aceita', 'recusada'])),
    constraint nc_contestacao_coerente_check check (
      (decisao = 'pendente' and respondido_por is null and respondido_em is null and resposta is null and nc_nova_id is null)
      or (decisao <> 'pendente' and respondido_em is not null and length(btrim(coalesce(resposta, ''))) > 0
          and (nc_nova_id is null or decisao = 'aceita')))
);
create unique index ux_nc_contestacao_pendente on public.nc_contestacao (tarefa_id, feito_por) where decisao = 'pendente';
create index ix_nc_contestacao_tarefa on public.nc_contestacao (tarefa_id, feito_em);
create index ix_nc_contestacao_obra on public.nc_contestacao (obra_id) where decisao = 'pendente';
comment on table public.nc_contestacao is
  'Contestação ou pedido de reabertura de NC, com a resposta. Só se acrescenta; a resposta grava uma vez. Escrita só pelas funções nc_contestar e nc_contestacao_responder. 0242.';

create function public.nc_contestacao_antes_update() returns trigger
    language plpgsql security definer
    set search_path to ''
    as $$
declare
  v_de jsonb := to_jsonb(old) - 'feito_por' - 'respondido_por';
  v_para jsonb := to_jsonb(new) - 'feito_por' - 'respondido_por';
begin
  -- Conta apagada: a chave estrangeira zera a pessoa e nada mais (profundidade ≥ 2); à mão segue recusado.
  if pg_trigger_depth() >= 2 and v_de = v_para
     and (new.feito_por is null or new.feito_por is not distinct from old.feito_por)
     and (new.respondido_por is null or new.respondido_por is not distinct from old.respondido_por) then
    return new;
  end if;
  if old.decisao <> 'pendente' then
    raise exception 'Contestação já respondida não se altera.' using errcode = '23514';
  end if;
  if (new.id, new.tenant_id, new.obra_id, new.tarefa_id, new.etapa_no_pedido, new.texto, new.feito_por, new.feito_em, new.prazo)
     is distinct from
     (old.id, old.tenant_id, old.obra_id, old.tarefa_id, old.etapa_no_pedido, old.texto, old.feito_por, old.feito_em, old.prazo) then
    raise exception 'Os dados da contestação não se alteram.' using errcode = '23514';
  end if;
  if new.decisao <> 'pendente' and (new.respondido_por is null or new.respondido_por is not distinct from old.feito_por) then
    raise exception 'Quem contestou não responde: outra pessoa precisa responder.' using errcode = '23514';
  end if;
  return new;
end $$;
revoke all on function public.nc_contestacao_antes_update() from public, anon, authenticated;
create trigger trg_nc_contestacao_antes_update before update on public.nc_contestacao
  for each row execute function public.nc_contestacao_antes_update();
create trigger trg_nc_contestacao_antes_delete before delete on public.nc_contestacao
  for each row execute function public.nc_so_acrescenta();

alter table public.nc_contestacao enable row level security;
create policy nc_contestacao_select on public.nc_contestacao for select
  using (tenant_id = (select public.current_tenant_id()) and obra_id in (select public.user_obra_ids()));
create policy so_quem_ve_relatorios on public.nc_contestacao as restrictive for select to authenticated
  using (obra_id in (select public.pode_ver_relatorios_obra_ids()));
create policy laboratorio_sem_leitura on public.nc_contestacao as restrictive for select to authenticated
  using (not (select public.eh_so_laboratorio()));
-- Sem GRANT de escrita estas travas nunca são exercidas; ficam para que um GRANT futuro não abra escrita ao leitor (0112).
create policy leitor_sem_escrita_ins on public.nc_contestacao as restrictive for insert to authenticated
  with check (obra_id in (select public.pode_escrever_obra_ids()));
create policy leitor_sem_escrita_upd on public.nc_contestacao as restrictive for update to authenticated
  using (obra_id in (select public.pode_escrever_obra_ids())) with check (obra_id in (select public.pode_escrever_obra_ids()));
create policy leitor_sem_escrita_del on public.nc_contestacao as restrictive for delete to authenticated
  using (obra_id in (select public.pode_escrever_obra_ids()));
revoke all on table public.nc_contestacao from public, anon, authenticated;
grant select on table public.nc_contestacao to authenticated;
grant all on table public.nc_contestacao to service_role;

create function public.pode_contestar_nc(p_obra uuid) returns boolean
    language sql stable security definer
    set search_path to 'public'
    as $$
  select public.pode_ver_relatorios(p_obra) and not public.pode_escrever_obra(p_obra) and not public.eh_so_laboratorio()
$$;
revoke all on function public.pode_contestar_nc(uuid) from public, anon;
grant execute on function public.pode_contestar_nc(uuid) to authenticated;

create function public.nc_contestar(p_tarefa uuid, p_texto text) returns uuid
    language plpgsql security definer
    set search_path to ''
    as $$
declare
  v_uid uuid := auth.uid();
  v_tenant uuid := public.current_tenant_id();
  t record;
  v_dias integer;
  v_id uuid;
begin
  if v_uid is null or v_tenant is null then
    raise exception 'Sem sessão.' using errcode = '42501';
  end if;
  select x.id, x.tenant_id, x.obra_id, x.etapa_nc into t
    from public.tarefa x
   where x.id = p_tarefa and x.origem_tipo = 'nc' and x.excluido_em is null and x.tenant_id = v_tenant
   for update;
  if not found or not public.pode_contestar_nc(t.obra_id) then
    raise exception 'Só quem acompanha a obra sem lançar dados nela contesta a NC.' using errcode = '42501';
  end if;
  if length(btrim(coalesce(p_texto, ''))) = 0 then
    raise exception 'Escreva o motivo.' using errcode = '23514';
  end if;
  if exists (select 1 from public.nc_contestacao c where c.tarefa_id = t.id and c.feito_por = v_uid and c.decisao = 'pendente') then
    raise exception 'Você já tem um pedido sem resposta nesta NC.' using errcode = '23514';
  end if;
  select n.prazo_resposta_contestacao_dias into v_dias from public.tenant n where n.id = t.tenant_id;
  insert into public.nc_contestacao (tenant_id, obra_id, tarefa_id, etapa_no_pedido, texto, feito_por, prazo)
  values (t.tenant_id, t.obra_id, t.id, t.etapa_nc, btrim(p_texto), v_uid, (now() at time zone 'America/Sao_Paulo')::date + v_dias)
  returning id into v_id;
  return v_id;
end $$;
revoke all on function public.nc_contestar(uuid, text) from public, anon;
grant execute on function public.nc_contestar(uuid, text) to authenticated;

-- Devolve a NC nova (ou a que já trata do assunto) quando o pedido aceito é de NC terminada; senão nulo.
create function public.nc_contestacao_responder(p_id uuid, p_aceitar boolean, p_resposta text) returns uuid
    language plpgsql security definer
    set search_path to ''
    as $$
declare
  v_uid uuid := auth.uid();
  v_tenant uuid := public.current_tenant_id();
  v_tarefa uuid;
  c public.nc_contestacao%rowtype;
  t public.tarefa%rowtype;
  v_nova uuid;
begin
  if v_uid is null or v_tenant is null then
    raise exception 'Sem sessão.' using errcode = '42501';
  end if;
  select x.tarefa_id into v_tarefa from public.nc_contestacao x where x.id = p_id and x.tenant_id = v_tenant;
  if not found then
    raise exception 'Sem permissão para responder este pedido.' using errcode = '42501';
  end if;
  select * into t from public.tarefa x where x.id = v_tarefa for update;
  select * into c from public.nc_contestacao x where x.id = p_id for update;
  if not public.pode_gerir_nc(c.obra_id) then
    raise exception 'Só o gestor da obra ou o administrador respondem a contestação.' using errcode = '42501';
  end if;
  if c.decisao <> 'pendente' then
    raise exception 'Este pedido já foi respondido.' using errcode = '23514';
  end if;
  if c.feito_por = v_uid then
    raise exception 'Quem contestou não responde: outra pessoa precisa responder.' using errcode = '42501';
  end if;
  if p_aceitar is null or length(btrim(coalesce(p_resposta, ''))) = 0 then
    raise exception 'Escreva a resposta.' using errcode = '23514';
  end if;
  if p_aceitar and t.excluido_em is null and t.etapa_nc in ('encerrada', 'cancelada') then
    -- Já há NC viva para o mesmo assunto (mesma origem ou já ligada a esta): o pedido aponta para ela em vez de abrir outra.
    select x.id into v_nova
      from public.tarefa x join public.tarefa_nc n on n.tarefa_id = x.id
     where x.tenant_id = t.tenant_id and x.obra_id = t.obra_id and x.origem_tipo = 'nc' and x.excluido_em is null
       and x.etapa_nc not in ('encerrada', 'cancelada')
       and (n.nc_anterior_id = t.id or x.origem_id = t.origem_id)
     order by (n.nc_anterior_id = t.id) desc nulls last, x.criado_em desc
     limit 1;
    if v_nova is null then
      insert into public.tarefa (tenant_id, obra_id, titulo, descricao, prioridade, origem_tipo, origem_id, origem_href, criado_por)
      values (t.tenant_id, t.obra_id, t.titulo,
              concat_ws(E'\n\n', nullif(btrim(coalesce(t.descricao, '')), ''), 'Pedido de reabertura da ' || coalesce(t.numero, 'NC') || ': ' || c.texto),
              t.prioridade, 'nc', t.origem_id, t.origem_href, v_uid)
      returning id into v_nova;
      update public.tarefa_nc n
         set nc_anterior_id = t.id, origem_nc = a.origem_nc, referencia = a.referencia
        from public.tarefa_nc a
       where n.tarefa_id = v_nova and a.tarefa_id = t.id;
      -- NC de ficha já nasce com responsável; nas outras, seguem os da antiga e, sem nenhum, quem aceitou.
      if not exists (select 1 from public.tarefa_atribuicao r where r.tarefa_id = v_nova and r.removido_em is null) then
        insert into public.tarefa_atribuicao (tarefa_id, user_id, tenant_id, papel, atribuido_por)
        select v_nova, r.user_id, r.tenant_id, r.papel, v_uid
          from public.tarefa_atribuicao r join public.app_user u on u.id = r.user_id and u.cancelada_em is null
         where r.tarefa_id = t.id and r.removido_em is null;
        if not found then
          insert into public.tarefa_atribuicao (tarefa_id, user_id, tenant_id, papel, atribuido_por)
          values (v_nova, v_uid, t.tenant_id, 'responsavel', v_uid);
        end if;
      end if;
    end if;
  end if;
  update public.nc_contestacao
     set decisao = case when p_aceitar then 'aceita' else 'recusada' end,
         respondido_por = v_uid, respondido_em = now(), resposta = btrim(p_resposta), nc_nova_id = v_nova
   where id = c.id;
  return v_nova;
end $$;
revoke all on function public.nc_contestacao_responder(uuid, boolean, text) from public, anon;
grant execute on function public.nc_contestacao_responder(uuid, boolean, text) to authenticated;

create function public.nc_linha_do_tempo_dados(p_tarefa uuid)
    returns table (ordem bigint, evento text, quando timestamp with time zone, quem_nome text, de_etapa text, para_etapa text, motivo text,
                   nc_id uuid, nc_numero text)
    language sql stable security definer
    set search_path to ''
    as $$
  with nc as (
    select t.id, t.tenant_id, t.criado_em, t.criado_por, n.nc_anterior_id, n.motivo_cancelamento, n.evidencia_eficacia
      from public.tarefa t join public.tarefa_nc n on n.tarefa_id = t.id
     where t.id = p_tarefa
  ), linhas as (
    select 0 as grupo, 'abertura' as evento, nc.criado_em as quando, nc.criado_por as quem, null::text as de_etapa, 'aberta' as para_etapa,
           null::text as motivo, nc.nc_anterior_id as nc_id
      from nc
    union all
    select 1, 'etapa', a.ts, a.user_id, a.antes->>'etapa_nc', a.depois->>'etapa_nc',
           case a.depois->>'etapa_nc'
             when 'cancelada' then nc.motivo_cancelamento
             when 'encerrada' then nc.evidencia_eficacia
             else (select r.motivo from public.tarefa_nc_retorno r
                    where r.tarefa_id = nc.id and r.feito_em = a.ts and r.de_etapa = a.antes->>'etapa_nc' and r.para_etapa = a.depois->>'etapa_nc'
                    limit 1) end,
           null::uuid
      from nc join public.auditoria a on a.tenant_id = nc.tenant_id and a.entidade_tipo = 'tarefa' and a.entidade_id = nc.id and a.acao = 'UPDATE'
     where a.antes->>'etapa_nc' is distinct from a.depois->>'etapa_nc'
    union all
    select 2, 'nc_nova', t.criado_em, t.criado_por, null, null, null, t.id
      from nc join public.tarefa_nc n on n.nc_anterior_id = nc.id join public.tarefa t on t.id = n.tarefa_id and t.excluido_em is null
  )
  select row_number() over (order by l.quando, l.grupo,
           array_position(array['aberta', 'disposicao', 'analise_causa', 'acao_corretiva', 'verificacao_eficacia', 'encerrada', 'cancelada'], l.para_etapa)),
         l.evento, l.quando, u.nome, l.de_etapa, l.para_etapa, l.motivo, l.nc_id, x.numero
    from linhas l
    left join public.app_user u on u.id = l.quem
    left join public.tarefa x on x.id = l.nc_id
$$;
revoke all on function public.nc_linha_do_tempo_dados(uuid) from public, anon, authenticated;

create function public.nc_linha_do_tempo(p_tarefa uuid)
    returns table (ordem bigint, evento text, quando timestamp with time zone, quem_nome text, de_etapa text, para_etapa text, motivo text,
                   nc_id uuid, nc_numero text)
    language plpgsql stable security definer
    set search_path to ''
    as $$
begin
  if public.eh_so_laboratorio() or not exists (
       select 1 from public.tarefa t
        where t.id = p_tarefa and t.origem_tipo = 'nc' and t.excluido_em is null
          and t.tenant_id = public.current_tenant_id() and public.pode_ver_relatorios(t.obra_id)) then
    raise exception 'Sem permissão para ver esta NC.' using errcode = '42501';
  end if;
  return query select * from public.nc_linha_do_tempo_dados(p_tarefa);
end $$;
revoke all on function public.nc_linha_do_tempo(uuid) from public, anon;
grant execute on function public.nc_linha_do_tempo(uuid) to authenticated;
