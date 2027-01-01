-- 0263_usina_e_obra: quatro regras da usina e da obra (DECISÃO-525, itens 8, 9, 10 e 11; 2027-01-01).
--
-- 1. Só receita aprovada abre lote (código RC001).
-- 2. Obra pausada ou encerrada recusa lançamento novo (código OB001). O que já começou termina: a carga que saiu descarrega e vira
--    aplicação, a ficha da amostra colhida, do concreto moldado e do ensaio repetido de uma NC nasce, e a NC segue até o fim.
--    Edição de registro existente não muda. O reenvio do que o celular já gravou passa (o registro com o mesmo id já existe).
--    O que o celular registrou sem internet antes da parada e chega depois entra, com marca em lancamento_atrasado (DECISÃO-527,
--    resposta 19). A hora do celular vem no cabeçalho X-Registrado-Em do pedido; sem ele, ou com hora inválida, a regra é recusar.
-- 3. A NC de carga retida ou recusada só encerra depois de encerrada a retenção ou a recusa.
-- 4. vw_lote_massa: por lote e obra, a massa aplicada e a devolvida da pista, em separado.
--
-- Os códigos próprios deixam o aplicativo escolher a frase sem ler o texto da mensagem.
-- Teste: C1619 a C1623 e C1625 de db/tests/rls_isolation_test.sql.

create or replace function public.abrir_lote(p_usina uuid, p_dosagem uuid, p_data date DEFAULT NULL::date) RETURNS TABLE(lote_id uuid, lote_codigo text)
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $_$
declare
  v_tenant uuid := public.current_tenant_id();
  v_uid uuid := auth.uid();
  v_codigo text;
  v_nome text;
  v_data date;
  v_prefixo text;
  v_n int;
  v_id uuid;
  v_novo text;
begin
  if v_tenant is null or v_uid is null then
    raise exception 'Sessão não confirmada.' using errcode = '28000';
  end if;
  select u.codigo, u.nome into v_codigo, v_nome
    from public.usina u
   where u.id = p_usina and u.tenant_id = v_tenant and u.excluido_em is null;
  if not found or not public.pode_abrir_lote(p_usina) then
    raise exception 'Sem permissão para abrir lote nesta usina.' using errcode = '42501';
  end if;
  if v_codigo is null then
    raise exception 'A usina precisa de código para abrir lote.' using errcode = '23514';
  end if;
  -- O traço precisa ser ativo, do cliente e de um projeto com obra desta usina em que quem abre é fiscal
  -- (`pode_fiscalizar_usina` já cobre o admin do cliente).
  if not exists (
    select 1
      from public.projeto_dosagem d
     where d.id = p_dosagem
       and d.tenant_id = v_tenant
       and d.ativo
       and d.project_id in (
         select o.projeto_id
           from public.usina_obra uo join public.obra o on o.id = uo.obra_id
          where uo.usina_id = p_usina
            and public.pode_fiscalizar_usina(o.id))
  ) then
    raise exception 'Traço não encontrado para esta usina.' using errcode = '23503';
  end if;
  -- 0263: só receita aprovada pelo administrador da concessão abre lote.
  if not exists (select 1 from public.projeto_dosagem d where d.id = p_dosagem and d.status = 'aprovado') then
    raise exception 'O traço ainda não foi aprovado pelo administrador da concessão.' using errcode = 'RC001';
  end if;
  -- 0263: o lote serve às obras da usina no projeto do traço; sem nenhuma ativa, não há para quem usinar.
  if not exists (
    select 1
      from public.usina_obra uo
      join public.obra o on o.id = uo.obra_id
      join public.projeto_dosagem d on d.project_id = o.projeto_id
     where uo.usina_id = p_usina and d.id = p_dosagem and o.status = 'ativo' and o.excluido_em is null
  ) then
    raise exception 'Nenhuma obra ativa usa esta usina: reative a obra para abrir lote.' using errcode = 'OB001';
  end if;

  v_data := coalesce(p_data, (now() at time zone 'America/Sao_Paulo')::date);

  v_prefixo := v_codigo || '-' || to_char(v_data, 'YYYYMMDD');

  -- Trava pelo prefixo: NNN segue a ordem de abertura, sem repetir.
  perform pg_advisory_xact_lock(hashtextextended('lote_codigo:' || v_prefixo, 0));

  if exists (
    select 1 from public.lote_usinagem l
     where l.usina_id = p_usina and l.dosagem_id = p_dosagem
       and l.obra_id is null and l.fechado_em is null
  ) then
    raise exception 'Já existe lote aberto deste traço nesta usina.' using errcode = '23505';
  end if;

  select coalesce(max(substring(l.codigo from '-([0-9]{3})$')::int), 0) + 1 into v_n
    from public.lote_usinagem l
   where left(l.codigo, length(v_prefixo) + 1) = v_prefixo || '-';
  if v_n > 999 then
    raise exception 'Limite de 999 lotes por usina e dia.' using errcode = '23514';
  end if;
  v_novo := v_prefixo || '-' || lpad(v_n::text, 3, '0');

  insert into public.lote_usinagem (
    tenant_id, obra_id, usina_id, usina, dosagem_id, data_usinagem, quantidade_usinada_t,
    ticket, codigo, aberto_em, aberto_por, criado_por
  ) values (
    v_tenant, null, p_usina, v_nome, p_dosagem, v_data, 0,
    v_novo, v_novo, now(), v_uid, v_uid
  ) returning id into v_id;

  return query select v_id, v_novo;
