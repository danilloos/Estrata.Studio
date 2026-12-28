-- 0239_obra_tipo_detalhe: a obra ganha o tipo detalhado (decisão do dono, 2026-12-27).
--
-- Texto curto e opcional, mais preciso que o tipo do catálogo (ex.: "Trevo completo" para o tipo Interseção). O tipo do
-- catálogo continua valendo para ícone, filtro e regra; o detalhado só aparece na tela e no nome.
--   - Nome automático: usa o tipo detalhado no lugar do tipo. Sem ele, o nome segue como antes. Nome digitado não muda.
--   - Acesso: o de sempre da obra (só o administrador do cliente edita). Nenhum privilégio muda aqui.
--   - Trilha: gatilho de auditoria só quando o tipo detalhado muda.
--   - Obra dividida por TH herda o da origem, como o contrato (0198).
-- Teste: C1502 a C1505 de db/tests/rls_isolation_test.sql.

alter table public.obra
  add column tipo_detalhe text,
  add constraint obra_tipo_detalhe_tamanho
  check (tipo_detalhe is null or length(btrim(tipo_detalhe)) between 1 and 120);

comment on column public.obra.tipo_detalhe is 'Tipo detalhado da obra (texto curto, opcional, 1 a 120 caracteres). Entra no nome automático no lugar do tipo do catálogo.';

create trigger trg_audit_obra_tipo_detalhe
  after update of tipo_detalhe on public.obra
  for each row
  when (old.tipo_detalhe is distinct from new.tipo_detalhe)
  execute function public.fn_auditoria();

create or replace function public.obra_contrato_herdar() returns trigger
    language plpgsql
    set search_path to 'public'
    as $$
begin
  if new.obra_origem_id is not null then
    select coalesce(new.contrato, o.contrato), coalesce(new.tipo_detalhe, o.tipo_detalhe)
      into new.contrato, new.tipo_detalhe
      from public.obra o where o.id = new.obra_origem_id;
  end if;
  return new;
end $$;

-- Igual à da 0001, com o tipo detalhado na frente do tipo.
CREATE OR REPLACE FUNCTION public.obra_nome_padrao(p_obra uuid) RETURNS text
    LANGUAGE plpgsql STABLE
    SET search_path TO 'public'
    AS $$
declare
  v_projeto uuid; v_tipo text; v_tipo_cliente uuid; v_detalhe text; v_base text;
  v_rodovia text; v_ki numeric; v_kf numeric; v_sentido text; a jsonb; b jsonb;
  za text; zb text; ta text; tb text; v_prefixo text; v_rotulo text; v_km text; v_th text;
begin
  select projeto_id, tipo_catalogo, tipo_cliente_id, nome_base, btrim(tipo_detalhe)
    into v_projeto, v_tipo, v_tipo_cliente, v_base, v_detalhe
    from public.obra where id = p_obra;
  if not found then return null; end if;

  select rodovia, km_inicial, km_final, nullif(btrim(sentido), '')
    into v_rodovia, v_ki, v_kf, v_sentido
    from public.obra_faixa where obra_id = p_obra order by ordem, criado_em limit 1;
  if not found then return v_base; end if;

  select public.malha_atributos_no_km(v_projeto, v_rodovia, v_ki) into a;
  select public.malha_atributos_no_km(v_projeto, v_rodovia, v_kf) into b;
  za := substring(a->>'zona_projeto' from '^\s*(Z[0-9]{2})(?![0-9])');
  zb := substring(b->>'zona_projeto' from '^\s*(Z[0-9]{2})(?![0-9])');
  ta := nullif(replace(btrim(a->>'th'), '_', ''), '');
  tb := nullif(replace(btrim(b->>'th'), '_', ''), '');

  select t.codigo into v_th from public.trecho_homogeneo t where t.id = public.obra_th_calcular(p_obra);
  if v_th is not null then
    ta := v_th; tb := v_th;
    za := coalesce(za, zb); zb := za;
  end if;

  if ta is null and tb is null and za is null and zb is null then return v_base; end if;
  -- Manual que cruza THs (frentes contínuas da concessão): prefixo seria falso.
  if v_base is not null and ta is distinct from tb then return v_base; end if;

  select concat_ws(' · ', public.obra_nome_bloco(za, zb, '–'), public.obra_nome_bloco(ta, tb, '–'))
    into v_prefixo;
  if v_base is not null then return concat_ws(' · ', v_prefixo, v_base); end if;

  select coalesce(
           v_detalhe,
           public.obra_tipo_rotulo(v_tipo),
           (select t.nome from public.tipo_obra_cliente t where t.id = v_tipo_cliente),
           public.obra_th_principal_da_obra(p_obra))
    into v_rotulo;
  select 'km ' || public.obra_km_texto(v_ki)
         || case when v_ki = v_kf then '' else '–' || public.obra_km_texto(v_kf) end
    into v_km;

  return concat_ws(' · ', v_prefixo, v_rotulo, v_km, v_sentido);
end;
$$;

drop trigger trg_obra_tipo_renomear_obra on public.obra;
create trigger trg_obra_tipo_renomear_obra
  after update of tipo_catalogo, tipo_cliente_id, tipo_detalhe on public.obra
  for each row
  when (old.tipo_catalogo is distinct from new.tipo_catalogo
     or old.tipo_cliente_id is distinct from new.tipo_cliente_id
     or old.tipo_detalhe is distinct from new.tipo_detalhe)
  execute function public.obra_tipo_renomear_obra();
