-- 0204_aplicacao_reabrir_e_cadastro_do_gestor: fatias 5 e 6 de "a aplicação nasce da descarga" (decisões do dono, 2026-12-17).
--
-- FATIA 5 — quem fecha, reabertura com justificativa, conferência do gestor
--   P5  Depois de fechada, a aplicação só se corrige REABRINDO: o gestor (ou o administrador do cliente) reabre com
--       justificativa obrigatória; o apontador corrige e fecha de novo. O gestor não corrige direto: o gatilho
--       `fn_aplicacao_quantidade_descarga` recusa (23514) mudança de área, espessura, data, trecho, faixas, camada ou
--       motivo numa aplicação fechada fora das funções abaixo. As colunas novas `reaberta_em`, `reaberta_por` e
--       `justificativa_reabertura` só mudam por `reabrir_aplicacao` (mesma marca de transação do fechamento). O CHECK
--       `aplicacao_cbuq_reabertura_justificada` exige justificativa em toda linha reaberta. A reabertura fica na trilha
--       de auditoria (`trg_audit_acbq` grava antes/depois, com a justificativa) e respeita a trava do período de medição
--       (PM001): aplicação de período não aberto não reabre.
--   P6  Quem fecha: quem abriu a aplicação (apontador ou fiscal da usina), o gestor e o administrador do cliente.
--       `pode_fechar_aplicacao(aplicacao)` é a regra única; `fechar_aplicacao_descarga` (mesma assinatura, sem sobrecarga)
--       passa a usá-la no lugar de `pode_apontar`.
--   P8  Descarga sem internet que chega depois do fechamento já vira pendência de conferência (`aplicacao_invalida`):
--       nada a mudar; só teste novo (C1009).
--
-- FATIA 6 — cadastro manual de aplicação só para o gestor e o administrador, travado NO BANCO
--   O INSERT de `aplicacao_cbuq` passa a exigir `pode_gerir_aplicacao_obra_ids()` (owner, admin, gestor da obra e
--   administrador do cliente). O INSERT de `trecho` volta à lista de antes da 0187 (`pode_escrever_obra_ids`): sem a
--   aplicação, apontador e fiscal não deixam trecho solto. Cadastro manual que o apontador (ou fiscal ou operador) fez sem
--   internet e que chega depois da trava não é recusado nem aceito direto: `fn_sync_aplicacao_cbuq` guarda o pacote em
--   `aplicacao_pendente` (reenvio do mesmo envio não duplica) e devolve `pendente: true`. O gestor decide com
--   `resolver_aplicacao_pendente` (aceitar cria trecho e aplicação em nome de quem enviou; descartar não cria nada),
--   sempre com justificativa.
--
-- Funções com privilégio do dono: conferem o cliente e a obra de quem chama, fixam `search_path` e não dão execução a
-- visitante (anon). Sem sobrecarga nova: `fechar_aplicacao_descarga(uuid, numeric)` e `fn_sync_aplicacao_cbuq(jsonb)`
-- mantêm a assinatura (o padrão da 0202 vale quando a assinatura muda; aqui não muda).
-- Testes: C1001 a C1011 de db/tests/rls_isolation_test.sql; C766 e C769 adaptados de propósito.

-- ---------------------------------------------------------------------------------------------------------------------
-- Colunas e CHECK da reabertura
-- ---------------------------------------------------------------------------------------------------------------------
alter table public.aplicacao_cbuq
  add column if not exists reaberta_em timestamptz,
  add column if not exists reaberta_por uuid,
  add column if not exists justificativa_reabertura text;

alter table public.aplicacao_cbuq
  add constraint aplicacao_cbuq_reabertura_justificada
  check (reaberta_em is null or length(btrim(coalesce(justificativa_reabertura, ''))) > 0);

-- ---------------------------------------------------------------------------------------------------------------------
-- Papéis: quem gere a aplicação e quem fecha
-- ---------------------------------------------------------------------------------------------------------------------
create function public.pode_gerir_aplicacao(p_obra uuid) returns boolean
    language sql stable security definer
    set search_path to 'public'
    as $$
  select public.pode_conferir_descarga(p_obra)
$$;

create function public.pode_gerir_aplicacao_obra_ids() returns setof uuid
    language sql stable security definer
    set search_path to 'public'
    as $$
  select o.id
    from public.obra o
   where o.tenant_id = (select public.current_tenant_id())
     and (
       (select public.is_tenant_admin())
       or exists (
         select 1 from public.projeto_membership pm
          where pm.projeto_id = o.projeto_id
            and pm.user_id = (select auth.uid())
            and pm.role in ('owner', 'admin', 'gestor')
       )
     )
