-- Semente de dados fictícios do roteiro de tela (campo e ficha). Roda SÓ no banco descartável da pilha de ensaio
-- (projeto Docker estrata_e2e), pela conexão do dono do banco, dentro do contêiner do banco. Quem chama é
-- e2e/lib/semente.ts, que já criou pela tela: o cliente, o administrador, a obra (com contrato) e as pessoas por papel.
--
-- Variáveis (psql -v): admin_email, obra_nome, ap1_email, ap2_email (pode ser vazio), cargas, previas,
-- usina_codigo (3 a 6 letras/dígitos; o código da usina é único no banco inteiro, então cada execução manda um novo).
--   cargas  = quantas saídas de carga emitir (lotes alternados A, B, A, B...);
--   previas = quantas das primeiras cargas já foram descarregadas pelo apontador 1, todas na MESMA aplicação aberta.
--
-- Em vez de inserir linha crua nas tabelas de movimento, a semente chama as funções que o aplicativo usa:
-- abrir_lote, registrar_saida (como o administrador do cliente) e registrar_descarga (como o apontador 1).
-- Só o cadastro de apoio (trecho, malha, etapa, usina, traço, termômetro, empreiteira, caminhão) entra por INSERT,
-- porque montá-lo pela tela pede o assistente de implantação inteiro (ver ROTEIRO, seção Ficha e campo).
-- Saída: uma linha JSON no fim, com os ids que os casos precisam.
\set ON_ERROR_STOP on
\set QUIET on
begin;

create temp table _p as
  select :'admin_email'::text as admin_email, :'obra_nome'::text as obra_nome, :'ap1_email'::text as ap1_email,
         :'ap2_email'::text as ap2_email, (:'cargas')::int as cargas, (:'previas')::int as previas,
         :'usina_codigo'::text as usina_codigo;
create temp table _r (k text primary key, v text);
grant all on _p, _r to authenticated;

-- Código de carga (8 sinais) com o dígito de conferência válido; 7 sinais ao acaso.
create function pg_temp.cod_novo() returns text language plpgsql as $f$
declare p7 text := ''; ch text; i int;
begin
  for i in 1..7 loop
    p7 := p7 || substr('23456789ABCDEFGHJKMNPQRSTVWXYZ', 1 + floor(random() * 30)::int, 1);
  end loop;
  select c into ch from unnest(string_to_array('23456789ABCDEFGHJKMNPQRSTVWXYZ', null)) c
   where public.codigo_carga_valido(p7 || c) limit 1;
  return substr(p7, 1, 4) || '-' || substr(p7, 5, 3) || ch;
end $f$;
grant execute on function pg_temp.cod_novo() to authenticated;

-- 1) Cadastro de apoio (dono do banco).
do $$
declare
  v_admin uuid; v_tenant uuid; v_obra uuid; v_projeto uuid; v_usina uuid; v_trecho uuid;
  v_dosa uuid; v_dosb uuid; v_emp uuid; v_cam uuid; v_term uuid; a text;
  v_hoje date := (now() at time zone 'America/Sao_Paulo')::date;
