-- 0202 — a aplicação nasce da descarga, fatia 3: faixas na aplicação e várias abertas por apontador.
--
-- `aplicacao_cbuq.faixas` (text[]) diz em que faixas a aplicação passou: uma faixa, ou várias numa passada larga.
-- NÃO há área por faixa: a área continua uma só, informada ao fechar. Valores = lista de faixa da 0201, sem repetição.
-- Obrigatória (ao menos uma) só na aplicação por descarga NOVA (gatilho de INSERT); as antigas ficam com a lista vazia.
--
-- Um apontador pode ter várias aplicações abertas. A regra "no máximo uma aberta por apontador na mesma combinação
-- trecho + camada com faixas que se cruzam" vai por gatilho (o EXCLUDE do Postgres não compara `text[]` com `&&` sem
-- extensão), com trava de aconselhamento por apontador + trecho para duas gravações ao mesmo tempo. Erro 23P01.
-- Aviso de sobreposição ENTRE apontadores é só da tela (não há bloqueio no banco).
--
-- Descarga que soma numa aplicação existente continua como na 0200 (o banco não confere a faixa da descarga contra a
-- lista da aplicação: a tela só oferece como candidata a aplicação que contém a faixa).
--
-- Funções reescritas por inteiro (create/drop): `fn_descarga_aplicacao`, `fn_descarga_gravar`, `registrar_descarga`
-- e `fn_sync_descarga`, com UM parâmetro novo no fim (`p_faixas` / `p_aplicacao_faixas text[] default null`). A assinatura
-- antiga sai (função sobrecarregada com defaults deixa a chamada da Data API ambígua). Segurança e privilégios iguais
-- aos da 0001; o corpo de `fn_descarga_aplicacao` e `fn_descarga_gravar` é o da 0200, com as mudanças marcadas "0202".

alter table public.aplicacao_cbuq add column faixas text[] not null default '{}';

create function public.faixas_sem_repeticao(p text[]) returns boolean
    language sql immutable
    as $$ select coalesce(cardinality(p) = cardinality(array(select distinct x from unnest(p) x)), true) $$;

-- O CHECK roda com o papel de quem grava; o privilégio padrão do banco tira EXECUTE de PUBLIC.
grant execute on function public.faixas_sem_repeticao(text[]) to authenticated, service_role;

alter table public.aplicacao_cbuq add constraint aplicacao_cbuq_faixas_check check ((faixas <@ array['faixa_1'::text, 'faixa_2'::text, 'faixa_3'::text, 'acostamento'::text, 'central'::text] and public.faixas_sem_repeticao(faixas)));

create function public.fn_aplicacao_faixas_obrigatorias() returns trigger
    language plpgsql
    as $$
begin
  if new.por_descarga and cardinality(new.faixas) = 0 then
    raise exception 'Marque ao menos uma faixa da aplicação.' using errcode = '23514';
  end if;
  return new;
end $$;

create trigger trg_aplicacao_c_faixas_obrigatorias before insert on public.aplicacao_cbuq
    for each row execute function public.fn_aplicacao_faixas_obrigatorias();

create function public.fn_aplicacao_faixas_sem_cruzar() returns trigger
    language plpgsql
    as $$
begin
  if new.por_descarga and new.fechada_em is null and new.excluido_em is null
     and new.status in ('rascunho', 'em_execucao') and cardinality(new.faixas) > 0 and new.criado_por is not null then
    perform pg_advisory_xact_lock(hashtextextended('aplicacao_faixas:' || new.criado_por::text || ':' || new.trecho_id::text, 0));
    if exists (
      select 1 from public.aplicacao_cbuq o
       where o.id <> new.id and o.por_descarga and o.fechada_em is null and o.excluido_em is null
         and o.status in ('rascunho', 'em_execucao')
         and o.criado_por = new.criado_por and o.trecho_id = new.trecho_id
         and coalesce(o.camada_pavimento, '') = coalesce(new.camada_pavimento, '')
         and o.faixas && new.faixas) then
      raise exception 'Você já tem uma aplicação aberta neste trecho e camada com uma destas faixas. Some nela ou feche-a antes.'
        using errcode = '23P01';
    end if;
  end if;
  return new;
