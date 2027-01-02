-- 0271: valor em reais da produção e da medição só para quem vê preço (DECISÃO-542).
--
-- Regra do contrato: o administrador do cliente e o gestor da obra veem e gravam o valor. Os outros papéis registram quantidade e
-- não veem valor. A nota fiscal de ligante (`nota_fiscal.valor_unitario`) fica fora desta migration.
--
-- O que muda:
--   1. `pode_ver_valor_obra(obra)`: verdadeiro para o administrador do cliente dono da obra e para o gestor da obra.
--   2. Privilégio por coluna: `authenticated` deixa de ler, inserir e atualizar `producao_etapa.valor_unitario` e
--      `periodo_medicao.valor_acumulado`. Ganha de novo `select`, `insert` e `update` em todas as outras colunas que a tabela tem
--      nesta migration. As políticas de linha não mudam. Consequência: `select *` nessas duas tabelas dá 42501 para `authenticated`;
--      a consulta lista as colunas. Coluna nova em uma das duas tabelas, numa migration futura, precisa do seu `grant` por coluna.
--   3. Visões `vw_producao_valor(id, obra_id, periodo_id, valor_unitario)` e `vw_periodo_valor(id, obra_id, valor_acumulado)`:
--      `security_barrier`, do dono do banco, filtradas pelo cliente atual e por `pode_ver_valor_obra(obra_id)`. Quem não vê valor lê zero linhas.
--   4. `producao_definir_valor(id, valor)`: grava ou limpa o valor de uma produção. Recusa com 42501 quem não vê valor (e o id que
--      não existe ou não é do cliente, para não vazar), com 23514 valor negativo e produção em período que não está aberto.
--   5. `periodo_fechar_valor(periodo)`: soma `quantidade * valor_unitario` das produções não apagadas do período, grava o total arredondado
--      em 2 casas em `periodo_medicao.valor_acumulado` (0 quando não há valor) e devolve o total. Deve rodar ANTES de o status virar
--      'fechado': depois disso o gatilho do período fechado recusa qualquer gravação. Recusa com 42501 quem não é administrador do
--      cliente nem gestor da obra (o mesmo conjunto da política `pm_update`) e com 23514 o período que já está fechado ou cancelado.
--   6. `fn_sync_status_update` (única definição, na 0001): fica `security invoker`; no período, ao fechar chama `periodo_fechar_valor`
--      antes de gravar o status e não escreve mais `valor_acumulado`; o replay lê o valor pela `vw_periodo_valor`; o JSON devolvido traz
--      `valor_acumulado` só quando o status é 'fechado' e `pode_ver_valor_obra` é verdadeiro (senão nulo). O ramo do lote não muda.
--
-- `fn_auditoria` e `restaurar_versao` são `security definer` e seguem lendo e gravando a coluna de valor (o snapshot da auditoria
-- guarda o valor; a leitura da auditoria segue as regras dela).
--
-- Aplicar no banco ANTES do aplicativo novo: o aplicativo antigo insere `valor_unitario` e grava `valor_acumulado` pela tabela e passa
-- a receber 42501.
--
-- Desfazer: conceder de volta `select, insert, update` em `producao_etapa` e em `periodo_medicao` para `authenticated`; recriar
-- `fn_sync_status_update` pela definição da 0001; apagar `producao_definir_valor`, `periodo_fechar_valor`, as duas visões e
-- `pode_ver_valor_obra`, nesta ordem (a `fn_sync_status_update` nova depende das duas funções e da visão do período).

-- ---------------------------------------------------------------------------
-- 1. Quem vê o valor
-- ---------------------------------------------------------------------------
create or replace function public.pode_ver_valor_obra(p_obra uuid) returns boolean
    language sql stable security definer
    set search_path to 'public'
    as $$
  select coalesce((
    select public.is_tenant_admin() or public.user_is_gestor_for_obra(o.id)
      from public.obra o
     where o.id = p_obra
       and o.tenant_id = public.current_tenant_id()
  ), false)
$$;
comment on function public.pode_ver_valor_obra(uuid) is
  'Verdadeiro para o administrador do cliente dono da obra e para o gestor da obra. Decide quem vê e grava o valor em reais da produção e da medição. 0271.';