begin
  select u.id, u.tenant_id into v_admin, v_tenant from public.app_user u where lower(u.email) = lower((select admin_email from _p));
  if v_admin is null then raise exception 'semente: administrador % não encontrado', (select admin_email from _p); end if;
  select o.id, o.projeto_id into v_obra, v_projeto from public.obra o
   where o.tenant_id = v_tenant and o.nome = (select obra_nome from _p) and o.excluido_em is null;
  if v_obra is null then raise exception 'semente: obra % não encontrada', (select obra_nome from _p); end if;

  insert into public.trecho (tenant_id, obra_id, rodovia, km_inicial, km_final, sentido, pista, faixa, latitude, longitude, geom)
  values (v_tenant, v_obra, 'BR-999', 400, 420, 'norte', 'principal', 'faixa_1', -12.0, -38.0, st_setsrid(st_makepoint(-38.0, -12.0), 4326))
  returning id into v_trecho;
  insert into public.malha_marco (tenant_id, projeto_id, rodovia, uf, km, geom)
  values (v_tenant, v_projeto, 'BR-999/BA', 'BA', 410.0, st_setsrid(st_makepoint(-38.0, -12.0), 4326)),
         (v_tenant, v_projeto, 'BR-999/BA', 'BA', 410.1, st_setsrid(st_makepoint(-38.0, -12.0009), 4326));
  insert into public.etapa_obra (tenant_id, obra_id, nome, ordem) values (v_tenant, v_obra, 'Base', 1);

  insert into public.usina (tenant_id, nome, codigo, latitude, longitude, geom)
  values (v_tenant, 'Usina Exemplo', (select usina_codigo from _p), -12.96, -38.49, st_setsrid(st_makepoint(-38.49, -12.96), 4326))
  returning id into v_usina;
  insert into public.usina_obra (tenant_id, usina_id, obra_id) values (v_tenant, v_usina, v_obra);
  insert into public.projeto_dosagem (tenant_id, project_id, numero, tipo_ligante, teor_ligante_alvo, temperatura_alvo, status)
  values (v_tenant, v_projeto, 'DOS-EXEMPLO-A', 'CAP 50/70', 5.0, 160, 'aprovado') returning id into v_dosa;
  insert into public.projeto_dosagem (tenant_id, project_id, numero, tipo_ligante, teor_ligante_alvo, temperatura_alvo, status)
  values (v_tenant, v_projeto, 'DOS-EXEMPLO-B', 'CAP 50/70', 5.0, 160, 'aprovado') returning id into v_dosb;
  insert into public.equipamento (tenant_id, codigo, descricao, data_calibracao, data_validade, tipo)
  values (v_tenant, 'EQ-E2E-01', 'Termômetro de teste', v_hoje - 10, v_hoje + 100, 'termometro') returning id into v_term;
  insert into public.empreiteira (tenant_id, nome) values (v_tenant, 'Empreiteira Exemplo') returning id into v_emp;
  insert into public.obra_empreiteira (tenant_id, obra_id, empreiteira_id, data_inicio, ativa)
  values (v_tenant, v_obra, v_emp, v_hoje - 30, true);
  insert into public.caminhao (tenant_id, empreiteira_id, placa, capacidade_t, capacidade_m3)
  values (v_tenant, v_emp, 'EXE1A23', 20, 12) returning id into v_cam;
  foreach a in array array['frontal', 'traseira', 'lateral'] loop
    insert into public.caminhao_foto (caminhao_id, tenant_id, angulo, storage_key, mime, tamanho_bytes)
    values (v_cam, v_tenant, a, 'x/' || a, 'image/jpeg', 10);
  end loop;
  insert into public.caminhao_motorista (caminhao_id, tenant_id, nome, whatsapp)
  values (v_cam, v_tenant, 'Motorista Exemplo', '5571999990001');

  insert into _r values ('admin', v_admin::text), ('tenant', v_tenant::text), ('obra', v_obra::text), ('trecho', v_trecho::text),
    ('usina', v_usina::text), ('dosagem_a', v_dosa::text), ('dosagem_b', v_dosb::text), ('caminhao', v_cam::text), ('termometro', v_term::text);
end $$;

-- 2) Dois lotes e as saídas de carga, como o administrador do cliente (as mesmas funções da tela da usina).
set local role authenticated;
do $$
declare
  c constant text := '{"role":"authenticated","aud":"authenticated","sub":"%s","app_metadata":{"tenant_id":"%s"}}';
  v_tenant text := (select v from _r where k = 'tenant');
  v_lote_a uuid; v_lote_b uuid; v_lote uuid; i int; sr record; v_cod text; v_min numeric; v_max numeric;
  v_hoje text := to_char(now() at time zone 'America/Sao_Paulo', 'YYYY-MM-DD');
  v_pesos numeric[] := array[10, 7, 9, 6, 8, 5];
