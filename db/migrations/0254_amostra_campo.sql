-- 0254 — amostra que viaja: registro na coleta, envio, chegada no laboratório e trava na validação da ficha.
--
-- Decisão do dono: campo, usina e laboratório registram a amostra; um código serve a vários ensaios; a ficha aberta daqui em diante só é
-- validada com amostra recebida; amostra que não chega em ordem pede foto e decisão do gestor (ensaiar assim mesmo ou pedir nova amostra).
--
-- O que muda:
--   1. `amostra_campo`: uma linha por amostra, código `AM-000001` por cliente. Não confundir com `amostra` (0001), que é da jazida.
--   2. `amostra_envio`: a guia (`GA-0001` por concessão). A amostra está em um envio de cada vez (`amostra_campo.envio_id`); a guia guarda os
--      códigos que levou, para continuar legível depois de cancelada.
--   3. `amostra_recebimento`: só acrescenta; vale o maior `numero`. A decisão do gestor fica na linha a que se refere: o laboratório corrigiu a
--      chegada? O registro que vale é outro, e a amostra volta a esperar decisão.
--   4. `ficha_en_saio.amostra_campo_id` e `exige_amostra`. A ficha que já existe fica com `exige_amostra = false`; quem liga é o gatilho, na abertura.
--      Exigem: os ensaios de `fn_amostra_material_da_ficha`, menos a umidade (FE36), que aceita amostra mas não exige.
--
-- "Registro tardio" não é coluna: é a amostra registrada depois da abertura da ficha (`criado_em` das duas), e por isso não se esquece nem se esconde.
-- Toda gravação passa pelas funções abaixo. SQLSTATE das recusas, como na 0245: P0002 não encontrado · 42501 sem papel · 23503 laboratório
-- · 23505 repetido · 23514 o resto.
-- Limite conhecido: o arquivo da foto é enviado pelo aplicativo antes do registro; aqui se confere só o caminho.
-- Desfazer: apagar o gatilho e as colunas da ficha, as funções, a visão e as três tabelas; voltar `laboratorio_leitura_excecoes()` ao texto da 0246.
-- Teste: C1581 em diante de db/tests/rls_isolation_test.sql.

set local lock_timeout = '5s';

-- ---------------------------------------------------------------------------
-- 1. Tabelas
-- ---------------------------------------------------------------------------

create table public.amostra_envio (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenant(id) on delete cascade,
  projeto_id uuid not null references public.projeto(id) on delete cascade,
  codigo text not null,
  laboratorio_id uuid not null references public.laboratorio(id),
  data_envio date not null,
  transportado_por text not null,
  observacao text,
  amostras text[] not null,
  criado_por uuid references public.app_user(id) on delete set null,
  criado_em timestamptz not null default now(),
  cancelado_em timestamptz,
  cancelado_por uuid references public.app_user(id) on delete set null,
  cancelamento_motivo text,
  constraint amostra_envio_codigo_uq unique (projeto_id, codigo),
  constraint amostra_envio_transporte_check check (btrim(transportado_por) <> '' and char_length(transportado_por) <= 120),
  constraint amostra_envio_observacao_check check (char_length(observacao) <= 500),
  constraint amostra_envio_cancelamento_check check (
    (cancelado_em is null and cancelado_por is null and cancelamento_motivo is null)
    or (cancelado_em is not null and btrim(cancelamento_motivo) <> '' and char_length(cancelamento_motivo) <= 500))
);
create index ix_amostra_envio_tenant on public.amostra_envio (tenant_id);
create index ix_amostra_envio_laboratorio on public.amostra_envio (laboratorio_id);

create table public.amostra_campo (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenant(id) on delete cascade,
  projeto_id uuid not null references public.projeto(id) on delete cascade,
  obra_id uuid not null references public.obra(id) on delete cascade,
  codigo text not null,
  material text not null,
  origem text not null,
  local text not null,
  massa_kg numeric not null,
  colhida_em timestamptz not null,
  laboratorio_id uuid not null references public.laboratorio(id),
  ensaios text[] not null,
  envio_id uuid references public.amostra_envio(id) on delete set null,
  registrada_pelo_laboratorio boolean not null default false,
  criado_por uuid references public.app_user(id) on delete set null,
  criado_em timestamptz not null default now(),
  cancelada_em timestamptz,
  cancelada_por uuid references public.app_user(id) on delete set null,
  cancelamento_motivo text,
  constraint amostra_campo_codigo_uq unique (tenant_id, codigo),
  constraint amostra_campo_origem_check check (case material
    when 'mistura' then origem in ('usina_caminhao', 'pista', 'outro')
    when 'ligante' then origem in ('usina_carreta', 'usina_tanque', 'outro')
    when 'solo_agregado' then origem in ('pista', 'pilha', 'jazida', 'outro')
    else false end),
  constraint amostra_campo_local_check check (btrim(local) <> '' and char_length(local) <= 120),
  constraint amostra_campo_massa_check check (massa_kg > 0 and massa_kg <= 1000),
  constraint amostra_campo_ensaios_check check (cardinality(ensaios) between 1 and 10),
  constraint amostra_campo_cancelamento_check check (
    (cancelada_em is null and cancelada_por is null and cancelamento_motivo is null)
    or (cancelada_em is not null and btrim(cancelamento_motivo) <> '' and char_length(cancelamento_motivo) <= 500))
);
create index ix_amostra_campo_projeto on public.amostra_campo (projeto_id, colhida_em desc);
create index ix_amostra_campo_obra on public.amostra_campo (obra_id);
create index ix_amostra_campo_laboratorio on public.amostra_campo (laboratorio_id);
create index ix_amostra_campo_envio on public.amostra_campo (envio_id) where envio_id is not null;