revoke all on function public.pode_ver_valor_obra(uuid) from public, anon;
grant execute on function public.pode_ver_valor_obra(uuid) to authenticated, service_role;

-- ---------------------------------------------------------------------------
-- 2. Privilégio por coluna
-- ---------------------------------------------------------------------------
do $$
declare
  v_tab text; v_col text; v_cols text;
begin
  for v_tab, v_col in
    select * from (values ('producao_etapa', 'valor_unitario'), ('periodo_medicao', 'valor_acumulado')) t(tab, col)
  loop
    execute format('revoke select, insert, update on table public.%I from authenticated', v_tab);
    select string_agg(quote_ident(a.attname), ', ' order by a.attnum) into v_cols
      from pg_catalog.pg_attribute a
     where a.attrelid = format('public.%I', v_tab)::regclass
       and a.attnum > 0 and not a.attisdropped
       and a.attname <> v_col;
    execute format('grant select (%1$s), insert (%1$s), update (%1$s) on table public.%2$I to authenticated', v_cols, v_tab);
  end loop;
end $$;

-- ---------------------------------------------------------------------------
-- 3. Visões do valor (mesmo padrão da 0248: do dono do banco, sem security_invoker, security_barrier)
-- ---------------------------------------------------------------------------
create or replace view public.vw_producao_valor with (security_barrier = true) as
select pe.id,
       pe.obra_id,
       pe.periodo_medicao_id as periodo_id,
       pe.valor_unitario
  from public.producao_etapa pe
 where pe.tenant_id = (select public.current_tenant_id())
   and pe.excluido_em is null
   and public.pode_ver_valor_obra(pe.obra_id);

comment on view public.vw_producao_valor is 'Valor unitário da produção, só das obras em que quem lê é administrador do cliente ou gestor. Quem não vê valor lê zero linhas. Sem security_invoker de propósito. 0271.';

create or replace view public.vw_periodo_valor with (security_barrier = true) as
select pm.id,
       pm.obra_id,
       pm.valor_acumulado
  from public.periodo_medicao pm
 where pm.tenant_id = (select public.current_tenant_id())
   and pm.excluido_em is null
   and public.pode_ver_valor_obra(pm.obra_id);

comment on view public.vw_periodo_valor is 'Valor acumulado do período de medição, só das obras em que quem lê é administrador do cliente ou gestor. Quem não vê valor lê zero linhas. Sem security_invoker de propósito. 0271.';

revoke all on public.vw_producao_valor from public, anon, authenticated;
grant select on public.vw_producao_valor to authenticated, service_role;
revoke all on public.vw_periodo_valor from public, anon, authenticated;
grant select on public.vw_periodo_valor to authenticated, service_role;

-- ---------------------------------------------------------------------------
-- 4. Gravar o valor da produção
-- ---------------------------------------------------------------------------
create or replace function public.producao_definir_valor(p_id uuid, p_valor numeric) returns void
    language plpgsql security definer
    set search_path to 'public'
    as $$
declare
  v_obra    uuid;
  v_periodo uuid;
  v_status  text;
begin
  select pe.obra_id, pe.periodo_medicao_id
    into v_obra, v_periodo
    from public.producao_etapa pe
   where pe.id = p_id
     and pe.tenant_id = public.current_tenant_id()
     and pe.excluido_em is null;

  -- Linha que não existe, é de outro cliente ou está apagada dá o mesmo 42501 de quem não vê valor: a resposta não revela a linha.
  if v_obra is null or not public.pode_ver_valor_obra(v_obra) then
    raise exception 'Sem permissão para informar o valor desta produção.' using errcode = '42501';
  end if;

  if p_valor is not null and p_valor < 0 then
    raise exception 'O valor unitário não pode ser negativo.' using errcode = '23514';
  end if;

  -- O gatilho `fn_producao_periodo_aberto` não barra o dono do banco, e esta função roda como dono: a regra é repetida aqui.
  if v_periodo is not null then
    select p.status into v_status from public.periodo_medicao p where p.id = v_periodo;
    if v_status is distinct from 'aberto' then
      raise exception 'Período de medição % (ou não visível): a produção não pode ser inserida, editada nem apagada. Reabra o período.',
        coalesce(v_status, 'não encontrado') using errcode = '23514';
    end if;
  end if;

  update public.producao_etapa set valor_unitario = p_valor where id = p_id;
