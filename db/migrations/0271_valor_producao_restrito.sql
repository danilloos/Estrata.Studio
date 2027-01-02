-- 0271: valor em reais da produção e da medição só para quem vê preço (DECISÃO-542). Parte 1 de 2: só o que se soma.
--
-- Regra do contrato: o administrador do cliente e o gestor da obra veem e gravam o valor. Os outros papéis registram quantidade e
-- não veem valor. A nota fiscal de ligante (`nota_fiscal.valor_unitario`) fica fora desta regra.
--
-- Ordem de implantação (sem janela de quebra): 1) esta migration 0271; 2) publicar o aplicativo novo; 3) numa versão seguinte, a
-- migration 0272, que tira o privilégio das colunas de valor. Esta 0271 não tira nada: o aplicativo antigo segue lendo e gravando
-- as colunas de valor, e até a 0272 o valor fica escondido só pelo aplicativo e pelas visões.
--
-- O que muda:
--   1. `pode_ver_valor_obra(obra)`: verdadeiro para o administrador do cliente dono da obra e para o gestor da obra.
--   2. Visões `vw_producao_valor(id, obra_id, periodo_id, valor_unitario)` e `vw_periodo_valor(id, obra_id, valor_acumulado)`:
--      `security_barrier`, do dono do banco, filtradas pelo cliente atual e por `pode_ver_valor_obra(obra_id)`. Quem não vê valor lê zero linhas.
--   3. `producao_definir_valor(id, valor)`: grava ou limpa o valor de uma produção. 42501 para quem não vê valor (e para o id que não
--      existe, está apagado ou é de outro cliente, para não vazar); 23514 para valor negativo e para produção em período que não está
--      aberto; 22023 para valor com mais de 2 casas (em vez de arredondar em silêncio). Trava o período (`for share`) contra o fechamento.
--   4. Gatilho `trg_pm_valor_ao_fechar` (`fn_pm_valor_ao_fechar`, `security definer`, `search_path` fixo), `BEFORE UPDATE OF status` em
--      `periodo_medicao`: quando o status vira 'fechado' (e não era), grava em `NEW.valor_acumulado` a soma arredondada em 2 casas de
--      `quantidade * valor_unitario` das produções não apagadas do período (0 se não há); quando vira 'aberto', grava nulo (cobre
--      `em_fechamento -> aberto`; `fechado -> aberto` o gatilho de imutabilidade já limpa). O banco calcula o valor no mesmo comando do
--      status, na mesma transação e com a mesma linha de auditoria; o que o chamador escrever em `valor_acumulado` é sobrescrito.
--      Ordem de disparo (alfabética, todos BEFORE UPDATE em `periodo_medicao`): `trg_pm_aplicacao_aberta` (recusa com PM002 se há
--      aplicação aberta: o cálculo nem roda), `trg_pm_immutable` (age só com `old.status = 'fechado'`: reabre limpando o valor ou cancela),
--      `trg_pm_touch`, `trg_pm_valor_ao_fechar` (este, por último). Não há conflito: este só escreve quando `old.status` não é 'fechado'
--      (fechar) ou quando `new.status` é 'aberto' (nulo, o mesmo que o de imutabilidade grava).
--   5. `fn_sync_status_update` (única definição, na 0001): fica `security invoker`; no período não escreve mais `valor_acumulado` (o
--      gatilho calcula) e devolve `valor_acumulado` lendo pela `vw_periodo_valor`, então é nulo para quem não vê valor. O ramo do lote
--      não muda.
--
-- `fn_auditoria` e `restaurar_versao` são `security definer` e seguem lendo e gravando a coluna de valor (o snapshot da auditoria
-- guarda o valor; a leitura da auditoria segue as regras dela: só o administrador).
--
-- Desfazer: recriar `fn_sync_status_update` pela definição da 0001; apagar o gatilho `trg_pm_valor_ao_fechar` e a função
-- `fn_pm_valor_ao_fechar`, `producao_definir_valor`, as duas visões e `pode_ver_valor_obra`, nesta ordem.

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
-- 2. Visões do valor (mesmo padrão da 0248: do dono do banco, sem security_invoker, security_barrier)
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
-- 3. Gravar o valor da produção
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

  if p_valor is not null and p_valor <> round(p_valor, 2) then
    raise exception 'O valor unitário aceita no máximo 2 casas decimais.' using errcode = '22023';
  end if;

  -- O gatilho `fn_producao_periodo_aberto` não barra o dono do banco, e esta função roda como dono: a regra é repetida aqui.
  -- `for share` espera um fechamento em andamento do mesmo período (o fechamento trava a linha do período para atualizar).
  if v_periodo is not null then
    select p.status into v_status from public.periodo_medicao p where p.id = v_periodo for share;
    if v_status is distinct from 'aberto' then
      raise exception 'Período de medição % (ou não visível): a produção não pode ser inserida, editada nem apagada. Reabra o período.',
        coalesce(v_status, 'não encontrado') using errcode = '23514';
    end if;
  end if;

  update public.producao_etapa set valor_unitario = p_valor where id = p_id;
