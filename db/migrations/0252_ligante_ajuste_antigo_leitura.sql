-- 0252 — o ajuste antigo de estoque de ligante vira histórico, só leitura.
--
-- O estoque antigo somava as notas fiscais e aceitava ajuste à mão, por obra. A conta de ligante da usina (0249 a 0251) tomou o lugar dele: só a chegada
-- confirmada entra, e a diferença se acerta na medição do tanque. Duas formas de acertar o mesmo estoque dariam dois saldos.
--
-- O que muda:
--   · `ligante_ajuste_estoque`: ninguém insere, muda ou apaga pela API. Quem já lia continua lendo; nenhuma linha é apagada.
--   · `restaurar_versao` deixa de aceitar essa tabela: restaurar uma versão antiga seria uma escrita por outra porta. O resto do corpo é o da 0202, sem mudança.
--   · `vw_estoque_ligante_saldo` e `vw_estoque_tanque_saldo` ficam: o aplicativo publicado ainda lê as duas até ser trocado. Saem em outra migration.
--
-- Entre aplicar esta e publicar o aplicativo novo, o botão antigo de ajuste responde "acesso negado". Nada se perde.
-- Desfazer: devolver o grant de escrita, a política `lae_write` da 0001 e o corpo da 0202.
-- Teste: C64 a C68 e C1572 de db/tests/rls_isolation_test.sql.

set local lock_timeout = '5s';

revoke insert, update, delete on table public.ligante_ajuste_estoque from authenticated;
drop policy lae_write on public.ligante_ajuste_estoque;
comment on table public.ligante_ajuste_estoque is
  'Histórico, só leitura desde a 0252: ajustes à mão do estoque antigo de ligante, por obra. O saldo atual é o da conta da usina (ligante_conta).';

create or replace function public.restaurar_versao(p_entidade_tipo text, p_entidade_id uuid, p_auditoria_id uuid, p_capturado_lat numeric default null::numeric, p_capturado_lng numeric default null::numeric) returns void
    language plpgsql security definer
    set search_path to 'public'
    as $$
declare
  v_tenant      uuid := public.current_tenant_id();
  v_obra        uuid;
  v_max         int;
  v_snapshot    jsonb;
  v_set_parts   text[] := array[]::text[];
  v_key         text;
  v_udt         text;
  v_linhas      bigint;
  v_per         uuid;
  v_per_status  text;
  v_geo         boolean := false;