end $$;
comment on function public.producao_definir_valor(uuid, numeric) is
  'Grava (ou limpa, com nulo) o valor unitário de uma produção. Só o administrador do cliente e o gestor da obra; período precisa estar aberto. 0271.';
revoke all on function public.producao_definir_valor(uuid, numeric) from public, anon;
grant execute on function public.producao_definir_valor(uuid, numeric) to authenticated, service_role;

-- ---------------------------------------------------------------------------
-- 5. Valor acumulado do período
-- ---------------------------------------------------------------------------
create or replace function public.periodo_fechar_valor(p_periodo uuid) returns numeric
    language plpgsql security definer
    set search_path to 'public'
    as $$
declare
  v_obra   uuid;
  v_status text;
  v_valor  numeric;
begin
  select pm.obra_id, pm.status
    into v_obra, v_status
    from public.periodo_medicao pm
   where pm.id = p_periodo
     and pm.tenant_id = public.current_tenant_id()
     and pm.excluido_em is null
   for update;

  -- Mesmo conjunto da política `pm_update` (administrador do cliente e gestor da obra). Período que não existe ou é de outro cliente dá o mesmo 42501.
  if v_obra is null or not public.pode_ver_valor_obra(v_obra) then
    raise exception 'Sem permissão para fechar o valor deste período.' using errcode = '42501';
  end if;

  if v_status in ('fechado', 'cancelado') then
    raise exception 'Período de medição %: o valor acumulado não pode mais ser recalculado.', v_status using errcode = '23514';
  end if;

  select coalesce(round(sum(pe.quantidade * pe.valor_unitario), 2), 0)
    into v_valor
    from public.producao_etapa pe
   where pe.periodo_medicao_id = p_periodo
     and pe.excluido_em is null;

  update public.periodo_medicao set valor_acumulado = v_valor where id = p_periodo;
  return v_valor;
end $$;
comment on function public.periodo_fechar_valor(uuid) is
  'Soma quantidade x valor unitário das produções do período, grava em valor_acumulado e devolve o total. Chamar antes de o status virar fechado. Só o administrador do cliente e o gestor da obra. 0271.';
revoke all on function public.periodo_fechar_valor(uuid) from public, anon;
grant execute on function public.periodo_fechar_valor(uuid) to authenticated, service_role;

-- ---------------------------------------------------------------------------
-- 6. Fila offline: `fn_sync_status_update` sem tocar a coluna de valor
--    (definição única da 0001; só o ramo do período muda)
-- ---------------------------------------------------------------------------
create or replace function public.fn_sync_status_update(p_entity text, p_id uuid, p_novo_status text, p_justificativa text default null::text, p_client_op_id uuid default null::uuid, p_client_updated_at timestamp with time zone default null::timestamp with time zone, p_from_statuses text[] default null::text[]) returns jsonb
    language plpgsql
    set search_path to 'public'
    as $$
declare
  v_status_atual text;
  v_op_id        uuid;
  v_cua          timestamptz;
  v_valor        numeric;
  v_obra         uuid;