end $_$;

-- Quando a obra parou. Só o gatilho grava: de pausada para encerrada vale a primeira parada, e reativar limpa.
alter table public.obra add column parada_em timestamptz;
comment on column public.obra.parada_em is 'Momento em que a obra saiu de ativa (pausada ou encerrada); nulo na obra ativa. Gravado pelo gatilho. 0263.';
-- Obra já parada: a última alteração do cadastro é o que se sabe da parada.
update public.obra set parada_em = atualizado_em where status <> 'ativo';

create function public.fn_obra_parada_em() returns trigger
    language plpgsql
    set search_path to ''
    as $$
begin
  new.parada_em := case
    when new.status = 'ativo' then null
    when tg_op = 'UPDATE' and old.status <> 'ativo' then old.parada_em
    else clock_timestamp()
  end;
  return new;
end
$$;
revoke all on function public.fn_obra_parada_em() from public, anon, authenticated;
create trigger trg_obra_parada_em before insert or update of status, parada_em on public.obra
    for each row execute function public.fn_obra_parada_em();

create table public.lancamento_atrasado (
  tabela text not null,
  registro_id uuid not null,
  tenant_id uuid not null references public.tenant(id) on delete cascade,
  obra_id uuid not null references public.obra(id) on delete cascade,
  registrado_em timestamptz not null,
  parada_em timestamptz not null,
  recebido_em timestamptz not null default now(),
  primary key (tabela, registro_id)
);
create index ix_lancamento_atrasado_obra on public.lancamento_atrasado (obra_id);
create index ix_lancamento_atrasado_tenant on public.lancamento_atrasado (tenant_id);
comment on table public.lancamento_atrasado is
  'Lançamento feito sem internet antes da parada da obra e recebido depois dela: hora do celular, hora da parada e hora do recebimento. Só o gatilho trg_0_obra_parada grava. 0263.';
alter table public.lancamento_atrasado enable row level security;
revoke all on table public.lancamento_atrasado from public, anon, authenticated;
grant select on table public.lancamento_atrasado to authenticated;
grant all on table public.lancamento_atrasado to service_role;
create policy lancamento_atrasado_select on public.lancamento_atrasado for select to authenticated
  using (tenant_id = (select public.current_tenant_id()) and obra_id in (select public.user_obra_ids()));
create policy laboratorio_sem_leitura on public.lancamento_atrasado as restrictive for select to authenticated
  using (not (select public.eh_so_laboratorio()));
create policy leitor_sem_escrita_ins on public.lancamento_atrasado as restrictive for insert to authenticated
  with check (obra_id in (select public.pode_escrever_obra_ids()));
create policy leitor_sem_escrita_upd on public.lancamento_atrasado as restrictive for update to authenticated
  using (obra_id in (select public.pode_escrever_obra_ids())) with check (obra_id in (select public.pode_escrever_obra_ids()));
create policy leitor_sem_escrita_del on public.lancamento_atrasado as restrictive for delete to authenticated
  using (obra_id in (select public.pode_escrever_obra_ids()));

