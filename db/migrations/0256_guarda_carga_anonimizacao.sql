-- 0256 — prazo de guarda das cargas: cada cliente define o seu; vencido, a localização e o contato do motorista somem.
--
-- Decisão do dono: o prazo é de cada cliente, sem valor padrão. Sem prazo definido, nada é anonimizado e o administrador vê o aviso na tela.
--
-- O que muda:
--   1. `tenant.guarda_carga_anos` e `tenant.guarda_carga_desde`. Só `guarda_carga_definir` grava; o administrador do cliente a chama.
--   2. `saida_carga.anonimizada_em` e `descarga_carga.anonimizada_em`: quando a localização foi apagada.
--   3. `anonimizar_cargas_vencidas()`: a rotina diária. Só o dono do banco executa; quem dispara é o aplicativo (lib/lgpd/guarda_carga_rotina.ts).
--      - espera 7 dias depois de definir ou mudar o prazo, para dar tempo de corrigir um engano. Retirar o prazo vale na hora;
--      - conta o prazo da data e hora da carga;
--      - apaga a posição lida pelo celular na saída e na descarga (latitude, longitude, precisão, distância e hora da leitura);
--      - apaga nome e telefone do motorista copiados na saída, e o cadastro do motorista do caminhão parado há mais tempo que o prazo;
--      - mascara os mesmos campos no histórico. Nenhuma linha de carga nem de histórico é apagada.
--      Ficam: o resultado da conferência ("conforme", "fora"), o destino, o peso, as temperaturas e as fotos carimbadas.
--   4. `rotinas_situacao` ganha `guarda_carga`, para o alarme.
--
-- O aplicativo anterior continua funcionando com este banco. A anonimização não tem volta: o dado apagado só existe em cópia de segurança.
-- Desfazer: recriar `rotinas_situacao` como na 0243 e `fn_descarga_atualiza_aplicacao` como na 0001, e apagar as duas funções novas. As colunas podem ficar.
-- Teste: C1596 em diante de db/tests/rls_isolation_test.sql.

set local lock_timeout = '5s';

-- ---------------------------------------------------------------------------
-- 1. O prazo de cada cliente
-- ---------------------------------------------------------------------------

alter table public.tenant
  add column guarda_carga_anos smallint,
  add column guarda_carga_desde timestamptz,
  add constraint tenant_guarda_carga_ck check (
    (guarda_carga_anos is null and guarda_carga_desde is null)
    or (guarda_carga_anos is not null and guarda_carga_anos between 1 and 60 and guarda_carga_desde is not null));
comment on column public.tenant.guarda_carga_anos is 'Anos, contados da data da carga, até apagar localização e contato do motorista. Nulo: nada é apagado. 0256.';
comment on column public.tenant.guarda_carga_desde is 'Quando o prazo atual foi definido. A rotina só age 7 dias depois. 0256.';

create function public.guarda_carga_definir(p_anos integer) returns void
    language plpgsql volatile security definer
    set search_path to 'public'
    as $$
declare
  v_tenant uuid := public.current_tenant_id();
begin
  if v_tenant is null or not public.is_tenant_admin() then
    raise exception 'só o administrador do cliente define o prazo de guarda' using errcode = '42501';
  end if;
  if p_anos is not null and p_anos not between 1 and 60 then
    raise exception 'o prazo de guarda vai de 1 a 60 anos' using errcode = '22023';
  end if;
  -- O mesmo valor não muda nada: gravar de novo não recomeça a espera de 7 dias.
  update public.tenant
     set guarda_carga_anos = p_anos, guarda_carga_desde = case when p_anos is not null then now() end
   where id = v_tenant and guarda_carga_anos is distinct from p_anos;
end $$;
revoke all on function public.guarda_carga_definir(integer) from public, anon, authenticated;
grant execute on function public.guarda_carga_definir(integer) to authenticated;
comment on function public.guarda_carga_definir(integer) is 'Define (ou retira, com nulo) o prazo de guarda das cargas do próprio cliente. 0256.';