end $$;

create trigger trg_aplicacao_d_faixas_sem_cruzar before insert or update on public.aplicacao_cbuq
    for each row execute function public.fn_aplicacao_faixas_sem_cruzar();

drop function public.fn_sync_descarga(uuid, uuid, text, text, numeric, text, numeric, uuid, timestamp with time zone, numeric, numeric, numeric, timestamp with time zone, uuid, uuid, text, numeric, text, text, text, timestamp with time zone, uuid);
drop function public.registrar_descarga(uuid, uuid, text, text, numeric, text, numeric, uuid, text, text, text, text, timestamp with time zone, numeric, numeric, numeric, timestamp with time zone, uuid, uuid, text, numeric, text, text, text, uuid);
drop function public.fn_descarga_gravar(boolean, uuid, uuid, text, timestamp with time zone, text, numeric, text, numeric, uuid, text, text, text, text, numeric, numeric, numeric, timestamp with time zone, uuid, uuid, text, numeric, text, text, text, timestamp with time zone, uuid);
drop function public.fn_descarga_aplicacao(uuid, uuid, date, uuid, uuid, text, numeric, text, uuid, uuid, uuid);

create function public.fn_descarga_aplicacao(p_tenant uuid, p_obra uuid, p_dia date, p_aplicacao uuid, p_trecho uuid, p_motivo text, p_espessura numeric, p_camada text, p_lote uuid, p_usina uuid, p_aplicacao_periodo uuid default null::uuid, p_faixas text[] default null::text[]) returns uuid
    language plpgsql security definer
    set search_path to 'public'
    as $$
declare a record;
begin
  if p_aplicacao is null then
    return null;
  end if;
  select ap.id, ap.tenant_id, ap.obra_id, ap.por_descarga, ap.excluido_em, ap.status, ap.data_aplicacao, ap.fechada_em,
         ap.periodo_medicao_id, ap.criado_por into a
    from public.aplicacao_cbuq ap where ap.id = p_aplicacao for update;
  if found then
    if a.tenant_id = p_tenant and a.obra_id = p_obra and a.por_descarga and a.excluido_em is null and a.fechada_em is null
       and a.status in ('rascunho','em_execucao')
       and (a.data_aplicacao = p_dia
            or (date_trunc('month', a.data_aplicacao::timestamp) = date_trunc('month', p_dia::timestamp)
                and a.criado_por = auth.uid()))
       and not exists (select 1 from public.periodo_medicao pm where pm.id = a.periodo_medicao_id and pm.status <> 'aberto') then
      return a.id;
    end if;
    return null;
  end if;
  if not exists (select 1 from public.trecho t where t.id = p_trecho and t.obra_id = p_obra and t.tenant_id = p_tenant
                    and t.excluido_em is null) then
    return null;
  end if;
  if p_motivo is null or p_espessura is null or p_espessura <= 0 then
    raise exception 'Informe o motivo e a espessura da aplicação nova.' using errcode = '23514';
  end if;
  insert into public.aplicacao_cbuq (id, tenant_id, obra_id, trecho_id, lote_id, usina_id, data_aplicacao,
                                     motivo_aplicacao, espessura_mm, area_m2, quantidade_t, camada_pavimento, status,
                                     por_descarga, observacao, criado_por, periodo_medicao_id, faixas)
  values (p_aplicacao, p_tenant, p_obra, p_trecho, p_lote, p_usina, p_dia, p_motivo, p_espessura, null, 0,
          nullif(btrim(coalesce(p_camada, '')), ''), 'em_execucao', true,
          'Aberta pela descarga (apontador); a área é informada no fechamento.', auth.uid(), p_aplicacao_periodo,
          coalesce(p_faixas, '{}'));
  return p_aplicacao;
end $$;