create function public.fn_obra_parada_recusa() returns trigger
    language plpgsql security definer
    set search_path to ''
    as $$
declare
  v_status text;
  v_linha  jsonb := to_jsonb(new);
  v_existe boolean;
  v_parada timestamptz;
  v_registrado timestamptz;
begin
  if new.obra_id is null then
    return new;
  end if;
  -- Obra de outro cliente segue para as regras da tabela: a situação dela não é dita a quem é de fora.
  select o.status, o.parada_em into v_status, v_parada from public.obra o
   where o.id = new.obra_id and (auth.uid() is null or o.tenant_id = public.current_tenant_id());
  if v_status is null or v_status = 'ativo' then
    return new;
  end if;

  -- O que começou antes da parada termina.
  if tg_table_name = 'aplicacao_cbuq' and (v_linha ->> 'por_descarga')::boolean
     and exists (select 1 from public.saida_carga s
                  where s.obra_id = new.obra_id and s.status = 'emitida'
                    and not exists (select 1 from public.descarga_carga d where d.saida_id = s.id)) then
    return new;
  end if;
  if tg_table_name = 'ficha_en_saio' and (
       v_linha ->> 'repete_nc_id' is not null
       or v_linha ->> 'amostra_campo_id' is not null
       or (v_linha ->> 'fe_code' in ('FE07', 'FE08')
           and exists (select 1 from public.concreto_cilindro c join public.concreto_moldagem m on m.id = c.moldagem_id
                        where m.obra_id = new.obra_id and m.cancelada_em is null and c.ficha_id is null))) then
    return new;
  end if;
  -- Reenvio do celular: o registro já chegou antes da parada.
  execute format('select exists (select 1 from %I.%I where id = $1)', tg_table_schema, tg_table_name) into v_existe using new.id;
  if v_existe then
    return new;
  end if;
  -- Registrado no celular antes da parada e recebido depois: entra, com marca.
  begin
    v_registrado := nullif(current_setting('request.headers', true), '')::json ->> 'x-registrado-em';
  exception when others then
    v_registrado := null;
  end;
  if v_registrado < v_parada then
    insert into public.lancamento_atrasado (tabela, registro_id, tenant_id, obra_id, registrado_em, parada_em)
    values (tg_table_name, new.id, new.tenant_id, new.obra_id, v_registrado, v_parada);
    return new;
  end if;

  raise exception 'A obra está %: não aceita lançamento novo.', case v_status when 'pausado' then 'pausada' else 'encerrada' end
    using errcode = 'OB001', hint = 'O administrador da concessão reativa a obra no cadastro de obras.';
end
$$;
revoke all on function public.fn_obra_parada_recusa() from public, anon, authenticated;

-- O nome começa por "0" porque os gatilhos disparam em ordem alfabética: a obra parada responde antes das outras regras da tabela.
do $$
declare t text;
begin
  foreach t in array array['aplicacao_cbuq', 'aplicacao_pendente', 'saida_carga', 'ensaio', 'ensaio_campo', 'ficha_en_saio', 'fresagem_registro', 'transferencia_rap', 'levantamento_rap',
    'rap_ajuste_estoque', 'estoque_pilha', 'nota_fiscal', 'producao_etapa', 'amostra_campo', 'concreto_moldagem', 'ligante_pedido', 'ligante_saida_direta', 'ligante_ajuste_estoque', 'lote_usinagem'] loop
    execute format('create trigger trg_0_obra_parada before insert on public.%I for each row execute function public.fn_obra_parada_recusa()', t);
  end loop;
end $$;