create table public.amostra_recebimento (
  id uuid primary key default gen_random_uuid(),
  numero bigint generated always as identity,
  tenant_id uuid not null references public.tenant(id) on delete cascade,
  projeto_id uuid not null references public.projeto(id) on delete cascade,
  amostra_id uuid not null references public.amostra_campo(id) on delete cascade,
  situacao text not null,
  situacao_outra text,
  por_qr boolean not null default false,
  observacao text,
  foto_key text,
  motivo_correcao text,
  registrado_por uuid references public.app_user(id) on delete set null,
  registrado_em timestamptz not null default now(),
  decisao text,
  decisao_motivo text,
  decidido_por uuid references public.app_user(id) on delete set null,
  decidido_em timestamptz,
  constraint amostra_recebimento_situacao_check check (situacao in ('em_ordem', 'embalagem_aberta', 'quantidade_insuficiente', 'contaminada', 'outra')),
  constraint amostra_recebimento_outra_check check (
    (situacao = 'outra') = (situacao_outra is not null) and btrim(situacao_outra) <> '' and char_length(situacao_outra) <= 120),
  constraint amostra_recebimento_foto_check check (situacao = 'em_ordem' or foto_key is not null),
  constraint amostra_recebimento_observacao_check check (char_length(observacao) <= 500),
  constraint amostra_recebimento_motivo_check check (btrim(motivo_correcao) <> '' and char_length(motivo_correcao) <= 500),
  constraint amostra_recebimento_decisao_check check (
    (decisao is null and decisao_motivo is null and decidido_em is null)
    or (decisao in ('ensaiar', 'nova_amostra') and situacao <> 'em_ordem' and decidido_em is not null
        and decisao_motivo is not null and btrim(decisao_motivo) <> '' and char_length(decisao_motivo) <= 500))
);
create index ix_amostra_recebimento_amostra on public.amostra_recebimento (amostra_id, numero desc);
create index ix_amostra_recebimento_projeto on public.amostra_recebimento (projeto_id);
create index ix_amostra_recebimento_tenant on public.amostra_recebimento (tenant_id);

comment on table public.amostra_campo is 'Amostra colhida no campo, na usina ou registrada na chegada ao laboratório. Só as funções amostra_* gravam. 0254.';
comment on table public.amostra_envio is 'Guia de envio de amostras ao laboratório. 0254.';
comment on table public.amostra_recebimento is 'Chegada da amostra no laboratório e decisão do gestor sobre a que não veio em ordem. Só acrescenta; vale o maior numero. 0254.';

create function public.fn_amostra_recebimento_guarda() returns trigger
    language plpgsql security definer
    set search_path to ''
    as $$
declare
  v_decisao text[] := array['decisao', 'decisao_motivo', 'decidido_por', 'decidido_em'];
begin
  if pg_trigger_depth() >= 2 then
    return coalesce(new, old);
  end if;
  if tg_op = 'UPDATE' and new.decisao is not null and (to_jsonb(new) - v_decisao) = (to_jsonb(old) - v_decisao) then
    return new;
  end if;
  raise exception 'O registro de chegada não se altera nem se apaga: corrija com um registro novo.' using errcode = '23514';
end $$;
revoke all on function public.fn_amostra_recebimento_guarda() from public, anon, authenticated;
create trigger trg_amostra_recebimento_guarda before update or delete on public.amostra_recebimento
    for each row execute function public.fn_amostra_recebimento_guarda();

create trigger trg_audit_amostra_envio after insert or delete or update on public.amostra_envio for each row execute function public.fn_auditoria();
create trigger trg_audit_amostra_campo after insert or delete or update on public.amostra_campo for each row execute function public.fn_auditoria();
create trigger trg_audit_amostra_recebimento after insert or delete or update on public.amostra_recebimento for each row execute function public.fn_auditoria();

-- ---------------------------------------------------------------------------
-- 2. Quem vê e quem registra
-- ---------------------------------------------------------------------------

-- Amostras destinadas ao laboratório da pessoa.
create function public.laboratorio_amostra_ids() returns setof uuid
    language sql stable security definer
    set search_path to ''
    as $$
  select a.id
    from public.amostra_campo a
    join public.projeto_membership m on m.projeto_id = a.projeto_id and m.laboratorio_id = a.laboratorio_id
   where m.user_id = (select auth.uid()) and m.role::text = 'laboratorio' and a.tenant_id = (select public.current_tenant_id())
$$;
create function public.laboratorio_amostra_envio_ids() returns setof uuid
    language sql stable security definer
    set search_path to ''
    as $$
  select e.id
    from public.amostra_envio e
    join public.projeto_membership m on m.projeto_id = e.projeto_id and m.laboratorio_id = e.laboratorio_id
   where m.user_id = (select auth.uid()) and m.role::text = 'laboratorio' and e.tenant_id = (select public.current_tenant_id())