create function public.fn_descarga_gravar(p_offline boolean, p_id uuid, p_obra uuid, p_codigo text, p_data_hora timestamp with time zone, p_rodovia text, p_km numeric, p_faixa text, p_temperatura_c numeric, p_termometro uuid, p_foto_termometro_key text, p_foto_termometro_mime text, p_foto_descarga_key text, p_foto_descarga_mime text, p_gps_lat numeric, p_gps_lng numeric, p_gps_precisao_m numeric, p_gps_lido_em timestamp with time zone, p_aplicacao uuid, p_aplicacao_trecho uuid, p_aplicacao_motivo text, p_aplicacao_espessura numeric, p_aplicacao_camada text, p_justificativa_obra text, p_justificativa_km text, p_enfileirada_em timestamp with time zone, p_aplicacao_periodo uuid default null::uuid, p_aplicacao_faixas text[] default null::text[]) returns table(descarga_id uuid, descarga_status text, descarga_codigo text, descarga_nc uuid, descarga_nc_numero text, descarga_localizacao text, descarga_nc_localizacao uuid, descarga_nc_localizacao_numero text, descarga_nc_localizacao_nova boolean, descarga_aplicacao uuid, descarga_conferencia text[], descarga_replay boolean)
    language plpgsql security definer
    set search_path to 'public'
    as $$
declare
  v_sem_carga boolean := false;
  v_tenant    uuid := public.current_tenant_id();
  v_uid       uuid := auth.uid();
  v_quando    timestamptz := coalesce(p_data_hora, now());
  v_dia       date;
  ex          record;
  s           record;
  v_c         text;
  v_rodovia   text := upper(btrim(coalesce(p_rodovia, '')));
  v_motivos   text[] := '{}';
  v_status    text := 'registrada';
  v_min       numeric;
  v_max       numeric;
  v_fora_km   boolean;
  v_outra     boolean;
  v_pasta     text;
  v_fotos_pend boolean := false;
  v_com_gps   boolean;
  v_prec      numeric;
  v_dist      numeric;
  v_loc       text;
  v_aplic     uuid;
  v_nc        uuid;
  v_ncl_id    uuid;
  v_ncl_num   text;
  v_ncl_nova  boolean := false;
  v_ap        record;
  v_per_id    uuid;
  v_per_sit   text;
  v_per_status text;
  v_pular_aplic boolean := false;
  v_aplic_fora text;
  v_faixas_nova text[];