-- Mesma função da 0241, com a trava da retenção e da recusa ao encerrar.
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
  v_hash2 text;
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
    -- Nenhum caminho cancela sem pedido: vale para o administrador e para a conexão do dono.
    if not exists (select 1 from public.nc_cancelamento_pedido p
                    where p.tarefa_id = new.id and p.decisao = 'aceito'
                      and p.decidido_por is not null and p.decidido_por is distinct from p.solicitado_por) then
      raise exception 'A NC só é cancelada por pedido de cancelamento que outra pessoa confirmou.'
        using errcode = '23514';
    end if;
    if length(btrim(coalesce(nc.motivo_cancelamento, ''))) = 0 then
      raise exception 'Informe o motivo do cancelamento.' using errcode = '23514';
    end if;
    -- Marcas dos valores medidos da ficha de origem (nulas se a origem não é uma ficha do mesmo cliente e obra):
    -- a antiga segue gravada (aplicativo antigo compara com ela) e a nova cobre também o cabeçalho.
    select public.ficha_medidas_hash(f.id::text), public.ficha_medidas_hash_v2(f.id::text) into v_hash, v_hash2
      from public.ficha_en_saio f
     where f.id::text = new.origem_id and f.tenant_id = new.tenant_id and f.obra_id = new.obra_id;
    update public.tarefa_nc
       set cancelado_por = v_uid, cancelado_em = now(), ficha_medidas_hash = v_hash, ficha_medidas_hash_v2 = v_hash2
     where tarefa_id = new.id;
  elsif v_para < v_de then
    if length(btrim(coalesce(nc.motivo_retorno, ''))) = 0 then
      raise exception 'Informe o motivo para voltar a NC de etapa.' using errcode = '23514';
    end if;
    insert into public.tarefa_nc_retorno (tenant_id, obra_id, tarefa_id, de_etapa, para_etapa, motivo, feito_por)
    values (new.tenant_id, new.obra_id, new.id, old.etapa_nc, new.etapa_nc, btrim(nc.motivo_retorno), v_uid);
    update public.tarefa_nc set motivo_retorno = null where tarefa_id = new.id;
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
      if exists (select 1 from public.nc_cancelamento_pedido p where p.tarefa_id = new.id and p.decisao = 'pendente') then
        raise exception 'Há um pedido de cancelamento em conferência: decida ou retire o pedido antes de encerrar a NC.'
          using errcode = '23514';
      end if;
      -- 0241: com ensaio repetido, a NC só encerra depois do resultado dele (ficha validada ou reprovada; descartada não conta).
      if exists (select 1 from public.ficha_en_saio f
                  where f.repete_nc_id = new.id and f.excluido_em is null
                    and f.status not in ('validado','reprovado','descartado')) then
        raise exception 'O ensaio repetido ainda não tem resultado: valide ou reprove a ficha nova antes de encerrar a NC.'
          using errcode = '23514';
      end if;
      -- 0263: a NC da carga só encerra depois de encerrada a retenção ou a recusa que a abriu.
      if exists (select 1 from public.saida_carga s
                  where s.id::text = new.origem_id and s.status = 'retida' and s.retencao_encerrada_em is null) then
        raise exception 'A carga ainda está retida: encerre a retenção antes de encerrar a NC.' using errcode = '23514';
      end if;
      if exists (select 1 from public.descarga_carga d
                  where 'descarga:' || d.id::text = new.origem_id and d.status = 'recusada_pista' and d.recusa_encerrada_em is null) then
        raise exception 'A recusa da carga ainda está aberta: encerre a recusa antes de encerrar a NC.' using errcode = '23514';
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

-- A carga retida na usina não entra: só quem tem a usina lê a saída, e o número mudaria de pessoa para pessoa.
-- O peso da carga devolvida vem de fn_descarga_peso_t, pela mesma razão da vw_aplicacao_lote.
create view public.vw_lote_massa with (security_invoker = true) as
select x.tenant_id, x.lote_id, x.obra_id, coalesce(sum(x.aplicada_t), 0) as aplicada_t, coalesce(sum(x.devolvida_t), 0) as devolvida_t
  from (select a.tenant_id, a.lote_id, a.obra_id, a.quantidade_t as aplicada_t, null::numeric as devolvida_t
          from public.vw_aplicacao_lote a
        union all
        select d.tenant_id, d.lote_id, d.obra_id, null, public.fn_descarga_peso_t(d.id)
          from public.descarga_carga d
         where d.status = 'recusada_pista' and coalesce(d.conferencia_status, 'aceita') = 'aceita'
           and d.lote_id is not null and d.saida_id is not null) x
 group by x.tenant_id, x.lote_id, x.obra_id;

revoke all on public.vw_lote_massa from public, anon;
grant select on public.vw_lote_massa to authenticated;
grant all on public.vw_lote_massa to service_role;
comment on view public.vw_lote_massa is 'Por lote e obra: massa aplicada e massa devolvida da pista (carga recusada), em toneladas.';