$$;

create function public.pode_fechar_aplicacao(p_aplicacao uuid) returns boolean
    language sql stable security definer
    set search_path to 'public'
    as $$
  select exists (
    select 1
      from public.aplicacao_cbuq a
     where a.id = p_aplicacao
       and a.tenant_id = (select public.current_tenant_id())
       and (
         public.pode_gerir_aplicacao(a.obra_id)
         or (a.criado_por = (select auth.uid())
             and a.obra_id in (select public.pode_registrar_aplicacao_obra_ids()))
       )
  )
$$;

-- ---------------------------------------------------------------------------------------------------------------------
-- Gatilho: aplicação fechada só muda pelas funções; colunas da reabertura só por `reabrir_aplicacao`
-- ---------------------------------------------------------------------------------------------------------------------
create or replace function public.fn_aplicacao_quantidade_descarga() returns trigger
    language plpgsql security definer
    set search_path to 'public'
    as $$
begin
  if tg_op = 'UPDATE' then
    new.por_descarga := old.por_descarga;  -- aplicação antiga não vira "por descarga" (nem o contrário)
    -- fechar e reabrir só pelas funções (marcam a transação); escrita direta não fecha, não reabre e não corrige fechada.
    if coalesce(current_setting('pavicycle.fechar_aplicacao', true), '') <> 'on' then
      new.fechada_em := old.fechada_em;
      new.fechada_por := old.fechada_por;
      new.reaberta_em := old.reaberta_em;
      new.reaberta_por := old.reaberta_por;
      new.justificativa_reabertura := old.justificativa_reabertura;
      if old.fechada_em is not null
         and (new.area_m2, new.espessura_mm, new.data_aplicacao, new.trecho_id, new.faixas, new.camada_pavimento, new.motivo_aplicacao)
             is distinct from
             (old.area_m2, old.espessura_mm, old.data_aplicacao, old.trecho_id, old.faixas, old.camada_pavimento, old.motivo_aplicacao) then
        raise exception 'Aplicação fechada: o gestor reabre com justificativa antes de corrigir.' using errcode = '23514';
      end if;
    end if;
  elsif coalesce(current_setting('pavicycle.fechar_aplicacao', true), '') <> 'on' then
    new.fechada_em := null;
    new.fechada_por := null;
    new.reaberta_em := null;
    new.reaberta_por := null;
    new.justificativa_reabertura := null;
  end if;
  if new.por_descarga then
    new.quantidade_t := coalesce((
      select sum(s.peso_t)
        from public.descarga_carga d
        join public.saida_carga s on s.id = d.saida_id
       where d.aplicacao_id = new.id and d.status = 'registrada'
         and coalesce(d.conferencia_status, 'aceita') = 'aceita'), 0);
  end if;
  return new;
end $$;

-- ---------------------------------------------------------------------------------------------------------------------
-- Fechar (P6) e reabrir (P5)
-- ---------------------------------------------------------------------------------------------------------------------
create or replace function public.fechar_aplicacao_descarga(p_aplicacao uuid, p_area_m2 numeric) returns void
    language plpgsql security definer
    set search_path to 'public'
    as $$
declare
  v_tenant uuid := public.current_tenant_id();
  v_uid    uuid := auth.uid();
  a        record;
begin
  if v_tenant is null or v_uid is null then
    raise exception 'Sessão não confirmada.' using errcode = '28000';
  end if;
  select ap.id, ap.obra_id, ap.por_descarga, ap.fechada_em, ap.quantidade_t, ap.excluido_em into a
    from public.aplicacao_cbuq ap where ap.id = p_aplicacao and ap.tenant_id = v_tenant for update;
  if not found or not public.pode_fechar_aplicacao(p_aplicacao) then
    raise exception 'Sem permissão para fechar esta aplicação.' using errcode = '42501';
  end if;
  if not a.por_descarga or a.excluido_em is not null then
    raise exception 'Só a aplicação aberta pela descarga se fecha aqui.' using errcode = '23514';
  end if;
  if a.fechada_em is not null then
    raise exception 'A aplicação já está fechada.' using errcode = '23514';
  end if;
  perform public.fn_periodo_assert_aberto(p_aplicacao);
  if p_area_m2 is null or p_area_m2 <= 0 then
    raise exception 'Informe a área (m²) da aplicação.' using errcode = '23514';
  end if;
  if a.quantidade_t <= 0 then
    raise exception 'A aplicação ainda não tem descarga válida.' using errcode = '23514';
  end if;
  perform set_config('pavicycle.fechar_aplicacao', 'on', true);
  update public.aplicacao_cbuq
     set area_m2 = round(p_area_m2, 3), fechada_em = now(), fechada_por = v_uid
   where id = p_aplicacao;
  perform set_config('pavicycle.fechar_aplicacao', '', true);