begin
  if v_tenant is null or v_uid is null then
    raise exception 'Sessão não confirmada.' using errcode = '28000';
  end if;
  if p_id is null then
    raise exception 'Identificador da descarga ausente.' using errcode = '23514';
  end if;

  -- Replay pela chave do cliente (online ou fila): devolve o que já foi gravado, sem duplicar.
  select d.id, d.tenant_id, d.obra_id, d.status, d.codigo, d.nc_id, d.localizacao, d.nc_localizacao_id,
         d.aplicacao_id, d.conferencia_motivos
    into ex from public.descarga_carga d where d.id = p_id;
  if found then
    if ex.tenant_id <> v_tenant or not public.pode_apontar(ex.obra_id) then
      raise exception 'Sem permissão para registrar descarga nesta obra.' using errcode = '42501';
    end if;
    return query select ex.id, ex.status, ex.codigo, ex.nc_id, (select t.numero from public.tarefa t where t.id = ex.nc_id),
                        ex.localizacao, ex.nc_localizacao_id, (select t.numero from public.tarefa t where t.id = ex.nc_localizacao_id),
                        false, ex.aplicacao_id, coalesce(ex.conferencia_motivos, '{}'), true;
    return;
  end if;

  if not public.pode_apontar(p_obra) then
    raise exception 'Sem permissão para registrar descarga nesta obra.' using errcode = '42501';
  end if;
  if v_quando > now() + interval '5 minutes' then
    if not p_offline then
      raise exception 'Data e hora da descarga no futuro.' using errcode = '23514';
    end if;
    v_motivos := v_motivos || text 'hora_futura';
    v_quando := now();
  end if;
  v_dia := (v_quando at time zone 'America/Sao_Paulo')::date;

  -- Carga pelo código (do cliente da sessão; a saída marcada com código repetido nunca é a do código).
  if not public.codigo_carga_valido(p_codigo) then
    raise exception 'Código da carga inválido.' using errcode = '23514';
  end if;
  v_c := upper(regexp_replace(p_codigo, '[\s-]', '', 'g'));
  v_c := substr(v_c, 1, 4) || '-' || substr(v_c, 5, 4);
  select sc.id, sc.lote_id, sc.usina_id, sc.obra_id, sc.status, sc.codigo, lu.codigo as lote_codigo, u.nome as usina_nome
    into s
    from public.saida_carga sc
    join public.lote_usinagem lu on lu.id = sc.lote_id
    join public.usina u on u.id = sc.usina_id
   where sc.tenant_id = v_tenant and sc.codigo = v_c
     and not (coalesce(sc.conferencia_motivos, '{}') @> array['codigo_repetido'])
     for update of sc;
  if not found then
    if not p_offline then
      raise exception 'Carga não encontrada.' using errcode = '23503';
    end if;
    -- pendência "carga não encontrada"; o gestor liga à carga certa (ligar_descarga_carga) ou cancela.
    if p_enfileirada_em is null or p_enfileirada_em > now() - interval '24 hours' then
      -- A saída pode ainda não ter sincronizado (o fiscal também sem internet): a fila tenta de novo.
      raise exception 'Carga ainda não sincronizada pela usina; a descarga será enviada de novo.' using errcode = '40001';
    end if;
    v_sem_carga := true;
    v_motivos := v_motivos || text 'carga_nao_encontrada';
  end if;

  if s.status = 'retida' then
    if not p_offline then
      raise exception 'Carga retida na usina: não vale para descarga.' using errcode = '23514';
    end if;
    v_motivos := v_motivos || text 'carga_retida';
  elsif s.status = 'cancelada' then
    if not p_offline then
      raise exception 'Carga cancelada pela usina: não vale para descarga.' using errcode = '23514';
    end if;
    v_motivos := v_motivos || text 'carga_cancelada';
  end if;
  if exists (select 1 from public.descarga_carga d where d.saida_id = s.id and d.status <> 'cancelada'
                and not (coalesce(d.conferencia_motivos, '{}') @> array['ja_descarregada'])) then
    if not p_offline then
      raise exception 'Carga já descarregada.' using errcode = '23514';
    end if;
    v_motivos := v_motivos || text 'ja_descarregada';
  end if;

  -- Termômetro (tipo termômetro) com calibração vigente na data da descarga.
  if not exists (
    select 1 from public.equipamento e
     where e.id = p_termometro and e.tenant_id = v_tenant and e.ativo and e.excluido_em is null
       and e.tipo = 'termometro'
       and e.data_validade is not null and e.data_validade >= v_dia
       and (e.data_calibracao is null or e.data_calibracao <= v_dia)
  ) then
    if not p_offline or not exists (select 1 from public.equipamento e where e.id = p_termometro and e.tenant_id = v_tenant) then
      raise exception 'Escolha um termômetro com calibração vigente na data da descarga.' using errcode = '23503';
    end if;
    v_motivos := v_motivos || text 'termometro_invalido';
  end if;

  v_pasta := v_tenant::text || '/descarga/%';
  if p_offline then
    v_fotos_pend := true;
  elsif nullif(btrim(coalesce(p_foto_termometro_key, '')), '') is null
     or nullif(btrim(coalesce(p_foto_descarga_key, '')), '') is null
     or p_foto_termometro_key not like v_pasta or p_foto_descarga_key not like v_pasta
     or p_foto_termometro_key = p_foto_descarga_key
     or coalesce(p_foto_termometro_mime, '') not like 'image/%'
     or coalesce(p_foto_descarga_mime, '') not like 'image/%' then
    raise exception 'A foto da leitura do termômetro e a foto da descarga são obrigatórias.' using errcode = '23514';
  end if;

  -- GPS: os três valores juntos ou nenhum; fora da faixa = recusa.
  v_com_gps := p_gps_lat is not null and p_gps_lng is not null and p_gps_precisao_m is not null;
  if v_com_gps and (p_gps_lat not between -90 and 90 or p_gps_lng not between -180 and 180
                    or p_gps_precisao_m <= 0 or p_gps_precisao_m > 1000000) then
    raise exception 'Localização do celular inválida.' using errcode = '23514';
  end if;
  v_prec := case when v_com_gps then greatest(round(p_gps_precisao_m, 1), 0.1) end;

  -- Destino real: rodovia/km/faixa; outra obra e km fora do trecho = aviso com justificativa.
  if v_rodovia = '' or p_km is null or p_faixa is null then
    raise exception 'Informe rodovia, km e faixa da descarga.' using errcode = '23514';
  end if;
  v_fora_km := not exists (
    select 1 from public.trecho t
     where t.obra_id = p_obra and t.excluido_em is null and upper(btrim(t.rodovia)) = v_rodovia
       and p_km between t.km_inicial and coalesce(t.km_final, t.km_inicial));
  v_outra := coalesce(s.obra_id <> p_obra, false);
  if (v_fora_km and nullif(btrim(coalesce(p_justificativa_km, '')), '') is null)
     or (v_outra and nullif(btrim(coalesce(p_justificativa_obra, '')), '') is null) then
    if not p_offline then
      if v_outra and nullif(btrim(coalesce(p_justificativa_obra, '')), '') is null then
        raise exception 'Carga de outra obra: a justificativa é obrigatória.' using errcode = '23514';
      end if;
      raise exception 'Km fora do trecho da obra: a justificativa é obrigatória.' using errcode = '23514';
    end if;
    v_motivos := v_motivos || text 'justificativa_ausente';
  end if;

  -- Temperatura na chegada: fora da faixa → recusada na pista (também offline; não é pendência).
  if p_temperatura_c is null then
    raise exception 'Informe a temperatura na chegada.' using errcode = '23514';
  end if;
  -- Sem carga (6b) não há faixa: a conferência acontece ao ligar à carga.
  if not v_sem_carga then
    select f.min_c, f.max_c into v_min, v_max from public.faixa_temperatura_chegada(s.id, p_obra) f;
    if p_temperatura_c < v_min or p_temperatura_c > v_max then
      v_status := 'recusada_pista';
    end if;
  end if;

  -- Aplicação aberta: só a descarga válida (registrada e sem carga retida/cancelada/já descarregada).
  -- 0200: a aplicação existente vale se for do dia da descarga OU de outro dia do MESMO mês (= mesmo período de medição)
  -- aberta por quem registra; outro mês ou de outro apontador em outro dia = `v_aplic_fora`.
  if v_status = 'registrada' and not (v_motivos && array['carga_retida','carga_cancelada','ja_descarregada']) then
    -- Online: período não aberto = PM001; mês ambíguo ou escolha inválida = PM003. Offline: pendência de conferência.
    if p_aplicacao is not null then
      select ap.tenant_id, ap.obra_id, ap.por_descarga, ap.excluido_em, ap.data_aplicacao, ap.periodo_medicao_id, ap.criado_por into v_ap
        from public.aplicacao_cbuq ap where ap.id = p_aplicacao;
      if found then
        if v_ap.tenant_id = v_tenant and v_ap.obra_id = p_obra and v_ap.por_descarga and v_ap.excluido_em is null then
          if v_ap.data_aplicacao = v_dia then
            v_per_id := v_ap.periodo_medicao_id;
            v_per_sit := 'existente';
          elsif date_trunc('month', v_ap.data_aplicacao::timestamp) <> date_trunc('month', v_dia::timestamp) then
            v_aplic_fora := 'periodo';
          elsif v_ap.criado_por is distinct from v_uid then
            v_aplic_fora := 'apontador';
          else
            v_per_id := v_ap.periodo_medicao_id;
            v_per_sit := 'existente';
          end if;
        end if;
      else
        select r.periodo_id, r.situacao into v_per_id, v_per_sit
          from public.fn_aplicacao_resolver_periodo(v_tenant, p_obra, v_dia, p_aplicacao_periodo) r;
      end if;
      if v_aplic_fora is not null then
        if not p_offline then
          raise exception '%', case v_aplic_fora
            when 'periodo' then 'Esta aplicação é de outro período de medição (outro mês). Abra uma aplicação nova para esta descarga.'
            else 'Esta aplicação foi aberta por outro apontador em outro dia. Abra uma aplicação sua ou use uma de hoje.' end
            using errcode = '23514';
        end if;
        v_motivos := v_motivos || text 'aplicacao_invalida';
        v_pular_aplic := true;
      elsif v_per_sit in ('ambiguo', 'invalido') then
        if not p_offline then
          raise exception 'O mês da aplicação tem mais de um período de medição, ou o período escolhido não vale: escolha o período do mês.'
            using errcode = 'PM003';
        end if;
        v_motivos := v_motivos || text 'aplicacao_invalida';
        v_pular_aplic := true;
      elsif v_per_id is not null then
        perform pg_advisory_xact_lock_shared(hashtextextended(v_per_id::text, 0));
        select pm.status into v_per_status from public.periodo_medicao pm where pm.id = v_per_id;
        if v_per_status is distinct from 'aberto' then
          if not p_offline then
            raise exception 'O período de medição desta aplicação não está aberto. Peça ao gestor para reabrir o período.'
              using errcode = 'PM001';
          end if;
          v_motivos := v_motivos || text 'periodo_fechado';
          v_pular_aplic := true;
        end if;
      end if;
    end if;
    if not v_pular_aplic then
      -- 0202: faixas da aplicação NOVA = as marcadas + a da descarga (sem repetir). A aplicação existente ignora a lista.
      v_faixas_nova := array(select distinct x from unnest(coalesce(p_aplicacao_faixas, '{}') || array[p_faixa]) x order by x);
      begin
        v_aplic := public.fn_descarga_aplicacao(v_tenant, p_obra, v_dia, p_aplicacao, p_aplicacao_trecho, p_aplicacao_motivo,
                                                p_aplicacao_espessura, p_aplicacao_camada, s.lote_id, s.usina_id, p_aplicacao_periodo,
                                                v_faixas_nova);
      exception when exclusion_violation then
        -- 0202: o apontador já tem aberta no mesmo trecho e camada com faixa em comum.
        if not p_offline then
          raise;
        end if;
        v_aplic := null;
      end;
      if v_aplic is null then
        if not p_offline then
          raise exception 'Escolha uma aplicação aberta desta obra ou crie uma (trecho da obra).' using errcode = '23514';
        end if;
        v_motivos := v_motivos || text 'aplicacao_invalida';
      end if;
    end if;
  end if;

  -- Localização: distância do GPS ao ponto do km na malha da obra; sem malha só grava o ponto.
  if not v_com_gps then
    v_loc := 'sem_gps';
  else
    v_dist := public.fn_descarga_distancia_malha(p_obra, v_rodovia, p_km, p_gps_lat, p_gps_lng);
    v_loc := case when v_dist is null then 'sem_malha' when v_dist > 500 then 'fora' else 'conforme' end;
  end if;

  begin
    insert into public.descarga_carga (
      id, tenant_id, saida_id, lote_id, usina_id, obra_id, aplicacao_id, codigo, data_hora, rodovia, km, faixa,
      km_fora_trecho, justificativa_km, outra_obra, justificativa_obra, temperatura_c, temperatura_min_c, temperatura_max_c,
      termometro_id, foto_termometro_key, foto_termometro_mime, foto_descarga_key, foto_descarga_mime, fotos_pendentes,
      gps_lat, gps_lng, gps_precisao_m, gps_lido_em, gps_distancia_m, localizacao, localizacao_imprecisa,
      status, origem, conferencia_motivos, conferencia_status, criado_por)
    values (
      p_id, v_tenant, s.id, s.lote_id, s.usina_id, p_obra, v_aplic, coalesce(s.codigo, v_c), v_quando, v_rodovia, p_km, p_faixa,
      v_fora_km, case when v_fora_km then nullif(btrim(coalesce(p_justificativa_km, '')), '') end,
      v_outra, case when v_outra then nullif(btrim(coalesce(p_justificativa_obra, '')), '') end,
      p_temperatura_c, v_min, v_max, p_termometro,
      case when not p_offline then p_foto_termometro_key end, case when not p_offline then p_foto_termometro_mime end,
      case when not p_offline then p_foto_descarga_key end, case when not p_offline then p_foto_descarga_mime end,
      v_fotos_pend,
      case when v_com_gps then p_gps_lat end, case when v_com_gps then p_gps_lng end, v_prec,
      case when v_com_gps then p_gps_lido_em end, v_dist, v_loc, v_com_gps and v_prec > 100,
      v_status, case when p_offline then 'offline' else 'online' end,
      case when cardinality(v_motivos) > 0 then v_motivos end,
      case when cardinality(v_motivos) > 0 then 'pendente' end, v_uid);
  exception when unique_violation then
    -- Duas descargas da mesma carga ao mesmo tempo: a fila/tela tenta de novo e então vê "já descarregada".
    raise exception 'Outra descarga desta carga foi gravada agora; tente de novo.' using errcode = '40001';
  end;

  if v_status = 'recusada_pista' then
    v_nc := public.fn_nc_descarga_recusada(v_tenant, p_obra, p_id, s.codigo, s.usina_nome, p_temperatura_c, v_min, v_max);
    update public.descarga_carga set nc_id = v_nc where id = p_id;
  end if;
  -- Sem carga (6b) não há lote para agrupar: a NC de localização abre ao ligar à carga.
  if v_loc in ('fora', 'sem_gps') and not v_sem_carga then
    select f.nc_id, f.nc_numero, f.nova into v_ncl_id, v_ncl_num, v_ncl_nova
      from public.fn_nc_localizacao_descarga(v_tenant, p_obra, s.lote_id, s.lote_codigo, p_id, s.codigo, v_rodovia, p_km, v_loc, v_dist) f;
    update public.descarga_carga set nc_localizacao_id = v_ncl_id where id = p_id;
  end if;

  return query select p_id, v_status, coalesce(s.codigo, v_c), v_nc, (select t.numero from public.tarefa t where t.id = v_nc),
                      v_loc, v_ncl_id, v_ncl_num, v_ncl_nova, v_aplic, v_motivos, false;