begin
  perform set_config('request.jwt.claims', format(c, (select v from _r where k = 'admin'), v_tenant), true);
  select lote_id into v_lote_a from public.abrir_lote((select v::uuid from _r where k = 'usina'), (select v::uuid from _r where k = 'dosagem_a'));
  select lote_id into v_lote_b from public.abrir_lote((select v::uuid from _r where k = 'usina'), (select v::uuid from _r where k = 'dosagem_b'));
  insert into _r values ('lote_a', v_lote_a::text), ('lote_b', v_lote_b::text);
  -- faixa de temperatura da mistura: o ponto médio (160 ± 5 pelo traço) vale na saída e na chegada
  reset role; set local role postgres;
  select f.min_c, f.max_c into v_min, v_max from public.faixa_temperatura_saida((select v::uuid from _r where k = 'dosagem_a'), (select v::uuid from _r where k = 'obra')) f;
  set local role authenticated;
  perform set_config('request.jwt.claims', format(c, (select v from _r where k = 'admin'), v_tenant), true);
  insert into _r values ('temperatura', ((v_min + v_max) / 2)::text);
  for i in 1..(select cargas from _p) loop
    v_lote := case when i % 2 = 1 then v_lote_a else v_lote_b end;
    v_cod := pg_temp.cod_novo();
    select * into sr from public.registrar_saida(v_lote, (select v::uuid from _r where k = 'caminhao'), (select v::uuid from _r where k = 'obra'),
      'BR-999', 410.05, 'norte', 'faixa_1', v_pesos[i], (v_min + v_max) / 2, (select v::uuid from _r where k = 'termometro'),
      v_tenant || '/saida/x/termometro.jpg', 'image/jpeg', 'TK-' || replace(v_cod, '-', '') , array[v_cod],
      p_gps_lat => -12.96, p_gps_lng => -38.49, p_gps_precisao_m => 8, p_gps_lido_em => now(),
      p_foto_caminhao_key => v_tenant || '/saida/x/cam.jpg', p_foto_caminhao_original_key => v_tenant || '/saida/x/cam-orig.jpg',
      p_foto_caminhao_mime => 'image/jpeg');
    insert into _r values ('codigo_' || i, sr.saida_codigo), ('lote_da_carga_' || i, v_lote::text), ('peso_da_carga_' || i, v_pesos[i]::text),
                          ('status_da_carga_' || i, sr.saida_status || '/' || sr.saida_localizacao);
  end loop;
end $$;

-- 3) As primeiras `previas` cargas já descarregadas pelo apontador 1, todas na mesma aplicação aberta (a 1ª descarga a abre).
do $$
declare
  c constant text := '{"role":"authenticated","aud":"authenticated","sub":"%s","app_metadata":{"tenant_id":"%s"}}';
  v_tenant text := (select v from _r where k = 'tenant');
  v_ap1 uuid; i int; dr record; v_aplic uuid := gen_random_uuid(); v_t numeric := (select v::numeric from _r where k = 'temperatura');
begin
  if (select previas from _p) = 0 then return; end if;
  reset role; set local role postgres;
  select id into v_ap1 from public.app_user where lower(email) = lower((select ap1_email from _p));
  if v_ap1 is null then raise exception 'semente: apontador 1 não encontrado'; end if;
  set local role authenticated;
  perform set_config('request.jwt.claims', format(c, v_ap1::text, v_tenant), true);
  for i in 1..(select previas from _p) loop
    select * into dr from public.registrar_descarga(gen_random_uuid(), (select v::uuid from _r where k = 'obra'),
      (select v from _r where k = 'codigo_' || i), 'BR-999', 410.05, 'faixa_1', v_t, (select v::uuid from _r where k = 'termometro'),
      v_tenant || '/descarga/x/termometro.jpg', 'image/jpeg', v_tenant || '/descarga/x/descarga.jpg', 'image/jpeg',
      now(), -12.00045, -38.0, 5, now(),
      v_aplic, (select v::uuid from _r where k = 'trecho'), 'manutencao_corretiva', 50, 'capa', null, null, null, array['faixa_1']);
    insert into _r values ('descarga_' || i, dr.descarga_id::text), ('status_descarga_' || i, dr.descarga_status || '/' || coalesce(dr.descarga_localizacao, '-') || '/' || coalesce(array_to_string(dr.descarga_conferencia, ','), ''));
  end loop;
  insert into _r values ('aplicacao', v_aplic::text);
end $$;

reset role;
select json_object_agg(k, v)::text from _r;
commit;
