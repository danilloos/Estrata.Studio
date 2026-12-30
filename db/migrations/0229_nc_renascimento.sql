-- 0229_nc_renascimento: a não conformidade (NC) de uma ficha reprovada pode nascer de novo depois de terminar.
--
-- Defeito: o índice único `ux_tarefa_origem_obra` (cliente, obra, origem_tipo, origem_id) vale para toda tarefa, e a NC
-- encerrada ou cancelada é final (gatilho). A ficha reprovada outra vez, depois de a NC terminar, ficava sem NC para tratar:
-- o aplicativo reaproveitava a NC terminada e o índice impedia criar outra.
--
-- Regras (decisões do dono):
--   * NC encerrada e NC cancelada nunca mudam de estado (o gatilho `tarefa_nc_antes_update` segue como está nesse ponto).
--   * Encerrada e a mesma ficha é reprovada de novo: nasce OUTRA NC, ligada à antiga.
--   * Cancelada: outra só nasce se algum valor medido da ficha mudou desde o cancelamento. Quem decide é o aplicativo,
--     comparando `ficha_medidas_hash` (esta migration) com a marca que o cancelamento gravou em `tarefa_nc.ficha_medidas_hash`.
--   * Só uma NC NÃO terminada por origem (trava única no banco, vale só para as não terminadas). Tarefa que não é NC
--     mantém exatamente o índice de antes.
--
-- O que muda:
--   1. `ux_tarefa_origem_obra` passa a ignorar a NC encerrada ou cancelada. Predicado novo: o de antes E (não é NC OU a NC não terminou).
--      Nenhuma função do banco usa `ON CONFLICT` nesse índice (conferido); as funções que abrem NC por carga e descarga usam
--      um `origem_id` próprio de cada ocorrência.
--   2. `tarefa_nc` ganha: `nc_anterior_id` (a NC terminada que esta substitui; mesma obra e mesmo cliente garantidos por
--      chave estrangeira composta), `cancelado_por`, `cancelado_em` e `ficha_medidas_hash`. Quem encerrou e quando já estão em
--      `verificado_por` e `verificado_em`. A ligação é gravada pelo gatilho de criação (ninguém a escolhe) e nenhum papel do
--      aplicativo tem permissão de escrita nessas colunas (só as já liberadas na 0001 seguem liberadas).
--   3. `tarefa_nc_depois_insert` liga a NC nova à última NC terminada da mesma origem. `tarefa_nc_antes_update` grava quem
--      cancelou, quando e a marca dos valores medidos da ficha no momento do cancelamento.
--   4. `ficha_medidas_hash(ficha)`: marca (md5) dos valores medidos de `ficha_en_saio.resultado_bruto`. Vale o jsonb (a ordem das
--      chaves não conta); entram números e números escritos como texto (com ponto ou vírgula, 160 = "160" = " 160,0 "), tabelas e
--      listas; saem texto livre e valor nulo.
--      SECURITY INVOKER: quem não vê a ficha recebe nulo.
--   5. Trilha de auditoria em `tarefa_nc` (`fn_auditoria_tarefa_nc`, como a `fn_auditoria`, com a NC como entidade). A leitura
--      continua fechada pela política `so_admin_ou_historico_visivel` da 0179: só o administrador do cliente lê; `tarefa_nc`
--      NÃO entra na lista de históricos visíveis a quem não é administrador. Nenhuma linha de auditoria é apagada ou alterada.
--
-- Limites conhecidos: a NC que tem sucessora não pode ser apagada de verdade (a chave estrangeira recusa; a exclusão do aplicativo
-- é lógica, por `excluido_em`). Cancelamento feito antes desta migration não guarda a marca nem quem cancelou: a ficha reprovada de
-- novo abre uma NC nova (deixar um problema sem tratamento é pior que uma NC a mais).
-- Desfazer: recolocar o índice com o predicado da 0001, apagar o gatilho `trg_audit_tarefa_nc`, as funções `fn_auditoria_tarefa_nc`
-- e `ficha_medidas_hash`, as quatro colunas e o índice `ux_tarefa_id_tenant_obra`, e restaurar as duas funções de gatilho da 0001.
-- Teste: C1380 a C1387 de db/tests/rls_isolation_test.sql e db/tests/nc_renascimento_test.sh.

-- 1. Colunas de `tarefa_nc` e a ligação entre NC (mesma obra e mesmo cliente por chave composta).
create unique index ux_tarefa_id_tenant_obra on public.tarefa (id, tenant_id, obra_id);

alter table public.tarefa_nc
  add column nc_anterior_id uuid,
  add column cancelado_por uuid,
  add column cancelado_em timestamp with time zone,
  add column ficha_medidas_hash text;

