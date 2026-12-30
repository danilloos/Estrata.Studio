-- 0199_envio_unico_aplicacao: cadastro de aplicação não grava em dobro (decisão do dono, 2026-12-16, DECISÃO-231).
--
-- Regra: cada envio leva um identificador gerado no aparelho (o `id` da aplicação). O banco absorve o repetido: o segundo envio
-- do mesmo identificador devolve a MESMA aplicação, sem erro e sem linha nova. O caminho online do cadastro manual passou a
-- chamar esta mesma função (antes ele fazia dois inserts soltos, sem identificador, e podia duplicar).
--
-- O que muda em `fn_sync_aplicacao_cbuq`: o reenvio só é absorvido quando a aplicação existente é da MESMA obra do envio.
-- Identificador já usado em outra obra (que quem envia enxerga) é recusado com 23505, em vez de devolver "já existe" como se
-- fosse o reenvio dele. Quem não enxerga a linha (outro cliente, obra sem acesso) continua recusado pela chave primária (23505).
-- Nada a conceder ou revogar: `create or replace` mantém as permissões da função.
--
-- Foto da aplicação: sem migration. O identificador do envio é o `anexo.id` (chave primária, já existe); ver `lib/anexo/queries.ts`.
-- Linhas antigas: todas já têm `id`; nada a preencher.
-- Teste: C890 a C894 de db/tests/rls_isolation_test.sql.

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

  -- status usa o default 'rascunho' (mesmo estado inicial do fluxo online
  -- pelo gatilho; payload antigo, sem a chave, segue valendo. Erro do gatilho (PM001/PM003) desfaz o trecho junto.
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