end $$;


create function public.fn_sync_descarga(p_id uuid, p_obra uuid, p_codigo text, p_rodovia text, p_km numeric, p_faixa text, p_temperatura_c numeric, p_termometro uuid, p_data_hora timestamp with time zone, p_gps_lat numeric default null::numeric, p_gps_lng numeric default null::numeric, p_gps_precisao_m numeric default null::numeric, p_gps_lido_em timestamp with time zone default null::timestamp with time zone, p_aplicacao uuid default null::uuid, p_aplicacao_trecho uuid default null::uuid, p_aplicacao_motivo text default null::text, p_aplicacao_espessura numeric default null::numeric, p_aplicacao_camada text default null::text, p_justificativa_obra text default null::text, p_justificativa_km text default null::text, p_enfileirada_em timestamp with time zone default null::timestamp with time zone, p_aplicacao_periodo uuid default null::uuid, p_aplicacao_faixas text[] default null::text[]) returns table(descarga_id uuid, descarga_status text, descarga_codigo text, descarga_nc uuid, descarga_nc_numero text, descarga_localizacao text, descarga_nc_localizacao uuid, descarga_nc_localizacao_numero text, descarga_nc_localizacao_nova boolean, descarga_aplicacao uuid, descarga_conferencia text[], descarga_replay boolean)
    language sql security definer
    set search_path to 'public'
    as $$
  select * from public.fn_descarga_gravar(true, p_id, p_obra, p_codigo, p_data_hora, p_rodovia, p_km, p_faixa,
    p_temperatura_c, p_termometro, null, null, null, null,
    p_gps_lat, p_gps_lng, p_gps_precisao_m, p_gps_lido_em, p_aplicacao, p_aplicacao_trecho, p_aplicacao_motivo,
    p_aplicacao_espessura, p_aplicacao_camada, p_justificativa_obra, p_justificativa_km, p_enfileirada_em, p_aplicacao_periodo,
    p_aplicacao_faixas)