-- ---------------------------------------------------------------------------
-- 2. A marca na carga
-- ---------------------------------------------------------------------------

alter table public.saida_carga add column anonimizada_em timestamptz;
alter table public.descarga_carga add column anonimizada_em timestamptz;
comment on column public.saida_carga.anonimizada_em is 'Quando a localização e o contato do motorista foram apagados pelo prazo de guarda. 0256.';
comment on column public.descarga_carga.anonimizada_em is 'Quando a localização foi apagada pelo prazo de guarda. 0256.';

-- A da 0001, menos num caso: apagar a localização pelo prazo não conta como mudança da aplicação.
create or replace function public.fn_descarga_atualiza_aplicacao() returns trigger
    language plpgsql security definer
    set search_path to 'public'
    as $$
begin
  if tg_op = 'UPDATE' and new.anonimizada_em is distinct from old.anonimizada_em then
    return null;
  end if;
  update public.aplicacao_cbuq set atualizado_em = now()
   where id in (case when tg_op <> 'DELETE' then new.aplicacao_id end,
                case when tg_op <> 'INSERT' then old.aplicacao_id end);
  return null;
end $$;

-- ---------------------------------------------------------------------------
-- 3. A rotina
-- ---------------------------------------------------------------------------

-- Nulo: ainda não é hora. `p_lote`: quantas cargas de cada tipo por chamada; se sobrar, a chamada seguinte continua.
create function public.anonimizar_cargas_vencidas(p_lote integer default 5000) returns jsonb
    language plpgsql volatile security definer
    set search_path to 'public'
    as $$
declare
  c_intervalo constant interval := interval '23 hours';
  c_mascara constant jsonb := '{"gps_lat": null, "gps_lng": null, "gps_precisao_m": null, "gps_distancia_m": null, "gps_lido_em": null}';
  v_pegou boolean;
  v_saidas uuid[];
  v_descargas uuid[];
  v_motoristas integer;
  v_cadastros integer;
  v_historico integer;
  v_contagens jsonb;
begin
  -- Trava igual à de `limpar_protecao_acesso` (0192): uma instância por vez e uma volta a cada 23 horas.
  insert into public.limpeza_controle (nome, ultima_em) values ('guarda_carga', 'epoch') on conflict (nome) do nothing;
  update public.limpeza_controle set ultima_em = now()
   where nome = 'guarda_carga' and ultima_em <= now() - c_intervalo
  returning true into v_pegou;
  if v_pegou is null then
    return null;
  end if;

  with alvo as (
    select s.id from public.saida_carga s join public.tenant t on t.id = s.tenant_id
     where s.anonimizada_em is null and t.guarda_carga_desde <= now() - interval '7 days'
       and s.data_hora < now() - make_interval(years => t.guarda_carga_anos)
     limit p_lote
  ), feito as (
    update public.saida_carga s
       set gps_lat = null, gps_lng = null, gps_precisao_m = null, gps_distancia_m = null, gps_lido_em = null, anonimizada_em = now()
      from alvo where s.id = alvo.id
    returning s.id
  ) select coalesce(array_agg(id), '{}') into v_saidas from feito;

  with alvo as (
    select d.id from public.descarga_carga d join public.tenant t on t.id = d.tenant_id
     where d.anonimizada_em is null and t.guarda_carga_desde <= now() - interval '7 days'
       and d.data_hora < now() - make_interval(years => t.guarda_carga_anos)
     limit p_lote
  ), feito as (
    update public.descarga_carga d
       set gps_lat = null, gps_lng = null, gps_precisao_m = null, gps_distancia_m = null, gps_lido_em = null, anonimizada_em = now()
      from alvo where d.id = alvo.id
    returning d.id
  ) select coalesce(array_agg(id), '{}') into v_descargas from feito;

  delete from public.saida_carga_motorista where saida_id = any (v_saidas);
  get diagnostics v_motoristas = row_count;

  delete from public.caminhao_motorista m using public.tenant t
   where t.id = m.tenant_id and t.guarda_carga_desde <= now() - interval '7 days'
     and m.atualizado_em < now() - make_interval(years => t.guarda_carga_anos)
     and not exists (select 1 from public.saida_carga s
                      where s.caminhao_id = m.caminhao_id and s.data_hora >= now() - make_interval(years => t.guarda_carga_anos));
  get diagnostics v_cadastros = row_count;

  -- Depois do update: a linha de histórico que ele mesmo gerou também guarda a posição antiga em `antes`.
  update public.auditoria a set antes = a.antes || c_mascara, depois = a.depois || c_mascara
   where (a.entidade_tipo = 'saida_carga' and a.entidade_id = any (v_saidas))
      or (a.entidade_tipo = 'descarga_carga' and a.entidade_id = any (v_descargas));
  get diagnostics v_historico = row_count;

  v_contagens := jsonb_build_object('saidas', cardinality(v_saidas), 'descargas', cardinality(v_descargas),
    'motoristas', v_motoristas, 'cadastros', v_cadastros, 'historico', v_historico);
  -- Lote cheio: libera a próxima chamada em vez de esperar o dia seguinte.
  update public.limpeza_controle
     set contagens = v_contagens,
         ultima_em = case when cardinality(v_saidas) >= p_lote or cardinality(v_descargas) >= p_lote then now() - c_intervalo else now() end
   where nome = 'guarda_carga';
  return v_contagens;
