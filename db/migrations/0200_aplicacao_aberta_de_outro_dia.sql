-- 0200 — a aplicação nasce da descarga, fatia 4 (DECISÃO-223): fim da regra "mesmo dia".
--
-- Até a 0199 a descarga só entrava numa aplicação por descarga aberta no MESMO dia (`data_aplicacao = dia da descarga`);
-- uma aplicação aberta à noite e continuada na manhã seguinte ficava sem receber a carga. Agora a descarga entra numa
-- aplicação ABERTA de outro dia quando:
--   1. é do mesmo período de medição: o período é mensal (`periodo_medicao.mes_referencia`; ver
--      `fn_aplicacao_resolver_periodo`), então "mesmo período" = mesmo mês de `data_aplicacao` e do dia da descarga;
--   2. o período dela está aberto (a trava de sempre: PM001 online; `periodo_fechado` offline);
--   3. quem registra é quem abriu a aplicação (`criado_por`). A aplicação do MESMO dia continua aceitando qualquer
--      pessoa que aponte na obra (comportamento de antes, sem mudança).
-- Outro mês ou aplicação de outro apontador em outro dia: online = 23514 com mensagem que diz o que fazer; offline =
-- pendência `aplicacao_invalida` (mesma de sempre). `data_aplicacao` NÃO muda: segue sendo o dia da abertura.
-- Aplicação esquecida aberta NUNCA fecha sozinha: só aviso (app); o fechamento com a área segue igual.
--
-- Também: `tarefa.origem_tipo` aceita 'aplicacao' (a aplicação esquecida entra na lista de pendências do gestor e pode
-- ser delegada como tarefa).
--
-- As duas funções abaixo são `create or replace` da 0001 com a MESMA assinatura (privilégios preservados). Só mudam:
-- (a) em `fn_descarga_aplicacao`, o teste do dia (e `criado_por` entra na leitura); (b) em `fn_descarga_gravar`, o bloco
-- "Aplicação do dia" (variável nova `v_aplic_fora`, mensagens) e a mensagem final.

create or replace function public.fn_descarga_aplicacao(p_tenant uuid, p_obra uuid, p_dia date, p_aplicacao uuid, p_trecho uuid, p_motivo text, p_espessura numeric, p_camada text, p_lote uuid, p_usina uuid, p_aplicacao_periodo uuid default null::uuid) returns uuid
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
                                     por_descarga, observacao, criado_por, periodo_medicao_id)
  values (p_aplicacao, p_tenant, p_obra, p_trecho, p_lote, p_usina, p_dia, p_motivo, p_espessura, null, 0,
          nullif(btrim(coalesce(p_camada, '')), ''), 'em_execucao', true,
          'Aberta pela descarga (apontador); a área é informada no fechamento.', auth.uid(), p_aplicacao_periodo);
  return p_aplicacao;
end $$;


create or replace function public.fn_descarga_gravar(p_offline boolean, p_id uuid, p_obra uuid, p_codigo text, p_data_hora timestamp with time zone, p_rodovia text, p_km numeric, p_faixa text, p_temperatura_c numeric, p_termometro uuid, p_foto_termometro_key text, p_foto_termometro_mime text, p_foto_descarga_key text, p_foto_descarga_mime text, p_gps_lat numeric, p_gps_lng numeric, p_gps_precisao_m numeric, p_gps_lido_em timestamp with time zone, p_aplicacao uuid, p_aplicacao_trecho uuid, p_aplicacao_motivo text, p_aplicacao_espessura numeric, p_aplicacao_camada text, p_justificativa_obra text, p_justificativa_km text, p_enfileirada_em timestamp with time zone, p_aplicacao_periodo uuid default null::uuid) returns table(descarga_id uuid, descarga_status text, descarga_codigo text, descarga_nc uuid, descarga_nc_numero text, descarga_localizacao text, descarga_nc_localizacao uuid, descarga_nc_localizacao_numero text, descarga_nc_localizacao_nova boolean, descarga_aplicacao uuid, descarga_conferencia text[], descarga_replay boolean)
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
      v_aplic := public.fn_descarga_aplicacao(v_tenant, p_obra, v_dia, p_aplicacao, p_aplicacao_trecho, p_aplicacao_motivo,
                                              p_aplicacao_espessura, p_aplicacao_camada, s.lote_id, s.usina_id, p_aplicacao_periodo);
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


alter table public.tarefa drop constraint tarefa_origem_tipo_check;
alter table public.tarefa add constraint tarefa_origem_tipo_check
  check (origem_tipo = any (array['nfe'::text, 'lote'::text, 'pilha'::text, 'ensaio'::text, 'amarracao'::text, 'amostragem'::text, 'aplicacao'::text, 'manual'::text, 'nc'::text]));