$$;

create function public.registrar_descarga(p_id uuid, p_obra uuid, p_codigo text, p_rodovia text, p_km numeric, p_faixa text, p_temperatura_c numeric, p_termometro uuid, p_foto_termometro_key text, p_foto_termometro_mime text, p_foto_descarga_key text, p_foto_descarga_mime text, p_data_hora timestamp with time zone default null::timestamp with time zone, p_gps_lat numeric default null::numeric, p_gps_lng numeric default null::numeric, p_gps_precisao_m numeric default null::numeric, p_gps_lido_em timestamp with time zone default null::timestamp with time zone, p_aplicacao uuid default null::uuid, p_aplicacao_trecho uuid default null::uuid, p_aplicacao_motivo text default null::text, p_aplicacao_espessura numeric default null::numeric, p_aplicacao_camada text default null::text, p_justificativa_obra text default null::text, p_justificativa_km text default null::text, p_aplicacao_periodo uuid default null::uuid, p_aplicacao_faixas text[] default null::text[]) returns table(descarga_id uuid, descarga_status text, descarga_codigo text, descarga_nc uuid, descarga_nc_numero text, descarga_localizacao text, descarga_nc_localizacao uuid, descarga_nc_localizacao_numero text, descarga_nc_localizacao_nova boolean, descarga_aplicacao uuid, descarga_conferencia text[], descarga_replay boolean)
    language sql security definer
    set search_path to 'public'
    as $$
  select * from public.fn_descarga_gravar(false, p_id, p_obra, p_codigo, p_data_hora, p_rodovia, p_km, p_faixa,
    p_temperatura_c, p_termometro, p_foto_termometro_key, p_foto_termometro_mime, p_foto_descarga_key, p_foto_descarga_mime,
    p_gps_lat, p_gps_lng, p_gps_precisao_m, p_gps_lido_em, p_aplicacao, p_aplicacao_trecho, p_aplicacao_motivo,
    p_aplicacao_espessura, p_aplicacao_camada, p_justificativa_obra, p_justificativa_km, null, p_aplicacao_periodo,
    p_aplicacao_faixas)