end $$;

create function public.reabrir_aplicacao(p_aplicacao uuid, p_justificativa text) returns void
    language plpgsql security definer
    set search_path to 'public'
    as $$
declare
  v_tenant uuid := public.current_tenant_id();
  v_uid    uuid := auth.uid();
  a        record;
begin
  if v_tenant is null or v_uid is null then
    raise exception 'Sessão não confirmada.' using errcode = '28000';
  end if;
  select ap.id, ap.obra_id, ap.por_descarga, ap.fechada_em, ap.excluido_em into a
    from public.aplicacao_cbuq ap where ap.id = p_aplicacao and ap.tenant_id = v_tenant for update;
  if not found or not public.pode_gerir_aplicacao(a.obra_id) then
    raise exception 'Sem permissão para reabrir esta aplicação.' using errcode = '42501';
  end if;
  if nullif(btrim(p_justificativa), '') is null then
    raise exception 'A justificativa da reabertura é obrigatória.' using errcode = '23514';
  end if;
  if not a.por_descarga or a.excluido_em is not null then
    raise exception 'Só a aplicação aberta pela descarga se reabre aqui.' using errcode = '23514';
  end if;
  if a.fechada_em is null then
    raise exception 'A aplicação já está aberta.' using errcode = '23514';
  end if;
  perform public.fn_periodo_assert_aberto(p_aplicacao);
  perform set_config('pavicycle.fechar_aplicacao', 'on', true);
  update public.aplicacao_cbuq
     set fechada_em = null, fechada_por = null,
         reaberta_em = now(), reaberta_por = v_uid, justificativa_reabertura = btrim(p_justificativa)
   where id = p_aplicacao;
  perform set_config('pavicycle.fechar_aplicacao', '', true);
end $$;

-- ---------------------------------------------------------------------------------------------------------------------
-- Cadastro manual: trava no banco e pendência para o gestor
-- ---------------------------------------------------------------------------------------------------------------------
create table public.aplicacao_pendente (
  id uuid primary key,  -- o identificador do envio é o da aplicação (envio único, 0199)
  tenant_id uuid not null references public.tenant(id) on delete cascade,
  obra_id uuid not null references public.obra(id) on delete cascade,
  payload jsonb not null,
  criado_por uuid not null,
  criado_em timestamptz not null default now(),
  status text not null default 'pendente',
  resolvida_por uuid,
  resolvida_em timestamptz,
  justificativa text,
  constraint aplicacao_pendente_status_check check (status in ('pendente', 'aceita', 'descartada')),
  constraint aplicacao_pendente_resolvida_ck check (
    status = 'pendente'
    or (resolvida_por is not null and resolvida_em is not null and length(btrim(coalesce(justificativa, ''))) > 0))
);

create index ix_aplicacao_pendente_obra on public.aplicacao_pendente (obra_id, status);

alter table public.aplicacao_pendente enable row level security;
revoke all on public.aplicacao_pendente from anon, authenticated;
grant select, insert on public.aplicacao_pendente to authenticated;

create policy aplicacao_pendente_select on public.aplicacao_pendente for select to authenticated
  using (
    tenant_id = (select public.current_tenant_id())
    and (criado_por = (select auth.uid()) or obra_id in (select public.pode_gerir_aplicacao_obra_ids()))
  );
create policy aplicacao_pendente_insert on public.aplicacao_pendente for insert to authenticated
  with check (
    tenant_id = (select public.current_tenant_id())
    and criado_por = (select auth.uid())
    and status = 'pendente'
    and obra_id in (select public.pode_registrar_aplicacao_obra_ids())
  );
create policy leitor_sem_escrita_ins on public.aplicacao_pendente as restrictive for insert to authenticated
  with check (obra_id in (select public.pode_registrar_aplicacao_obra_ids()));
create policy leitor_sem_escrita_upd on public.aplicacao_pendente as restrictive for update to authenticated
  using (false) with check (false);
create policy leitor_sem_escrita_del on public.aplicacao_pendente as restrictive for delete to authenticated
  using (false);

create trigger trg_audit_aplicacao_pendente after insert or update or delete on public.aplicacao_pendente
  for each row execute function public.fn_auditoria();

alter policy leitor_sem_escrita_ins on public.aplicacao_cbuq
  with check (obra_id in (select public.pode_gerir_aplicacao_obra_ids()));