begin
  -- --------------------------------------------------------------------------
  -- LOTE (enum lote_status: rascunho|valido|bloqueado|liberado)
  -- --------------------------------------------------------------------------
  if p_entity = 'lote' then
    select status::text, client_op_id, client_updated_at
      into v_status_atual, v_op_id, v_cua
      from public.lote_usinagem
     where id = p_id
       for update;

    if not found then
      return jsonb_build_object('applied', false, 'reason', 'not_found');
    end if;

    -- Replay da MESMA operação (resposta perdida) → sucesso idempotente.
    if p_client_op_id is not null and v_op_id = p_client_op_id then
      return jsonb_build_object('applied', true, 'current_status', v_status_atual,
                                'previous_status', v_status_atual, 'replay', true);
    end if;

    -- LWW: escrita de outro cliente mais nova já aplicada → server vence.
    if v_cua is not null and p_client_updated_at is not null
       and v_cua > p_client_updated_at then
      return jsonb_build_object('applied', false, 'reason', 'stale',
                                'current_status', v_status_atual);
    end if;

    -- Guarda de transição (from-statuses calculados em TS pela máquina
    -- LOTE_TRANSICOES — o estado atual do server pode ter avançado além do
    -- que o client viu offline).
    if p_from_statuses is not null
       and not (v_status_atual = any (p_from_statuses)) then
      return jsonb_build_object('applied', false, 'reason', 'transition_invalid',
                                'current_status', v_status_atual);
    end if;

    update public.lote_usinagem
       set status             = p_novo_status::public.lote_status,
           justificativa      = nullif(p_justificativa, ''),
           client_op_id       = p_client_op_id,
           client_updated_at  = p_client_updated_at
     where id = p_id;

    return jsonb_build_object('applied', true,
                              'previous_status', v_status_atual,
                              'current_status', p_novo_status);

  -- --------------------------------------------------------------------------
  -- PERÍODO (text check: aberto|em_fechamento|fechado|cancelado)
  -- --------------------------------------------------------------------------
  elsif p_entity = 'periodo' then
    select status, client_op_id, client_updated_at, obra_id
      into v_status_atual, v_op_id, v_cua, v_obra
      from public.periodo_medicao
     where id = p_id
       for update;

    if not found then
      return jsonb_build_object('applied', false, 'reason', 'not_found');
    end if;

    -- A coluna `valor_acumulado` não é mais legível pela tabela (0271): o replay lê pela visão, que só devolve linha a quem vê valor.
    if p_client_op_id is not null and v_op_id = p_client_op_id then
      return jsonb_build_object('applied', true, 'current_status', v_status_atual,
                                'previous_status', v_status_atual, 'replay', true,
                                'valor_acumulado',
                                  (select v.valor_acumulado from public.vw_periodo_valor v where v.id = p_id));
    end if;

    if v_cua is not null and p_client_updated_at is not null
       and v_cua > p_client_updated_at then
      return jsonb_build_object('applied', false, 'reason', 'stale',
                                'current_status', v_status_atual);
    end if;

    if p_from_statuses is not null
       and not (v_status_atual = any (p_from_statuses)) then
      return jsonb_build_object('applied', false, 'reason', 'transition_invalid',
                                'current_status', v_status_atual);
    end if;

    -- A fila offline não leva o texto; recusa como erro permanente (transition_invalid).
    if v_status_atual = 'fechado' and p_novo_status = 'aberto' then
      return jsonb_build_object('applied', false, 'reason', 'transition_invalid',
                                'current_status', v_status_atual);
    end if;

    -- valor_acumulado ao fechar = soma(quantidade × valor_unitario) das produções do período. O cálculo e a gravação ficam em
    -- `periodo_fechar_valor` (0271), antes do UPDATE de status: depois de 'fechado' o gatilho do período recusa qualquer gravação.
    -- Esta função é security invoker e não escreve a coluna de valor; ao reabrir, o gatilho do período limpa o valor.
    if p_novo_status = 'fechado' then
      v_valor := public.periodo_fechar_valor(p_id);
    end if;

    update public.periodo_medicao
       set status             = p_novo_status,
           client_op_id       = p_client_op_id,
           client_updated_at  = p_client_updated_at,
           fechado_em         = case when p_novo_status = 'fechado' then now()
                                when p_novo_status = 'aberto'  then null
                                else fechado_em end
     where id = p_id;

    return jsonb_build_object('applied', true,
                              'previous_status', v_status_atual,
                              'current_status', p_novo_status,
                              'valor_acumulado',
                                case when p_novo_status = 'fechado' and public.pode_ver_valor_obra(v_obra)
                                     then coalesce(v_valor, 0)
                                     else null end);

  else
    raise exception 'Entidade inválida para sync: % (esperado lote|periodo)', p_entity
      using errcode = '22023';
  end if;
end $$;
