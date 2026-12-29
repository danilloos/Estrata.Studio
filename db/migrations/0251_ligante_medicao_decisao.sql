-- 0251 — conta de ligante da usina: o gestor decide a diferença da medição e anula medição.
--
-- Decisão do dono: a medição mostra a diferença entre o medido e o teórico, e o gestor diz o que fazer com ela, uma vez e com motivo. "Ajustar" lança a diferença
-- no extrato e o saldo passa a ser o medido; "manter" deixa a diferença só registrada. Sem decisão, o saldo não muda.
--
-- O que muda: duas funções, `ligante_medicao_decidir` e `ligante_medicao_anular`. As colunas vêm da 0249, e o saldo e o extrato da 0250 já leem o ajuste.
--   · Só a última medição válida da conta. Mexer em uma antiga mudaria o teórico que as seguintes já compararam. Quem mede de novo sem decidir não perde nada:
--     a diferença anterior, que não entrou no saldo, aparece inteira na medição nova.
--   · `p_diferenca` é a diferença que o gestor viu na tela. Se um lançamento mudou nesse meio-tempo, a decisão é recusada.
--   · A decisão não se refaz: quem errou anula a medição e mede de novo.
--   · O ajuste grava as toneladas da hora da decisão. Chegada antiga corrigida depois muda a diferença mostrada, não o ajuste.
--   · A medição que abriu a conta não tem diferença. Anulada ela, e sendo a única, a conta volta a ficar sem saldo até o gestor medir de novo.
--
-- SQLSTATE das recusas, como na 0249: P0002 não encontrada (ou fora do alcance) · 42501 sem papel · 23514 o resto.
-- Desfazer: apagar as duas funções.
-- Teste: C1566 em diante de db/tests/rls_isolation_test.sql.

set local lock_timeout = '5s';

create function public.ligante_medicao_decidir(p_medicao uuid, p_decisao text, p_diferenca numeric, p_motivo text) returns void
    language plpgsql security definer
    set search_path to ''
    as $$
declare
  c public.ligante_conta;
  m public.ligante_medicao;
  v_diferenca numeric;
begin
  select c0.* into c from public.ligante_medicao x join public.ligante_conta c0 on c0.id = x.conta_id
   where x.id = p_medicao and c0.tenant_id = (select public.current_tenant_id()) and c0.id in (select public.ligante_conta_ids());
  if not found then
    raise exception 'Medição não encontrada.' using errcode = 'P0002';
  end if;
  if not coalesce(public.pode_gerir_ligante(c.usina_id), false) then
    raise exception 'Só o gestor ou o administrador decide a diferença da medição.' using errcode = '42501';
  end if;
  if p_decisao is null or p_decisao not in ('ajustar', 'manter') then
    raise exception 'Escolha ajustar ou manter o saldo.' using errcode = '23514';
  end if;
  if coalesce(btrim(p_motivo), '') = '' or char_length(btrim(p_motivo)) > 500 then
    raise exception 'Escreva o motivo, com até 500 caracteres.' using errcode = '23514';
  end if;

  perform 1 from public.ligante_conta where id = c.id for update;
  select x.* into m from public.ligante_medicao x where x.id = p_medicao;
  if m.anulada_em is not null then
    raise exception 'Esta medição já foi anulada.' using errcode = '23514';
  end if;
  if m.decisao is not null then
    raise exception 'A diferença desta medição já foi decidida. Para refazer, anule a medição e registre outra.' using errcode = '23514';
  end if;
  if exists (select 1 from public.ligante_medicao x where x.conta_id = c.id and x.anulada_em is null and x.medido_em > m.medido_em) then
    raise exception 'Esta medição já não é a última. Atualize a página.' using errcode = '23514';
  end if;
  if not exists (select 1 from public.ligante_medicao x where x.conta_id = c.id and x.anulada_em is null and x.medido_em < m.medido_em) then
    raise exception 'Esta medição abriu a conta: não há diferença a decidir.' using errcode = '23514';
  end if;

  select round(m.medido_t - sum(f.t), 3) into v_diferenca from public.fn_ligante_movimentos(c.id) f where f.quando <= m.medido_em and f.ref_id <> m.id;
  if v_diferenca is distinct from round(p_diferenca, 3) then
    raise exception 'A diferença mudou desde que a tela abriu. Atualize a página e confira.' using errcode = '23514';
  end if;
  update public.ligante_medicao
     set decisao = p_decisao, ajuste_t = case p_decisao when 'ajustar' then v_diferenca else 0 end, decisao_motivo = btrim(p_motivo), decidido_por = (select auth.uid()), decidido_em = now()
   where id = m.id;
end $$;

create function public.ligante_medicao_anular(p_medicao uuid, p_motivo text) returns void
    language plpgsql security definer
    set search_path to ''
    as $$
declare
  c public.ligante_conta;
  m public.ligante_medicao;
begin
  select c0.* into c from public.ligante_medicao x join public.ligante_conta c0 on c0.id = x.conta_id
   where x.id = p_medicao and c0.tenant_id = (select public.current_tenant_id()) and c0.id in (select public.ligante_conta_ids());
  if not found then
    raise exception 'Medição não encontrada.' using errcode = 'P0002';
  end if;
  if not coalesce(public.pode_gerir_ligante(c.usina_id), false) then
    raise exception 'Só o gestor ou o administrador anula a medição.' using errcode = '42501';
  end if;
  if coalesce(btrim(p_motivo), '') = '' or char_length(btrim(p_motivo)) > 500 then
    raise exception 'Escreva o motivo, com até 500 caracteres.' using errcode = '23514';
  end if;

  perform 1 from public.ligante_conta where id = c.id for update;
  select x.* into m from public.ligante_medicao x where x.id = p_medicao;
  if m.anulada_em is not null then
    raise exception 'Esta medição já foi anulada.' using errcode = '23514';
  end if;
  if exists (select 1 from public.ligante_medicao x where x.conta_id = c.id and x.anulada_em is null and x.medido_em > m.medido_em) then
    raise exception 'Esta medição já não é a última. Atualize a página.' using errcode = '23514';
  end if;
  update public.ligante_medicao set anulada_em = now(), anulada_por = (select auth.uid()), anulada_motivo = btrim(p_motivo) where id = m.id;
end $$;

revoke all on function public.ligante_medicao_decidir(uuid, text, numeric, text), public.ligante_medicao_anular(uuid, text) from public, anon;
grant execute on function public.ligante_medicao_decidir(uuid, text, numeric, text), public.ligante_medicao_anular(uuid, text) to authenticated;

comment on function public.ligante_medicao_decidir(uuid, text, numeric, text) is
  'O gestor ou o administrador decide, uma vez e com motivo, a diferença da última medição: ajustar o saldo para o medido ou manter o teórico.';
comment on function public.ligante_medicao_anular(uuid, text) is
  'O gestor ou o administrador anula, com motivo, a última medição válida da conta; o ajuste dela sai do saldo.';