$$;
-- O laboratório a que a pessoa está ligada na concessão; nulo para os outros papéis.
create function public.laboratorio_do_usuario(p_projeto uuid) returns uuid
    language sql stable security definer
    set search_path to ''
    as $$
  select m.laboratorio_id
    from public.projeto_membership m
    join public.projeto p on p.id = m.projeto_id and p.tenant_id = (select public.current_tenant_id())
   where m.projeto_id = p_projeto and m.user_id = (select auth.uid()) and m.role::text = 'laboratorio'
$$;
-- Registrar amostra: quem escreve na obra, o apontador, o fiscal da usina e o laboratório. Espelha `podeRegistrarAmostra` (app/lib/auth.ts).
create function public.pode_registrar_amostra(p_obra uuid) returns boolean
    language sql stable security definer
    set search_path to ''
    as $$
  select public.pode_escrever_obra(p_obra) or public.pode_apontar(p_obra) or public.pode_fiscalizar_usina(p_obra)
      or p_obra in (select public.laboratorio_obra_ids())
$$;
revoke all on function public.laboratorio_amostra_ids(), public.laboratorio_amostra_envio_ids(), public.laboratorio_do_usuario(uuid),
  public.pode_registrar_amostra(uuid) from public, anon;
grant execute on function public.laboratorio_amostra_ids(), public.laboratorio_amostra_envio_ids(), public.laboratorio_do_usuario(uuid),
  public.pode_registrar_amostra(uuid) to authenticated;

alter table public.amostra_envio enable row level security;
alter table public.amostra_campo enable row level security;
alter table public.amostra_recebimento enable row level security;
revoke all on table public.amostra_envio, public.amostra_campo, public.amostra_recebimento from public, anon, authenticated;
grant select on table public.amostra_envio, public.amostra_campo, public.amostra_recebimento to authenticated;
grant all on table public.amostra_envio, public.amostra_campo, public.amostra_recebimento to service_role;

create policy amostra_envio_select on public.amostra_envio for select to authenticated
  using ((tenant_id = (select public.current_tenant_id()) and projeto_id in (select public.user_project_ids()))
         or id in (select public.laboratorio_amostra_envio_ids()));
create policy amostra_campo_select on public.amostra_campo for select to authenticated
  using ((tenant_id = (select public.current_tenant_id()) and projeto_id in (select public.user_project_ids()))
         or id in (select public.laboratorio_amostra_ids()));
create policy amostra_recebimento_select on public.amostra_recebimento for select to authenticated
  using ((tenant_id = (select public.current_tenant_id()) and projeto_id in (select public.user_project_ids()))
         or amostra_id in (select public.laboratorio_amostra_ids()));