alter table public.tarefa_nc
  add constraint tarefa_nc_anterior_fk foreign key (nc_anterior_id, tenant_id, obra_id)
    references public.tarefa (id, tenant_id, obra_id),
  add constraint tarefa_nc_anterior_propria_check check (nc_anterior_id is distinct from tarefa_id),
  add constraint tarefa_nc_cancelado_por_fkey foreign key (cancelado_por) references public.app_user (id) on delete set null;

create index ix_tarefa_nc_anterior on public.tarefa_nc (nc_anterior_id) where nc_anterior_id is not null;

comment on column public.tarefa_nc.nc_anterior_id is 'NC terminada (encerrada ou cancelada) da mesma origem que esta substitui; gravada pelo gatilho de criação.';
comment on column public.tarefa_nc.ficha_medidas_hash is 'Marca dos valores medidos da ficha no momento do cancelamento (ficha_medidas_hash); decide se a reprovação seguinte abre outra NC.';

-- 2. Marca dos valores medidos da ficha.
create or replace function public.ficha_medidas_hash(p_ficha text) returns text
    language sql stable security invoker
    set search_path to 'public'
    as $$
  select md5(coalesce((
           select jsonb_object_agg(e.key,
                    case jsonb_typeof(e.value)
                      when 'string' then to_jsonb(trim_scale(replace(btrim(e.value #>> '{}'), ',', '.')::numeric))
                      when 'number' then to_jsonb(trim_scale((e.value #>> '{}')::numeric))
                      else e.value
                    end)
             from jsonb_each(f.resultado_bruto) e
            where case jsonb_typeof(e.value)
                    when 'null' then false
                    when 'string' then btrim(e.value #>> '{}') ~ '^-?[0-9]+([.,][0-9]+)?$'
                    else true
                  end), '{}'::jsonb)::text)
    from public.ficha_en_saio f
   where f.id::text = p_ficha
$$;

revoke all on function public.ficha_medidas_hash(text) from public, anon;
grant execute on function public.ficha_medidas_hash(text) to authenticated;

-- 3. O índice único por origem deixa de valer para a NC terminada.
drop index public.ux_tarefa_origem_obra;
create unique index ux_tarefa_origem_obra on public.tarefa using btree (tenant_id, obra_id, origem_tipo, origem_id)
  where origem_id is not null and excluido_em is null
    and (origem_tipo <> 'nc' or etapa_nc <> all (array['encerrada', 'cancelada']));

-- 4. A NC nova liga-se à última NC terminada da mesma origem.
create or replace function public.tarefa_nc_depois_insert() returns trigger
    language plpgsql security definer
    set search_path to ''
    as $$
declare
  v_anterior uuid;
begin
  if new.origem_id is not null then
    select t.id into v_anterior
      from public.tarefa t
     where t.tenant_id = new.tenant_id and t.obra_id = new.obra_id
       and t.origem_tipo = 'nc' and t.origem_id = new.origem_id
       and t.id <> new.id and t.excluido_em is null
       and t.etapa_nc in ('encerrada', 'cancelada')
     order by t.criado_em desc, t.id desc
     limit 1;
  end if;
  insert into public.tarefa_nc (tarefa_id, tenant_id, obra_id, origem_nc, nc_anterior_id)
  values (new.id, new.tenant_id, new.obra_id,
          case when new.origem_id is not null then 'ficha_reprovada' else 'outra' end,
          v_anterior)
  on conflict (tarefa_id) do nothing;
  return new;
end
$$;

-- 5. O cancelamento grava quem cancelou, quando e a marca dos valores medidos da ficha (igual à 0001 no resto).
create or replace function public.tarefa_nc_antes_update() returns trigger
    language plpgsql security definer
    set search_path to ''
    as $$
declare
  v_uid   uuid := auth.uid();
  v_seq   constant text[] := array['aberta','disposicao','analise_causa','acao_corretiva','verificacao_eficacia','encerrada'];
  v_de    int;
  v_para  int;
  v_ok    boolean;
  v_hash  text;
  nc      public.tarefa_nc%rowtype;
begin
  if new.etapa_nc is not distinct from old.etapa_nc then
    -- Fora do fluxo de etapa o status não se mexe à mão (ficaria fora da etapa).
    if new.status is distinct from old.status then
      raise exception 'O status da NC segue a etapa: mude a etapa, não o status.'
        using errcode = '23514';
    end if;
    return new;
  end if;

  if old.etapa_nc in ('encerrada','cancelada') then
    raise exception 'NC % não pode mais ser movida.', old.etapa_nc using errcode = '23514';
  end if;
  v_de   := array_position(v_seq, old.etapa_nc);
  v_para := array_position(v_seq, new.etapa_nc);
  v_ok := case
    when new.etapa_nc = 'cancelada' then true
    when v_para is null then false
    else v_para = v_de + 1 or v_para < v_de end;
  if not v_ok then
    raise exception 'Movimento de etapa não permitido (% → %).', old.etapa_nc, new.etapa_nc
      using errcode = '23514';
  end if;

  if v_uid is not null and not public.pode_mover_nc(new.id) then
    raise exception 'Só o responsável pela NC, o gestor da obra ou o admin movem a NC.'
      using errcode = '42501';
  end if;

  select * into nc from public.tarefa_nc where tarefa_id = new.id for update;
  if not found then
    raise exception 'NC sem registro de tratamento.' using errcode = '23514';
  end if;

  if new.etapa_nc = 'cancelada' then
    if v_uid is not null and not public.pode_gerir_nc(new.obra_id) then
      raise exception 'Só o gestor da obra ou o admin cancelam a NC.' using errcode = '42501';
    end if;
    if length(btrim(coalesce(nc.motivo_cancelamento, ''))) = 0 then
      raise exception 'Informe o motivo do cancelamento.' using errcode = '23514';
    end if;
    -- Marca dos valores medidos da ficha de origem (nula se a origem não é uma ficha do mesmo cliente e obra).
    select public.ficha_medidas_hash(f.id::text) into v_hash
      from public.ficha_en_saio f
     where f.id::text = new.origem_id and f.tenant_id = new.tenant_id and f.obra_id = new.obra_id;
    update public.tarefa_nc set cancelado_por = v_uid, cancelado_em = now(), ficha_medidas_hash = v_hash
     where tarefa_id = new.id;
  elsif v_para > v_de then
    if old.etapa_nc = 'disposicao' and nc.disposicao is null then
      raise exception 'Registre a disposição antes de avançar.' using errcode = '23514';
    end if;
    if old.etapa_nc = 'analise_causa' and length(btrim(coalesce(nc.causa_raiz, ''))) = 0 then
      raise exception 'Registre a causa raiz antes de avançar.' using errcode = '23514';
    end if;
    if old.etapa_nc = 'acao_corretiva' and length(btrim(coalesce(nc.acao_corretiva, ''))) = 0 then
      raise exception 'Registre a ação corretiva antes de avançar.' using errcode = '23514';
    end if;
    if new.etapa_nc = 'encerrada' then
      if v_uid is not null and not public.pode_gerir_nc(new.obra_id) then
        raise exception 'Só o gestor da obra ou o admin encerram a NC.' using errcode = '42501';
      end if;
      if not nc.migrada and length(btrim(coalesce(nc.evidencia_eficacia, ''))) = 0 then
        raise exception 'Registre a evidência de eficácia para encerrar.' using errcode = '23514';
      end if;
      update public.tarefa_nc set verificado_por = v_uid, verificado_em = now()
       where tarefa_id = new.id;
      new.data_conclusao := coalesce(new.data_conclusao, (now() at time zone 'America/Sao_Paulo')::date);
      new.concluida_por := v_uid;
    end if;
  end if;

  new.status := case new.etapa_nc
    when 'aberta'    then 'aberta'
    when 'encerrada' then 'concluida'
    when 'cancelada' then 'cancelada'
    else 'em_andamento' end;
  return new;
end
$$;

-- 6. Trilha de auditoria de `tarefa_nc` (a chave da tabela é `tarefa_id`; `fn_auditoria` leria `id` e gravaria a entidade nula).
create or replace function public.fn_auditoria_tarefa_nc() returns trigger
    language plpgsql security definer
    set search_path to 'public'
    as $$
declare
  v_new jsonb := case when tg_op <> 'DELETE' then to_jsonb(new) end;
  v_old jsonb := case when tg_op <> 'INSERT' then to_jsonb(old) end;
begin
  insert into public.auditoria (tenant_id, obra_id, user_id, acao, entidade_tipo, entidade_id, antes, depois)
  values (coalesce(new.tenant_id, old.tenant_id), coalesce(new.obra_id, old.obra_id), auth.uid(), tg_op, tg_table_name,
          coalesce(new.tarefa_id, old.tarefa_id), v_old, v_new);
  return coalesce(new, old);
end $$;
revoke all on function public.fn_auditoria_tarefa_nc() from public, anon, authenticated;

create trigger trg_audit_tarefa_nc after insert or delete or update on public.tarefa_nc
  for each row execute function public.fn_auditoria_tarefa_nc();