begin
  if v_tenant is null then
    raise exception 'Sessão inválida.' using errcode = '28000';
  end if;

  if p_entidade_tipo not in (
    'nota_fiscal','lote_usinagem','ensaio','ensaio_campo','trecho',
    'aplicacao_cbuq','producao_etapa','tarefa','equipamento',
    'pavimento_dimensionamento',
    'fresagem_registro','estoque_pilha'
    -- ampliar só quando cada tabela existente for retrofitada (backlog)
  ) then
    raise exception 'Entidade % não suporta restauro.', p_entidade_tipo using errcode = '42501';
  end if;

  select a.obra_id, a.depois into v_obra, v_snapshot
    from public.auditoria a
   where a.id = p_auditoria_id
     and a.entidade_tipo = p_entidade_tipo
     and a.entidade_id = p_entidade_id
     and a.tenant_id = v_tenant
     and a.acao = 'UPDATE';

  if v_snapshot is null then
    raise exception 'Versão não encontrada.' using errcode = 'P0002';
  end if;

  -- reserva para tabela sem obra_id (equipamento).
  if exists (
    select 1 from information_schema.columns c
     where c.table_schema = 'public' and c.table_name = p_entidade_tipo
       and c.column_name = 'obra_id'
  ) then
    execute format('select obra_id from public.%I where id = %L and tenant_id = %L',
                   p_entidade_tipo, p_entidade_id, v_tenant)
       into v_obra;
    get diagnostics v_linhas = row_count;
    if v_linhas = 0 then
      raise exception 'Registro não encontrado.' using errcode = 'P0002';
    end if;
  end if;

  if not (public.is_tenant_admin() or public.user_is_gestor_for_obra(v_obra)) then
    raise exception 'Acesso negado ao restauro.' using errcode = '42501';
  end if;

  select coalesce(max_versoes_restauraveis, 2) into v_max
    from public.tenant where id = v_tenant;

  if not exists (
    select 1 from (
      select id from public.auditoria
       where entidade_tipo = p_entidade_tipo and entidade_id = p_entidade_id
         and tenant_id = v_tenant and acao = 'UPDATE'
       order by ts desc limit v_max
    ) janela where janela.id = p_auditoria_id
  ) then
    raise exception 'Versão fora da janela de restauro (últimas % versões).', v_max using errcode = '22023';
  end if;

  if p_entidade_tipo = 'producao_etapa' then
    for v_per in
      select distinct x from unnest(array[
        (select pe.periodo_medicao_id from public.producao_etapa pe where pe.id = p_entidade_id and pe.tenant_id = v_tenant),
        nullif(v_snapshot->>'periodo_medicao_id', '')::uuid
      ]) x where x is not null
    loop
      select p.status into v_per_status from public.periodo_medicao p where p.id = v_per;
      if v_per_status is distinct from 'aberto' then
        raise exception 'Período de medição % (ou não visível): a produção não pode ser restaurada. Reabra o período.',
          coalesce(v_per_status, 'não encontrado') using errcode = '23514';
      end if;
    end loop;
  end if;

  if p_entidade_tipo = 'aplicacao_cbuq' then
    for v_per in
      select distinct x from unnest(array[
        (select ap.periodo_medicao_id from public.aplicacao_cbuq ap where ap.id = p_entidade_id and ap.tenant_id = v_tenant),
        nullif(v_snapshot->>'periodo_medicao_id', '')::uuid
      ]) x where x is not null
    loop
      perform pg_advisory_xact_lock_shared(hashtextextended(v_per::text, 0));
      select p.status into v_per_status from public.periodo_medicao p where p.id = v_per;
      if v_per_status is distinct from 'aberto' then
        raise exception 'Período de medição % (ou não visível): a aplicação não pode ser restaurada. Reabra o período.',
          coalesce(v_per_status, 'não encontrado') using errcode = 'PM001';
      end if;
    end loop;
  end if;

  -- A localização enviada só vale quando há lat ou lng e a tabela tem as colunas; então ela substitui a do snapshot.
  v_geo := (p_capturado_lat is not null or p_capturado_lng is not null) and exists (
    select 1 from information_schema.columns
     where table_schema = 'public' and table_name = p_entidade_tipo
       and column_name = 'capturado_lat'
  );

  for v_key, v_udt in
    select c.column_name, c.udt_name
      from information_schema.columns c
     where c.table_schema = 'public' and c.table_name = p_entidade_tipo
       and c.column_name in (select jsonb_object_keys(v_snapshot))
       and c.column_name not in ('id','tenant_id','obra_id','project_id','criado_por','criado_em')
       and not (v_geo and c.column_name in ('capturado_lat','capturado_lng'))
  loop
    -- 0202: tipo lista (udt `_text`) com JSON de lista no snapshot: remonta a lista; o resto segue como era.
    v_set_parts := v_set_parts || case
      when left(v_udt, 1) = '_' and jsonb_typeof(v_snapshot->v_key) = 'array'
        then format('%I = array(select jsonb_array_elements_text(%L::jsonb))::%s', v_key, v_snapshot->v_key, ltrim(v_udt, '_') || '[]')
      else format('%I = %L::%s', v_key, v_snapshot->>v_key, v_udt) end;
  end loop;

  if v_geo then
    v_set_parts := v_set_parts || format('capturado_lat = %L::numeric', p_capturado_lat);
    v_set_parts := v_set_parts || format('capturado_lng = %L::numeric', p_capturado_lng);
  end if;

  if array_length(v_set_parts, 1) is null then
    raise exception 'Nada para restaurar.' using errcode = 'P0001';
  end if;

  execute format(
    'update public.%I set %s where id = %L and tenant_id = %L',
    p_entidade_tipo, array_to_string(v_set_parts, ', '), p_entidade_id, v_tenant
  );
end $$;
