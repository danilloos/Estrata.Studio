-- 0273: lançar produção e fechar o período não se cruzam mais (fecha a corrida entre o gatilho da produção e o fechamento).
--
-- O problema: `fn_producao_periodo_aberto` (gatilho `trg_producao_periodo_aberto`, `BEFORE INSERT OR DELETE OR UPDATE` em `producao_etapa`)
-- lia `periodo_medicao.status` sem travar a linha. Em READ COMMITTED, uma transação que insere, altera ou apaga produção podia ler `aberto`
-- enquanto outra fechava o período: o gatilho `fn_pm_valor_ao_fechar` (0271) somava a produção antes de o lançamento ser gravado. Resultado:
-- lançamento dentro de período `fechado` e fora do `valor_acumulado`. A `producao_definir_valor` (0271) já travava o período com `for share`;
-- faltava o gatilho.
--
-- O que muda:
--   1. `fn_periodo_status_travado(p_id)`: devolve o status do período lendo com `for share` (nulo se o período não existe). O `security definer`
--      é necessário porque `select ... for share` exige privilégio de `update` e passa pelas políticas de `update` de `periodo_medicao`; o
--      operador da obra não altera período e deixaria de enxergar a linha. Concede `execute` a `authenticated` (e a `service_role`) porque o
--      gatilho `fn_producao_periodo_aberto` é `security invoker` e quem lança produção precisa chamar a função; não há outro jeito sem tornar o
--      gatilho `security definer`, que mudaria quem ele enxerga. A função só devolve o status (o mesmo que o operador já lê da tabela) e
--      segura uma trava de leitura até o fim da transação; `anon` e `PUBLIC` não executam. O gatilho só a chama com um id que a leitura visível
--      pelo chamador já achou, então não abre período de outro cliente.
--   2. `fn_producao_periodo_aberto()`: mesmo corpo da 0001 (`security invoker`, saída por `fn_chamador_privilegiado`, leitura visível pelo
--      chamador que continua a recusar período não visível, mesma mensagem e `errcode 23514`). Depois de a leitura visível dar `aberto`, chama
--      `fn_periodo_status_travado` e recusa com a mesma mensagem se o status travado não for `aberto`. Efeito: lançamento que chega depois do
--      fechamento ainda não confirmado espera e é recusado; fechamento que chega durante um lançamento espera o lançamento confirmar e soma
--      com ele dentro.
--
-- Só acrescenta: o aplicativo não muda. Trocar o período de uma linha (update) trava os dois períodos, na ordem do `select distinct` do laço.
--
-- Desfazer: recriar `fn_producao_periodo_aberto` pela definição da 0001 e apagar `fn_periodo_status_travado`.

create or replace function public.fn_periodo_status_travado(p_id uuid) returns text
    language plpgsql security definer
    set search_path to 'public'
    as $$
declare
  v_status text;
begin
  -- Só de dentro de gatilho: chamada direta (por exemplo pela API de dados) não trava período nem lê status de outro cliente.
  if pg_trigger_depth() = 0 then
    raise exception 'fn_periodo_status_travado só é chamada por gatilho.' using errcode = '42501';
  end if;
  select p.status into v_status from public.periodo_medicao p where p.id = p_id for share;
  return v_status;
end $$;

comment on function public.fn_periodo_status_travado(uuid) is
  'Status do período de medição lido com `for share`: a linha fica travada contra o fechamento até o fim da transação (nulo se não existe). Só o gatilho fn_producao_periodo_aberto usa. 0273.';
revoke all on function public.fn_periodo_status_travado(uuid) from public, anon;
grant execute on function public.fn_periodo_status_travado(uuid) to authenticated, service_role;

create or replace function public.fn_producao_periodo_aberto() returns trigger
    language plpgsql
    set search_path to 'public'
    as $$
declare
  v_id     uuid;
  v_status text;
begin
  if public.fn_chamador_privilegiado(tg_relid) then
    return coalesce(new, old);
  end if;
  -- Período da linha antiga (update/delete) e da nova (insert/update): mover linha para dentro ou
  -- para fora de período não-aberto também é recusado.
  for v_id in
    select distinct x from unnest(array[
      case when tg_op in ('UPDATE', 'DELETE') then old.periodo_medicao_id end,
      case when tg_op in ('INSERT', 'UPDATE') then new.periodo_medicao_id end
    ]) x where x is not null
  loop
    select p.status into v_status from public.periodo_medicao p where p.id = v_id;
    if v_status is not distinct from 'aberto' then
      -- Visível e aberto: trava a linha contra o fechamento concorrente e confere de novo (0273).
      v_status := public.fn_periodo_status_travado(v_id);
    end if;
    if v_status is distinct from 'aberto' then
      raise exception 'Período de medição % (ou não visível): a produção não pode ser inserida, editada nem apagada. Reabra o período.',
        coalesce(v_status, 'não encontrado') using errcode = '23514';
    end if;
  end loop;
  return coalesce(new, old);
end $$;

comment on function public.fn_producao_periodo_aberto() is
  'Gatilho de producao_etapa: recusa inserir, editar ou apagar produção em período que não está aberto (ou não visível). Trava o período com `for share` (fn_periodo_status_travado) contra o fechamento concorrente. 0273.';