end $$;
comment on function public.producao_definir_valor(uuid, numeric) is
  'Grava (ou limpa, com nulo) o valor unitário de uma produção. Só o administrador do cliente e o gestor da obra; período precisa estar aberto; até 2 casas. 0271.';
revoke all on function public.producao_definir_valor(uuid, numeric) from public, anon;
grant execute on function public.producao_definir_valor(uuid, numeric) to authenticated, service_role;

-- ---------------------------------------------------------------------------
-- 4. Valor acumulado calculado pelo banco quando o período fecha
-- ---------------------------------------------------------------------------
create or replace function public.fn_pm_valor_ao_fechar() returns trigger
    language plpgsql security definer
    set search_path to 'public'
    as $$
begin
  if new.status = 'fechado' and old.status is distinct from 'fechado' then
    select coalesce(round(sum(pe.quantidade * pe.valor_unitario), 2), 0)
      into new.valor_acumulado
      from public.producao_etapa pe
     where pe.periodo_medicao_id = new.id
       and pe.excluido_em is null;
  elsif new.status = 'aberto' then
    new.valor_acumulado := null;
  end if;
  return new;
end $$;
comment on function public.fn_pm_valor_ao_fechar() is
  'Gatilho BEFORE UPDATE OF status em periodo_medicao: ao fechar grava a soma de quantidade x valor unitário das produções do período; ao reabrir limpa. Definer para somar sem depender do privilégio de quem fecha. 0271.';
revoke all on function public.fn_pm_valor_ao_fechar() from public, anon, authenticated;

create trigger trg_pm_valor_ao_fechar before update of status on public.periodo_medicao
  for each row execute function public.fn_pm_valor_ao_fechar();

-- ---------------------------------------------------------------------------
-- 5. Fila offline: `fn_sync_status_update` sem tocar a coluna de valor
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
    select status, client_op_id, client_updated_at
      into v_status_atual, v_op_id, v_cua
      from public.periodo_medicao
     where id = p_id
       for update;

    if not found then
      return jsonb_build_object('applied', false, 'reason', 'not_found');
    end if;

    -- O valor acumulado lê-se pela visão (0271): ela só devolve linha a quem vê valor, e o JSON leva nulo a quem não vê.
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

    -- O valor acumulado ao fechar (e o nulo ao reabrir) é do gatilho `trg_pm_valor_ao_fechar`, no mesmo comando: esta função não
    -- escreve a coluna de valor.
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
                                case when p_novo_status = 'fechado'
                                     then (select v.valor_acumulado from public.vw_periodo_valor v where v.id = p_id)
                                     else null end);

  else
    raise exception 'Entidade inválida para sync: % (esperado lote|periodo)', p_entity
      using errcode = '22023';
  end if;
end $$;