$$;

-- `restaurar_versao` (corpo da 0184, mesma assinatura e mesmos privilégios): coluna de lista (`text[]`, como `faixas`)
-- vinha do snapshot como texto `[...]` (JSON) e o `::_text` falhava com 22P02. A lista agora é remontada do JSON.
-- Única mudança: o `format` do conjunto SET, no laço das colunas.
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
    'pavimento_dimensionamento','ligante_ajuste_estoque',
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

-- Privilégios como na 0001: as duas internas só para o dono; as duas de entrada para quem está logado e para o serviço.
revoke all on function public.fn_descarga_aplicacao(uuid, uuid, date, uuid, uuid, text, numeric, text, uuid, uuid, uuid, text[]) from public;
revoke all on function public.fn_descarga_gravar(boolean, uuid, uuid, text, timestamp with time zone, text, numeric, text, numeric, uuid, text, text, text, text, numeric, numeric, numeric, timestamp with time zone, uuid, uuid, text, numeric, text, text, text, timestamp with time zone, uuid, text[]) from public;
revoke all on function public.fn_sync_descarga(uuid, uuid, text, text, numeric, text, numeric, uuid, timestamp with time zone, numeric, numeric, numeric, timestamp with time zone, uuid, uuid, text, numeric, text, text, text, timestamp with time zone, uuid, text[]) from public;
grant all on function public.fn_sync_descarga(uuid, uuid, text, text, numeric, text, numeric, uuid, timestamp with time zone, numeric, numeric, numeric, timestamp with time zone, uuid, uuid, text, numeric, text, text, text, timestamp with time zone, uuid, text[]) to authenticated;
grant all on function public.fn_sync_descarga(uuid, uuid, text, text, numeric, text, numeric, uuid, timestamp with time zone, numeric, numeric, numeric, timestamp with time zone, uuid, uuid, text, numeric, text, text, text, timestamp with time zone, uuid, text[]) to service_role;
revoke all on function public.registrar_descarga(uuid, uuid, text, text, numeric, text, numeric, uuid, text, text, text, text, timestamp with time zone, numeric, numeric, numeric, timestamp with time zone, uuid, uuid, text, numeric, text, text, text, uuid, text[]) from public;
grant all on function public.registrar_descarga(uuid, uuid, text, text, numeric, text, numeric, uuid, text, text, text, text, timestamp with time zone, numeric, numeric, numeric, timestamp with time zone, uuid, uuid, text, numeric, text, text, text, uuid, text[]) to authenticated;
grant all on function public.registrar_descarga(uuid, uuid, text, text, numeric, text, numeric, uuid, text, text, text, text, timestamp with time zone, numeric, numeric, numeric, timestamp with time zone, uuid, uuid, text, numeric, text, text, text, uuid, text[]) to service_role;