do $$
declare t text;
begin
  foreach t in array array['amostra_envio', 'amostra_campo', 'amostra_recebimento'] loop
    execute format('create policy leitor_sem_escrita_ins on public.%I as restrictive for insert to authenticated
      with check (projeto_id in (select public.pode_escrever_projeto_ids()))', t);
    execute format('create policy leitor_sem_escrita_upd on public.%I as restrictive for update to authenticated
      using (projeto_id in (select public.pode_escrever_projeto_ids())) with check (projeto_id in (select public.pode_escrever_projeto_ids()))', t);
    execute format('create policy leitor_sem_escrita_del on public.%I as restrictive for delete to authenticated
      using (projeto_id in (select public.pode_escrever_projeto_ids()))', t);
  end loop;
end $$;

create or replace function public.laboratorio_leitura_excecoes() returns text[]
    language sql immutable
    as $$
  select array[
    'testemunho_remessa', 'testemunho_remessa_item', 'testemunho_recebimento', 'testemunho_evento', 'ficha_en_saio',
    'amostra_envio', 'amostra_campo', 'amostra_recebimento',
    'tenant', 'aceite_termos', 'tenant_politica_privacidade',
    'ligante', 'limite_campo_regra', 'material_petreo_padrao', 'spatial_ref_sys'
  ]::text[]
$$;

-- A amostra com a chegada que vale e a situação que as telas mostram.
create view public.vw_amostra_situacao with (security_invoker = true) as
select a.id, a.tenant_id, a.projeto_id, a.obra_id, a.codigo, a.material, a.origem, a.local, a.massa_kg, a.colhida_em, a.laboratorio_id, a.ensaios,
       a.registrada_pelo_laboratorio, a.criado_por, a.criado_em, a.cancelada_em, a.cancelamento_motivo,
       a.envio_id, e.codigo as envio_codigo,
       r.id as recebimento_id, r.situacao as chegada, r.situacao_outra as chegada_outra, r.registrado_em as recebida_em, r.decisao, r.decisao_motivo,
       case when a.cancelada_em is not null then 'cancelada'
            when r.id is null then case when a.envio_id is null then 'registrada' else 'enviada' end
            when r.situacao = 'em_ordem' or r.decisao = 'ensaiar' then 'recebida'
            when r.decisao = 'nova_amostra' then 'nova_amostra'
            else 'aguarda_decisao' end as situacao
  from public.amostra_campo a
  left join public.amostra_envio e on e.id = a.envio_id
  left join lateral (select t.* from public.amostra_recebimento t where t.amostra_id = a.id order by t.numero desc limit 1) r on true;
revoke all on public.vw_amostra_situacao from public, anon, authenticated;
grant select on public.vw_amostra_situacao to authenticated, service_role;

-- ---------------------------------------------------------------------------
-- 3. Ficha
-- ---------------------------------------------------------------------------

-- Material da amostra que serve ao ensaio; nulo = o ensaio não usa amostra colhida (medida na pista, testemunho, corpo de prova de concreto).
-- Espelha `MATERIAL_DA_FICHA` (app/lib/domain/amostra/amostra.ts).
create function public.fn_amostra_material_da_ficha(p_fe text) returns text
    language sql immutable
    set search_path to ''
    as $$
  select case when p_fe in ('FE19', 'FE20', 'FE34') then 'mistura'
              when p_fe in ('FE14', 'FE15', 'FE17') then 'ligante'
              when p_fe in ('FE02', 'FE06', 'FE09', 'FE12', 'FE36') then 'solo_agregado' end
$$;
revoke all on function public.fn_amostra_material_da_ficha(text) from public, anon;
grant execute on function public.fn_amostra_material_da_ficha(text) to authenticated;

alter table public.ficha_en_saio
  add column amostra_campo_id uuid references public.amostra_campo(id),
  add column exige_amostra boolean not null default false;
create index ix_ficha_en_saio_amostra_campo on public.ficha_en_saio (amostra_campo_id) where amostra_campo_id is not null;
comment on column public.ficha_en_saio.exige_amostra is 'A ficha só é validada com amostra recebida. Quem liga é o gatilho, na abertura; ficha anterior à 0254 fica falso.';

-- SECURITY INVOKER de propósito: `fn_chamador_privilegiado` precisa saber quem chama, e a amostra é procurada com a visão de quem liga.
create function public.fn_ficha_amostra() returns trigger
    language plpgsql
    set search_path to 'public'
    as $$
declare
  v_material text := public.fn_amostra_material_da_ficha(new.fe_code);
  v_livre boolean := public.fn_chamador_privilegiado(tg_relid);
  a record;
begin
  if tg_op = 'INSERT' or new.fe_code is distinct from old.fe_code then
    new.exige_amostra := v_material is not null and new.fe_code <> 'FE36';
  elsif not v_livre then
    new.exige_amostra := old.exige_amostra;
  end if;

  if new.amostra_campo_id is not null then
    select * into a from public.vw_amostra_situacao v where v.id = new.amostra_campo_id;
  end if;

  if tg_op = 'INSERT' or new.amostra_campo_id is distinct from old.amostra_campo_id or new.fe_code is distinct from old.fe_code
     or new.obra_id is distinct from old.obra_id then
    if not v_livre and (tg_op = 'INSERT' and new.amostra_campo_id is not null or tg_op = 'UPDATE' and new.amostra_campo_id is distinct from old.amostra_campo_id)
       and new.obra_id not in (select public.pode_escrever_obra_ids()) and new.criado_por is distinct from (select auth.uid()) then
      raise exception 'O laboratório escolhe a amostra só na ficha que ele abriu.' using errcode = '42501';
    end if;
    if new.amostra_campo_id is not null then
      if a.id is null or a.tenant_id is distinct from new.tenant_id or a.obra_id is distinct from new.obra_id then
        raise exception 'Amostra não encontrada nesta obra.' using errcode = 'P0002';
      end if;
      if a.cancelada_em is not null then
        raise exception 'Esta amostra foi cancelada.' using errcode = '23514';
      end if;
      if v_material is distinct from a.material then
        raise exception 'O material desta amostra não serve para este ensaio.' using errcode = '23514';
      end if;
    end if;
  end if;

  if new.status = 'validado' and new.exige_amostra
     and (tg_op = 'UPDATE' and old.status is distinct from 'validado' or tg_op = 'INSERT' and not v_livre) then
    if not v_livre and new.obra_id not in (select public.pode_escrever_obra_ids()) then
      raise exception 'Seu papel não valida a ficha.' using errcode = '42501';
    end if;
    if new.amostra_campo_id is null then
      raise exception 'Ligue a ficha à amostra ensaiada antes de validar.' using errcode = '23514';
    end if;
    if a.situacao is distinct from 'recebida' then
      raise exception 'A amostra % ainda não está liberada: registre a chegada ou espere a decisão do gestor.', a.codigo using errcode = '23514';
    end if;
  end if;
  return new;
end $$;
revoke all on function public.fn_ficha_amostra() from public, anon, authenticated;
create trigger trg_ficha_amostra before insert or update of amostra_campo_id, exige_amostra, fe_code, obra_id, status on public.ficha_en_saio
    for each row execute function public.fn_ficha_amostra();

-- ---------------------------------------------------------------------------
-- 4. Registrar, corrigir e cancelar a amostra
-- ---------------------------------------------------------------------------

-- Confere o que veio da tela. Interna.
create function public.fn_amostra_confere(p_tenant uuid, p jsonb) returns void
    language plpgsql stable security definer
    set search_path to ''
    as $$
declare
  v_material text := p ->> 'material';
  v_origem text := p ->> 'origem';
  v_local text := btrim(p ->> 'local');
  v_massa numeric := (p ->> 'massa_kg')::numeric;
  v_colhida timestamptz := (p ->> 'colhida_em')::timestamptz;
begin
  if not coalesce(case v_material
       when 'mistura' then v_origem in ('usina_caminhao', 'pista', 'outro')
       when 'ligante' then v_origem in ('usina_carreta', 'usina_tanque', 'outro')
       when 'solo_agregado' then v_origem in ('pista', 'pilha', 'jazida', 'outro') end, false) then
    raise exception 'Escolha o material e onde a amostra foi colhida.' using errcode = '23514';
  end if;
  if coalesce(v_local, '') = '' or char_length(v_local) > 120 then
    raise exception 'Informe o caminhão, o km ou a pilha (até 120 caracteres).' using errcode = '23514';
  end if;
  if v_massa is null or v_massa <= 0 or v_massa > 1000 then
    raise exception 'Informe a quantidade em kg, maior que zero e até 1.000.' using errcode = '23514';
  end if;
  if v_colhida is null or v_colhida > now() + interval '5 minutes' then
    raise exception 'A data da coleta não pode ser futura.' using errcode = '23514';
  end if;
  if jsonb_typeof(p -> 'ensaios') is distinct from 'array' or jsonb_array_length(p -> 'ensaios') not between 1 and 10
     or exists (select 1 from jsonb_array_elements_text(p -> 'ensaios') x where public.fn_amostra_material_da_ficha(x) is distinct from v_material) then
    raise exception 'Escolha ao menos um ensaio, todos do material da amostra.' using errcode = '23514';
  end if;
  if not exists (select 1 from public.laboratorio l
                  where l.id = (p ->> 'laboratorio_id')::uuid and l.tenant_id = p_tenant and l.ativo and l.excluido_em is null) then
    raise exception 'Escolha um laboratório ativo do cadastro.' using errcode = '23503';
  end if;
end $$;
revoke all on function public.fn_amostra_confere(uuid, jsonb) from public, anon, authenticated;

-- `p`: {material, origem, local, massa_kg, colhida_em, laboratorio_id, ensaios: ["FE20", ...]}. O laboratório registra sempre para ele mesmo.
create function public.amostra_registrar(p_obra uuid, p jsonb) returns uuid
    language plpgsql security definer
    set search_path to ''
    as $$
declare
  v_tenant uuid := (select public.current_tenant_id());
  v_projeto uuid;
  v_lab_dele uuid;
  v_do_lab boolean;
  v_numero integer;
  v_id uuid;
begin
  select o.projeto_id into v_projeto from public.obra o where o.id = p_obra and o.tenant_id = v_tenant and o.excluido_em is null;
  if v_projeto is null or (v_projeto not in (select public.user_project_ids()) and p_obra not in (select public.laboratorio_obra_ids())) then
    raise exception 'Obra não encontrada.' using errcode = 'P0002';
  end if;
  if not coalesce(public.pode_registrar_amostra(p_obra), false) then
    raise exception 'Seu papel nesta concessão só consulta.' using errcode = '42501';
  end if;
  v_do_lab := v_projeto not in (select public.user_project_ids());
  if v_do_lab then
    v_lab_dele := public.laboratorio_do_usuario(v_projeto);
    if v_lab_dele is null then
      raise exception 'Seu usuário ainda não está ligado a um laboratório nesta concessão.' using errcode = '42501';
    end if;
    p := p || jsonb_build_object('laboratorio_id', v_lab_dele);
  end if;
  perform public.fn_amostra_confere(v_tenant, p);
  -- Um registro por vez no cliente: o código sai daqui, sem repetir.
  perform pg_advisory_xact_lock(hashtextextended('amostra_campo:' || v_tenant, 0));
  select coalesce(max(substring(a.codigo from '^AM-([0-9]{1,9})$')::integer), 0) + 1 into v_numero from public.amostra_campo a where a.tenant_id = v_tenant;
  insert into public.amostra_campo (tenant_id, projeto_id, obra_id, codigo, material, origem, local, massa_kg, colhida_em, laboratorio_id, ensaios,
                                    registrada_pelo_laboratorio, criado_por)
  values (v_tenant, v_projeto, p_obra, 'AM-' || lpad(v_numero::text, greatest(6, length(v_numero::text)), '0'), p ->> 'material', p ->> 'origem',
          btrim(p ->> 'local'), (p ->> 'massa_kg')::numeric, (p ->> 'colhida_em')::timestamptz, (p ->> 'laboratorio_id')::uuid,
          (select array_agg(distinct x order by x) from jsonb_array_elements_text(p -> 'ensaios') x), v_do_lab, auth.uid())
  returning id into v_id;
  return v_id;
end $$;
revoke all on function public.amostra_registrar(uuid, jsonb) from public, anon;
grant execute on function public.amostra_registrar(uuid, jsonb) to authenticated;

-- Acha a amostra que a pessoa enxerga e trava a linha. Interna.
create function public.fn_amostra_abre(p_amostra uuid) returns public.amostra_campo
    language plpgsql security definer
    set search_path to ''
    as $$
declare
  a public.amostra_campo;
begin
  select * into a from public.amostra_campo where id = p_amostra for update;
  if not found or a.tenant_id is distinct from (select public.current_tenant_id())
     or (a.projeto_id not in (select public.user_project_ids()) and a.id not in (select public.laboratorio_amostra_ids())) then
    raise exception 'Amostra não encontrada.' using errcode = 'P0002';
  end if;
  return a;
end $$;
revoke all on function public.fn_amostra_abre(uuid) from public, anon, authenticated;

-- Só antes de sair: depois do envio ou da chegada, o papel e a etiqueta já circulam.
create function public.amostra_corrigir(p_amostra uuid, p jsonb) returns void
    language plpgsql security definer
    set search_path to ''
    as $$
declare
  a public.amostra_campo := public.fn_amostra_abre(p_amostra);
begin
  if not coalesce(public.pode_escrever_obra(a.obra_id) or (a.criado_por = auth.uid() and public.pode_registrar_amostra(a.obra_id)), false) then
    raise exception 'Só quem registrou ou o escritório corrige a amostra.' using errcode = '42501';
  end if;
  if a.cancelada_em is not null then
    raise exception 'Esta amostra foi cancelada.' using errcode = '23514';
  end if;
  if a.envio_id is not null or exists (select 1 from public.amostra_recebimento r where r.amostra_id = a.id)
     or exists (select 1 from public.ficha_en_saio f where f.amostra_campo_id = a.id) then
    raise exception 'A amostra já foi enviada, recebida ou ligada a uma ficha: os dados não mudam mais.' using errcode = '23514';
  end if;
  if a.registrada_pelo_laboratorio then
    p := p || jsonb_build_object('laboratorio_id', a.laboratorio_id);
  end if;
  perform public.fn_amostra_confere(a.tenant_id, p);
  update public.amostra_campo
     set material = p ->> 'material', origem = p ->> 'origem', local = btrim(p ->> 'local'), massa_kg = (p ->> 'massa_kg')::numeric,
         colhida_em = (p ->> 'colhida_em')::timestamptz, laboratorio_id = (p ->> 'laboratorio_id')::uuid,
         ensaios = (select array_agg(distinct x order by x) from jsonb_array_elements_text(p -> 'ensaios') x)
   where id = a.id;
end $$;
revoke all on function public.amostra_corrigir(uuid, jsonb) from public, anon;
grant execute on function public.amostra_corrigir(uuid, jsonb) to authenticated;

create function public.amostra_cancelar(p_amostra uuid, p_motivo text) returns void
    language plpgsql security definer
    set search_path to ''
    as $$
declare
  a public.amostra_campo := public.fn_amostra_abre(p_amostra);
begin
  if not coalesce(public.pode_cancelar_remessa(a.projeto_id), false) then
    raise exception 'Só o gestor ou o administrador cancela a amostra.' using errcode = '42501';
  end if;
  if a.cancelada_em is not null then
    raise exception 'Esta amostra já foi cancelada.' using errcode = '23505';
  end if;
  if p_motivo is null or btrim(p_motivo) = '' or char_length(p_motivo) > 500 then
    raise exception 'Informe o motivo (até 500 caracteres).' using errcode = '23514';
  end if;
  if exists (select 1 from public.ficha_en_saio f where f.amostra_campo_id = a.id and f.excluido_em is null and f.status <> 'descartado') then
    raise exception 'A amostra está em uma ficha de ensaio: troque a amostra da ficha antes de cancelar.' using errcode = '23514';
  end if;
  update public.amostra_campo set cancelada_em = now(), cancelada_por = auth.uid(), cancelamento_motivo = btrim(p_motivo) where id = a.id;
end $$;
revoke all on function public.amostra_cancelar(uuid, text) from public, anon;
grant execute on function public.amostra_cancelar(uuid, text) to authenticated;

-- ---------------------------------------------------------------------------
-- 5. Envio
-- ---------------------------------------------------------------------------

create function public.amostra_envio_despachar(p_projeto uuid, p_laboratorio uuid, p_data date, p_transportado_por text, p_observacao text, p_amostras uuid[])
    returns uuid
    language plpgsql security definer
    set search_path to ''
    as $$
declare
  v_tenant uuid := (select public.current_tenant_id());
  v_total integer := cardinality(p_amostras);
  v_numero integer;
  v_id uuid;
begin
  if p_projeto is null
     or not exists (select 1 from public.projeto p where p.id = p_projeto and p.tenant_id = v_tenant)
     or p_projeto not in (select public.user_project_ids()) then
    raise exception 'Concessão não encontrada.' using errcode = 'P0002';
  end if;
  if v_total is null or v_total not between 1 and 200 or (select count(distinct x) from unnest(p_amostras) x) <> v_total then
    raise exception 'Escolha de 1 a 200 amostras, sem repetir.' using errcode = '23514';
  end if;
  if p_transportado_por is null or btrim(p_transportado_por) = '' or char_length(p_transportado_por) > 120 then
    raise exception 'Informe quem leva as amostras (até 120 caracteres).' using errcode = '23514';
  end if;
  if char_length(p_observacao) > 500 then
    raise exception 'A observação pode ter até 500 caracteres.' using errcode = '23514';
  end if;
  if p_data is null or p_data > (now() at time zone 'America/Sao_Paulo')::date then
    raise exception 'A data do envio não pode ser futura.' using errcode = '23514';
  end if;

  -- Um despacho por vez na concessão: o número da guia sai daqui. As amostras travam sempre na mesma ordem.
  perform 1 from public.projeto where id = p_projeto for no key update;
  perform 1 from public.amostra_campo a where a.id = any (p_amostras) order by a.id for update;
  if exists (select 1 from public.amostra_campo a where a.id = any (p_amostras) and a.projeto_id = p_projeto and not public.pode_registrar_amostra(a.obra_id))
     or not exists (select 1 from public.obra o where o.projeto_id = p_projeto and public.pode_registrar_amostra(o.id)) then
    raise exception 'Seu papel nesta concessão só consulta.' using errcode = '42501';
  end if;
  if (select count(*) from public.amostra_campo a where a.id = any (p_amostras) and a.tenant_id = v_tenant and a.projeto_id = p_projeto
         and a.laboratorio_id = p_laboratorio and a.cancelada_em is null) <> v_total then
    raise exception 'Só vão no mesmo envio as amostras desta concessão destinadas ao mesmo laboratório.' using errcode = '23514';
  end if;
  if exists (select 1 from public.amostra_campo a where a.id = any (p_amostras)
               and (a.envio_id is not null or exists (select 1 from public.amostra_recebimento r where r.amostra_id = a.id))) then
    raise exception 'Uma das amostras já foi enviada ou recebida.' using errcode = '23505';
  end if;

  select coalesce(max(substring(e.codigo from '^GA-([0-9]{1,9})$')::integer), 0) + 1 into v_numero from public.amostra_envio e where e.projeto_id = p_projeto;
  insert into public.amostra_envio (tenant_id, projeto_id, codigo, laboratorio_id, data_envio, transportado_por, observacao, amostras, criado_por)
  values (v_tenant, p_projeto, 'GA-' || lpad(v_numero::text, greatest(4, length(v_numero::text)), '0'), p_laboratorio, p_data, btrim(p_transportado_por),
          nullif(btrim(p_observacao), ''), (select array_agg(a.codigo order by a.codigo) from public.amostra_campo a where a.id = any (p_amostras)), auth.uid())
  returning id into v_id;
  update public.amostra_campo set envio_id = v_id where id = any (p_amostras);
  return v_id;
end $$;
revoke all on function public.amostra_envio_despachar(uuid, uuid, date, text, text, uuid[]) from public, anon;
grant execute on function public.amostra_envio_despachar(uuid, uuid, date, text, text, uuid[]) to authenticated;

create function public.amostra_envio_cancelar(p_envio uuid, p_motivo text) returns void
    language plpgsql security definer
    set search_path to ''
    as $$
declare
  e public.amostra_envio;
begin
  select * into e from public.amostra_envio where id = p_envio for update;
  if not found or e.tenant_id is distinct from (select public.current_tenant_id()) or e.projeto_id not in (select public.user_project_ids()) then
    raise exception 'Envio não encontrado.' using errcode = 'P0002';
  end if;
  if not coalesce(public.pode_cancelar_remessa(e.projeto_id), false) then
    raise exception 'Só o gestor ou o administrador cancela o envio.' using errcode = '42501';
  end if;
  if p_motivo is null or btrim(p_motivo) = '' or char_length(p_motivo) > 500 then
    raise exception 'Informe o motivo (até 500 caracteres).' using errcode = '23514';
  end if;
  if e.cancelado_em is not null then
    raise exception 'Este envio já foi cancelado.' using errcode = '23505';
  end if;
  -- Trava as amostras: a chegada que está sendo registrada termina antes desta conferência.
  perform 1 from public.amostra_campo a where a.envio_id = e.id order by a.id for update;
  if exists (select 1 from public.amostra_recebimento r join public.amostra_campo a on a.id = r.amostra_id where a.envio_id = e.id) then
    raise exception 'O laboratório já começou a receber este envio: ele não pode mais ser cancelado.' using errcode = '23514';
  end if;
  update public.amostra_campo set envio_id = null where envio_id = e.id;
  update public.amostra_envio set cancelado_em = now(), cancelado_por = auth.uid(), cancelamento_motivo = btrim(p_motivo) where id = e.id;
end $$;
revoke all on function public.amostra_envio_cancelar(uuid, text) from public, anon;
grant execute on function public.amostra_envio_cancelar(uuid, text) to authenticated;

-- ---------------------------------------------------------------------------
-- 6. Chegada e decisão
-- ---------------------------------------------------------------------------

-- Primeira conferência e correção (com motivo). A amostra pode chegar sem guia.
create function public.amostra_receber(p_amostra uuid, p_situacao text, p_outra text, p_por_qr boolean, p_observacao text, p_foto text, p_motivo text)
    returns uuid
    language plpgsql security definer
    set search_path to ''
    as $$
declare
  a public.amostra_campo := public.fn_amostra_abre(p_amostra);
  v_ultimo public.amostra_recebimento;
  v_motivo text := nullif(btrim(p_motivo), '');
  v_foto text := nullif(p_foto, '');
  v_outra text := case when p_situacao = 'outra' then nullif(btrim(p_outra), '') end;
  v_id uuid;
begin
  if not coalesce(a.id in (select public.laboratorio_amostra_ids()) or public.pode_escrever_projeto(a.projeto_id), false) then
    raise exception 'Seu papel nesta concessão não registra a chegada.' using errcode = '42501';
  end if;
  if a.cancelada_em is not null then
    raise exception 'Esta amostra foi cancelada.' using errcode = '23514';
  end if;
  if p_situacao is null or p_situacao not in ('em_ordem', 'embalagem_aberta', 'quantidade_insuficiente', 'contaminada', 'outra') then
    raise exception 'Escolha como a amostra chegou.' using errcode = '23514';
  end if;
  if p_situacao = 'outra' and (v_outra is null or char_length(v_outra) > 120) then
    raise exception 'Escreva como a amostra chegou (até 120 caracteres).' using errcode = '23514';
  end if;
  if char_length(p_observacao) > 500 or char_length(v_motivo) > 500 then
    raise exception 'A observação e o motivo podem ter até 500 caracteres.' using errcode = '23514';
  end if;

  select * into v_ultimo from public.amostra_recebimento r where r.amostra_id = a.id order by r.numero desc limit 1;
  if v_ultimo.id is null then
    v_motivo := null;
  elsif v_motivo is null then
    raise exception 'A chegada desta amostra já foi registrada. Para mudar, corrija com o motivo.' using errcode = '23505';
  elsif exists (select 1 from public.ficha_en_saio f where f.amostra_campo_id = a.id and f.excluido_em is null and f.status = 'validado') then
    raise exception 'Há ficha validada com esta amostra: a chegada não muda mais.' using errcode = '23514';
  end if;

  if v_foto is null and p_situacao <> 'em_ordem' then
    v_foto := v_ultimo.foto_key;
    if v_foto is null then
      raise exception 'Tire a foto da amostra: ela é obrigatória quando a amostra não chega em ordem.' using errcode = '23514';
    end if;
  elsif v_foto is not null and (v_foto not like a.tenant_id || '/' || a.id || '/chegada-%' or v_foto like '%..%') then
    raise exception 'Foto inválida para esta amostra.' using errcode = '23514';
  end if;

  insert into public.amostra_recebimento (tenant_id, projeto_id, amostra_id, situacao, situacao_outra, por_qr, observacao, foto_key, motivo_correcao, registrado_por)
  values (a.tenant_id, a.projeto_id, a.id, p_situacao, v_outra, coalesce(p_por_qr, false), nullif(btrim(p_observacao), ''), v_foto, v_motivo, auth.uid())
  returning id into v_id;
  return v_id;
end $$;
revoke all on function public.amostra_receber(uuid, text, text, boolean, text, text, text) from public, anon;
grant execute on function public.amostra_receber(uuid, text, text, boolean, text, text, text) to authenticated;

create function public.amostra_decidir(p_recebimento uuid, p_decisao text, p_motivo text) returns void
    language plpgsql security definer
    set search_path to ''
    as $$
declare
  t public.amostra_recebimento;
begin
  select * into t from public.amostra_recebimento where id = p_recebimento;
  if not found or t.tenant_id is distinct from (select public.current_tenant_id()) or t.projeto_id not in (select public.user_project_ids()) then
    raise exception 'Registro não encontrado.' using errcode = 'P0002';
  end if;
  if not coalesce(public.pode_cancelar_remessa(t.projeto_id), false) then
    raise exception 'Só o gestor ou o administrador decide sobre a amostra.' using errcode = '42501';
  end if;
  if p_decisao is null or p_decisao not in ('ensaiar', 'nova_amostra') then
    raise exception 'Escolha ensaiar assim mesmo ou pedir nova amostra.' using errcode = '23514';
  end if;
  if p_motivo is null or btrim(p_motivo) = '' or char_length(p_motivo) > 500 then
    raise exception 'Escreva o motivo da decisão, com até 500 caracteres.' using errcode = '23514';
  end if;
  -- Receber trava a mesma linha: a decisão nunca cai em um registro que acabou de ser corrigido.
  perform public.fn_amostra_abre(t.amostra_id);
  select * into t from public.amostra_recebimento where id = p_recebimento;
  if exists (select 1 from public.amostra_recebimento n where n.amostra_id = t.amostra_id and n.numero > t.numero) then
    raise exception 'O laboratório mudou o registro desta amostra. Abra a amostra de novo antes de decidir.' using errcode = '23514';
  end if;
  if t.situacao = 'em_ordem' then
    raise exception 'A amostra chegou em ordem: não há o que decidir.' using errcode = '23514';
  end if;
  if t.decisao = p_decisao then
    raise exception 'Esta decisão já está registrada.' using errcode = '23505';
  end if;
  if exists (select 1 from public.ficha_en_saio f where f.amostra_campo_id = t.amostra_id and f.excluido_em is null and f.status = 'validado') then
    raise exception 'Há ficha validada com esta amostra: a decisão não muda mais.' using errcode = '23514';
  end if;
  update public.amostra_recebimento set decisao = p_decisao, decisao_motivo = btrim(p_motivo), decidido_por = auth.uid(), decidido_em = now() where id = t.id;
end $$;
revoke all on function public.amostra_decidir(uuid, text, text) from public, anon;
grant execute on function public.amostra_decidir(uuid, text, text) to authenticated;