-- `trecho` volta à lista de antes da 0187: o trecho só nasce junto da aplicação, que agora é do gestor.
alter policy leitor_sem_escrita_ins on public.trecho
  with check (
    ((obra_id is null) and (select public.pode_escrever_tenant()))
    or (obra_id in (select public.pode_escrever_obra_ids()))
  );

create or replace function public.fn_sync_aplicacao_cbuq(p_payload jsonb) returns jsonb
    language plpgsql
    set search_path to 'public'
    as $$
declare
  v_tenant       uuid  := public.current_tenant_id();
  v_user         uuid  := auth.uid();
  v_obra         uuid  := (p_payload->>'obra_id')::uuid;
  v_trecho       jsonb := p_payload->'trecho';
  v_aplic        jsonb := p_payload->'aplicacao';
  v_aplicacao_id uuid  := (v_aplic->>'id')::uuid;
  v_trecho_id    uuid  := (v_trecho->>'id')::uuid;
  v_rows         int;
  v_obra_antiga  uuid;
begin
  select a.obra_id into v_obra_antiga from public.aplicacao_cbuq a where a.id = v_aplicacao_id;
  if found then
    if v_obra_antiga is distinct from v_obra then
      raise exception 'conflito de identificador: a aplicacao nao foi gravada'
        using errcode = '23505';
    end if;
    return jsonb_build_object('inserted', false, 'aplicacaoId', v_aplicacao_id);
  end if;

  -- Quem registra mas não gere (apontador, fiscal, operador): o cadastro vira pendência para o gestor decidir.
  if v_obra in (select public.pode_registrar_aplicacao_obra_ids()) and not public.pode_gerir_aplicacao(v_obra) then
    insert into public.aplicacao_pendente (id, tenant_id, obra_id, payload, criado_por)
    values (v_aplicacao_id, v_tenant, v_obra, p_payload, v_user)
    on conflict (id) do nothing;
    get diagnostics v_rows = row_count;
    if v_rows = 0 and not exists (select 1 from public.aplicacao_pendente p where p.id = v_aplicacao_id) then
      raise exception 'conflito de identificador: a aplicacao nao foi gravada' using errcode = '23505';
    end if;
    return jsonb_build_object('inserted', false, 'aplicacaoId', v_aplicacao_id, 'pendente', true);
  end if;

  insert into public.trecho (
    id, tenant_id, obra_id,
    rodovia, km_inicial, km_final, sentido, pista, faixa,
    latitude, longitude, geom, criado_por
  ) values (
    v_trecho_id, v_tenant, v_obra,
    v_trecho->>'rodovia',
    (v_trecho->>'km_inicial')::numeric,
    (v_trecho->>'km_final')::numeric,
    v_trecho->>'sentido',
    v_trecho->>'pista',
    v_trecho->>'faixa',
    (v_trecho->>'latitude')::numeric,
    (v_trecho->>'longitude')::numeric,
    st_setsrid(st_makepoint(
      (v_trecho->>'longitude')::numeric,
      (v_trecho->>'latitude')::numeric
    ), 4326),
    v_user
  )
  on conflict (id) do nothing;

  insert into public.aplicacao_cbuq (
    id, tenant_id, obra_id, trecho_id,
    lote_id, usina_id,
    data_aplicacao, motivo_aplicacao,
    espessura_mm, area_m2, quantidade_t, temperatura_c, observacao, criado_por,
    periodo_medicao_id
  ) values (
    v_aplicacao_id, v_tenant, v_obra, v_trecho_id,
    nullif(v_aplic->>'lote_id','')::uuid,
    nullif(v_aplic->>'usina_id','')::uuid,
    (v_aplic->>'data_aplicacao')::date,
    v_aplic->>'motivo_aplicacao',
    (v_aplic->>'espessura_mm')::numeric,
    (v_aplic->>'area_m2')::numeric,
    (v_aplic->>'quantidade_t')::numeric,
    nullif(v_aplic->>'temperatura_c','')::numeric,
    nullif(v_aplic->>'observacao',''),
    v_user,
    nullif(v_aplic->>'periodo_medicao_id','')::uuid
  )
  on conflict (id) do nothing;

  get diagnostics v_rows = row_count;
  if v_rows = 0 then
    raise exception 'conflito de identificador: a aplicacao nao foi gravada'
      using errcode = '23505';
  end if;

  return jsonb_build_object('inserted', true, 'aplicacaoId', v_aplicacao_id);
end $$;

create function public.resolver_aplicacao_pendente(p_id uuid, p_decisao text, p_justificativa text) returns void
    language plpgsql security definer
    set search_path to 'public'
    as $$
