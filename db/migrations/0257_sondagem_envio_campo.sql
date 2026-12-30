-- 0257 — aplicativo de campo: a janela de pavimento e o testemunho registrados sem sinal entram no banco num passo só.
--
--   1. `sondagem.codigo_provisorio`: o código que o aparelho deu ao registro e que a pessoa escreveu na peça à mão. O definitivo do
--      testemunho (`CPA-0001`) nasce aqui, no envio; a etiqueta mostra os dois. Único por concessão entre os registros ativos.
--   2. `fn_sync_sondagem_campo(p_sondagem, p_camadas, p_dado)`: grava a sondagem, as camadas na ordem em que vieram e, no testemunho, os
--      dados de produção. SECURITY INVOKER: as políticas de RLS de quem envia valem para cada linha. Cliente e autor vêm da sessão, nunca
--      do corpo. O registro nasce sempre rascunho.
--      Repetir o envio (o aparelho não soube se a resposta chegou) devolve o registro já gravado, sem regravar nada e sem gastar número.
--      O id é a chave: o mesmo id com outro tipo ou outra concessão é recusado (23505).
--      `codigo` do testemunho só vale se for de uma etiqueta reservada (0231). O gatilho da 0233 troca em silêncio um código que não é de
--      reserva; aqui isso é recusado (23514), porque a etiqueta já está colada na peça.
--
-- Não muda: gatilhos de código, de letra e de extração (0225, 0231, 0233), políticas e tabelas. Registro antigo fica com a coluna nula.
-- Desfazer: `drop function public.fn_sync_sondagem_campo(jsonb, jsonb, jsonb)` e `alter table public.sondagem drop column codigo_provisorio`.
-- Teste: C1602 a C1604 de db/tests/rls_isolation_test.sql.

alter table public.sondagem add column codigo_provisorio text;
alter table public.sondagem add constraint sondagem_codigo_provisorio_check check (length(btrim(codigo_provisorio)) between 1 and 40);
create unique index ux_sondagem_codigo_provisorio_ativo on public.sondagem (projeto_id, codigo_provisorio)
  where excluido_em is null and codigo_provisorio is not null;
comment on column public.sondagem.codigo_provisorio is
  'Código dado pelo aparelho no registro sem sinal, escrito na peça à mão. O definitivo é `codigo`. Nulo no registro feito no site. 0257.';

create function public.fn_sync_sondagem_campo(p_sondagem jsonb, p_camadas jsonb, p_dado jsonb default null) returns jsonb
    language plpgsql security invoker
    set search_path to 'public'
    as $$
declare
  v_tenant uuid := public.current_tenant_id();
  v_uid    uuid := auth.uid();
  s        public.sondagem := jsonb_populate_record(null::public.sondagem, p_sondagem);
  v_codigo text;
begin
  if v_tenant is null or v_uid is null then
    raise exception 'Sessão não confirmada.' using errcode = '28000';
  end if;
  if s.id is null or s.projeto_id is null or s.tipo is null or s.tipo not in ('pavimento', 'testemunho')
     or jsonb_typeof(p_camadas) is distinct from 'array' or jsonb_array_length(p_camadas) = 0 then
    raise exception 'Envio de campo incompleto.' using errcode = '23514';
  end if;

  -- Duas voltas: a segunda só acontece se outro envio do mesmo registro gravou no meio do caminho.
  for v_volta in 1..2 loop
    select x.codigo into v_codigo from public.sondagem x where x.id = s.id and x.projeto_id = s.projeto_id and x.tipo = s.tipo;
    if found then
      return jsonb_build_object('id', s.id, 'codigo', v_codigo, 'inserted', false);
    end if;

    insert into public.sondagem (
      id, tenant_id, projeto_id, criado_por, codigo, codigo_provisorio, tipo, data_inicio, data_fim, prof_final_m,
      rodovia, km, lado, geom, coord_origem, km_origem, distancia_eixo_m, cota_boca_m, cota_origem, origem_dado, observacao,
      pav_pista, pav_tipo_pista, pav_faixa, pav_sentido, janela_comprimento_cm, janela_largura_cm, janela_defeitos)
    values (
      s.id, v_tenant, s.projeto_id, v_uid, s.codigo, s.codigo_provisorio, s.tipo, s.data_inicio, s.data_fim, s.prof_final_m,
      s.rodovia, s.km, s.lado, s.geom, s.coord_origem, s.km_origem, s.distancia_eixo_m, s.cota_boca_m, s.cota_origem, s.origem_dado, s.observacao,
      s.pav_pista, s.pav_tipo_pista, s.pav_faixa, s.pav_sentido, s.janela_comprimento_cm, s.janela_largura_cm, s.janela_defeitos)
    on conflict (id) do nothing
    returning codigo into v_codigo;
    exit when found;
    if v_volta = 2 then
      raise exception 'Este registro já existe com outros dados.' using errcode = '23505';
    end if;
  end loop;

  if s.tipo = 'testemunho' and s.codigo is not null and v_codigo is distinct from s.codigo then
    raise exception 'Este código de testemunho não é de uma etiqueta reservada nesta concessão.' using errcode = '23514';
  end if;

  -- Na ordem do aparelho: a letra da peça (A, B, C...) é dada linha a linha pelo gatilho da 0225.
  insert into public.sondagem_camada (
    id, tenant_id, projeto_id, sondagem_id, prof_de_m, prof_ate_m, descricao, funcao_pavimento, material_pavimento, material_pavimento_cod,
    tipo_camada_outro, estados_pavimento, estado_outro_texto, estados_visuais)
  select c.id, v_tenant, s.projeto_id, s.id, c.prof_de_m, c.prof_ate_m, c.descricao, c.funcao_pavimento, c.material_pavimento, c.material_pavimento_cod,
         c.tipo_camada_outro, c.estados_pavimento, c.estado_outro_texto, c.estados_visuais
    from jsonb_array_elements(p_camadas) with ordinality e(j, n)
    cross join lateral jsonb_populate_record(null::public.sondagem_camada, e.j) c
   order by e.n;

  if s.tipo = 'testemunho' then
    insert into public.testemunho_dado (tenant_id, projeto_id, sondagem_id, data_camada, carga_nota_fiscal, traco_dosagem)
    values (v_tenant, s.projeto_id, s.id, (p_dado->>'data_camada')::date, p_dado->>'carga_nota_fiscal', p_dado->>'traco_dosagem');
  end if;

  return jsonb_build_object('id', s.id, 'codigo', v_codigo, 'inserted', true);
end $$;

comment on function public.fn_sync_sondagem_campo(jsonb, jsonb, jsonb) is
  'Envio do aplicativo de campo: grava janela ou testemunho com as camadas num passo só, sob a RLS de quem envia. Repetir devolve o já gravado. 0257.';
revoke all on function public.fn_sync_sondagem_campo(jsonb, jsonb, jsonb) from public, anon;
grant execute on function public.fn_sync_sondagem_campo(jsonb, jsonb, jsonb) to authenticated;