end $$;
revoke all on function public.anonimizar_cargas_vencidas(integer) from public, anon, authenticated;
comment on function public.anonimizar_cargas_vencidas(integer) is
  'Rotina diária: apaga localização e contato do motorista das cargas que passaram do prazo de guarda do cliente. Devolve só contagens. 0256.';

-- O alarme conta a partir de agora: o aplicativo que dispara a rotina sobe depois deste banco.
insert into public.limpeza_controle (nome, ultima_em) values ('guarda_carga', now());

-- ---------------------------------------------------------------------------
-- 4. O alarme
-- ---------------------------------------------------------------------------

-- A mesma da 0243 mais o prazo de guarda ('parada': nenhuma volta nas últimas 26 horas; a rotina é diária).
create or replace function public.rotinas_situacao() returns jsonb
    language sql stable security definer
    set search_path to 'public'
    as $$
  select jsonb_build_object(
    'aviso_prazo_nc', case
      when not exists (select 1 from public.limpeza_controle where nome = 'nc_aviso_prazo' and ultima_em > now() - interval '3 hours')
        then 'parada'
      when exists (select 1 from public.nc_aviso_prazo n
                     join public.tarefa t on t.id = n.tarefa_id and t.data_fim_planejada = n.prazo and t.excluido_em is null
                      and t.etapa_nc not in ('encerrada', 'cancelada')
                    where n.enviado_em is null and n.criado_em between now() - interval '7 days' and now() - interval '3 hours')
        then 'com_falha'
      else 'ok' end,
    'resumo_semanal_nc', case
      when not exists (select 1 from public.limpeza_controle where nome = 'nc_resumo_semanal' and ultima_em > now() - interval '3 hours')
        then 'parada'
      when exists (select 1 from public.nc_resumo_semanal
                    where enviado_em is null and criado_em between now() - interval '7 days' and now() - interval '3 hours')
        then 'com_falha'
      else 'ok' end,
    'guarda_carga', case
      when not exists (select 1 from public.limpeza_controle where nome = 'guarda_carga' and ultima_em > now() - interval '26 hours')
        then 'parada'
      else 'ok' end)
$$;

comment on table public.limpeza_controle is
  'Última volta de cada rotina automática e as contagens dela (0192, 0238, 0243, 0256). Só contagens, nenhum identificador.';