declare
  v_tenant uuid := public.current_tenant_id();
  v_uid    uuid := auth.uid();
  p        record;
  v_trecho jsonb;
  v_aplic  jsonb;
  v_rows   int;
begin
  if v_tenant is null or v_uid is null then
    raise exception 'Sessão não confirmada.' using errcode = '28000';
  end if;
  select pe.id, pe.obra_id, pe.payload, pe.status, pe.criado_por into p
    from public.aplicacao_pendente pe where pe.id = p_id and pe.tenant_id = v_tenant for update;
  if not found or not public.pode_gerir_aplicacao(p.obra_id) then
    raise exception 'Sem permissão para decidir este cadastro.' using errcode = '42501';
  end if;
  if p_decisao is null or p_decisao not in ('aceitar', 'descartar') then
    raise exception 'Decisão inválida: aceitar ou descartar.' using errcode = '23514';
  end if;
  if nullif(btrim(p_justificativa), '') is null then
    raise exception 'A justificativa é obrigatória.' using errcode = '23514';
  end if;
  if p.status <> 'pendente' then
    raise exception 'Este cadastro já foi decidido.' using errcode = '23514';
  end if;
  if p_decisao = 'aceitar' then
    v_trecho := p.payload->'trecho';
    v_aplic := p.payload->'aplicacao';
    insert into public.trecho (
      id, tenant_id, obra_id, rodovia, km_inicial, km_final, sentido, pista, faixa, latitude, longitude, geom, criado_por
    ) values (
      (v_trecho->>'id')::uuid, v_tenant, p.obra_id,
      v_trecho->>'rodovia', (v_trecho->>'km_inicial')::numeric, (v_trecho->>'km_final')::numeric,
      v_trecho->>'sentido', v_trecho->>'pista', v_trecho->>'faixa',
      (v_trecho->>'latitude')::numeric, (v_trecho->>'longitude')::numeric,
      st_setsrid(st_makepoint((v_trecho->>'longitude')::numeric, (v_trecho->>'latitude')::numeric), 4326),
      p.criado_por
    )
    on conflict (id) do nothing;
    insert into public.aplicacao_cbuq (
      id, tenant_id, obra_id, trecho_id, lote_id, usina_id, data_aplicacao, motivo_aplicacao,
      espessura_mm, area_m2, quantidade_t, temperatura_c, observacao, criado_por, periodo_medicao_id
    ) values (
      p.id, v_tenant, p.obra_id, (v_trecho->>'id')::uuid,
      nullif(v_aplic->>'lote_id', '')::uuid, nullif(v_aplic->>'usina_id', '')::uuid,
      (v_aplic->>'data_aplicacao')::date, v_aplic->>'motivo_aplicacao',
      (v_aplic->>'espessura_mm')::numeric, (v_aplic->>'area_m2')::numeric, (v_aplic->>'quantidade_t')::numeric,
      nullif(v_aplic->>'temperatura_c', '')::numeric, nullif(v_aplic->>'observacao', ''), p.criado_por,
      nullif(v_aplic->>'periodo_medicao_id', '')::uuid
    )
    on conflict (id) do nothing;
    get diagnostics v_rows = row_count;
    if v_rows = 0 then
      raise exception 'conflito de identificador: a aplicacao nao foi gravada' using errcode = '23505';
    end if;
    -- o dono do banco pula o gatilho do período de medição: confere aqui (PM001)
    perform public.fn_periodo_assert_aberto(p.id);
  end if;
  update public.aplicacao_pendente
     set status = case p_decisao when 'aceitar' then 'aceita' else 'descartada' end,
         resolvida_por = v_uid, resolvida_em = now(), justificativa = btrim(p_justificativa)
   where id = p.id;
end $$;

-- ---------------------------------------------------------------------------------------------------------------------
-- Permissões: só `authenticated` executa; visitante não
-- ---------------------------------------------------------------------------------------------------------------------
revoke all on function public.pode_gerir_aplicacao(uuid) from public, anon;
revoke all on function public.pode_gerir_aplicacao_obra_ids() from public, anon;
revoke all on function public.pode_fechar_aplicacao(uuid) from public, anon;
revoke all on function public.reabrir_aplicacao(uuid, text) from public, anon;
revoke all on function public.resolver_aplicacao_pendente(uuid, text, text) from public, anon;
grant execute on function public.pode_gerir_aplicacao(uuid) to authenticated;
grant execute on function public.pode_gerir_aplicacao_obra_ids() to authenticated;
grant execute on function public.pode_fechar_aplicacao(uuid) to authenticated;
grant execute on function public.reabrir_aplicacao(uuid, text) to authenticated;
grant execute on function public.resolver_aplicacao_pendente(uuid, text, text) to authenticated;
