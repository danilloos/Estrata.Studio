-- 0001_base: banco completo do aplicativo.
-- Pré-requisito: db/bootstrap/00_plataforma_shim.sql (papéis, esquemas auth/storage/extensions,
-- auth.uid()/jwt()/role(), storage.*, extensões pgcrypto, uuid-ossp e postgis).
-- Contém: extensões restantes, esquema public, políticas de storage.objects, linhas de referência
-- (ligante, limite_campo_regra, material_petreo_padrao, storage.buckets) e privilégios padrão.

CREATE EXTENSION IF NOT EXISTS btree_gist WITH SCHEMA extensions;
CREATE EXTENSION IF NOT EXISTS pg_trgm WITH SCHEMA extensions;

--
-- Estrutura do banco: esquema public (tabelas, tipos, funções, gatilhos, políticas de acesso, permissões).
--


SET statement_timeout = 0;
SET lock_timeout = 0;
SET idle_in_transaction_session_timeout = 0;
SET client_encoding = 'UTF8';
SET standard_conforming_strings = on;
SET search_path = '';
SET check_function_bodies = false;
SET xmloption = content;
SET client_min_messages = warning;
SET row_security = off;





--
-- Name: estudo_solo_tipo_fonte; Type: TYPE; Schema: public; Owner: -
--

CREATE TYPE public.estudo_solo_tipo_fonte AS ENUM (
    'jazida',
    'pedreira',
    'emprestimo'
);


--
-- Name: laboratorio_tipo_dono; Type: TYPE; Schema: public; Owner: -
--

CREATE TYPE public.laboratorio_tipo_dono AS ENUM (
    'concessionaria',
    'empreiteira'
);


--
-- Name: lote_status; Type: TYPE; Schema: public; Owner: -
--

CREATE TYPE public.lote_status AS ENUM (
    'rascunho',
    'valido',
    'bloqueado',
    'liberado'
);


--
-- Name: user_role; Type: TYPE; Schema: public; Owner: -
--

CREATE TYPE public.user_role AS ENUM (
    'owner',
    'admin',
    'gestor',
    'operador',
    'leitor',
    'fiscal_usina',
    'apontador'
);


--
-- Name: TYPE user_role; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON TYPE public.user_role IS 'Papéis RBAC: owner = titular do tenant (acesso irrevogável, equivalente admin mais alto); admin = administrador do tenant (gerencia usuários e projetos); gestor = gerencia projetos específicos; operador = executa operações; leitor = só consulta. Atribuição via projeto_membership.';


--
-- Name: abrir_lote(uuid, uuid, date); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.abrir_lote(p_usina uuid, p_dosagem uuid, p_data date DEFAULT NULL::date) RETURNS TABLE(lote_id uuid, lote_codigo text)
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


--
-- Name: acesso_distancia_proxima_km(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.acesso_distancia_proxima_km() RETURNS numeric
    LANGUAGE sql IMMUTABLE
    SET search_path TO 'public'
    AS $$ select 2.0::numeric $$;


--
-- Name: acesso_principal_proposta(uuid); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.acesso_principal_proposta(p_acesso uuid) RETURNS TABLE(obra_id uuid, distancia_km numeric, criterio text)
    LANGUAGE sql STABLE
    SET search_path TO 'public'
    AS $$
  with a as (
    select o.id, o.projeto_id, o.trecho_homogeneo_id as th
      from public.obra o
     where o.id = p_acesso and o.tipo_catalogo = 'acessos' and o.excluido_em is null
       and o.trecho_homogeneo_id is not null
  ),
  af as (select f.rodovia, f.km_inicial, f.km_final, f.sentido from public.obra_faixa f where f.obra_id = p_acesso),
  c as (
    select o.id,
           public.obra_tipo_peso_principal(o.tipo_catalogo) as peso,
           min(greatest(0, af.km_inicial - cf.km_final, cf.km_inicial - af.km_final)) as dist,
           coalesce(bool_or(lower(btrim(af.sentido)) = lower(btrim(cf.sentido))), false) as mesmo_sentido
      from a
      join public.obra o on o.projeto_id = a.projeto_id and o.trecho_homogeneo_id = a.th
                        and o.id <> a.id and o.excluido_em is null
                        and o.tipo_catalogo is not null
                        and o.tipo_catalogo <> 'acessos'
      join public.obra_faixa cf on cf.obra_id = o.id
      join af on af.rodovia = cf.rodovia
     group by o.id, o.tipo_catalogo
  ),
  d as (select c.* from c where c.peso is not null and c.dist <= public.acesso_distancia_proxima_km())
  select d.id, d.dist::numeric, 'ampliacao'::text from d
   order by d.dist, d.peso, d.mesmo_sentido desc, d.id
   limit 1;
$$;


--
-- Name: acesso_religar(uuid, boolean); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.acesso_religar(p_obra uuid, p_local_mudou boolean) RETURNS void
    LANGUAGE plpgsql
    SET search_path TO 'public'
    AS $$
declare v_tipo text; v_proj uuid; v_th uuid;
begin
  select o.tipo_catalogo, o.projeto_id, o.trecho_homogeneo_id into v_tipo, v_proj, v_th
    from public.obra o where o.id = p_obra and o.excluido_em is null;
  if not found then
    return;
  end if;

  if v_tipo = 'acessos' then
    update public.obra a
       set obra_principal_id = (select s.obra_id from public.acesso_principal_proposta(p_obra) s)
     where a.id = p_obra and not a.obra_principal_manual
       and a.obra_principal_id is distinct from (select s.obra_id from public.acesso_principal_proposta(p_obra) s);
    if p_local_mudou then
      update public.obra set localizacao_estado = 'provisoria'
       where id = p_obra and localizacao_estado = 'confirmada';
    end if;
  elsif v_tipo is not null then
    update public.obra a
       set obra_principal_id = pr.principal
      from (
        select a2.id, (select s.obra_id from public.acesso_principal_proposta(a2.id) s) as principal
          from public.obra a2
         where a2.projeto_id = v_proj and a2.excluido_em is null and a2.tipo_catalogo = 'acessos'
           and not a2.obra_principal_manual
           and (a2.trecho_homogeneo_id is not distinct from v_th or a2.obra_principal_id = p_obra)
      ) pr
     where a.id = pr.id and a.obra_principal_id is distinct from pr.principal;
  end if;
end;
$$;


--
-- Name: acesso_vincular(uuid); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.acesso_vincular(p_projeto uuid) RETURNS integer
    LANGUAGE plpgsql
    SET search_path TO 'public'
    AS $$
declare v_n int;
begin
  update public.obra a
     set obra_principal_id = x.novo,
         obra_principal_manual = (x.novo is not null)
    from (
      select a2.id,
             (select n.id
                from public.obra n
               where n.projeto_id = a2.projeto_id and n.excluido_em is null
                 and n.tipo_catalogo is distinct from 'acessos'
                 and n.trecho_homogeneo_id is not distinct from a2.trecho_homogeneo_id
                 and a2.trecho_homogeneo_id is not null
                 and n.obra_origem_id = coalesce(p.obra_origem_id, p.id)
               order by n.id
               limit 1) as novo
        from public.obra a2
        join public.obra p on p.id = a2.obra_principal_id
       where a2.projeto_id = p_projeto and a2.excluido_em is null and a2.tipo_catalogo = 'acessos'
         and a2.obra_principal_manual and p.excluido_em is not null
    ) x
   where a.id = x.id;

  update public.obra a
     set obra_principal_id = pr.principal
    from (
      select a2.id, (select s.obra_id from public.acesso_principal_proposta(a2.id) s) as principal
        from public.obra a2
       where a2.projeto_id = p_projeto and a2.excluido_em is null and a2.tipo_catalogo = 'acessos'
         and not a2.obra_principal_manual
    ) pr
   where a.id = pr.id and a.obra_principal_id is distinct from pr.principal;

  select count(*) into v_n
    from public.obra a
   where a.projeto_id = p_projeto and a.excluido_em is null and a.tipo_catalogo = 'acessos'
     and a.obra_principal_id is not null;
  return v_n;
end;
$$;


--
-- Name: anexar_fotos_descarga(uuid, text, text, text, text); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.anexar_fotos_descarga(p_descarga uuid, p_foto_termometro_key text, p_foto_termometro_mime text, p_foto_descarga_key text, p_foto_descarga_mime text) RETURNS boolean
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
declare
  v_tenant uuid := public.current_tenant_id();
  v_pasta  text;
  d        record;
begin
  if v_tenant is null or auth.uid() is null then
    raise exception 'Sessão não confirmada.' using errcode = '28000';
  end if;
  select dc.id, dc.obra_id, dc.fotos_pendentes into d
    from public.descarga_carga dc where dc.id = p_descarga and dc.tenant_id = v_tenant for update;
  if not found or not public.pode_apontar(d.obra_id) then
    raise exception 'Sem permissão para anexar fotos a esta descarga.' using errcode = '42501';
  end if;
  if not d.fotos_pendentes then
    return false;
  end if;
  v_pasta := v_tenant::text || '/descarga/%';
  if nullif(btrim(coalesce(p_foto_termometro_key, '')), '') is null
     or nullif(btrim(coalesce(p_foto_descarga_key, '')), '') is null
     or p_foto_termometro_key not like v_pasta or p_foto_descarga_key not like v_pasta
     or p_foto_termometro_key = p_foto_descarga_key
     or coalesce(p_foto_termometro_mime, '') not like 'image/%'
     or coalesce(p_foto_descarga_mime, '') not like 'image/%' then
    raise exception 'Fotos da descarga inválidas (termômetro e descarga com estampa).' using errcode = '23514';
  end if;
  update public.descarga_carga
     set foto_termometro_key = p_foto_termometro_key, foto_termometro_mime = p_foto_termometro_mime,
         foto_descarga_key = p_foto_descarga_key, foto_descarga_mime = p_foto_descarga_mime, fotos_pendentes = false
   where id = p_descarga;
  return true;
end $$;


--
-- Name: anexar_fotos_saida(uuid, text, text, text, text, text); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.anexar_fotos_saida(p_saida uuid, p_foto_termometro_key text, p_foto_termometro_mime text, p_foto_caminhao_key text, p_foto_caminhao_original_key text, p_foto_caminhao_mime text) RETURNS boolean
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
declare
  v_tenant uuid := public.current_tenant_id();
  v_uid    uuid := auth.uid();
  v_pasta  text;
  s        record;
begin
  if v_tenant is null or v_uid is null then
    raise exception 'Sessão não confirmada.' using errcode = '28000';
  end if;
  select sc.id, sc.usina_id, sc.fotos_pendentes into s
    from public.saida_carga sc where sc.id = p_saida and sc.tenant_id = v_tenant for update;
  if not found or not public.pode_registrar_saida(s.usina_id) then
    raise exception 'Sem permissão para anexar fotos a esta saída.' using errcode = '42501';
  end if;
  if not s.fotos_pendentes then
    return false;  -- replay: as fotos já foram anexadas
  end if;
  v_pasta := v_tenant::text || '/saida/%';
  -- se vier, o gatilho trg_saida_sem_foto_original a põe na fila de apagar e grava nula.
  if nullif(btrim(coalesce(p_foto_termometro_key, '')), '') is null
     or nullif(btrim(coalesce(p_foto_caminhao_key, '')), '') is null
     or p_foto_termometro_key not like v_pasta
     or p_foto_caminhao_key not like v_pasta
     or coalesce(p_foto_termometro_mime, '') not like 'image/%'
     or coalesce(p_foto_caminhao_mime, '') not like 'image/%' then
    raise exception 'Fotos da saída inválidas (termômetro e caminhão com estampa).' using errcode = '23514';
  end if;
  update public.saida_carga
     set foto_termometro_key = p_foto_termometro_key, foto_termometro_mime = p_foto_termometro_mime,
         foto_caminhao_key = p_foto_caminhao_key, foto_caminhao_original_key = p_foto_caminhao_original_key,
         foto_caminhao_mime = p_foto_caminhao_mime, fotos_pendentes = false
   where id = p_saida;
  return true;
end $$;


--
-- Name: anexo_storage_key_em_uso(text); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.anexo_storage_key_em_uso(p_key text) RETURNS boolean
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
  select exists (
    select 1 from public.anexo a
     where a.storage_key = p_key and a.tenant_id = public.current_tenant_id()
  );
$$;


--
-- Name: atribuir_numero_nc(uuid); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.atribuir_numero_nc(p_tarefa uuid) RETURNS text
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
declare
  v_obra   uuid;
  v_tenant uuid;
  v_numero text;
begin
  select t.obra_id, t.tenant_id, t.numero
    into v_obra, v_tenant, v_numero
    from public.tarefa t
   where t.id = p_tarefa
     and t.tenant_id = public.current_tenant_id()
     and t.excluido_em is null
   for update;
  if not found or not public.pode_escrever_obra(v_obra) then
    raise exception 'Tarefa não encontrada ou sem permissão.' using errcode = '42501';
  end if;
  if v_numero is not null then
    return v_numero;
  end if;
  v_numero := public.fn_nc_proximo_numero(v_tenant, v_obra);
  update public.tarefa set numero = v_numero where id = p_tarefa;
  return v_numero;
end $$;


--
-- Name: caminhao_completo(uuid); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.caminhao_completo(p_caminhao uuid) RETURNS boolean
    LANGUAGE sql STABLE
    SET search_path TO 'public'
    AS $$
  select count(distinct f.angulo) = 3
    from public.caminhao_foto f
   where f.caminhao_id = p_caminhao
     and f.angulo in ('frontal', 'traseira', 'lateral')
$$;


--
-- Name: cancelar_descarga(uuid, text); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.cancelar_descarga(p_descarga uuid, p_motivo text) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
declare
  v_tenant uuid := public.current_tenant_id();
  v_uid    uuid := auth.uid();
  d        record;
begin
  if v_tenant is null or v_uid is null then
    raise exception 'Sessão não confirmada.' using errcode = '28000';
  end if;
  select dc.id, dc.obra_id, dc.status, dc.conferencia_status, dc.aplicacao_id into d
    from public.descarga_carga dc where dc.id = p_descarga and dc.tenant_id = v_tenant for update;
  if not found or not public.pode_conferir_descarga(d.obra_id) then
    raise exception 'Só o gestor ou o administrador cancela a descarga.' using errcode = '42501';
  end if;
  if nullif(btrim(coalesce(p_motivo, '')), '') is null then
    raise exception 'O motivo do cancelamento é obrigatório.' using errcode = '23514';
  end if;
  if d.status = 'recusada_pista' then
    raise exception 'Carga recusada na pista não se cancela: trate a recusa.' using errcode = '23514';
  end if;
  if d.status = 'cancelada' then
    raise exception 'A descarga já está cancelada.' using errcode = '23514';
  end if;
  perform public.fn_periodo_assert_aberto(d.aplicacao_id);
  update public.descarga_carga
     set status = 'cancelada', motivo_cancelamento = btrim(p_motivo), cancelada_por = v_uid, cancelada_em = now(),
         aplicacao_id = null,
         conferencia_status = case when d.conferencia_status = 'pendente' then 'cancelada' else conferencia_status end,
         conferencia_resolvida_por = case when d.conferencia_status = 'pendente' then v_uid else conferencia_resolvida_por end,
         conferencia_resolvida_em = case when d.conferencia_status = 'pendente' then now() else conferencia_resolvida_em end,
         conferencia_justificativa = case when d.conferencia_status = 'pendente' then 'Descarga cancelada: ' || btrim(p_motivo)
                                          else conferencia_justificativa end
   where id = p_descarga;
end $$;




--
-- Name: cancelar_saida(uuid, text); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.cancelar_saida(p_saida uuid, p_motivo text) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
declare
  v_tenant uuid := public.current_tenant_id();
  v_uid    uuid := auth.uid();
  s        record;
begin
  if v_tenant is null or v_uid is null then
    raise exception 'Sessão não confirmada.' using errcode = '28000';
  end if;
  select sc.id, sc.usina_id, sc.status, sc.conferencia_status into s
    from public.saida_carga sc where sc.id = p_saida and sc.tenant_id = v_tenant for update;
  if not found or not public.pode_registrar_saida(s.usina_id) then
    raise exception 'Sem permissão para cancelar esta saída.' using errcode = '42501';
  end if;
  if nullif(btrim(coalesce(p_motivo, '')), '') is null then
    raise exception 'O motivo do cancelamento é obrigatório.' using errcode = '23514';
  end if;
  if s.status = 'retida' then
    raise exception 'Carga retida não pode ser cancelada.' using errcode = '23514';
  end if;
  if s.status = 'cancelada' then
    raise exception 'A saída já está cancelada.' using errcode = '23514';
  end if;
  if public.saida_tem_descarga(p_saida) then
    raise exception 'A carga já tem descarga: não pode ser cancelada.' using errcode = '23514';
  end if;
  -- 4a-c: lote fechado não muda (mesma regra de registrar); reabrir o lote antes.
  if exists (select 1 from public.saida_carga sc join public.lote_usinagem lu on lu.id = sc.lote_id
              where sc.id = p_saida and lu.fechado_em is not null) then
    raise exception 'O lote está fechado: reabra o lote para cancelar a saída.' using errcode = '23514';
  end if;
  update public.saida_carga
     set status = 'cancelada', motivo_cancelamento = btrim(p_motivo), cancelada_por = v_uid, cancelada_em = now(),
         conferencia_status = case when s.conferencia_status = 'pendente' then 'cancelada' else conferencia_status end,
         conferencia_resolvida_por = case when s.conferencia_status = 'pendente' then v_uid else conferencia_resolvida_por end,
         conferencia_resolvida_em = case when s.conferencia_status = 'pendente' then now() else conferencia_resolvida_em end,
         conferencia_justificativa = case when s.conferencia_status = 'pendente' then 'Saída cancelada: ' || btrim(p_motivo)
                                          else conferencia_justificativa end
   where id = p_saida;
end $$;


--
-- Name: carga_para_descarga(text, uuid); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.carga_para_descarga(p_codigo text, p_obra uuid) RETURNS jsonb
    LANGUAGE plpgsql STABLE SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
declare
  v_tenant uuid := public.current_tenant_id();
  v_c      text;
  r        jsonb;
begin
  if v_tenant is null or not public.pode_apontar(p_obra) then
    raise exception 'Sem permissão para registrar descarga nesta obra.' using errcode = '42501';
  end if;
  if not public.codigo_carga_valido(p_codigo) then
    return null;
  end if;
  v_c := upper(regexp_replace(p_codigo, '[\s-]', '', 'g'));
  v_c := substr(v_c, 1, 4) || '-' || substr(v_c, 5, 4);
  select jsonb_build_object(
           'saida_id', s.id,
           'codigo', s.codigo,
           'status', s.status,
           'data_hora', s.data_hora,
           'placa', s.placa,
           'peso_t', s.peso_t,
           'temperatura_saida_c', s.temperatura_c,
           'lote', lu.codigo,
           'usina', u.nome,
           'traco', d.numero,
           'obra_id', s.obra_id,
           'obra', o.nome,
           'rodovia', s.rodovia,
           'km', s.km,
           'sentido', s.sentido,
           'faixa', s.faixa,
           'outra_obra', s.obra_id <> p_obra,
           'ja_descarregada', exists (select 1 from public.descarga_carga dc where dc.saida_id = s.id and dc.status <> 'cancelada'),
           'faixa_min_c', f.min_c,
           'faixa_max_c', f.max_c)
    into r
    from public.saida_carga s
    join public.lote_usinagem lu on lu.id = s.lote_id
    join public.usina u on u.id = s.usina_id
    join public.projeto_dosagem d on d.id = lu.dosagem_id
    join public.obra o on o.id = s.obra_id
    cross join lateral public.faixa_temperatura_chegada(s.id, p_obra) f
   where s.tenant_id = v_tenant and s.codigo = v_c
     and not (coalesce(s.conferencia_motivos, '{}') @> array['codigo_repetido']);
  return r;
end $$;


--
-- Name: cliente_assumido_header(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.cliente_assumido_header() RETURNS uuid
    LANGUAGE plpgsql STABLE
    SET search_path TO 'public'
    AS $$
begin
  return nullif(current_setting('request.headers', true)::json ->> 'x-cliente-assumido', '')::uuid;
exception when others then
  return null;
end $$;


--
-- Name: cnpj_valido(text); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.cnpj_valido(p text) RETURNS boolean
    LANGUAGE plpgsql IMMUTABLE
    AS $_$
declare
  d  text := regexp_replace(coalesce(p, ''), '\D', '', 'g');
  w1 int[] := array[5,4,3,2,9,8,7,6,5,4,3,2];
  w2 int[] := array[6,5,4,3,2,9,8,7,6,5,4,3,2];
  s  int; i int; d1 int; d2 int;
begin
  if length(d) <> 14 or d ~ '^(\d)\1{13}$' then return false; end if;
  s := 0;
  for i in 1..12 loop s := s + substr(d, i, 1)::int * w1[i]; end loop;
  d1 := case when s % 11 < 2 then 0 else 11 - s % 11 end;
  s := 0;
  for i in 1..13 loop s := s + substr(d, i, 1)::int * w2[i]; end loop;
  d2 := case when s % 11 < 2 then 0 else 11 - s % 11 end;
  return d1 = substr(d, 13, 1)::int and d2 = substr(d, 14, 1)::int;
end $_$;




--
-- Name: codigo_carga_valido(text); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.codigo_carga_valido(p_codigo text) RETURNS boolean
    LANGUAGE plpgsql IMMUTABLE
    SET search_path TO 'public'
    AS $$
declare
  a constant text := '23456789ABCDEFGHJKMNPQRSTVWXYZ';
  c text := upper(regexp_replace(coalesce(p_codigo, ''), '[\s-]', '', 'g'));
  fator int := 2; soma int := 0; v int; i int; pos int;
begin
  if length(c) <> 8 then return false; end if;
  for i in 1..8 loop
    if strpos(a, substr(c, i, 1)) = 0 then return false; end if;
  end loop;
  for i in reverse 7..1 loop
    pos := strpos(a, substr(c, i, 1)) - 1;
    v := fator * pos;
    fator := case when fator = 2 then 1 else 2 end;
    soma := soma + v / 30 + v % 30;
  end loop;
  return substr(a, ((30 - soma % 30) % 30) + 1, 1) = substr(c, 8, 1);
end $$;




--
-- Name: codigo_usina_disponivel(text); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.codigo_usina_disponivel(p_codigo text) RETURNS boolean
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
  select not exists (
    select 1 from public.usina u
     where u.codigo = upper(regexp_replace(coalesce(p_codigo, ''), '[^A-Za-z0-9]', '', 'g'))
  )
$$;




SET default_tablespace = '';

SET default_table_access_method = heap;

--
-- Name: estoque_pilha; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.estoque_pilha (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    tenant_id uuid NOT NULL,
    nome text NOT NULL,
    rodovia text,
    km text,
    municipio text,
    sentido text,
    cerca_tela text,
    tipo_estoque text,
    latitude numeric(10,6),
    longitude numeric(10,6),
    geom public.geometry(Point,4326),
    observacao text,
    ativo boolean DEFAULT true NOT NULL,
    criado_em timestamp with time zone DEFAULT now() NOT NULL,
    atualizado_em timestamp with time zone DEFAULT now() NOT NULL,
    obra_id uuid NOT NULL,
    usina_id uuid,
    capturado_lat numeric(10,6),
    capturado_lng numeric(10,6),
    criado_por uuid,
    excluido_em timestamp with time zone,
    teor_cap_residual_percent numeric(5,2),
    umidade_percent numeric(5,2),
    finos_percent numeric(5,2),
    contaminacao text,
    CONSTRAINT estoque_pilha_contaminacao_check CHECK ((contaminacao = ANY (ARRAY['limpo'::text, 'organica'::text, 'inorganica'::text]))),
    CONSTRAINT estoque_pilha_finos_percent_check CHECK (((finos_percent >= (0)::numeric) AND (finos_percent <= (100)::numeric))),
    CONSTRAINT estoque_pilha_teor_cap_residual_percent_check CHECK (((teor_cap_residual_percent >= (0)::numeric) AND (teor_cap_residual_percent <= (100)::numeric))),
    CONSTRAINT estoque_pilha_umidade_percent_check CHECK (((umidade_percent >= (0)::numeric) AND (umidade_percent <= (100)::numeric)))
);












--
-- Name: create_pilha(text, uuid, text, text, text, text, text, text, numeric, numeric, text, uuid, numeric, numeric, numeric, numeric, numeric, text); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.create_pilha(p_nome text, p_obra_id uuid, p_rodovia text DEFAULT NULL::text, p_km text DEFAULT NULL::text, p_municipio text DEFAULT NULL::text, p_sentido text DEFAULT NULL::text, p_cerca_tela text DEFAULT NULL::text, p_tipo_estoque text DEFAULT NULL::text, p_latitude numeric DEFAULT NULL::numeric, p_longitude numeric DEFAULT NULL::numeric, p_observacao text DEFAULT NULL::text, p_usina_id uuid DEFAULT NULL::uuid, p_capturado_lat numeric DEFAULT NULL::numeric, p_capturado_lng numeric DEFAULT NULL::numeric, p_teor_cap_residual_percent numeric DEFAULT NULL::numeric, p_umidade_percent numeric DEFAULT NULL::numeric, p_finos_percent numeric DEFAULT NULL::numeric, p_contaminacao text DEFAULT NULL::text) RETURNS public.estoque_pilha
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
declare
  v_tenant uuid := public.current_tenant_id();
  v_row    public.estoque_pilha;
begin
  if not public.pode_escrever_obra(p_obra_id) then
    raise exception 'Acesso negado à obra %', p_obra_id using errcode = '42501';
  end if;

  if p_usina_id is not null and not exists (
    select 1 from public.usina u where u.id = p_usina_id and u.tenant_id = v_tenant
  ) then
    raise exception 'Usina inválida.' using errcode = '42501';
  end if;

  if (p_latitude is null) <> (p_longitude is null) then
    raise exception
      'Latitude e longitude devem ser informados juntos (ambos ou nenhum).'
      using errcode = '23514';
  end if;

  insert into public.estoque_pilha (
    tenant_id, obra_id, nome,
    rodovia, km, municipio, sentido,
    cerca_tela, tipo_estoque,
    latitude, longitude, observacao,
    usina_id, capturado_lat, capturado_lng,
    teor_cap_residual_percent, umidade_percent, finos_percent, contaminacao,
    criado_por, geom, ativo
  ) values (
    v_tenant, p_obra_id, p_nome,
    p_rodovia, p_km, p_municipio, p_sentido,
    p_cerca_tela, p_tipo_estoque,
    p_latitude, p_longitude, p_observacao,
    p_usina_id, p_capturado_lat, p_capturado_lng,
    p_teor_cap_residual_percent, p_umidade_percent, p_finos_percent, p_contaminacao,
    auth.uid(),
    case
      when p_latitude is not null and p_longitude is not null
        then st_setsrid(st_makepoint(p_longitude, p_latitude), 4326)
      else null
    end,
    true
  )
  returning * into v_row;

  return v_row;
end $$;




--
-- Name: criar_caminhao(uuid, text, numeric, numeric, text, text, text); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.criar_caminhao(p_empreiteira uuid, p_placa text, p_capacidade_t numeric, p_capacidade_m3 numeric, p_observacao text DEFAULT NULL::text, p_motorista_nome text DEFAULT NULL::text, p_motorista_whatsapp text DEFAULT NULL::text) RETURNS uuid
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
declare
  v_tenant uuid := public.current_tenant_id();
  v_id     uuid;
begin
  if v_tenant is null or auth.uid() is null then
    raise exception 'Sessão inválida.' using errcode = '28000';
  end if;
  if not public.pode_cadastrar_caminhao() then
    raise exception 'Sem permissão para cadastrar caminhão.' using errcode = '42501';
  end if;

  -- A placa é normalizada e a empreiteira conferida pelo trigger trg_caminhao_valida.
  insert into public.caminhao (tenant_id, empreiteira_id, placa, capacidade_t, capacidade_m3, observacao, criado_por)
  values (v_tenant, p_empreiteira, p_placa, p_capacidade_t, p_capacidade_m3, nullif(btrim(p_observacao), ''), auth.uid())
  returning id into v_id;

  -- Motorista: quando informado, nome e WhatsApp juntos e válidos (o app exige no cadastro novo).
  if nullif(btrim(coalesce(p_motorista_nome, '')), '') is not null
     or nullif(btrim(coalesce(p_motorista_whatsapp, '')), '') is not null then
    perform public.fn_gravar_motorista(v_id, v_tenant, p_motorista_nome, p_motorista_whatsapp);
  end if;

  return v_id;
end $$;


--
-- Name: criar_usina(uuid, text, text, text, text, text, text, text, text, text, text, numeric, numeric, boolean, uuid, jsonb); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.criar_usina(p_obra uuid, p_nome text, p_codigo text DEFAULT NULL::text, p_cnpj text DEFAULT NULL::text, p_razao_social text DEFAULT NULL::text, p_nome_fantasia text DEFAULT NULL::text, p_situacao_cadastral text DEFAULT NULL::text, p_cnae_descricao text DEFAULT NULL::text, p_municipio text DEFAULT NULL::text, p_uf text DEFAULT NULL::text, p_cep text DEFAULT NULL::text, p_latitude numeric DEFAULT NULL::numeric, p_longitude numeric DEFAULT NULL::numeric, p_ativo boolean DEFAULT true, p_tecnico_responsavel_id uuid DEFAULT NULL::uuid, p_dados_brasilapi jsonb DEFAULT NULL::jsonb) RETURNS uuid
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
declare
  v_tenant uuid := public.current_tenant_id();
  v_id     uuid;
begin
  if v_tenant is null or auth.uid() is null then
    raise exception 'Sessão inválida.' using errcode = '28000';
  end if;

  -- A obra tem de ser do cliente; quem cria é admin do cliente ou gestor DESTA obra.
  if not exists (select 1 from public.obra o where o.id = p_obra and o.tenant_id = v_tenant)
     or not (public.is_tenant_admin() or public.user_is_gestor_for_obra(p_obra)) then
    raise exception 'Acesso negado à obra %', p_obra using errcode = '42501';
  end if;

  insert into public.usina (
    tenant_id, obra_id, nome, codigo, cnpj, razao_social, nome_fantasia,
    situacao_cadastral, cnae_descricao, municipio, uf, cep, latitude, longitude,
    ativo, tecnico_responsavel_id, criado_por, dados_brasilapi, dados_brasilapi_em
  ) values (
    v_tenant, null, p_nome, p_codigo, p_cnpj, p_razao_social, p_nome_fantasia,
    p_situacao_cadastral, p_cnae_descricao, p_municipio, p_uf, p_cep, p_latitude, p_longitude,
    coalesce(p_ativo, true), p_tecnico_responsavel_id, auth.uid(), p_dados_brasilapi,
    case when p_dados_brasilapi is not null then now() end
  )
  returning id into v_id;

  insert into public.usina_obra (tenant_id, usina_id, obra_id, criado_por)
  values (v_tenant, v_id, p_obra, auth.uid());

  return v_id;
end $$;


--
-- Name: current_tenant_id(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.current_tenant_id() RETURNS uuid
    LANGUAGE plpgsql STABLE SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
declare
  v_own uuid;
  v_hdr uuid;
begin
  select tenant_id into v_own from public.app_user where id = auth.uid();
  if v_own is null then
    return null;
  end if;

  v_hdr := public.cliente_assumido_header();
  if v_hdr is not null and v_hdr <> v_own and public.is_platform_admin() then
    perform 1
      from public.tenant t
      join public.platform_assuncao a on a.tenant_id = t.id
     where t.id = v_hdr and t.status = 'ativo'
       and a.master_id = auth.uid() and a.fim is null
       and a.ultimo_acesso > now() - interval '70 minutes';
    if found then
      return v_hdr;
    end if;
  end if;

  return v_own;
end $$;


--
-- Name: empreiteira_habilitada_para_mim(uuid); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.empreiteira_habilitada_para_mim(p_empreiteira uuid) RETURNS boolean
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
  select public.current_tenant_id() is not null
     and (
       (public.is_tenant_admin() and exists (
          select 1 from public.empreiteira e
           where e.id = p_empreiteira and e.tenant_id = public.current_tenant_id() and e.excluido_em is null))
       or exists (
          select 1
            from public.obra_empreiteira oe
            join public.obra o on o.id = oe.obra_id
            join public.projeto_membership pm on pm.projeto_id = o.projeto_id
           where oe.empreiteira_id = p_empreiteira
             and oe.tenant_id = public.current_tenant_id()
             and o.tenant_id = public.current_tenant_id()
             and oe.ativa and oe.excluido_em is null
             and (oe.data_inicio is null or oe.data_inicio <= (now() at time zone 'America/Sao_Paulo')::date)
             and (oe.data_fim is null or oe.data_fim >= (now() at time zone 'America/Sao_Paulo')::date)
             and pm.user_id = auth.uid()
             and pm.role in ('owner', 'admin', 'gestor', 'fiscal_usina')
       )
     )
$$;




--
-- Name: empreiteiras_habilitadas(uuid); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.empreiteiras_habilitadas(p_obra uuid DEFAULT NULL::uuid) RETURNS TABLE(id uuid, nome text)
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
  select e.id, e.nome
    from public.empreiteira e
   where e.tenant_id = public.current_tenant_id()
     and e.excluido_em is null
     and (
       public.is_tenant_admin()
       or exists (
          select 1
            from public.obra_empreiteira oe
            join public.obra o on o.id = oe.obra_id
            join public.projeto_membership pm on pm.projeto_id = o.projeto_id
           where oe.empreiteira_id = e.id
             and (p_obra is null or oe.obra_id = p_obra)
             and oe.tenant_id = e.tenant_id
             and o.tenant_id = e.tenant_id
             and oe.ativa and oe.excluido_em is null
             and (oe.data_inicio is null or oe.data_inicio <= (now() at time zone 'America/Sao_Paulo')::date)
             and (oe.data_fim is null or oe.data_fim >= (now() at time zone 'America/Sao_Paulo')::date)
             and pm.user_id = auth.uid()
             and pm.role in ('owner', 'admin', 'gestor', 'fiscal_usina')
       )
     )
   order by e.nome
$$;


--
-- Name: encerrar_recusa(uuid, text); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.encerrar_recusa(p_descarga uuid, p_observacao text DEFAULT NULL::text) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
declare
  v_tenant uuid := public.current_tenant_id();
  v_uid    uuid := auth.uid();
  d        record;
begin
  if v_tenant is null or v_uid is null then
    raise exception 'Sessão não confirmada.' using errcode = '28000';
  end if;
  select dc.id, dc.obra_id, dc.status, dc.recusa_destino, dc.recusa_encerrada_em into d
    from public.descarga_carga dc where dc.id = p_descarga and dc.tenant_id = v_tenant for update;
  if not found or not public.pode_conferir_descarga(d.obra_id) then
    raise exception 'Só o gestor ou o administrador encerra a recusa.' using errcode = '42501';
  end if;
  if d.status <> 'recusada_pista' or d.recusa_destino is null then
    raise exception 'A recusa só se encerra depois que o apontador informa o destino da carga.' using errcode = '23514';
  end if;
  if d.recusa_encerrada_em is not null then
    raise exception 'A recusa já foi encerrada.' using errcode = '23514';
  end if;
  update public.descarga_carga
     set recusa_encerrada_por = v_uid, recusa_encerrada_em = now(),
         recusa_encerrada_obs = nullif(btrim(coalesce(p_observacao, '')), '')
   where id = p_descarga;
end $$;


--
-- Name: encerrar_retencao(uuid, text); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.encerrar_retencao(p_saida uuid, p_observacao text DEFAULT NULL::text) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
declare
  v_tenant uuid := public.current_tenant_id();
  v_uid    uuid := auth.uid();
  s        record;
begin
  if v_tenant is null or v_uid is null then
    raise exception 'Sessão não confirmada.' using errcode = '28000';
  end if;
  select sc.id, sc.usina_id, sc.status, sc.retencao_destino, sc.retencao_encerrada_em into s
    from public.saida_carga sc where sc.id = p_saida and sc.tenant_id = v_tenant for update;
  if not found or not public.pode_encerrar_retencao(s.usina_id) then
    raise exception 'Só o gestor ou o administrador encerra a retenção.' using errcode = '42501';
  end if;
  if s.status <> 'retida' or s.retencao_destino is null then
    raise exception 'A retenção só se encerra depois que o fiscal informa o destino da carga.' using errcode = '23514';
  end if;
  if s.retencao_encerrada_em is not null then
    raise exception 'A retenção já foi encerrada.' using errcode = '23514';
  end if;
  update public.saida_carga
     set retencao_encerrada_por = v_uid, retencao_encerrada_em = now(),
         retencao_encerrada_obs = nullif(btrim(coalesce(p_observacao, '')), '')
   where id = p_saida;
end $$;


--
-- Name: faixa_temperatura_chegada(uuid, uuid); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.faixa_temperatura_chegada(p_saida uuid, p_obra uuid) RETURNS TABLE(min_c numeric, max_c numeric)
    LANGUAGE plpgsql STABLE SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
declare
  v_tenant uuid := public.current_tenant_id();
  v_teto   numeric;
  v_obra   jsonb;
  v_cli    jsonb;
begin
  select s.temperatura_max_c into v_teto from public.saida_carga s where s.id = p_saida and s.tenant_id = v_tenant;
  if not found then
    raise exception 'Carga não encontrada para este cliente.' using errcode = '42501';
  end if;
  select la.valores into v_obra from public.limite_aceite la
   where la.tenant_id = v_tenant and la.obra_id = p_obra and la.tipo = 'temperatura_mistura' limit 1;
  select la.valores into v_cli from public.limite_aceite la
   where la.tenant_id = v_tenant and la.obra_id is null and la.tipo = 'temperatura_mistura' limit 1;
  return query select coalesce((v_obra->>'compactacao_min_c')::numeric, (v_cli->>'compactacao_min_c')::numeric, 145), v_teto;
end $$;


--
-- Name: faixa_temperatura_saida(uuid, uuid); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.faixa_temperatura_saida(p_dosagem uuid, p_obra uuid) RETURNS TABLE(min_c numeric, max_c numeric)
    LANGUAGE plpgsql STABLE SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
declare
  v_tenant uuid;
  v_alvo   numeric;
  v_obra   jsonb;
  v_cli    jsonb;
  v_tol    numeric;
  v_piso   numeric;
  v_teto   numeric;
begin
  -- 4a-c: só a dosagem do cliente da sessão (a função é SECURITY DEFINER).
  select d.tenant_id, d.temperatura_alvo into v_tenant, v_alvo
    from public.projeto_dosagem d
   where d.id = p_dosagem and d.tenant_id = public.current_tenant_id();
  if not found then
    raise exception 'Traço não encontrado para este cliente.' using errcode = '42501';
  end if;
  select la.valores into v_obra from public.limite_aceite la
   where la.tenant_id = v_tenant and la.obra_id = p_obra and la.tipo = 'temperatura_mistura' limit 1;
  select la.valores into v_cli from public.limite_aceite la
   where la.tenant_id = v_tenant and la.obra_id is null and la.tipo = 'temperatura_mistura' limit 1;
  v_tol  := coalesce((v_obra->>'tol_c')::numeric, (v_cli->>'tol_c')::numeric, 5);
  v_piso := coalesce((v_obra->>'compactacao_min_c')::numeric, (v_cli->>'compactacao_min_c')::numeric, 145);
  v_teto := coalesce((v_obra->>'teto_sem_alvo_c')::numeric, (v_cli->>'teto_sem_alvo_c')::numeric, 177);
  if v_alvo is not null then
    return query select v_alvo - v_tol, v_alvo + v_tol;
  else
    return query select v_piso, v_teto;
  end if;
end $$;


--
-- Name: faixas_temperatura_lote(uuid); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.faixas_temperatura_lote(p_lote uuid) RETURNS TABLE(obra_id uuid, min_c numeric, max_c numeric)
    LANGUAGE plpgsql STABLE SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
declare
  v_tenant uuid := public.current_tenant_id();
  l        record;
begin
  select lu.usina_id, lu.dosagem_id into l
    from public.lote_usinagem lu where lu.id = p_lote and lu.tenant_id = v_tenant and lu.codigo is not null;
  if not found or not public.pode_registrar_saida(l.usina_id) then
    raise exception 'Sem permissão.' using errcode = '42501';
  end if;
  return query
    select uo.obra_id, f.min_c, f.max_c
      from public.usina_obra uo
      cross join lateral public.faixa_temperatura_saida(l.dosagem_id, uo.obra_id) f
     where uo.usina_id = l.usina_id;
end $$;


--
-- Name: fechar_aplicacao_descarga(uuid, numeric); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.fechar_aplicacao_descarga(p_aplicacao uuid, p_area_m2 numeric) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
declare
  v_tenant uuid := public.current_tenant_id();
  v_uid    uuid := auth.uid();
  a        record;
begin
  if v_tenant is null or v_uid is null then
    raise exception 'Sessão não confirmada.' using errcode = '28000';
  end if;
  select ap.id, ap.obra_id, ap.por_descarga, ap.fechada_em, ap.quantidade_t, ap.excluido_em into a
    from public.aplicacao_cbuq ap where ap.id = p_aplicacao and ap.tenant_id = v_tenant for update;
  if not found or not public.pode_apontar(a.obra_id) then
    raise exception 'Sem permissão para fechar esta aplicação.' using errcode = '42501';
  end if;
  if not a.por_descarga or a.excluido_em is not null then
    raise exception 'Só a aplicação aberta pela descarga se fecha aqui.' using errcode = '23514';
  end if;
  if a.fechada_em is not null then
    raise exception 'A aplicação já está fechada.' using errcode = '23514';
  end if;
  perform public.fn_periodo_assert_aberto(p_aplicacao);
  if p_area_m2 is null or p_area_m2 <= 0 then
    raise exception 'Informe a área (m²) da aplicação.' using errcode = '23514';
  end if;
  if a.quantidade_t <= 0 then
    raise exception 'A aplicação ainda não tem descarga válida.' using errcode = '23514';
  end if;
  perform set_config('pavicycle.fechar_aplicacao', 'on', true);
  update public.aplicacao_cbuq
     set area_m2 = round(p_area_m2, 3), fechada_em = now(), fechada_por = v_uid
   where id = p_aplicacao;
  perform set_config('pavicycle.fechar_aplicacao', '', true);
end $$;




--
-- Name: fechar_lote(uuid); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.fechar_lote(p_lote uuid) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
declare
  v_tenant uuid := public.current_tenant_id();
  v_uid uuid := auth.uid();
  l record;
begin
  if v_tenant is null or v_uid is null then
    raise exception 'Sessão não confirmada.' using errcode = '28000';
  end if;
  select id, usina_id, fechado_em into l
    from public.lote_usinagem
   where id = p_lote and tenant_id = v_tenant and obra_id is null and codigo is not null
     for update;
  if not found or not public.pode_abrir_lote(l.usina_id) then
    raise exception 'Sem permissão para fechar este lote.' using errcode = '42501';
  end if;
  if l.fechado_em is not null then
    raise exception 'O lote já está fechado.' using errcode = '23514';
  end if;
  update public.lote_usinagem set fechado_em = now(), fechado_por = v_uid where id = p_lote;
end $$;


--
-- Name: fn_amostra_gera_codigo(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.fn_amostra_gera_codigo() RETURNS trigger
    LANGUAGE plpgsql
    SET search_path TO 'public'
    AS $$
begin
  if new.codigo is null or new.codigo = '' then
    new.codigo := 'AM-' || lpad(nextval('public.amostra_codigo_seq')::text, 6, '0');
  end if;
  return new;
end $$;


--
-- Name: fn_aplicacao_periodo_aberto(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.fn_aplicacao_periodo_aberto() RETURNS trigger
    LANGUAGE plpgsql
    SET search_path TO 'public'
    AS $$
declare
  v_id     uuid;
  v_status text;
begin
  if public.fn_chamador_privilegiado(tg_relid) then
    return coalesce(new, old);
  end if;
  -- Período da linha antiga (update/delete) e da nova (insert/update): mover linha para dentro ou para fora de período
  -- não aberto também é recusado. Aplicação sem período não trava.
  for v_id in
    select distinct x from unnest(array[
      case when tg_op in ('UPDATE', 'DELETE') then old.periodo_medicao_id end,
      case when tg_op in ('INSERT', 'UPDATE') then new.periodo_medicao_id end
    ]) x where x is not null
  loop
    perform pg_advisory_xact_lock_shared(hashtextextended(v_id::text, 0));
    select p.status into v_status from public.periodo_medicao p where p.id = v_id;
    if v_status is distinct from 'aberto' then
      raise exception 'Período de medição % (ou não visível): a aplicação não pode ser inserida, editada nem apagada. Reabra o período.',
        coalesce(v_status, 'não encontrado') using errcode = 'PM001';
    end if;
  end loop;
  return coalesce(new, old);
end $$;




--
-- Name: fn_aplicacao_periodo_vinculo(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.fn_aplicacao_periodo_vinculo() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
declare
  v_escolhido uuid;
  r record;
begin
  if tg_op = 'INSERT' then
    v_escolhido := new.periodo_medicao_id;
  elsif new.periodo_medicao_id is distinct from old.periodo_medicao_id then
    -- período novo informado: valida. Período posto em nulo: re-deriva (ninguém foge da trava limpando a coluna).
    v_escolhido := new.periodo_medicao_id;
  elsif new.obra_id is distinct from old.obra_id
        or date_trunc('month', new.data_aplicacao::timestamp) <> date_trunc('month', old.data_aplicacao::timestamp) then
    -- obra ou mês mudou com o período igual: re-deriva.
    v_escolhido := null;
  else
    return new;
  end if;

  select * into r from public.fn_aplicacao_resolver_periodo(new.tenant_id, new.obra_id, new.data_aplicacao, v_escolhido);
  if r.situacao = 'ambiguo' then
    raise exception 'O mês da aplicação tem mais de um período de medição: escolha o período.' using errcode = 'PM003';
  elsif r.situacao = 'invalido' then
    raise exception 'O período escolhido não é desta obra e deste mês, ou está cancelado ou excluído.' using errcode = 'PM003';
  elsif r.situacao in ('unico', 'escolhido') then
    new.periodo_medicao_id := r.periodo_id;
  else
    new.periodo_medicao_id := null;
  end if;
  return new;
end $$;




--
-- Name: fn_aplicacao_quantidade_descarga(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.fn_aplicacao_quantidade_descarga() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
begin
  if tg_op = 'UPDATE' then
    new.por_descarga := old.por_descarga;  -- aplicação antiga não vira "por descarga" (nem o contrário)
    -- 6b: fechar só por fechar_aplicacao_descarga (marca a transação); escrita direta não fecha nem reabre.
    if coalesce(current_setting('pavicycle.fechar_aplicacao', true), '') <> 'on' then
      new.fechada_em := old.fechada_em;
      new.fechada_por := old.fechada_por;
    end if;
  elsif coalesce(current_setting('pavicycle.fechar_aplicacao', true), '') <> 'on' then
    new.fechada_em := null;
    new.fechada_por := null;
  end if;
  if new.por_descarga then
    new.quantidade_t := coalesce((
      select sum(s.peso_t)
        from public.descarga_carga d
        join public.saida_carga s on s.id = d.saida_id
       where d.aplicacao_id = new.id and d.status = 'registrada'
         and coalesce(d.conferencia_status, 'aceita') = 'aceita'), 0);
  end if;
  return new;
end $$;


--
-- Name: fn_aplicacao_resolver_periodo(uuid, uuid, date, uuid); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.fn_aplicacao_resolver_periodo(p_tenant uuid, p_obra uuid, p_data date, p_escolhido uuid) RETURNS TABLE(periodo_id uuid, situacao text)
    LANGUAGE plpgsql STABLE SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
declare
  v_ids uuid[];
  v_n   int;
begin
  select array_agg(p.id order by p.id) into v_ids
    from public.periodo_medicao p
   where p.tenant_id = p_tenant and p.obra_id = p_obra
     and p.excluido_em is null and p.status <> 'cancelado'
     and date_trunc('month', p.mes_referencia::timestamp) = date_trunc('month', p_data::timestamp);
  v_n := coalesce(cardinality(v_ids), 0);
  if p_escolhido is not null then
    if p_escolhido = any (v_ids) then
      return query select p_escolhido, 'escolhido'::text;
    else
      return query select null::uuid, 'invalido'::text;
    end if;
  elsif v_n = 0 then
    return query select null::uuid, 'sem_periodo'::text;
  elsif v_n = 1 then
    return query select v_ids[1], 'unico'::text;
  else
    return query select null::uuid, 'ambiguo'::text;
  end if;
end $$;




--
-- Name: fn_auditoria(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.fn_auditoria() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
declare
  v_new jsonb := case when tg_op <> 'DELETE' then to_jsonb(new) end;
  v_old jsonb := case when tg_op <> 'INSERT' then to_jsonb(old) end;
begin
  insert into public.auditoria (
    tenant_id, project_id, obra_id, user_id, acao, entidade_tipo, entidade_id,
    antes, depois, capturado_lat, capturado_lng
  ) values (
    coalesce((v_new->>'tenant_id')::uuid, (v_old->>'tenant_id')::uuid),
    coalesce((v_new->>'project_id')::uuid, (v_old->>'project_id')::uuid),
    coalesce((v_new->>'obra_id')::uuid, (v_old->>'obra_id')::uuid),
    auth.uid(),
    tg_op,
    tg_table_name,
    coalesce((v_new->>'id')::uuid, (v_old->>'id')::uuid),
    v_old,
    v_new,
    coalesce((v_new->>'capturado_lat')::numeric, (v_old->>'capturado_lat')::numeric),
    coalesce((v_new->>'capturado_lng')::numeric, (v_old->>'capturado_lng')::numeric)
  );
  return coalesce(new, old);
end $$;


--
-- Name: fn_brasilapi_reduzir(jsonb); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.fn_brasilapi_reduzir(p jsonb) RETURNS jsonb
    LANGUAGE sql IMMUTABLE
    SET search_path TO 'public'
    AS $$
  select case
    when p is null or jsonb_typeof(p) <> 'object' then null
    else (select nullif(coalesce(jsonb_object_agg(e.key, e.value), '{}'::jsonb), '{}'::jsonb)
            from jsonb_each(p) e
           where e.key = any (array['razao_social', 'nome_fantasia', 'descricao_tipo_de_logradouro', 'logradouro',
                                    'numero', 'complemento', 'bairro', 'municipio', 'uf', 'cep',
                                    'descricao_situacao_cadastral', 'cnae_fiscal', 'cnae_fiscal_descricao']))
  end
$$;




--
-- Name: fn_caminhao_valida(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.fn_caminhao_valida() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
declare
  v_confere boolean;
begin
  new.placa := upper(regexp_replace(coalesce(new.placa, ''), '[^A-Za-z0-9]', '', 'g'));
  -- INSERT, troca de empreiteira ou reativação (ativo false -> true).
  v_confere := tg_op = 'INSERT'
            or new.empreiteira_id is distinct from old.empreiteira_id
            or (new.ativo and not old.ativo);
  if v_confere then
    if not exists (
      select 1 from public.empreiteira e
       where e.id = new.empreiteira_id and e.tenant_id = new.tenant_id and e.excluido_em is null
    ) then
      raise exception 'Empreiteira inválida para este cliente.' using errcode = '23503';
    end if;
    if auth.uid() is not null and not public.empreiteira_habilitada_para_mim(new.empreiteira_id) then
      raise exception 'Empreiteira não habilitada (vigente) numa obra em que você cadastra.' using errcode = '42501';
    end if;
  end if;
  return new;
end $$;


--
-- Name: fn_chamador_privilegiado(regclass); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.fn_chamador_privilegiado(p_rel regclass) RETURNS boolean
    LANGUAGE sql STABLE
    SET search_path TO 'public', 'pg_catalog'
    AS $$
  select exists (
    select 1
      from pg_catalog.pg_roles r
     where r.rolname = current_user
       and (r.rolsuper
            or r.rolbypassrls
            or r.oid = (select c.relowner from pg_catalog.pg_class c where c.oid = p_rel))
  );
$$;




--
-- Name: fn_chave_e_foto_original(uuid, text); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.fn_chave_e_foto_original(p_tenant uuid, p_chave text) RETURNS boolean
    LANGUAGE sql IMMUTABLE
    SET search_path TO 'public'
    AS $_$
  select p_tenant is not null and p_chave is not null
     and p_chave ~ ('^' || p_tenant::text || '/saida/[0-9a-f-]{36}/caminhao-original-[0-9]+\.(jpg|png|webp)$')
$_$;


--
-- Name: fn_chaves_foto_em_uso(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.fn_chaves_foto_em_uso() RETURNS SETOF text
    LANGUAGE plpgsql STABLE SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
declare
  r record;
begin
  for r in
    select c.table_name, c.column_name
      from information_schema.columns c
      join information_schema.tables t
        on t.table_schema = c.table_schema and t.table_name = c.table_name and t.table_type = 'BASE TABLE'
     where c.table_schema = 'public' and c.data_type = 'text'
       and (c.column_name like '%\_key' escape '\' or c.column_name = 'storage_key')
       and c.column_name not in ('foto_caminhao_original_key', 'item_key')
  loop
    return query execute format('select %I from public.%I where %I is not null', r.column_name, r.table_name, r.column_name);
  end loop;
end $$;


--
-- Name: fn_dados_brasilapi_reduzir(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.fn_dados_brasilapi_reduzir() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
begin
  new.dados_brasilapi := public.fn_brasilapi_reduzir(new.dados_brasilapi);
  if new.dados_brasilapi is null then
    new.dados_brasilapi_em := null;
  end if;
  return new;
end $$;


--
-- Name: fn_descarga_aplicacao(uuid, uuid, date, uuid, uuid, text, numeric, text, uuid, uuid, uuid); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.fn_descarga_aplicacao(p_tenant uuid, p_obra uuid, p_dia date, p_aplicacao uuid, p_trecho uuid, p_motivo text, p_espessura numeric, p_camada text, p_lote uuid, p_usina uuid, p_aplicacao_periodo uuid DEFAULT NULL::uuid) RETURNS uuid
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
declare a record;
begin
  if p_aplicacao is null then
    return null;
  end if;
  select ap.id, ap.tenant_id, ap.obra_id, ap.por_descarga, ap.excluido_em, ap.status, ap.data_aplicacao, ap.fechada_em,
         ap.periodo_medicao_id into a
    from public.aplicacao_cbuq ap where ap.id = p_aplicacao for update;
  if found then
    if a.tenant_id = p_tenant and a.obra_id = p_obra and a.por_descarga and a.excluido_em is null and a.fechada_em is null
       and a.status in ('rascunho','em_execucao') and a.data_aplicacao = p_dia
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




--
-- Name: fn_descarga_atualiza_aplicacao(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.fn_descarga_atualiza_aplicacao() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
begin
  update public.aplicacao_cbuq set atualizado_em = now()
   where id in (case when tg_op <> 'DELETE' then new.aplicacao_id end,
                case when tg_op <> 'INSERT' then old.aplicacao_id end);
  return null;
end $$;


--
-- Name: fn_descarga_distancia_malha(uuid, text, numeric, numeric, numeric); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.fn_descarga_distancia_malha(p_obra uuid, p_rodovia text, p_km numeric, p_lat numeric, p_lng numeric) RETURNS numeric
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO 'public', 'extensions'
    AS $$
  with rods as (
    select distinct m.rodovia
      from public.malha_marco m
      join public.obra o on o.projeto_id = m.projeto_id
     where o.id = p_obra
       and (upper(m.rodovia) = upper(btrim(p_rodovia)) or upper(m.rodovia) like upper(btrim(p_rodovia)) || '/%')),
  pontos as (
    select public.sondagem_ponto_por_km(o.projeto_id, r.rodovia, p_km, null, 0) as p
      from rods r cross join public.obra o where o.id = p_obra)
  select round(min(st_distance(p.p::geography,
                 st_setsrid(st_makepoint(p_lng::float8, p_lat::float8), 4326)::geography))::numeric, 1)
    from pontos p where p.p is not null
$$;


--
-- Name: fn_descarga_gravar(boolean, uuid, uuid, text, timestamp with time zone, text, numeric, text, numeric, uuid, text, text, text, text, numeric, numeric, numeric, timestamp with time zone, uuid, uuid, text, numeric, text, text, text, timestamp with time zone, uuid); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.fn_descarga_gravar(p_offline boolean, p_id uuid, p_obra uuid, p_codigo text, p_data_hora timestamp with time zone, p_rodovia text, p_km numeric, p_faixa text, p_temperatura_c numeric, p_termometro uuid, p_foto_termometro_key text, p_foto_termometro_mime text, p_foto_descarga_key text, p_foto_descarga_mime text, p_gps_lat numeric, p_gps_lng numeric, p_gps_precisao_m numeric, p_gps_lido_em timestamp with time zone, p_aplicacao uuid, p_aplicacao_trecho uuid, p_aplicacao_motivo text, p_aplicacao_espessura numeric, p_aplicacao_camada text, p_justificativa_obra text, p_justificativa_km text, p_enfileirada_em timestamp with time zone, p_aplicacao_periodo uuid DEFAULT NULL::uuid) RETURNS TABLE(descarga_id uuid, descarga_status text, descarga_codigo text, descarga_nc uuid, descarga_nc_numero text, descarga_localizacao text, descarga_nc_localizacao uuid, descarga_nc_localizacao_numero text, descarga_nc_localizacao_nova boolean, descarga_aplicacao uuid, descarga_conferencia text[], descarga_replay boolean)
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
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

  -- Aplicação do dia: só a descarga válida (registrada e sem carga retida/cancelada/já descarregada).
  if v_status = 'registrada' and not (v_motivos && array['carga_retida','carga_cancelada','ja_descarregada']) then
    -- Online: período não aberto = PM001; mês ambíguo ou escolha inválida = PM003. Offline: pendência de conferência.
    if p_aplicacao is not null then
      select ap.tenant_id, ap.obra_id, ap.por_descarga, ap.excluido_em, ap.data_aplicacao, ap.periodo_medicao_id into v_ap
        from public.aplicacao_cbuq ap where ap.id = p_aplicacao;
      if found then
        if v_ap.tenant_id = v_tenant and v_ap.obra_id = p_obra and v_ap.por_descarga and v_ap.excluido_em is null
           and v_ap.data_aplicacao = v_dia then
          v_per_id := v_ap.periodo_medicao_id;
          v_per_sit := 'existente';
        end if;
      else
        select r.periodo_id, r.situacao into v_per_id, v_per_sit
          from public.fn_aplicacao_resolver_periodo(v_tenant, p_obra, v_dia, p_aplicacao_periodo) r;
      end if;
      if v_per_sit in ('ambiguo', 'invalido') then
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
          raise exception 'Escolha uma aplicação aberta hoje nesta obra ou crie uma (trecho da obra).' using errcode = '23514';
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




--
-- Name: fn_dosagem_aprovacao(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.fn_dosagem_aprovacao() RETURNS trigger
    LANGUAGE plpgsql
    SET search_path TO 'public'
    AS $$
begin
  if public.fn_chamador_privilegiado(tg_relid) then
    return new;
  end if;

  -- Entrar em "aprovado" (insert direto ou vindo de outro status): só o admin do cliente.
  if new.status = 'aprovado' and (tg_op = 'INSERT' or old.status is distinct from 'aprovado') then
    if not public.pode_aprovar_dosagem() then
      raise exception 'Aprovar dosagem exige admin do cliente.' using errcode = '42501';
    end if;
    new.aprovado_por := auth.uid();
    new.aprovado_em := now();
    return new;
  end if;

  if tg_op = 'UPDATE' and old.status = 'aprovado' then
    -- Sair de "aprovado": só para "obsoleto".
    if new.status <> 'aprovado' and new.status <> 'obsoleto' then
      raise exception 'Dosagem aprovada só pode virar obsoleta (era %, pedido %).', old.status, new.status
        using errcode = '23514';
    end if;
    -- O carimbo de quem aprovou não muda depois.
    new.aprovado_por := old.aprovado_por;
    new.aprovado_em := old.aprovado_em;
  end if;
  return new;
end $$;


--
-- Name: fn_dosagem_componente_so_leitura(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.fn_dosagem_componente_so_leitura() RETURNS trigger
    LANGUAGE plpgsql
    SET search_path TO 'public'
    AS $$
declare
  v_status text;
begin
  if public.fn_chamador_privilegiado(tg_relid) then
    return coalesce(new, old);
  end if;
  select d.status into v_status
    from public.projeto_dosagem d
   where d.id in (coalesce(new.dosagem_id, old.dosagem_id), coalesce(old.dosagem_id, new.dosagem_id))
     and d.status in ('aprovado', 'obsoleto')
   limit 1;
  if v_status is not null then
    raise exception 'Componentes de dosagem % não mudam: crie uma nova revisão.', v_status using errcode = '23514';
  end if;
  return coalesce(new, old);
end $$;


--
-- Name: fn_dosagem_curva_so_leitura(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.fn_dosagem_curva_so_leitura() RETURNS trigger
    LANGUAGE plpgsql
    SET search_path TO 'public'
    AS $$
declare
  v_status text;
begin
  if public.fn_chamador_privilegiado(tg_relid) then
    return coalesce(new, old);
  end if;
  select d.status into v_status
    from public.projeto_dosagem d
   where d.id in (coalesce(new.dosagem_id, old.dosagem_id), coalesce(old.dosagem_id, new.dosagem_id))
     and d.status in ('aprovado', 'obsoleto')
   limit 1;
  if v_status is not null then
    raise exception 'Curva de dosagem % não muda: crie uma nova revisão.', v_status using errcode = '23514';
  end if;
  return coalesce(new, old);
end $$;


--
-- Name: fn_dosagem_recalc_teores(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.fn_dosagem_recalc_teores() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
declare
  v_dosagem_id uuid := coalesce(new.dosagem_id, old.dosagem_id);
begin
  update public.projeto_dosagem d set
    teor_ligante_alvo = coalesce((
      select sum(percentual) from public.projeto_dosagem_componente
       where dosagem_id = v_dosagem_id and classe in ('CAP','EMULSAO')
    ), 0),
    teor_rap_alvo = coalesce((
      select sum(percentual) from public.projeto_dosagem_componente
       where dosagem_id = v_dosagem_id and classe = 'RAP'
    ), 0),
    ligante_id = (
      select ligante_id from public.projeto_dosagem_componente
       where dosagem_id = v_dosagem_id and classe in ('CAP','EMULSAO')
       order by ordem limit 1
    )
  where d.id = v_dosagem_id;
  return coalesce(new, old);
end $$;




--
-- Name: fn_dosagem_so_leitura(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.fn_dosagem_so_leitura() RETURNS trigger
    LANGUAGE plpgsql
    SET search_path TO 'public'
    AS $$
begin
  if public.fn_chamador_privilegiado(tg_relid) then
    return coalesce(new, old);
  end if;
  if old.status not in ('aprovado', 'obsoleto') then
    return coalesce(new, old);
  end if;
  if tg_op = 'DELETE' then
    raise exception 'Dosagem % não pode ser apagada: crie uma nova revisão.', old.status using errcode = '23514';
  end if;
  if (to_jsonb(new) - array['status', 'aprovado_por', 'aprovado_em', 'justificativa', 'ativo', 'atualizado_em'])
     is distinct from
     (to_jsonb(old) - array['status', 'aprovado_por', 'aprovado_em', 'justificativa', 'ativo', 'atualizado_em']) then
    raise exception 'Dosagem % é só leitura: para mudar, crie uma nova revisão.', old.status using errcode = '23514';
  end if;
  return new;
end $$;


--
-- Name: fn_equipamento_gera_codigo(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.fn_equipamento_gera_codigo() RETURNS trigger
    LANGUAGE plpgsql
    SET search_path TO 'public'
    AS $$
begin
  if new.codigo is null or new.codigo = '' then
    new.codigo := 'EQ-' || lpad(nextval('public.equipamento_codigo_seq')::text, 6, '0');
  end if;
  return new;
end $$;


--
-- Name: fn_equipamento_gestor(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.fn_equipamento_gestor() RETURNS boolean
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
  select public.is_tenant_admin()
    or exists (
      select 1
        from public.projeto_membership pm
        join public.projeto p on p.id = pm.projeto_id
       where pm.user_id = auth.uid()
         and p.tenant_id = public.current_tenant_id()
         and pm.role in ('gestor','admin','owner')
    );
$$;




--
-- Name: fn_ficha_codigo_exibicao(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.fn_ficha_codigo_exibicao() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
begin
  if new.codigo_exibicao is null or new.codigo_exibicao = '' then
    new.codigo_exibicao := 'PCS-' ||
      lpad(nextval('public.ficha_codigo_exibicao_seq')::text, 6, '0');
  end if;
  return new;
end $$;


--
-- Name: fn_ficha_equipamento_trava_final(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.fn_ficha_equipamento_trava_final() RETURNS trigger
    LANGUAGE plpgsql
    SET search_path TO 'public'
    AS $$
declare
  v_ficha uuid;
  v_status text;
  v_obra uuid;
begin
  if public.fn_chamador_privilegiado(tg_relid) then
    return coalesce(new, old);
  end if;
  if public.is_tenant_admin() then
    return coalesce(new, old);
  end if;
  -- Fichas envolvidas: a nova (insert/update) e a antiga (update/delete), sem repetir.
  for v_ficha in
    select f from (
      select new.ficha_id as f where tg_op in ('INSERT', 'UPDATE')
      union
      select old.ficha_id where tg_op in ('UPDATE', 'DELETE')
    ) q
  loop
    select e.status, e.obra_id into v_status, v_obra from public.ficha_en_saio e where e.id = v_ficha;
    -- Ficha invisível para o chamador (RLS esconde, ou não existe): não dá para saber o status → recusa.
    if not found then
      raise exception 'Ficha não encontrada ou sem acesso: só quem enxerga a ficha vincula ou desvincula equipamento.'
        using errcode = '42501';
    end if;
    if v_status in ('validado', 'reprovado', 'repetido', 'descartado')
       and not public.user_is_gestor_for_obra(v_obra) then
      raise exception 'Ficha com status "%": só o gestor da obra ou o administrador vincula ou desvincula equipamento.', v_status
        using errcode = '42501';
    end if;
  end loop;
  return coalesce(new, old);
end $$;


--
-- Name: fn_ficha_trava_final(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.fn_ficha_trava_final() RETURNS trigger
    LANGUAGE plpgsql
    SET search_path TO 'public'
    AS $$
begin
  if public.fn_chamador_privilegiado(tg_relid) then
    return coalesce(new, old);
  end if;
  if old.status not in ('validado', 'reprovado', 'repetido', 'descartado') then
    return coalesce(new, old);
  end if;
  if public.is_tenant_admin() or public.user_is_gestor_for_obra(old.obra_id) then
    return coalesce(new, old);
  end if;
  raise exception 'Ficha com status "%": só o gestor da obra ou o administrador muda, edita ou apaga.', old.status
    using errcode = '42501';
end $$;


--
-- Name: fn_ficha_unique_id(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.fn_ficha_unique_id() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
begin
  if new.unique_id is null then
    new.unique_id := upper(new.fe_code) || '-' || to_char(new.criado_em, 'YYYY') || '-' ||
                     lpad((nextval('public.ficha_en_saio_seq')::text), 6, '0');
  end if;
  return new;
end $$;


--
-- Name: fn_ficha_versao(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.fn_ficha_versao() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
begin
  if (tg_op = 'UPDATE') and (
      coalesce(to_jsonb(new.resultado_bruto), '{}'::jsonb) is distinct from
      coalesce(to_jsonb(old.resultado_bruto), '{}'::jsonb)
      or coalesce(to_jsonb(new.atributos), '{}'::jsonb) is distinct from
      coalesce(to_jsonb(old.atributos), '{}'::jsonb)
    ) then
    insert into public.ficha_en_saio_versao
      (tenant_id, ficha_id, versao, atributos, resultado_bruto, resultado_calc, alterado_por, alterado_em)
    values
      (old.tenant_id, old.id, old.versao, old.atributos, old.resultado_bruto, old.resultado_calc, auth.uid(), now());
    new.versao := old.versao + 1;
  end if;
  return new;
end $$;


--
-- Name: fn_gravar_motorista(uuid, uuid, text, text); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.fn_gravar_motorista(p_caminhao uuid, p_tenant uuid, p_nome text, p_whatsapp text) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
declare
  v_nome text := btrim(coalesce(p_nome, ''));
  v_zap  text := public.normalizar_whatsapp(p_whatsapp);
begin
  if length(v_nome) < 2 or length(v_nome) > 120 then
    raise exception 'Informe o nome do motorista.' using errcode = '23514';
  end if;
  if v_zap is null then
    raise exception 'WhatsApp do motorista inválido (DDD + número).' using errcode = '23514';
  end if;
  insert into public.caminhao_motorista (caminhao_id, tenant_id, nome, whatsapp, atualizado_por, atualizado_em)
  values (p_caminhao, p_tenant, v_nome, v_zap, auth.uid(), now())
  on conflict (caminhao_id) do update
     set nome = excluded.nome, whatsapp = excluded.whatsapp,
         atualizado_por = excluded.atualizado_por, atualizado_em = excluded.atualizado_em;
end $$;


--
-- Name: fn_laboratorio_gestor(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.fn_laboratorio_gestor() RETURNS boolean
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
  select public.is_tenant_admin()
    or exists (
      select 1
        from public.projeto_membership pm
        join public.projeto p on p.id = pm.projeto_id
       where pm.user_id = auth.uid()
         and p.tenant_id = public.current_tenant_id()
         and pm.role in ('gestor','admin','owner')
    );
$$;




--
-- Name: fn_limite_obra_mais_restritivo(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.fn_limite_obra_mais_restritivo() RETURNS trigger
    LANGUAGE plpgsql
    SET search_path TO 'public'
    AS $$
declare
  v_padrao jsonb;
  v_frouxos text[];
begin
  if public.fn_chamador_privilegiado(tg_relid) then
    return new;
  end if;
  if new.obra_id is null then
    return new;
  end if;
  v_padrao := coalesce(public.fn_limite_padrao_do_cliente(new.tenant_id, new.tipo), '{}'::jsonb);

  select array_agg(r.campo order by r.campo) into v_frouxos
    from public.limite_campo_regra r
   where r.tipo = new.tipo
     and jsonb_typeof(new.valores -> r.campo) = 'number'
     and case r.direcao
           when 'min' then (new.valores ->> r.campo)::numeric
                           < coalesce(case when jsonb_typeof(v_padrao -> r.campo) = 'number'
                                           then (v_padrao ->> r.campo)::numeric end, r.normativo) - 1e-9
           else            (new.valores ->> r.campo)::numeric
                           > coalesce(case when jsonb_typeof(v_padrao -> r.campo) = 'number'
                                           then (v_padrao ->> r.campo)::numeric end, r.normativo) + 1e-9
         end;

  if v_frouxos is not null then
    raise exception 'A obra só pode apertar o limite do cliente, nunca afrouxar — revise: %.', array_to_string(v_frouxos, ', ')
      using errcode = '23514';
  end if;
  return new;
end $$;


--
-- Name: fn_limite_padrao_do_cliente(uuid, text); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.fn_limite_padrao_do_cliente(p_tenant uuid, p_tipo text) RETURNS jsonb
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
  select l.valores
    from public.limite_aceite l
   where l.tenant_id = p_tenant
     and l.tenant_id = public.current_tenant_id()
     and l.tipo = p_tipo
     and l.obra_id is null
$$;


--
-- Name: fn_lote_ciclo_guard(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.fn_lote_ciclo_guard() RETURNS trigger
    LANGUAGE plpgsql
    SET search_path TO 'public'
    AS $$
begin
  if public.fn_chamador_privilegiado(tg_relid) then
    return new;
  end if;
  if tg_op = 'INSERT' then
    if new.codigo is not null or new.aberto_em is not null or new.fechado_em is not null
       or new.reaberto_em is not null then
      raise exception 'Lote novo só se abre pela função abrir_lote.' using errcode = '42501';
    end if;
    return new;
  end if;
  if new.codigo is distinct from old.codigo
     or new.aberto_em is distinct from old.aberto_em or new.aberto_por is distinct from old.aberto_por
     or new.fechado_em is distinct from old.fechado_em or new.fechado_por is distinct from old.fechado_por
     or new.reaberto_em is distinct from old.reaberto_em or new.reaberto_por is distinct from old.reaberto_por
     or new.justificativa_reabertura is distinct from old.justificativa_reabertura
     or (old.codigo is not null and (
           new.usina_id is distinct from old.usina_id
        or new.dosagem_id is distinct from old.dosagem_id
        or new.data_usinagem is distinct from old.data_usinagem
        or new.obra_id is distinct from old.obra_id
        or new.ticket is distinct from old.ticket
        or new.quantidade_usinada_t is distinct from old.quantidade_usinada_t)) then
    raise exception 'Abertura, fechamento, identificação e quantidade do lote só mudam pelas funções do lote e das saídas.'
      using errcode = '42501';
  end if;
  return new;
end $$;


--
-- Name: fn_nc_carga_retida(uuid, uuid, uuid, text, text, numeric, numeric, numeric); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.fn_nc_carga_retida(p_tenant uuid, p_obra uuid, p_saida uuid, p_codigo text, p_usina_nome text, p_temp numeric, p_min numeric, p_max numeric) RETURNS uuid
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
declare
  v_id uuid;
begin
  insert into public.tarefa (tenant_id, obra_id, titulo, descricao, prioridade, origem_tipo, origem_id, origem_href, criado_por)
  values (p_tenant, p_obra,
          left(format('Carga %s retida: temperatura %s °C fora da faixa (usina %s)', p_codigo, p_temp, p_usina_nome), 200),
          format('Saída de carga %s da usina %s com temperatura %s °C, fora da faixa %s–%s °C. '
                 'Carga retida (não vale para transporte nem descarga). Verificar o funcionamento da usina.',
                 p_codigo, p_usina_nome, p_temp, p_min, p_max),
          'alta', 'nc', p_saida::text, '/c/' || p_codigo, auth.uid())
  returning id into v_id;
  perform public.fn_nc_numerar(v_id);
  update public.tarefa_nc set origem_nc = 'usina', referencia = p_codigo where tarefa_id = v_id;
  return v_id;
end $$;


--
-- Name: fn_nc_descarga_recusada(uuid, uuid, uuid, text, text, numeric, numeric, numeric); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.fn_nc_descarga_recusada(p_tenant uuid, p_obra uuid, p_descarga uuid, p_codigo text, p_usina_nome text, p_temp numeric, p_min numeric, p_max numeric) RETURNS uuid
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
declare v_id uuid;
begin
  insert into public.tarefa (tenant_id, obra_id, titulo, descricao, prioridade, origem_tipo, origem_id, origem_href, criado_por)
  values (p_tenant, p_obra,
          left(format('Carga %s recusada na pista: temperatura %s °C fora da faixa (usina %s)', p_codigo, p_temp, p_usina_nome), 200),
          format('Descarga da carga %s (usina %s) com temperatura %s °C na chegada, fora da faixa %s–%s °C. '
                 'Carga recusada na pista: retorno à usina, com foto; o gestor encerra a recusa.',
                 p_codigo, p_usina_nome, p_temp, p_min, p_max),
          'alta', 'nc', 'descarga:' || p_descarga::text, '/c/' || p_codigo, auth.uid())
  returning id into v_id;
  perform public.fn_nc_numerar(v_id);
  update public.tarefa_nc set origem_nc = 'descarga', referencia = p_codigo where tarefa_id = v_id;
  return v_id;
end $$;


--
-- Name: fn_nc_localizacao(uuid, uuid, uuid, text, uuid, text, text, text, numeric); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.fn_nc_localizacao(p_tenant uuid, p_obra uuid, p_lote uuid, p_lote_codigo text, p_saida uuid, p_codigo text, p_usina_nome text, p_motivo text, p_distancia numeric) RETURNS TABLE(nc_id uuid, nc_numero text, nova boolean)
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
declare
  v_fato text;
  v_nc   uuid;
  v_num  text;
begin
  v_fato := case p_motivo
    when 'fora' then format('carga %s emitida a %s m da usina %s (limite 500 m)', p_codigo, round(p_distancia), p_usina_nome)
    when 'sem_gps' then format('carga %s emitida sem a localização do celular (GPS negado ou sem sinal)', p_codigo)
    else format('carga %s emitida com a usina %s sem coordenada cadastrada', p_codigo, p_usina_nome)
  end;

  -- emissões não abrem duas NCs).
  select s.nc_localizacao_id into v_nc
    from public.saida_carga s
    join public.tarefa t on t.id = s.nc_localizacao_id
   where s.lote_id = p_lote and s.obra_id = p_obra and t.obra_id = p_obra and s.id <> p_saida
     and t.excluido_em is null and coalesce(t.etapa_nc, 'aberta') not in ('encerrada', 'cancelada')
   order by s.data_hora desc, s.criado_em desc
   limit 1;

  if v_nc is not null then
    insert into public.tarefa_comentario (tenant_id, tarefa_id, autor, conteudo)
    values (p_tenant, v_nc, auth.uid(), left('Ocorrência de localização: ' || v_fato || '.', 2000));
    return query select v_nc, (select t.numero from public.tarefa t where t.id = v_nc), false;
    return;
  end if;

  insert into public.tarefa (tenant_id, obra_id, titulo, descricao, prioridade, origem_tipo, origem_id, origem_href, criado_por)
  values (p_tenant, p_obra,
          -- 4b-c: título pelo motivo; sem GPS ou sem coordenada não se sabe onde foi emitido.
          left(case p_motivo
                 when 'fora' then format('Lote %s: ticket emitido fora do local da usina %s', p_lote_codigo, p_usina_nome)
                 when 'sem_gps' then format('Lote %s: ticket emitido sem localização do celular', p_lote_codigo)
                 else format('Lote %s: usina %s sem coordenada cadastrada (localização não conferida)', p_lote_codigo, p_usina_nome)
               end, 200),
          format('Inconformidade de localização na emissão do ticket (lote %s). 1ª ocorrência: %s. '
                 'As cargas seguintes do mesmo lote e obra com inconformidade entram como ocorrência desta NC.',
                 p_lote_codigo, v_fato),
          'alta', 'nc', 'localizacao:' || p_saida::text, '/lotes/' || p_lote::text, auth.uid())
  returning id into v_nc;
  v_num := public.fn_nc_numerar(v_nc);
  update public.tarefa_nc set origem_nc = 'usina', referencia = p_lote_codigo where tarefa_id = v_nc;
  return query select v_nc, v_num, true;
end $$;


--
-- Name: fn_nc_localizacao_descarga(uuid, uuid, uuid, text, uuid, text, text, numeric, text, numeric); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.fn_nc_localizacao_descarga(p_tenant uuid, p_obra uuid, p_lote uuid, p_lote_codigo text, p_descarga uuid, p_codigo text, p_rodovia text, p_km numeric, p_motivo text, p_distancia numeric) RETURNS TABLE(nc_id uuid, nc_numero text, nova boolean)
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
declare
  v_fato text;
  v_nc   uuid;
  v_num  text;
begin
  v_fato := case p_motivo
    when 'fora' then format('descarga da carga %s a %s m do km %s da %s (limite 500 m)', p_codigo, round(p_distancia), p_km, p_rodovia)
    else format('descarga da carga %s sem a localização do celular (GPS negado ou sem sinal)', p_codigo)
  end;
  select d.nc_localizacao_id into v_nc
    from public.descarga_carga d
    join public.tarefa t on t.id = d.nc_localizacao_id
   where d.lote_id = p_lote and d.obra_id = p_obra and t.obra_id = p_obra and d.id <> p_descarga
     and t.excluido_em is null and coalesce(t.etapa_nc, 'aberta') not in ('encerrada', 'cancelada')
   order by d.data_hora desc, d.criado_em desc
   limit 1;
  if v_nc is not null then
    insert into public.tarefa_comentario (tenant_id, tarefa_id, autor, conteudo)
    values (p_tenant, v_nc, auth.uid(), left('Ocorrência de localização: ' || v_fato || '.', 2000));
    return query select v_nc, (select t.numero from public.tarefa t where t.id = v_nc), false;
    return;
  end if;
  insert into public.tarefa (tenant_id, obra_id, titulo, descricao, prioridade, origem_tipo, origem_id, origem_href, criado_por)
  values (p_tenant, p_obra,
          left(case p_motivo
                 when 'fora' then format('Lote %s: descarga longe do km informado', p_lote_codigo)
                 else format('Lote %s: descarga sem localização do celular', p_lote_codigo)
               end, 200),
          format('Inconformidade de localização na descarga (lote %s). 1ª ocorrência: %s. '
                 'As descargas seguintes do mesmo lote e obra com inconformidade entram como ocorrência desta NC.',
                 p_lote_codigo, v_fato),
          'alta', 'nc', 'descarga-localizacao:' || p_descarga::text, '/lotes/' || p_lote::text, auth.uid())
  returning id into v_nc;
  v_num := public.fn_nc_numerar(v_nc);
  update public.tarefa_nc set origem_nc = 'descarga', referencia = p_lote_codigo where tarefa_id = v_nc;
  return query select v_nc, v_num, true;
end $$;


--
-- Name: fn_nc_numerar(uuid); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.fn_nc_numerar(p_nc uuid) RETURNS text
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
declare
  v_tenant uuid;
  v_obra   uuid;
  v_numero text;
begin
  select t.tenant_id, t.obra_id, t.numero into v_tenant, v_obra, v_numero from public.tarefa t where t.id = p_nc;
  if v_numero is not null then
    return v_numero;
  end if;
  v_numero := public.fn_nc_proximo_numero(v_tenant, v_obra);
  update public.tarefa set numero = v_numero where id = p_nc;
  return v_numero;
end $$;


--
-- Name: fn_nc_proximo_numero(uuid, uuid); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.fn_nc_proximo_numero(p_tenant uuid, p_obra uuid) RETURNS text
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $_$
declare
  v_ano integer := extract(year from (now() at time zone 'America/Sao_Paulo'))::integer;
  v_seq integer;
begin
  -- Chamável pela API (o trigger INVOKER roda como o usuário): não revela número de outro tenant.
  if public.current_tenant_id() is not null and p_tenant is distinct from public.current_tenant_id() then
    raise exception 'Obra de outro cliente.' using errcode = '42501';
  end if;
  perform pg_advisory_xact_lock(hashtextextended('nc:' || p_obra::text || ':' || v_ano::text, 0));
  select coalesce(max(substring(t.numero from '^NC-[0-9]{4}-([0-9]+)$')::integer), 0) + 1
    into v_seq
    from public.tarefa t
   where t.tenant_id = p_tenant
     and t.obra_id = p_obra
     and t.numero like 'NC-' || v_ano::text || '-%';
  -- lpad corta texto maior que 4; a partir de 10000 vai o número inteiro.
  return 'NC-' || v_ano::text || '-' || case when v_seq > 9999 then v_seq::text else lpad(v_seq::text, 4, '0') end;
end $_$;


--
-- Name: fn_pavimento_camada_tipo_seed(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.fn_pavimento_camada_tipo_seed() RETURNS trigger
    LANGUAGE plpgsql
    SET search_path TO 'public'
    AS $$
begin
  insert into public.pavimento_camada_tipo (tenant_id, grupo, nome, ordem) values
    (new.id, 'estrutura_pavimento', 'Sub-Base', 1),
    (new.id, 'estrutura_pavimento', 'Base', 2),
    (new.id, 'revestimento', 'Camada de ligação', 3),
    (new.id, 'revestimento', 'Revestimento', 4)
  on conflict (tenant_id, grupo, nome) do nothing;
  return new;
end $$;


--
-- Name: fn_periodo_aplicacoes_abertas(uuid); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.fn_periodo_aplicacoes_abertas(p_periodo uuid) RETURNS integer
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
  select count(*)::int
    from public.aplicacao_cbuq ap
   where ap.periodo_medicao_id = p_periodo
     and ap.tenant_id = public.current_tenant_id()
     and ap.excluido_em is null
     and ap.por_descarga
     and ap.fechada_em is null
     and ap.status in ('rascunho', 'em_execucao')
     and ap.quantidade_t > 0
$$;




--
-- Name: fn_periodo_assert_aberto(uuid); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.fn_periodo_assert_aberto(p_aplicacao uuid) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
declare
  v_per    uuid;
  v_status text;
begin
  select ap.periodo_medicao_id into v_per
    from public.aplicacao_cbuq ap
   where ap.id = p_aplicacao and ap.tenant_id = public.current_tenant_id();
  if v_per is null then
    return;
  end if;
  perform pg_advisory_xact_lock_shared(hashtextextended(v_per::text, 0));
  select p.status into v_status from public.periodo_medicao p where p.id = v_per;
  if v_status is distinct from 'aberto' then
    raise exception 'Período de medição % : a aplicação desta descarga não pode mudar. Reabra o período.',
      coalesce(v_status, 'não encontrado') using errcode = 'PM001';
  end if;
end $$;




--
-- Name: fn_periodo_medicao_immutable(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.fn_periodo_medicao_immutable() RETURNS trigger
    LANGUAGE plpgsql
    SET search_path TO 'public'
    AS $$
declare
  v_just text;
begin
  if tg_op = 'UPDATE' and old.status = 'fechado' then
    if new.status = 'cancelado' then
      return new;
    end if;
    if new.status = 'aberto' then
      if not public.fn_chamador_privilegiado(tg_relid) then
        if not (public.is_tenant_admin() or public.user_is_gestor_for_obra(old.obra_id)) then
          raise exception 'Só o admin do cliente ou o gestor da obra reabre um período de medição fechado.'
            using errcode = '42501';
        end if;
        v_just := btrim(coalesce(new.justificativa_reabertura, ''), E' \t\r\n');
        if length(v_just) < 10 or v_just is not distinct from btrim(coalesce(old.justificativa_reabertura, ''), E' \t\r\n') then
          raise exception 'Reabrir o período exige uma justificativa nova de pelo menos 10 caracteres.'
            using errcode = 'check_violation';
        end if;
        new.justificativa_reabertura := v_just;
      end if;
      new.fechado_em := null;
      new.valor_acumulado := null;
      return new;
    end if;
    raise exception 'Período de medição fechado só pode ser reaberto (com justificativa) ou cancelado'
      using errcode = 'check_violation';
  end if;
  return new;
end $$;




--
-- Name: fn_pm_aplicacao_aberta(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.fn_pm_aplicacao_aberta() RETURNS trigger
    LANGUAGE plpgsql
    SET search_path TO 'public'
    AS $$
declare
  v_n int;
begin
  if public.fn_chamador_privilegiado(tg_relid) then
    return new;
  end if;
  perform pg_advisory_xact_lock(hashtextextended(old.id::text, 0));
  v_n := public.fn_periodo_aplicacoes_abertas(old.id);
  if v_n > 0 then
    raise exception 'O período tem % aplicação(ões) aberta(s): informe a área e feche cada uma antes de sair de "aberto".', v_n
      using errcode = 'PM002';
  end if;
  return new;
end $$;




--
-- Name: fn_pm_vincula_aplicacoes(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.fn_pm_vincula_aplicacoes() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
declare
  v_n int;
begin
  if new.excluido_em is not null or new.status = 'cancelado' then
    return null;
  end if;
  select count(*) into v_n
    from public.periodo_medicao p
   where p.tenant_id = new.tenant_id and p.obra_id = new.obra_id
     and p.excluido_em is null and p.status <> 'cancelado'
     and date_trunc('month', p.mes_referencia::timestamp) = date_trunc('month', new.mes_referencia::timestamp);
  if v_n = 1 then
    update public.aplicacao_cbuq ap set periodo_medicao_id = new.id
     where ap.tenant_id = new.tenant_id and ap.obra_id = new.obra_id
       and ap.periodo_medicao_id is null and ap.excluido_em is null
       and date_trunc('month', ap.data_aplicacao::timestamp) = date_trunc('month', new.mes_referencia::timestamp);
  end if;
  return null;
end $$;




--
-- Name: fn_producao_periodo_aberto(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.fn_producao_periodo_aberto() RETURNS trigger
    LANGUAGE plpgsql
    SET search_path TO 'public'
    AS $$
declare
  v_id     uuid;
  v_status text;
begin
  if public.fn_chamador_privilegiado(tg_relid) then
    return coalesce(new, old);
  end if;
  -- Período da linha antiga (update/delete) e da nova (insert/update): mover linha para dentro ou
  -- para fora de período não-aberto também é recusado.
  for v_id in
    select distinct x from unnest(array[
      case when tg_op in ('UPDATE', 'DELETE') then old.periodo_medicao_id end,
      case when tg_op in ('INSERT', 'UPDATE') then new.periodo_medicao_id end
    ]) x where x is not null
  loop
    select p.status into v_status from public.periodo_medicao p where p.id = v_id;
    if v_status is distinct from 'aberto' then
      raise exception 'Período de medição % (ou não visível): a produção não pode ser inserida, editada nem apagada. Reabra o período.',
        coalesce(v_status, 'não encontrado') using errcode = '23514';
    end if;
  end loop;
  return coalesce(new, old);
end $$;




--
-- Name: fn_saida_atualiza_lote(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.fn_saida_atualiza_lote() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
begin
  update public.lote_usinagem lu
     set quantidade_usinada_t = coalesce((
           select sum(s.peso_t) from public.saida_carga s
            where s.lote_id = new.lote_id and s.status <> 'cancelada'), 0)
   where lu.id = new.lote_id;
  return null;
end $$;


--
-- Name: fn_saida_gravar(boolean, uuid, uuid, uuid, uuid, text, numeric, text, text, numeric, numeric, uuid, text, text, text, text[], text, text, text, text, timestamp with time zone, numeric, numeric, numeric, timestamp with time zone, text, text, text, boolean); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.fn_saida_gravar(p_offline boolean, p_id uuid, p_lote uuid, p_caminhao uuid, p_obra uuid, p_rodovia text, p_km numeric, p_sentido text, p_faixa text, p_peso_t numeric, p_temperatura_c numeric, p_termometro uuid, p_foto_termometro_key text, p_foto_termometro_mime text, p_ticket_balanca text, p_codigos text[], p_justificativa_peso text, p_justificativa_empreiteira text, p_motorista_nome text, p_motorista_whatsapp text, p_data_hora timestamp with time zone, p_gps_lat numeric, p_gps_lng numeric, p_gps_precisao_m numeric, p_gps_lido_em timestamp with time zone, p_foto_caminhao_key text, p_foto_caminhao_original_key text, p_foto_caminhao_mime text, p_copia_desatualizada boolean) RETURNS TABLE(saida_id uuid, saida_codigo text, saida_status text, saida_nc uuid, saida_nc_numero text, saida_localizacao text, saida_nc_localizacao uuid, saida_nc_localizacao_numero text, saida_nc_localizacao_nova boolean, saida_conferencia text[], saida_replay boolean)
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
declare
  v_tenant   uuid := public.current_tenant_id();
  v_uid      uuid := auth.uid();
  v_quando   timestamptz := coalesce(p_data_hora, now());
  v_dia      date;
  l          record;
  cam        record;
  mot        record;
  ex         record;
  v_tem_mot  boolean := false;
  v_usina    text;
  v_min      numeric;
  v_max      numeric;
  v_status   text := 'emitida';
  v_acima    boolean;
  v_nao_hab  boolean;
  v_fora     boolean;
  v_codigo   text;
  v_c        text;
  v_id       uuid;
  v_nc       uuid;
  v_rodovia  text := btrim(coalesce(p_rodovia, ''));
  v_pasta    text;
  v_com_gps  boolean;
  v_usina_pt geography;
  v_dist     numeric;
  v_loc      text;
  v_impreciso boolean := false;
  v_prec     numeric;
  v_ncl_id   uuid;
  v_ncl_num  text;
  v_ncl_nova boolean := false;
  v_motivos  text[] := '{}';
  v_fotos_pend boolean := false;
  v_ft_key   text := p_foto_termometro_key;
  v_ft_mime  text := p_foto_termometro_mime;
  v_fc_key   text := p_foto_caminhao_key;
  v_fo_key   text := p_foto_caminhao_original_key;
  v_fc_mime  text := p_foto_caminhao_mime;
begin
  if v_tenant is null or v_uid is null then
    raise exception 'Sessão não confirmada.' using errcode = '28000';
  end if;
  v_pasta := v_tenant::text || '/saida/%';

  -- Replay pela chave do cliente (mesmo id gerado no celular, online ou pela fila): devolve o que já foi
  -- gravado, sem duplicar (5b: a rede pode cair DEPOIS do commit online e a fila reenviar a mesma saída).
  if p_offline and p_id is null then
    raise exception 'Identificador da saída ausente.' using errcode = '23514';
  end if;
  if p_id is not null then
    select s.id, s.tenant_id, s.usina_id, s.codigo, s.status, s.nc_id, s.localizacao, s.nc_localizacao_id,
           s.conferencia_motivos
      into ex from public.saida_carga s where s.id = p_id;
    if found then
      if ex.tenant_id <> v_tenant or not public.pode_registrar_saida(ex.usina_id) then
        raise exception 'Sem permissão para registrar saída neste lote.' using errcode = '42501';
      end if;
      return query select ex.id, ex.codigo, ex.status, ex.nc_id, (select t.numero from public.tarefa t where t.id = ex.nc_id),
                          ex.localizacao, ex.nc_localizacao_id,
                          (select t.numero from public.tarefa t where t.id = ex.nc_localizacao_id), false,
                          coalesce(ex.conferencia_motivos, '{}'), true;
      return;
    end if;
  end if;

  select lu.id, lu.usina_id, lu.dosagem_id, lu.fechado_em, lu.codigo into l
    from public.lote_usinagem lu
   where lu.id = p_lote and lu.tenant_id = v_tenant and lu.obra_id is null and lu.codigo is not null
     for update;
  if not found or not public.pode_registrar_saida(l.usina_id) then
    raise exception 'Sem permissão para registrar saída neste lote.' using errcode = '42501';
  end if;
  if l.fechado_em is not null then
    if not p_offline then
      raise exception 'O lote está fechado: não recebe saída.' using errcode = '23514';
    end if;
    v_motivos := v_motivos || text 'lote_fechado';
  end if;
  if v_quando > now() + interval '5 minutes' then
    if not p_offline then
      raise exception 'Data e hora da saída no futuro.' using errcode = '23514';
    end if;
    v_motivos := v_motivos || text 'hora_futura';
    v_quando := now();
  end if;
  v_dia := (v_quando at time zone 'America/Sao_Paulo')::date;

  if not exists (select 1 from public.usina_obra uo where uo.usina_id = l.usina_id and uo.obra_id = p_obra) then
    if not p_offline or not exists (select 1 from public.obra o where o.id = p_obra and o.tenant_id = v_tenant) then
      raise exception 'A obra de destino não é atendida por esta usina.' using errcode = '23503';
    end if;
    v_motivos := v_motivos || text 'obra_nao_atendida';
  end if;

  select c.id, c.placa, c.capacidade_t, c.empreiteira_id, (c.excluido_em is null and c.ativo) as ok into cam
    from public.caminhao c
   where c.id = p_caminhao and c.tenant_id = v_tenant;
  if not found or (not cam.ok and not p_offline) then
    raise exception 'Caminhão não encontrado ou inativo.' using errcode = '23503';
  end if;
  if not cam.ok or not public.caminhao_completo(cam.id) then
    if not p_offline then
      raise exception 'O caminhão precisa das 3 fotos para receber saída.' using errcode = '23514';
    end if;
    v_motivos := v_motivos || text 'caminhao_invalido';
  end if;

  -- Motorista: troca na própria saída (vale para o caminhão). Offline: troca inválida vira pendência.
  if nullif(btrim(coalesce(p_motorista_nome, '')), '') is not null
     or nullif(btrim(coalesce(p_motorista_whatsapp, '')), '') is not null then
    if p_offline then
      begin
        perform public.fn_gravar_motorista(cam.id, v_tenant, p_motorista_nome, p_motorista_whatsapp);
      exception when others then
        v_motivos := v_motivos || text 'motorista_invalido';
      end;
    else
      perform public.fn_gravar_motorista(cam.id, v_tenant, p_motorista_nome, p_motorista_whatsapp);
    end if;
  end if;
  select m.nome, m.whatsapp into mot from public.caminhao_motorista m where m.caminhao_id = cam.id;
  v_tem_mot := found;
  if not v_tem_mot then
    if not p_offline then
      raise exception 'Informe o motorista do caminhão (nome e WhatsApp).' using errcode = '23514';
    end if;
    if not ('motorista_invalido' = any(v_motivos)) then
      v_motivos := v_motivos || text 'motorista_invalido';
    end if;
  end if;

  if not exists (
    select 1 from public.equipamento e
     where e.id = p_termometro and e.tenant_id = v_tenant and e.ativo and e.excluido_em is null
       and e.tipo = 'termometro'
       and e.data_validade is not null and e.data_validade >= v_dia
       and (e.data_calibracao is null or e.data_calibracao <= v_dia)
  ) then
    if not p_offline or not exists (select 1 from public.equipamento e where e.id = p_termometro and e.tenant_id = v_tenant) then
      raise exception 'Escolha um termômetro com calibração vigente na data da saída.' using errcode = '23503';
    end if;
    v_motivos := v_motivos || text 'termometro_invalido';
  end if;

  -- Fotos. Offline: chegam depois (L27), a saída grava com `fotos_pendentes` e sem chave.
  if p_offline then
    v_fotos_pend := true;
    v_ft_key := null; v_ft_mime := null; v_fc_key := null; v_fo_key := null; v_fc_mime := null;
  else
    if nullif(btrim(coalesce(p_foto_termometro_key, '')), '') is null
       or p_foto_termometro_key not like v_pasta
       or coalesce(p_foto_termometro_mime, '') not like 'image/%' then
      raise exception 'A foto da leitura do termômetro é obrigatória.' using errcode = '23514';
    end if;
    -- antigo), não é exigida nem guardada: o gatilho trg_saida_sem_foto_original a põe na fila de apagar.
    if nullif(btrim(coalesce(p_foto_caminhao_key, '')), '') is null
       or p_foto_caminhao_key not like v_pasta
       or coalesce(p_foto_caminhao_mime, '') not like 'image/%' then
      raise exception 'A foto do caminhão com estampa é obrigatória.' using errcode = '23514';
    end if;
  end if;

  v_com_gps := p_gps_lat is not null and p_gps_lng is not null and p_gps_precisao_m is not null;
  if v_com_gps and (p_gps_lat not between -90 and 90 or p_gps_lng not between -180 and 180
                    or p_gps_precisao_m <= 0 or p_gps_precisao_m > 1000000) then
    raise exception 'Localização do celular inválida.' using errcode = '23514';
  end if;
  v_prec := case when v_com_gps then greatest(round(p_gps_precisao_m, 1), 0.1) end;

  if p_peso_t is null or p_peso_t <= 0 then
    raise exception 'Peso inválido.' using errcode = '23514';
  end if;
  v_acima := p_peso_t > cam.capacidade_t;
  v_nao_hab := not exists (
    select 1 from public.obra_empreiteira oe
     where oe.obra_id = p_obra and oe.empreiteira_id = cam.empreiteira_id and oe.tenant_id = v_tenant
       and oe.ativa and oe.excluido_em is null
       and (oe.data_inicio is null or oe.data_inicio <= v_dia)
       and (oe.data_fim is null or oe.data_fim >= v_dia)
  );
  if (v_acima and nullif(btrim(coalesce(p_justificativa_peso, '')), '') is null)
     or (v_nao_hab and nullif(btrim(coalesce(p_justificativa_empreiteira, '')), '') is null) then
    if not p_offline then
      if v_acima and nullif(btrim(coalesce(p_justificativa_peso, '')), '') is null then
        raise exception 'Peso acima da capacidade do caminhão: a justificativa é obrigatória.' using errcode = '23514';
      end if;
      raise exception 'Empreiteira do caminhão sem habilitação vigente na obra de destino: a justificativa é obrigatória.'
        using errcode = '23514';
    end if;
    v_motivos := v_motivos || text 'justificativa_ausente';
  end if;

  if nullif(btrim(coalesce(p_ticket_balanca, '')), '') is null then
    raise exception 'Informe o ticket da balança ou a nota.' using errcode = '23514';
  end if;
  if exists (
    select 1 from public.saida_carga s
     where s.usina_id = l.usina_id and lower(btrim(s.ticket_balanca)) = lower(btrim(p_ticket_balanca))
       and s.status <> 'cancelada'
  ) then
    if not p_offline then
      raise exception 'Ticket da balança já usado em outra saída desta usina.' using errcode = '23505';
    end if;
    v_motivos := v_motivos || text 'ticket_repetido';
  end if;

  -- Destino: rodovia dos trechos da obra (obra sem trecho aceita a digitada); km fora do trecho = aviso.
  if v_rodovia = '' then
    raise exception 'Informe a rodovia de destino.' using errcode = '23514';
  end if;
  if exists (select 1 from public.trecho t where t.obra_id = p_obra and t.excluido_em is null)
     and not exists (select 1 from public.trecho t
                      where t.obra_id = p_obra and t.excluido_em is null
                        and upper(btrim(t.rodovia)) = upper(v_rodovia)) then
    if not p_offline then
      raise exception 'A rodovia não é de um trecho da obra de destino.' using errcode = '23514';
    end if;
    v_motivos := v_motivos || text 'rodovia_fora_da_obra';
  end if;
  v_fora := not exists (
    select 1 from public.trecho t
     where t.obra_id = p_obra and t.excluido_em is null and upper(btrim(t.rodovia)) = upper(v_rodovia)
       and p_km between t.km_inicial and coalesce(t.km_final, t.km_inicial)
  );

  select f.min_c, f.max_c into v_min, v_max from public.faixa_temperatura_saida(l.dosagem_id, p_obra) f;
  if p_temperatura_c is null then
    raise exception 'Informe a temperatura.' using errcode = '23514';
  end if;
  if p_temperatura_c < v_min or p_temperatura_c > v_max then
    v_status := 'retida';
  end if;

  select coalesce(
           case when u.latitude is not null and u.longitude is not null
                then st_setsrid(st_makepoint(u.longitude::float8, u.latitude::float8), 4326)::geography end,
           u.geom::geography),
         u.nome
    into v_usina_pt, v_usina
    from public.usina u where u.id = l.usina_id;
  if not v_com_gps then
    v_loc := 'sem_gps';
  elsif v_usina_pt is null then
    v_loc := 'usina_sem_coordenada';
  else
    v_dist := round(st_distance(
                st_setsrid(st_makepoint(p_gps_lng::float8, p_gps_lat::float8), 4326)::geography, v_usina_pt)::numeric, 1);
    v_loc := case when v_dist > 500 then 'fora' else 'conforme' end;
  end if;
  v_impreciso := v_com_gps and v_prec > 100;

  -- Código. Online: o 1º candidato livre (gerados no servidor). Offline: o código do celular, já entregue
  if p_codigos is null or cardinality(p_codigos) = 0 then
    raise exception 'Código da carga ausente.' using errcode = '23514';
  end if;
  foreach v_c in array p_codigos loop
    if not public.codigo_carga_valido(v_c) then
      raise exception 'Código da carga inválido.' using errcode = '23514';
    end if;
    v_c := upper(regexp_replace(v_c, '[\s-]', '', 'g'));
    v_c := substr(v_c, 1, 4) || '-' || substr(v_c, 5, 4);
    if v_codigo is null and not exists (select 1 from public.saida_carga s where s.codigo = v_c) then
      v_codigo := v_c;
    end if;
  end loop;
  if v_codigo is null then
    if not p_offline then
      raise exception 'Código da carga já usado; tente de novo.' using errcode = '40001';
    end if;
    v_codigo := substr(upper(regexp_replace(p_codigos[1], '[\s-]', '', 'g')), 1, 4) || '-'
             || substr(upper(regexp_replace(p_codigos[1], '[\s-]', '', 'g')), 5, 4);
    v_motivos := v_motivos || text 'codigo_repetido';
  end if;
  if p_offline and coalesce(p_copia_desatualizada, false) then
    v_motivos := v_motivos || text 'copia_desatualizada';
  end if;

  begin
  insert into public.saida_carga (
    id, tenant_id, lote_id, usina_id, caminhao_id, placa, data_hora, peso_t, temperatura_c,
    temperatura_min_c, temperatura_max_c, termometro_id, foto_termometro_key, foto_termometro_mime,
    ticket_balanca, obra_id, rodovia, km, km_fora_trecho, sentido, faixa, codigo, status,
    peso_acima_capacidade, justificativa_peso, empreiteira_nao_habilitada, justificativa_empreiteira, criado_por,
    gps_lat, gps_lng, gps_precisao_m, gps_distancia_m, localizacao, localizacao_imprecisa,
    foto_caminhao_key, foto_caminhao_original_key, foto_caminhao_mime,
    gps_lido_em, origem, conferencia_motivos, conferencia_status, fotos_pendentes)
  values (
    coalesce(p_id, gen_random_uuid()), v_tenant, l.id, l.usina_id, cam.id, cam.placa, v_quando, p_peso_t, p_temperatura_c,
    v_min, v_max, p_termometro, v_ft_key, v_ft_mime,
    btrim(p_ticket_balanca), p_obra, upper(v_rodovia), p_km, v_fora, p_sentido, p_faixa, v_codigo, v_status,
    v_acima, case when v_acima then nullif(btrim(coalesce(p_justificativa_peso, '')), '') end,
    v_nao_hab, case when v_nao_hab then nullif(btrim(coalesce(p_justificativa_empreiteira, '')), '') end, v_uid,
    case when v_com_gps then p_gps_lat end, case when v_com_gps then p_gps_lng end,
    v_prec, v_dist, v_loc, v_impreciso,
    v_fc_key, v_fo_key, v_fc_mime,
    case when v_com_gps then p_gps_lido_em end,
    case when p_offline then 'offline' else 'online' end,
    case when cardinality(v_motivos) > 0 then v_motivos end,
    case when cardinality(v_motivos) > 0 then 'pendente' end,
    v_fotos_pend)
  returning id into v_id;
  exception when unique_violation then
    -- Corrida entre duas saídas: o índice decide qual regra foi violada. Offline: 40001 (a fila tenta de
    -- novo e, na volta, a função vê o conflito e marca a pendência).
    get stacked diagnostics v_c = constraint_name;
    if v_c = 'ux_saida_carga_codigo' or p_offline then
      raise exception 'Código da carga ou ticket em uso por outra gravação simultânea; tente de novo.' using errcode = '40001';
    end if;
    raise exception 'Ticket da balança já usado em outra saída desta usina.' using errcode = '23505';
  end;

  if v_tem_mot then
    insert into public.saida_carga_motorista (saida_id, tenant_id, obra_id, usina_id, nome, whatsapp)
    values (v_id, v_tenant, p_obra, l.usina_id, mot.nome, mot.whatsapp);
  end if;

  if v_status = 'retida' then
    v_nc := public.fn_nc_carga_retida(v_tenant, p_obra, v_id, v_codigo, v_usina, p_temperatura_c, v_min, v_max);
    update public.saida_carga set nc_id = v_nc where id = v_id;
  end if;

  -- Inconformidade de localização (fora, sem GPS, usina sem coordenada): NC do lote, na mesma transação.
  if v_loc <> 'conforme' then
    select f.nc_id, f.nc_numero, f.nova into v_ncl_id, v_ncl_num, v_ncl_nova
      from public.fn_nc_localizacao(v_tenant, p_obra, l.id, l.codigo, v_id, v_codigo, v_usina, v_loc, v_dist) f;
    update public.saida_carga set nc_localizacao_id = v_ncl_id where id = v_id;
  end if;

  return query select v_id, v_codigo, v_status, v_nc, (select t.numero from public.tarefa t where t.id = v_nc),
                      v_loc, v_ncl_id, v_ncl_num, v_ncl_nova, v_motivos, false;
end $$;


--
-- Name: fn_saida_sem_foto_original(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.fn_saida_sem_foto_original() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
declare
  k text := nullif(btrim(coalesce(new.foto_caminhao_original_key, '')), '');
begin
  if public.fn_chave_e_foto_original(new.tenant_id, k)
     and k is distinct from new.foto_caminhao_key
     and k is distinct from new.foto_termometro_key
     and k is distinct from new.retencao_foto_key
     and not exists (select 1 from public.fn_chaves_foto_em_uso() u where u = k) then
    insert into public.foto_original_purga (chave) values (k) on conflict (chave) do nothing;
  end if;
  new.foto_caminhao_original_key := null;
  return new;
end $$;


--
-- Name: fn_sync_aplicacao_cbuq(jsonb); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.fn_sync_aplicacao_cbuq(p_payload jsonb) RETURNS jsonb
    LANGUAGE plpgsql
    SET search_path TO 'public'
    AS $$
declare
  v_tenant       uuid  := public.current_tenant_id();
  v_user         uuid  := auth.uid();
  v_obra         uuid  := (p_payload->>'obra_id')::uuid;
  v_trecho       jsonb := p_payload->'trecho';
  v_aplic        jsonb := p_payload->'aplicacao';
  v_aplicacao_id uuid  := (v_aplic->>'id')::uuid;
  v_trecho_id    uuid  := (v_trecho->>'id')::uuid;
  v_rows         int;
begin
  if exists (select 1 from public.aplicacao_cbuq where id = v_aplicacao_id) then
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




--
-- Name: fn_sync_descarga(uuid, uuid, text, text, numeric, text, numeric, uuid, timestamp with time zone, numeric, numeric, numeric, timestamp with time zone, uuid, uuid, text, numeric, text, text, text, timestamp with time zone, uuid); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.fn_sync_descarga(p_id uuid, p_obra uuid, p_codigo text, p_rodovia text, p_km numeric, p_faixa text, p_temperatura_c numeric, p_termometro uuid, p_data_hora timestamp with time zone, p_gps_lat numeric DEFAULT NULL::numeric, p_gps_lng numeric DEFAULT NULL::numeric, p_gps_precisao_m numeric DEFAULT NULL::numeric, p_gps_lido_em timestamp with time zone DEFAULT NULL::timestamp with time zone, p_aplicacao uuid DEFAULT NULL::uuid, p_aplicacao_trecho uuid DEFAULT NULL::uuid, p_aplicacao_motivo text DEFAULT NULL::text, p_aplicacao_espessura numeric DEFAULT NULL::numeric, p_aplicacao_camada text DEFAULT NULL::text, p_justificativa_obra text DEFAULT NULL::text, p_justificativa_km text DEFAULT NULL::text, p_enfileirada_em timestamp with time zone DEFAULT NULL::timestamp with time zone, p_aplicacao_periodo uuid DEFAULT NULL::uuid) RETURNS TABLE(descarga_id uuid, descarga_status text, descarga_codigo text, descarga_nc uuid, descarga_nc_numero text, descarga_localizacao text, descarga_nc_localizacao uuid, descarga_nc_localizacao_numero text, descarga_nc_localizacao_nova boolean, descarga_aplicacao uuid, descarga_conferencia text[], descarga_replay boolean)
    LANGUAGE sql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
  select * from public.fn_descarga_gravar(true, p_id, p_obra, p_codigo, p_data_hora, p_rodovia, p_km, p_faixa,
    p_temperatura_c, p_termometro, null, null, null, null,
    p_gps_lat, p_gps_lng, p_gps_precisao_m, p_gps_lido_em, p_aplicacao, p_aplicacao_trecho, p_aplicacao_motivo,
    p_aplicacao_espessura, p_aplicacao_camada, p_justificativa_obra, p_justificativa_km, p_enfileirada_em, p_aplicacao_periodo)
$$;




--
-- Name: fn_sync_ensaio_campo(jsonb); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.fn_sync_ensaio_campo(p_payload jsonb) RETURNS jsonb
    LANGUAGE plpgsql
    SET search_path TO 'public'
    AS $$
declare
  v_tenant    uuid   := public.current_tenant_id();
  v_user      uuid   := auth.uid();
  v_obra      uuid   := (p_payload->>'obra_id')::uuid;
  v_trecho    jsonb  := p_payload->'trecho';
  v_ensaio    jsonb  := p_payload->'ensaio';
  v_ensaio_id uuid   := (v_ensaio->>'id')::uuid;
  v_trecho_id uuid   := (v_trecho->>'id')::uuid;
  v_rows      int;
begin
  -- Idempotência: ensaio já existe (replay de operação já aplicada).
  -- RLS filtra: só é visível se for do próprio tenant.
  if exists (select 1 from public.ensaio_campo where id = v_ensaio_id) then
    return jsonb_build_object('inserted', false, 'ensaioCampoId', v_ensaio_id);
  end if;

  -- 1. trecho (on conflict: replay parcial de tentativa anterior)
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

  -- 2. ensaio_campo
  insert into public.ensaio_campo (
    id, tenant_id, obra_id, trecho_id, aplicacao_id,
    tipo_ensaio, data_ensaio, responsavel, laboratorio, observacao, criado_por
  ) values (
    v_ensaio_id, v_tenant, v_obra, v_trecho_id,
    nullif(v_ensaio->>'aplicacao_id', '')::uuid,
    v_ensaio->>'tipo_ensaio',
    (v_ensaio->>'data_ensaio')::date,
    nullif(v_ensaio->>'responsavel', ''),
    nullif(v_ensaio->>'laboratorio', ''),
    nullif(v_ensaio->>'observacao', ''),
    v_user
  )
  on conflict (id) do nothing;

  -- tenant chega aqui e é engolido pelo `do nothing`. Sem esta checagem a
  -- função reportaria sucesso e o client apagaria a operação da fila.
  get diagnostics v_rows = row_count;
  if v_rows = 0 then
    raise exception 'conflito de identificador: o ensaio de campo nao foi gravado'
      using errcode = '23505';
  end if;

  -- 3. corpo_prova (batch via jsonb_array_elements)
  insert into public.corpo_prova (
    id, tenant_id, ensaio_campo_id,
    cp_numero, data_extracao,
    densidade_cp_extraido, densidade_dosagem_laboratorio,
    gc_percent, teor_aferido, conforme, observacao, criado_por
  )
  select
    (cp->>'id')::uuid, v_tenant, v_ensaio_id,
    cp->>'cp_numero', (cp->>'data_extracao')::date,
    nullif(cp->>'densidade_cp_extraido','')::numeric,
    nullif(cp->>'densidade_dosagem_laboratorio','')::numeric,
    nullif(cp->>'gc_percent','')::numeric,
    nullif(cp->>'teor_aferido','')::numeric,
    nullif(cp->>'conforme','')::boolean,
    nullif(cp->>'observacao',''),
    v_user
  from jsonb_array_elements(p_payload->'corpos_prova') as cp
  on conflict (id) do nothing;

  return jsonb_build_object('inserted', true, 'ensaioCampoId', v_ensaio_id);
end $$;




--
-- Name: fn_sync_ponto_coleta(jsonb); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.fn_sync_ponto_coleta(p_payload jsonb) RETURNS jsonb
    LANGUAGE plpgsql
    SET search_path TO 'public'
    AS $$
declare
  v_tenant     uuid  := public.current_tenant_id();
  v_user       uuid  := auth.uid();
  v_jazida_id  uuid  := (p_payload->>'jazida_id')::uuid;
  v_ponto      jsonb := p_payload->'ponto';
  v_ponto_id   uuid  := (v_ponto->>'id')::uuid;
  v_rows       int;
begin
  -- inexistente quanto jazida de outro tenant — e com isso fecha o
  -- envenenamento de `jazida_evidencia`, cujo conflict target
  -- `(jazida_id, item_key)` não carrega tenant.
  if not exists (select 1 from public.jazida where id = v_jazida_id) then
    raise exception 'jazida inexistente ou fora do tenant'
      using errcode = '42501';
  end if;

  -- Idempotência: ponto já existe (replay de operação já aplicada).
  if exists (select 1 from public.ponto_coleta where id = v_ponto_id) then
    return jsonb_build_object('inserted', false, 'pontoColetaId', v_ponto_id);
  end if;

  -- 1. ponto_coleta
  insert into public.ponto_coleta (
    id, tenant_id, jazida_id, codigo, data_coleta, etapa, campanha,
    tipo_ponto, latitude, longitude, geom, profundidade_m, nivel_agua_m,
    observacao, capturado_lat, capturado_lng, criado_por
  ) values (
    v_ponto_id, v_tenant, v_jazida_id,
    v_ponto->>'codigo',
    (v_ponto->>'data_coleta')::date,
    nullif(v_ponto->>'etapa', ''),
    nullif(v_ponto->>'campanha', ''),
    nullif(v_ponto->>'tipo_ponto', ''),
    (v_ponto->>'latitude')::numeric,
    (v_ponto->>'longitude')::numeric,
    st_setsrid(st_makepoint(
      (v_ponto->>'longitude')::numeric,
      (v_ponto->>'latitude')::numeric
    ), 4326),
    nullif(v_ponto->>'profundidade_m', '')::numeric,
    nullif(v_ponto->>'nivel_agua_m', '')::numeric,
    nullif(v_ponto->>'observacao', ''),
    nullif(v_ponto->>'capturado_lat', '')::numeric,
    nullif(v_ponto->>'capturado_lng', '')::numeric,
    v_user
  )
  on conflict (id) do nothing;

  get diagnostics v_rows = row_count;
  if v_rows = 0 then
    raise exception 'conflito de identificador: o ponto de coleta nao foi gravado'
      using errcode = '23505';
  end if;

  -- 2. camadas (batch via jsonb_array_elements)
  insert into public.ponto_coleta_camada (
    id, tenant_id, ponto_coleta_id, ordem, cota_inicial_m, cota_final_m,
    espessura_m, horizonte_aproveitavel, descricao
  )
  select
    (c->>'id')::uuid, v_tenant, v_ponto_id,
    (c->>'ordem')::int,
    nullif(c->>'cota_inicial_m', '')::numeric,
    nullif(c->>'cota_final_m', '')::numeric,
    nullif(c->>'espessura_m', '')::numeric,
    coalesce((c->>'horizonte_aproveitavel')::boolean, false),
    nullif(c->>'descricao', '')
  from jsonb_array_elements(coalesce(p_payload->'camadas', '[]'::jsonb)) as c
  on conflict (id) do nothing;

  insert into public.jazida_evidencia (
    tenant_id, jazida_id, item_key, status, origem_status, criado_por
  )
  select
    v_tenant, v_jazida_id, e->>'item_key', e->>'status', 'campo', v_user
  from jsonb_array_elements(coalesce(p_payload->'evidencias_ambientais', '[]'::jsonb)) as e
  on conflict (jazida_id, item_key) do update
    set status = excluded.status,
        origem_status = 'campo',
        atualizado_em = now();

  return jsonb_build_object('inserted', true, 'pontoColetaId', v_ponto_id);
end $$;




--
-- Name: fn_sync_saida(uuid, uuid, uuid, uuid, text, numeric, text, text, numeric, numeric, uuid, text, text, timestamp with time zone, text, text, text, text, numeric, numeric, numeric, timestamp with time zone, boolean); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.fn_sync_saida(p_id uuid, p_lote uuid, p_caminhao uuid, p_obra uuid, p_rodovia text, p_km numeric, p_sentido text, p_faixa text, p_peso_t numeric, p_temperatura_c numeric, p_termometro uuid, p_ticket_balanca text, p_codigo text, p_data_hora timestamp with time zone, p_justificativa_peso text DEFAULT NULL::text, p_justificativa_empreiteira text DEFAULT NULL::text, p_motorista_nome text DEFAULT NULL::text, p_motorista_whatsapp text DEFAULT NULL::text, p_gps_lat numeric DEFAULT NULL::numeric, p_gps_lng numeric DEFAULT NULL::numeric, p_gps_precisao_m numeric DEFAULT NULL::numeric, p_gps_lido_em timestamp with time zone DEFAULT NULL::timestamp with time zone, p_copia_desatualizada boolean DEFAULT false) RETURNS TABLE(saida_id uuid, saida_codigo text, saida_status text, saida_nc uuid, saida_nc_numero text, saida_localizacao text, saida_nc_localizacao uuid, saida_nc_localizacao_numero text, saida_nc_localizacao_nova boolean, saida_conferencia text[], saida_replay boolean)
    LANGUAGE sql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
  select * from public.fn_saida_gravar(true, p_id, p_lote, p_caminhao, p_obra, p_rodovia, p_km, p_sentido, p_faixa,
           p_peso_t, p_temperatura_c, p_termometro, null, null, p_ticket_balanca, array[p_codigo],
           p_justificativa_peso, p_justificativa_empreiteira, p_motorista_nome, p_motorista_whatsapp,
           p_data_hora, p_gps_lat, p_gps_lng, p_gps_precisao_m, p_gps_lido_em, null, null, null,
           p_copia_desatualizada)
$$;




--
-- Name: fn_sync_status_update(text, uuid, text, text, uuid, timestamp with time zone, text[]); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.fn_sync_status_update(p_entity text, p_id uuid, p_novo_status text, p_justificativa text DEFAULT NULL::text, p_client_op_id uuid DEFAULT NULL::uuid, p_client_updated_at timestamp with time zone DEFAULT NULL::timestamp with time zone, p_from_statuses text[] DEFAULT NULL::text[]) RETURNS jsonb
    LANGUAGE plpgsql
    SET search_path TO 'public'
    AS $$
declare
  v_status_atual text;
  v_op_id        uuid;
  v_cua          timestamptz;
  v_valor        numeric;
begin
  -- --------------------------------------------------------------------------
  -- LOTE (enum lote_status: rascunho|valido|bloqueado|liberado)
  -- --------------------------------------------------------------------------
  if p_entity = 'lote' then
    select status::text, client_op_id, client_updated_at
      into v_status_atual, v_op_id, v_cua
      from public.lote_usinagem
     where id = p_id
       for update;

    if not found then
      return jsonb_build_object('applied', false, 'reason', 'not_found');
    end if;

    -- Replay da MESMA operação (resposta perdida) → sucesso idempotente.
    if p_client_op_id is not null and v_op_id = p_client_op_id then
      return jsonb_build_object('applied', true, 'current_status', v_status_atual,
                                'previous_status', v_status_atual, 'replay', true);
    end if;

    -- LWW: escrita de outro cliente mais nova já aplicada → server vence.
    if v_cua is not null and p_client_updated_at is not null
       and v_cua > p_client_updated_at then
      return jsonb_build_object('applied', false, 'reason', 'stale',
                                'current_status', v_status_atual);
    end if;

    -- Guarda de transição (from-statuses calculados em TS pela máquina
    -- LOTE_TRANSICOES — o estado atual do server pode ter avançado além do
    -- que o client viu offline).
    if p_from_statuses is not null
       and not (v_status_atual = any (p_from_statuses)) then
      return jsonb_build_object('applied', false, 'reason', 'transition_invalid',
                                'current_status', v_status_atual);
    end if;

    update public.lote_usinagem
       set status             = p_novo_status::public.lote_status,
           justificativa      = nullif(p_justificativa, ''),
           client_op_id       = p_client_op_id,
           client_updated_at  = p_client_updated_at
     where id = p_id;

    return jsonb_build_object('applied', true,
                              'previous_status', v_status_atual,
                              'current_status', p_novo_status);

  -- --------------------------------------------------------------------------
  -- PERÍODO (text check: aberto|em_fechamento|fechado|cancelado)
  -- --------------------------------------------------------------------------
  elsif p_entity = 'periodo' then
    select status, client_op_id, client_updated_at
      into v_status_atual, v_op_id, v_cua
      from public.periodo_medicao
     where id = p_id
       for update;

    if not found then
      return jsonb_build_object('applied', false, 'reason', 'not_found');
    end if;

    if p_client_op_id is not null and v_op_id = p_client_op_id then
      return jsonb_build_object('applied', true, 'current_status', v_status_atual,
                                'previous_status', v_status_atual, 'replay', true,
                                'valor_acumulado',
                                  (select valor_acumulado from public.periodo_medicao where id = p_id));
    end if;

    if v_cua is not null and p_client_updated_at is not null
       and v_cua > p_client_updated_at then
      return jsonb_build_object('applied', false, 'reason', 'stale',
                                'current_status', v_status_atual);
    end if;

    if p_from_statuses is not null
       and not (v_status_atual = any (p_from_statuses)) then
      return jsonb_build_object('applied', false, 'reason', 'transition_invalid',
                                'current_status', v_status_atual);
    end if;

    -- A fila offline não leva o texto; recusa como erro permanente (transition_invalid).
    if v_status_atual = 'fechado' and p_novo_status = 'aberto' then
      return jsonb_build_object('applied', false, 'reason', 'transition_invalid',
                                'current_status', v_status_atual);
    end if;

    -- valor_acumulado ao fechar = soma(quantidade × valor_unitario) das
    -- producoes_etapa do período (mesmo cálculo do fluxo online em
    -- updatePeriodoStatus; aqui em SQL para ser atômico com o UPDATE).
    if p_novo_status = 'fechado' then
      select round(sum(quantidade * valor_unitario), 2)
        into v_valor
        from public.producao_etapa
       where periodo_medicao_id = p_id
         and excluido_em is null;
    end if;

    update public.periodo_medicao
       set status             = p_novo_status,
           client_op_id       = p_client_op_id,
           client_updated_at  = p_client_updated_at,
           fechado_em         = case when p_novo_status = 'fechado' then now()
                                when p_novo_status = 'aberto'  then null
                                else fechado_em end,
           valor_acumulado    = case when p_novo_status = 'fechado' then coalesce(v_valor, 0)
                                when p_novo_status = 'aberto'  then null
                                else valor_acumulado end
     where id = p_id;

    return jsonb_build_object('applied', true,
                              'previous_status', v_status_atual,
                              'current_status', p_novo_status,
                              'valor_acumulado',
                                case when p_novo_status = 'fechado' then coalesce(v_valor, 0)
                                     else null end);

  else
    raise exception 'Entidade inválida para sync: % (esperado lote|periodo)', p_entity
      using errcode = '22023';
  end if;
end $$;




--
-- Name: fn_tarefa_gerente(uuid); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.fn_tarefa_gerente(p_tarefa uuid) RETURNS boolean
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
  select exists (
    select 1 from public.tarefa t
     where t.id = p_tarefa
       and (
         t.criado_por = auth.uid()
         or exists (
           select 1 from public.projeto_membership pm
            join public.obra o on o.projeto_id = pm.projeto_id
           where o.id = t.obra_id
             and pm.user_id = auth.uid()
             and pm.role in ('gestor','admin','owner')
         )
       )
  ) or public.is_tenant_admin();
$$;




--
-- Name: fn_tarefa_numero_imutavel(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.fn_tarefa_numero_imutavel() RETURNS trigger
    LANGUAGE plpgsql
    SET search_path TO 'public'
    AS $$
begin
  if not public.fn_chamador_privilegiado(tg_relid) then
    raise exception 'O número da NC é gerado pelo sistema e não pode ser alterado.' using errcode = '23514';
  end if;
  if old.numero is not null then
    new.numero := old.numero;
  end if;
  return new;
end $$;


--
-- Name: fn_tarefa_numero_insert(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.fn_tarefa_numero_insert() RETURNS trigger
    LANGUAGE plpgsql
    SET search_path TO 'public'
    AS $$
declare
  v_api boolean := not public.fn_chamador_privilegiado(tg_relid);
begin
  if new.origem_tipo is distinct from 'nc' then
    if v_api then
      new.numero := null;
    end if;
    return new;
  end if;
  if v_api or new.numero is null then
    new.numero := public.fn_nc_proximo_numero(new.tenant_id, new.obra_id);
  end if;
  return new;
end $$;


--
-- Name: fn_tarefa_obra(uuid); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.fn_tarefa_obra(p_tarefa uuid) RETURNS uuid
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
  select obra_id from public.tarefa where id = p_tarefa;
$$;




--
-- Name: fn_tarefa_visivel(uuid); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.fn_tarefa_visivel(p_tarefa uuid) RETURNS boolean
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
  select exists (
    select 1 from public.tarefa t
     where t.id = p_tarefa
       and t.excluido_em is null
       and (
         t.criado_por = auth.uid()
         or public.is_tenant_admin()
         or public.user_is_gestor_for_obra(t.obra_id)
         or exists (
           select 1 from public.tarefa_atribuicao a
            where a.tarefa_id = t.id
              and a.user_id = auth.uid()
              and a.removido_em is null
         )
       )
  );
$$;




--
-- Name: fn_tpp_antes_insert(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.fn_tpp_antes_insert() RETURNS trigger
    LANGUAGE plpgsql
    AS $$
begin
  perform pg_advisory_xact_lock(hashtextextended(new.tenant_id::text, 269));
  select coalesce(max(versao), 0) + 1 into new.versao
    from public.tenant_politica_privacidade where tenant_id = new.tenant_id;
  new.criado_por := auth.uid();
  new.criado_em := now();
  return new;
end $$;


--
-- Name: fn_usina_codigo_nao_apaga(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.fn_usina_codigo_nao_apaga() RETURNS trigger
    LANGUAGE plpgsql
    SET search_path TO 'public'
    AS $$
begin
  if old.codigo is not null and new.codigo is null then
    raise exception 'O código da usina não pode ser apagado.' using errcode = '23514';
  end if;
  return new;
end $$;


--
-- Name: fn_usina_vincula_obra_origem(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.fn_usina_vincula_obra_origem() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
begin
  if new.obra_id is not null then
    if not exists (
      select 1 from public.obra o where o.id = new.obra_id and o.tenant_id = new.tenant_id
    ) then
      raise exception 'A obra de origem da usina é de outro cliente.' using errcode = '42501';
    end if;
    insert into public.usina_obra (tenant_id, usina_id, obra_id, criado_por)
    values (new.tenant_id, new.id, new.obra_id, new.criado_por)
    on conflict (usina_id, obra_id) do nothing;
  end if;
  return new;
end $$;


--
-- Name: gestor_obra_ids(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.gestor_obra_ids() RETURNS SETOF uuid
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
  select o.id
    from public.obra o
    join public.projeto_membership pm
      on pm.projeto_id = o.projeto_id
     and pm.user_id = (select auth.uid())
   where o.tenant_id = (select public.current_tenant_id())
     and pm.role in ('gestor', 'admin', 'owner')
$$;


--
-- Name: health_ping(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.health_ping() RETURNS integer
    LANGUAGE sql STABLE
    SET search_path TO 'public'
    AS $$ select 1 $$;




--
-- Name: indicar_destino_recusada(uuid, text, text, text, text); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.indicar_destino_recusada(p_descarga uuid, p_foto_key text, p_foto_mime text, p_observacao text, p_destino text DEFAULT 'retorno_usina'::text) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
declare
  v_tenant uuid := public.current_tenant_id();
  v_uid    uuid := auth.uid();
  d        record;
begin
  if v_tenant is null or v_uid is null then
    raise exception 'Sessão não confirmada.' using errcode = '28000';
  end if;
  select dc.id, dc.obra_id, dc.status, dc.recusa_destino into d
    from public.descarga_carga dc where dc.id = p_descarga and dc.tenant_id = v_tenant for update;
  if not found or not public.pode_apontar(d.obra_id) then
    raise exception 'Sem permissão para indicar o destino desta carga.' using errcode = '42501';
  end if;
  if d.status <> 'recusada_pista' then
    raise exception 'Só carga recusada na pista recebe destino.' using errcode = '23514';
  end if;
  if d.recusa_destino is not null then
    raise exception 'O destino desta carga já foi informado.' using errcode = '23514';
  end if;
  if p_destino is distinct from 'retorno_usina' then
    raise exception 'Destino inválido: a única opção é retorno à usina.' using errcode = '23514';
  end if;
  if nullif(btrim(coalesce(p_foto_key, '')), '') is null
     or p_foto_key not like v_tenant::text || '/descarga/%'
     or coalesce(p_foto_mime, '') not like 'image/%' then
    raise exception 'A foto do destino é obrigatória.' using errcode = '23514';
  end if;
  if nullif(btrim(coalesce(p_observacao, '')), '') is null then
    raise exception 'A observação é obrigatória.' using errcode = '23514';
  end if;
  update public.descarga_carga
     set recusa_destino = p_destino, recusa_foto_key = p_foto_key, recusa_foto_mime = p_foto_mime,
         recusa_observacao = btrim(p_observacao), recusa_destino_por = v_uid, recusa_destino_em = now()
   where id = p_descarga;
end $$;


--
-- Name: indicar_destino_retida(uuid, text, text, text, text); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.indicar_destino_retida(p_saida uuid, p_foto_key text, p_foto_mime text, p_observacao text, p_destino text DEFAULT 'retorno_usina'::text) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
declare
  v_tenant uuid := public.current_tenant_id();
  v_uid    uuid := auth.uid();
  s        record;
begin
  if v_tenant is null or v_uid is null then
    raise exception 'Sessão não confirmada.' using errcode = '28000';
  end if;
  select sc.id, sc.usina_id, sc.status, sc.retencao_destino into s
    from public.saida_carga sc where sc.id = p_saida and sc.tenant_id = v_tenant for update;
  if not found or not public.pode_registrar_saida(s.usina_id) then
    raise exception 'Sem permissão para indicar o destino desta carga.' using errcode = '42501';
  end if;
  if s.status <> 'retida' then
    raise exception 'Só carga retida recebe destino.' using errcode = '23514';
  end if;
  if s.retencao_destino is not null then
    raise exception 'O destino desta carga já foi informado.' using errcode = '23514';
  end if;
  if p_destino is distinct from 'retorno_usina' then
    raise exception 'Destino inválido: a única opção é retorno à usina.' using errcode = '23514';
  end if;
  if nullif(btrim(coalesce(p_foto_key, '')), '') is null
     or p_foto_key not like v_tenant::text || '/saida/%'
     or coalesce(p_foto_mime, '') not like 'image/%' then
    raise exception 'A foto do destino é obrigatória.' using errcode = '23514';
  end if;
  if nullif(btrim(coalesce(p_observacao, '')), '') is null then
    raise exception 'A observação é obrigatória.' using errcode = '23514';
  end if;
  update public.saida_carga
     set retencao_destino = p_destino, retencao_foto_key = p_foto_key, retencao_foto_mime = p_foto_mime,
         retencao_observacao = btrim(p_observacao), retencao_destino_por = v_uid, retencao_destino_em = now()
   where id = p_saida;
end $$;


--
-- Name: is_platform_admin(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.is_platform_admin() RETURNS boolean
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
  select exists (
    select 1 from public.platform_admin pa where pa.id = auth.uid()
  )
$$;


--
-- Name: is_tenant_admin(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.is_tenant_admin() RETURNS boolean
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
  select exists (
      select 1 from public.app_user u
      where u.id = auth.uid() and u.is_tenant_admin
    )
    or public.is_platform_admin()
$$;


--
-- Name: leitor_sem_escrita_excecoes(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.leitor_sem_escrita_excecoes() RETURNS text[]
    LANGUAGE sql IMMUTABLE
    AS $$
  select array[
    'app_user', 'auditoria', 'ficha_en_saio_versao', 'conta_cancelada',
    'platform_admin', 'obra_nome_backup_t210', 'obra_nome_backup_t211', 'obra_nome_backup_t282',
    'spatial_ref_sys',
    'limite_tentativa'
  ]::text[]
$$;


--
-- Name: ligar_descarga_carga(uuid, text); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.ligar_descarga_carga(p_descarga uuid, p_codigo text) RETURNS text
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
declare
  v_tenant  uuid := public.current_tenant_id();
  v_uid     uuid := auth.uid();
  d         record;
  s         record;
  v_c       text;
  v_min     numeric;
  v_max     numeric;
  v_status  text := 'registrada';
  v_motivos text[];
  v_nc      uuid;
  v_ncl     uuid;
  v_aplic   uuid;
  v_per     uuid;
  v_pstatus text;
begin
  if v_tenant is null or v_uid is null then
    raise exception 'Sessão não confirmada.' using errcode = '28000';
  end if;
  select dc.* into d from public.descarga_carga dc where dc.id = p_descarga and dc.tenant_id = v_tenant for update;
  if not found or not public.pode_conferir_descarga(d.obra_id) then
    raise exception 'Só o gestor ou o administrador liga a descarga à carga.' using errcode = '42501';
  end if;
  if d.status = 'cancelada' or d.conferencia_status is distinct from 'pendente'
     or not (coalesce(d.conferencia_motivos, '{}') @> array['carga_nao_encontrada']) then
    raise exception 'Só descarga com a pendência "carga não encontrada" se liga a outra carga.' using errcode = '23514';
  end if;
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
    raise exception 'Carga não encontrada.' using errcode = '23503';
  end if;
  if s.obra_id <> d.obra_id then
    raise exception 'A carga não é desta obra.' using errcode = '23514';
  end if;
  if s.status <> 'emitida' then
    raise exception 'Carga retida ou cancelada não recebe descarga.' using errcode = '23514';
  end if;
  if exists (select 1 from public.descarga_carga x where x.saida_id = s.id and x.status <> 'cancelada' and x.id <> d.id) then
    raise exception 'Carga já descarregada.' using errcode = '23514';
  end if;
  select f.min_c, f.max_c into v_min, v_max from public.faixa_temperatura_chegada(s.id, d.obra_id) f;
  if d.temperatura_c < v_min or d.temperatura_c > v_max then
    v_status := 'recusada_pista';
  end if;
  v_motivos := array_remove(d.conferencia_motivos, 'carga_nao_encontrada');
  -- 6c: aplicação ligada que já foi fechada não ganha tonelada: desliga e deixa a pendência aplicacao_invalida.
  v_aplic := case when v_status = 'recusada_pista' then null else d.aplicacao_id end;
  if v_aplic is not null and exists (select 1 from public.aplicacao_cbuq ap where ap.id = v_aplic and ap.fechada_em is not null) then
    v_aplic := null;
    if not ('aplicacao_invalida' = any(v_motivos)) then
      v_motivos := v_motivos || text 'aplicacao_invalida';
    end if;
  elsif v_aplic is not null then
    select ap.periodo_medicao_id into v_per from public.aplicacao_cbuq ap where ap.id = v_aplic;
    if v_per is not null then
      perform pg_advisory_xact_lock_shared(hashtextextended(v_per::text, 0));
      select pm.status into v_pstatus from public.periodo_medicao pm where pm.id = v_per;
      if v_pstatus is distinct from 'aberto' then
        v_aplic := null;
        if not ('periodo_fechado' = any(v_motivos)) then
          v_motivos := v_motivos || text 'periodo_fechado';
        end if;
      end if;
    end if;
  end if;
  if cardinality(v_motivos) = 0 then
    v_motivos := null;
  end if;
  begin
    update public.descarga_carga
       set saida_id = s.id, lote_id = s.lote_id, usina_id = s.usina_id, codigo = s.codigo,
           temperatura_min_c = v_min, temperatura_max_c = v_max, status = v_status,
           aplicacao_id = v_aplic,
           conferencia_motivos = v_motivos,
           conferencia_status = case when v_motivos is null then null else 'pendente' end
     where id = d.id;
  exception when unique_violation then
    raise exception 'Outra descarga desta carga foi gravada agora; tente de novo.' using errcode = '40001';
  end;
  if v_status = 'recusada_pista' then
    v_nc := public.fn_nc_descarga_recusada(v_tenant, d.obra_id, d.id, s.codigo, s.usina_nome, d.temperatura_c, v_min, v_max);
    update public.descarga_carga set nc_id = v_nc where id = d.id;
  end if;
  if d.localizacao in ('fora', 'sem_gps') then
    select f.nc_id into v_ncl
      from public.fn_nc_localizacao_descarga(v_tenant, d.obra_id, s.lote_id, s.lote_codigo, d.id, s.codigo, d.rodovia, d.km,
                                             d.localizacao, d.gps_distancia_m) f;
    update public.descarga_carga set nc_localizacao_id = v_ncl where id = d.id;
  end if;
  return v_status;
end $$;




--
-- Name: limite_aceite_migrar_temperatura_mistura(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.limite_aceite_migrar_temperatura_mistura() RETURNS integer
    LANGUAGE plpgsql
    AS $$
declare
  v_n integer;
begin
  -- com tol_c derivado da faixa antiga (140–170 daria ±15; 100–250 daria 75, acima do zod).
  update public.limite_aceite
     set valores = jsonb_build_object('tol_c', 5, 'compactacao_min_c', 145, 'teto_sem_alvo_c', 177),
         justificativa = 'convertido para o padrão de norma pela T-227 (formato antigo min/max) — revisar'
   where tipo = 'temperatura_mistura'
     and (valores ? 'min_c' or valores ? 'max_c')
     and not (valores ? 'tol_c');
  get diagnostics v_n = row_count;
  return v_n;
end $$;


--
-- Name: lote_faixa_atualizar_th(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.lote_faixa_atualizar_th() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public', 'pg_temp'
    AS $$
begin
  perform public.th_definir_lotes(case tg_op when 'DELETE' then old.projeto_id else new.projeto_id end);
  return null;
end;
$$;


--
-- Name: lote_faixa_checa_sobreposicao_fisica(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.lote_faixa_checa_sobreposicao_fisica() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public', 'pg_temp'
    AS $$
declare
  v_conflito record;
begin
  select m.rodovia, m.km, f.lote_concessao_id
    into v_conflito
    from public.malha_marco m
    join public.lote_faixa f
      on f.projeto_id = new.projeto_id
     and f.id <> new.id
     and f.rodovia <> new.rodovia
     and (
          (f.rodovia = m.rodovia and m.km >= f.km_inicial and m.km < f.km_final)
       or (f.rodovia = m.rodovia_coincidente
           and m.km_coincidente >= f.km_inicial and m.km_coincidente < f.km_final)
     )
   where m.projeto_id = new.projeto_id
     and (
          (m.rodovia = new.rodovia and m.km >= new.km_inicial and m.km < new.km_final)
       or (m.rodovia_coincidente = new.rodovia
           and m.km_coincidente >= new.km_inicial and m.km_coincidente < new.km_final)
     )
   limit 1;

  if found then
    raise exception 'Faixa sobrepoe fisicamente outra faixa no leito coincidente (marco % km %)',
      v_conflito.rodovia, v_conflito.km
      using errcode = 'exclusion_violation';
  end if;

  return new;
end;
$$;


--
-- Name: malha_atributos_no_km(uuid, text, numeric); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.malha_atributos_no_km(p_projeto uuid, p_rodovia text, p_km numeric) RETURNS jsonb
    LANGUAGE sql STABLE
    SET search_path TO 'public'
    AS $$
  select m.atributos
    from public.malha_marco m
   where m.projeto_id = p_projeto
     and ( (m.rodovia = p_rodovia and m.km between p_km - 0.1 and p_km + 0.1)
        or (m.rodovia_coincidente = p_rodovia
            and m.km_coincidente between p_km - 0.1 and p_km + 0.1) )
   order by abs(case when m.rodovia = p_rodovia then m.km else m.km_coincidente end - p_km), m.km
   limit 1;
$$;


--
-- Name: malha_cota_no_km(uuid, text, numeric); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.malha_cota_no_km(p_projeto uuid, p_rodovia text, p_km numeric) RETURNS TABLE(cota_m numeric, fonte text)
    LANGUAGE sql STABLE
    SET search_path TO 'public'
    AS $$
  with por_marco as (
    select distinct on (m.id) m.km, c.cota_m,
           case c.fonte when 'topografia_projeto' then 'topografia_projeto' else 'mdt' end as fonte
    from public.malha_marco m join public.malha_cota c on c.malha_marco_id = m.id
    where m.projeto_id = p_projeto and m.rodovia = p_rodovia
    order by m.id, (c.fonte = 'topografia_projeto') desc),
  a as (select * from por_marco where km <= p_km order by km desc limit 1),
  b as (select * from por_marco where km >= p_km order by km asc limit 1)
  select round(case when a.km = b.km then a.cota_m
                    else a.cota_m + (b.cota_m - a.cota_m) * (p_km - a.km) / (b.km - a.km) end, 3),
         case when a.fonte = 'mdt' or b.fonte = 'mdt' then 'mdt' else 'topografia_projeto' end
  from a, b
  where b.km - a.km <= 0.2;  -- não extrapola sobre buraco de malha_cota
$$;


--
-- Name: malha_linha(uuid, text, numeric, numeric); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.malha_linha(p_projeto uuid, p_rodovia text, p_km_ini numeric, p_km_fim numeric) RETURNS public.geometry
    LANGUAGE sql STABLE
    SET search_path TO 'public'
    AS $$
  select st_makeline(geom)
  from (
    select m.geom
    from public.malha_marco m
    where m.projeto_id = p_projeto
      and (
        (m.rodovia = p_rodovia and m.km >= p_km_ini and m.km <= p_km_fim)
        or (m.rodovia_coincidente = p_rodovia
            and m.km_coincidente >= p_km_ini
            and m.km_coincidente <= p_km_fim)
      )
    order by
      case when m.rodovia = p_rodovia then m.km else m.km_coincidente end
  ) marcos_ordenados
  having count(*) >= 2;
$$;


--
-- Name: malha_marco_atualizar_atributos(uuid, jsonb); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.malha_marco_atualizar_atributos(p_projeto_id uuid, p_alteracoes jsonb) RETURNS integer
    LANGUAGE sql
    SET search_path TO 'public', 'pg_temp'
    AS $$
  with alteracao as (
    select * from jsonb_to_recordset(p_alteracoes) as a(id uuid, atributos jsonb, extras jsonb)
  ), atualizados as (
    update public.malha_marco m
       set atributos = alteracao.atributos,
           extras = alteracao.extras
      from alteracao
     where m.id = alteracao.id
       and m.projeto_id = p_projeto_id
    returning 1
  )
  select count(*)::integer from atualizados;
$$;


--
-- Name: malha_ponto(uuid, text, numeric); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.malha_ponto(p_projeto uuid, p_rodovia text, p_km numeric) RETURNS public.geometry
    LANGUAGE sql STABLE
    SET search_path TO 'public'
    AS $$
  select m.geom
  from public.malha_marco m
  where m.projeto_id = p_projeto
    -- ponytail: tolerância = resolução da malha (100 m); sem interpolação.
    and (
      (m.rodovia = p_rodovia and abs(m.km - p_km) <= 0.1)
      or (m.rodovia_coincidente = p_rodovia and abs(m.km_coincidente - p_km) <= 0.1)
    )
  order by
    case
      when m.rodovia = p_rodovia then abs(m.km - p_km)
      else abs(m.km_coincidente - p_km)
    end
  limit 1;
$$;


--
-- Name: membership_in_tenant(uuid, uuid); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.membership_in_tenant(p_user_id uuid, p_projeto_id uuid) RETURNS boolean
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
  select exists (
      select 1
      from public.app_user u
      where u.id = p_user_id
        and u.tenant_id = public.current_tenant_id()
    )
    and exists (
      select 1
      from public.projeto p
      where p.id = p_projeto_id
        and p.tenant_id = public.current_tenant_id()
    )
$$;


--
-- Name: normalizar_whatsapp(text); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.normalizar_whatsapp(p text) RETURNS text
    LANGUAGE sql IMMUTABLE
    SET search_path TO 'public'
    AS $_$
  select case
           when d ~ '^55[1-9]{2}(9[0-9]{8}|[2-5][0-9]{7})$' then d
           when ('55' || d) ~ '^55[1-9]{2}(9[0-9]{8}|[2-5][0-9]{7})$' then '55' || d
           else null
         end
    from (select regexp_replace(regexp_replace(coalesce(p, ''), '\D', '', 'g'), '^0+', '') as d) x
$_$;




--
-- Name: obra_dividir_por_th(uuid[]); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.obra_dividir_por_th(p_obras uuid[]) RETURNS TABLE(obra_id uuid, resultado text, novas uuid[])
    LANGUAGE plpgsql
    SET search_path TO 'public'
    AS $_$
#variable_conflict use_column
declare
  v_id uuid;
  v_res text;
  o record;
  v_ped jsonb;
  v_raiz uuid;
  v_cod_raiz text;
  th record;
  v_novas uuid[];
  v_new uuid;
  v_codigo text;
  v_nome text;
  v_k int;
  v_projetos uuid[] := '{}';
  v_proj uuid;
begin
  for v_id in select x.id from unnest(p_obras) with ordinality as x(id, n) group by x.id order by min(x.n)
  loop
    v_res := public.obra_divisao_avaliar(v_id);
    if v_res <> 'dividir' then
      return query select v_id, v_res, null::uuid[];
      continue;
    end if;

    -- Trava a obra e confere de novo (dois chamadores ao mesmo tempo não dividem duas vezes).
    perform 1 from public.obra x where x.id = v_id for update;
    if public.obra_divisao_avaliar(v_id) <> 'dividir' then
      return query select v_id, 'nao_atravessa'::text, null::uuid[];
      continue;
    end if;

    select * into o from public.obra x where x.id = v_id;
    select coalesce(jsonb_agg(to_jsonb(p)), '[]'::jsonb) into v_ped from public.obra_divisao_pedacos(v_id) p;
    v_raiz := coalesce(o.obra_origem_id, o.id);
    select r.codigo into v_cod_raiz from public.obra r where r.id = v_raiz;
    v_novas := '{}';

    for th in
      select p.f_th_id as id, p.f_th_codigo as codigo, t.lote_concessao_id as lote
        from jsonb_to_recordset(v_ped) as p(f_ordem int, f_ki numeric, f_th_id uuid, f_th_codigo text)
        join public.trecho_homogeneo t on t.id = p.f_th_id
       group by p.f_th_id, p.f_th_codigo, t.lote_concessao_id
       order by min(p.f_ordem), min(p.f_ki)
    loop
      v_codigo := null;
      if v_cod_raiz is not null then
        v_codigo := v_cod_raiz || '-' || th.codigo;
        v_k := 1;
        while exists (select 1 from public.obra x
                       where x.tenant_id = o.tenant_id and x.projeto_id = o.projeto_id and x.codigo = v_codigo) loop
          v_k := v_k + 1;
          v_codigo := v_cod_raiz || '-' || th.codigo || '-' || v_k;
        end loop;
      end if;
      v_nome := case when o.nome_automatico or o.nome_base is not null then o.nome
                     else o.nome || ' · ' || th.codigo end;

      insert into public.obra (
        tenant_id, projeto_id, nome, codigo, status, criado_por, tipo_catalogo, tipo_cliente_id,
        ano_concessao, origem_per, nome_automatico, nome_base, lote_concessao_id, obra_origem_id, lado_pista_nova)
      values (
        o.tenant_id, o.projeto_id, v_nome, v_codigo, o.status, o.criado_por, o.tipo_catalogo, o.tipo_cliente_id,
        o.ano_concessao, o.origem_per, o.nome_automatico, o.nome_base,
        coalesce(th.lote, o.lote_concessao_id), v_raiz, o.lado_pista_nova)
      returning id into v_new;

      insert into public.obra_faixa (tenant_id, projeto_id, obra_id, ordem, rodovia, km_inicial, km_final, sentido, criado_por)
      select o.tenant_id, o.projeto_id, v_new,
             (row_number() over (order by p.f_ordem, p.f_ki))::smallint,
             p.f_rodovia, p.f_ki, p.f_kf, p.f_sentido, o.criado_por
        from jsonb_to_recordset(v_ped) as p(f_ordem int, f_rodovia text, f_sentido text, f_ki numeric, f_kf numeric, f_th_id uuid)
       where p.f_th_id = th.id;

      -- Trechos (ativos) cuja extensão cabe no pedaço vão para a obra nova; os segmentos seguem o trecho.
      update public.trecho t
         set obra_id = v_new
       where t.obra_id = v_id and t.excluido_em is null
         and exists (
           select 1
             from jsonb_to_recordset(v_ped) as p(f_rodovia text, f_ki numeric, f_kf numeric, f_th_id uuid)
            where p.f_th_id = th.id and p.f_rodovia = t.rodovia
              and p.f_ki <= t.km_inicial and coalesce(t.km_final, t.km_inicial) <= p.f_kf);
      update public.segmento s
         set obra_id = v_new
        from public.trecho t
       where s.trecho_id = t.id and t.obra_id = v_new and s.obra_id = v_id;

      -- Configuração: cópia para todo pedaço; as linhas originais ficam na obra original.
      insert into public.obra_empreiteira (tenant_id, obra_id, empreiteira_id, contrato_numero, data_inicio, data_fim, ativa, criado_por)
      select c.tenant_id, v_new, c.empreiteira_id, c.contrato_numero, c.data_inicio, c.data_fim, c.ativa, c.criado_por
        from public.obra_empreiteira c where c.obra_id = v_id and c.excluido_em is null;
      insert into public.obra_laboratorio (tenant_id, obra_id, laboratorio_id, ativa, data_inicio, data_fim, criado_por)
      select c.tenant_id, v_new, c.laboratorio_id, c.ativa, c.data_inicio, c.data_fim, c.criado_por
        from public.obra_laboratorio c where c.obra_id = v_id and c.excluido_em is null;
      insert into public.usina_obra (tenant_id, usina_id, obra_id, criado_por)
      select c.tenant_id, c.usina_id, v_new, c.criado_por
        from public.usina_obra c where c.obra_id = v_id;
      insert into public.fe_habilitada (tenant_id, obra_id, fe_code, habilitada, criado_por)
      select c.tenant_id, v_new, c.fe_code, c.habilitada, c.criado_por
        from public.fe_habilitada c where c.obra_id = v_id;
      insert into public.gate_regra (tenant_id, obra_id, gate_code, exige_gestor, exige_justificativa, criado_por)
      select c.tenant_id, v_new, c.gate_code, c.exige_gestor, c.exige_justificativa, c.criado_por
        from public.gate_regra c where c.obra_id = v_id;
      insert into public.limite_aceite (tenant_id, obra_id, tipo, valores, contrato_ref, criado_por, justificativa)
      select c.tenant_id, v_new, c.tipo, c.valores, c.contrato_ref, c.criado_por, c.justificativa
        from public.limite_aceite c where c.obra_id = v_id;

      if o.obra_principal_manual and o.obra_principal_id is not null then
        update public.obra x
           set obra_principal_id = o.obra_principal_id, obra_principal_manual = true
         where x.id = v_new
           and exists (select 1 from public.obra pr
                        where pr.id = o.obra_principal_id and pr.excluido_em is null and pr.trecho_homogeneo_id = th.id);
      end if;

      v_novas := v_novas || v_new;
    end loop;

    -- A obra original fica guardada e escondida; sem vínculo de principal (a lista de acessos da principal
    -- não deve contar uma obra escondida).
    update public.obra x
       set excluido_em = now(), obra_principal_id = null, obra_principal_manual = false
     where x.id = v_id;

    if not (o.projeto_id = any (v_projetos)) then
      v_projetos := v_projetos || o.projeto_id;
    end if;
    return query select v_id, 'dividida'::text, v_novas;
  end loop;

  -- existe, o chamador usa obra_hierarquia_recalcular depois.
  if to_regprocedure('public.acesso_vincular(uuid)') is not null then
    foreach v_proj in array v_projetos loop
      execute 'select public.acesso_vincular($1)' using v_proj;
    end loop;
  end if;
end;
$_$;




--
-- Name: obra_divisao_avaliar(uuid); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.obra_divisao_avaliar(p_obra uuid) RETURNS text
    LANGUAGE plpgsql STABLE
    SET search_path TO 'public'
    AS $_$
#variable_conflict use_column
declare
  c_localizacao constant text[] := array['obra_faixa', 'trecho', 'segmento'];
  c_configuracao constant text[] := array['obra_empreiteira', 'obra_laboratorio', 'usina_obra', 'fe_habilitada', 'gate_regra', 'limite_aceite'];
  c_ignoradas constant text[] := array['obra_nome_backup_t210', 'obra_nome_backup_t211', 'auditoria'];
  o record;
  v_ped jsonb;
  v_n_th int;
  r record;
  v_cnt bigint;
  v_lanc text[] := '{}';
  v_trechos int;
  v_motivos text[] := '{}';
begin
  select x.id, x.tipo_catalogo into o
    from public.obra x where x.id = p_obra and x.excluido_em is null;
  if not found then
    return 'nao_atravessa';
  end if;

  select coalesce(jsonb_agg(to_jsonb(p)), '[]'::jsonb) into v_ped from public.obra_divisao_pedacos(p_obra) p;
  select count(distinct (e->>'f_th_id')) into v_n_th from jsonb_array_elements(v_ped) e where e->>'f_th_id' is not null;
  if v_n_th < 2 then
    return 'nao_atravessa';
  end if;

  if o.tipo_catalogo is null then
    return 'excluida_da_regra';
  end if;

  -- Lançamentos: toda tabela com FK para obra.id fora das três listas.
  for r in
    select cl.relname as tabela, a.attname as coluna
      from pg_constraint c
      join pg_class cl on cl.oid = c.conrelid
      join pg_namespace ns on ns.oid = cl.relnamespace and ns.nspname = 'public'
      cross join lateral unnest(c.conkey, c.confkey) as k(ck, fk)
      join pg_attribute a on a.attrelid = c.conrelid and a.attnum = k.ck
      join pg_attribute fa on fa.attrelid = c.confrelid and fa.attnum = k.fk and fa.attname = 'id'
     where c.contype = 'f' and c.confrelid = 'public.obra'::regclass
       and c.conrelid <> 'public.obra'::regclass
       and cl.relname <> all (c_localizacao || c_configuracao || c_ignoradas)
     order by cl.relname, a.attname
  loop
    execute format('select count(*) from public.%I where %I = $1', r.tabela, r.coluna) into v_cnt using p_obra;
    if v_cnt > 0 then
      v_lanc := v_lanc || (r.tabela || '=' || v_cnt);
    end if;
  end loop;
  if cardinality(v_lanc) > 0 then
    v_motivos := v_motivos || ('lancamentos:' || array_to_string(v_lanc, ','));
  end if;

  -- Trecho (ativo) que não cabe inteiro em um pedaço da mesma rodovia.
  select count(*) into v_trechos
    from public.trecho t
   where t.obra_id = p_obra and t.excluido_em is null
     and not exists (
       select 1
         from jsonb_to_recordset(v_ped) as p(f_rodovia text, f_ki numeric, f_kf numeric)
        where p.f_rodovia = t.rodovia and p.f_ki <= t.km_inicial and coalesce(t.km_final, t.km_inicial) <= p.f_kf);
  if v_trechos > 0 then
    v_motivos := v_motivos || ('trecho_atravessa_limite:' || v_trechos);
  end if;

  if cardinality(v_motivos) > 0 then
    return 'bloqueada:' || array_to_string(v_motivos, ';');
  end if;
  return 'dividir';
end;
$_$;


--
-- Name: obra_divisao_pedacos(uuid); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.obra_divisao_pedacos(p_obra uuid) RETURNS TABLE(f_ordem integer, f_rodovia text, f_sentido text, f_ki numeric, f_kf numeric, f_th_id uuid, f_th_codigo text)
    LANGUAGE plpgsql STABLE
    SET search_path TO 'public'
    AS $$
#variable_conflict use_column
declare
  c_lasca constant numeric := 0.1;   -- resolução da malha (km): pedaço menor junta ao vizinho
  v_projeto uuid;
  f record;
  a_ki numeric[]; a_kf numeric[]; a_th uuid[];
  n int; i int; j int;
  v_menor numeric; v_len numeric; v_len_ant numeric; v_len_pro numeric;
  r_ordem int[] := '{}'; r_rod text[] := '{}'; r_sen text[] := '{}';
  r_ki numeric[] := '{}'; r_kf numeric[] := '{}'; r_th uuid[] := '{}';
  v_th uuid;
  v_reserva uuid;
begin
  select o.projeto_id into v_projeto from public.obra o where o.id = p_obra;
  if v_projeto is null then
    return;
  end if;

  for f in
    select x.ordem, x.rodovia, x.sentido, x.km_inicial, x.km_final
      from public.obra_faixa x
     where x.obra_id = p_obra
     order by x.ordem, x.criado_em, x.id
  loop
    if f.km_final = f.km_inicial then
      select tf.trecho_homogeneo_id into v_th
        from public.trecho_homogeneo_faixa tf
       where tf.projeto_id = v_projeto and tf.rodovia = f.rodovia
         and tf.km_inicial <= f.km_inicial and f.km_inicial < tf.km_final
       limit 1;
      r_ordem := r_ordem || f.ordem::int; r_rod := r_rod || f.rodovia; r_sen := r_sen || f.sentido;
      r_ki := r_ki || f.km_inicial; r_kf := r_kf || f.km_final; r_th := r_th || v_th;
      continue;
    end if;

    select array_agg(s.a order by s.a), array_agg(s.b order by s.a), array_agg(s.th order by s.a)
      into a_ki, a_kf, a_th
      from (select greatest(f.km_inicial, tf.km_inicial) as a,
                   least(f.km_final, tf.km_final)        as b,
                   tf.trecho_homogeneo_id                as th
              from public.trecho_homogeneo_faixa tf
             where tf.projeto_id = v_projeto and tf.rodovia = f.rodovia
               and tf.km_inicial < f.km_final and f.km_inicial < tf.km_final) s;
    n := coalesce(array_length(a_ki, 1), 0);

    if n = 0 then
      r_ordem := r_ordem || f.ordem::int; r_rod := r_rod || f.rodovia; r_sen := r_sen || f.sentido;
      r_ki := r_ki || f.km_inicial; r_kf := r_kf || f.km_final; r_th := r_th || null::uuid;
      continue;
    end if;

    loop
      i := 1;
      while i < n loop
        if a_th[i] = a_th[i + 1] then
          a_kf[i] := a_kf[i + 1];
          a_ki := a_ki[1:i] || a_ki[i + 2:n];
          a_kf := a_kf[1:i] || a_kf[i + 2:n];
          a_th := a_th[1:i] || a_th[i + 2:n];
          n := n - 1;
        else
          i := i + 1;
        end if;
      end loop;
      exit when n < 2;

      -- O menor pedaço com menos de 0,1 km junta ao vizinho mais longo (empate: o anterior).
      v_menor := null; j := null;
      for i in 1..n loop
        v_len := a_kf[i] - a_ki[i];
        if v_len < c_lasca and (v_menor is null or v_len < v_menor) then
          v_menor := v_len; j := i;
        end if;
      end loop;
      exit when j is null;

      v_len_ant := case when j > 1 then a_kf[j - 1] - a_ki[j - 1] end;
      v_len_pro := case when j < n then a_kf[j + 1] - a_ki[j + 1] end;
      if v_len_pro is null or (v_len_ant is not null and v_len_ant >= v_len_pro) then
        a_kf[j - 1] := a_kf[j];
      else
        a_ki[j + 1] := a_ki[j];
      end if;
      a_ki := a_ki[1:j - 1] || a_ki[j + 1:n];
      a_kf := a_kf[1:j - 1] || a_kf[j + 1:n];
      a_th := a_th[1:j - 1] || a_th[j + 1:n];
      n := n - 1;
    end loop;

    -- Cobertura total: a faixa começa e termina onde a original; o vão entre pedaços fica com o anterior.
    a_ki[1] := f.km_inicial;
    a_kf[n] := f.km_final;
    for i in 1..n - 1 loop
      a_kf[i] := a_ki[i + 1];
    end loop;

    for i in 1..n loop
      r_ordem := r_ordem || f.ordem::int; r_rod := r_rod || f.rodovia; r_sen := r_sen || f.sentido;
      r_ki := r_ki || a_ki[i]; r_kf := r_kf || a_kf[i]; r_th := r_th || a_th[i];
    end loop;
  end loop;

  select t into v_reserva from unnest(r_th) with ordinality as u(t, k) where t is not null order by k limit 1;

  return query
  select r.o, r.rod, r.sen, r.ki, r.kf, coalesce(r.th, v_reserva), th.codigo
    from unnest(r_ordem, r_rod, r_sen, r_ki, r_kf, r_th) with ordinality as r(o, rod, sen, ki, kf, th, k)
    left join public.trecho_homogeneo th on th.id = coalesce(r.th, v_reserva)
   order by r.k;
end;
$$;


--
-- Name: obra_divisao_previa(uuid[]); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.obra_divisao_previa(p_obras uuid[]) RETURNS TABLE(obra_id uuid, th_codigo text, trecho_homogeneo_id uuid, faixas jsonb, bloqueio text)
    LANGUAGE plpgsql STABLE
    SET search_path TO 'public'
    AS $$
#variable_conflict use_column
declare
  v_id uuid;
  v_res text;
begin
  for v_id in select x.id from unnest(p_obras) with ordinality as x(id, n) group by x.id order by min(x.n)
  loop
    v_res := public.obra_divisao_avaliar(v_id);
    if v_res = 'dividir' or v_res like 'bloqueada:%' then
      return query
      select v_id, p.f_th_codigo, p.f_th_id,
             jsonb_agg(jsonb_build_object('rodovia', p.f_rodovia, 'sentido', p.f_sentido,
                                          'km_inicial', p.f_ki, 'km_final', p.f_kf)
                       order by p.f_ordem, p.f_ki),
             case when v_res = 'dividir' then null else v_res end
        from public.obra_divisao_pedacos(v_id) p
       group by p.f_th_id, p.f_th_codigo
       order by min(p.f_ordem), min(p.f_ki);
    else
      return query select v_id, null::text, null::uuid, null::jsonb, v_res;
    end if;
  end loop;
end;
$$;




--
-- Name: obra_faixa_atualizar_th(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.obra_faixa_atualizar_th() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public', 'pg_temp'
    AS $$
declare
  v_obra uuid := case tg_op when 'DELETE' then old.obra_id else new.obra_id end;
  v_th uuid;
begin
  select public.obra_th_calcular(v_obra) into v_th;
  update public.obra set trecho_homogeneo_id = v_th
   where id = v_obra and trecho_homogeneo_id is distinct from v_th;
  perform public.acesso_religar(v_obra,
    tg_op <> 'UPDATE' or (old.rodovia, old.km_inicial, old.km_final) is distinct from (new.rodovia, new.km_inicial, new.km_final));
  return null;
end;
$$;


--
-- Name: obra_faixa_derivar_geom(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.obra_faixa_derivar_geom() RETURNS trigger
    LANGUAGE plpgsql
    SET search_path TO 'public'
    AS $$
begin
  new.geom_linha := public.malha_linha(new.projeto_id, new.rodovia, new.km_inicial, new.km_final);
  return new;
end;
$$;


--
-- Name: obra_faixa_preencher_obra_geom(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.obra_faixa_preencher_obra_geom() RETURNS trigger
    LANGUAGE plpgsql
    SET search_path TO 'public'
    AS $$
declare
  v_ponto geometry;
begin
  -- Km inicial antes do 1º marco (faixa invade o fim da malha) → início da linha.
  v_ponto := coalesce(
    public.malha_ponto(new.projeto_id, new.rodovia, new.km_inicial),
    st_startpoint(new.geom_linha)
  );
  if v_ponto is not null then
    update public.obra
       set geom = v_ponto, latitude = st_y(v_ponto), longitude = st_x(v_ponto)
     where id = new.obra_id and geom is null;
  end if;
  return null;
end;
$$;


--
-- Name: obra_faixa_renomear_obra(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.obra_faixa_renomear_obra() RETURNS trigger
    LANGUAGE plpgsql
    SET search_path TO 'public'
    AS $$
declare v text; p text;
begin
  select public.obra_nome_padrao(new.obra_id) into v;
  select public.obra_th_principal_da_obra(new.obra_id) into p;
  update public.obra
     set nome = case when v is not null and (nome_automatico or nome_base is not null) then v else nome end,
         th_principal = p
   where id = new.obra_id
     and (th_principal is distinct from p
          or (v is not null and (nome_automatico or nome_base is not null) and nome is distinct from v));
  return null;
end;
$$;


--
-- Name: obra_guardar_nome_base(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.obra_guardar_nome_base() RETURNS trigger
    LANGUAGE plpgsql
    SET search_path TO 'public'
    AS $$
begin
  if tg_op = 'INSERT' and not new.nome_automatico and new.nome_base is null then
    new.nome_base := new.nome;
  end if;
  if new.nome_base is not null then
    new.nome_base := coalesce(public.obra_nome_sem_prefixo(new.nome_base), new.nome_base);
  end if;
  return new;
end;
$$;


--
-- Name: obra_hierarquia_recalcular(uuid); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.obra_hierarquia_recalcular(p_projeto uuid) RETURNS jsonb
    LANGUAGE plpgsql
    SET search_path TO 'public'
    AS $$
declare v jsonb := '{}'::jsonb;
begin
  v := v || jsonb_build_object('trechos_homogeneos', public.th_sincronizar(p_projeto));
  v := v || jsonb_build_object('acessos_vinculados', public.acesso_vincular(p_projeto));
  return v;
end;
$$;


--
-- Name: obra_km_texto(numeric); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.obra_km_texto(p_km numeric) RETURNS text
    LANGUAGE sql IMMUTABLE
    SET search_path TO 'public'
    AS $_$
  select replace(regexp_replace(to_char(p_km, 'FM9999990.000'), '(\.[0-9]{2})0$', '\1'), '.', ',');
$_$;


--
-- Name: obra_localizacao_valida(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.obra_localizacao_valida() RETURNS trigger
    LANGUAGE plpgsql
    SET search_path TO 'public'
    AS $$
begin
  if tg_op = 'UPDATE' and old.tipo_catalogo = 'acessos' and new.tipo_catalogo is distinct from 'acessos' then
    new.localizacao_estado := null;
    new.localizacao_estudo_data := null;
    new.localizacao_estudo_ref := null;
    new.localizacao_confirmada_por := null;
    new.localizacao_confirmada_em := null;
    return new;
  end if;

  -- Obra que não é acesso: nada a ajustar; um estado informado cai no CHECK obra_localizacao_so_acesso (23514).
  if new.tipo_catalogo is distinct from 'acessos' then
    return new;
  end if;

  if new.localizacao_estado is null then
    new.localizacao_estado := 'provisoria';
  end if;

  if new.localizacao_estado = 'provisoria' then
    new.localizacao_estudo_data := null;
    new.localizacao_estudo_ref := null;
    new.localizacao_confirmada_por := null;
    new.localizacao_confirmada_em := null;
    return new;
  end if;

  if new.localizacao_estado = 'confirmada' then
    if tg_op = 'INSERT'
       or old.localizacao_estado is distinct from 'confirmada'
       or new.localizacao_estudo_data is distinct from old.localizacao_estudo_data
       or new.localizacao_estudo_ref is distinct from old.localizacao_estudo_ref then
      new.localizacao_estudo_ref := btrim(new.localizacao_estudo_ref);
      if new.localizacao_estudo_data is null or new.localizacao_estudo_ref is null
         or length(new.localizacao_estudo_ref) not between 2 and 200 then
        raise exception 'Informe a data e a referência do estudo de tráfego.' using errcode = '23514';
      end if;
      if new.localizacao_estudo_data > (now() at time zone 'America/Sao_Paulo')::date then
        raise exception 'A data do estudo de tráfego não pode ser futura.' using errcode = '23514';
      end if;
      new.localizacao_confirmada_em := now();
      new.localizacao_confirmada_por := coalesce(auth.uid(), new.localizacao_confirmada_por);
    else
      new.localizacao_confirmada_por := old.localizacao_confirmada_por;
      new.localizacao_confirmada_em := old.localizacao_confirmada_em;
    end if;
  end if;
  return new;
end;
$$;


--
-- Name: obra_nome_bloco(text, text, text); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.obra_nome_bloco(p_ini text, p_fim text, p_sep text) RETURNS text
    LANGUAGE sql IMMUTABLE
    SET search_path TO 'public'
    AS $$
  select case
    when p_ini is null and p_fim is null then null
    when p_ini is null then p_fim
    when p_fim is null or p_ini = p_fim then p_ini
    else p_ini || p_sep || p_fim
  end;
$$;


--
-- Name: obra_nome_padrao(uuid); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.obra_nome_padrao(p_obra uuid) RETURNS text
    LANGUAGE plpgsql STABLE
    SET search_path TO 'public'
    AS $$
declare
  v_projeto uuid; v_tipo text; v_tipo_cliente uuid; v_base text;
  v_rodovia text; v_ki numeric; v_kf numeric; v_sentido text; a jsonb; b jsonb;
  za text; zb text; ta text; tb text; v_prefixo text; v_rotulo text; v_km text; v_th text;
begin
  select projeto_id, tipo_catalogo, tipo_cliente_id, nome_base
    into v_projeto, v_tipo, v_tipo_cliente, v_base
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




--
-- Name: obra_nome_sem_prefixo(text); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.obra_nome_sem_prefixo(p_nome text) RETURNS text
    LANGUAGE sql IMMUTABLE
    SET search_path TO 'public'
    AS $$
  select nullif(btrim(regexp_replace(p_nome,
    '^\s*(Z[0-9]{2}(–Z[0-9]{2})?\s*·\s*)?(TH[0-9A-Z]+(–TH[0-9A-Z]+)?\s*·\s*)?', '')), '');
$$;


--
-- Name: obra_principal_valida(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.obra_principal_valida() RETURNS trigger
    LANGUAGE plpgsql
    SET search_path TO 'public'
    AS $$
begin
  if tg_op = 'UPDATE' and old.tipo_catalogo = 'acessos' and new.tipo_catalogo is distinct from 'acessos' then
    new.obra_principal_id := null;
    new.obra_principal_manual := false;
  end if;

  if new.obra_principal_id is null then
    new.obra_principal_manual := false;
    return new;
  end if;

  if (tg_op = 'INSERT' or new.obra_principal_id is distinct from old.obra_principal_id)
     and not exists (
       select 1 from public.obra t
        where t.id = new.obra_principal_id and t.projeto_id = new.projeto_id
          and t.excluido_em is null and t.tipo_catalogo is distinct from 'acessos') then
    raise exception 'A obra principal precisa ser uma obra ativa que não seja acesso.'
      using errcode = '23514';
  end if;
  return new;
end;
$$;


--
-- Name: obra_renomear_automaticas(uuid); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.obra_renomear_automaticas(p_projeto uuid) RETURNS integer
    LANGUAGE plpgsql
    SET search_path TO 'public'
    AS $$
declare n integer;
begin
  with novo as (
    select o.id, public.obra_nome_padrao(o.id) as nome
      from public.obra o
     where o.projeto_id = p_projeto and o.excluido_em is null
       and (o.nome_automatico or o.nome_base is not null)
  )
  update public.obra o set nome = novo.nome
    from novo
   where o.id = novo.id and novo.nome is not null and o.nome is distinct from novo.nome;
  get diagnostics n = row_count;

  with ext as materialized (
    select o.id,
           coalesce(t.codigo, nullif(replace(btrim(public.malha_atributos_no_km(p_projeto, f.rodovia, f.km_inicial)->>'th'), '_', ''), '')) as ta,
           coalesce(t.codigo, nullif(replace(btrim(public.malha_atributos_no_km(p_projeto, f.rodovia, f.km_final)->>'th'), '_', ''), '')) as tb
      from public.obra o
      left join public.trecho_homogeneo t on t.id = o.trecho_homogeneo_id
      left join lateral (select x.rodovia, x.km_inicial, x.km_final from public.obra_faixa x
                          where x.obra_id = o.id order by x.ordem, x.criado_em limit 1) f on true
     where o.projeto_id = p_projeto and o.excluido_em is null
  ), th as materialized (
    select t.th, public.obra_th_principal(p_projeto, t.th) as principal
      from (select ta as th from ext union select tb from ext) t
     where t.th is not null
  ), novo as (
    select e.id, public.obra_nome_bloco(pa.principal, pb.principal, ' – ') as principal
      from ext e
      left join th pa on pa.th = e.ta
      left join th pb on pb.th = e.tb
  )
  update public.obra o set th_principal = novo.principal
    from novo
   where o.id = novo.id and o.th_principal is distinct from novo.principal;

  return n;
end;
$$;




--
-- Name: obra_th_calcular(uuid); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.obra_th_calcular(p_obra uuid) RETURNS uuid
    LANGUAGE sql STABLE
    SET search_path TO 'public'
    AS $$
  with ov as (
    select tf.trecho_homogeneo_id as th,
           sum(case when f.km_final = f.km_inicial then 0
                    else greatest(0, least(f.km_final, tf.km_final) - greatest(f.km_inicial, tf.km_inicial))
               end) as km
      from public.obra_faixa f
      join public.trecho_homogeneo_faixa tf
        on tf.projeto_id = f.projeto_id and tf.rodovia = f.rodovia
       and case when f.km_final = f.km_inicial
                then tf.km_inicial <= f.km_inicial and f.km_inicial < tf.km_final
                else tf.km_inicial < f.km_final and f.km_inicial < tf.km_final
           end
     where f.obra_id = p_obra
     group by tf.trecho_homogeneo_id
  ),
  mantidos as (
    select ov.th from ov where ov.km > 0.1 or ov.km = (select max(km) from ov)
  )
  select case when count(*) = 1 then (array_agg(th))[1] end from mantidos;
$$;


--
-- Name: obra_th_principal(uuid, text); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.obra_th_principal(p_projeto uuid, p_th text) RETURNS text
    LANGUAGE sql STABLE
    SET search_path TO 'public'
    AS $$
  select public.obra_tipo_rotulo(o.tipo_catalogo)
    from public.obra o
    join public.obra_faixa f on f.obra_id = o.id
   where o.projeto_id = p_projeto and o.excluido_em is null
     and public.obra_tipo_peso_principal(o.tipo_catalogo) is not null
     and exists (
       select 1 from public.malha_marco m
        where m.projeto_id = p_projeto and m.rodovia = f.rodovia
          and m.km between least(f.km_inicial, f.km_final) - 0.1 and greatest(f.km_inicial, f.km_final) + 0.1
          and replace(btrim(m.atributos->>'th'), '_', '') = p_th)
   order by public.obra_tipo_peso_principal(o.tipo_catalogo)
   limit 1;
$$;


--
-- Name: obra_th_principal_da_obra(uuid); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.obra_th_principal_da_obra(p_obra uuid) RETURNS text
    LANGUAGE plpgsql STABLE
    SET search_path TO 'public'
    AS $$
declare
  v_projeto uuid; v_rodovia text; v_ki numeric; v_kf numeric; a jsonb; b jsonb;
  pa text; pb text; v text; v_th text;
begin
  select projeto_id, rodovia, km_inicial, km_final into v_projeto, v_rodovia, v_ki, v_kf
    from public.obra_faixa where obra_id = p_obra order by ordem, criado_em limit 1;
  if not found then return null; end if;
  select public.malha_atributos_no_km(v_projeto, v_rodovia, v_ki) into a;
  select public.malha_atributos_no_km(v_projeto, v_rodovia, v_kf) into b;
  select public.obra_th_principal(v_projeto, nullif(replace(btrim(a->>'th'), '_', ''), '')) into pa;
  select public.obra_th_principal(v_projeto, nullif(replace(btrim(b->>'th'), '_', ''), '')) into pb;
  select t.codigo into v_th from public.trecho_homogeneo t where t.id = public.obra_th_calcular(p_obra);
  if v_th is not null then
    select public.obra_th_principal(v_projeto, v_th) into pa;
    pb := pa;
  end if;
  select public.obra_nome_bloco(pa, pb, ' – ') into v;
  return v;
end;
$$;


--
-- Name: obra_tipo_peso_principal(text); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.obra_tipo_peso_principal(p_chave text) RETURNS integer
    LANGUAGE sql IMMUTABLE
    SET search_path TO 'public'
    AS $$
  select case p_chave
    when 'duplicacao' then 1 when 'contorno' then 2 when 'faixa_adicional' then 3
    when 'acostamento' then 4 when 'vias_marginais' then 5 end;
$$;


--
-- Name: obra_tipo_renomear_obra(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.obra_tipo_renomear_obra() RETURNS trigger
    LANGUAGE plpgsql
    SET search_path TO 'public'
    AS $$
declare v text;
begin
  select public.obra_nome_padrao(new.id) into v;
  if v is not null then
    update public.obra set nome = v where id = new.id and nome_automatico and nome is distinct from v;
  end if;
  return null;
end;
$$;


--
-- Name: obra_tipo_rotulo(text); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.obra_tipo_rotulo(p_chave text) RETURNS text
    LANGUAGE sql IMMUTABLE
    SET search_path TO 'public'
    AS $$
  select case p_chave
    -- ROTULOS:INICIO
    when 'duplicacao' then 'Duplicação'
    when 'faixa_adicional' then 'Faixa adicional'
    when 'acostamento' then 'Acostamento'
    when 'vias_marginais' then 'Vias marginais'
    when 'contorno' then 'Contorno'
    when 'correcao_tracado' then 'Correção de traçado'
    when 'acessos' then 'Acessos'
    when 'intersecao' then 'Interseção'
    when 'retorno' then 'Retorno'
    when 'oae' then 'OAE (implantação)'
    when 'passarela' then 'Passarela'
    when 'parada_onibus' then 'Parada de ônibus'
    when 'restauracao_pavimento' then 'Restauração de pavimento'
    when 'praca_pedagio' then 'Praça de pedágio'
    when 'posto_pesagem' then 'Posto de pesagem'
    when 'uop_prf' then 'UOP PRF'
    -- ROTULOS:FIM
  end;
$$;


--
-- Name: platform_admin_conceder(uuid); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.platform_admin_conceder(p_user uuid) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
begin
  if not public.is_platform_admin() then
    raise exception 'apenas Master Admin concede o perfil' using errcode = '42501';
  end if;
  perform 1
     from public.app_user u
    where u.id = p_user
      and u.cancelada_em is null
      and u.tenant_id = (select eu.tenant_id from public.app_user eu where eu.id = auth.uid());
  if not found then
    raise exception 'usuário não pertence ao cliente de origem ou está cancelado'
      using errcode = 'P0001';
  end if;
  insert into public.platform_admin (id) values (p_user) on conflict (id) do nothing;
end $$;


--
-- Name: platform_admin_elegiveis(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.platform_admin_elegiveis() RETURNS TABLE(id uuid, nome text, email text)
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
  select u.id, u.nome, u.email
    from public.app_user u
   where public.is_platform_admin()
     and u.tenant_id = (select eu.tenant_id from public.app_user eu where eu.id = auth.uid())
     and u.cancelada_em is null
     and not exists (select 1 from public.platform_admin pa where pa.id = u.id)
   order by u.nome
$$;


--
-- Name: platform_admin_listar(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.platform_admin_listar() RETURNS TABLE(id uuid, nome text, email text, criado_em timestamp with time zone)
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
  select pa.id, u.nome, u.email, pa.criado_em
    from public.platform_admin pa
    join public.app_user u on u.id = pa.id
   where public.is_platform_admin()
   order by pa.criado_em
$$;


--
-- Name: platform_admin_revogar(uuid); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.platform_admin_revogar(p_user uuid) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
begin
  if not public.is_platform_admin() then
    raise exception 'apenas Master Admin revoga o perfil' using errcode = '42501';
  end if;
  if p_user = auth.uid() then
    raise exception 'não é possível revogar o próprio perfil' using errcode = 'P0001';
  end if;
  delete from public.platform_admin where id = p_user;
end $$;


--
-- Name: platform_assumir_tenant(uuid, text, text); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.platform_assumir_tenant(p_tenant_id uuid, p_motivo_tipo text, p_motivo_texto text DEFAULT NULL::text) RETURNS uuid
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
declare
  v_id uuid;
  v_texto text := nullif(btrim(coalesce(p_motivo_texto, '')), '');
begin
  if not public.is_platform_admin() then
    raise exception 'apenas administradores de plataforma podem assumir outro tenant'
      using errcode = '42501';
  end if;
  perform 1 from public.tenant where id = p_tenant_id and status = 'ativo';
  if not found then
    raise exception 'tenant inexistente ou inativo' using errcode = 'P0002';
  end if;
  if p_motivo_tipo is null
     or p_motivo_tipo not in ('suporte_cliente','implantacao','correcao_dado','investigacao_erro','outro') then
    raise exception 'motivo inválido' using errcode = '23514';
  end if;
  if p_motivo_tipo = 'outro' and v_texto is null then
    raise exception 'o motivo "outro" exige um texto' using errcode = '23514';
  end if;
  if char_length(coalesce(v_texto, '')) > 200 then
    raise exception 'texto do motivo passa de 200 caracteres' using errcode = '23514';
  end if;

  update public.platform_assuncao
     set fim = now(), fim_tipo = 'trocou'
   where master_id = auth.uid() and tenant_id = p_tenant_id and fim is null;

  insert into public.platform_assuncao (master_id, master_nome, tenant_id, motivo_tipo, motivo_texto)
  values (
    auth.uid(),
    coalesce((select u.nome from public.app_user u where u.id = auth.uid()), 'Master'),
    p_tenant_id, p_motivo_tipo, v_texto
  )
  returning id into v_id;

  update public.platform_admin set ultimo_tenant_id = p_tenant_id where id = auth.uid();
  return v_id;
end $$;


--
-- Name: platform_assuncao_encerrar(uuid, text); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.platform_assuncao_encerrar(p_id uuid, p_tipo text) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
begin
  if not public.is_platform_admin() then
    raise exception 'apenas administradores de plataforma' using errcode = '42501';
  end if;
  if p_tipo is null or p_tipo not in ('voltou','trocou','logout') then
    raise exception 'tipo de fim inválido' using errcode = '23514';
  end if;
  update public.platform_assuncao
     set fim = now(), fim_tipo = p_tipo
   where id = p_id and master_id = auth.uid() and fim is null;
end $$;


--
-- Name: platform_assuncao_tocar(uuid); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.platform_assuncao_tocar(p_id uuid) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
begin
  if not public.is_platform_admin() then
    return;
  end if;
  update public.platform_assuncao
     set ultimo_acesso = now()
   where id = p_id and master_id = auth.uid() and fim is null
     and ultimo_acesso < now() - interval '5 minutes';
end $$;


--
-- Name: platform_contexto(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.platform_contexto() RETURNS TABLE(is_platform_admin boolean, usuario_nome text, origem_id uuid, origem_nome text, ativo_id uuid, ativo_nome text, assumindo boolean, ultimo_id uuid)
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
  select
    pa.id is not null,
    u.nome,
    u.tenant_id,
    t_origem.nome,
    t_ativo.id,
    t_ativo.nome,
    t_ativo.id <> u.tenant_id,
    pa.ultimo_tenant_id
  from public.app_user u
  join public.tenant t_origem on t_origem.id = u.tenant_id
  left join public.platform_admin pa on pa.id = u.id
  join public.tenant t_ativo on t_ativo.id = public.current_tenant_id()
  where u.id = auth.uid()
$$;


--
-- Name: platform_voltar_tenant(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.platform_voltar_tenant() RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
begin
  update public.platform_admin set impersonando_tenant_id = null where id = auth.uid();
end $$;


--
-- Name: pode_abrir_lote(uuid); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.pode_abrir_lote(p_usina uuid) RETURNS boolean
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
  select exists (
      select 1 from public.usina u
       where u.id = p_usina and u.tenant_id = public.current_tenant_id() and u.excluido_em is null
    )
    and (
      public.is_tenant_admin()
      or exists (
        select 1 from public.usina_obra uo
         where uo.usina_id = p_usina
           and uo.tenant_id = public.current_tenant_id()
           and public.pode_fiscalizar_usina(uo.obra_id)
      )
    )
$$;


--
-- Name: pode_apontar(uuid); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.pode_apontar(p_obra uuid) RETURNS boolean
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
  select exists (
    select 1
      from public.obra o
     where o.id = p_obra
       and o.tenant_id = public.current_tenant_id()
       and (
         public.is_tenant_admin()
         or exists (
           select 1 from public.projeto_membership pm
            where pm.projeto_id = o.projeto_id
              and pm.user_id = auth.uid()
              and pm.role in ('owner', 'admin', 'gestor', 'apontador')
         )
       )
  )
$$;


--
-- Name: pode_aprovar_dosagem(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.pode_aprovar_dosagem() RETURNS boolean
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
  select public.is_tenant_admin()
$$;


--
-- Name: pode_cadastrar_caminhao(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.pode_cadastrar_caminhao() RETURNS boolean
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
  select public.current_tenant_id() is not null
     and (
       public.is_tenant_admin()
       or exists (
         select 1
           from public.projeto_membership pm
           join public.projeto p on p.id = pm.projeto_id
          where pm.user_id = auth.uid()
            and p.tenant_id = public.current_tenant_id()
            and pm.role in ('owner', 'admin', 'gestor', 'fiscal_usina')
       )
     )
$$;




--
-- Name: pode_conferir_descarga(uuid); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.pode_conferir_descarga(p_obra uuid) RETURNS boolean
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
  select exists (select 1 from public.obra o where o.id = p_obra and o.tenant_id = public.current_tenant_id())
     and (public.is_tenant_admin() or public.user_is_gestor_for_obra(p_obra))
$$;


--
-- Name: pode_encerrar_retencao(uuid); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.pode_encerrar_retencao(p_usina uuid) RETURNS boolean
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
  select public.pode_reabrir_lote(p_usina)
$$;


--
-- Name: pode_escrever_obra(uuid); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.pode_escrever_obra(p_obra uuid) RETURNS boolean
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
  select exists (
    select 1
      from public.obra o
     where o.id = p_obra
       and o.tenant_id = public.current_tenant_id()
       and (
         public.is_tenant_admin()
         or exists (
           select 1 from public.projeto_membership pm
            where pm.projeto_id = o.projeto_id
              and pm.user_id = auth.uid()
              and pm.role in ('owner', 'admin', 'gestor', 'operador')
         )
       )
  )
$$;


--
-- Name: pode_escrever_obra_ids(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.pode_escrever_obra_ids() RETURNS SETOF uuid
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
  select o.id
    from public.obra o
   where o.tenant_id = (select public.current_tenant_id())
     and (
       (select public.is_tenant_admin())
       or exists (
         select 1 from public.projeto_membership pm
          where pm.projeto_id = o.projeto_id
            and pm.user_id = (select auth.uid())
            and pm.role in ('owner', 'admin', 'gestor', 'operador')
       )
     )
$$;


--
-- Name: pode_escrever_projeto(uuid); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.pode_escrever_projeto(p_projeto uuid) RETURNS boolean
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
  select exists (
    select 1
      from public.projeto p
     where p.id = p_projeto
       and p.tenant_id = public.current_tenant_id()
       and (
         public.is_tenant_admin()
         or exists (
           select 1 from public.projeto_membership pm
            where pm.projeto_id = p.id
              and pm.user_id = auth.uid()
              and pm.role in ('owner', 'admin', 'gestor', 'operador')
         )
       )
  )
$$;


--
-- Name: pode_escrever_projeto_ids(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.pode_escrever_projeto_ids() RETURNS SETOF uuid
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
  select p.id
    from public.projeto p
   where p.tenant_id = (select public.current_tenant_id())
     and (
       (select public.is_tenant_admin())
       or exists (
         select 1 from public.projeto_membership pm
          where pm.projeto_id = p.id
            and pm.user_id = (select auth.uid())
            and pm.role in ('owner', 'admin', 'gestor', 'operador')
       )
     )
$$;


--
-- Name: pode_escrever_tenant(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.pode_escrever_tenant() RETURNS boolean
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
  select public.is_tenant_admin()
      or exists (
        select 1
          from public.projeto p
          join public.projeto_membership pm
            on pm.projeto_id = p.id
           and pm.user_id = auth.uid()
         where p.tenant_id = public.current_tenant_id()
           and pm.role in ('owner', 'admin', 'gestor', 'operador')
      )
$$;


--
-- Name: pode_fiscalizar_usina(uuid); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.pode_fiscalizar_usina(p_obra uuid) RETURNS boolean
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
  select exists (
    select 1
      from public.obra o
     where o.id = p_obra
       and o.tenant_id = public.current_tenant_id()
       and (
         public.is_tenant_admin()
         or exists (
           select 1 from public.projeto_membership pm
            where pm.projeto_id = o.projeto_id
              and pm.user_id = auth.uid()
              and pm.role in ('owner', 'admin', 'gestor', 'fiscal_usina')
         )
       )
  )
$$;


--
-- Name: pode_gerir_nc(uuid); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.pode_gerir_nc(p_obra uuid) RETURNS boolean
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
  select public.pode_escrever_obra(p_obra)
     and (public.is_tenant_admin() or public.user_is_gestor_for_obra(p_obra))
$$;


--
-- Name: pode_mover_nc(uuid); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.pode_mover_nc(p_tarefa uuid) RETURNS boolean
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
  select exists (
    select 1
      from public.tarefa t
     where t.id = p_tarefa
       and t.tenant_id = public.current_tenant_id()
       and t.origem_tipo = 'nc'
       and t.excluido_em is null
       and public.pode_escrever_obra(t.obra_id)
       and (
         public.is_tenant_admin()
         or public.user_is_gestor_for_obra(t.obra_id)
         or exists (
           select 1 from public.tarefa_atribuicao a
            where a.tarefa_id = t.id
              and a.user_id = auth.uid()
              and a.papel = 'responsavel'
              and a.removido_em is null)
       )
  )
$$;


--
-- Name: pode_reabrir_lote(uuid); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.pode_reabrir_lote(p_usina uuid) RETURNS boolean
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
  select exists (
      select 1 from public.usina u
       where u.id = p_usina and u.tenant_id = public.current_tenant_id() and u.excluido_em is null
    )
    and (
      public.is_tenant_admin()
      or public.user_is_gestor_for_usina(p_usina)
    )
$$;


--
-- Name: pode_registrar_saida(uuid); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.pode_registrar_saida(p_usina uuid) RETURNS boolean
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
  select public.pode_abrir_lote(p_usina)
$$;


--
-- Name: pode_resolver_conferencia(uuid); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.pode_resolver_conferencia(p_usina uuid) RETURNS boolean
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
  select public.pode_reabrir_lote(p_usina)
$$;


--
-- Name: pode_ver_motorista(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.pode_ver_motorista() RETURNS boolean
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
  select public.current_tenant_id() is not null
     and (
       public.is_tenant_admin()
       or exists (
         select 1
           from public.usina_obra uo
          where uo.tenant_id = public.current_tenant_id()
            and public.pode_ver_motorista_obra(uo.obra_id)
       )
     )
$$;


--
-- Name: pode_ver_motorista_obra(uuid); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.pode_ver_motorista_obra(p_obra uuid) RETURNS boolean
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
  select exists (
    select 1 from public.obra o
     where o.id = p_obra
       and o.tenant_id = public.current_tenant_id()
       and (
         public.is_tenant_admin()
         or exists (
           select 1 from public.projeto_membership pm
            where pm.projeto_id = o.projeto_id
              and pm.user_id = auth.uid()
              and pm.role in ('owner', 'admin', 'gestor', 'fiscal_usina', 'operador')
         )
       )
  )
$$;


--
-- Name: reabrir_lote(uuid, text); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.reabrir_lote(p_lote uuid, p_justificativa text) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
declare
  v_tenant uuid := public.current_tenant_id();
  v_uid uuid := auth.uid();
  l record;
begin
  if v_tenant is null or v_uid is null then
    raise exception 'Sessão não confirmada.' using errcode = '28000';
  end if;
  select id, usina_id, dosagem_id, fechado_em into l
    from public.lote_usinagem
   where id = p_lote and tenant_id = v_tenant and obra_id is null and codigo is not null
     for update;
  if not found or not public.pode_reabrir_lote(l.usina_id) then
    raise exception 'Sem permissão para reabrir este lote.' using errcode = '42501';
  end if;
  if nullif(btrim(p_justificativa), '') is null then
    raise exception 'A justificativa da reabertura é obrigatória.' using errcode = '23514';
  end if;
  if l.fechado_em is null then
    raise exception 'O lote já está aberto.' using errcode = '23514';
  end if;
  if exists (
    select 1 from public.lote_usinagem o
     where o.usina_id = l.usina_id and o.dosagem_id = l.dosagem_id
       and o.obra_id is null and o.fechado_em is null and o.id <> p_lote
  ) then
    raise exception 'Já existe outro lote aberto deste traço nesta usina.' using errcode = '23505';
  end if;
  update public.lote_usinagem
     set fechado_em = null, fechado_por = null,
         reaberto_em = now(), reaberto_por = v_uid,
         justificativa_reabertura = btrim(p_justificativa)
   where id = p_lote;
end $$;


--
-- Name: recalculo_job_marcar_rodando(uuid); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.recalculo_job_marcar_rodando(p_job uuid) RETURNS boolean
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
declare
  v_tenant uuid;
  v_obra   uuid;
begin
  select tenant_id, obra_id into v_tenant, v_obra
    from public.recalculo_job where id = p_job and status = 'pendente';
  if not found then
    return false;
  end if;

  perform pg_advisory_xact_lock(hashtext('recalculo_job:' || v_tenant::text));

  -- Relê sob o lock: outro processador pode ter pego o job.
  perform 1 from public.recalculo_job where id = p_job and status = 'pendente';
  if not found then
    return false;
  end if;

  update public.recalculo_job
     set status = 'interrompido', concluido_em = now()
   where tenant_id = v_tenant and status = 'rodando'
     and coalesce(vivo_em, iniciado_em) < now() - interval '15 minutes';

  if v_obra is null then
    if exists (select 1 from public.recalculo_job where tenant_id = v_tenant and status = 'rodando') then
      return false;
    end if;
  else
    if exists (select 1 from public.recalculo_job
                where tenant_id = v_tenant and status = 'rodando'
                  and (obra_id is null or obra_id = v_obra)) then
      return false;
    end if;
  end if;

  update public.recalculo_job
     set status = 'rodando', iniciado_em = now(), vivo_em = now()
   where id = p_job and status = 'pendente';
  return true;
end;
$$;


--
-- Name: registrar_descarga(uuid, uuid, text, text, numeric, text, numeric, uuid, text, text, text, text, timestamp with time zone, numeric, numeric, numeric, timestamp with time zone, uuid, uuid, text, numeric, text, text, text, uuid); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.registrar_descarga(p_id uuid, p_obra uuid, p_codigo text, p_rodovia text, p_km numeric, p_faixa text, p_temperatura_c numeric, p_termometro uuid, p_foto_termometro_key text, p_foto_termometro_mime text, p_foto_descarga_key text, p_foto_descarga_mime text, p_data_hora timestamp with time zone DEFAULT NULL::timestamp with time zone, p_gps_lat numeric DEFAULT NULL::numeric, p_gps_lng numeric DEFAULT NULL::numeric, p_gps_precisao_m numeric DEFAULT NULL::numeric, p_gps_lido_em timestamp with time zone DEFAULT NULL::timestamp with time zone, p_aplicacao uuid DEFAULT NULL::uuid, p_aplicacao_trecho uuid DEFAULT NULL::uuid, p_aplicacao_motivo text DEFAULT NULL::text, p_aplicacao_espessura numeric DEFAULT NULL::numeric, p_aplicacao_camada text DEFAULT NULL::text, p_justificativa_obra text DEFAULT NULL::text, p_justificativa_km text DEFAULT NULL::text, p_aplicacao_periodo uuid DEFAULT NULL::uuid) RETURNS TABLE(descarga_id uuid, descarga_status text, descarga_codigo text, descarga_nc uuid, descarga_nc_numero text, descarga_localizacao text, descarga_nc_localizacao uuid, descarga_nc_localizacao_numero text, descarga_nc_localizacao_nova boolean, descarga_aplicacao uuid, descarga_conferencia text[], descarga_replay boolean)
    LANGUAGE sql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
  select * from public.fn_descarga_gravar(false, p_id, p_obra, p_codigo, p_data_hora, p_rodovia, p_km, p_faixa,
    p_temperatura_c, p_termometro, p_foto_termometro_key, p_foto_termometro_mime, p_foto_descarga_key, p_foto_descarga_mime,
    p_gps_lat, p_gps_lng, p_gps_precisao_m, p_gps_lido_em, p_aplicacao, p_aplicacao_trecho, p_aplicacao_motivo,
    p_aplicacao_espessura, p_aplicacao_camada, p_justificativa_obra, p_justificativa_km, null, p_aplicacao_periodo)
$$;




--
-- Name: registrar_saida(uuid, uuid, uuid, text, numeric, text, text, numeric, numeric, uuid, text, text, text, text[], text, text, text, text, timestamp with time zone, numeric, numeric, numeric, text, text, text, timestamp with time zone, uuid); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.registrar_saida(p_lote uuid, p_caminhao uuid, p_obra uuid, p_rodovia text, p_km numeric, p_sentido text, p_faixa text, p_peso_t numeric, p_temperatura_c numeric, p_termometro uuid, p_foto_termometro_key text, p_foto_termometro_mime text, p_ticket_balanca text, p_codigos text[], p_justificativa_peso text DEFAULT NULL::text, p_justificativa_empreiteira text DEFAULT NULL::text, p_motorista_nome text DEFAULT NULL::text, p_motorista_whatsapp text DEFAULT NULL::text, p_data_hora timestamp with time zone DEFAULT NULL::timestamp with time zone, p_gps_lat numeric DEFAULT NULL::numeric, p_gps_lng numeric DEFAULT NULL::numeric, p_gps_precisao_m numeric DEFAULT NULL::numeric, p_foto_caminhao_key text DEFAULT NULL::text, p_foto_caminhao_original_key text DEFAULT NULL::text, p_foto_caminhao_mime text DEFAULT NULL::text, p_gps_lido_em timestamp with time zone DEFAULT NULL::timestamp with time zone, p_id uuid DEFAULT NULL::uuid) RETURNS TABLE(saida_id uuid, saida_codigo text, saida_status text, saida_nc uuid, saida_nc_numero text, saida_localizacao text, saida_nc_localizacao uuid, saida_nc_localizacao_numero text, saida_nc_localizacao_nova boolean)
    LANGUAGE sql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
  select g.saida_id, g.saida_codigo, g.saida_status, g.saida_nc, g.saida_nc_numero, g.saida_localizacao,
         g.saida_nc_localizacao, g.saida_nc_localizacao_numero, g.saida_nc_localizacao_nova
    from public.fn_saida_gravar(false, p_id, p_lote, p_caminhao, p_obra, p_rodovia, p_km, p_sentido, p_faixa,
           p_peso_t, p_temperatura_c, p_termometro, p_foto_termometro_key, p_foto_termometro_mime, p_ticket_balanca,
           p_codigos, p_justificativa_peso, p_justificativa_empreiteira, p_motorista_nome, p_motorista_whatsapp,
           p_data_hora, p_gps_lat, p_gps_lng, p_gps_precisao_m, p_gps_lido_em, p_foto_caminhao_key,
           p_foto_caminhao_original_key, p_foto_caminhao_mime, false) g
$$;


--
-- Name: registrar_tentativa(text, integer, integer); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.registrar_tentativa(p_chave text, p_limite integer, p_janela_s integer) RETURNS boolean
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
declare
  v_contagem integer;
begin
  insert into public.limite_tentativa as t (chave, contagem, janela_ate)
  values (p_chave, 1, now() + make_interval(secs => p_janela_s))
  on conflict (chave) do update
     set contagem   = case when t.janela_ate <= now() then 1 else t.contagem + 1 end,
         janela_ate = case when t.janela_ate <= now() then now() + make_interval(secs => p_janela_s) else t.janela_ate end
  returning contagem into v_contagem;

  if random() < 0.01 then
    delete from public.limite_tentativa where janela_ate < now() - interval '1 day';
  end if;

  return v_contagem > p_limite;
end
$$;


--
-- Name: resolver_conferencia_descarga(uuid, text, text); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.resolver_conferencia_descarga(p_descarga uuid, p_decisao text, p_justificativa text) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
declare
  v_tenant uuid := public.current_tenant_id();
  v_uid    uuid := auth.uid();
  d        record;
begin
  if v_tenant is null or v_uid is null then
    raise exception 'Sessão não confirmada.' using errcode = '28000';
  end if;
  select dc.id, dc.obra_id, dc.status, dc.conferencia_status, dc.conferencia_motivos, dc.aplicacao_id into d
    from public.descarga_carga dc where dc.id = p_descarga and dc.tenant_id = v_tenant for update;
  if not found or not public.pode_conferir_descarga(d.obra_id) then
    raise exception 'Só o gestor ou o administrador resolve a pendência de conferência.' using errcode = '42501';
  end if;
  if p_decisao is null or p_decisao not in ('aceitar','cancelar') then
    raise exception 'Decisão inválida.' using errcode = '23514';
  end if;
  if nullif(btrim(coalesce(p_justificativa, '')), '') is null then
    raise exception 'A justificativa é obrigatória.' using errcode = '23514';
  end if;
  if d.status = 'cancelada' then
    raise exception 'A descarga já está cancelada.' using errcode = '23514';
  end if;
  if d.conferencia_status is distinct from 'pendente' then
    raise exception 'Esta descarga não tem pendência de conferência aberta.' using errcode = '23514';
  end if;
  if p_decisao = 'aceitar' then
    if d.conferencia_motivos && array['carga_retida','carga_cancelada','ja_descarregada'] then
      raise exception 'Carga retida, cancelada ou já descarregada não vira aplicação: cancele esta descarga.' using errcode = '23514';
    end if;
    -- 6b: sem carga não se aceita; liga à carga certa (ligar_descarga_carga) ou cancela.
    if d.conferencia_motivos @> array['carga_nao_encontrada'] then
      raise exception 'Carga não encontrada: ligue a descarga à carga certa ou cancele.' using errcode = '23514';
    end if;
    perform public.fn_periodo_assert_aberto(d.aplicacao_id);
    -- 6c: aceitar faria a descarga somar numa aplicação JÁ FECHADA; recusa (o gestor cancela a descarga).
    if exists (select 1 from public.aplicacao_cbuq ap where ap.id = d.aplicacao_id and ap.fechada_em is not null) then
      raise exception 'A aplicação desta descarga já foi fechada: aceitar mudaria a tonelada fechada. Cancele a descarga.' using errcode = '23514';
    end if;
    update public.descarga_carga
       set conferencia_status = 'aceita', conferencia_resolvida_por = v_uid, conferencia_resolvida_em = now(),
           conferencia_justificativa = btrim(p_justificativa)
     where id = p_descarga;
  else
    if d.status = 'recusada_pista' and not (d.conferencia_motivos && array['carga_retida','carga_cancelada','ja_descarregada']) then
      raise exception 'Carga recusada na pista não se cancela: aceite e trate a recusa.' using errcode = '23514';
    end if;
    perform public.fn_periodo_assert_aberto(d.aplicacao_id);
    update public.descarga_carga
       set status = 'cancelada', motivo_cancelamento = 'Pendência de conferência: ' || btrim(p_justificativa),
           cancelada_por = v_uid, cancelada_em = now(), aplicacao_id = null,
           conferencia_status = 'cancelada', conferencia_resolvida_por = v_uid, conferencia_resolvida_em = now(),
           conferencia_justificativa = btrim(p_justificativa)
     where id = p_descarga;
  end if;
end $$;




--
-- Name: resolver_conferencia_saida(uuid, text, text); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.resolver_conferencia_saida(p_saida uuid, p_decisao text, p_justificativa text) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
declare
  v_tenant uuid := public.current_tenant_id();
  v_uid    uuid := auth.uid();
  s        record;
begin
  if v_tenant is null or v_uid is null then
    raise exception 'Sessão não confirmada.' using errcode = '28000';
  end if;
  select sc.id, sc.usina_id, sc.status, sc.conferencia_status into s
    from public.saida_carga sc where sc.id = p_saida and sc.tenant_id = v_tenant for update;
  if not found or not public.pode_resolver_conferencia(s.usina_id) then
    raise exception 'Só o gestor ou o administrador resolve a pendência de conferência.' using errcode = '42501';
  end if;
  if p_decisao is null or p_decisao not in ('aceitar','cancelar') then
    raise exception 'Decisão inválida.' using errcode = '23514';
  end if;
  if nullif(btrim(coalesce(p_justificativa, '')), '') is null then
    raise exception 'A justificativa é obrigatória.' using errcode = '23514';
  end if;
  if s.status = 'cancelada' then
    raise exception 'A saída já está cancelada.' using errcode = '23514';
  end if;
  if s.conferencia_status is distinct from 'pendente' then
    raise exception 'Esta saída não tem pendência de conferência aberta.' using errcode = '23514';
  end if;
  if p_decisao = 'cancelar' then
    -- conflito pode ser justamente o lote fechado.
    if s.status = 'retida' then
      raise exception 'Carga retida não pode ser cancelada: aceite e trate a retenção.' using errcode = '23514';
    end if;
    if public.saida_tem_descarga(p_saida) then
      raise exception 'A carga já tem descarga: não pode ser cancelada.' using errcode = '23514';
    end if;
    update public.saida_carga
       set status = 'cancelada', motivo_cancelamento = 'Pendência de conferência: ' || btrim(p_justificativa),
           cancelada_por = v_uid, cancelada_em = now(),
           conferencia_status = 'cancelada', conferencia_resolvida_por = v_uid, conferencia_resolvida_em = now(),
           conferencia_justificativa = btrim(p_justificativa)
     where id = p_saida;
  else
    update public.saida_carga
       set conferencia_status = 'aceita', conferencia_resolvida_por = v_uid, conferencia_resolvida_em = now(),
           conferencia_justificativa = btrim(p_justificativa)
     where id = p_saida;
  end if;
end $$;


--
-- Name: restaurar_versao(text, uuid, uuid, numeric, numeric); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.restaurar_versao(p_entidade_tipo text, p_entidade_id uuid, p_auditoria_id uuid, p_capturado_lat numeric DEFAULT NULL::numeric, p_capturado_lng numeric DEFAULT NULL::numeric) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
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

  for v_key, v_udt in
    select c.column_name, c.udt_name
      from information_schema.columns c
     where c.table_schema = 'public' and c.table_name = p_entidade_tipo
       and c.column_name in (select jsonb_object_keys(v_snapshot))
       and c.column_name not in ('id','tenant_id','obra_id','project_id','criado_por','criado_em')
  loop
    v_set_parts := v_set_parts || format('%I = %L::%s', v_key, v_snapshot->>v_key, v_udt);
  end loop;

  if (p_capturado_lat is not null or p_capturado_lng is not null) and exists (
    select 1 from information_schema.columns
     where table_schema = 'public' and table_name = p_entidade_tipo
       and column_name = 'capturado_lat'
  ) then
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


--
-- Name: FUNCTION restaurar_versao(p_entidade_tipo text, p_entidade_id uuid, p_auditoria_id uuid, p_capturado_lat numeric, p_capturado_lng numeric); Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON FUNCTION public.restaurar_versao(p_entidade_tipo text, p_entidade_id uuid, p_auditoria_id uuid, p_capturado_lat numeric, p_capturado_lng numeric) IS 'Restaura um registro para um snapshot histórico de auditoria (janela das últimas tenant.max_versoes_restauraveis versões). SECURITY DEFINER + allowlist de entidade_tipo — nunca aceita tabela arbitrária. O UPDATE dispara fn_auditoria() de novo, então o restauro vira uma nova versão (nada é apagado da linha do tempo).';


--
-- Name: saida_tem_descarga(uuid); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.saida_tem_descarga(p_saida uuid) RETURNS boolean
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
  select exists (select 1 from public.descarga_carga d where d.saida_id = p_saida and d.status <> 'cancelada')
$$;


--
-- Name: sondagem_anexo_rascunho_sem_pdf(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.sondagem_anexo_rascunho_sem_pdf() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
begin
  if old.tipo = 'boletim_pdf'
     and not exists (
       select 1 from public.sondagem_anexo a
       where a.sondagem_id = old.sondagem_id and a.tipo = 'boletim_pdf' and a.id <> old.id
     ) then
    update public.sondagem set status = 'rascunho'
     where id = old.sondagem_id and status = 'conferida';
  end if;
  return null;
end $$;


--
-- Name: sondagem_anexo_storage_key_em_uso(text); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.sondagem_anexo_storage_key_em_uso(p_key text) RETURNS boolean
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
  select exists (
    select 1 from public.sondagem_anexo a
     where a.storage_key = p_key and a.tenant_id = public.current_tenant_id()
  );
$$;


--
-- Name: sondagem_camada_sem_sobreposicao(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.sondagem_camada_sem_sobreposicao() RETURNS trigger
    LANGUAGE plpgsql
    SET search_path TO 'public'
    AS $$
begin
  if exists (
    select 1 from public.sondagem_camada c
    where c.sondagem_id = new.sondagem_id and c.id <> new.id
      and numrange(c.prof_de_m, c.prof_ate_m, '[)') && numrange(new.prof_de_m, new.prof_ate_m, '[)')
  ) then
    raise exception 'Camada %-% m sobrepõe outra camada do mesmo furo', new.prof_de_m, new.prof_ate_m
      using errcode = 'exclusion_violation';
  end if;
  return new;
end $$;


--
-- Name: sondagem_km_por_ponto(uuid, public.geometry); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.sondagem_km_por_ponto(p_projeto uuid, p_ponto public.geometry) RETURNS TABLE(rodovia text, km numeric, distancia_eixo_m numeric, lado text)
    LANGUAGE sql STABLE
    SET search_path TO 'public', 'extensions'
    AS $$
  with marcos as (
    select m.rodovia, m.km, m.geom,
           lead(m.km)   over w as km_b,
           lead(m.geom) over w as geom_b
    from public.malha_marco m
    where m.projeto_id = p_projeto
      and ST_DWithin(m.geom::geography, p_ponto::geography, 1200)
    window w as (partition by m.rodovia order by m.km)),
  arestas as (
    select m.rodovia, m.km as ka, m.km_b as kb, m.geom as a, m.geom_b as b,
           ST_MakeLine(m.geom, m.geom_b) as l
    from marcos m
    where m.km_b is not null and m.km_b - m.km <= 0.2 and not ST_Equals(m.geom, m.geom_b)),
  melhor as (
    select x.*, ST_Distance(x.l::geography, p_ponto::geography) as d,
           ST_LineLocatePoint(x.l, p_ponto) as t
    from arestas x
    order by ST_Distance(x.l::geography, p_ponto::geography), x.rodovia, x.ka
    limit 1),
  pelo_eixo as (
    select e.rodovia,
           round(e.ka + e.t::numeric * (e.kb - e.ka), 3) as km,
           round(e.d::numeric, 1) as distancia_eixo_m,
           case
             when e.d < 1 then 'eixo'
             -- azimute cresce no sentido horário: ponto à direita do sentido a→b tem seno positivo
             when sin(ST_Azimuth(ST_LineInterpolatePoint(e.l, e.t), p_ponto) - ST_Azimuth(e.a, e.b)) > 0 then 'LD'
             else 'LE'
           end as lado
    from melhor e
    where e.d <= 1000),
  marco_isolado as (
    select m.rodovia, m.km,
           round(ST_Distance(m.geom::geography, p_ponto::geography)::numeric, 1) as distancia_eixo_m,
           null::text as lado
    from marcos m
    where not exists (select 1 from arestas)
      and ST_Distance(m.geom::geography, p_ponto::geography) <= 1000
    order by ST_Distance(m.geom::geography, p_ponto::geography), m.rodovia, m.km
    limit 1)
  select * from pelo_eixo
  union all
  select * from marco_isolado;
$$;


--
-- Name: sondagem_ponto_por_km(uuid, text, numeric, text, numeric); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.sondagem_ponto_por_km(p_projeto uuid, p_rodovia text, p_km numeric, p_lado text, p_afastamento numeric) RETURNS public.geometry
    LANGUAGE sql STABLE
    SET search_path TO 'public', 'extensions'
    AS $$
  with vizinhos as (
    select a.km as ka, a.geom as ga, b.km as kb, b.geom as gb
    from public.malha_marco a, public.malha_marco b
    where a.projeto_id = p_projeto and b.projeto_id = p_projeto
      and a.rodovia = p_rodovia and b.rodovia = p_rodovia
      and a.km = (select max(km) from public.malha_marco where projeto_id = p_projeto and rodovia = p_rodovia and km <= p_km)
      and b.km = (select min(km) from public.malha_marco where projeto_id = p_projeto and rodovia = p_rodovia and km > p_km)
    limit 1),
  base as (
    select coalesce(
      (select ST_LineInterpolatePoint(ST_MakeLine(v.ga, v.gb),
                least(1, greatest(0, ((p_km - v.ka) / (v.kb - v.ka))::float8)))
         from vizinhos v
        where v.kb - v.ka <= 0.2 and not ST_Equals(v.ga, v.gb)),
      public.malha_ponto(p_projeto, p_rodovia, p_km)) as p),
  dir as (select ST_Azimuth(v.ga::geography, v.gb::geography) as az from vizinhos v)
  select case
    when (select p from base) is null then null
    when coalesce(p_afastamento, 0) = 0 or coalesce(p_lado, '') not in ('LD','LE') or (select az from dir) is null
      then (select p from base)
    else ST_Project((select p from base)::geography, p_afastamento,
           (select az from dir) + case p_lado when 'LD' then pi()/2 else -pi()/2 end)::geometry
  end;
$$;


--
-- Name: sondagem_recalcular_cotas(uuid); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.sondagem_recalcular_cotas(p_projeto uuid) RETURNS integer
    LANGUAGE sql
    SET search_path TO 'public'
    AS $$
  with calc as (
    select s.id, e.cota_m, e.fonte
    from public.sondagem s
    cross join lateral public.malha_cota_no_km(p_projeto, s.rodovia, s.km) e
    where s.projeto_id = p_projeto
      and s.excluido_em is null
      and s.rodovia is not null
      and s.km is not null
      and (s.cota_boca_m is null or s.cota_origem in ('mdt', 'topografia_projeto'))
      and (s.cota_boca_m is distinct from e.cota_m or s.cota_origem is distinct from e.fonte)
  ), up as (
    update public.sondagem s
       set cota_boca_m = calc.cota_m, cota_origem = calc.fonte
      from calc
     where s.id = calc.id
    returning 1
  )
  select count(*)::integer from up;
$$;


--
-- Name: sondagem_soft_delete_admin(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.sondagem_soft_delete_admin() RETURNS trigger
    LANGUAGE plpgsql
    SET search_path TO 'public'
    AS $$
begin
  if new.excluido_em is distinct from old.excluido_em and not public.is_tenant_admin()
     and not public.fn_chamador_privilegiado(tg_relid) then
    raise exception 'Só admin exclui sondagem' using errcode = 'insufficient_privilege';
  end if;
  return new;
end $$;


--
-- Name: sondagem_utm_para_ponto(numeric, numeric, smallint, text); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.sondagem_utm_para_ponto(p_e numeric, p_n numeric, p_fuso smallint, p_datum text) RETURNS public.geometry
    LANGUAGE sql IMMUTABLE
    SET search_path TO 'public', 'extensions'
    AS $$
  select case
    when p_e is null or p_n is null or p_fuso is null or p_fuso not between 18 and 25 then null
    when p_e not between 100000 and 900000 or p_n not between 6000000 and 10000000 then null
    else ST_Transform(ST_SetSRID(ST_MakePoint(p_e, p_n),
      case p_datum when 'sirgas2000' then 31960 + p_fuso
                   when 'sad69' then 29170 + p_fuso
                   when 'wgs84' then 32700 + p_fuso end), 4326)::geometry(Point,4326)
  end;
$$;


--
-- Name: sugerir_codigo_usina(text); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.sugerir_codigo_usina(p_base text) RETURNS text
    LANGUAGE plpgsql STABLE SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
declare
  v_base text := left(upper(regexp_replace(coalesce(p_base, ''), '[^A-Za-z0-9]', '', 'g')), 6);
  v_n int;
  v_cand text;
begin
  if length(v_base) < 3 then
    return null;
  end if;
  if public.codigo_usina_disponivel(v_base) then
    return v_base;
  end if;
  for v_n in 2..999 loop
    v_cand := left(v_base, 6 - length(v_n::text)) || v_n::text;
    if public.codigo_usina_disponivel(v_cand) then
      return v_cand;
    end if;
  end loop;
  return null;
end $$;


--
-- Name: tarefa_nc_antes_insert(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.tarefa_nc_antes_insert() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
begin
  new.etapa_nc := 'aberta';
  new.status := 'aberta';
  if new.data_fim_planejada is null then
    new.data_fim_planejada := (now() at time zone 'America/Sao_Paulo')::date + 15;
  end if;
  return new;
end
$$;


--
-- Name: tarefa_nc_antes_update(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.tarefa_nc_antes_update() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare
  v_uid   uuid := auth.uid();
  v_seq   constant text[] := array['aberta','disposicao','analise_causa','acao_corretiva','verificacao_eficacia','encerrada'];
  v_de    int;
  v_para  int;
  v_ok    boolean;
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


--
-- Name: tarefa_nc_dados_antes_update(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.tarefa_nc_dados_antes_update() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare
  v_uid   uuid := auth.uid();
  v_etapa text;
begin
  if new.tarefa_id is distinct from old.tarefa_id
     or new.tenant_id is distinct from old.tenant_id
     or new.obra_id is distinct from old.obra_id
     or new.migrada is distinct from old.migrada then
    raise exception 'Campo da NC não pode ser alterado.' using errcode = '42501';
  end if;
  -- verificado_* só pelo trigger de encerramento (aninhado, profundidade ≥ 2).
  if (new.verificado_por is distinct from old.verificado_por
      or new.verificado_em is distinct from old.verificado_em)
     and pg_trigger_depth() < 2 then
    raise exception 'A verificação é gravada ao encerrar a NC.' using errcode = '42501';
  end if;

  if v_uid is not null then
    -- Quem não move (ex.: o criador) só mexe em origem e referência.
    if (new.disposicao is distinct from old.disposicao
        or new.disposicao_justificativa is distinct from old.disposicao_justificativa
        or new.causa_raiz is distinct from old.causa_raiz
        or new.acao_corretiva is distinct from old.acao_corretiva
        or new.evidencia_eficacia is distinct from old.evidencia_eficacia
        or new.motivo_cancelamento is distinct from old.motivo_cancelamento)
       and not public.pode_mover_nc(new.tarefa_id) then
      raise exception 'Só o responsável pela NC, o gestor da obra ou o admin registram o tratamento.'
        using errcode = '42501';
    end if;
  end if;

  select t.etapa_nc into v_etapa from public.tarefa t where t.id = new.tarefa_id;
  if v_etapa in ('encerrada','cancelada') and pg_trigger_depth() < 2 then
    raise exception 'NC % não pode mais ser alterada.', v_etapa using errcode = '23514';
  end if;

  if new.disposicao is distinct from old.disposicao then
    new.disposicao_por := v_uid;
    new.disposicao_em := now();
  end if;
  new.atualizado_em := now();
  return new;
end
$$;


--
-- Name: tarefa_nc_depois_insert(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.tarefa_nc_depois_insert() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
begin
  insert into public.tarefa_nc (tarefa_id, tenant_id, obra_id, origem_nc)
  values (new.id, new.tenant_id, new.obra_id,
          case when new.origem_id is not null then 'ficha_reprovada' else 'outra' end)
  on conflict (tarefa_id) do nothing;
  return new;
end
$$;


--
-- Name: tarefa_posicao_padrao(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.tarefa_posicao_padrao() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
begin
  if (tg_op = 'INSERT' and new.posicao is null)
     or (tg_op = 'UPDATE'
         and new.status is distinct from old.status
         and new.posicao is not distinct from old.posicao) then
    select coalesce(min(t.posicao), 131072) - 65536
      into new.posicao
      from public.tarefa t
     where t.obra_id = new.obra_id
       and t.status = new.status
       and t.excluido_em is null
       and t.id <> new.id;
  end if;
  return new;
end
$$;


--
-- Name: tarefa_rebalancear_coluna(uuid, text); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.tarefa_rebalancear_coluna(p_obra_id uuid, p_status text) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
begin
  if not public.pode_escrever_obra(p_obra_id) then
    raise exception 'Sem acesso à obra.' using errcode = '42501';
  end if;
  update public.tarefa t
     set posicao = o.posicao
    from (
      select id,
             row_number() over (order by posicao, criado_em, id) * 65536 as posicao
        from public.tarefa
       where tenant_id = public.current_tenant_id()
         and obra_id = p_obra_id
         and status = p_status
         and excluido_em is null
    ) o
   where o.id = t.id
     and t.posicao is distinct from o.posicao;
end
$$;




--
-- Name: th_corridas(uuid); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.th_corridas(p_projeto uuid) RETURNS TABLE(codigo text, rodovia text, km_inicial numeric, km_final numeric)
    LANGUAGE sql STABLE
    SET search_path TO 'public'
    AS $_$
  with m as (
    select mm.rodovia, mm.km,
           case when upper(replace(btrim(mm.atributos->>'th'), '_', '')) ~ '^[A-Z0-9]{2,12}$'
                then upper(replace(btrim(mm.atributos->>'th'), '_', ''))
           end as th
      from public.malha_marco mm
     where mm.projeto_id = p_projeto
  ),
  w as (
    select m.*,
           lag(m.th)  over (partition by m.rodovia order by m.km) as th_ant,
           lead(m.km) over (partition by m.rodovia order by m.km) as prox
      from m
  ),
  g as (
    select w.*,
           sum((w.th is distinct from w.th_ant)::int) over (partition by w.rodovia order by w.km) as grp
      from w
  ),
  corrida as (
    select g.th, g.rodovia, g.grp,
           min(g.km) as ki,
           (array_agg(g.km   order by g.km desc))[1] as km_ult,
           (array_agg(g.prox order by g.km desc))[1] as prox_ult
      from g
     where g.th is not null
     group by g.th, g.rodovia, g.grp
  )
  select c.th, c.rodovia, c.ki, coalesce(c.prox_ult, c.km_ult + 0.1)
    from corrida c;
$_$;


--
-- Name: th_definir_lotes(uuid); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.th_definir_lotes(p_projeto uuid) RETURNS integer
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public', 'pg_temp'
    AS $$
declare v_n int;
begin
  with melhor as (
    select t.id,
           (select lf.lote_concessao_id
              from public.trecho_homogeneo_faixa tf
              join public.lote_faixa lf
                on lf.projeto_id = tf.projeto_id and lf.rodovia = tf.rodovia
               and lf.km_inicial < tf.km_final and lf.km_final > tf.km_inicial
              join public.lote_concessao l
                on l.id = lf.lote_concessao_id and l.excluido_em is null
             where tf.trecho_homogeneo_id = t.id
             group by lf.lote_concessao_id, l.codigo
             order by sum(least(tf.km_final, lf.km_final) - greatest(tf.km_inicial, lf.km_inicial)) desc,
                      l.codigo
             limit 1) as lote
      from public.trecho_homogeneo t
     where t.projeto_id = p_projeto
  )
  update public.trecho_homogeneo t
     set lote_concessao_id = m.lote
    from melhor m
   where t.id = m.id and t.lote_concessao_id is distinct from m.lote;
  get diagnostics v_n = row_count;
  return v_n;
end;
$$;


--
-- Name: th_sincronizar(uuid); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.th_sincronizar(p_projeto uuid) RETURNS integer
    LANGUAGE plpgsql
    SET search_path TO 'public'
    AS $$
declare
  v_tenant uuid;
  v_n int;
begin
  select tenant_id into v_tenant from public.projeto where id = p_projeto;
  if v_tenant is null then
    return 0;
  end if;

  -- 2. Registro por código.
  insert into public.trecho_homogeneo (tenant_id, projeto_id, codigo)
  select v_tenant, p_projeto, c.codigo
    from (select distinct codigo from public.th_corridas(p_projeto)) c
  on conflict (projeto_id, codigo) do update set na_malha = true
   where public.trecho_homogeneo.na_malha is distinct from true;

  update public.trecho_homogeneo t
     set na_malha = false
   where t.projeto_id = p_projeto and t.na_malha
     and not exists (select 1 from public.th_corridas(p_projeto) c where c.codigo = t.codigo);

  -- 3. Faixas: só apaga o que saiu e só insere o que entrou.
  delete from public.trecho_homogeneo_faixa f
   where f.projeto_id = p_projeto
     and not exists (
       select 1
         from public.trecho_homogeneo t
         join public.th_corridas(p_projeto) c on c.codigo = t.codigo
        where t.id = f.trecho_homogeneo_id and t.projeto_id = p_projeto
          and c.rodovia = f.rodovia and c.km_inicial = f.km_inicial and c.km_final = f.km_final);

  insert into public.trecho_homogeneo_faixa (tenant_id, projeto_id, trecho_homogeneo_id, rodovia, km_inicial, km_final)
  select v_tenant, p_projeto, t.id, c.rodovia, c.km_inicial, c.km_final
    from public.th_corridas(p_projeto) c
    join public.trecho_homogeneo t on t.projeto_id = p_projeto and t.codigo = c.codigo
   where not exists (
     select 1 from public.trecho_homogeneo_faixa f
      where f.trecho_homogeneo_id = t.id and f.rodovia = c.rodovia
        and f.km_inicial = c.km_inicial and f.km_final = c.km_final);

  -- 4a. Extensão, ordem e linha de desenho (~9 m de tolerância, 5 casas decimais).
  with agg as (
    select t.id,
           coalesce(sum(f.km_final - f.km_inicial), 0) as ext,
           (array_agg(f.rodovia    order by f.rodovia, f.km_inicial))[1] as rod1,
           (array_agg(f.km_inicial order by f.rodovia, f.km_inicial))[1] as ki1
      from public.trecho_homogeneo t
      left join public.trecho_homogeneo_faixa f on f.trecho_homogeneo_id = t.id
     where t.projeto_id = p_projeto and t.na_malha
     group by t.id
  ),
  ord as (
    select a.id, a.ext, (row_number() over (order by a.rod1, a.ki1, a.id))::int as ordem from agg a
  ),
  geo as (
    select f.trecho_homogeneo_id as id,
           st_collectionextract(
             st_snaptogrid(st_simplify(st_collect(ml.l), 0.00008), 0.00001), 2) as g
      from public.trecho_homogeneo_faixa f
      cross join lateral (
        select public.malha_linha(f.projeto_id, f.rodovia, f.km_inicial, f.km_final) as l) ml
     where f.projeto_id = p_projeto and ml.l is not null
     group by f.trecho_homogeneo_id
  ),
  novo as (
    select o.id, o.ext, o.ordem,
           case when g.g is null or st_isempty(g.g) then null else st_multi(g.g) end as geom
      from ord o left join geo g on g.id = o.id
  )
  update public.trecho_homogeneo t
     set extensao_km = n.ext, ordem = n.ordem, geom_desenho = n.geom
    from novo n
   where t.id = n.id
     and (t.extensao_km is distinct from n.ext
          or t.ordem is distinct from n.ordem
          or t.geom_desenho is distinct from n.geom);

  -- Código que saiu da malha: sem extensão nem linha (o registro fica, as obras podem apontar para ele).
  update public.trecho_homogeneo t
     set extensao_km = 0, geom_desenho = null
   where t.projeto_id = p_projeto and not t.na_malha
     and (t.extensao_km <> 0 or t.geom_desenho is not null);

  perform public.th_definir_lotes(p_projeto);

  update public.obra o
     set trecho_homogeneo_id = public.obra_th_calcular(o.id)
   where o.projeto_id = p_projeto and o.excluido_em is null
     and o.trecho_homogeneo_id is distinct from public.obra_th_calcular(o.id);

  select count(*) into v_n from public.trecho_homogeneo where projeto_id = p_projeto and na_malha;
  return v_n;
end;
$$;


--
-- Name: ticket_carga_publico(text); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.ticket_carga_publico(p_codigo text) RETURNS jsonb
    LANGUAGE plpgsql STABLE SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
declare
  v_c text;
  r   jsonb;
begin
  if not public.codigo_carga_valido(p_codigo) then
    return null;
  end if;
  v_c := upper(regexp_replace(p_codigo, '[\s-]', '', 'g'));
  v_c := substr(v_c, 1, 4) || '-' || substr(v_c, 5, 4);
  select jsonb_build_object(
           'codigo', s.codigo,
           'status', s.status,
           'data_hora', s.data_hora,
           'placa', s.placa,
           'peso_t', s.peso_t,
           'temperatura_c', s.temperatura_c,
           'ticket_balanca', s.ticket_balanca,
           'lote', lu.codigo,
           'usina', u.nome,
           'traco', d.numero,
           'cliente', t.nome,
           'obra', o.nome,
           'rodovia', s.rodovia,
           'km', s.km,
           'sentido', s.sentido,
           'faixa', s.faixa,
           'retencao_destino', s.retencao_destino,
           'retencao_encerrada', s.retencao_encerrada_em is not null,
           'localizacao', s.localizacao,
           'localizacao_imprecisa', s.localizacao_imprecisa,
           'fotos_pendentes', s.fotos_pendentes,
           'descarga_status', dc.status,
           'descarga_data_hora', dc.data_hora)
    into r
    from public.saida_carga s
    join public.lote_usinagem lu on lu.id = s.lote_id
    join public.usina u on u.id = s.usina_id
    join public.projeto_dosagem d on d.id = lu.dosagem_id
    join public.tenant t on t.id = s.tenant_id
    join public.obra o on o.id = s.obra_id
    left join lateral (
      select x.status, x.data_hora from public.descarga_carga x
       where x.saida_id = s.id and x.status <> 'cancelada'
         and not (coalesce(x.conferencia_motivos, '{}') @> array['ja_descarregada'])
       order by x.criado_em limit 1) dc on true
   where s.codigo = v_c and not (coalesce(s.conferencia_motivos, '{}') @> array['codigo_repetido']);
  return r;
end $$;




--
-- Name: touch_updated_at(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.touch_updated_at() RETURNS trigger
    LANGUAGE plpgsql
    SET search_path TO 'public'
    AS $$
begin new.atualizado_em = now(); return new; end $$;


--
-- Name: trocar_motorista_caminhao(uuid, text, text); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.trocar_motorista_caminhao(p_caminhao uuid, p_nome text, p_whatsapp text) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
declare
  v_tenant uuid := public.current_tenant_id();
begin
  if v_tenant is null or auth.uid() is null then
    raise exception 'Sessão inválida.' using errcode = '28000';
  end if;
  if not public.pode_cadastrar_caminhao()
     or not exists (select 1 from public.caminhao c
                     where c.id = p_caminhao and c.tenant_id = v_tenant and c.excluido_em is null) then
    raise exception 'Sem permissão para trocar o motorista deste caminhão.' using errcode = '42501';
  end if;
  perform public.fn_gravar_motorista(p_caminhao, v_tenant, p_nome, p_whatsapp);
end $$;


--
-- Name: user_has_obra(uuid); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.user_has_obra(p_obra uuid) RETURNS boolean
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
  select exists (
    select 1
    from public.obra o
    where o.id = p_obra
      and o.tenant_id = public.current_tenant_id()
      and public.user_has_project(o.projeto_id)
  )
$$;


--
-- Name: FUNCTION user_has_obra(p_obra uuid); Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON FUNCTION public.user_has_obra(p_obra uuid) IS 'Valida acesso do usuário autenticado a uma obra específica. Combina tenant_id (JWT) + user_has_project no projeto pai.';


--
-- Name: user_has_project(uuid); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.user_has_project(p_projeto uuid) RETURNS boolean
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
  select exists (
      select 1 from public.projeto_membership m
      where m.projeto_id = p_projeto and m.user_id = auth.uid()
    )
    or exists (
      select 1
      from public.app_user u
      join public.projeto p on p.id = p_projeto
      where u.id = auth.uid() and u.is_tenant_admin and u.tenant_id = p.tenant_id
    )
    or exists (
      select 1
      from public.projeto p
      where p.id = p_projeto
        and p.tenant_id = public.current_tenant_id()
        and public.is_platform_admin()
    )
$$;


--
-- Name: user_is_gestor_for_obra(uuid); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.user_is_gestor_for_obra(p_obra uuid) RETURNS boolean
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
  select exists (
    select 1
    from public.obra o
    join public.projeto_membership pm
      on pm.projeto_id = o.projeto_id
      and pm.user_id = auth.uid()
    where o.id = p_obra
      and o.tenant_id = public.current_tenant_id()
      and pm.role in ('gestor', 'admin', 'owner')
  )
$$;




--
-- Name: user_is_gestor_for_usina(uuid); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.user_is_gestor_for_usina(p_usina uuid) RETURNS boolean
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
  select exists (
    select 1 from public.usina_obra uo
     where uo.usina_id = p_usina
       and uo.tenant_id = public.current_tenant_id()
       and public.user_is_gestor_for_obra(uo.obra_id)
  )
$$;


--
-- Name: user_obra_ids(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.user_obra_ids() RETURNS SETOF uuid
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
  select o.id
    from public.obra o
   where o.tenant_id = public.current_tenant_id()
     and o.projeto_id in (select public.user_project_ids())
$$;


--
-- Name: user_project_ids(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.user_project_ids() RETURNS SETOF uuid
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
  select m.projeto_id
    from public.projeto_membership m
   where m.user_id = auth.uid()
  union
  select p.id
    from public.projeto p
    join public.app_user u on u.tenant_id = p.tenant_id
   where u.id = auth.uid() and u.is_tenant_admin
  union
  select p.id
    from public.projeto p
   where p.tenant_id = public.current_tenant_id()
     and public.is_platform_admin()
$$;


--
-- Name: user_usina_ids(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.user_usina_ids() RETURNS SETOF uuid
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
  select u.id
    from public.usina u
   where u.tenant_id = (select public.current_tenant_id())
     and u.excluido_em is null
     and (
       exists (
         select 1 from public.usina_obra uo
          where uo.usina_id = u.id
            and uo.obra_id in (select public.user_obra_ids())
       )
       or (
         u.criado_por = (select auth.uid())
         and not exists (select 1 from public.usina_obra uo where uo.usina_id = u.id)
       )
     )
$$;


--
-- Name: FUNCTION user_usina_ids(); Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON FUNCTION public.user_usina_ids() IS 'Usinas que o usuário (não admin) enxerga: ligadas a obra dele, ou sem vínculo e criadas por ele. O admin do cliente entra direto na policy (INSERT ... RETURNING não enxerga a linha nova por função).';


--
-- Name: usina_do_tenant(uuid); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.usina_do_tenant(p_usina uuid) RETURNS boolean
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
  select exists (
    select 1 from public.usina u
     where u.id = p_usina and u.tenant_id = public.current_tenant_id()
  )
$$;


--
-- Name: usuario_aceitou_politica_vigente(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.usuario_aceitou_politica_vigente() RETURNS boolean
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
  select exists (
    select 1
      from public.app_user u
      join public.aceite_termos a on a.user_id = u.id and a.tenant_id = u.tenant_id
     where u.id = auth.uid()
       and a.politica_versao = coalesce(
             (select max(p.versao) from public.tenant_politica_privacidade p where p.tenant_id = u.tenant_id), 0)
  )
$$;


--
-- Name: aceite_termos; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.aceite_termos (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    tenant_id uuid NOT NULL,
    user_id uuid NOT NULL,
    versao text NOT NULL,
    maior_18 boolean NOT NULL,
    aceito_em timestamp with time zone DEFAULT now() NOT NULL,
    politica_versao integer,
    CONSTRAINT aceite_termos_maior_18_ck CHECK (maior_18),
    CONSTRAINT aceite_termos_politica_versao_ck CHECK (((politica_versao IS NULL) OR (politica_versao >= 0))),
    CONSTRAINT aceite_termos_versao_ck CHECK ((versao ~ '^[0-9]+\.[0-9]+$'::text))
);




--
-- Name: COLUMN aceite_termos.versao; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.aceite_termos.versao IS 'Versão dos textos da VDC no aceite (TERMOS_VERSAO em lib/lgpd/termos.ts), formato N.N.';




--
-- Name: amostra; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.amostra (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    tenant_id uuid NOT NULL,
    ponto_coleta_camada_id uuid NOT NULL,
    codigo text NOT NULL,
    massa_kg numeric(6,2),
    numero_lacre text,
    finalidade text DEFAULT 'contraprova'::text NOT NULL,
    status text DEFAULT 'guardada'::text NOT NULL,
    data_coleta date DEFAULT CURRENT_DATE NOT NULL,
    data_descarte date,
    motivo_descarte text,
    observacao text,
    criado_por uuid,
    criado_em timestamp with time zone DEFAULT now() NOT NULL,
    atualizado_em timestamp with time zone DEFAULT now() NOT NULL,
    excluido_em timestamp with time zone,
    CONSTRAINT amostra_descarte_consistente CHECK ((((status = 'descartada'::text) AND (data_descarte IS NOT NULL)) OR ((status = 'guardada'::text) AND (data_descarte IS NULL)))),
    CONSTRAINT amostra_finalidade_check CHECK ((finalidade = ANY (ARRAY['ensaio'::text, 'contraprova'::text]))),
    CONSTRAINT amostra_massa_kg_check CHECK (((massa_kg IS NULL) OR (massa_kg >= (60)::numeric))),
    CONSTRAINT amostra_status_check CHECK ((status = ANY (ARRAY['guardada'::text, 'descartada'::text])))
);






--
-- Name: amostra_codigo_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.amostra_codigo_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: anexo; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.anexo (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    tenant_id uuid NOT NULL,
    entidade_tipo text NOT NULL,
    entidade_id uuid NOT NULL,
    storage_key text NOT NULL,
    nome_arquivo text,
    mime text,
    tamanho_bytes bigint,
    criado_por uuid,
    criado_em timestamp with time zone DEFAULT now() NOT NULL,
    obra_id uuid NOT NULL
);


--
-- Name: aplicacao_cbuq; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.aplicacao_cbuq (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    tenant_id uuid NOT NULL,
    obra_id uuid NOT NULL,
    trecho_id uuid NOT NULL,
    lote_id uuid,
    usina_id uuid,
    data_aplicacao date NOT NULL,
    motivo_aplicacao text NOT NULL,
    espessura_mm numeric(8,2) NOT NULL,
    area_m2 numeric(14,3),
    quantidade_t numeric(14,3) NOT NULL,
    temperatura_c numeric(6,2),
    observacao text,
    criado_por uuid,
    criado_em timestamp with time zone DEFAULT now() NOT NULL,
    atualizado_em timestamp with time zone DEFAULT now() NOT NULL,
    excluido_em timestamp with time zone,
    status text DEFAULT 'rascunho'::text NOT NULL,
    camada_pavimento text,
    por_descarga boolean DEFAULT false NOT NULL,
    fechada_em timestamp with time zone,
    fechada_por uuid,
    periodo_medicao_id uuid,
    CONSTRAINT aplicacao_cbuq_area_descarga_ck CHECK (((area_m2 IS NOT NULL) OR por_descarga)),
    CONSTRAINT aplicacao_cbuq_area_m2_check CHECK ((area_m2 > (0)::numeric)),
    CONSTRAINT aplicacao_cbuq_camada_pavimento_check CHECK ((camada_pavimento = ANY (ARRAY['subleito'::text, 'sub_base'::text, 'base'::text, 'capa'::text]))),
    CONSTRAINT aplicacao_cbuq_espessura_mm_check CHECK ((espessura_mm > (0)::numeric)),
    CONSTRAINT aplicacao_cbuq_fechada_ck CHECK (((fechada_em IS NULL) OR (por_descarga AND (area_m2 IS NOT NULL)))),
    CONSTRAINT aplicacao_cbuq_motivo_aplicacao_check CHECK ((motivo_aplicacao = ANY (ARRAY['manutencao_corretiva'::text, 'conservacao_especial_programada'::text, 'ampliacao_capacidade'::text]))),
    CONSTRAINT aplicacao_cbuq_quantidade_t_check CHECK (((quantidade_t > (0)::numeric) OR (por_descarga AND (quantidade_t >= (0)::numeric)))),
    CONSTRAINT aplicacao_cbuq_status_check CHECK ((status = ANY (ARRAY['rascunho'::text, 'em_execucao'::text, 'liberada'::text, 'rejeitada'::text])))
);






--
-- Name: COLUMN aplicacao_cbuq.usina_id; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.aplicacao_cbuq.usina_id IS 'Usina de origem (FK para usina). Opcional — quando NULL, usa-se o "filtro por usina" sem vinculação direta.';














--
-- Name: app_user; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.app_user (
    id uuid NOT NULL,
    tenant_id uuid NOT NULL,
    nome text,
    email text,
    is_tenant_admin boolean DEFAULT false NOT NULL,
    criado_em timestamp with time zone DEFAULT now() NOT NULL,
    atualizado_em timestamp with time zone DEFAULT now() NOT NULL,
    cargo text,
    setor text,
    cancelada_em timestamp with time zone
);




--
-- Name: COLUMN app_user.cargo; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.app_user.cargo IS 'Cargo/função do usuário (texto livre).';


--
-- Name: COLUMN app_user.setor; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.app_user.setor IS 'Setor/departamento do usuário (texto livre).';




--
-- Name: auditoria; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.auditoria (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    tenant_id uuid,
    project_id uuid,
    user_id uuid,
    acao text NOT NULL,
    entidade_tipo text NOT NULL,
    entidade_id uuid,
    antes jsonb,
    depois jsonb,
    ts timestamp with time zone DEFAULT now() NOT NULL,
    obra_id uuid,
    capturado_lat numeric(10,6),
    capturado_lng numeric(10,6)
);


--
-- Name: COLUMN auditoria.capturado_lat; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.auditoria.capturado_lat IS 'Latitude do dispositivo no momento do input (não é local de negócio — ver latitude/longitude de usina/trecho/estoque_pilha para isso). Nula quando a tabela de origem ainda não foi retrofitada ou o usuário negou permissão de geolocalização.';


--
-- Name: COLUMN auditoria.capturado_lng; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.auditoria.capturado_lng IS 'Longitude do dispositivo no momento do input. Ver capturado_lat.';


--
-- Name: caminhao; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.caminhao (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    tenant_id uuid NOT NULL,
    empreiteira_id uuid NOT NULL,
    placa text NOT NULL,
    capacidade_t numeric NOT NULL,
    capacidade_m3 numeric NOT NULL,
    observacao text,
    ativo boolean DEFAULT true NOT NULL,
    criado_por uuid,
    criado_em timestamp with time zone DEFAULT now() NOT NULL,
    atualizado_em timestamp with time zone DEFAULT now() NOT NULL,
    excluido_em timestamp with time zone,
    CONSTRAINT caminhao_capacidade_m3 CHECK (((capacidade_m3 > (0)::numeric) AND (capacidade_m3 <= (60)::numeric))),
    CONSTRAINT caminhao_capacidade_t CHECK (((capacidade_t > (0)::numeric) AND (capacidade_t <= (80)::numeric))),
    CONSTRAINT caminhao_placa_formato CHECK ((placa ~ '^[A-Z]{3}[0-9][A-Z0-9][0-9]{2}$'::text))
);




--
-- Name: caminhao_foto; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.caminhao_foto (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    caminhao_id uuid NOT NULL,
    tenant_id uuid NOT NULL,
    angulo text NOT NULL,
    storage_key text NOT NULL,
    mime text NOT NULL,
    tamanho_bytes bigint NOT NULL,
    criado_por uuid,
    criado_em timestamp with time zone DEFAULT now() NOT NULL,
    atualizado_em timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT caminhao_foto_angulo CHECK ((angulo = ANY (ARRAY['frontal'::text, 'traseira'::text, 'lateral'::text])))
);




--
-- Name: caminhao_motorista; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.caminhao_motorista (
    caminhao_id uuid NOT NULL,
    tenant_id uuid NOT NULL,
    nome text NOT NULL,
    whatsapp text NOT NULL,
    atualizado_por uuid,
    atualizado_em timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT caminhao_motorista_nome_check CHECK (((length(btrim(nome)) >= 2) AND (length(btrim(nome)) <= 120))),
    CONSTRAINT caminhao_motorista_whatsapp_check CHECK ((whatsapp ~ '^55[1-9]{2}(9[0-9]{8}|[2-5][0-9]{7})$'::text))
);




--
-- Name: conta_cancelada; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.conta_cancelada (
    user_id uuid NOT NULL,
    email_hmac text NOT NULL,
    cancelada_em timestamp with time zone DEFAULT now() NOT NULL
);




--
-- Name: corpo_prova; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.corpo_prova (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    tenant_id uuid NOT NULL,
    ensaio_campo_id uuid NOT NULL,
    cp_numero text NOT NULL,
    data_extracao date NOT NULL,
    densidade_cp_extraido numeric(10,4),
    densidade_dosagem_laboratorio numeric(10,4),
    gc_percent numeric(6,3),
    teor_aferido numeric(6,3),
    resultado jsonb,
    unidade text,
    conforme boolean,
    observacao text,
    criado_por uuid,
    criado_em timestamp with time zone DEFAULT now() NOT NULL,
    atualizado_em timestamp with time zone DEFAULT now() NOT NULL,
    excluido_em timestamp with time zone,
    CONSTRAINT corpo_prova_densidade_cp_extraido_check CHECK ((densidade_cp_extraido > (0)::numeric)),
    CONSTRAINT corpo_prova_densidade_dosagem_laboratorio_check CHECK ((densidade_dosagem_laboratorio > (0)::numeric)),
    CONSTRAINT corpo_prova_gc_percent_check CHECK (((gc_percent >= (0)::numeric) AND (gc_percent <= (200)::numeric)))
);






--
-- Name: COLUMN corpo_prova.gc_percent; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.corpo_prova.gc_percent IS 'Grau de compactação = densidade_cp_extraido / densidade_dosagem_laboratorio × 100. Calculado em TS no create e persistido. Meta R5: ≥97% (assumido, parametrizável por contrato). CHECK [0,200] — faixa física plausível.';


--
-- Name: COLUMN corpo_prova.conforme; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.corpo_prova.conforme IS 'Resultado da avaliação R5 (gc_percent ≥ meta). NULL quando densidades indisponíveis (ensaio de deflexão/granulometria sem GC).';


--
-- Name: descarga_carga; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.descarga_carga (
    id uuid NOT NULL,
    tenant_id uuid NOT NULL,
    saida_id uuid,
    lote_id uuid,
    usina_id uuid,
    obra_id uuid NOT NULL,
    aplicacao_id uuid,
    codigo text NOT NULL,
    data_hora timestamp with time zone NOT NULL,
    rodovia text NOT NULL,
    km numeric(10,3) NOT NULL,
    faixa text NOT NULL,
    km_fora_trecho boolean DEFAULT false NOT NULL,
    justificativa_km text,
    outra_obra boolean DEFAULT false NOT NULL,
    justificativa_obra text,
    temperatura_c numeric(5,1) NOT NULL,
    temperatura_min_c numeric(5,1),
    temperatura_max_c numeric(5,1),
    termometro_id uuid NOT NULL,
    foto_termometro_key text,
    foto_termometro_mime text,
    foto_descarga_key text,
    foto_descarga_mime text,
    fotos_pendentes boolean DEFAULT false NOT NULL,
    gps_lat numeric(9,6),
    gps_lng numeric(9,6),
    gps_precisao_m numeric(10,1),
    gps_lido_em timestamp with time zone,
    gps_distancia_m numeric(12,1),
    localizacao text NOT NULL,
    localizacao_imprecisa boolean DEFAULT false NOT NULL,
    nc_localizacao_id uuid,
    status text DEFAULT 'registrada'::text NOT NULL,
    nc_id uuid,
    recusa_destino text,
    recusa_foto_key text,
    recusa_foto_mime text,
    recusa_observacao text,
    recusa_destino_por uuid,
    recusa_destino_em timestamp with time zone,
    recusa_encerrada_por uuid,
    recusa_encerrada_em timestamp with time zone,
    recusa_encerrada_obs text,
    origem text DEFAULT 'online'::text NOT NULL,
    conferencia_motivos text[],
    conferencia_status text,
    conferencia_resolvida_por uuid,
    conferencia_resolvida_em timestamp with time zone,
    conferencia_justificativa text,
    motivo_cancelamento text,
    cancelada_por uuid,
    cancelada_em timestamp with time zone,
    criado_por uuid,
    criado_em timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT descarga_carga_aplicacao_ck CHECK (((aplicacao_id IS NULL) OR (status <> 'recusada_pista'::text))),
    CONSTRAINT descarga_carga_cancelada_ck CHECK (((status = 'cancelada'::text) = (cancelada_em IS NOT NULL))),
    CONSTRAINT descarga_carga_carga_ck CHECK ((((saida_id IS NOT NULL) AND (lote_id IS NOT NULL) AND (usina_id IS NOT NULL) AND (temperatura_min_c IS NOT NULL) AND (temperatura_max_c IS NOT NULL)) OR (COALESCE(conferencia_motivos, '{}'::text[]) @> ARRAY['carga_nao_encontrada'::text]))),
    CONSTRAINT descarga_carga_conferencia_ck CHECK ((((conferencia_motivos IS NULL) = (conferencia_status IS NULL)) AND ((conferencia_status = ANY (ARRAY['aceita'::text, 'cancelada'::text])) = ((conferencia_resolvida_em IS NOT NULL) AND (length(btrim(COALESCE(conferencia_justificativa, ''::text))) > 0))))),
    CONSTRAINT descarga_carga_conferencia_status_check CHECK (((conferencia_status IS NULL) OR (conferencia_status = ANY (ARRAY['pendente'::text, 'aceita'::text, 'cancelada'::text])))),
    CONSTRAINT descarga_carga_encerra_com_destino_ck CHECK (((recusa_encerrada_em IS NULL) OR (recusa_destino IS NOT NULL))),
    CONSTRAINT descarga_carga_faixa_check CHECK ((faixa = ANY (ARRAY['faixa_a'::text, 'faixa_b'::text, 'faixa_c'::text, 'acostamento'::text, 'central'::text]))),
    CONSTRAINT descarga_carga_fotos_ck CHECK ((fotos_pendentes OR ((foto_termometro_key IS NOT NULL) AND (foto_termometro_mime IS NOT NULL) AND (foto_descarga_key IS NOT NULL) AND (foto_descarga_mime IS NOT NULL)))),
    CONSTRAINT descarga_carga_gps_ck CHECK ((((gps_lat IS NULL) AND (gps_lng IS NULL) AND (gps_precisao_m IS NULL)) OR (((gps_lat >= ('-90'::integer)::numeric) AND (gps_lat <= (90)::numeric)) AND ((gps_lng >= ('-180'::integer)::numeric) AND (gps_lng <= (180)::numeric)) AND (gps_precisao_m > (0)::numeric)))),
    CONSTRAINT descarga_carga_km_check CHECK ((km >= (0)::numeric)),
    CONSTRAINT descarga_carga_km_justificado CHECK (((NOT km_fora_trecho) OR (length(btrim(COALESCE(justificativa_km, ''::text))) > 0) OR (COALESCE(conferencia_motivos, '{}'::text[]) @> ARRAY['justificativa_ausente'::text]))),
    CONSTRAINT descarga_carga_localizacao_check CHECK ((localizacao = ANY (ARRAY['conforme'::text, 'fora'::text, 'sem_gps'::text, 'sem_malha'::text]))),
    CONSTRAINT descarga_carga_motivos_ck CHECK (((conferencia_motivos IS NULL) OR ((cardinality(conferencia_motivos) > 0) AND (conferencia_motivos <@ ARRAY['carga_retida'::text, 'carga_cancelada'::text, 'ja_descarregada'::text, 'termometro_invalido'::text, 'hora_futura'::text, 'justificativa_ausente'::text, 'aplicacao_invalida'::text, 'carga_nao_encontrada'::text, 'periodo_fechado'::text])))),
    CONSTRAINT descarga_carga_obra_justificada CHECK (((NOT outra_obra) OR (length(btrim(COALESCE(justificativa_obra, ''::text))) > 0) OR (COALESCE(conferencia_motivos, '{}'::text[]) @> ARRAY['justificativa_ausente'::text]))),
    CONSTRAINT descarga_carga_origem_check CHECK ((origem = ANY (ARRAY['online'::text, 'offline'::text]))),
    CONSTRAINT descarga_carga_recusa_ck CHECK (((status = 'recusada_pista'::text) OR ((recusa_destino IS NULL) AND (recusa_encerrada_em IS NULL)) OR ((status = 'cancelada'::text) AND (recusa_encerrada_em IS NULL)))),
    CONSTRAINT descarga_carga_recusa_destino_check CHECK ((recusa_destino = 'retorno_usina'::text)),
    CONSTRAINT descarga_carga_rodovia_check CHECK (((length(btrim(rodovia)) >= 1) AND (length(btrim(rodovia)) <= 40))),
    CONSTRAINT descarga_carga_status_check CHECK ((status = ANY (ARRAY['registrada'::text, 'recusada_pista'::text, 'cancelada'::text]))),
    CONSTRAINT descarga_carga_temperatura_c_check CHECK (((temperatura_c > (0)::numeric) AND (temperatura_c < (300)::numeric)))
);




--
-- Name: empreiteira; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.empreiteira (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    tenant_id uuid NOT NULL,
    nome text NOT NULL,
    cnpj text,
    contato_nome text,
    contato_email text,
    contato_tel text,
    criado_por uuid,
    criado_em timestamp with time zone DEFAULT now() NOT NULL,
    atualizado_em timestamp with time zone DEFAULT now() NOT NULL,
    excluido_em timestamp with time zone,
    razao_social text,
    nome_fantasia text,
    situacao_cadastral text,
    cnae_descricao text,
    municipio text,
    uf text,
    cep text,
    dados_brasilapi jsonb,
    dados_brasilapi_em timestamp with time zone
);


--
-- Name: TABLE empreiteira; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON TABLE public.empreiteira IS 'Catálogo de empreiteiras por tenant. Diferente de fornecedor (emite NF-e de ligante): empreiteira executa a obra. Relaciona-se N:N com obra via obra_empreiteira.';






--
-- Name: ensaio; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.ensaio (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    tenant_id uuid NOT NULL,
    familia text NOT NULL,
    etapa text NOT NULL,
    ref_tipo text NOT NULL,
    ref_id uuid,
    ref_label text,
    tipo text NOT NULL,
    norma text,
    resultado jsonb NOT NULL,
    parecer text,
    responsavel text,
    laboratorio text,
    data timestamp with time zone DEFAULT now() NOT NULL,
    criado_por uuid,
    criado_em timestamp with time zone DEFAULT now() NOT NULL,
    atualizado_em timestamp with time zone DEFAULT now() NOT NULL,
    obra_id uuid NOT NULL,
    laboratorio_id uuid,
    CONSTRAINT ensaio_etapa_check CHECK ((etapa = ANY (ARRAY['usinagem'::text, 'aplicacao'::text, 'laboratorio'::text]))),
    CONSTRAINT ensaio_familia_check CHECK ((familia = ANY (ARRAY['solos_agregados'::text, 'misturas_asfalticas'::text, 'ligantes'::text, 'concreto_portland'::text, 'geral'::text]))),
    CONSTRAINT ensaio_parecer_check CHECK ((parecer = ANY (ARRAY['aprovado'::text, 'reprovado'::text, 'em_curso'::text, 'repetir'::text]))),
    CONSTRAINT ensaio_ref_tipo_check CHECK ((ref_tipo = ANY (ARRAY['lote'::text, 'rodovia_km'::text, 'projeto_dosagem'::text, 'ficha'::text, 'estudo_solo'::text, 'estudo_concreto'::text, 'ponto_coleta'::text, 'amostra'::text, 'sondagem_camada'::text])))
);




--
-- Name: ensaio_campo; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.ensaio_campo (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    tenant_id uuid NOT NULL,
    obra_id uuid NOT NULL,
    trecho_id uuid NOT NULL,
    aplicacao_id uuid,
    tipo_ensaio text NOT NULL,
    data_ensaio date NOT NULL,
    responsavel text,
    laboratorio text,
    observacao text,
    anexo_laudo text,
    criado_por uuid,
    criado_em timestamp with time zone DEFAULT now() NOT NULL,
    atualizado_em timestamp with time zone DEFAULT now() NOT NULL,
    excluido_em timestamp with time zone,
    CONSTRAINT ensaio_campo_tipo_ensaio_check CHECK ((tipo_ensaio = ANY (ARRAY['densidade_in_situ'::text, 'extracao_teor'::text, 'deflexao_benkelman_fwd'::text, 'granulometria'::text])))
);




--
-- Name: COLUMN ensaio_campo.aplicacao_id; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.ensaio_campo.aplicacao_id IS 'Aplicação CBUQ vinculada (opcional). Habilita rastreabilidade trecho→aplicação→lote para futura integração FP-por-contrato. NULL = ensaio avulso (controle independente).';




--
-- Name: ensaio_equipamento; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.ensaio_equipamento (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    tenant_id uuid NOT NULL,
    ensaio_id uuid NOT NULL,
    equipamento_id uuid NOT NULL,
    criado_em timestamp with time zone DEFAULT now() NOT NULL
);




--
-- Name: equipamento; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.equipamento (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    tenant_id uuid NOT NULL,
    codigo text NOT NULL,
    descricao text NOT NULL,
    marca text,
    numero_certificado text,
    data_calibracao date,
    data_validade date,
    ativo boolean DEFAULT true NOT NULL,
    observacao text,
    criado_por uuid,
    criado_em timestamp with time zone DEFAULT now() NOT NULL,
    atualizado_em timestamp with time zone DEFAULT now() NOT NULL,
    excluido_em timestamp with time zone,
    tipo text,
    CONSTRAINT equipamento_tipo_check CHECK (((tipo IS NULL) OR (tipo = 'termometro'::text)))
);




--
-- Name: COLUMN equipamento.data_validade; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.equipamento.data_validade IS 'Data de validade do certificado de calibração (informada pelo usuário). Status (válido/a_vencer/vencido) é CALCULADO em código a partir desta data — não persistido (evita 2 fontes de verdade).';




--
-- Name: equipamento_codigo_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.equipamento_codigo_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: equipamento_tipo_ensaio; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.equipamento_tipo_ensaio (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    tenant_id uuid NOT NULL,
    equipamento_id uuid NOT NULL,
    tipo_ensaio text NOT NULL,
    criado_em timestamp with time zone DEFAULT now() NOT NULL
);




--
-- Name: estudo_concreto; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.estudo_concreto (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    tenant_id uuid NOT NULL,
    project_id uuid NOT NULL,
    numero text NOT NULL,
    tipo_concreto text,
    fck_alvo_mpa numeric(6,2),
    fctm_alvo_mpa numeric(6,2),
    consumo_cimento_alvo_kgm3 numeric(8,2),
    abatimento_alvo_mm numeric(6,2),
    relacao_agua_cimento_alvo numeric(4,3),
    ativo boolean DEFAULT true NOT NULL,
    observacao text,
    criado_por uuid,
    criado_em timestamp with time zone DEFAULT now() NOT NULL,
    atualizado_em timestamp with time zone DEFAULT now() NOT NULL
);




--
-- Name: estudo_solo; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.estudo_solo (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    tenant_id uuid NOT NULL,
    project_id uuid NOT NULL,
    numero text NOT NULL,
    tipo_fonte public.estudo_solo_tipo_fonte NOT NULL,
    nome_fonte text NOT NULL,
    material_tipo text,
    isc_alvo numeric(6,2),
    teor_umidade_otima_alvo numeric(6,3),
    densidade_maxima_seca_alvo numeric(6,3),
    expansao_max_alvo numeric(6,3),
    ativo boolean DEFAULT true NOT NULL,
    observacao text,
    criado_por uuid,
    criado_em timestamp with time zone DEFAULT now() NOT NULL,
    atualizado_em timestamp with time zone DEFAULT now() NOT NULL,
    jazida_id uuid
);






--
-- Name: etapa_obra; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.etapa_obra (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    tenant_id uuid NOT NULL,
    obra_id uuid NOT NULL,
    nome text NOT NULL,
    ordem integer DEFAULT 0 NOT NULL,
    ativo boolean DEFAULT true NOT NULL,
    criado_por uuid,
    criado_em timestamp with time zone DEFAULT now() NOT NULL,
    atualizado_em timestamp with time zone DEFAULT now() NOT NULL
);




--
-- Name: fe_habilitada; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.fe_habilitada (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    tenant_id uuid NOT NULL,
    obra_id uuid,
    fe_code text NOT NULL,
    habilitada boolean NOT NULL,
    criado_por uuid,
    criado_em timestamp with time zone DEFAULT now() NOT NULL,
    atualizado_em timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT fe_habilitada_fe_code_check CHECK ((fe_code ~ '^FE[0-9]{2}$'::text))
);




--
-- Name: COLUMN fe_habilitada.fe_code; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.fe_habilitada.fe_code IS 'Mesmo formato de ficha_en_saio.fe_code (^FE[0-9]{2}$) — sem FK pra tabela de catálogo porque o catálogo é code-as-config (FICHA_CATALOG).';


--
-- Name: ficha_codigo_exibicao_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.ficha_codigo_exibicao_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: ficha_en_saio; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.ficha_en_saio (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    tenant_id uuid NOT NULL,
    unique_id text,
    fe_code text NOT NULL,
    familia text NOT NULL,
    variante text,
    unidade text NOT NULL,
    obra text NOT NULL,
    rodovia text,
    pista text,
    registro_num text,
    estaca_km text NOT NULL,
    faixa text,
    posicao text,
    hora_ensaio time without time zone,
    contrato text NOT NULL,
    data_coleta date NOT NULL,
    data_ensaio date NOT NULL,
    atributos jsonb DEFAULT '{}'::jsonb NOT NULL,
    resultado_bruto jsonb DEFAULT '{}'::jsonb NOT NULL,
    resultado_calc jsonb,
    status text DEFAULT 'rascunho'::text NOT NULL,
    parecer text,
    inconsistencias jsonb,
    versao integer DEFAULT 1 NOT NULL,
    coletado_por text,
    ensaiado_por uuid,
    validado_por uuid,
    validado_em timestamp with time zone,
    motivo_reprovacao text,
    ensaio_id uuid,
    projeto_dosagem_id uuid,
    lote_usinagem_id uuid,
    criado_por uuid,
    criado_em timestamp with time zone DEFAULT now() NOT NULL,
    atualizado_por uuid,
    atualizado_em timestamp with time zone DEFAULT now() NOT NULL,
    obra_id uuid NOT NULL,
    excluido_em timestamp with time zone,
    etapa_obra_id uuid,
    comentario_etapa text,
    nfe_id uuid,
    codigo_exibicao text,
    limites_aplicados jsonb,
    CONSTRAINT ficha_en_saio_familia_check CHECK ((familia = ANY (ARRAY['solos_agregados'::text, 'ligantes'::text, 'misturas_asfalticas'::text, 'concreto_portland'::text]))),
    CONSTRAINT ficha_en_saio_fe_code_check CHECK ((fe_code ~ '^FE[0-9]{2}$'::text)),
    CONSTRAINT ficha_en_saio_parecer_check CHECK ((parecer = ANY (ARRAY['aprovado'::text, 'reprovado'::text, 'repetir'::text, 'em_analise'::text]))),
    CONSTRAINT ficha_en_saio_status_check CHECK ((status = ANY (ARRAY['rascunho'::text, 'em_coleta'::text, 'em_ensaio'::text, 'validado'::text, 'repetido'::text, 'descartado'::text, 'reprovado'::text])))
);














--
-- Name: ficha_en_saio_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.ficha_en_saio_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: ficha_en_saio_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.ficha_en_saio_seq OWNED BY public.ficha_en_saio.id;


--
-- Name: ficha_en_saio_versao; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.ficha_en_saio_versao (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    tenant_id uuid NOT NULL,
    ficha_id uuid NOT NULL,
    versao integer NOT NULL,
    atributos jsonb NOT NULL,
    resultado_bruto jsonb NOT NULL,
    resultado_calc jsonb,
    alterado_por uuid,
    alterado_em timestamp with time zone DEFAULT now() NOT NULL,
    motivo text
);


--
-- Name: ficha_equipamento; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.ficha_equipamento (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    tenant_id uuid NOT NULL,
    ficha_id uuid NOT NULL,
    equipamento_id uuid NOT NULL,
    criado_em timestamp with time zone DEFAULT now() NOT NULL
);




--
-- Name: fornecedor; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.fornecedor (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    tenant_id uuid NOT NULL,
    nome text NOT NULL,
    cnpj text,
    ativo boolean DEFAULT true NOT NULL,
    criado_em timestamp with time zone DEFAULT now() NOT NULL,
    atualizado_em timestamp with time zone DEFAULT now() NOT NULL,
    razao_social text,
    nome_fantasia text,
    situacao_cadastral text,
    cnae_descricao text,
    municipio text,
    uf text,
    cep text,
    dados_brasilapi jsonb,
    dados_brasilapi_em timestamp with time zone
);






--
-- Name: foto_original_purga; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.foto_original_purga (
    chave text NOT NULL,
    criado_em timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT foto_original_purga_chave_ck CHECK ((chave ~ '^[0-9a-f-]{36}/saida/[0-9a-f-]{36}/caminhao-original-[0-9]+\.(jpg|png|webp)$'::text))
);




--
-- Name: fresagem_registro; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.fresagem_registro (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    tenant_id uuid NOT NULL,
    obra_id uuid NOT NULL,
    trecho_id uuid NOT NULL,
    empreiteira_id uuid NOT NULL,
    equipamento_id uuid NOT NULL,
    patio_id uuid,
    data date NOT NULL,
    volume_m3 numeric(14,3) NOT NULL,
    largura_m numeric(6,2) NOT NULL,
    placa_caminhao text NOT NULL,
    observacao text,
    capturado_lat numeric(10,6),
    capturado_lng numeric(10,6),
    criado_por uuid,
    criado_em timestamp with time zone DEFAULT now() NOT NULL,
    atualizado_em timestamp with time zone DEFAULT now() NOT NULL,
    excluido_em timestamp with time zone,
    usina_id uuid,
    hora time without time zone,
    CONSTRAINT fresagem_destino_check CHECK ((((patio_id IS NOT NULL) AND (usina_id IS NULL)) OR ((patio_id IS NULL) AND (usina_id IS NOT NULL)))),
    CONSTRAINT fresagem_registro_largura_m_check CHECK ((largura_m > (0)::numeric)),
    CONSTRAINT fresagem_registro_volume_m3_check CHECK ((volume_m3 > (0)::numeric))
);




--
-- Name: COLUMN fresagem_registro.trecho_id; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.fresagem_registro.trecho_id IS 'Local de origem da fresagem (km/intervalo+coordenada). ON DELETE RESTRICT — trecho é o registro de localização, não descartável com histórico vivo.';


--
-- Name: COLUMN fresagem_registro.placa_caminhao; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.fresagem_registro.placa_caminhao IS 'Placa do caminhão de transporte. Formato (antigo/Mercosul) validado no zod (lib/fresagem/schema.ts), não no banco.';


--
-- Name: COLUMN fresagem_registro.usina_id; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.fresagem_registro.usina_id IS 'Destino direto na usina (sem pátio intermediário) — mutuamente exclusivo com patio_id.';




--
-- Name: gate_regra; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.gate_regra (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    tenant_id uuid NOT NULL,
    obra_id uuid,
    gate_code text NOT NULL,
    exige_gestor boolean NOT NULL,
    exige_justificativa boolean NOT NULL,
    criado_por uuid,
    criado_em timestamp with time zone DEFAULT now() NOT NULL,
    atualizado_em timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT gate_regra_gate_code_check CHECK ((gate_code = ANY (ARRAY['validar_ficha'::text, 'bloquear_lote'::text, 'fechar_periodo'::text, 'aprovar_dosagem'::text])))
);




--
-- Name: COLUMN gate_regra.gate_code; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.gate_regra.gate_code IS 'validar_ficha | bloquear_lote | fechar_periodo | aprovar_dosagem';


--
-- Name: jazida; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.jazida (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    tenant_id uuid NOT NULL,
    codigo text NOT NULL,
    nome_curto text NOT NULL,
    variacoes text,
    tipo text NOT NULL,
    municipio text,
    uf character(2),
    rodovia text,
    km_ref numeric(8,2),
    sentido character(1),
    latitude numeric(10,6),
    longitude numeric(10,6),
    geom public.geometry(Point,4326),
    confianca_localizacao text DEFAULT 'sem'::text NOT NULL,
    fonte_coordenada text,
    proprietario_id uuid,
    licenca_ambiental_numero text,
    licenca_ambiental_validade date,
    volume_aproveitavel_m3 numeric(14,3),
    distancia_referencia_km numeric(8,2),
    uso_previsto text,
    ativo boolean DEFAULT true NOT NULL,
    capturado_lat numeric(10,6),
    capturado_lng numeric(10,6),
    criado_por uuid,
    criado_em timestamp with time zone DEFAULT now() NOT NULL,
    atualizado_em timestamp with time zone DEFAULT now() NOT NULL,
    excluido_em timestamp with time zone,
    CONSTRAINT jazida_confianca_localizacao_check CHECK ((confianca_localizacao = ANY (ARRAY['alta'::text, 'media'::text, 'baixa'::text, 'sem'::text]))),
    CONSTRAINT jazida_distancia_referencia_km_check CHECK (((distancia_referencia_km IS NULL) OR (distancia_referencia_km >= (0)::numeric))),
    CONSTRAINT jazida_latitude_check CHECK (((latitude >= ('-90'::integer)::numeric) AND (latitude <= (90)::numeric))),
    CONSTRAINT jazida_longitude_check CHECK (((longitude >= ('-180'::integer)::numeric) AND (longitude <= (180)::numeric))),
    CONSTRAINT jazida_sentido_check CHECK ((sentido = ANY (ARRAY['N'::bpchar, 'S'::bpchar, 'L'::bpchar, 'O'::bpchar]))),
    CONSTRAINT jazida_tipo_check CHECK ((tipo = ANY (ARRAY['jazida'::text, 'pedreira'::text, 'emprestimo'::text]))),
    CONSTRAINT jazida_volume_aproveitavel_m3_check CHECK (((volume_aproveitavel_m3 IS NULL) OR (volume_aproveitavel_m3 >= (0)::numeric)))
);










--
-- Name: jazida_analise; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.jazida_analise (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    tenant_id uuid NOT NULL,
    jazida_id uuid NOT NULL,
    revisao integer NOT NULL,
    ativa boolean DEFAULT true NOT NULL,
    nota numeric(2,1),
    nota_detalhe jsonb,
    conclusao_viabilidade text NOT NULL,
    status_tecnico text,
    confianca text,
    uso_indicado text,
    acao_recomendada text,
    ins_ref text,
    sugestao_automatica jsonb,
    parecer text,
    validado_por uuid,
    validado_em timestamp with time zone,
    criado_por uuid,
    criado_em timestamp with time zone DEFAULT now() NOT NULL,
    atualizado_em timestamp with time zone DEFAULT now() NOT NULL,
    excluido_em timestamp with time zone,
    CONSTRAINT jazida_analise_acao_recomendada_check CHECK ((acao_recomendada = ANY (ARRAY['liberar_estudo_pavimento'::text, 'complementar_ensaios'::text, 'complementar_topografia'::text, 'revisar_documentacao'::text, 'depurar_revisoes'::text, 'avaliar_restricao_ambiental'::text, 'avaliar_acesso_logistica'::text, 'estudar_mistura_tratamento'::text, 'solicitar_ocr_conversao'::text, 'descartar_pavimento'::text]))),
    CONSTRAINT jazida_analise_conclusao_viabilidade_check CHECK ((conclusao_viabilidade = ANY (ARRAY['viavel'::text, 'viavel_com_restricoes'::text, 'inviavel'::text, 'inconclusiva'::text]))),
    CONSTRAINT jazida_analise_confianca_check CHECK ((confianca = ANY (ARRAY['alta'::text, 'media'::text, 'baixa'::text]))),
    CONSTRAINT jazida_analise_nota_check CHECK (((nota >= (0)::numeric) AND (nota <= (5)::numeric))),
    CONSTRAINT jazida_analise_revisao_check CHECK ((revisao >= 1)),
    CONSTRAINT jazida_analise_status_tecnico_check CHECK ((status_tecnico = ANY (ARRAY['apta_para_pavimento'::text, 'apta_com_condicionantes'::text, 'nao_apta_para_pavimento'::text, 'inconclusiva_para_pavimento'::text]))),
    CONSTRAINT jazida_analise_uso_indicado_check CHECK ((uso_indicado = ANY (ARRAY['subleito'::text, 'reforco'::text, 'sub_base'::text, 'base'::text, 'estabilizada'::text, 'mistura'::text, 'uso_nao_estrutural'::text, 'sem_indicacao'::text])))
);
















--
-- Name: jazida_etapa; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.jazida_etapa (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    tenant_id uuid NOT NULL,
    jazida_id uuid NOT NULL,
    etapa text NOT NULL,
    revisao integer DEFAULT 1 NOT NULL,
    ativa boolean DEFAULT true NOT NULL,
    status text DEFAULT 'em_andamento'::text NOT NULL,
    data_inicio date,
    data_conclusao date,
    responsavel uuid,
    origem_dado text DEFAULT 'campo'::text NOT NULL,
    liberado_por uuid,
    liberada_em timestamp with time zone,
    observacao text,
    criado_por uuid,
    criado_em timestamp with time zone DEFAULT now() NOT NULL,
    atualizado_em timestamp with time zone DEFAULT now() NOT NULL,
    excluido_em timestamp with time zone,
    CONSTRAINT jazida_etapa_etapa_check CHECK ((etapa = ANY (ARRAY['etapa_1'::text, 'etapa_2'::text, 'etapa_3'::text, 'etapa_4'::text]))),
    CONSTRAINT jazida_etapa_origem_dado_check CHECK ((origem_dado = ANY (ARRAY['campo'::text, 'importacao'::text]))),
    CONSTRAINT jazida_etapa_revisao_check CHECK ((revisao >= 1)),
    CONSTRAINT jazida_etapa_status_check CHECK ((status = ANY (ARRAY['em_andamento'::text, 'concluida'::text])))
);








--
-- Name: jazida_evidencia; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.jazida_evidencia (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    tenant_id uuid NOT NULL,
    jazida_id uuid NOT NULL,
    item_key text NOT NULL,
    status text DEFAULT 'nao_avaliado'::text NOT NULL,
    origem_status text DEFAULT 'campo'::text NOT NULL,
    rastreabilidade text,
    observacao text,
    criado_por uuid,
    criado_em timestamp with time zone DEFAULT now() NOT NULL,
    atualizado_em timestamp with time zone DEFAULT now() NOT NULL,
    excluido_em timestamp with time zone,
    CONSTRAINT jazida_evidencia_origem_status_check CHECK ((origem_status = ANY (ARRAY['campo'::text, 'importacao'::text, 'automatico'::text]))),
    CONSTRAINT jazida_evidencia_status_check CHECK ((status = ANY (ARRAY['ok'::text, 'parcial'::text, 'ausente'::text, 'conflitante'::text, 'nao_aplicavel'::text, 'nao_avaliado'::text])))
);








--
-- Name: COLUMN jazida_evidencia.rastreabilidade; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.jazida_evidencia.rastreabilidade IS 'Cadeia "[Arquivo] > [página/aba] > [campo/linha] > [dado]" — requisito de rastreabilidade da REVISAO (julgar o que o documento afirma, não o que deveria conter).';


--
-- Name: jazida_malha; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.jazida_malha (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    tenant_id uuid NOT NULL,
    jazida_id uuid NOT NULL,
    raio_m numeric(6,2) DEFAULT 30 NOT NULL,
    observacao text,
    criado_por uuid,
    criado_em timestamp with time zone DEFAULT now() NOT NULL,
    atualizado_em timestamp with time zone DEFAULT now() NOT NULL,
    excluido_em timestamp with time zone
);




--
-- Name: jazida_nc; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.jazida_nc (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    tenant_id uuid NOT NULL,
    jazida_id uuid NOT NULL,
    severidade text NOT NULL,
    item_key text,
    descricao text NOT NULL,
    status text DEFAULT 'aberta'::text NOT NULL,
    justificativa text,
    rastreabilidade text,
    criado_por uuid,
    criado_em timestamp with time zone DEFAULT now() NOT NULL,
    atualizado_em timestamp with time zone DEFAULT now() NOT NULL,
    excluido_em timestamp with time zone,
    CONSTRAINT jazida_nc_severidade_check CHECK ((severidade = ANY (ARRAY['critica'::text, 'maior'::text, 'menor'::text, 'informativa'::text]))),
    CONSTRAINT jazida_nc_status_check CHECK ((status = ANY (ARRAY['aberta'::text, 'justificada'::text, 'resolvida'::text])))
);






--
-- Name: COLUMN jazida_nc.status; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.jazida_nc.status IS 'aberta = pendente; justificada = aceita tecnicamente com justificativa (não bloqueia, mas consta); resolvida = divergência corrigida/eliminada.';


--
-- Name: laboratorio; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.laboratorio (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    tenant_id uuid NOT NULL,
    nome text NOT NULL,
    cnpj text,
    tipo_dono public.laboratorio_tipo_dono DEFAULT 'concessionaria'::public.laboratorio_tipo_dono NOT NULL,
    empreiteira_id uuid,
    endereco text,
    municipio text,
    uf text,
    contato_nome text,
    contato_email text,
    contato_tel text,
    ativo boolean DEFAULT true NOT NULL,
    criado_por uuid,
    criado_em timestamp with time zone DEFAULT now() NOT NULL,
    atualizado_em timestamp with time zone DEFAULT now() NOT NULL,
    excluido_em timestamp with time zone,
    latitude numeric(9,6),
    longitude numeric(9,6),
    CONSTRAINT laboratorio_latitude_check CHECK (((latitude >= ('-90'::integer)::numeric) AND (latitude <= (90)::numeric))),
    CONSTRAINT laboratorio_longitude_check CHECK (((longitude >= ('-180'::integer)::numeric) AND (longitude <= (180)::numeric)))
);








--
-- Name: laboratorio_tipo_ensaio; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.laboratorio_tipo_ensaio (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    tenant_id uuid NOT NULL,
    laboratorio_id uuid NOT NULL,
    tipo_ensaio text NOT NULL,
    criado_em timestamp with time zone DEFAULT now() NOT NULL
);




--
-- Name: levantamento_rap; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.levantamento_rap (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    tenant_id uuid NOT NULL,
    pilha_id uuid NOT NULL,
    data date NOT NULL,
    volume_m3 numeric(14,3) NOT NULL,
    densidade numeric(6,3),
    contaminacao text,
    observacao text,
    criado_por uuid,
    criado_em timestamp with time zone DEFAULT now() NOT NULL,
    obra_id uuid NOT NULL,
    forma_levantamento text,
    CONSTRAINT levantamento_rap_contaminacao_check CHECK ((contaminacao = ANY (ARRAY['limpo'::text, 'organica'::text, 'inorganica'::text]))),
    CONSTRAINT levantamento_rap_forma_levantamento_check CHECK ((forma_levantamento = ANY (ARRAY['estimado'::text, 'topografia'::text, 'aerolevantamento_foto'::text, 'aerolevantamento_laser'::text, 'laser_mao'::text]))),
    CONSTRAINT levantamento_rap_volume_m3_check CHECK ((volume_m3 >= (0)::numeric))
);






--
-- Name: ligante; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.ligante (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    codigo text NOT NULL,
    nome text NOT NULL,
    ativo boolean DEFAULT true NOT NULL,
    criado_em timestamp with time zone DEFAULT now() NOT NULL,
    categoria text NOT NULL,
    nome_anp_oficial text,
    descricao_padrao text,
    norma_referencia text,
    url_referencia text,
    CONSTRAINT ligante_categoria_check CHECK ((categoria = ANY (ARRAY['cap_convencional'::text, 'cap_modificado_polimero'::text, 'cap_modificado_borracha'::text, 'asfalto_diluido'::text, 'emulsao_convencional'::text, 'emulsao_modificada'::text])))
);


--
-- Name: COLUMN ligante.codigo; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.ligante.codigo IS 'Código estável (convenção ANP, ex.: CAP-50-70) — não é o nome de exibição.';


--
-- Name: COLUMN ligante.nome; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.ligante.nome IS 'Nome canônico de exibição — só platform_admin edita (evita grafia divergente em filtros/estoque).';


--
-- Name: COLUMN ligante.nome_anp_oficial; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.ligante.nome_anp_oficial IS 'String literal do produto na série de preços oficiais da ANP (quando existe série).';


--
-- Name: ligante_ajuste_estoque; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.ligante_ajuste_estoque (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    tenant_id uuid NOT NULL,
    obra_id uuid NOT NULL,
    usina_id uuid NOT NULL,
    ligante_id uuid NOT NULL,
    quantidade_t numeric(14,3) NOT NULL,
    motivo text NOT NULL,
    criado_por uuid,
    criado_em timestamp with time zone DEFAULT now() NOT NULL,
    tanque_id uuid,
    CONSTRAINT ligante_ajuste_estoque_quantidade_t_check CHECK ((quantidade_t <> (0)::numeric))
);






--
-- Name: limite_aceite; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.limite_aceite (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    tenant_id uuid NOT NULL,
    obra_id uuid,
    tipo text NOT NULL,
    valores jsonb NOT NULL,
    contrato_ref text,
    criado_por uuid,
    criado_em timestamp with time zone DEFAULT now() NOT NULL,
    atualizado_em timestamp with time zone DEFAULT now() NOT NULL,
    justificativa text NOT NULL,
    CONSTRAINT limite_aceite_justificativa_check CHECK ((length(btrim(justificativa)) > 0)),
    CONSTRAINT limite_aceite_tipo_check CHECK ((tipo = ANY (ARRAY['meta_gc'::text, 'tolerancia_teor'::text, 'faixa_temperatura'::text, 'tolerancia_espessura'::text, 'volumetria_vv'::text, 'volumetria_rbv'::text, 'volumetria_vam'::text, 'tolerancia_teor_contrato'::text, 'grau_compactacao'::text, 'temperatura_mistura'::text, 'dui_rrt'::text, 'isc_expansao'::text, 'rt_minima'::text, 'umidade_mistura'::text, 'filer_betume'::text, 'marshall_cp'::text, 'tolerancia_densidade'::text, 'iri'::text, 'faixa_trabalho'::text, 'gc_solo'::text, 'umidade_compactacao'::text, 'cap_50_70'::text, 'cap_polimero_60_85'::text, 'asfalto_borracha'::text, 'cap_30_45'::text, 'vv_campo'::text, 'umidade_agregado'::text, 'equivalente_areia'::text, 'textura_pista'::text, 'indice_forma'::text])))
);








--
-- Name: limite_campo_regra; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.limite_campo_regra (
    tipo text NOT NULL,
    campo text NOT NULL,
    direcao text NOT NULL,
    normativo numeric NOT NULL,
    CONSTRAINT limite_campo_regra_direcao_check CHECK ((direcao = ANY (ARRAY['min'::text, 'max'::text])))
);




--
-- Name: limite_tentativa; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.limite_tentativa (
    chave text NOT NULL,
    contagem integer NOT NULL,
    janela_ate timestamp with time zone NOT NULL
);


--
-- Name: local_entrega; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.local_entrega (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    tenant_id uuid NOT NULL,
    nome text NOT NULL,
    ativo boolean DEFAULT true NOT NULL,
    criado_em timestamp with time zone DEFAULT now() NOT NULL,
    obra_id uuid NOT NULL
);


--
-- Name: lote_concessao; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.lote_concessao (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    tenant_id uuid NOT NULL,
    projeto_id uuid NOT NULL,
    codigo text NOT NULL,
    descricao text NOT NULL,
    criado_por uuid,
    criado_em timestamp with time zone DEFAULT now() NOT NULL,
    atualizado_em timestamp with time zone DEFAULT now() NOT NULL,
    excluido_em timestamp with time zone,
    CONSTRAINT lote_concessao_codigo_check CHECK ((codigo ~ '^[A-Za-z0-9]{4}$'::text)),
    CONSTRAINT lote_concessao_descricao_check CHECK ((length(btrim(descricao)) > 0))
);




--
-- Name: COLUMN lote_concessao.codigo; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.lote_concessao.codigo IS 'Codigo alfanumerico de 4 digitos, unico dentro da concessao.';


--
-- Name: lote_faixa; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.lote_faixa (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    tenant_id uuid NOT NULL,
    projeto_id uuid NOT NULL,
    lote_concessao_id uuid NOT NULL,
    rodovia text NOT NULL,
    km_inicial numeric(10,3) NOT NULL,
    km_final numeric(10,3) NOT NULL,
    criado_por uuid,
    criado_em timestamp with time zone DEFAULT now() NOT NULL,
    atualizado_em timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT lote_faixa_km_consistente CHECK ((km_final > km_inicial)),
    CONSTRAINT lote_faixa_km_inicial_check CHECK ((km_inicial >= (0)::numeric)),
    CONSTRAINT lote_faixa_rodovia_check CHECK ((length(btrim(rodovia)) > 0))
);




--
-- Name: lote_usinagem; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.lote_usinagem (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    tenant_id uuid NOT NULL,
    dosagem_id uuid NOT NULL,
    usina text,
    data_usinagem date NOT NULL,
    quantidade_usinada_t numeric(14,3) NOT NULL,
    teor_ligante_aferido numeric(6,3),
    teor_rap_aferido numeric(6,3),
    temperatura_mistura numeric(6,2),
    temperatura_ambiente numeric(6,2),
    placa_caminhao text,
    rodovia text,
    km text,
    ticket text NOT NULL,
    status public.lote_status DEFAULT 'rascunho'::public.lote_status NOT NULL,
    justificativa text,
    observacao text,
    criado_por uuid,
    criado_em timestamp with time zone DEFAULT now() NOT NULL,
    atualizado_em timestamp with time zone DEFAULT now() NOT NULL,
    nfe_id uuid,
    obra_id uuid,
    pilha_id uuid,
    fp_calculado numeric(4,3),
    fp_status text,
    fp_parametro_limitante text,
    fp_calculado_em timestamp with time zone,
    cenario_contratual text DEFAULT 'usinagem_aplicacao'::text NOT NULL,
    client_op_id uuid,
    client_updated_at timestamp with time zone,
    usina_id uuid,
    umidade_percent numeric(5,2),
    linha_usinagem text,
    codigo text,
    aberto_em timestamp with time zone,
    aberto_por uuid,
    fechado_em timestamp with time zone,
    fechado_por uuid,
    reaberto_em timestamp with time zone,
    reaberto_por uuid,
    justificativa_reabertura text,
    CONSTRAINT lote_usinagem_cenario_contratual_check CHECK ((cenario_contratual = ANY (ARRAY['usinagem_aplicacao'::text, 'so_usinagem'::text, 'so_aplicacao'::text]))),
    CONSTRAINT lote_usinagem_codigo_formato CHECK (((codigo IS NULL) OR (codigo ~ '^[A-Z0-9]{3,6}-[0-9]{8}-[0-9]{3}$'::text))),
    CONSTRAINT lote_usinagem_fp_status_check CHECK ((fp_status = ANY (ARRAY['aprovado'::text, 'aprovado_com_restricao'::text, 'reprovado'::text]))),
    CONSTRAINT lote_usinagem_novo_ck CHECK (((obra_id IS NOT NULL) OR ((usina_id IS NOT NULL) AND (codigo IS NOT NULL) AND (aberto_em IS NOT NULL)))),
    CONSTRAINT lote_usinagem_quantidade_usinada_t_check CHECK (((quantidade_usinada_t > (0)::numeric) OR ((obra_id IS NULL) AND (quantidade_usinada_t = (0)::numeric)))),
    CONSTRAINT lote_usinagem_umidade_percent_check CHECK (((umidade_percent >= (0)::numeric) AND (umidade_percent <= (100)::numeric)))
);




























--
-- Name: malha_cota; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.malha_cota (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    tenant_id uuid NOT NULL,
    projeto_id uuid NOT NULL,
    malha_marco_id uuid NOT NULL,
    cota_m numeric(8,3) NOT NULL,
    fonte text NOT NULL,
    fonte_ref text,
    criado_em timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT malha_cota_fonte_check CHECK ((fonte = ANY (ARRAY['mdt_anadem'::text, 'topografia_projeto'::text])))
);


--
-- Name: malha_marco; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.malha_marco (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    tenant_id uuid NOT NULL,
    projeto_id uuid NOT NULL,
    rodovia text NOT NULL,
    uf character(2) NOT NULL,
    km numeric(10,3) NOT NULL,
    rodovia_coincidente text,
    km_coincidente numeric(10,3),
    geom public.geometry(Point,4326) NOT NULL,
    atributos jsonb DEFAULT '{}'::jsonb NOT NULL,
    extras jsonb DEFAULT '{}'::jsonb NOT NULL,
    criado_por uuid,
    criado_em timestamp with time zone DEFAULT now() NOT NULL,
    atualizado_em timestamp with time zone DEFAULT now() NOT NULL,
    longitude double precision GENERATED ALWAYS AS (public.st_x(geom)) STORED,
    latitude double precision GENERATED ALWAYS AS (public.st_y(geom)) STORED,
    CONSTRAINT malha_marco_coincidente_completo CHECK ((num_nonnulls(rodovia_coincidente, km_coincidente) = ANY (ARRAY[0, 2]))),
    CONSTRAINT malha_marco_km_check CHECK ((km >= (0)::numeric)),
    CONSTRAINT malha_marco_km_coincidente_check CHECK ((km_coincidente >= (0)::numeric)),
    CONSTRAINT malha_marco_rodovia_check CHECK ((length(btrim(rodovia)) > 0)),
    CONSTRAINT malha_marco_uf_check CHECK ((uf ~ '^[A-Z]{2}$'::text))
);




--
-- Name: material_petreo_padrao; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.material_petreo_padrao (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    codigo text NOT NULL,
    nome text NOT NULL,
    categoria text NOT NULL,
    densidade_solta_t_m3 numeric(6,3),
    densidade_compactada_t_m3 numeric(6,3),
    densidade_real_t_m3 numeric(6,3),
    descricao_padrao text,
    norma_referencia text,
    url_referencia text,
    ativo boolean DEFAULT true NOT NULL,
    criado_em timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT material_petreo_padrao_categoria_check CHECK ((categoria = ANY (ARRAY['petreo'::text, 'solo_nobre'::text, 'reciclado_rap'::text])))
);


--
-- Name: COLUMN material_petreo_padrao.nome; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.material_petreo_padrao.nome IS 'Nome canônico de exibição — só platform_admin edita.';


--
-- Name: nota_fiscal; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.nota_fiscal (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    tenant_id uuid NOT NULL,
    ligante_id uuid NOT NULL,
    fornecedor_id uuid,
    local_entrega_id uuid,
    numero text NOT NULL,
    data_nf date NOT NULL,
    data_chegada date,
    valor_unitario numeric(14,2),
    quantidade_t numeric(14,3) NOT NULL,
    ensaios text,
    observacao text,
    criado_por uuid,
    criado_em timestamp with time zone DEFAULT now() NOT NULL,
    atualizado_em timestamp with time zone DEFAULT now() NOT NULL,
    status text DEFAULT 'rascunho'::text NOT NULL,
    obra_id uuid NOT NULL,
    usina_id uuid,
    tanque_id uuid,
    CONSTRAINT nota_fiscal_quantidade_t_check CHECK ((quantidade_t > (0)::numeric)),
    CONSTRAINT nota_fiscal_status_check CHECK ((status = ANY (ARRAY['rascunho'::text, 'valido'::text, 'pendente'::text, 'bloqueado'::text])))
);






--
-- Name: obra; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.obra (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    tenant_id uuid NOT NULL,
    projeto_id uuid NOT NULL,
    nome text NOT NULL,
    codigo text,
    status text DEFAULT 'ativo'::text NOT NULL,
    criado_por uuid,
    criado_em timestamp with time zone DEFAULT now() NOT NULL,
    atualizado_em timestamp with time zone DEFAULT now() NOT NULL,
    excluido_em timestamp with time zone,
    latitude numeric(10,6),
    longitude numeric(10,6),
    geom public.geometry(Point,4326),
    lote_concessao_id uuid,
    tipo_catalogo text,
    tipo_cliente_id uuid,
    ano_concessao smallint,
    origem_per jsonb,
    nome_automatico boolean DEFAULT false NOT NULL,
    nome_base text,
    th_principal text,
    trecho_homogeneo_id uuid,
    obra_origem_id uuid,
    obra_principal_id uuid,
    obra_principal_manual boolean DEFAULT false NOT NULL,
    lado_pista_nova text,
    localizacao_estado text,
    localizacao_estudo_data date,
    localizacao_estudo_ref text,
    localizacao_confirmada_por uuid,
    localizacao_confirmada_em timestamp with time zone,
    CONSTRAINT obra_ano_concessao_check CHECK (((ano_concessao >= 1) AND (ano_concessao <= 50))),
    CONSTRAINT obra_lado_pista_nova_check CHECK (((lado_pista_nova IS NULL) OR (lado_pista_nova = ANY (ARRAY['direito'::text, 'esquerdo'::text])))),
    CONSTRAINT obra_latitude_check CHECK (((latitude >= ('-90'::integer)::numeric) AND (latitude <= (90)::numeric))),
    CONSTRAINT obra_localizacao_confirmada_completa CHECK (((localizacao_estado IS DISTINCT FROM 'confirmada'::text) OR ((localizacao_estudo_data IS NOT NULL) AND ((length(btrim(localizacao_estudo_ref)) >= 2) AND (length(btrim(localizacao_estudo_ref)) <= 200)) AND (localizacao_confirmada_em IS NOT NULL)))),
    CONSTRAINT obra_localizacao_estado_check CHECK (((localizacao_estado IS NULL) OR (localizacao_estado = ANY (ARRAY['provisoria'::text, 'confirmada'::text])))),
    CONSTRAINT obra_localizacao_provisoria_vazia CHECK (((localizacao_estado = 'confirmada'::text) OR ((localizacao_estudo_data IS NULL) AND (localizacao_estudo_ref IS NULL) AND (localizacao_confirmada_por IS NULL) AND (localizacao_confirmada_em IS NULL)))),
    CONSTRAINT obra_localizacao_so_acesso CHECK (((localizacao_estado IS NOT NULL) = (NOT (tipo_catalogo IS DISTINCT FROM 'acessos'::text)))),
    CONSTRAINT obra_longitude_check CHECK (((longitude >= ('-180'::integer)::numeric) AND (longitude <= (180)::numeric))),
    CONSTRAINT obra_principal_nao_propria CHECK (((obra_principal_id IS NULL) OR (obra_principal_id <> id))),
    CONSTRAINT obra_principal_so_acesso CHECK (((obra_principal_id IS NULL) OR (tipo_catalogo = 'acessos'::text))),
    CONSTRAINT obra_status_check CHECK ((status = ANY (ARRAY['ativo'::text, 'pausado'::text, 'encerrado'::text]))),
    CONSTRAINT obra_tipo_unico CHECK ((num_nonnulls(tipo_catalogo, tipo_cliente_id) <= 1))
);


--
-- Name: TABLE obra; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON TABLE public.obra IS 'Obra = unidade de controle operacional dentro de uma concessão (projeto). Recebe lançamentos de NF-e, Lote, Ensaio, etc. Cada concessão pode ter N obras.';






--
-- Name: COLUMN obra.longitude; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.obra.longitude IS 'Ver comment de obra.latitude.';


--
-- Name: COLUMN obra.geom; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.obra.geom IS 'Point 4326 opcional — mesmo padrão de usina/trecho/patio_fresado/jazida. Não populado automaticamente (nenhuma dessas tabelas popula via trigger hoje); os componentes de mapa leem latitude/longitude direto, não geom.';




--
-- Name: COLUMN obra.tipo_catalogo; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.obra.tipo_catalogo IS 'Chave do catalogo fixo de tipos de obra (TS). Exclusivo com tipo_cliente_id.';














--
-- Name: COLUMN obra.obra_principal_id; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.obra.obra_principal_id IS 'Obra principal de um acesso (so tipo_catalogo = acessos). Automatica, salvo obra_principal_manual.';


--
-- Name: COLUMN obra.obra_principal_manual; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.obra.obra_principal_manual IS 'true = correcao do administrador; o recalculo automatico nao mexe.';














--
-- Name: obra_empreiteira; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.obra_empreiteira (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    tenant_id uuid NOT NULL,
    obra_id uuid NOT NULL,
    empreiteira_id uuid NOT NULL,
    contrato_numero text,
    data_inicio date,
    data_fim date,
    ativa boolean DEFAULT true NOT NULL,
    criado_por uuid,
    criado_em timestamp with time zone DEFAULT now() NOT NULL,
    atualizado_em timestamp with time zone DEFAULT now() NOT NULL,
    excluido_em timestamp with time zone
);


--
-- Name: TABLE obra_empreiteira; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON TABLE public.obra_empreiteira IS 'Relação N:N obra × empreiteira. Define quais empreiteiras podem lançar (NF/lote/ensaio) em cada obra. Ativa = vigente; inativa preserva histórico.';


--
-- Name: obra_faixa; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.obra_faixa (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    tenant_id uuid NOT NULL,
    projeto_id uuid NOT NULL,
    obra_id uuid NOT NULL,
    ordem smallint DEFAULT 1 NOT NULL,
    rodovia text NOT NULL,
    km_inicial numeric(10,3) NOT NULL,
    km_final numeric(10,3) NOT NULL,
    sentido text,
    geom_linha public.geometry(LineString,4326),
    criado_por uuid,
    criado_em timestamp with time zone DEFAULT now() NOT NULL,
    atualizado_em timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT obra_faixa_km_consistente CHECK ((km_final >= km_inicial)),
    CONSTRAINT obra_faixa_km_inicial_check CHECK ((km_inicial >= (0)::numeric)),
    CONSTRAINT obra_faixa_rodovia_check CHECK ((length(btrim(rodovia)) > 0))
);




--
-- Name: obra_laboratorio; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.obra_laboratorio (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    tenant_id uuid NOT NULL,
    obra_id uuid NOT NULL,
    laboratorio_id uuid NOT NULL,
    ativa boolean DEFAULT true NOT NULL,
    data_inicio date,
    data_fim date,
    criado_por uuid,
    criado_em timestamp with time zone DEFAULT now() NOT NULL,
    atualizado_em timestamp with time zone DEFAULT now() NOT NULL,
    excluido_em timestamp with time zone
);




--
-- Name: obra_nome_backup_t210; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.obra_nome_backup_t210 (
    obra_id uuid NOT NULL,
    projeto_id uuid NOT NULL,
    nome text NOT NULL,
    nome_base text,
    nome_automatico boolean NOT NULL,
    salvo_em timestamp with time zone DEFAULT now() NOT NULL
);




--
-- Name: obra_nome_backup_t211; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.obra_nome_backup_t211 (
    obra_id uuid NOT NULL,
    projeto_id uuid NOT NULL,
    nome text NOT NULL,
    nome_base text,
    nome_automatico boolean NOT NULL,
    salvo_em timestamp with time zone DEFAULT now() NOT NULL
);




--
-- Name: obra_nome_backup_t282; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.obra_nome_backup_t282 (
    obra_id uuid NOT NULL,
    projeto_id uuid NOT NULL,
    nome text NOT NULL,
    nome_base text,
    nome_automatico boolean NOT NULL,
    salvo_em timestamp with time zone DEFAULT now() NOT NULL
);




--
-- Name: pavimento_camada; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.pavimento_camada (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    tenant_id uuid NOT NULL,
    obra_id uuid NOT NULL,
    dimensionamento_id uuid NOT NULL,
    tipo_id uuid NOT NULL,
    espessura_cm numeric(6,2) NOT NULL,
    ordem integer NOT NULL,
    criado_em timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT pavimento_camada_espessura_cm_check CHECK ((espessura_cm > (0)::numeric))
);




--
-- Name: pavimento_camada_tipo; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.pavimento_camada_tipo (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    tenant_id uuid NOT NULL,
    grupo text NOT NULL,
    nome text NOT NULL,
    ordem integer DEFAULT 0 NOT NULL,
    ativo boolean DEFAULT true NOT NULL,
    criado_em timestamp with time zone DEFAULT now() NOT NULL,
    atualizado_em timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT pavimento_camada_tipo_grupo_check CHECK ((grupo = ANY (ARRAY['estrutura_pavimento'::text, 'revestimento'::text])))
);




--
-- Name: pavimento_dimensionamento; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.pavimento_dimensionamento (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    tenant_id uuid NOT NULL,
    obra_id uuid NOT NULL,
    trecho_id uuid NOT NULL,
    numero_n numeric(14,2) NOT NULL,
    numero_referencia text NOT NULL,
    projetista_nome text NOT NULL,
    observacao text,
    ativo boolean DEFAULT true NOT NULL,
    criado_por uuid,
    criado_em timestamp with time zone DEFAULT now() NOT NULL,
    atualizado_em timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT pavimento_dimensionamento_numero_n_check CHECK ((numero_n > (0)::numeric))
);




--
-- Name: COLUMN pavimento_dimensionamento.numero_n; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.pavimento_dimensionamento.numero_n IS 'Número N (tráfego solicitante) do projeto estrutural — informado, não calculado.';


--
-- Name: COLUMN pavimento_dimensionamento.numero_referencia; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.pavimento_dimensionamento.numero_referencia IS 'Número da prancha ou identificação do projeto de referência.';


--
-- Name: periodo_medicao; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.periodo_medicao (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    tenant_id uuid NOT NULL,
    obra_id uuid NOT NULL,
    empreiteira_id uuid NOT NULL,
    mes_referencia date NOT NULL,
    numero integer NOT NULL,
    status text DEFAULT 'aberto'::text NOT NULL,
    aberto_em timestamp with time zone DEFAULT now() NOT NULL,
    fechado_em timestamp with time zone,
    valor_acumulado numeric(16,2),
    criado_por uuid,
    criado_em timestamp with time zone DEFAULT now() NOT NULL,
    atualizado_em timestamp with time zone DEFAULT now() NOT NULL,
    excluido_em timestamp with time zone,
    client_op_id uuid,
    client_updated_at timestamp with time zone,
    justificativa_reabertura text,
    CONSTRAINT periodo_medicao_status_check CHECK ((status = ANY (ARRAY['aberto'::text, 'em_fechamento'::text, 'fechado'::text, 'cancelado'::text])))
);


--
-- Name: TABLE periodo_medicao; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON TABLE public.periodo_medicao IS 'Período de medição mensal por (obra, empreiteira). Base para fechamento contratual e faturamento. Período fechado é imutável (trigger).';




--
-- Name: COLUMN periodo_medicao.numero; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.periodo_medicao.numero IS 'Nº sequencial do período dentro do contrato obra×empreiteira. Calculado pela app ao criar (count + 1).';


--
-- Name: COLUMN periodo_medicao.valor_acumulado; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.periodo_medicao.valor_acumulado IS 'Soma financeira dos lançamentos no período, calculada pela app ao fechar. Stored para auditoria (não recalculado a cada SELECT).';








--
-- Name: plano_controle_tecnologico; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.plano_controle_tecnologico (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    tenant_id uuid NOT NULL,
    obra_id uuid,
    fe_code text NOT NULL,
    quantidade_fixa integer,
    frequencia_valor numeric(10,2),
    frequencia_unidade text,
    contrato_ref text,
    criado_por uuid,
    criado_em timestamp with time zone DEFAULT now() NOT NULL,
    atualizado_em timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT pct_frequencia_completa CHECK (((frequencia_valor IS NULL) = (frequencia_unidade IS NULL))),
    CONSTRAINT pct_regra_preenchida CHECK (((quantidade_fixa IS NOT NULL) OR ((frequencia_valor IS NOT NULL) AND (frequencia_unidade IS NOT NULL)))),
    CONSTRAINT plano_controle_tecnologico_frequencia_unidade_check CHECK ((frequencia_unidade = ANY (ARRAY['m2'::text, 'm3'::text, 't'::text, 'dia'::text]))),
    CONSTRAINT plano_controle_tecnologico_frequencia_valor_check CHECK ((frequencia_valor > (0)::numeric)),
    CONSTRAINT plano_controle_tecnologico_quantidade_fixa_check CHECK ((quantidade_fixa > 0))
);




--
-- Name: COLUMN plano_controle_tecnologico.quantidade_fixa; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.plano_controle_tecnologico.quantidade_fixa IS 'Regra tipo "32 exemplares por trecho" — quantidade absoluta, sem base de cálculo.';


--
-- Name: COLUMN plano_controle_tecnologico.frequencia_valor; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.plano_controle_tecnologico.frequencia_valor IS 'Regra tipo "1 a cada 5.000 m²" — usado com frequencia_unidade.';


--
-- Name: plano_qualidade_meta; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.plano_qualidade_meta (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    tenant_id uuid NOT NULL,
    fe_code text NOT NULL,
    mes date NOT NULL,
    meta_mensal integer NOT NULL,
    contrato_ref text,
    criado_por uuid,
    criado_em timestamp with time zone DEFAULT now() NOT NULL,
    obra_id uuid NOT NULL,
    CONSTRAINT plano_qualidade_meta_meta_mensal_check CHECK ((meta_mensal > 0))
);


--
-- Name: platform_admin; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.platform_admin (
    id uuid NOT NULL,
    criado_em timestamp with time zone DEFAULT now() NOT NULL,
    impersonando_tenant_id uuid,
    ultimo_tenant_id uuid
);








--
-- Name: platform_assuncao; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.platform_assuncao (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    master_id uuid NOT NULL,
    master_nome text NOT NULL,
    tenant_id uuid NOT NULL,
    motivo_tipo text NOT NULL,
    motivo_texto text,
    inicio timestamp with time zone DEFAULT now() NOT NULL,
    ultimo_acesso timestamp with time zone DEFAULT now() NOT NULL,
    fim timestamp with time zone,
    fim_tipo text,
    CONSTRAINT platform_assuncao_fim_par CHECK (((fim IS NULL) = (fim_tipo IS NULL))),
    CONSTRAINT platform_assuncao_fim_tipo_check CHECK ((fim_tipo = ANY (ARRAY['voltou'::text, 'trocou'::text, 'logout'::text]))),
    CONSTRAINT platform_assuncao_motivo_texto_check CHECK (((motivo_texto IS NULL) OR (char_length(motivo_texto) <= 200))),
    CONSTRAINT platform_assuncao_motivo_tipo_check CHECK ((motivo_tipo = ANY (ARRAY['suporte_cliente'::text, 'implantacao'::text, 'correcao_dado'::text, 'investigacao_erro'::text, 'outro'::text]))),
    CONSTRAINT platform_assuncao_outro_exige_texto CHECK (((motivo_tipo <> 'outro'::text) OR (char_length(btrim(COALESCE(motivo_texto, ''::text))) > 0)))
);




--
-- Name: ponto_coleta; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.ponto_coleta (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    tenant_id uuid NOT NULL,
    jazida_id uuid NOT NULL,
    codigo text NOT NULL,
    data_coleta date NOT NULL,
    etapa text,
    campanha text,
    tipo_ponto text,
    latitude numeric(10,6) NOT NULL,
    longitude numeric(10,6) NOT NULL,
    geom public.geometry(Point,4326) NOT NULL,
    profundidade_m numeric(6,2),
    nivel_agua_m numeric(6,2),
    observacao text,
    capturado_lat numeric(10,6),
    capturado_lng numeric(10,6),
    criado_por uuid,
    criado_em timestamp with time zone DEFAULT now() NOT NULL,
    atualizado_em timestamp with time zone DEFAULT now() NOT NULL,
    excluido_em timestamp with time zone,
    malha_id uuid,
    papel_malha text,
    CONSTRAINT ponto_coleta_etapa_check CHECK ((etapa = ANY (ARRAY['etapa_1'::text, 'etapa_2'::text, 'etapa_3'::text, 'etapa_4'::text]))),
    CONSTRAINT ponto_coleta_latitude_check CHECK (((latitude >= ('-90'::integer)::numeric) AND (latitude <= (90)::numeric))),
    CONSTRAINT ponto_coleta_longitude_check CHECK (((longitude >= ('-180'::integer)::numeric) AND (longitude <= (180)::numeric))),
    CONSTRAINT ponto_coleta_papel_malha_check CHECK ((papel_malha = ANY (ARRAY['centro'::text, 'N'::text, 'S'::text, 'E'::text, 'W'::text]))),
    CONSTRAINT ponto_coleta_profundidade_m_check CHECK (((profundidade_m IS NULL) OR (profundidade_m >= (0)::numeric)))
);




--
-- Name: COLUMN ponto_coleta.geom; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.ponto_coleta.geom IS 'Point(lng,lat) NOT NULL — derivado de latitude/longitude no insert (app).';




--
-- Name: ponto_coleta_camada; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.ponto_coleta_camada (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    tenant_id uuid NOT NULL,
    ponto_coleta_id uuid NOT NULL,
    ordem integer NOT NULL,
    cota_inicial_m numeric(6,2),
    cota_final_m numeric(6,2),
    espessura_m numeric(6,2),
    horizonte_aproveitavel boolean DEFAULT false NOT NULL,
    descricao text,
    criado_em timestamp with time zone DEFAULT now() NOT NULL,
    atualizado_em timestamp with time zone DEFAULT now() NOT NULL,
    excluido_em timestamp with time zone,
    CONSTRAINT ponto_coleta_camada_espessura_m_check CHECK (((espessura_m IS NULL) OR (espessura_m > (0)::numeric))),
    CONSTRAINT ponto_coleta_camada_ordem_check CHECK ((ordem >= 1))
);




--
-- Name: ponto_coleta_foto; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.ponto_coleta_foto (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    tenant_id uuid NOT NULL,
    ponto_coleta_id uuid NOT NULL,
    storage_key text NOT NULL,
    nome_arquivo text NOT NULL,
    mime text NOT NULL,
    tamanho_bytes bigint NOT NULL,
    criado_por uuid,
    criado_em timestamp with time zone DEFAULT now() NOT NULL
);




--
-- Name: producao_etapa; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.producao_etapa (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    tenant_id uuid NOT NULL,
    obra_id uuid NOT NULL,
    periodo_medicao_id uuid NOT NULL,
    trecho_id uuid NOT NULL,
    empreiteira_id uuid NOT NULL,
    etapa_servico text NOT NULL,
    etapa_outro_descricao text,
    quantidade numeric(14,3) NOT NULL,
    unidade text NOT NULL,
    valor_unitario numeric(14,2),
    criado_por uuid,
    criado_em timestamp with time zone DEFAULT now() NOT NULL,
    atualizado_em timestamp with time zone DEFAULT now() NOT NULL,
    excluido_em timestamp with time zone,
    CONSTRAINT pe_outro_descricao CHECK (((etapa_servico <> 'outro'::text) OR ((etapa_outro_descricao IS NOT NULL) AND (length(btrim(etapa_outro_descricao)) > 0)))),
    CONSTRAINT producao_etapa_etapa_servico_check CHECK ((etapa_servico = ANY (ARRAY['base_pavimentacao'::text, 'sub_base_pavimentacao'::text, 'regularizacao_subleito'::text, 'capa_asfaltica'::text, 'concreto_asfaltico'::text, 'corpo_aterro'::text, 'pavimento_fresado'::text, 'outro'::text]))),
    CONSTRAINT producao_etapa_quantidade_check CHECK ((quantidade > (0)::numeric)),
    CONSTRAINT producao_etapa_unidade_check CHECK ((unidade = ANY (ARRAY['m3'::text, 'm2'::text, 't'::text, 'ml'::text])))
);




--
-- Name: COLUMN producao_etapa.etapa_servico; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.producao_etapa.etapa_servico IS 'Etapa/camada executada: base_pavimentacao, sub_base_pavimentacao, regularizacao_subleito, capa_asfaltica, concreto_asfaltico, corpo_aterro, pavimento_fresado, outro (este último exige etapa_outro_descricao).';






--
-- Name: projeto; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.projeto (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    tenant_id uuid NOT NULL,
    nome text NOT NULL,
    codigo text,
    rodovias text[] DEFAULT '{}'::text[],
    status text DEFAULT 'ativo'::text NOT NULL,
    criado_em timestamp with time zone DEFAULT now() NOT NULL,
    atualizado_em timestamp with time zone DEFAULT now() NOT NULL,
    excluido_em timestamp with time zone,
    criado_por uuid,
    logo_url text,
    rotulo_lote text DEFAULT 'Lote'::text NOT NULL,
    CONSTRAINT projeto_rotulo_lote_check CHECK (((length(btrim(rotulo_lote)) >= 2) AND (length(btrim(rotulo_lote)) <= 30))),
    CONSTRAINT projeto_status_check CHECK ((status = ANY (ARRAY['ativo'::text, 'encerrado'::text])))
);






--
-- Name: projeto_dosagem; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.projeto_dosagem (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    tenant_id uuid NOT NULL,
    project_id uuid NOT NULL,
    numero text NOT NULL,
    tipo_ligante text NOT NULL,
    faixa text,
    teor_ligante_alvo numeric(6,3) DEFAULT 0 NOT NULL,
    teor_rap_alvo numeric(6,3) DEFAULT 0 NOT NULL,
    temperatura_alvo numeric(6,2),
    ativo boolean DEFAULT true NOT NULL,
    criado_em timestamp with time zone DEFAULT now() NOT NULL,
    atualizado_em timestamp with time zone DEFAULT now() NOT NULL,
    teor_min numeric(5,2),
    teor_max numeric(5,2),
    curva_granular jsonb,
    fkv_amv jsonb,
    mistura_tipo text,
    norma_origem text,
    status text DEFAULT 'rascunho'::text NOT NULL,
    aprovado_por uuid,
    aprovado_em timestamp with time zone,
    criado_por uuid,
    ligante_id uuid,
    justificativa text,
    CONSTRAINT projeto_dosagem_mistura_tipo_check CHECK ((mistura_tipo = ANY (ARRAY['cbuq_tradicional'::text, 'cbuq_cap_pol'::text, 'cbuq_borracha'::text, 'wma'::text, 'microrevestimento'::text, 'tratamento_superficial'::text, 'pmq'::text]))),
    CONSTRAINT projeto_dosagem_status_check CHECK ((status = ANY (ARRAY['rascunho'::text, 'valido'::text, 'aprovado'::text, 'obsoleto'::text])))
);






--
-- Name: projeto_dosagem_componente; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.projeto_dosagem_componente (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    tenant_id uuid NOT NULL,
    dosagem_id uuid NOT NULL,
    classe text NOT NULL,
    ligante_id uuid,
    material_petreo_id uuid,
    percentual numeric(6,3) NOT NULL,
    origem_id uuid,
    ordem smallint DEFAULT 1 NOT NULL,
    criado_em timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT pdc_material_exclusivo CHECK ((((ligante_id IS NOT NULL) AND (material_petreo_id IS NULL)) OR ((ligante_id IS NULL) AND (material_petreo_id IS NOT NULL)))),
    CONSTRAINT projeto_dosagem_componente_classe_check CHECK ((classe = ANY (ARRAY['AGREGADO'::text, 'CAP'::text, 'EMULSAO'::text, 'RAP'::text, 'OUTRO'::text]))),
    CONSTRAINT projeto_dosagem_componente_percentual_check CHECK (((percentual > (0)::numeric) AND (percentual <= (100)::numeric)))
);






--
-- Name: projeto_dosagem_curva; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.projeto_dosagem_curva (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    tenant_id uuid NOT NULL,
    dosagem_id uuid NOT NULL,
    peneira text NOT NULL,
    passante_pct numeric(5,2) NOT NULL,
    criado_em timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT projeto_dosagem_curva_passante_pct_check CHECK (((passante_pct >= (0)::numeric) AND (passante_pct <= (100)::numeric))),
    CONSTRAINT projeto_dosagem_curva_peneira_check CHECK ((peneira = ANY (ARRAY['1'::text, '3_4'::text, '1_2'::text, '3_8'::text, '1_4'::text, '4'::text, '8'::text, '16'::text, '30'::text, '50'::text, '100'::text, '200'::text])))
);




--
-- Name: projeto_membership; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.projeto_membership (
    user_id uuid NOT NULL,
    projeto_id uuid NOT NULL,
    role public.user_role DEFAULT 'operador'::public.user_role NOT NULL,
    criado_em timestamp with time zone DEFAULT now() NOT NULL,
    atualizado_em timestamp with time zone DEFAULT now() NOT NULL
);


--
-- Name: rap_ajuste_estoque; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.rap_ajuste_estoque (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    tenant_id uuid NOT NULL,
    obra_id uuid NOT NULL,
    usina_id uuid NOT NULL,
    quantidade_m3 numeric(14,3) NOT NULL,
    motivo text NOT NULL,
    criado_por uuid,
    criado_em timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT rap_ajuste_estoque_quantidade_m3_check CHECK ((quantidade_m3 <> (0)::numeric))
);




--
-- Name: recalculo_job; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.recalculo_job (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    tenant_id uuid NOT NULL,
    obra_id uuid,
    tipo text NOT NULL,
    status text DEFAULT 'pendente'::text NOT NULL,
    recalculadas integer DEFAULT 0 NOT NULL,
    falhas integer DEFAULT 0 NOT NULL,
    erro text,
    solicitado_por uuid NOT NULL,
    criado_em timestamp with time zone DEFAULT now() NOT NULL,
    iniciado_em timestamp with time zone,
    concluido_em timestamp with time zone,
    vivo_em timestamp with time zone,
    total integer DEFAULT 0 NOT NULL,
    CONSTRAINT recalculo_job_status_check CHECK ((status = ANY (ARRAY['pendente'::text, 'rodando'::text, 'concluido'::text, 'falhou'::text, 'interrompido'::text])))
);




--
-- Name: rota_transporte; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.rota_transporte (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    tenant_id uuid NOT NULL,
    origem_ref text NOT NULL,
    destino_ref text NOT NULL,
    perfil text DEFAULT 'driving-hgv'::text NOT NULL,
    distancia_km numeric(10,3),
    duracao_min numeric(10,2),
    geom_rota public.geometry(LineString,4326),
    provedor text,
    calculado_em timestamp with time zone DEFAULT now() NOT NULL,
    obra_id uuid NOT NULL
);


--
-- Name: saida_carga; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.saida_carga (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    tenant_id uuid NOT NULL,
    lote_id uuid NOT NULL,
    usina_id uuid NOT NULL,
    caminhao_id uuid NOT NULL,
    placa text NOT NULL,
    data_hora timestamp with time zone DEFAULT now() NOT NULL,
    peso_t numeric(8,3) NOT NULL,
    temperatura_c numeric(5,1) NOT NULL,
    temperatura_min_c numeric(5,1) NOT NULL,
    temperatura_max_c numeric(5,1) NOT NULL,
    termometro_id uuid NOT NULL,
    foto_termometro_key text,
    foto_termometro_mime text,
    ticket_balanca text NOT NULL,
    obra_id uuid NOT NULL,
    rodovia text NOT NULL,
    km numeric(10,3) NOT NULL,
    km_fora_trecho boolean DEFAULT false NOT NULL,
    sentido text NOT NULL,
    faixa text NOT NULL,
    codigo text NOT NULL,
    status text DEFAULT 'emitida'::text NOT NULL,
    peso_acima_capacidade boolean DEFAULT false NOT NULL,
    justificativa_peso text,
    empreiteira_nao_habilitada boolean DEFAULT false NOT NULL,
    justificativa_empreiteira text,
    nc_id uuid,
    retencao_destino text,
    retencao_foto_key text,
    retencao_foto_mime text,
    retencao_observacao text,
    retencao_destino_por uuid,
    retencao_destino_em timestamp with time zone,
    retencao_encerrada_por uuid,
    retencao_encerrada_em timestamp with time zone,
    retencao_encerrada_obs text,
    motivo_cancelamento text,
    cancelada_por uuid,
    cancelada_em timestamp with time zone,
    criado_por uuid,
    criado_em timestamp with time zone DEFAULT now() NOT NULL,
    gps_lat numeric(9,6),
    gps_lng numeric(9,6),
    gps_precisao_m numeric(8,1),
    gps_distancia_m numeric(10,1),
    localizacao text,
    localizacao_imprecisa boolean DEFAULT false NOT NULL,
    nc_localizacao_id uuid,
    foto_caminhao_key text,
    foto_caminhao_original_key text,
    foto_caminhao_mime text,
    gps_lido_em timestamp with time zone,
    origem text DEFAULT 'online'::text NOT NULL,
    conferencia_motivos text[],
    conferencia_status text,
    conferencia_resolvida_por uuid,
    conferencia_resolvida_em timestamp with time zone,
    conferencia_justificativa text,
    fotos_pendentes boolean DEFAULT false NOT NULL,
    CONSTRAINT saida_carga_cancelada_ck CHECK (((status = 'cancelada'::text) = (cancelada_em IS NOT NULL))),
    CONSTRAINT saida_carga_codigo_check CHECK ((codigo ~ '^[2-9A-HJKMNP-TV-Z]{4}-[2-9A-HJKMNP-TV-Z]{4}$'::text)),
    CONSTRAINT saida_carga_conferencia_ck CHECK ((((conferencia_motivos IS NULL) = (conferencia_status IS NULL)) AND ((conferencia_status = ANY (ARRAY['aceita'::text, 'cancelada'::text])) = ((conferencia_resolvida_em IS NOT NULL) AND (length(btrim(COALESCE(conferencia_justificativa, ''::text))) > 0))))),
    CONSTRAINT saida_carga_conferencia_motivos_check CHECK (((conferencia_motivos IS NULL) OR ((cardinality(conferencia_motivos) > 0) AND (conferencia_motivos <@ ARRAY['lote_fechado'::text, 'ticket_repetido'::text, 'termometro_invalido'::text, 'caminhao_invalido'::text, 'motorista_invalido'::text, 'obra_nao_atendida'::text, 'rodovia_fora_da_obra'::text, 'justificativa_ausente'::text, 'codigo_repetido'::text, 'hora_futura'::text, 'copia_desatualizada'::text])))),
    CONSTRAINT saida_carga_conferencia_status_check CHECK (((conferencia_status IS NULL) OR (conferencia_status = ANY (ARRAY['pendente'::text, 'aceita'::text, 'cancelada'::text])))),
    CONSTRAINT saida_carga_empreiteira_justificada CHECK (((NOT empreiteira_nao_habilitada) OR (length(btrim(COALESCE(justificativa_empreiteira, ''::text))) > 0) OR (COALESCE(conferencia_motivos, '{}'::text[]) @> ARRAY['justificativa_ausente'::text]))),
    CONSTRAINT saida_carga_encerra_com_destino_ck CHECK (((retencao_encerrada_em IS NULL) OR (retencao_destino IS NOT NULL))),
    CONSTRAINT saida_carga_faixa_check CHECK ((faixa = ANY (ARRAY['faixa_a'::text, 'faixa_b'::text, 'faixa_c'::text, 'acostamento'::text, 'central'::text]))),
    CONSTRAINT saida_carga_fotos_ck CHECK ((fotos_pendentes OR ((foto_termometro_key IS NOT NULL) AND (foto_termometro_mime IS NOT NULL)))),
    CONSTRAINT saida_carga_gps_ck CHECK ((((gps_lat IS NULL) AND (gps_lng IS NULL) AND (gps_precisao_m IS NULL)) OR (((gps_lat >= ('-90'::integer)::numeric) AND (gps_lat <= (90)::numeric)) AND ((gps_lng >= ('-180'::integer)::numeric) AND (gps_lng <= (180)::numeric)) AND (gps_precisao_m > (0)::numeric)))),
    CONSTRAINT saida_carga_km_check CHECK ((km >= (0)::numeric)),
    CONSTRAINT saida_carga_localizacao_check CHECK (((localizacao IS NULL) OR (localizacao = ANY (ARRAY['conforme'::text, 'fora'::text, 'sem_gps'::text, 'usina_sem_coordenada'::text])))),
    CONSTRAINT saida_carga_origem_check CHECK ((origem = ANY (ARRAY['online'::text, 'offline'::text]))),
    CONSTRAINT saida_carga_peso_justificado CHECK (((NOT peso_acima_capacidade) OR (length(btrim(COALESCE(justificativa_peso, ''::text))) > 0) OR (COALESCE(conferencia_motivos, '{}'::text[]) @> ARRAY['justificativa_ausente'::text]))),
    CONSTRAINT saida_carga_peso_t_check CHECK (((peso_t > (0)::numeric) AND (peso_t <= (100)::numeric))),
    CONSTRAINT saida_carga_retencao_ck CHECK (((status = 'retida'::text) OR ((retencao_destino IS NULL) AND (retencao_encerrada_em IS NULL)))),
    CONSTRAINT saida_carga_retencao_destino_check CHECK ((retencao_destino = 'retorno_usina'::text)),
    CONSTRAINT saida_carga_rodovia_check CHECK (((length(btrim(rodovia)) >= 1) AND (length(btrim(rodovia)) <= 40))),
    CONSTRAINT saida_carga_sem_foto_original_ck CHECK ((foto_caminhao_original_key IS NULL)),
    CONSTRAINT saida_carga_sentido_check CHECK ((sentido = ANY (ARRAY['norte'::text, 'sul'::text, 'leste'::text, 'oeste'::text, 'crescente'::text, 'decrescente'::text]))),
    CONSTRAINT saida_carga_status_check CHECK ((status = ANY (ARRAY['emitida'::text, 'retida'::text, 'cancelada'::text]))),
    CONSTRAINT saida_carga_temperatura_c_check CHECK (((temperatura_c > (0)::numeric) AND (temperatura_c < (300)::numeric))),
    CONSTRAINT saida_carga_ticket_balanca_check CHECK (((length(btrim(ticket_balanca)) >= 1) AND (length(btrim(ticket_balanca)) <= 60)))
);




--
-- Name: COLUMN saida_carga.status; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.saida_carga.status IS 'emitida | retida (temperatura fora da faixa: não vale para transporte/descarga, não cancela) | cancelada. Constante SAIDA_STATUS em lib/carga/status.ts (teste de paridade).';




















--
-- Name: saida_carga_motorista; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.saida_carga_motorista (
    saida_id uuid NOT NULL,
    tenant_id uuid NOT NULL,
    obra_id uuid NOT NULL,
    usina_id uuid NOT NULL,
    nome text NOT NULL,
    whatsapp text NOT NULL
);




--
-- Name: segmento; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.segmento (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    tenant_id uuid NOT NULL,
    obra_id uuid NOT NULL,
    trecho_id uuid NOT NULL,
    ordem smallint DEFAULT 1 NOT NULL,
    km_ref_inicial text NOT NULL,
    km_ref_final text NOT NULL,
    km_num_inicial numeric GENERATED ALWAYS AS (
CASE
    WHEN (regexp_match(km_ref_inicial, '([0-9]+)\s*(?:\+|KM\s*)\s*([0-9]{1,3})'::text, 'i'::text) IS NOT NULL) THEN (((regexp_match(km_ref_inicial, '([0-9]+)\s*(?:\+|KM\s*)\s*([0-9]{1,3})'::text, 'i'::text))[1])::numeric + (((regexp_match(km_ref_inicial, '([0-9]+)\s*(?:\+|KM\s*)\s*([0-9]{1,3})'::text, 'i'::text))[2])::numeric / (1000)::numeric))
    WHEN (regexp_match(km_ref_inicial, '([0-9]+(?:[\.,][0-9]+)?)'::text) IS NOT NULL) THEN (replace((regexp_match(km_ref_inicial, '([0-9]+(?:[\.,][0-9]+)?)'::text))[1], ','::text, '.'::text))::numeric
    ELSE NULL::numeric
END) STORED,
    km_num_final numeric GENERATED ALWAYS AS (
CASE
    WHEN (regexp_match(km_ref_final, '([0-9]+)\s*(?:\+|KM\s*)\s*([0-9]{1,3})'::text, 'i'::text) IS NOT NULL) THEN (((regexp_match(km_ref_final, '([0-9]+)\s*(?:\+|KM\s*)\s*([0-9]{1,3})'::text, 'i'::text))[1])::numeric + (((regexp_match(km_ref_final, '([0-9]+)\s*(?:\+|KM\s*)\s*([0-9]{1,3})'::text, 'i'::text))[2])::numeric / (1000)::numeric))
    WHEN (regexp_match(km_ref_final, '([0-9]+(?:[\.,][0-9]+)?)'::text) IS NOT NULL) THEN (replace((regexp_match(km_ref_final, '([0-9]+(?:[\.,][0-9]+)?)'::text))[1], ','::text, '.'::text))::numeric
    ELSE NULL::numeric
END) STORED,
    tipo_pista text NOT NULL,
    previsao_duplicacao boolean DEFAULT false NOT NULL,
    marginal_sul_existe boolean DEFAULT false NOT NULL,
    marginal_norte_existe boolean DEFAULT false NOT NULL,
    previsao_marginal_sul boolean DEFAULT false NOT NULL,
    previsao_marginal_norte boolean DEFAULT false NOT NULL,
    criado_por uuid,
    criado_em timestamp with time zone DEFAULT now() NOT NULL,
    atualizado_em timestamp with time zone DEFAULT now() NOT NULL,
    excluido_em timestamp with time zone,
    CONSTRAINT segmento_km_ref_final_check CHECK ((length(btrim(km_ref_final)) > 0)),
    CONSTRAINT segmento_km_ref_inicial_check CHECK ((length(btrim(km_ref_inicial)) > 0)),
    CONSTRAINT segmento_tipo_pista_check CHECK ((tipo_pista = ANY (ARRAY['dupla'::text, 'simples'::text])))
);




--
-- Name: COLUMN segmento.km_ref_inicial; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.segmento.km_ref_inicial IS 'KM inicial em texto livre (ex.: "408+500", "KM 409+000", "399"). km_num_inicial é calculado a partir deste texto (STORED, não editável).';


--
-- Name: COLUMN segmento.tipo_pista; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.segmento.tipo_pista IS 'dupla ou simples — distinto de trecho.pista (que significa principal/marginal/alca_acesso).';


--
-- Name: sondagem; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.sondagem (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    tenant_id uuid NOT NULL,
    projeto_id uuid NOT NULL,
    codigo text NOT NULL,
    sondagem_origem_id uuid,
    tipo text NOT NULL,
    status text DEFAULT 'rascunho'::text NOT NULL,
    finalidade text,
    executora text,
    laboratorio text,
    responsavel_tecnico text,
    crea text,
    art text,
    sondador text,
    documento_numero text,
    documento_revisao text,
    os_contrato text,
    data_inicio date,
    data_fim date,
    prof_programada_m numeric(6,2),
    prof_final_m numeric(6,2) NOT NULL,
    criterio_paralisacao text,
    paralisacao_obs text,
    revestimento_diam_mm numeric(6,1),
    revestimento_comp_m numeric(6,2),
    amostrador_de_mm numeric(5,1),
    amostrador_di_mm numeric(5,1),
    martelo_kg numeric(5,1),
    queda_cm numeric(5,1),
    sistema text,
    diametro_trado_pol numeric(4,1),
    rodovia text,
    km numeric(10,3),
    lado text,
    afastamento_m numeric(7,2),
    geom public.geometry(Point,4326) NOT NULL,
    coord_origem text DEFAULT 'malha'::text NOT NULL,
    utm_e numeric(12,3),
    utm_n numeric(12,3),
    utm_fuso smallint,
    datum text,
    km_origem text,
    distancia_eixo_m numeric(8,1),
    cota_boca_m numeric(8,3),
    cota_origem text,
    observacao text,
    criado_por uuid,
    criado_em timestamp with time zone DEFAULT now() NOT NULL,
    atualizado_em timestamp with time zone DEFAULT now() NOT NULL,
    excluido_em timestamp with time zone,
    estaca text,
    estaqueamento text,
    km_snv numeric(10,3),
    datum_inferido boolean DEFAULT false NOT NULL,
    origem_dado text DEFAULT 'concessao'::text NOT NULL,
    origem_ref text,
    data_documento date,
    CONSTRAINT sondagem_acervo_datado CHECK (((origem_dado = 'concessao'::text) OR (data_inicio IS NOT NULL) OR (data_documento IS NOT NULL))),
    CONSTRAINT sondagem_afastamento_m_check CHECK (((afastamento_m IS NULL) OR (afastamento_m >= (0)::numeric))),
    CONSTRAINT sondagem_codigo_check CHECK ((length(btrim(codigo)) > 0)),
    CONSTRAINT sondagem_coord_origem_check CHECK ((coord_origem = ANY (ARRAY['utm'::text, 'latlng'::text, 'malha'::text]))),
    CONSTRAINT sondagem_cota_com_origem CHECK (((cota_boca_m IS NULL) = (cota_origem IS NULL))),
    CONSTRAINT sondagem_cota_origem_check CHECK ((cota_origem = ANY (ARRAY['levantamento_rn'::text, 'arbitraria'::text, 'boletim'::text, 'topografia_projeto'::text, 'mdt'::text]))),
    CONSTRAINT sondagem_criterio_paralisacao_check CHECK ((criterio_paralisacao = ANY (ARRAY['profundidade_programada'::text, 'nspt_limite'::text, 'impenetravel_lavagem'::text, 'impenetravel_trado'::text, 'matacao'::text, 'rocha'::text, 'sem_condicao'::text, 'outro'::text]))),
    CONSTRAINT sondagem_datas CHECK (((data_fim IS NULL) OR (data_inicio IS NULL) OR (data_fim >= data_inicio))),
    CONSTRAINT sondagem_datum_check CHECK ((datum = ANY (ARRAY['sirgas2000'::text, 'sad69'::text, 'wgs84'::text]))),
    CONSTRAINT sondagem_estaca_check CHECK (((estaca IS NULL) OR ((length(btrim(estaca)) >= 1) AND (length(btrim(estaca)) <= 30)))),
    CONSTRAINT sondagem_estaqueamento_check CHECK (((estaqueamento IS NULL) OR ((length(btrim(estaqueamento)) >= 1) AND (length(btrim(estaqueamento)) <= 120)))),
    CONSTRAINT sondagem_km_check CHECK (((km IS NULL) OR (km >= (0)::numeric))),
    CONSTRAINT sondagem_km_com_rodovia CHECK (((km IS NULL) OR (rodovia IS NOT NULL))),
    CONSTRAINT sondagem_km_origem_check CHECK ((km_origem = ANY (ARRAY['informado'::text, 'projetado'::text, 'estimado'::text]))),
    CONSTRAINT sondagem_km_snv_check CHECK (((km_snv IS NULL) OR (km_snv >= (0)::numeric))),
    CONSTRAINT sondagem_lado_check CHECK ((lado = ANY (ARRAY['LD'::text, 'LE'::text, 'eixo'::text, 'canteiro'::text]))),
    CONSTRAINT sondagem_origem_dado_check CHECK ((origem_dado = ANY (ARRAY['concessao'::text, 'acervo_dnit'::text, 'acervo_terceiro'::text]))),
    CONSTRAINT sondagem_origem_ref_check CHECK (((origem_ref IS NULL) OR ((length(btrim(origem_ref)) >= 1) AND (length(btrim(origem_ref)) <= 120)))),
    CONSTRAINT sondagem_prof_final_m_check CHECK ((prof_final_m > (0)::numeric)),
    CONSTRAINT sondagem_prof_programada_m_check CHECK (((prof_programada_m IS NULL) OR (prof_programada_m > (0)::numeric))),
    CONSTRAINT sondagem_sistema_check CHECK ((sistema = ANY (ARRAY['manual'::text, 'automatico'::text]))),
    CONSTRAINT sondagem_status_check CHECK ((status = ANY (ARRAY['rascunho'::text, 'conferida'::text]))),
    CONSTRAINT sondagem_tipo_check CHECK ((tipo = ANY (ARRAY['spt'::text, 'trado'::text, 'poco_inspecao'::text, 'pavimento'::text, 'rotativa'::text, 'mista'::text, 'dcp'::text]))),
    CONSTRAINT sondagem_utm_fuso_check CHECK (((utm_fuso IS NULL) OR ((utm_fuso >= 18) AND (utm_fuso <= 25))))
);


--
-- Name: COLUMN sondagem.estaca; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.sondagem.estaca IS 'Estaca de projeto como impressa no boletim (ex.: 4420+10,00). Texto: não é convertida.';




--
-- Name: COLUMN sondagem.km_snv; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.sondagem.km_snv IS 'Km no SNV (DNIT), quando o boletim ou a correlação o dão. Informativo; o eixo é o km da malha.';


--
-- Name: COLUMN sondagem.datum_inferido; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.sondagem.datum_inferido IS 'Fuso/datum da coordenada não declarados na fonte: foram supostos na importação.';






--
-- Name: COLUMN sondagem.data_documento; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.sondagem.data_documento IS 'Data do documento/projeto-fonte: data de referência quando o boletim não traz a data de execução.';


--
-- Name: sondagem_anexo; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.sondagem_anexo (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    tenant_id uuid NOT NULL,
    projeto_id uuid NOT NULL,
    sondagem_id uuid NOT NULL,
    tipo text NOT NULL,
    storage_key text NOT NULL,
    nome_arquivo text NOT NULL,
    mime text NOT NULL,
    tamanho_bytes integer NOT NULL,
    criado_por uuid,
    criado_em timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT sondagem_anexo_tamanho_bytes_check CHECK ((tamanho_bytes > 0)),
    CONSTRAINT sondagem_anexo_tipo_check CHECK ((tipo = ANY (ARRAY['boletim_pdf'::text, 'foto'::text, 'planilha'::text, 'croqui'::text, 'outro'::text])))
);


--
-- Name: sondagem_camada; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.sondagem_camada (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    tenant_id uuid NOT NULL,
    projeto_id uuid NOT NULL,
    sondagem_id uuid NOT NULL,
    prof_de_m numeric(6,2) NOT NULL,
    prof_ate_m numeric(6,2) NOT NULL,
    descricao text NOT NULL,
    cor text,
    consistencia_compacidade text,
    origem text,
    funcao_pavimento text,
    material_pavimento text,
    unidade_id uuid,
    lente boolean DEFAULT false NOT NULL,
    amostra_codigo text,
    hrb text,
    sucs text,
    mct text,
    umidade_pct numeric(5,2),
    observacao text,
    criado_em timestamp with time zone DEFAULT now() NOT NULL,
    atualizado_em timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT sondagem_camada_consistencia_compacidade_check CHECK ((consistencia_compacidade = ANY (ARRAY['muito_mole'::text, 'mole'::text, 'media'::text, 'rija'::text, 'muito_rija'::text, 'dura'::text, 'fofa'::text, 'pouco_compacta'::text, 'medianamente_compacta'::text, 'compacta'::text, 'muito_compacta'::text]))),
    CONSTRAINT sondagem_camada_descricao_check CHECK ((length(btrim(descricao)) > 0)),
    CONSTRAINT sondagem_camada_funcao_pavimento_check CHECK ((funcao_pavimento = ANY (ARRAY['revestimento'::text, 'base'::text, 'sub_base'::text, 'reforco'::text, 'subleito'::text]))),
    CONSTRAINT sondagem_camada_intervalo CHECK ((prof_ate_m > prof_de_m)),
    CONSTRAINT sondagem_camada_origem_check CHECK ((origem = ANY (ARRAY['aterro'::text, 'transportado'::text, 'residual'::text, 'saprolito'::text, 'rocha_alterada'::text, 'rocha_sa'::text, 'pavimento'::text]))),
    CONSTRAINT sondagem_camada_prof_de_m_check CHECK ((prof_de_m >= (0)::numeric))
);


--
-- Name: sondagem_dcp; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.sondagem_dcp (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    tenant_id uuid NOT NULL,
    projeto_id uuid NOT NULL,
    sondagem_id uuid NOT NULL,
    prof_mm numeric(7,1) NOT NULL,
    golpes smallint NOT NULL,
    CONSTRAINT sondagem_dcp_golpes_check CHECK ((golpes > 0)),
    CONSTRAINT sondagem_dcp_prof_mm_check CHECK ((prof_mm >= (0)::numeric))
);


--
-- Name: sondagem_lavagem; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.sondagem_lavagem (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    tenant_id uuid NOT NULL,
    projeto_id uuid NOT NULL,
    sondagem_id uuid NOT NULL,
    prof_m numeric(6,2) NOT NULL,
    avanco_1_cm numeric(5,1),
    avanco_2_cm numeric(5,1),
    avanco_3_cm numeric(5,1)
);


--
-- Name: sondagem_manobra; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.sondagem_manobra (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    tenant_id uuid NOT NULL,
    projeto_id uuid NOT NULL,
    sondagem_id uuid NOT NULL,
    prof_de_m numeric(6,2) NOT NULL,
    prof_ate_m numeric(6,2) NOT NULL,
    diametro text,
    recuperacao_pct numeric(5,1),
    rqd_pct numeric(5,1),
    grau_alteracao text,
    grau_fraturamento text,
    observacao text,
    CONSTRAINT sondagem_manobra_diametro_check CHECK ((diametro = ANY (ARRAY['NX'::text, 'HX'::text, 'BX'::text, 'HQ'::text, 'NQ'::text]))),
    CONSTRAINT sondagem_manobra_grau_alteracao_check CHECK ((grau_alteracao = ANY (ARRAY['A1'::text, 'A2'::text, 'A3'::text, 'A4'::text]))),
    CONSTRAINT sondagem_manobra_grau_fraturamento_check CHECK ((grau_fraturamento = ANY (ARRAY['F1'::text, 'F2'::text, 'F3'::text, 'F4'::text, 'F5'::text]))),
    CONSTRAINT sondagem_manobra_intervalo CHECK ((prof_ate_m > prof_de_m)),
    CONSTRAINT sondagem_manobra_prof_de_m_check CHECK ((prof_de_m >= (0)::numeric)),
    CONSTRAINT sondagem_manobra_recuperacao_pct_check CHECK (((recuperacao_pct >= (0)::numeric) AND (recuperacao_pct <= (100)::numeric))),
    CONSTRAINT sondagem_manobra_rqd_le_rec CHECK (((rqd_pct IS NULL) OR (recuperacao_pct IS NULL) OR (rqd_pct <= recuperacao_pct))),
    CONSTRAINT sondagem_manobra_rqd_pct_check CHECK (((rqd_pct >= (0)::numeric) AND (rqd_pct <= (100)::numeric)))
);


--
-- Name: sondagem_na; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.sondagem_na (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    tenant_id uuid NOT NULL,
    projeto_id uuid NOT NULL,
    sondagem_id uuid NOT NULL,
    tipo text NOT NULL,
    data date,
    hora time without time zone,
    nao_encontrado boolean DEFAULT false NOT NULL,
    prof_na_m numeric(6,2),
    prof_furo_m numeric(6,2),
    CONSTRAINT sondagem_na_prof_na_m_check CHECK (((prof_na_m IS NULL) OR (prof_na_m >= (0)::numeric))),
    CONSTRAINT sondagem_na_tipo_check CHECK ((tipo = ANY (ARRAY['inicial'::text, '24h'::text, 'outro'::text]))),
    CONSTRAINT sondagem_na_valor CHECK ((nao_encontrado = (prof_na_m IS NULL)))
);


--
-- Name: sondagem_spt; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.sondagem_spt (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    tenant_id uuid NOT NULL,
    projeto_id uuid NOT NULL,
    sondagem_id uuid NOT NULL,
    prof_m numeric(6,2) NOT NULL,
    golpes_1 smallint,
    golpes_2 smallint,
    golpes_3 smallint,
    pen_1_cm numeric(4,1) DEFAULT 15,
    pen_2_cm numeric(4,1) DEFAULT 15,
    pen_3_cm numeric(4,1) DEFAULT 15,
    nspt smallint GENERATED ALWAYS AS (
CASE
    WHEN ((pen_2_cm = (15)::numeric) AND (pen_3_cm = (15)::numeric)) THEN (golpes_2 + golpes_3)
    ELSE NULL::smallint
END) STORED,
    amostra_codigo text,
    metodo_avanco text,
    CONSTRAINT sondagem_spt_golpes_1_check CHECK ((golpes_1 >= 0)),
    CONSTRAINT sondagem_spt_golpes_2_check CHECK ((golpes_2 >= 0)),
    CONSTRAINT sondagem_spt_golpes_3_check CHECK ((golpes_3 >= 0)),
    CONSTRAINT sondagem_spt_metodo_avanco_check CHECK ((metodo_avanco = ANY (ARRAY['TC'::text, 'TH'::text, 'lavagem'::text]))),
    CONSTRAINT sondagem_spt_pen_1_cm_check CHECK (((pen_1_cm >= (0)::numeric) AND (pen_1_cm <= (15)::numeric))),
    CONSTRAINT sondagem_spt_pen_2_cm_check CHECK (((pen_2_cm >= (0)::numeric) AND (pen_2_cm <= (15)::numeric))),
    CONSTRAINT sondagem_spt_pen_3_cm_check CHECK (((pen_3_cm >= (0)::numeric) AND (pen_3_cm <= (15)::numeric))),
    CONSTRAINT sondagem_spt_prof_m_check CHECK ((prof_m >= (0)::numeric))
);


--
-- Name: sondagem_unidade; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.sondagem_unidade (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    tenant_id uuid NOT NULL,
    projeto_id uuid NOT NULL,
    codigo text NOT NULL,
    nome text NOT NULL,
    ordem smallint NOT NULL,
    grupo text NOT NULL,
    cor_hex text DEFAULT '#9ca3af'::text NOT NULL,
    hachura text,
    criado_em timestamp with time zone DEFAULT now() NOT NULL,
    atualizado_em timestamp with time zone DEFAULT now() NOT NULL,
    excluido_em timestamp with time zone,
    CONSTRAINT sondagem_unidade_codigo_check CHECK ((codigo ~ '^[a-z0-9_]{1,40}$'::text)),
    CONSTRAINT sondagem_unidade_cor_hex_check CHECK ((cor_hex ~ '^#[0-9a-fA-F]{6}$'::text)),
    CONSTRAINT sondagem_unidade_grupo_check CHECK ((grupo = ANY (ARRAY['pavimento'::text, 'aterro'::text, 'transportado'::text, 'residual'::text, 'saprolito'::text, 'rocha'::text]))),
    CONSTRAINT sondagem_unidade_nome_check CHECK ((length(btrim(nome)) > 0)),
    CONSTRAINT sondagem_unidade_ordem_check CHECK ((ordem >= 1))
);


--
-- Name: sp_credencial; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.sp_credencial (
    id text DEFAULT 'graph'::text NOT NULL,
    valor_cifrado text NOT NULL,
    atualizado_em timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT sp_credencial_id_check CHECK ((id = 'graph'::text))
);




--
-- Name: spot_check_acesso; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.spot_check_acesso (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    tenant_id uuid NOT NULL,
    obra_id uuid NOT NULL,
    user_id uuid NOT NULL,
    pode_ensaio boolean DEFAULT true NOT NULL,
    pode_nf boolean DEFAULT false NOT NULL,
    pode_lote boolean DEFAULT false NOT NULL,
    concedido_por uuid,
    concedido_em timestamp with time zone DEFAULT now() NOT NULL,
    revogado_em timestamp with time zone,
    criado_em timestamp with time zone DEFAULT now() NOT NULL,
    atualizado_em timestamp with time zone DEFAULT now() NOT NULL,
    excluido_em timestamp with time zone
);




--
-- Name: tanque_ligante; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.tanque_ligante (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    tenant_id uuid NOT NULL,
    obra_id uuid NOT NULL,
    usina_id uuid NOT NULL,
    ligante_id uuid NOT NULL,
    codigo text NOT NULL,
    capacidade_m3 numeric(10,2) NOT NULL,
    densidade_estoque_kgm3 numeric(8,2),
    ativo boolean DEFAULT true NOT NULL,
    observacao text,
    criado_por uuid,
    criado_em timestamp with time zone DEFAULT now() NOT NULL,
    atualizado_em timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT tanque_ligante_capacidade_m3_check CHECK ((capacidade_m3 > (0)::numeric)),
    CONSTRAINT tanque_ligante_densidade_estoque_kgm3_check CHECK (((densidade_estoque_kgm3 IS NULL) OR (densidade_estoque_kgm3 > (0)::numeric)))
);




--
-- Name: COLUMN tanque_ligante.densidade_estoque_kgm3; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.tanque_ligante.densidade_estoque_kgm3 IS 'Usada só pra converter saldo_t (massa) em volume (m³) na view de saldo — opcional; sem ela a view devolve nivel_m3 null (mas saldo_t continua).';


--
-- Name: tarefa; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.tarefa (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    tenant_id uuid NOT NULL,
    obra_id uuid NOT NULL,
    titulo text NOT NULL,
    descricao text,
    status text DEFAULT 'aberta'::text NOT NULL,
    prioridade text DEFAULT 'media'::text NOT NULL,
    origem_tipo text DEFAULT 'manual'::text NOT NULL,
    origem_id text,
    origem_href text,
    data_conclusao date,
    criado_por uuid,
    criado_em timestamp with time zone DEFAULT now() NOT NULL,
    atualizado_em timestamp with time zone DEFAULT now() NOT NULL,
    excluido_em timestamp with time zone,
    data_inicio_planejada date,
    data_fim_planejada date,
    concluida_por uuid,
    numero text,
    posicao numeric NOT NULL,
    etapa_nc text,
    CONSTRAINT ck_tarefa_periodo_planejado CHECK (((data_inicio_planejada IS NULL) OR (data_fim_planejada IS NULL) OR (data_fim_planejada >= data_inicio_planejada))),
    CONSTRAINT tarefa_etapa_nc_check CHECK ((etapa_nc = ANY (ARRAY['aberta'::text, 'disposicao'::text, 'analise_causa'::text, 'acao_corretiva'::text, 'verificacao_eficacia'::text, 'encerrada'::text, 'cancelada'::text]))),
    CONSTRAINT tarefa_etapa_nc_origem_check CHECK (((origem_tipo = 'nc'::text) = (etapa_nc IS NOT NULL))),
    CONSTRAINT tarefa_origem_tipo_check CHECK ((origem_tipo = ANY (ARRAY['nfe'::text, 'lote'::text, 'pilha'::text, 'ensaio'::text, 'amarracao'::text, 'amostragem'::text, 'manual'::text, 'nc'::text]))),
    CONSTRAINT tarefa_prioridade_check CHECK ((prioridade = ANY (ARRAY['baixa'::text, 'media'::text, 'alta'::text, 'urgente'::text]))),
    CONSTRAINT tarefa_status_check CHECK ((status = ANY (ARRAY['aberta'::text, 'em_andamento'::text, 'concluida'::text, 'cancelada'::text]))),
    CONSTRAINT tarefa_titulo_check CHECK (((length(btrim(titulo)) >= 3) AND (length(btrim(titulo)) <= 200)))
);






--
-- Name: COLUMN tarefa.origem_id; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.tarefa.origem_id IS 'TEXT: ids de origem podem ser compostos (amarracao: lote__etapa__tipo); null quando manual';














--
-- Name: tarefa_atribuicao; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.tarefa_atribuicao (
    tarefa_id uuid NOT NULL,
    user_id uuid NOT NULL,
    tenant_id uuid NOT NULL,
    papel text DEFAULT 'responsavel'::text NOT NULL,
    atribuido_por uuid,
    criado_em timestamp with time zone DEFAULT now() NOT NULL,
    removido_em timestamp with time zone,
    CONSTRAINT tarefa_atribuicao_papel_check CHECK ((papel = ANY (ARRAY['responsavel'::text, 'apoio'::text])))
);




--
-- Name: tarefa_comentario; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.tarefa_comentario (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    tenant_id uuid NOT NULL,
    tarefa_id uuid NOT NULL,
    autor uuid NOT NULL,
    conteudo text NOT NULL,
    criado_em timestamp with time zone DEFAULT now() NOT NULL,
    excluido_em timestamp with time zone,
    CONSTRAINT tarefa_comentario_conteudo_check CHECK (((char_length(conteudo) >= 1) AND (char_length(conteudo) <= 2000)))
);




--
-- Name: tarefa_ficha; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.tarefa_ficha (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    tenant_id uuid NOT NULL,
    tarefa_id uuid NOT NULL,
    ficha_id uuid NOT NULL,
    criado_em timestamp with time zone DEFAULT now() NOT NULL
);




--
-- Name: tarefa_nc; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.tarefa_nc (
    tarefa_id uuid NOT NULL,
    tenant_id uuid NOT NULL,
    obra_id uuid NOT NULL,
    origem_nc text DEFAULT 'outra'::text NOT NULL,
    referencia text,
    disposicao text,
    disposicao_justificativa text,
    disposicao_por uuid,
    disposicao_em timestamp with time zone,
    causa_raiz text,
    acao_corretiva text,
    evidencia_eficacia text,
    verificado_por uuid,
    verificado_em timestamp with time zone,
    motivo_cancelamento text,
    migrada boolean DEFAULT false NOT NULL,
    criado_em timestamp with time zone DEFAULT now() NOT NULL,
    atualizado_em timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT tarefa_nc_disposicao_check CHECK ((disposicao = ANY (ARRAY['usar_como_esta'::text, 'retrabalhar'::text, 'remover_rejeitar'::text]))),
    CONSTRAINT tarefa_nc_justificativa_check CHECK (((disposicao IS DISTINCT FROM 'usar_como_esta'::text) OR (length(btrim(COALESCE(disposicao_justificativa, ''::text))) > 0))),
    CONSTRAINT tarefa_nc_origem_check CHECK ((origem_nc = ANY (ARRAY['ficha_reprovada'::text, 'inspecao_campo'::text, 'auditoria'::text, 'reclamacao'::text, 'fiscalizacao'::text, 'ensaio'::text, 'usina'::text, 'descarga'::text, 'outra'::text])))
);




--
-- Name: tarefa_subtarefa; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.tarefa_subtarefa (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    tenant_id uuid NOT NULL,
    tarefa_id uuid NOT NULL,
    ordem integer NOT NULL,
    titulo text NOT NULL,
    concluida boolean DEFAULT false NOT NULL,
    concluida_por uuid,
    concluida_em timestamp with time zone,
    criado_por uuid,
    criado_em timestamp with time zone DEFAULT now() NOT NULL,
    atualizado_em timestamp with time zone DEFAULT now() NOT NULL,
    excluido_em timestamp with time zone,
    CONSTRAINT tarefa_subtarefa_ordem_check CHECK ((ordem >= 1)),
    CONSTRAINT tarefa_subtarefa_titulo_check CHECK (((char_length(titulo) >= 1) AND (char_length(titulo) <= 200)))
);




--
-- Name: tenant; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.tenant (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    nome text NOT NULL,
    slug text NOT NULL,
    cnpj text,
    status text DEFAULT 'ativo'::text NOT NULL,
    criado_em timestamp with time zone DEFAULT now() NOT NULL,
    atualizado_em timestamp with time zone DEFAULT now() NOT NULL,
    criado_por uuid,
    cor_acento text DEFAULT '#22B8B5'::text NOT NULL,
    max_versoes_restauraveis integer DEFAULT 2 NOT NULL,
    logo_url text,
    endereco text,
    municipio text,
    uf text,
    cep text,
    politica_qualidade_nome text,
    politica_qualidade_codigo text,
    CONSTRAINT tenant_cor_acento_hex CHECK ((cor_acento ~ '^#[0-9A-Fa-f]{6}$'::text)),
    CONSTRAINT tenant_max_versoes_restauraveis_range CHECK (((max_versoes_restauraveis >= 1) AND (max_versoes_restauraveis <= 20))),
    CONSTRAINT tenant_status_check CHECK ((status = ANY (ARRAY['ativo'::text, 'suspenso'::text, 'cancelado'::text])))
);




--
-- Name: COLUMN tenant.max_versoes_restauraveis; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.tenant.max_versoes_restauraveis IS 'Quantas versões históricas (UPDATEs em auditoria) ficam disponíveis para restauro por registro. Default 2. Escrita via policy tenant_update existente (is_tenant_admin() + mesmo tenant) — sem RLS nova.';




--
-- Name: COLUMN tenant.endereco; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.tenant.endereco IS 'Endereço (logradouro + número), texto livre.';


--
-- Name: COLUMN tenant.municipio; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.tenant.municipio IS 'Município — mesmo campo que useBuscaCnpj auto-preenche.';


--
-- Name: COLUMN tenant.uf; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.tenant.uf IS 'UF (2 letras) — mesmo campo que useBuscaCnpj auto-preenche.';


--
-- Name: COLUMN tenant.cep; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.tenant.cep IS 'CEP — mesmo campo que useBuscaCnpj auto-preenche.';






--
-- Name: tenant_politica_privacidade; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.tenant_politica_privacidade (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    tenant_id uuid NOT NULL,
    versao integer NOT NULL,
    tipo text NOT NULL,
    url text,
    texto text,
    canal_email text NOT NULL,
    encarregado_nome text NOT NULL,
    criado_em timestamp with time zone DEFAULT now() NOT NULL,
    criado_por uuid,
    CONSTRAINT tpp_canal_email_ck CHECK (((char_length(canal_email) <= 254) AND (canal_email ~ '^[^@[:space:]]+@[^@[:space:]]+\.[^@[:space:]]+$'::text))),
    CONSTRAINT tpp_conteudo_ck CHECK ((((tipo = 'link'::text) AND (texto IS NULL) AND (url IS NOT NULL) AND (url ~ '^https://[^[:space:]]+$'::text) AND (char_length(url) <= 2000)) OR ((tipo = 'texto'::text) AND (url IS NULL) AND (texto IS NOT NULL) AND ((char_length(texto) >= 20) AND (char_length(texto) <= 50000))))),
    CONSTRAINT tpp_encarregado_ck CHECK (((char_length(btrim(encarregado_nome)) >= 2) AND (char_length(btrim(encarregado_nome)) <= 120))),
    CONSTRAINT tpp_tipo_ck CHECK ((tipo = ANY (ARRAY['link'::text, 'texto'::text]))),
    CONSTRAINT tpp_versao_ck CHECK ((versao >= 1))
);




--
-- Name: COLUMN tenant_politica_privacidade.versao; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.tenant_politica_privacidade.versao IS 'Preenchida pelo gatilho (maior do cliente + 1); o valor enviado é ignorado.';


--
-- Name: tipo_obra_cliente; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.tipo_obra_cliente (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    tenant_id uuid NOT NULL,
    codigo text NOT NULL,
    nome text NOT NULL,
    familia text NOT NULL,
    criado_por uuid,
    criado_em timestamp with time zone DEFAULT now() NOT NULL,
    atualizado_em timestamp with time zone DEFAULT now() NOT NULL,
    excluido_em timestamp with time zone,
    CONSTRAINT tipo_obra_cliente_codigo_check CHECK ((codigo ~ '^[a-z0-9_]{2,40}$'::text)),
    CONSTRAINT tipo_obra_cliente_familia_check CHECK ((familia = ANY (ARRAY['ampliacao_capacidade'::text, 'melhorias'::text, 'restauracao'::text, 'operacional'::text]))),
    CONSTRAINT tipo_obra_cliente_nome_check CHECK ((length(btrim(nome)) > 0))
);




--
-- Name: transferencia_rap; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.transferencia_rap (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    tenant_id uuid NOT NULL,
    obra_id uuid NOT NULL,
    pilha_origem_id uuid NOT NULL,
    usina_destino_id uuid NOT NULL,
    data date NOT NULL,
    hora time without time zone NOT NULL,
    volume_m3 numeric(14,3) NOT NULL,
    placa_caminhao text NOT NULL,
    observacao text,
    capturado_lat numeric(10,6),
    capturado_lng numeric(10,6),
    criado_por uuid,
    criado_em timestamp with time zone DEFAULT now() NOT NULL,
    atualizado_em timestamp with time zone DEFAULT now() NOT NULL,
    excluido_em timestamp with time zone,
    CONSTRAINT transferencia_rap_volume_m3_check CHECK ((volume_m3 > (0)::numeric))
);




--
-- Name: trecho; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.trecho (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    tenant_id uuid NOT NULL,
    obra_id uuid NOT NULL,
    rodovia text NOT NULL,
    km_inicial numeric(10,3) NOT NULL,
    km_final numeric(10,3),
    sentido text,
    pista text,
    faixa text,
    latitude numeric(10,6) NOT NULL,
    longitude numeric(10,6) NOT NULL,
    geom public.geometry(Point,4326) NOT NULL,
    geom_trecho public.geometry(LineString,4326),
    criado_por uuid,
    criado_em timestamp with time zone DEFAULT now() NOT NULL,
    atualizado_em timestamp with time zone DEFAULT now() NOT NULL,
    excluido_em timestamp with time zone,
    tipo text DEFAULT 'linear'::text NOT NULL,
    CONSTRAINT trecho_faixa_check CHECK ((faixa = ANY (ARRAY['faixa_a'::text, 'faixa_b'::text, 'faixa_c'::text, 'acostamento'::text, 'central'::text]))),
    CONSTRAINT trecho_km_consistent CHECK ((km_final >= km_inicial)),
    CONSTRAINT trecho_km_final_check CHECK ((km_final >= (0)::numeric)),
    CONSTRAINT trecho_km_inicial_check CHECK ((km_inicial >= (0)::numeric)),
    CONSTRAINT trecho_latitude_check CHECK (((latitude >= ('-90'::integer)::numeric) AND (latitude <= (90)::numeric))),
    CONSTRAINT trecho_linear_completo CHECK (((tipo <> 'linear'::text) OR ((km_final IS NOT NULL) AND (sentido IS NOT NULL) AND (pista IS NOT NULL) AND (faixa IS NOT NULL)))),
    CONSTRAINT trecho_longitude_check CHECK (((longitude >= ('-180'::integer)::numeric) AND (longitude <= (180)::numeric))),
    CONSTRAINT trecho_pista_check CHECK ((pista = ANY (ARRAY['principal'::text, 'marginal'::text, 'alca_acesso'::text]))),
    CONSTRAINT trecho_sentido_check CHECK ((sentido = ANY (ARRAY['norte'::text, 'sul'::text, 'leste'::text, 'oeste'::text, 'crescente'::text, 'decrescente'::text]))),
    CONSTRAINT trecho_tipo_check CHECK ((tipo = ANY (ARRAY['linear'::text, 'pontual'::text])))
);






--
-- Name: COLUMN trecho.km_inicial; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.trecho.km_inicial IS 'KM inicial do trecho em quilômetros absolutos (ex.: 123450.500 para "123+450,500"). Numeric(10,3) cobre rodovias até 99.999 km com precisão de metro.';


--
-- Name: COLUMN trecho.km_final; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.trecho.km_final IS 'KM final do trecho. CHECK trecho_km_consistent garante km_final >= km_inicial.';




--
-- Name: COLUMN trecho.longitude; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.trecho.longitude IS 'Longitude do centroid do trecho (denormalizada de geom).';






--
-- Name: COLUMN trecho.tipo; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.trecho.tipo IS 'linear = rodovia com km_inicial/km_final/sentido/pista/faixa completos. pontual = obra sem extensão (bueiro, ponte) — só km_inicial (referência) e lat/lng; os demais campos lineares ficam null (CHECK trecho_linear_completo).';


--
-- Name: trecho_homogeneo; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.trecho_homogeneo (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    tenant_id uuid NOT NULL,
    projeto_id uuid NOT NULL,
    codigo text NOT NULL,
    lote_concessao_id uuid,
    ordem integer DEFAULT 0 NOT NULL,
    extensao_km numeric(10,3) DEFAULT 0 NOT NULL,
    geom_desenho public.geometry(MultiLineString,4326),
    na_malha boolean DEFAULT true NOT NULL,
    criado_em timestamp with time zone DEFAULT now() NOT NULL,
    atualizado_em timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT trecho_homogeneo_codigo_check CHECK ((codigo ~ '^[A-Z0-9]{2,12}$'::text))
);






--
-- Name: COLUMN trecho_homogeneo.ordem; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.trecho_homogeneo.ordem IS 'Posicao ao longo da malha pela primeira faixa (rodovia, km_inicial); define cor e ordem de lista.';


--
-- Name: COLUMN trecho_homogeneo.na_malha; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.trecho_homogeneo.na_malha IS 'false quando uma reimportacao da malha tirou o codigo; o registro fica para as obras que apontavam para ele.';


--
-- Name: trecho_homogeneo_faixa; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.trecho_homogeneo_faixa (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    tenant_id uuid NOT NULL,
    projeto_id uuid NOT NULL,
    trecho_homogeneo_id uuid NOT NULL,
    rodovia text NOT NULL,
    km_inicial numeric(10,3) NOT NULL,
    km_final numeric(10,3) NOT NULL,
    CONSTRAINT trecho_homogeneo_faixa_km_consistente CHECK ((km_final > km_inicial)),
    CONSTRAINT trecho_homogeneo_faixa_km_inicial_check CHECK ((km_inicial >= (0)::numeric)),
    CONSTRAINT trecho_homogeneo_faixa_rodovia_check CHECK ((length(btrim(rodovia)) > 0))
);




--
-- Name: usina; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.usina (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    tenant_id uuid NOT NULL,
    obra_id uuid,
    nome text NOT NULL,
    cnpj text,
    latitude numeric(10,6),
    longitude numeric(10,6),
    geom public.geometry(Point,4326),
    ativo boolean DEFAULT true NOT NULL,
    criado_por uuid,
    criado_em timestamp with time zone DEFAULT now() NOT NULL,
    atualizado_em timestamp with time zone DEFAULT now() NOT NULL,
    excluido_em timestamp with time zone,
    razao_social text,
    nome_fantasia text,
    situacao_cadastral text,
    cnae_descricao text,
    municipio text,
    uf text,
    cep text,
    dados_brasilapi jsonb,
    dados_brasilapi_em timestamp with time zone,
    tecnico_responsavel_id uuid,
    codigo text,
    CONSTRAINT usina_codigo_formato CHECK (((codigo IS NULL) OR (codigo ~ '^[A-Z0-9]{3,6}$'::text)))
);






--
-- Name: COLUMN usina.geom; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.usina.geom IS 'Point 4326 opcional — localização da usina para renderização no mapa.';










--
-- Name: usina_obra; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.usina_obra (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    tenant_id uuid NOT NULL,
    usina_id uuid NOT NULL,
    obra_id uuid NOT NULL,
    criado_por uuid,
    criado_em timestamp with time zone DEFAULT now() NOT NULL
);




--
-- Name: vw_estoque_ligante_saldo; Type: VIEW; Schema: public; Owner: -
--

CREATE VIEW public.vw_estoque_ligante_saldo WITH (security_invoker='true') AS
 WITH movimentos AS (
         SELECT nota_fiscal.tenant_id,
            nota_fiscal.obra_id,
            nota_fiscal.usina_id,
            nota_fiscal.ligante_id,
            nota_fiscal.quantidade_t AS delta
           FROM public.nota_fiscal
          WHERE (nota_fiscal.usina_id IS NOT NULL)
        UNION ALL
         SELECT l.tenant_id,
            l.obra_id,
            l.usina_id,
            d.ligante_id,
            (((('-1'::integer)::numeric * l.quantidade_usinada_t) * d.teor_ligante_alvo) / (100)::numeric) AS delta
           FROM (public.lote_usinagem l
             JOIN public.projeto_dosagem d ON ((d.id = l.dosagem_id)))
          WHERE ((l.usina_id IS NOT NULL) AND (d.ligante_id IS NOT NULL))
        UNION ALL
         SELECT ligante_ajuste_estoque.tenant_id,
            ligante_ajuste_estoque.obra_id,
            ligante_ajuste_estoque.usina_id,
            ligante_ajuste_estoque.ligante_id,
            ligante_ajuste_estoque.quantidade_t AS delta
           FROM public.ligante_ajuste_estoque
        )
 SELECT m.tenant_id,
    m.obra_id,
    m.usina_id,
    u.nome AS usina_nome,
    m.ligante_id,
    li.nome AS ligante_nome,
    li.codigo AS ligante_codigo,
    sum(m.delta) AS saldo_t
   FROM ((movimentos m
     JOIN public.usina u ON ((u.id = m.usina_id)))
     JOIN public.ligante li ON ((li.id = m.ligante_id)))
  GROUP BY m.tenant_id, m.obra_id, m.usina_id, u.nome, m.ligante_id, li.nome, li.codigo;




--
-- Name: vw_estoque_pilha_saldo; Type: VIEW; Schema: public; Owner: -
--

CREATE VIEW public.vw_estoque_pilha_saldo WITH (security_invoker='true') AS
 WITH movimentos AS (
         SELECT fresagem_registro.tenant_id,
            fresagem_registro.obra_id,
            fresagem_registro.patio_id AS pilha_id,
            fresagem_registro.volume_m3 AS delta
           FROM public.fresagem_registro
          WHERE (fresagem_registro.patio_id IS NOT NULL)
        UNION ALL
         SELECT transferencia_rap.tenant_id,
            transferencia_rap.obra_id,
            transferencia_rap.pilha_origem_id AS pilha_id,
            (('-1'::integer)::numeric * transferencia_rap.volume_m3) AS delta
           FROM public.transferencia_rap
        )
 SELECT m.tenant_id,
    m.obra_id,
    m.pilha_id,
    p.nome AS pilha_nome,
    sum(m.delta) AS saldo_m3
   FROM (movimentos m
     JOIN public.estoque_pilha p ON ((p.id = m.pilha_id)))
  WHERE (p.usina_id IS NULL)
  GROUP BY m.tenant_id, m.obra_id, m.pilha_id, p.nome;




--
-- Name: vw_estoque_rap_saldo; Type: VIEW; Schema: public; Owner: -
--

CREATE VIEW public.vw_estoque_rap_saldo WITH (security_invoker='true') AS
 WITH movimentos AS (
         SELECT fresagem_registro.tenant_id,
            fresagem_registro.obra_id,
            fresagem_registro.usina_id,
            fresagem_registro.volume_m3 AS delta
           FROM public.fresagem_registro
          WHERE (fresagem_registro.usina_id IS NOT NULL)
        UNION ALL
         SELECT f.tenant_id,
            f.obra_id,
            p.usina_id,
            f.volume_m3 AS delta
           FROM (public.fresagem_registro f
             JOIN public.estoque_pilha p ON ((p.id = f.patio_id)))
          WHERE (p.usina_id IS NOT NULL)
        UNION ALL
         SELECT transferencia_rap.tenant_id,
            transferencia_rap.obra_id,
            transferencia_rap.usina_destino_id,
            transferencia_rap.volume_m3 AS delta
           FROM public.transferencia_rap
        UNION ALL
         SELECT l.tenant_id,
            l.obra_id,
            l.usina_id,
            (((('-1'::integer)::numeric * l.quantidade_usinada_t) * d.teor_rap_alvo) / (100)::numeric) AS delta
           FROM (public.lote_usinagem l
             JOIN public.projeto_dosagem d ON ((d.id = l.dosagem_id)))
          WHERE (l.usina_id IS NOT NULL)
        UNION ALL
         SELECT rap_ajuste_estoque.tenant_id,
            rap_ajuste_estoque.obra_id,
            rap_ajuste_estoque.usina_id,
            rap_ajuste_estoque.quantidade_m3 AS delta
           FROM public.rap_ajuste_estoque
        )
 SELECT m.tenant_id,
    m.obra_id,
    m.usina_id,
    u.nome AS usina_nome,
    sum(m.delta) AS saldo_m3
   FROM (movimentos m
     JOIN public.usina u ON ((u.id = m.usina_id)))
  GROUP BY m.tenant_id, m.obra_id, m.usina_id, u.nome;




--
-- Name: vw_estoque_tanque_saldo; Type: VIEW; Schema: public; Owner: -
--

CREATE VIEW public.vw_estoque_tanque_saldo WITH (security_invoker='true') AS
 WITH movimentos AS (
         SELECT nota_fiscal.tanque_id,
            nota_fiscal.quantidade_t AS delta
           FROM public.nota_fiscal
          WHERE (nota_fiscal.tanque_id IS NOT NULL)
        UNION ALL
         SELECT ligante_ajuste_estoque.tanque_id,
            ligante_ajuste_estoque.quantidade_t AS delta
           FROM public.ligante_ajuste_estoque
          WHERE (ligante_ajuste_estoque.tanque_id IS NOT NULL)
        )
 SELECT t.id AS tanque_id,
    t.tenant_id,
    t.obra_id,
    t.usina_id,
    u.nome AS usina_nome,
    t.codigo,
    t.ligante_id,
    li.nome AS ligante_nome,
    li.codigo AS ligante_codigo,
    t.capacidade_m3,
    t.densidade_estoque_kgm3,
    t.ativo,
    COALESCE(sum(m.delta), (0)::numeric) AS saldo_t,
        CASE
            WHEN (t.densidade_estoque_kgm3 IS NOT NULL) THEN ((COALESCE(sum(m.delta), (0)::numeric) * (1000)::numeric) / t.densidade_estoque_kgm3)
            ELSE NULL::numeric
        END AS nivel_m3
   FROM (((public.tanque_ligante t
     JOIN public.usina u ON ((u.id = t.usina_id)))
     JOIN public.ligante li ON ((li.id = t.ligante_id)))
     LEFT JOIN movimentos m ON ((m.tanque_id = t.id)))
  GROUP BY t.id, t.tenant_id, t.obra_id, t.usina_id, u.nome, t.codigo, t.ligante_id, li.nome, li.codigo, t.capacidade_m3, t.densidade_estoque_kgm3, t.ativo;




--
-- Name: vw_kpi_cep; Type: VIEW; Schema: public; Owner: -
--

CREATE VIEW public.vw_kpi_cep WITH (security_invoker='true') AS
 SELECT e.tenant_id,
    e.obra_id,
    NULL::text AS fe_code,
    fp.parametro,
    (date_trunc('month'::text, e.data))::date AS mes,
    round(avg(((e.resultado ->> 'valor'::text))::numeric), 4) AS media,
    round(stddev_samp(((e.resultado ->> 'valor'::text))::numeric), 4) AS desvio,
    (count(*))::integer AS n_amostras
   FROM (public.ensaio e
     CROSS JOIN LATERAL ( SELECT
                CASE lower(e.tipo)
                    WHEN 'teor_de_ligante'::text THEN 'teor_betume'::text
                    WHEN 'grau_compactacao'::text THEN 'grau_compactacao'::text
                    ELSE NULL::text
                END AS parametro) fp)
  WHERE ((fp.parametro IS NOT NULL) AND (e.obra_id IS NOT NULL) AND ((e.resultado ->> 'valor'::text) ~ '^-?[0-9]+(\.[0-9]+)?$'::text))
  GROUP BY e.tenant_id, e.obra_id, fp.parametro, ((date_trunc('month'::text, e.data))::date);




--
-- Name: vw_kpi_cumprimento; Type: VIEW; Schema: public; Owner: -
--

CREATE VIEW public.vw_kpi_cumprimento WITH (security_invoker='true') AS
 SELECT f.tenant_id,
    f.obra_id,
    f.familia,
    f.fe_code,
    (date_trunc('month'::text, (f.data_ensaio)::timestamp with time zone))::date AS mes,
    count(*) FILTER (WHERE (f.status = ANY (ARRAY['validado'::text, 'reprovado'::text, 'repetido'::text]))) AS realizados,
    count(*) FILTER (WHERE (f.status = ANY (ARRAY['rascunho'::text, 'em_coleta'::text, 'em_ensaio'::text]))) AS pendentes,
    count(*) AS total,
    COALESCE(pqm.meta_mensal, 0) AS meta_mensal,
        CASE
            WHEN (COALESCE(pqm.meta_mensal, 0) = 0) THEN NULL::numeric
            ELSE round((((count(*) FILTER (WHERE (f.status = ANY (ARRAY['validado'::text, 'reprovado'::text, 'repetido'::text]))))::numeric / (pqm.meta_mensal)::numeric) * (100)::numeric), 2)
        END AS cumprimento_pct
   FROM (public.ficha_en_saio f
     LEFT JOIN public.plano_qualidade_meta pqm ON (((pqm.obra_id = f.obra_id) AND (pqm.fe_code = f.fe_code) AND (pqm.mes = (date_trunc('month'::text, (f.data_ensaio)::timestamp with time zone))::date))))
  WHERE (f.excluido_em IS NULL)
  GROUP BY f.tenant_id, f.obra_id, f.familia, f.fe_code, ((date_trunc('month'::text, (f.data_ensaio)::timestamp with time zone))::date), pqm.meta_mensal;


--
-- Name: VIEW vw_kpi_cumprimento; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON VIEW public.vw_kpi_cumprimento IS 'KPI cumprimento: real vs meta mensal por FE/obra. realizados = status validado|reprovado|repetido. meta_mensal vem de plano_qualidade_meta (cadastro admin). cumprimento_pct NULL quando meta = 0 (não cadastrada).';


--
-- Name: vw_kpi_fp_medio; Type: VIEW; Schema: public; Owner: -
--

CREATE VIEW public.vw_kpi_fp_medio WITH (security_invoker='true') AS
 SELECT tenant_id,
    obra_id,
    'misturas_asfalticas'::text AS familia,
    NULL::text AS fe_code,
    (date_trunc('month'::text, (data_usinagem)::timestamp with time zone))::date AS mes,
    round(avg(fp_calculado), 3) AS fp_medio,
    (count(*))::integer AS lotos_no_periodo
   FROM public.lote_usinagem l
  WHERE (fp_calculado IS NOT NULL)
  GROUP BY tenant_id, obra_id, ((date_trunc('month'::text, (data_usinagem)::timestamp with time zone))::date);




--
-- Name: vw_kpi_repeticoes; Type: VIEW; Schema: public; Owner: -
--

CREATE VIEW public.vw_kpi_repeticoes WITH (security_invoker='true') AS
 SELECT tenant_id,
    obra_id,
    familia,
    fe_code,
    (date_trunc('month'::text, (data_ensaio)::timestamp with time zone))::date AS mes,
    count(*) FILTER (WHERE ((status = 'repetido'::text) OR (parecer = 'repetir'::text))) AS repeticoes,
    count(*) AS total,
        CASE
            WHEN (count(*) = 0) THEN NULL::numeric
            ELSE round((((count(*) FILTER (WHERE ((status = 'repetido'::text) OR (parecer = 'repetir'::text))))::numeric / (count(*))::numeric) * (100)::numeric), 2)
        END AS repeticao_pct
   FROM public.ficha_en_saio f
  WHERE (excluido_em IS NULL)
  GROUP BY tenant_id, obra_id, familia, fe_code, ((date_trunc('month'::text, (data_ensaio)::timestamp with time zone))::date);


--
-- Name: VIEW vw_kpi_repeticoes; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON VIEW public.vw_kpi_repeticoes IS 'KPI repetições: count fichas re-ensaiadas por FE/mês. Alta taxa sugere problema de processo ou qualidade da matéria-prima.';


--
-- Name: vw_kpi_taxa_nc; Type: VIEW; Schema: public; Owner: -
--

CREATE VIEW public.vw_kpi_taxa_nc WITH (security_invoker='true') AS
 SELECT tenant_id,
    obra_id,
    familia,
    fe_code,
    (date_trunc('month'::text, (data_ensaio)::timestamp with time zone))::date AS mes,
    count(*) FILTER (WHERE (parecer = 'reprovado'::text)) AS nc_count,
    count(*) FILTER (WHERE (parecer = ANY (ARRAY['aprovado'::text, 'reprovado'::text, 'repetir'::text]))) AS avaliados,
        CASE
            WHEN (count(*) FILTER (WHERE (parecer = ANY (ARRAY['aprovado'::text, 'reprovado'::text, 'repetir'::text]))) = 0) THEN NULL::numeric
            ELSE round((((count(*) FILTER (WHERE (parecer = 'reprovado'::text)))::numeric / (count(*) FILTER (WHERE (parecer = ANY (ARRAY['aprovado'::text, 'reprovado'::text, 'repetir'::text]))))::numeric) * (100)::numeric), 2)
        END AS taxa_nc_pct
   FROM public.ficha_en_saio f
  WHERE (excluido_em IS NULL)
  GROUP BY tenant_id, obra_id, familia, fe_code, ((date_trunc('month'::text, (data_ensaio)::timestamp with time zone))::date);


--
-- Name: VIEW vw_kpi_taxa_nc; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON VIEW public.vw_kpi_taxa_nc IS 'KPI taxa não-conformidade: % fichas reprovadas sobre avaliadas. NULL quando ainda não há avaliadas no mês.';


--
-- Name: vw_kpi_tempo_medio; Type: VIEW; Schema: public; Owner: -
--

CREATE VIEW public.vw_kpi_tempo_medio WITH (security_invoker='true') AS
 SELECT tenant_id,
    obra_id,
    familia,
    fe_code,
    (date_trunc('month'::text, (data_ensaio)::timestamp with time zone))::date AS mes,
    round(avg(
        CASE
            WHEN (validado_em IS NOT NULL) THEN (EXTRACT(epoch FROM (validado_em - (data_coleta)::timestamp with time zone)) / 86400.0)
            ELSE NULL::numeric
        END), 2) AS tempo_medio_dias,
    count(*) FILTER (WHERE (validado_em IS NOT NULL)) AS validadas_no_periodo
   FROM public.ficha_en_saio f
  WHERE (excluido_em IS NULL)
  GROUP BY tenant_id, obra_id, familia, fe_code, ((date_trunc('month'::text, (data_ensaio)::timestamp with time zone))::date);


--
-- Name: VIEW vw_kpi_tempo_medio; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON VIEW public.vw_kpi_tempo_medio IS 'KPI tempo médio (coleta→validação) em dias. NULL quando nenhuma ficha foi validada no mês.';


--
-- Name: vw_minhas_tarefas; Type: VIEW; Schema: public; Owner: -
--

CREATE VIEW public.vw_minhas_tarefas WITH (security_invoker='true') AS
 SELECT t.id,
    t.tenant_id,
    t.obra_id,
    t.titulo,
    t.descricao,
    t.status,
    t.prioridade,
    t.origem_tipo,
    t.origem_id,
    t.origem_href,
    t.data_inicio_planejada,
    t.data_fim_planejada,
    t.data_conclusao,
    t.concluida_por,
    t.criado_por,
    t.criado_em,
    t.atualizado_em,
    a.papel AS meu_papel,
    t.posicao,
    t.numero,
    t.etapa_nc
   FROM (public.tarefa t
     JOIN public.tarefa_atribuicao a ON (((a.tarefa_id = t.id) AND (a.user_id = auth.uid()) AND (a.removido_em IS NULL))))
  WHERE (t.excluido_em IS NULL);


--
-- Name: vw_pilha_ultimo_levantamento; Type: VIEW; Schema: public; Owner: -
--

CREATE VIEW public.vw_pilha_ultimo_levantamento WITH (security_invoker='true') AS
 SELECT DISTINCT ON (pilha_id) pilha_id,
    tenant_id,
    obra_id,
    volume_m3,
    densidade,
    contaminacao,
    data
   FROM public.levantamento_rap
  ORDER BY pilha_id, data DESC, criado_em DESC;




--
-- Name: vw_saida_volume_obra; Type: VIEW; Schema: public; Owner: -
--

CREATE VIEW public.vw_saida_volume_obra WITH (security_invoker='true') AS
 SELECT tenant_id,
    lote_id,
    obra_id,
    sum(peso_t) AS quantidade_t
   FROM public.saida_carga s
  WHERE (status <> 'cancelada'::text)
  GROUP BY tenant_id, lote_id, obra_id;




--
-- Name: vw_tarefas_obra; Type: VIEW; Schema: public; Owner: -
--

CREATE VIEW public.vw_tarefas_obra WITH (security_invoker='true') AS
 SELECT id,
    tenant_id,
    obra_id,
    titulo,
    descricao,
    status,
    prioridade,
    origem_tipo,
    origem_id,
    origem_href,
    data_inicio_planejada,
    data_fim_planejada,
    data_conclusao,
    concluida_por,
    criado_por,
    criado_em,
    atualizado_em,
    ( SELECT count(*) AS count
           FROM public.tarefa_atribuicao a
          WHERE ((a.tarefa_id = t.id) AND (a.removido_em IS NULL) AND (a.papel = 'responsavel'::text))) AS qtd_responsaveis,
    ( SELECT count(*) AS count
           FROM public.tarefa_atribuicao a
          WHERE ((a.tarefa_id = t.id) AND (a.removido_em IS NULL) AND (a.papel = 'apoio'::text))) AS qtd_apoios,
    posicao,
    numero,
    etapa_nc
   FROM public.tarefa t
  WHERE (excluido_em IS NULL);


--
-- Name: aceite_termos aceite_termos_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.aceite_termos
    ADD CONSTRAINT aceite_termos_pkey PRIMARY KEY (id);


--
-- Name: aceite_termos aceite_termos_user_tenant_politica_uk; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.aceite_termos
    ADD CONSTRAINT aceite_termos_user_tenant_politica_uk UNIQUE (user_id, tenant_id, politica_versao);


--
-- Name: amostra amostra_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.amostra
    ADD CONSTRAINT amostra_pkey PRIMARY KEY (id);


--
-- Name: amostra amostra_tenant_id_codigo_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.amostra
    ADD CONSTRAINT amostra_tenant_id_codigo_key UNIQUE (tenant_id, codigo);


--
-- Name: anexo anexo_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.anexo
    ADD CONSTRAINT anexo_pkey PRIMARY KEY (id);


--
-- Name: aplicacao_cbuq aplicacao_cbuq_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.aplicacao_cbuq
    ADD CONSTRAINT aplicacao_cbuq_pkey PRIMARY KEY (id);


--
-- Name: app_user app_user_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.app_user
    ADD CONSTRAINT app_user_pkey PRIMARY KEY (id);


--
-- Name: auditoria auditoria_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.auditoria
    ADD CONSTRAINT auditoria_pkey PRIMARY KEY (id);


--
-- Name: caminhao_foto caminhao_foto_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.caminhao_foto
    ADD CONSTRAINT caminhao_foto_pkey PRIMARY KEY (id);


--
-- Name: caminhao_foto caminhao_foto_unica; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.caminhao_foto
    ADD CONSTRAINT caminhao_foto_unica UNIQUE (caminhao_id, angulo);


--
-- Name: caminhao_motorista caminhao_motorista_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.caminhao_motorista
    ADD CONSTRAINT caminhao_motorista_pkey PRIMARY KEY (caminhao_id);


--
-- Name: caminhao caminhao_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.caminhao
    ADD CONSTRAINT caminhao_pkey PRIMARY KEY (id);


--
-- Name: conta_cancelada conta_cancelada_email_hmac_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.conta_cancelada
    ADD CONSTRAINT conta_cancelada_email_hmac_key UNIQUE (email_hmac);


--
-- Name: conta_cancelada conta_cancelada_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.conta_cancelada
    ADD CONSTRAINT conta_cancelada_pkey PRIMARY KEY (user_id);


--
-- Name: corpo_prova corpo_prova_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.corpo_prova
    ADD CONSTRAINT corpo_prova_pkey PRIMARY KEY (id);


--
-- Name: descarga_carga descarga_carga_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.descarga_carga
    ADD CONSTRAINT descarga_carga_pkey PRIMARY KEY (id);


--
-- Name: empreiteira empreiteira_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.empreiteira
    ADD CONSTRAINT empreiteira_pkey PRIMARY KEY (id);


--
-- Name: empreiteira empreiteira_tenant_id_cnpj_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.empreiteira
    ADD CONSTRAINT empreiteira_tenant_id_cnpj_key UNIQUE (tenant_id, cnpj);


--
-- Name: ensaio_campo ensaio_campo_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.ensaio_campo
    ADD CONSTRAINT ensaio_campo_pkey PRIMARY KEY (id);


--
-- Name: ensaio_equipamento ensaio_equipamento_ensaio_id_equipamento_id_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.ensaio_equipamento
    ADD CONSTRAINT ensaio_equipamento_ensaio_id_equipamento_id_key UNIQUE (ensaio_id, equipamento_id);


--
-- Name: ensaio_equipamento ensaio_equipamento_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.ensaio_equipamento
    ADD CONSTRAINT ensaio_equipamento_pkey PRIMARY KEY (id);


--
-- Name: ensaio ensaio_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.ensaio
    ADD CONSTRAINT ensaio_pkey PRIMARY KEY (id);


--
-- Name: equipamento equipamento_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.equipamento
    ADD CONSTRAINT equipamento_pkey PRIMARY KEY (id);


--
-- Name: equipamento equipamento_tenant_id_codigo_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.equipamento
    ADD CONSTRAINT equipamento_tenant_id_codigo_key UNIQUE (tenant_id, codigo);


--
-- Name: equipamento_tipo_ensaio equipamento_tipo_ensaio_equipamento_id_tipo_ensaio_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.equipamento_tipo_ensaio
    ADD CONSTRAINT equipamento_tipo_ensaio_equipamento_id_tipo_ensaio_key UNIQUE (equipamento_id, tipo_ensaio);


--
-- Name: equipamento_tipo_ensaio equipamento_tipo_ensaio_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.equipamento_tipo_ensaio
    ADD CONSTRAINT equipamento_tipo_ensaio_pkey PRIMARY KEY (id);


--
-- Name: estoque_pilha estoque_pilha_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.estoque_pilha
    ADD CONSTRAINT estoque_pilha_pkey PRIMARY KEY (id);


--
-- Name: estudo_concreto estudo_concreto_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.estudo_concreto
    ADD CONSTRAINT estudo_concreto_pkey PRIMARY KEY (id);


--
-- Name: estudo_concreto estudo_concreto_project_id_numero_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.estudo_concreto
    ADD CONSTRAINT estudo_concreto_project_id_numero_key UNIQUE (project_id, numero);


--
-- Name: estudo_solo estudo_solo_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.estudo_solo
    ADD CONSTRAINT estudo_solo_pkey PRIMARY KEY (id);


--
-- Name: estudo_solo estudo_solo_project_id_numero_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.estudo_solo
    ADD CONSTRAINT estudo_solo_project_id_numero_key UNIQUE (project_id, numero);


--
-- Name: etapa_obra etapa_obra_obra_id_nome_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.etapa_obra
    ADD CONSTRAINT etapa_obra_obra_id_nome_key UNIQUE (obra_id, nome);


--
-- Name: etapa_obra etapa_obra_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.etapa_obra
    ADD CONSTRAINT etapa_obra_pkey PRIMARY KEY (id);


--
-- Name: fe_habilitada fe_habilitada_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.fe_habilitada
    ADD CONSTRAINT fe_habilitada_pkey PRIMARY KEY (id);


--
-- Name: ficha_en_saio ficha_en_saio_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.ficha_en_saio
    ADD CONSTRAINT ficha_en_saio_pkey PRIMARY KEY (id);


--
-- Name: ficha_en_saio ficha_en_saio_tenant_id_unique_id_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.ficha_en_saio
    ADD CONSTRAINT ficha_en_saio_tenant_id_unique_id_key UNIQUE (tenant_id, unique_id);


--
-- Name: ficha_en_saio_versao ficha_en_saio_versao_ficha_id_versao_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.ficha_en_saio_versao
    ADD CONSTRAINT ficha_en_saio_versao_ficha_id_versao_key UNIQUE (ficha_id, versao);


--
-- Name: ficha_en_saio_versao ficha_en_saio_versao_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.ficha_en_saio_versao
    ADD CONSTRAINT ficha_en_saio_versao_pkey PRIMARY KEY (id);


--
-- Name: ficha_equipamento ficha_equipamento_ficha_id_equipamento_id_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.ficha_equipamento
    ADD CONSTRAINT ficha_equipamento_ficha_id_equipamento_id_key UNIQUE (ficha_id, equipamento_id);


--
-- Name: ficha_equipamento ficha_equipamento_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.ficha_equipamento
    ADD CONSTRAINT ficha_equipamento_pkey PRIMARY KEY (id);


--
-- Name: fornecedor fornecedor_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.fornecedor
    ADD CONSTRAINT fornecedor_pkey PRIMARY KEY (id);


--
-- Name: fornecedor fornecedor_tenant_id_nome_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.fornecedor
    ADD CONSTRAINT fornecedor_tenant_id_nome_key UNIQUE (tenant_id, nome);


--
-- Name: foto_original_purga foto_original_purga_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.foto_original_purga
    ADD CONSTRAINT foto_original_purga_pkey PRIMARY KEY (chave);


--
-- Name: fresagem_registro fresagem_registro_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.fresagem_registro
    ADD CONSTRAINT fresagem_registro_pkey PRIMARY KEY (id);


--
-- Name: gate_regra gate_regra_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.gate_regra
    ADD CONSTRAINT gate_regra_pkey PRIMARY KEY (id);


--
-- Name: jazida_analise jazida_analise_jazida_id_revisao_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.jazida_analise
    ADD CONSTRAINT jazida_analise_jazida_id_revisao_key UNIQUE (jazida_id, revisao);


--
-- Name: jazida_analise jazida_analise_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.jazida_analise
    ADD CONSTRAINT jazida_analise_pkey PRIMARY KEY (id);


--
-- Name: jazida_etapa jazida_etapa_jazida_id_etapa_revisao_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.jazida_etapa
    ADD CONSTRAINT jazida_etapa_jazida_id_etapa_revisao_key UNIQUE (jazida_id, etapa, revisao);


--
-- Name: jazida_etapa jazida_etapa_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.jazida_etapa
    ADD CONSTRAINT jazida_etapa_pkey PRIMARY KEY (id);


--
-- Name: jazida_evidencia jazida_evidencia_jazida_id_item_key_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.jazida_evidencia
    ADD CONSTRAINT jazida_evidencia_jazida_id_item_key_key UNIQUE (jazida_id, item_key);


--
-- Name: jazida_evidencia jazida_evidencia_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.jazida_evidencia
    ADD CONSTRAINT jazida_evidencia_pkey PRIMARY KEY (id);


--
-- Name: jazida_malha jazida_malha_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.jazida_malha
    ADD CONSTRAINT jazida_malha_pkey PRIMARY KEY (id);


--
-- Name: jazida_nc jazida_nc_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.jazida_nc
    ADD CONSTRAINT jazida_nc_pkey PRIMARY KEY (id);


--
-- Name: jazida jazida_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.jazida
    ADD CONSTRAINT jazida_pkey PRIMARY KEY (id);


--
-- Name: jazida jazida_tenant_id_codigo_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.jazida
    ADD CONSTRAINT jazida_tenant_id_codigo_key UNIQUE (tenant_id, codigo);


--
-- Name: laboratorio laboratorio_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.laboratorio
    ADD CONSTRAINT laboratorio_pkey PRIMARY KEY (id);


--
-- Name: laboratorio laboratorio_tenant_id_cnpj_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.laboratorio
    ADD CONSTRAINT laboratorio_tenant_id_cnpj_key UNIQUE (tenant_id, cnpj);


--
-- Name: laboratorio_tipo_ensaio laboratorio_tipo_ensaio_laboratorio_id_tipo_ensaio_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.laboratorio_tipo_ensaio
    ADD CONSTRAINT laboratorio_tipo_ensaio_laboratorio_id_tipo_ensaio_key UNIQUE (laboratorio_id, tipo_ensaio);


--
-- Name: laboratorio_tipo_ensaio laboratorio_tipo_ensaio_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.laboratorio_tipo_ensaio
    ADD CONSTRAINT laboratorio_tipo_ensaio_pkey PRIMARY KEY (id);


--
-- Name: levantamento_rap levantamento_rap_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.levantamento_rap
    ADD CONSTRAINT levantamento_rap_pkey PRIMARY KEY (id);


--
-- Name: ligante_ajuste_estoque ligante_ajuste_estoque_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.ligante_ajuste_estoque
    ADD CONSTRAINT ligante_ajuste_estoque_pkey PRIMARY KEY (id);


--
-- Name: ligante ligante_codigo_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.ligante
    ADD CONSTRAINT ligante_codigo_key UNIQUE (codigo);


--
-- Name: ligante ligante_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.ligante
    ADD CONSTRAINT ligante_pkey PRIMARY KEY (id);


--
-- Name: limite_aceite limite_aceite_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.limite_aceite
    ADD CONSTRAINT limite_aceite_pkey PRIMARY KEY (id);


--
-- Name: limite_campo_regra limite_campo_regra_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.limite_campo_regra
    ADD CONSTRAINT limite_campo_regra_pkey PRIMARY KEY (tipo, campo);


--
-- Name: limite_tentativa limite_tentativa_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.limite_tentativa
    ADD CONSTRAINT limite_tentativa_pkey PRIMARY KEY (chave);


--
-- Name: local_entrega local_entrega_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.local_entrega
    ADD CONSTRAINT local_entrega_pkey PRIMARY KEY (id);


--
-- Name: lote_concessao lote_concessao_id_projeto_uk; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.lote_concessao
    ADD CONSTRAINT lote_concessao_id_projeto_uk UNIQUE (id, projeto_id);


--
-- Name: lote_concessao lote_concessao_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.lote_concessao
    ADD CONSTRAINT lote_concessao_pkey PRIMARY KEY (id);


--
-- Name: lote_concessao lote_concessao_tenant_id_projeto_id_codigo_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.lote_concessao
    ADD CONSTRAINT lote_concessao_tenant_id_projeto_id_codigo_key UNIQUE (tenant_id, projeto_id, codigo);


--
-- Name: lote_faixa lote_faixa_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.lote_faixa
    ADD CONSTRAINT lote_faixa_pkey PRIMARY KEY (id);


--
-- Name: lote_faixa lote_faixa_sem_sobreposicao; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.lote_faixa
    ADD CONSTRAINT lote_faixa_sem_sobreposicao EXCLUDE USING gist (projeto_id WITH =, rodovia WITH =, numrange(km_inicial, km_final, '[)'::text) WITH &&);


--
-- Name: lote_usinagem lote_usinagem_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.lote_usinagem
    ADD CONSTRAINT lote_usinagem_pkey PRIMARY KEY (id);


--
-- Name: malha_cota malha_cota_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.malha_cota
    ADD CONSTRAINT malha_cota_pkey PRIMARY KEY (id);


--
-- Name: malha_cota malha_cota_uk; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.malha_cota
    ADD CONSTRAINT malha_cota_uk UNIQUE (malha_marco_id, fonte);


--
-- Name: malha_marco malha_marco_endereco_uk; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.malha_marco
    ADD CONSTRAINT malha_marco_endereco_uk UNIQUE (projeto_id, rodovia, km);


--
-- Name: malha_marco malha_marco_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.malha_marco
    ADD CONSTRAINT malha_marco_pkey PRIMARY KEY (id);


--
-- Name: material_petreo_padrao material_petreo_padrao_codigo_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.material_petreo_padrao
    ADD CONSTRAINT material_petreo_padrao_codigo_key UNIQUE (codigo);


--
-- Name: material_petreo_padrao material_petreo_padrao_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.material_petreo_padrao
    ADD CONSTRAINT material_petreo_padrao_pkey PRIMARY KEY (id);


--
-- Name: nota_fiscal nota_fiscal_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.nota_fiscal
    ADD CONSTRAINT nota_fiscal_pkey PRIMARY KEY (id);


--
-- Name: obra_empreiteira obra_empreiteira_obra_id_empreiteira_id_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.obra_empreiteira
    ADD CONSTRAINT obra_empreiteira_obra_id_empreiteira_id_key UNIQUE (obra_id, empreiteira_id);


--
-- Name: obra_empreiteira obra_empreiteira_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.obra_empreiteira
    ADD CONSTRAINT obra_empreiteira_pkey PRIMARY KEY (id);


--
-- Name: obra_faixa obra_faixa_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.obra_faixa
    ADD CONSTRAINT obra_faixa_pkey PRIMARY KEY (id);


--
-- Name: obra obra_id_projeto_uk; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.obra
    ADD CONSTRAINT obra_id_projeto_uk UNIQUE (id, projeto_id);


--
-- Name: obra_laboratorio obra_laboratorio_obra_id_laboratorio_id_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.obra_laboratorio
    ADD CONSTRAINT obra_laboratorio_obra_id_laboratorio_id_key UNIQUE (obra_id, laboratorio_id);


--
-- Name: obra_laboratorio obra_laboratorio_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.obra_laboratorio
    ADD CONSTRAINT obra_laboratorio_pkey PRIMARY KEY (id);


--
-- Name: obra_nome_backup_t210 obra_nome_backup_t210_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.obra_nome_backup_t210
    ADD CONSTRAINT obra_nome_backup_t210_pkey PRIMARY KEY (obra_id);


--
-- Name: obra_nome_backup_t211 obra_nome_backup_t211_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.obra_nome_backup_t211
    ADD CONSTRAINT obra_nome_backup_t211_pkey PRIMARY KEY (obra_id);


--
-- Name: obra_nome_backup_t282 obra_nome_backup_t282_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.obra_nome_backup_t282
    ADD CONSTRAINT obra_nome_backup_t282_pkey PRIMARY KEY (obra_id);


--
-- Name: obra obra_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.obra
    ADD CONSTRAINT obra_pkey PRIMARY KEY (id);


--
-- Name: obra obra_tenant_id_projeto_id_codigo_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.obra
    ADD CONSTRAINT obra_tenant_id_projeto_id_codigo_key UNIQUE (tenant_id, projeto_id, codigo);


--
-- Name: pavimento_camada pavimento_camada_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.pavimento_camada
    ADD CONSTRAINT pavimento_camada_pkey PRIMARY KEY (id);


--
-- Name: pavimento_camada_tipo pavimento_camada_tipo_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.pavimento_camada_tipo
    ADD CONSTRAINT pavimento_camada_tipo_pkey PRIMARY KEY (id);


--
-- Name: pavimento_camada_tipo pavimento_camada_tipo_tenant_id_grupo_nome_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.pavimento_camada_tipo
    ADD CONSTRAINT pavimento_camada_tipo_tenant_id_grupo_nome_key UNIQUE (tenant_id, grupo, nome);


--
-- Name: pavimento_dimensionamento pavimento_dimensionamento_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.pavimento_dimensionamento
    ADD CONSTRAINT pavimento_dimensionamento_pkey PRIMARY KEY (id);


--
-- Name: periodo_medicao periodo_medicao_obra_id_empreiteira_id_mes_referencia_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.periodo_medicao
    ADD CONSTRAINT periodo_medicao_obra_id_empreiteira_id_mes_referencia_key UNIQUE (obra_id, empreiteira_id, mes_referencia);


--
-- Name: periodo_medicao periodo_medicao_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.periodo_medicao
    ADD CONSTRAINT periodo_medicao_pkey PRIMARY KEY (id);


--
-- Name: plano_controle_tecnologico plano_controle_tecnologico_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.plano_controle_tecnologico
    ADD CONSTRAINT plano_controle_tecnologico_pkey PRIMARY KEY (id);


--
-- Name: plano_qualidade_meta plano_qualidade_meta_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.plano_qualidade_meta
    ADD CONSTRAINT plano_qualidade_meta_pkey PRIMARY KEY (id);


--
-- Name: platform_admin platform_admin_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.platform_admin
    ADD CONSTRAINT platform_admin_pkey PRIMARY KEY (id);


--
-- Name: platform_assuncao platform_assuncao_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.platform_assuncao
    ADD CONSTRAINT platform_assuncao_pkey PRIMARY KEY (id);


--
-- Name: ponto_coleta_camada ponto_coleta_camada_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.ponto_coleta_camada
    ADD CONSTRAINT ponto_coleta_camada_pkey PRIMARY KEY (id);


--
-- Name: ponto_coleta_camada ponto_coleta_camada_ponto_coleta_id_ordem_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.ponto_coleta_camada
    ADD CONSTRAINT ponto_coleta_camada_ponto_coleta_id_ordem_key UNIQUE (ponto_coleta_id, ordem);


--
-- Name: ponto_coleta_foto ponto_coleta_foto_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.ponto_coleta_foto
    ADD CONSTRAINT ponto_coleta_foto_pkey PRIMARY KEY (id);


--
-- Name: ponto_coleta ponto_coleta_jazida_id_codigo_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.ponto_coleta
    ADD CONSTRAINT ponto_coleta_jazida_id_codigo_key UNIQUE (jazida_id, codigo);


--
-- Name: ponto_coleta ponto_coleta_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.ponto_coleta
    ADD CONSTRAINT ponto_coleta_pkey PRIMARY KEY (id);


--
-- Name: producao_etapa producao_etapa_periodo_medicao_id_trecho_id_etapa_servico_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.producao_etapa
    ADD CONSTRAINT producao_etapa_periodo_medicao_id_trecho_id_etapa_servico_key UNIQUE (periodo_medicao_id, trecho_id, etapa_servico);


--
-- Name: producao_etapa producao_etapa_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.producao_etapa
    ADD CONSTRAINT producao_etapa_pkey PRIMARY KEY (id);


--
-- Name: projeto_dosagem_componente projeto_dosagem_componente_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.projeto_dosagem_componente
    ADD CONSTRAINT projeto_dosagem_componente_pkey PRIMARY KEY (id);


--
-- Name: projeto_dosagem_curva projeto_dosagem_curva_dosagem_id_peneira_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.projeto_dosagem_curva
    ADD CONSTRAINT projeto_dosagem_curva_dosagem_id_peneira_key UNIQUE (dosagem_id, peneira);


--
-- Name: projeto_dosagem_curva projeto_dosagem_curva_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.projeto_dosagem_curva
    ADD CONSTRAINT projeto_dosagem_curva_pkey PRIMARY KEY (id);


--
-- Name: projeto_dosagem projeto_dosagem_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.projeto_dosagem
    ADD CONSTRAINT projeto_dosagem_pkey PRIMARY KEY (id);


--
-- Name: projeto_dosagem projeto_dosagem_project_id_numero_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.projeto_dosagem
    ADD CONSTRAINT projeto_dosagem_project_id_numero_key UNIQUE (project_id, numero);


--
-- Name: projeto_membership projeto_membership_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.projeto_membership
    ADD CONSTRAINT projeto_membership_pkey PRIMARY KEY (user_id, projeto_id);


--
-- Name: projeto projeto_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.projeto
    ADD CONSTRAINT projeto_pkey PRIMARY KEY (id);


--
-- Name: projeto projeto_tenant_id_codigo_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.projeto
    ADD CONSTRAINT projeto_tenant_id_codigo_key UNIQUE (tenant_id, codigo);


--
-- Name: rap_ajuste_estoque rap_ajuste_estoque_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.rap_ajuste_estoque
    ADD CONSTRAINT rap_ajuste_estoque_pkey PRIMARY KEY (id);


--
-- Name: recalculo_job recalculo_job_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.recalculo_job
    ADD CONSTRAINT recalculo_job_pkey PRIMARY KEY (id);


--
-- Name: rota_transporte rota_transporte_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.rota_transporte
    ADD CONSTRAINT rota_transporte_pkey PRIMARY KEY (id);


--
-- Name: saida_carga_motorista saida_carga_motorista_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.saida_carga_motorista
    ADD CONSTRAINT saida_carga_motorista_pkey PRIMARY KEY (saida_id);


--
-- Name: saida_carga saida_carga_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.saida_carga
    ADD CONSTRAINT saida_carga_pkey PRIMARY KEY (id);


--
-- Name: segmento segmento_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.segmento
    ADD CONSTRAINT segmento_pkey PRIMARY KEY (id);


--
-- Name: sondagem_anexo sondagem_anexo_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.sondagem_anexo
    ADD CONSTRAINT sondagem_anexo_pkey PRIMARY KEY (id);


--
-- Name: sondagem_anexo sondagem_anexo_storage_key_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.sondagem_anexo
    ADD CONSTRAINT sondagem_anexo_storage_key_key UNIQUE (storage_key);


--
-- Name: sondagem_camada sondagem_camada_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.sondagem_camada
    ADD CONSTRAINT sondagem_camada_pkey PRIMARY KEY (id);


--
-- Name: sondagem_dcp sondagem_dcp_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.sondagem_dcp
    ADD CONSTRAINT sondagem_dcp_pkey PRIMARY KEY (id);


--
-- Name: sondagem_dcp sondagem_dcp_prof_uk; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.sondagem_dcp
    ADD CONSTRAINT sondagem_dcp_prof_uk UNIQUE (sondagem_id, prof_mm);


--
-- Name: sondagem sondagem_id_projeto_uk; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.sondagem
    ADD CONSTRAINT sondagem_id_projeto_uk UNIQUE (id, projeto_id);


--
-- Name: sondagem_lavagem sondagem_lavagem_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.sondagem_lavagem
    ADD CONSTRAINT sondagem_lavagem_pkey PRIMARY KEY (id);


--
-- Name: sondagem_manobra sondagem_manobra_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.sondagem_manobra
    ADD CONSTRAINT sondagem_manobra_pkey PRIMARY KEY (id);


--
-- Name: sondagem_na sondagem_na_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.sondagem_na
    ADD CONSTRAINT sondagem_na_pkey PRIMARY KEY (id);


--
-- Name: sondagem sondagem_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.sondagem
    ADD CONSTRAINT sondagem_pkey PRIMARY KEY (id);


--
-- Name: sondagem_spt sondagem_spt_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.sondagem_spt
    ADD CONSTRAINT sondagem_spt_pkey PRIMARY KEY (id);


--
-- Name: sondagem_spt sondagem_spt_prof_uk; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.sondagem_spt
    ADD CONSTRAINT sondagem_spt_prof_uk UNIQUE (sondagem_id, prof_m);


--
-- Name: sondagem_unidade sondagem_unidade_codigo_uk; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.sondagem_unidade
    ADD CONSTRAINT sondagem_unidade_codigo_uk UNIQUE (projeto_id, codigo);


--
-- Name: sondagem_unidade sondagem_unidade_id_projeto_uk; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.sondagem_unidade
    ADD CONSTRAINT sondagem_unidade_id_projeto_uk UNIQUE (id, projeto_id);


--
-- Name: sondagem_unidade sondagem_unidade_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.sondagem_unidade
    ADD CONSTRAINT sondagem_unidade_pkey PRIMARY KEY (id);


--
-- Name: sp_credencial sp_credencial_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.sp_credencial
    ADD CONSTRAINT sp_credencial_pkey PRIMARY KEY (id);


--
-- Name: spot_check_acesso spot_check_acesso_obra_id_user_id_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.spot_check_acesso
    ADD CONSTRAINT spot_check_acesso_obra_id_user_id_key UNIQUE (obra_id, user_id);


--
-- Name: spot_check_acesso spot_check_acesso_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.spot_check_acesso
    ADD CONSTRAINT spot_check_acesso_pkey PRIMARY KEY (id);


--
-- Name: tanque_ligante tanque_ligante_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.tanque_ligante
    ADD CONSTRAINT tanque_ligante_pkey PRIMARY KEY (id);


--
-- Name: tanque_ligante tanque_ligante_usina_id_codigo_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.tanque_ligante
    ADD CONSTRAINT tanque_ligante_usina_id_codigo_key UNIQUE (usina_id, codigo);


--
-- Name: tarefa_atribuicao tarefa_atribuicao_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.tarefa_atribuicao
    ADD CONSTRAINT tarefa_atribuicao_pkey PRIMARY KEY (tarefa_id, user_id);


--
-- Name: tarefa_comentario tarefa_comentario_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.tarefa_comentario
    ADD CONSTRAINT tarefa_comentario_pkey PRIMARY KEY (id);


--
-- Name: tarefa_ficha tarefa_ficha_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.tarefa_ficha
    ADD CONSTRAINT tarefa_ficha_pkey PRIMARY KEY (id);


--
-- Name: tarefa_ficha tarefa_ficha_tarefa_id_ficha_id_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.tarefa_ficha
    ADD CONSTRAINT tarefa_ficha_tarefa_id_ficha_id_key UNIQUE (tarefa_id, ficha_id);


--
-- Name: tarefa_nc tarefa_nc_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.tarefa_nc
    ADD CONSTRAINT tarefa_nc_pkey PRIMARY KEY (tarefa_id);


--
-- Name: tarefa tarefa_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.tarefa
    ADD CONSTRAINT tarefa_pkey PRIMARY KEY (id);


--
-- Name: tarefa_subtarefa tarefa_subtarefa_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.tarefa_subtarefa
    ADD CONSTRAINT tarefa_subtarefa_pkey PRIMARY KEY (id);


--
-- Name: tarefa_subtarefa tarefa_subtarefa_tarefa_id_ordem_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.tarefa_subtarefa
    ADD CONSTRAINT tarefa_subtarefa_tarefa_id_ordem_key UNIQUE (tarefa_id, ordem);


--
-- Name: tenant tenant_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.tenant
    ADD CONSTRAINT tenant_pkey PRIMARY KEY (id);


--
-- Name: tenant_politica_privacidade tenant_politica_privacidade_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.tenant_politica_privacidade
    ADD CONSTRAINT tenant_politica_privacidade_pkey PRIMARY KEY (id);


--
-- Name: tenant tenant_slug_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.tenant
    ADD CONSTRAINT tenant_slug_key UNIQUE (slug);


--
-- Name: tipo_obra_cliente tipo_obra_cliente_codigo_uk; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.tipo_obra_cliente
    ADD CONSTRAINT tipo_obra_cliente_codigo_uk UNIQUE (tenant_id, codigo);


--
-- Name: tipo_obra_cliente tipo_obra_cliente_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.tipo_obra_cliente
    ADD CONSTRAINT tipo_obra_cliente_pkey PRIMARY KEY (id);


--
-- Name: tenant_politica_privacidade tpp_tenant_versao_uk; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.tenant_politica_privacidade
    ADD CONSTRAINT tpp_tenant_versao_uk UNIQUE (tenant_id, versao);


--
-- Name: transferencia_rap transferencia_rap_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.transferencia_rap
    ADD CONSTRAINT transferencia_rap_pkey PRIMARY KEY (id);


--
-- Name: trecho_homogeneo trecho_homogeneo_codigo_uk; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.trecho_homogeneo
    ADD CONSTRAINT trecho_homogeneo_codigo_uk UNIQUE (projeto_id, codigo);


--
-- Name: trecho_homogeneo_faixa trecho_homogeneo_faixa_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.trecho_homogeneo_faixa
    ADD CONSTRAINT trecho_homogeneo_faixa_pkey PRIMARY KEY (id);


--
-- Name: trecho_homogeneo_faixa trecho_homogeneo_faixa_sem_sobreposicao; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.trecho_homogeneo_faixa
    ADD CONSTRAINT trecho_homogeneo_faixa_sem_sobreposicao EXCLUDE USING gist (projeto_id WITH =, rodovia WITH =, numrange(km_inicial, km_final, '[)'::text) WITH &&);


--
-- Name: trecho_homogeneo trecho_homogeneo_id_projeto_uk; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.trecho_homogeneo
    ADD CONSTRAINT trecho_homogeneo_id_projeto_uk UNIQUE (id, projeto_id);


--
-- Name: trecho_homogeneo trecho_homogeneo_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.trecho_homogeneo
    ADD CONSTRAINT trecho_homogeneo_pkey PRIMARY KEY (id);


--
-- Name: trecho trecho_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.trecho
    ADD CONSTRAINT trecho_pkey PRIMARY KEY (id);


--
-- Name: usina usina_coordenada_ck; Type: CHECK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE public.usina
    ADD CONSTRAINT usina_coordenada_ck CHECK ((((latitude IS NULL) AND (longitude IS NULL)) OR ((latitude IS NOT NULL) AND (longitude IS NOT NULL) AND ((latitude >= ('-90'::integer)::numeric) AND (latitude <= (90)::numeric)) AND ((longitude >= ('-180'::integer)::numeric) AND (longitude <= (180)::numeric))))) NOT VALID;




--
-- Name: usina usina_obra_id_nome_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.usina
    ADD CONSTRAINT usina_obra_id_nome_key UNIQUE (obra_id, nome);


--
-- Name: usina_obra usina_obra_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.usina_obra
    ADD CONSTRAINT usina_obra_pkey PRIMARY KEY (id);


--
-- Name: usina_obra usina_obra_usina_id_obra_id_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.usina_obra
    ADD CONSTRAINT usina_obra_usina_id_obra_id_key UNIQUE (usina_id, obra_id);


--
-- Name: usina usina_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.usina
    ADD CONSTRAINT usina_pkey PRIMARY KEY (id);


--
-- Name: ix_acbq_camada; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ix_acbq_camada ON public.aplicacao_cbuq USING btree (obra_id, camada_pavimento) WHERE ((camada_pavimento IS NOT NULL) AND (excluido_em IS NULL));


--
-- Name: ix_acbq_lote; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ix_acbq_lote ON public.aplicacao_cbuq USING btree (lote_id) WHERE (lote_id IS NOT NULL);


--
-- Name: ix_acbq_motivo; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ix_acbq_motivo ON public.aplicacao_cbuq USING btree (obra_id, motivo_aplicacao);


--
-- Name: ix_acbq_obra_data; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ix_acbq_obra_data ON public.aplicacao_cbuq USING btree (obra_id, data_aplicacao DESC);


--
-- Name: ix_acbq_periodo; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ix_acbq_periodo ON public.aplicacao_cbuq USING btree (obra_id, data_aplicacao) WHERE (excluido_em IS NULL);


--
-- Name: ix_acbq_trecho; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ix_acbq_trecho ON public.aplicacao_cbuq USING btree (trecho_id);


--
-- Name: ix_acbq_usina; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ix_acbq_usina ON public.aplicacao_cbuq USING btree (usina_id) WHERE (usina_id IS NOT NULL);


--
-- Name: ix_aceite_termos_tenant; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ix_aceite_termos_tenant ON public.aceite_termos USING btree (tenant_id);


--
-- Name: ix_amostra_camada; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ix_amostra_camada ON public.amostra USING btree (ponto_coleta_camada_id);


--
-- Name: ix_amostra_guardada; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ix_amostra_guardada ON public.amostra USING btree (ponto_coleta_camada_id) WHERE ((status = 'guardada'::text) AND (excluido_em IS NULL));


--
-- Name: ix_amostra_tenant; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ix_amostra_tenant ON public.amostra USING btree (tenant_id);


--
-- Name: ix_anexo_entidade; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ix_anexo_entidade ON public.anexo USING btree (entidade_tipo, entidade_id);


--
-- Name: ix_app_user_tenant; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ix_app_user_tenant ON public.app_user USING btree (tenant_id);


--
-- Name: ix_audit_obra; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ix_audit_obra ON public.auditoria USING btree (obra_id);


--
-- Name: ix_auditoria_entidade; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ix_auditoria_entidade ON public.auditoria USING btree (entidade_tipo, entidade_id);


--
-- Name: ix_auditoria_tenant_ts; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ix_auditoria_tenant_ts ON public.auditoria USING btree (tenant_id, ts DESC);


--
-- Name: ix_caminhao_empreiteira; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ix_caminhao_empreiteira ON public.caminhao USING btree (empreiteira_id);


--
-- Name: ix_caminhao_foto_tenant; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ix_caminhao_foto_tenant ON public.caminhao_foto USING btree (tenant_id);


--
-- Name: ix_caminhao_tenant; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ix_caminhao_tenant ON public.caminhao USING btree (tenant_id);


--
-- Name: ix_cp_conforme; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ix_cp_conforme ON public.corpo_prova USING btree (conforme) WHERE ((conforme IS NOT NULL) AND (excluido_em IS NULL));


--
-- Name: ix_cp_ensaio_campo; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ix_cp_ensaio_campo ON public.corpo_prova USING btree (ensaio_campo_id);


--
-- Name: ix_cp_tenant; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ix_cp_tenant ON public.corpo_prova USING btree (tenant_id);


--
-- Name: ix_descarga_aplicacao; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ix_descarga_aplicacao ON public.descarga_carga USING btree (aplicacao_id) WHERE (aplicacao_id IS NOT NULL);


--
-- Name: ix_descarga_conferencia; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ix_descarga_conferencia ON public.descarga_carga USING btree (obra_id) WHERE (conferencia_status = 'pendente'::text);


--
-- Name: ix_descarga_lote; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ix_descarga_lote ON public.descarga_carga USING btree (lote_id, obra_id);


--
-- Name: ix_descarga_obra; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ix_descarga_obra ON public.descarga_carga USING btree (obra_id, data_hora DESC);


--
-- Name: ix_dosagem_ligante; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ix_dosagem_ligante ON public.projeto_dosagem USING btree (ligante_id) WHERE (ligante_id IS NOT NULL);


--
-- Name: ix_dosagem_project; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ix_dosagem_project ON public.projeto_dosagem USING btree (project_id);


--
-- Name: ix_ec_aplicacao; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ix_ec_aplicacao ON public.ensaio_campo USING btree (aplicacao_id) WHERE (aplicacao_id IS NOT NULL);


--
-- Name: ix_ec_obra_data; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ix_ec_obra_data ON public.ensaio_campo USING btree (obra_id, data_ensaio DESC);


--
-- Name: ix_ec_tipo; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ix_ec_tipo ON public.ensaio_campo USING btree (obra_id, tipo_ensaio) WHERE (excluido_em IS NULL);


--
-- Name: ix_ec_trecho; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ix_ec_trecho ON public.ensaio_campo USING btree (trecho_id);


--
-- Name: ix_empreiteira_excluido; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ix_empreiteira_excluido ON public.empreiteira USING btree (excluido_em) WHERE (excluido_em IS NULL);


--
-- Name: ix_empreiteira_tenant; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ix_empreiteira_tenant ON public.empreiteira USING btree (tenant_id);


--
-- Name: ix_ensaio_data; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ix_ensaio_data ON public.ensaio USING btree (data DESC);


--
-- Name: ix_ensaio_equip_ensaio; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ix_ensaio_equip_ensaio ON public.ensaio_equipamento USING btree (ensaio_id);


--
-- Name: ix_ensaio_equip_equipamento; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ix_ensaio_equip_equipamento ON public.ensaio_equipamento USING btree (equipamento_id);


--
-- Name: ix_ensaio_familia_etapa; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ix_ensaio_familia_etapa ON public.ensaio USING btree (familia, etapa);


--
-- Name: ix_ensaio_laboratorio; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ix_ensaio_laboratorio ON public.ensaio USING btree (laboratorio_id) WHERE (laboratorio_id IS NOT NULL);


--
-- Name: ix_ensaio_obra_tipo_data; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ix_ensaio_obra_tipo_data ON public.ensaio USING btree (obra_id, tipo, data DESC) WHERE (obra_id IS NOT NULL);


--
-- Name: ix_ensaio_parecer; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ix_ensaio_parecer ON public.ensaio USING btree (parecer) WHERE (parecer IS NOT NULL);


--
-- Name: ix_ensaio_ref; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ix_ensaio_ref ON public.ensaio USING btree (ref_tipo, ref_id);


--
-- Name: ix_ensaio_tenant_obra; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ix_ensaio_tenant_obra ON public.ensaio USING btree (tenant_id, obra_id);


--
-- Name: ix_eqte_equipamento; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ix_eqte_equipamento ON public.equipamento_tipo_ensaio USING btree (equipamento_id);


--
-- Name: ix_eqte_tipo; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ix_eqte_tipo ON public.equipamento_tipo_ensaio USING btree (tipo_ensaio);


--
-- Name: ix_equipamento_excluido; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ix_equipamento_excluido ON public.equipamento USING btree (excluido_em) WHERE (excluido_em IS NULL);


--
-- Name: ix_equipamento_tenant; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ix_equipamento_tenant ON public.equipamento USING btree (tenant_id);


--
-- Name: ix_equipamento_validade; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ix_equipamento_validade ON public.equipamento USING btree (data_validade) WHERE (excluido_em IS NULL);


--
-- Name: ix_estudo_concreto_project; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ix_estudo_concreto_project ON public.estudo_concreto USING btree (project_id);


--
-- Name: ix_estudo_solo_jazida; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ix_estudo_solo_jazida ON public.estudo_solo USING btree (jazida_id) WHERE (jazida_id IS NOT NULL);


--
-- Name: ix_estudo_solo_project; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ix_estudo_solo_project ON public.estudo_solo USING btree (project_id);


--
-- Name: ix_etapa_obra_obra; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ix_etapa_obra_obra ON public.etapa_obra USING btree (obra_id) WHERE ativo;


--
-- Name: ix_fe_habilitada_tenant_obra; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ix_fe_habilitada_tenant_obra ON public.fe_habilitada USING btree (tenant_id, obra_id);


--
-- Name: ix_ficha_equip_equipamento; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ix_ficha_equip_equipamento ON public.ficha_equipamento USING btree (equipamento_id);


--
-- Name: ix_ficha_equip_ficha; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ix_ficha_equip_ficha ON public.ficha_equipamento USING btree (ficha_id);


--
-- Name: ix_ficha_excluido; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ix_ficha_excluido ON public.ficha_en_saio USING btree (excluido_em) WHERE (excluido_em IS NULL);


--
-- Name: ix_ficha_familia_data; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ix_ficha_familia_data ON public.ficha_en_saio USING btree (familia, data_ensaio DESC);


--
-- Name: ix_ficha_familia_data_kpi; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ix_ficha_familia_data_kpi ON public.ficha_en_saio USING btree (familia, data_ensaio DESC);


--
-- Name: ix_ficha_fe_variante; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ix_ficha_fe_variante ON public.ficha_en_saio USING btree (fe_code, variante);


--
-- Name: ix_ficha_fts; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ix_ficha_fts ON public.ficha_en_saio USING gin (to_tsvector('portuguese'::regconfig, ((((((((((COALESCE(unidade, ''::text) || ' '::text) || COALESCE(obra, ''::text)) || ' '::text) || COALESCE(rodovia, ''::text)) || ' '::text) || COALESCE(estaca_km, ''::text)) || ' '::text) || COALESCE(contrato, ''::text)) || ' '::text) || COALESCE(unique_id, ''::text))));


--
-- Name: ix_ficha_obra_contrato; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ix_ficha_obra_contrato ON public.ficha_en_saio USING btree (obra, contrato);


--
-- Name: ix_ficha_obra_data_kpi; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ix_ficha_obra_data_kpi ON public.ficha_en_saio USING btree (obra_id, data_ensaio DESC);


--
-- Name: ix_ficha_parecer_data_kpi; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ix_ficha_parecer_data_kpi ON public.ficha_en_saio USING btree (parecer, data_ensaio DESC) WHERE (parecer IS NOT NULL);


--
-- Name: ix_ficha_status_data; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ix_ficha_status_data ON public.ficha_en_saio USING btree (status, data_ensaio DESC);


--
-- Name: ix_ficha_status_data_kpi; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ix_ficha_status_data_kpi ON public.ficha_en_saio USING btree (status, data_ensaio DESC);


--
-- Name: ix_ficha_tenant_obra; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ix_ficha_tenant_obra ON public.ficha_en_saio USING btree (tenant_id, obra_id);


--
-- Name: ix_ficha_versao; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ix_ficha_versao ON public.ficha_en_saio_versao USING btree (ficha_id, versao);


--
-- Name: ix_ficha_vinculos; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ix_ficha_vinculos ON public.ficha_en_saio USING btree (ensaio_id, projeto_dosagem_id, lote_usinagem_id);


--
-- Name: ix_fornecedor_tenant; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ix_fornecedor_tenant ON public.fornecedor USING btree (tenant_id);


--
-- Name: ix_fresagem_ativo; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ix_fresagem_ativo ON public.fresagem_registro USING btree (obra_id) WHERE (excluido_em IS NULL);


--
-- Name: ix_fresagem_empreiteira; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ix_fresagem_empreiteira ON public.fresagem_registro USING btree (empreiteira_id);


--
-- Name: ix_fresagem_equipamento; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ix_fresagem_equipamento ON public.fresagem_registro USING btree (equipamento_id);


--
-- Name: ix_fresagem_obra; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ix_fresagem_obra ON public.fresagem_registro USING btree (obra_id);


--
-- Name: ix_fresagem_patio; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ix_fresagem_patio ON public.fresagem_registro USING btree (patio_id);


--
-- Name: ix_fresagem_tenant; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ix_fresagem_tenant ON public.fresagem_registro USING btree (tenant_id);


--
-- Name: ix_fresagem_trecho; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ix_fresagem_trecho ON public.fresagem_registro USING btree (trecho_id);


--
-- Name: ix_fresagem_usina; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ix_fresagem_usina ON public.fresagem_registro USING btree (usina_id) WHERE (usina_id IS NOT NULL);


--
-- Name: ix_gate_regra_tenant_obra; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ix_gate_regra_tenant_obra ON public.gate_regra USING btree (tenant_id, obra_id);


--
-- Name: ix_jazida_analise_jazida; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ix_jazida_analise_jazida ON public.jazida_analise USING btree (jazida_id);


--
-- Name: ix_jazida_analise_tenant; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ix_jazida_analise_tenant ON public.jazida_analise USING btree (tenant_id);


--
-- Name: ix_jazida_ativo; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ix_jazida_ativo ON public.jazida USING btree (tenant_id) WHERE ((excluido_em IS NULL) AND (ativo = true));


--
-- Name: ix_jazida_etapa_jazida; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ix_jazida_etapa_jazida ON public.jazida_etapa USING btree (jazida_id);


--
-- Name: ix_jazida_etapa_tenant; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ix_jazida_etapa_tenant ON public.jazida_etapa USING btree (tenant_id);


--
-- Name: ix_jazida_evidencia_jazida; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ix_jazida_evidencia_jazida ON public.jazida_evidencia USING btree (jazida_id);


--
-- Name: ix_jazida_evidencia_tenant; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ix_jazida_evidencia_tenant ON public.jazida_evidencia USING btree (tenant_id);


--
-- Name: ix_jazida_geom; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ix_jazida_geom ON public.jazida USING gist (geom) WHERE (geom IS NOT NULL);


--
-- Name: ix_jazida_malha_jazida; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ix_jazida_malha_jazida ON public.jazida_malha USING btree (jazida_id);


--
-- Name: ix_jazida_malha_tenant; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ix_jazida_malha_tenant ON public.jazida_malha USING btree (tenant_id);


--
-- Name: ix_jazida_nc_aberta; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ix_jazida_nc_aberta ON public.jazida_nc USING btree (jazida_id) WHERE ((excluido_em IS NULL) AND (status = 'aberta'::text));


--
-- Name: ix_jazida_nc_jazida; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ix_jazida_nc_jazida ON public.jazida_nc USING btree (jazida_id);


--
-- Name: ix_jazida_nc_tenant; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ix_jazida_nc_tenant ON public.jazida_nc USING btree (tenant_id);


--
-- Name: ix_jazida_proprietario; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ix_jazida_proprietario ON public.jazida USING btree (proprietario_id) WHERE (proprietario_id IS NOT NULL);


--
-- Name: ix_jazida_tenant; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ix_jazida_tenant ON public.jazida USING btree (tenant_id);


--
-- Name: ix_laboratorio_empreiteira; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ix_laboratorio_empreiteira ON public.laboratorio USING btree (empreiteira_id) WHERE (empreiteira_id IS NOT NULL);


--
-- Name: ix_laboratorio_excluido; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ix_laboratorio_excluido ON public.laboratorio USING btree (excluido_em) WHERE (excluido_em IS NULL);


--
-- Name: ix_laboratorio_tenant; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ix_laboratorio_tenant ON public.laboratorio USING btree (tenant_id);


--
-- Name: ix_lae_obra_usina_ligante; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ix_lae_obra_usina_ligante ON public.ligante_ajuste_estoque USING btree (obra_id, usina_id, ligante_id);


--
-- Name: ix_lae_tanque; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ix_lae_tanque ON public.ligante_ajuste_estoque USING btree (tanque_id) WHERE (tanque_id IS NOT NULL);


--
-- Name: ix_levant_pilha; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ix_levant_pilha ON public.levantamento_rap USING btree (pilha_id, data DESC);


--
-- Name: ix_limite_aceite_tenant_obra; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ix_limite_aceite_tenant_obra ON public.limite_aceite USING btree (tenant_id, obra_id);


--
-- Name: ix_local_obra; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ix_local_obra ON public.local_entrega USING btree (obra_id);


--
-- Name: ix_lote_dosagem; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ix_lote_dosagem ON public.lote_usinagem USING btree (dosagem_id);


--
-- Name: ix_lote_faixa_lote; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ix_lote_faixa_lote ON public.lote_faixa USING btree (lote_concessao_id);


--
-- Name: ix_lote_nfe; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ix_lote_nfe ON public.lote_usinagem USING btree (nfe_id);


--
-- Name: ix_lote_obra_data; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ix_lote_obra_data ON public.lote_usinagem USING btree (obra_id, data_usinagem DESC);


--
-- Name: ix_lote_pilha; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ix_lote_pilha ON public.lote_usinagem USING btree (pilha_id) WHERE (pilha_id IS NOT NULL);


--
-- Name: ix_lote_usina; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ix_lote_usina ON public.lote_usinagem USING btree (usina_id) WHERE (usina_id IS NOT NULL);


--
-- Name: ix_lote_usina_data; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ix_lote_usina_data ON public.lote_usinagem USING btree (usina_id, data_usinagem DESC) WHERE (obra_id IS NULL);


--
-- Name: ix_lte_laboratorio; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ix_lte_laboratorio ON public.laboratorio_tipo_ensaio USING btree (laboratorio_id);


--
-- Name: ix_lte_tipo; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ix_lte_tipo ON public.laboratorio_tipo_ensaio USING btree (tipo_ensaio);


--
-- Name: ix_malha_marco_geom; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ix_malha_marco_geom ON public.malha_marco USING gist (geom);


--
-- Name: ix_membership_projeto; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ix_membership_projeto ON public.projeto_membership USING btree (projeto_id);


--
-- Name: ix_membership_user; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ix_membership_user ON public.projeto_membership USING btree (user_id);


--
-- Name: ix_nf_ligante; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ix_nf_ligante ON public.nota_fiscal USING btree (ligante_id);


--
-- Name: ix_nf_numero_trgm; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ix_nf_numero_trgm ON public.nota_fiscal USING gin (numero extensions.gin_trgm_ops);


--
-- Name: ix_nf_obra; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ix_nf_obra ON public.nota_fiscal USING btree (obra_id);


--
-- Name: ix_nf_obra_data; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ix_nf_obra_data ON public.nota_fiscal USING btree (obra_id, data_nf DESC);


--
-- Name: ix_nf_obra_status; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ix_nf_obra_status ON public.nota_fiscal USING btree (obra_id, status);


--
-- Name: ix_nf_tanque; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ix_nf_tanque ON public.nota_fiscal USING btree (tanque_id) WHERE (tanque_id IS NOT NULL);


--
-- Name: ix_nf_usina; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ix_nf_usina ON public.nota_fiscal USING btree (usina_id) WHERE (usina_id IS NOT NULL);


--
-- Name: ix_obra_excluido; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ix_obra_excluido ON public.obra USING btree (excluido_em) WHERE (excluido_em IS NULL);


--
-- Name: ix_obra_faixa_obra; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ix_obra_faixa_obra ON public.obra_faixa USING btree (obra_id);


--
-- Name: ix_obra_faixa_rodovia_km; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ix_obra_faixa_rodovia_km ON public.obra_faixa USING btree (projeto_id, rodovia, km_inicial);


--
-- Name: ix_obra_geom; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ix_obra_geom ON public.obra USING gist (geom);


--
-- Name: ix_obra_lote_concessao; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ix_obra_lote_concessao ON public.obra USING btree (lote_concessao_id) WHERE (lote_concessao_id IS NOT NULL);


--
-- Name: ix_obra_origem; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ix_obra_origem ON public.obra USING btree (obra_origem_id) WHERE (obra_origem_id IS NOT NULL);


--
-- Name: ix_obra_principal; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ix_obra_principal ON public.obra USING btree (obra_principal_id) WHERE (obra_principal_id IS NOT NULL);


--
-- Name: ix_obra_projeto; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ix_obra_projeto ON public.obra USING btree (projeto_id);


--
-- Name: ix_obra_tenant; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ix_obra_tenant ON public.obra USING btree (tenant_id);


--
-- Name: ix_obra_trecho_homogeneo; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ix_obra_trecho_homogeneo ON public.obra USING btree (trecho_homogeneo_id) WHERE (trecho_homogeneo_id IS NOT NULL);


--
-- Name: ix_oe_ativa; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ix_oe_ativa ON public.obra_empreiteira USING btree (obra_id) WHERE (ativa AND (excluido_em IS NULL));


--
-- Name: ix_oe_empreiteira; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ix_oe_empreiteira ON public.obra_empreiteira USING btree (empreiteira_id);


--
-- Name: ix_oe_obra; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ix_oe_obra ON public.obra_empreiteira USING btree (obra_id);


--
-- Name: ix_oe_tenant; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ix_oe_tenant ON public.obra_empreiteira USING btree (tenant_id);


--
-- Name: ix_ol_ativa; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ix_ol_ativa ON public.obra_laboratorio USING btree (obra_id) WHERE (ativa AND (excluido_em IS NULL));


--
-- Name: ix_ol_laboratorio; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ix_ol_laboratorio ON public.obra_laboratorio USING btree (laboratorio_id);


--
-- Name: ix_ol_obra; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ix_ol_obra ON public.obra_laboratorio USING btree (obra_id);


--
-- Name: ix_ol_tenant; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ix_ol_tenant ON public.obra_laboratorio USING btree (tenant_id);


--
-- Name: ix_pav_camada_dimensionamento; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ix_pav_camada_dimensionamento ON public.pavimento_camada USING btree (dimensionamento_id);


--
-- Name: ix_pav_camada_tenant_obra; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ix_pav_camada_tenant_obra ON public.pavimento_camada USING btree (tenant_id, obra_id);


--
-- Name: ix_pav_camada_tipo_tenant; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ix_pav_camada_tipo_tenant ON public.pavimento_camada_tipo USING btree (tenant_id);


--
-- Name: ix_pav_dim_obra; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ix_pav_dim_obra ON public.pavimento_dimensionamento USING btree (obra_id);


--
-- Name: ix_pav_dim_trecho; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ix_pav_dim_trecho ON public.pavimento_dimensionamento USING btree (trecho_id);


--
-- Name: ix_pct_tenant_obra; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ix_pct_tenant_obra ON public.plano_controle_tecnologico USING btree (tenant_id, obra_id);


--
-- Name: ix_pdc_dosagem; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ix_pdc_dosagem ON public.projeto_dosagem_componente USING btree (dosagem_id);


--
-- Name: ix_pdc_ligante; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ix_pdc_ligante ON public.projeto_dosagem_componente USING btree (ligante_id) WHERE (ligante_id IS NOT NULL);


--
-- Name: ix_pdc_material_petreo; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ix_pdc_material_petreo ON public.projeto_dosagem_componente USING btree (material_petreo_id) WHERE (material_petreo_id IS NOT NULL);


--
-- Name: ix_pdc_origem; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ix_pdc_origem ON public.projeto_dosagem_componente USING btree (origem_id) WHERE (origem_id IS NOT NULL);


--
-- Name: ix_pdcurva_dosagem; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ix_pdcurva_dosagem ON public.projeto_dosagem_curva USING btree (dosagem_id);


--
-- Name: ix_pe_empreiteira; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ix_pe_empreiteira ON public.producao_etapa USING btree (empreiteira_id);


--
-- Name: ix_pe_obra_etapa; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ix_pe_obra_etapa ON public.producao_etapa USING btree (obra_id, etapa_servico);


--
-- Name: ix_pe_periodo; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ix_pe_periodo ON public.producao_etapa USING btree (periodo_medicao_id);


--
-- Name: ix_pe_trecho; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ix_pe_trecho ON public.producao_etapa USING btree (trecho_id);


--
-- Name: ix_pilha_geom; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ix_pilha_geom ON public.estoque_pilha USING gist (geom);


--
-- Name: ix_pilha_obra; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ix_pilha_obra ON public.estoque_pilha USING btree (obra_id);


--
-- Name: ix_pilha_usina; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ix_pilha_usina ON public.estoque_pilha USING btree (usina_id) WHERE (usina_id IS NOT NULL);


--
-- Name: ix_pm_empreiteira_mes; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ix_pm_empreiteira_mes ON public.periodo_medicao USING btree (empreiteira_id, mes_referencia DESC);


--
-- Name: ix_pm_obra_mes; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ix_pm_obra_mes ON public.periodo_medicao USING btree (obra_id, mes_referencia DESC);


--
-- Name: ix_pm_status; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ix_pm_status ON public.periodo_medicao USING btree (status) WHERE (excluido_em IS NULL);


--
-- Name: ix_pm_tenant; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ix_pm_tenant ON public.periodo_medicao USING btree (tenant_id);


--
-- Name: ix_ponto_coleta_ativo; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ix_ponto_coleta_ativo ON public.ponto_coleta USING btree (jazida_id) WHERE (excluido_em IS NULL);


--
-- Name: ix_ponto_coleta_camada_ponto; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ix_ponto_coleta_camada_ponto ON public.ponto_coleta_camada USING btree (ponto_coleta_id);


--
-- Name: ix_ponto_coleta_camada_tenant; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ix_ponto_coleta_camada_tenant ON public.ponto_coleta_camada USING btree (tenant_id);


--
-- Name: ix_ponto_coleta_foto_ponto; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ix_ponto_coleta_foto_ponto ON public.ponto_coleta_foto USING btree (ponto_coleta_id);


--
-- Name: ix_ponto_coleta_foto_tenant; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ix_ponto_coleta_foto_tenant ON public.ponto_coleta_foto USING btree (tenant_id);


--
-- Name: ix_ponto_coleta_geom; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ix_ponto_coleta_geom ON public.ponto_coleta USING gist (geom);


--
-- Name: ix_ponto_coleta_jazida; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ix_ponto_coleta_jazida ON public.ponto_coleta USING btree (jazida_id);


--
-- Name: ix_ponto_coleta_malha; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ix_ponto_coleta_malha ON public.ponto_coleta USING btree (malha_id) WHERE (malha_id IS NOT NULL);


--
-- Name: ix_ponto_coleta_tenant; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ix_ponto_coleta_tenant ON public.ponto_coleta USING btree (tenant_id);


--
-- Name: ix_pqm_tenant_obra_mes; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ix_pqm_tenant_obra_mes ON public.plano_qualidade_meta USING btree (tenant_id, obra_id, mes);


--
-- Name: ix_projeto_excluido; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ix_projeto_excluido ON public.projeto USING btree (excluido_em) WHERE (excluido_em IS NULL);


--
-- Name: ix_projeto_tenant; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ix_projeto_tenant ON public.projeto USING btree (tenant_id);


--
-- Name: ix_rae_obra_usina; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ix_rae_obra_usina ON public.rap_ajuste_estoque USING btree (obra_id, usina_id);


--
-- Name: ix_recalculo_job_escopo_criado; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ix_recalculo_job_escopo_criado ON public.recalculo_job USING btree (tenant_id, obra_id, criado_em DESC);


--
-- Name: ix_rota_geom; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ix_rota_geom ON public.rota_transporte USING gist (geom_rota);


--
-- Name: ix_rota_obra; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ix_rota_obra ON public.rota_transporte USING btree (obra_id);


--
-- Name: ix_saida_carga_conferencia; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ix_saida_carga_conferencia ON public.saida_carga USING btree (usina_id) WHERE (conferencia_status = 'pendente'::text);


--
-- Name: ix_saida_carga_lote; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ix_saida_carga_lote ON public.saida_carga USING btree (lote_id, data_hora DESC);


--
-- Name: ix_saida_carga_nc_localizacao; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ix_saida_carga_nc_localizacao ON public.saida_carga USING btree (nc_localizacao_id) WHERE (nc_localizacao_id IS NOT NULL);


--
-- Name: ix_saida_carga_obra; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ix_saida_carga_obra ON public.saida_carga USING btree (obra_id);


--
-- Name: ix_saida_carga_tenant; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ix_saida_carga_tenant ON public.saida_carga USING btree (tenant_id);


--
-- Name: ix_sca_obra; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ix_sca_obra ON public.spot_check_acesso USING btree (obra_id);


--
-- Name: ix_sca_tenant; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ix_sca_tenant ON public.spot_check_acesso USING btree (tenant_id);


--
-- Name: ix_sca_user; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ix_sca_user ON public.spot_check_acesso USING btree (user_id);


--
-- Name: ix_sca_vigente; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ix_sca_vigente ON public.spot_check_acesso USING btree (obra_id, user_id) WHERE ((revogado_em IS NULL) AND (excluido_em IS NULL));


--
-- Name: ix_segmento_obra; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ix_segmento_obra ON public.segmento USING btree (obra_id);


--
-- Name: ix_segmento_tenant; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ix_segmento_tenant ON public.segmento USING btree (tenant_id);


--
-- Name: ix_segmento_trecho; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ix_segmento_trecho ON public.segmento USING btree (trecho_id);


--
-- Name: ix_segmento_trecho_km; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ix_segmento_trecho_km ON public.segmento USING btree (trecho_id, km_num_inicial);


--
-- Name: ix_sondagem_camada_sondagem; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ix_sondagem_camada_sondagem ON public.sondagem_camada USING btree (sondagem_id, prof_de_m);


--
-- Name: ix_sondagem_dcp_sondagem; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ix_sondagem_dcp_sondagem ON public.sondagem_dcp USING btree (sondagem_id, prof_mm);


--
-- Name: ix_sondagem_geom; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ix_sondagem_geom ON public.sondagem USING gist (geom);


--
-- Name: ix_sondagem_origem; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ix_sondagem_origem ON public.sondagem USING btree (projeto_id, origem_dado) WHERE (excluido_em IS NULL);


--
-- Name: ix_sondagem_rodovia_km; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ix_sondagem_rodovia_km ON public.sondagem USING btree (projeto_id, rodovia, km) WHERE (excluido_em IS NULL);


--
-- Name: ix_tanque_ligante_ativo; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ix_tanque_ligante_ativo ON public.tanque_ligante USING btree (usina_id) WHERE (ativo = true);


--
-- Name: ix_tanque_ligante_obra; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ix_tanque_ligante_obra ON public.tanque_ligante USING btree (obra_id);


--
-- Name: ix_tanque_ligante_usina; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ix_tanque_ligante_usina ON public.tanque_ligante USING btree (usina_id);


--
-- Name: ix_tarefa_atribuicao_tarefa; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ix_tarefa_atribuicao_tarefa ON public.tarefa_atribuicao USING btree (tarefa_id);


--
-- Name: ix_tarefa_atribuicao_user; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ix_tarefa_atribuicao_user ON public.tarefa_atribuicao USING btree (user_id) WHERE (removido_em IS NULL);


--
-- Name: ix_tarefa_coluna_posicao; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ix_tarefa_coluna_posicao ON public.tarefa USING btree (obra_id, status, posicao) WHERE (excluido_em IS NULL);


--
-- Name: ix_tarefa_comentario_tarefa; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ix_tarefa_comentario_tarefa ON public.tarefa_comentario USING btree (tarefa_id, criado_em);


--
-- Name: ix_tarefa_comentario_tenant; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ix_tarefa_comentario_tenant ON public.tarefa_comentario USING btree (tenant_id);


--
-- Name: ix_tarefa_ficha_ficha; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ix_tarefa_ficha_ficha ON public.tarefa_ficha USING btree (ficha_id);


--
-- Name: ix_tarefa_ficha_tarefa; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ix_tarefa_ficha_tarefa ON public.tarefa_ficha USING btree (tarefa_id);


--
-- Name: ix_tarefa_nc_obra; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ix_tarefa_nc_obra ON public.tarefa_nc USING btree (obra_id);


--
-- Name: ix_tarefa_obra_status; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ix_tarefa_obra_status ON public.tarefa USING btree (obra_id, status) WHERE (excluido_em IS NULL);


--
-- Name: ix_tarefa_origem; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ix_tarefa_origem ON public.tarefa USING btree (origem_tipo, origem_id);


--
-- Name: ix_tarefa_subtarefa_ativa; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ix_tarefa_subtarefa_ativa ON public.tarefa_subtarefa USING btree (tarefa_id) WHERE (excluido_em IS NULL);


--
-- Name: ix_tarefa_subtarefa_tarefa; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ix_tarefa_subtarefa_tarefa ON public.tarefa_subtarefa USING btree (tarefa_id);


--
-- Name: ix_tarefa_subtarefa_tenant; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ix_tarefa_subtarefa_tenant ON public.tarefa_subtarefa USING btree (tenant_id);


--
-- Name: ix_th_faixa_rodovia_km; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ix_th_faixa_rodovia_km ON public.trecho_homogeneo_faixa USING btree (projeto_id, rodovia, km_inicial);


--
-- Name: ix_th_faixa_th; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ix_th_faixa_th ON public.trecho_homogeneo_faixa USING btree (trecho_homogeneo_id);


--
-- Name: ix_transferencia_obra; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ix_transferencia_obra ON public.transferencia_rap USING btree (obra_id);


--
-- Name: ix_transferencia_pilha; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ix_transferencia_pilha ON public.transferencia_rap USING btree (pilha_origem_id);


--
-- Name: ix_transferencia_usina; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ix_transferencia_usina ON public.transferencia_rap USING btree (usina_destino_id);


--
-- Name: ix_trecho_geom; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ix_trecho_geom ON public.trecho USING gist (geom);


--
-- Name: ix_trecho_geom_trecho; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ix_trecho_geom_trecho ON public.trecho USING gist (geom_trecho) WHERE (geom_trecho IS NOT NULL);


--
-- Name: ix_trecho_homogeneo_ordem; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ix_trecho_homogeneo_ordem ON public.trecho_homogeneo USING btree (projeto_id, ordem);


--
-- Name: ix_trecho_obra; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ix_trecho_obra ON public.trecho USING btree (obra_id);


--
-- Name: ix_trecho_rodovia_km; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ix_trecho_rodovia_km ON public.trecho USING btree (rodovia, km_inicial, km_final);


--
-- Name: ix_trecho_tenant; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ix_trecho_tenant ON public.trecho USING btree (tenant_id);


--
-- Name: ix_usina_ativo; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ix_usina_ativo ON public.usina USING btree (obra_id) WHERE ((excluido_em IS NULL) AND (ativo = true));


--
-- Name: ix_usina_geom; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ix_usina_geom ON public.usina USING gist (geom);


--
-- Name: ix_usina_obra; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ix_usina_obra ON public.usina USING btree (obra_id);


--
-- Name: ix_usina_obra_obra; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ix_usina_obra_obra ON public.usina_obra USING btree (obra_id);


--
-- Name: ix_usina_obra_tenant; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ix_usina_obra_tenant ON public.usina_obra USING btree (tenant_id);


--
-- Name: ix_usina_tenant; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ix_usina_tenant ON public.usina USING btree (tenant_id);


--
-- Name: platform_assuncao_aberta_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX platform_assuncao_aberta_idx ON public.platform_assuncao USING btree (master_id, tenant_id, ultimo_acesso DESC) WHERE (fim IS NULL);


--
-- Name: platform_assuncao_tenant_inicio_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX platform_assuncao_tenant_inicio_idx ON public.platform_assuncao USING btree (tenant_id, inicio DESC);


--
-- Name: uq_caminhao_tenant_placa; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX uq_caminhao_tenant_placa ON public.caminhao USING btree (tenant_id, placa) WHERE (excluido_em IS NULL);


--
-- Name: uq_lote_obra_ticket; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX uq_lote_obra_ticket ON public.lote_usinagem USING btree (obra_id, ticket);


--
-- Name: uq_nf_obra_numero; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX uq_nf_obra_numero ON public.nota_fiscal USING btree (obra_id, numero);


--
-- Name: uq_pilha_obra_nome; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX uq_pilha_obra_nome ON public.estoque_pilha USING btree (obra_id, nome);


--
-- Name: uq_pqm_tenant_obra_fe_mes; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX uq_pqm_tenant_obra_fe_mes ON public.plano_qualidade_meta USING btree (tenant_id, obra_id, fe_code, mes);


--
-- Name: uq_rota_obra_origem_destino_perfil; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX uq_rota_obra_origem_destino_perfil ON public.rota_transporte USING btree (obra_id, origem_ref, destino_ref, perfil);


--
-- Name: ux_descarga_saida; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX ux_descarga_saida ON public.descarga_carga USING btree (saida_id) WHERE ((status <> 'cancelada'::text) AND (NOT (COALESCE(conferencia_motivos, '{}'::text[]) @> ARRAY['ja_descarregada'::text])));


--
-- Name: ux_fe_habilitada_escopo_fe; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX ux_fe_habilitada_escopo_fe ON public.fe_habilitada USING btree (tenant_id, COALESCE(obra_id, '00000000-0000-0000-0000-000000000000'::uuid), fe_code);


--
-- Name: ux_ficha_tenant_codigo_exibicao; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX ux_ficha_tenant_codigo_exibicao ON public.ficha_en_saio USING btree (tenant_id, codigo_exibicao);


--
-- Name: ux_gate_regra_escopo_gate; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX ux_gate_regra_escopo_gate ON public.gate_regra USING btree (tenant_id, COALESCE(obra_id, '00000000-0000-0000-0000-000000000000'::uuid), gate_code);


--
-- Name: ux_jazida_analise_ativa; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX ux_jazida_analise_ativa ON public.jazida_analise USING btree (jazida_id) WHERE (ativa AND (excluido_em IS NULL));


--
-- Name: ux_jazida_etapa_ativa; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX ux_jazida_etapa_ativa ON public.jazida_etapa USING btree (jazida_id, etapa) WHERE (ativa AND (excluido_em IS NULL));


--
-- Name: ux_limite_aceite_escopo_tipo; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX ux_limite_aceite_escopo_tipo ON public.limite_aceite USING btree (tenant_id, COALESCE(obra_id, '00000000-0000-0000-0000-000000000000'::uuid), tipo);


--
-- Name: ux_lote_aberto_por_traco; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX ux_lote_aberto_por_traco ON public.lote_usinagem USING btree (usina_id, dosagem_id) WHERE ((fechado_em IS NULL) AND (obra_id IS NULL));


--
-- Name: ux_lote_codigo; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX ux_lote_codigo ON public.lote_usinagem USING btree (codigo) WHERE (codigo IS NOT NULL);


--
-- Name: ux_malha_marco_endereco_coincidente; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX ux_malha_marco_endereco_coincidente ON public.malha_marco USING btree (projeto_id, rodovia_coincidente, km_coincidente) WHERE (rodovia_coincidente IS NOT NULL);


--
-- Name: ux_pct_escopo_fe; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX ux_pct_escopo_fe ON public.plano_controle_tecnologico USING btree (tenant_id, COALESCE(obra_id, '00000000-0000-0000-0000-000000000000'::uuid), fe_code);


--
-- Name: ux_ponto_coleta_malha_papel; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX ux_ponto_coleta_malha_papel ON public.ponto_coleta USING btree (malha_id, papel_malha) WHERE ((malha_id IS NOT NULL) AND (excluido_em IS NULL));


--
-- Name: ux_recalculo_job_rodando_escopo; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX ux_recalculo_job_rodando_escopo ON public.recalculo_job USING btree (tenant_id, COALESCE(obra_id, '00000000-0000-0000-0000-000000000000'::uuid)) WHERE (status = 'rodando'::text);


--
-- Name: ux_saida_carga_codigo; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX ux_saida_carga_codigo ON public.saida_carga USING btree (codigo) WHERE (NOT (COALESCE(conferencia_motivos, '{}'::text[]) @> ARRAY['codigo_repetido'::text]));


--
-- Name: ux_saida_carga_ticket_usina; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX ux_saida_carga_ticket_usina ON public.saida_carga USING btree (usina_id, lower(btrim(ticket_balanca))) WHERE ((status <> 'cancelada'::text) AND (NOT (COALESCE(conferencia_motivos, '{}'::text[]) @> ARRAY['ticket_repetido'::text])));


--
-- Name: ux_sondagem_codigo_ativo; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX ux_sondagem_codigo_ativo ON public.sondagem USING btree (projeto_id, codigo) WHERE (excluido_em IS NULL);


--
-- Name: ux_tarefa_numero_obra; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX ux_tarefa_numero_obra ON public.tarefa USING btree (tenant_id, obra_id, numero) WHERE ((numero IS NOT NULL) AND (excluido_em IS NULL));


--
-- Name: ux_tarefa_origem_obra; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX ux_tarefa_origem_obra ON public.tarefa USING btree (tenant_id, obra_id, origem_tipo, origem_id) WHERE ((origem_id IS NOT NULL) AND (excluido_em IS NULL));


--
-- Name: ux_usina_codigo; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX ux_usina_codigo ON public.usina USING btree (codigo) WHERE (codigo IS NOT NULL);


--
-- Name: ux_usina_tenant_nome_sem_obra; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX ux_usina_tenant_nome_sem_obra ON public.usina USING btree (tenant_id, lower(btrim(nome))) WHERE ((obra_id IS NULL) AND (excluido_em IS NULL));


--
-- Name: aplicacao_cbuq trg_acbq_touch; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER trg_acbq_touch BEFORE UPDATE ON public.aplicacao_cbuq FOR EACH ROW EXECUTE FUNCTION public.touch_updated_at();


--
-- Name: amostra trg_amostra_codigo; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER trg_amostra_codigo BEFORE INSERT ON public.amostra FOR EACH ROW EXECUTE FUNCTION public.fn_amostra_gera_codigo();


--
-- Name: amostra trg_amostra_touch; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER trg_amostra_touch BEFORE UPDATE ON public.amostra FOR EACH ROW EXECUTE FUNCTION public.touch_updated_at();


--
-- Name: aplicacao_cbuq trg_aplicacao_a_periodo_vinculo; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER trg_aplicacao_a_periodo_vinculo BEFORE INSERT OR UPDATE ON public.aplicacao_cbuq FOR EACH ROW EXECUTE FUNCTION public.fn_aplicacao_periodo_vinculo();


--
-- Name: aplicacao_cbuq trg_aplicacao_b_periodo_aberto; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER trg_aplicacao_b_periodo_aberto BEFORE INSERT OR DELETE OR UPDATE ON public.aplicacao_cbuq FOR EACH ROW EXECUTE FUNCTION public.fn_aplicacao_periodo_aberto();


--
-- Name: aplicacao_cbuq trg_aplicacao_quantidade_descarga; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER trg_aplicacao_quantidade_descarga BEFORE INSERT OR UPDATE ON public.aplicacao_cbuq FOR EACH ROW EXECUTE FUNCTION public.fn_aplicacao_quantidade_descarga();


--
-- Name: app_user trg_app_user_touch; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER trg_app_user_touch BEFORE UPDATE ON public.app_user FOR EACH ROW EXECUTE FUNCTION public.touch_updated_at();


--
-- Name: aplicacao_cbuq trg_audit_acbq; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER trg_audit_acbq AFTER INSERT OR DELETE OR UPDATE ON public.aplicacao_cbuq FOR EACH ROW EXECUTE FUNCTION public.fn_auditoria();


--
-- Name: amostra trg_audit_amostra; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER trg_audit_amostra AFTER INSERT OR DELETE OR UPDATE ON public.amostra FOR EACH ROW EXECUTE FUNCTION public.fn_auditoria();


--
-- Name: app_user trg_audit_app_user; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER trg_audit_app_user AFTER INSERT OR DELETE OR UPDATE ON public.app_user FOR EACH ROW EXECUTE FUNCTION public.fn_auditoria();


--
-- Name: corpo_prova trg_audit_corpo_prova; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER trg_audit_corpo_prova AFTER INSERT OR DELETE OR UPDATE ON public.corpo_prova FOR EACH ROW EXECUTE FUNCTION public.fn_auditoria();


--
-- Name: descarga_carga trg_audit_descarga_carga; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER trg_audit_descarga_carga AFTER INSERT OR DELETE OR UPDATE ON public.descarga_carga FOR EACH ROW EXECUTE FUNCTION public.fn_auditoria();


--
-- Name: projeto_dosagem trg_audit_dosagem; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER trg_audit_dosagem AFTER INSERT OR DELETE OR UPDATE ON public.projeto_dosagem FOR EACH ROW EXECUTE FUNCTION public.fn_auditoria();


--
-- Name: empreiteira trg_audit_empreiteira; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER trg_audit_empreiteira AFTER INSERT OR DELETE OR UPDATE ON public.empreiteira FOR EACH ROW EXECUTE FUNCTION public.fn_auditoria();


--
-- Name: ensaio trg_audit_ensaio; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER trg_audit_ensaio AFTER INSERT OR DELETE OR UPDATE ON public.ensaio FOR EACH ROW EXECUTE FUNCTION public.fn_auditoria();


--
-- Name: ensaio_campo trg_audit_ensaio_campo; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER trg_audit_ensaio_campo AFTER INSERT OR DELETE OR UPDATE ON public.ensaio_campo FOR EACH ROW EXECUTE FUNCTION public.fn_auditoria();


--
-- Name: equipamento trg_audit_equipamento; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER trg_audit_equipamento AFTER INSERT OR DELETE OR UPDATE ON public.equipamento FOR EACH ROW EXECUTE FUNCTION public.fn_auditoria();


--
-- Name: fe_habilitada trg_audit_fe_habilitada; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER trg_audit_fe_habilitada AFTER INSERT OR DELETE OR UPDATE ON public.fe_habilitada FOR EACH ROW EXECUTE FUNCTION public.fn_auditoria();


--
-- Name: ficha_en_saio trg_audit_ficha; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER trg_audit_ficha AFTER INSERT OR DELETE OR UPDATE ON public.ficha_en_saio FOR EACH ROW EXECUTE FUNCTION public.fn_auditoria();


--
-- Name: fornecedor trg_audit_fornecedor; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER trg_audit_fornecedor AFTER INSERT OR DELETE OR UPDATE ON public.fornecedor FOR EACH ROW EXECUTE FUNCTION public.fn_auditoria();


--
-- Name: fresagem_registro trg_audit_fresagem; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER trg_audit_fresagem AFTER INSERT OR DELETE OR UPDATE ON public.fresagem_registro FOR EACH ROW EXECUTE FUNCTION public.fn_auditoria();


--
-- Name: gate_regra trg_audit_gate_regra; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER trg_audit_gate_regra AFTER INSERT OR DELETE OR UPDATE ON public.gate_regra FOR EACH ROW EXECUTE FUNCTION public.fn_auditoria();


--
-- Name: jazida trg_audit_jazida; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER trg_audit_jazida AFTER INSERT OR DELETE OR UPDATE ON public.jazida FOR EACH ROW EXECUTE FUNCTION public.fn_auditoria();


--
-- Name: jazida_analise trg_audit_jazida_analise; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER trg_audit_jazida_analise AFTER INSERT OR DELETE OR UPDATE ON public.jazida_analise FOR EACH ROW EXECUTE FUNCTION public.fn_auditoria();


--
-- Name: jazida_etapa trg_audit_jazida_etapa; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER trg_audit_jazida_etapa AFTER INSERT OR DELETE OR UPDATE ON public.jazida_etapa FOR EACH ROW EXECUTE FUNCTION public.fn_auditoria();


--
-- Name: jazida_evidencia trg_audit_jazida_evidencia; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER trg_audit_jazida_evidencia AFTER INSERT OR DELETE OR UPDATE ON public.jazida_evidencia FOR EACH ROW EXECUTE FUNCTION public.fn_auditoria();


--
-- Name: jazida_malha trg_audit_jazida_malha; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER trg_audit_jazida_malha AFTER INSERT OR DELETE OR UPDATE ON public.jazida_malha FOR EACH ROW EXECUTE FUNCTION public.fn_auditoria();


--
-- Name: jazida_nc trg_audit_jazida_nc; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER trg_audit_jazida_nc AFTER INSERT OR DELETE OR UPDATE ON public.jazida_nc FOR EACH ROW EXECUTE FUNCTION public.fn_auditoria();


--
-- Name: laboratorio trg_audit_laboratorio; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER trg_audit_laboratorio AFTER INSERT OR DELETE OR UPDATE ON public.laboratorio FOR EACH ROW EXECUTE FUNCTION public.fn_auditoria();


--
-- Name: ligante_ajuste_estoque trg_audit_lae; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER trg_audit_lae AFTER INSERT OR DELETE OR UPDATE ON public.ligante_ajuste_estoque FOR EACH ROW EXECUTE FUNCTION public.fn_auditoria();


--
-- Name: levantamento_rap trg_audit_levant; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER trg_audit_levant AFTER INSERT OR DELETE OR UPDATE ON public.levantamento_rap FOR EACH ROW EXECUTE FUNCTION public.fn_auditoria();


--
-- Name: ligante trg_audit_ligante; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER trg_audit_ligante AFTER INSERT OR DELETE OR UPDATE ON public.ligante FOR EACH ROW EXECUTE FUNCTION public.fn_auditoria();


--
-- Name: limite_aceite trg_audit_limite_aceite; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER trg_audit_limite_aceite AFTER INSERT OR DELETE OR UPDATE ON public.limite_aceite FOR EACH ROW EXECUTE FUNCTION public.fn_auditoria();


--
-- Name: local_entrega trg_audit_local_entrega; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER trg_audit_local_entrega AFTER INSERT OR DELETE OR UPDATE ON public.local_entrega FOR EACH ROW EXECUTE FUNCTION public.fn_auditoria();


--
-- Name: lote_usinagem trg_audit_lote; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER trg_audit_lote AFTER INSERT OR DELETE OR UPDATE ON public.lote_usinagem FOR EACH ROW EXECUTE FUNCTION public.fn_auditoria();


--
-- Name: material_petreo_padrao trg_audit_material_petreo_padrao; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER trg_audit_material_petreo_padrao AFTER INSERT OR DELETE OR UPDATE ON public.material_petreo_padrao FOR EACH ROW EXECUTE FUNCTION public.fn_auditoria();


--
-- Name: nota_fiscal trg_audit_nota_fiscal; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER trg_audit_nota_fiscal AFTER INSERT OR DELETE OR UPDATE ON public.nota_fiscal FOR EACH ROW EXECUTE FUNCTION public.fn_auditoria();


--
-- Name: obra trg_audit_obra_localizacao; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER trg_audit_obra_localizacao AFTER UPDATE OF localizacao_estado, localizacao_estudo_data, localizacao_estudo_ref ON public.obra FOR EACH ROW WHEN (((old.localizacao_estado IS DISTINCT FROM new.localizacao_estado) OR (old.localizacao_estudo_data IS DISTINCT FROM new.localizacao_estudo_data) OR (old.localizacao_estudo_ref IS DISTINCT FROM new.localizacao_estudo_ref))) EXECUTE FUNCTION public.fn_auditoria();


--
-- Name: obra_empreiteira trg_audit_oe; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER trg_audit_oe AFTER INSERT OR DELETE OR UPDATE ON public.obra_empreiteira FOR EACH ROW EXECUTE FUNCTION public.fn_auditoria();


--
-- Name: pavimento_camada_tipo trg_audit_pav_camada_tipo; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER trg_audit_pav_camada_tipo AFTER INSERT OR DELETE OR UPDATE ON public.pavimento_camada_tipo FOR EACH ROW EXECUTE FUNCTION public.fn_auditoria();


--
-- Name: pavimento_dimensionamento trg_audit_pav_dim; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER trg_audit_pav_dim AFTER INSERT OR DELETE OR UPDATE ON public.pavimento_dimensionamento FOR EACH ROW EXECUTE FUNCTION public.fn_auditoria();


--
-- Name: plano_controle_tecnologico trg_audit_pct; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER trg_audit_pct AFTER INSERT OR DELETE OR UPDATE ON public.plano_controle_tecnologico FOR EACH ROW EXECUTE FUNCTION public.fn_auditoria();


--
-- Name: projeto_dosagem_componente trg_audit_pdc; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER trg_audit_pdc AFTER INSERT OR DELETE OR UPDATE ON public.projeto_dosagem_componente FOR EACH ROW EXECUTE FUNCTION public.fn_auditoria();


--
-- Name: projeto_dosagem_curva trg_audit_pdcurva; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER trg_audit_pdcurva AFTER INSERT OR DELETE OR UPDATE ON public.projeto_dosagem_curva FOR EACH ROW EXECUTE FUNCTION public.fn_auditoria();


--
-- Name: producao_etapa trg_audit_pe; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER trg_audit_pe AFTER INSERT OR DELETE OR UPDATE ON public.producao_etapa FOR EACH ROW EXECUTE FUNCTION public.fn_auditoria();


--
-- Name: estoque_pilha trg_audit_pilha; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER trg_audit_pilha AFTER INSERT OR DELETE OR UPDATE ON public.estoque_pilha FOR EACH ROW EXECUTE FUNCTION public.fn_auditoria();


--
-- Name: platform_admin trg_audit_platform_admin; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER trg_audit_platform_admin AFTER INSERT OR DELETE OR UPDATE ON public.platform_admin FOR EACH ROW EXECUTE FUNCTION public.fn_auditoria();


--
-- Name: periodo_medicao trg_audit_pm; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER trg_audit_pm AFTER INSERT OR DELETE OR UPDATE ON public.periodo_medicao FOR EACH ROW EXECUTE FUNCTION public.fn_auditoria();


--
-- Name: ponto_coleta trg_audit_ponto_coleta; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER trg_audit_ponto_coleta AFTER INSERT OR DELETE OR UPDATE ON public.ponto_coleta FOR EACH ROW EXECUTE FUNCTION public.fn_auditoria();


--
-- Name: ponto_coleta_camada trg_audit_ponto_coleta_camada; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER trg_audit_ponto_coleta_camada AFTER INSERT OR DELETE OR UPDATE ON public.ponto_coleta_camada FOR EACH ROW EXECUTE FUNCTION public.fn_auditoria();


--
-- Name: ponto_coleta_foto trg_audit_ponto_coleta_foto; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER trg_audit_ponto_coleta_foto AFTER INSERT OR DELETE OR UPDATE ON public.ponto_coleta_foto FOR EACH ROW EXECUTE FUNCTION public.fn_auditoria();


--
-- Name: plano_qualidade_meta trg_audit_pqm; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER trg_audit_pqm AFTER INSERT OR DELETE OR UPDATE ON public.plano_qualidade_meta FOR EACH ROW EXECUTE FUNCTION public.fn_auditoria();


--
-- Name: projeto trg_audit_projeto; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER trg_audit_projeto AFTER INSERT OR DELETE OR UPDATE ON public.projeto FOR EACH ROW EXECUTE FUNCTION public.fn_auditoria();


--
-- Name: projeto_membership trg_audit_projeto_membership; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER trg_audit_projeto_membership AFTER INSERT OR DELETE OR UPDATE ON public.projeto_membership FOR EACH ROW EXECUTE FUNCTION public.fn_auditoria();


--
-- Name: rap_ajuste_estoque trg_audit_rae; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER trg_audit_rae AFTER INSERT OR DELETE OR UPDATE ON public.rap_ajuste_estoque FOR EACH ROW EXECUTE FUNCTION public.fn_auditoria();


--
-- Name: saida_carga trg_audit_saida_carga; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER trg_audit_saida_carga AFTER INSERT OR DELETE OR UPDATE ON public.saida_carga FOR EACH ROW EXECUTE FUNCTION public.fn_auditoria();


--
-- Name: spot_check_acesso trg_audit_sca; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER trg_audit_sca AFTER INSERT OR DELETE OR UPDATE ON public.spot_check_acesso FOR EACH ROW EXECUTE FUNCTION public.fn_auditoria();


--
-- Name: segmento trg_audit_segmento; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER trg_audit_segmento AFTER INSERT OR DELETE OR UPDATE ON public.segmento FOR EACH ROW EXECUTE FUNCTION public.fn_auditoria();


--
-- Name: sondagem trg_audit_sondagem; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER trg_audit_sondagem AFTER INSERT OR DELETE OR UPDATE ON public.sondagem FOR EACH ROW EXECUTE FUNCTION public.fn_auditoria();


--
-- Name: sondagem_anexo trg_audit_sondagem_anexo; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER trg_audit_sondagem_anexo AFTER INSERT OR DELETE OR UPDATE ON public.sondagem_anexo FOR EACH ROW EXECUTE FUNCTION public.fn_auditoria();


--
-- Name: sondagem_camada trg_audit_sondagem_camada; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER trg_audit_sondagem_camada AFTER INSERT OR DELETE OR UPDATE ON public.sondagem_camada FOR EACH ROW EXECUTE FUNCTION public.fn_auditoria();


--
-- Name: sondagem_dcp trg_audit_sondagem_dcp; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER trg_audit_sondagem_dcp AFTER INSERT OR DELETE OR UPDATE ON public.sondagem_dcp FOR EACH ROW EXECUTE FUNCTION public.fn_auditoria();


--
-- Name: sondagem_lavagem trg_audit_sondagem_lavagem; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER trg_audit_sondagem_lavagem AFTER INSERT OR DELETE OR UPDATE ON public.sondagem_lavagem FOR EACH ROW EXECUTE FUNCTION public.fn_auditoria();


--
-- Name: sondagem_manobra trg_audit_sondagem_manobra; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER trg_audit_sondagem_manobra AFTER INSERT OR DELETE OR UPDATE ON public.sondagem_manobra FOR EACH ROW EXECUTE FUNCTION public.fn_auditoria();


--
-- Name: sondagem_na trg_audit_sondagem_na; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER trg_audit_sondagem_na AFTER INSERT OR DELETE OR UPDATE ON public.sondagem_na FOR EACH ROW EXECUTE FUNCTION public.fn_auditoria();


--
-- Name: sondagem_spt trg_audit_sondagem_spt; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER trg_audit_sondagem_spt AFTER INSERT OR DELETE OR UPDATE ON public.sondagem_spt FOR EACH ROW EXECUTE FUNCTION public.fn_auditoria();


--
-- Name: sondagem_unidade trg_audit_sondagem_unidade; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER trg_audit_sondagem_unidade AFTER INSERT OR DELETE OR UPDATE ON public.sondagem_unidade FOR EACH ROW EXECUTE FUNCTION public.fn_auditoria();


--
-- Name: tanque_ligante trg_audit_tanque_ligante; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER trg_audit_tanque_ligante AFTER INSERT OR DELETE OR UPDATE ON public.tanque_ligante FOR EACH ROW EXECUTE FUNCTION public.fn_auditoria();


--
-- Name: tarefa trg_audit_tarefa; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER trg_audit_tarefa AFTER INSERT OR DELETE OR UPDATE ON public.tarefa FOR EACH ROW EXECUTE FUNCTION public.fn_auditoria();


--
-- Name: tarefa_atribuicao trg_audit_tarefa_atribuicao; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER trg_audit_tarefa_atribuicao AFTER INSERT OR DELETE OR UPDATE ON public.tarefa_atribuicao FOR EACH ROW EXECUTE FUNCTION public.fn_auditoria();


--
-- Name: tarefa_comentario trg_audit_tarefa_comentario; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER trg_audit_tarefa_comentario AFTER INSERT OR DELETE OR UPDATE ON public.tarefa_comentario FOR EACH ROW EXECUTE FUNCTION public.fn_auditoria();


--
-- Name: tarefa_subtarefa trg_audit_tarefa_subtarefa; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER trg_audit_tarefa_subtarefa AFTER INSERT OR DELETE OR UPDATE ON public.tarefa_subtarefa FOR EACH ROW EXECUTE FUNCTION public.fn_auditoria();


--
-- Name: tenant trg_audit_tenant; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER trg_audit_tenant AFTER INSERT OR DELETE OR UPDATE ON public.tenant FOR EACH ROW EXECUTE FUNCTION public.fn_auditoria();


--
-- Name: transferencia_rap trg_audit_transferencia; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER trg_audit_transferencia AFTER INSERT OR DELETE OR UPDATE ON public.transferencia_rap FOR EACH ROW EXECUTE FUNCTION public.fn_auditoria();


--
-- Name: trecho trg_audit_trecho; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER trg_audit_trecho AFTER INSERT OR DELETE OR UPDATE ON public.trecho FOR EACH ROW EXECUTE FUNCTION public.fn_auditoria();


--
-- Name: usina trg_audit_usina; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER trg_audit_usina AFTER INSERT OR DELETE OR UPDATE ON public.usina FOR EACH ROW EXECUTE FUNCTION public.fn_auditoria();


--
-- Name: usina_obra trg_audit_usina_obra; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER trg_audit_usina_obra AFTER INSERT OR DELETE OR UPDATE ON public.usina_obra FOR EACH ROW EXECUTE FUNCTION public.fn_auditoria();


--
-- Name: caminhao_foto trg_caminhao_foto_touch; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER trg_caminhao_foto_touch BEFORE UPDATE ON public.caminhao_foto FOR EACH ROW EXECUTE FUNCTION public.touch_updated_at();


--
-- Name: caminhao trg_caminhao_touch; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER trg_caminhao_touch BEFORE UPDATE ON public.caminhao FOR EACH ROW EXECUTE FUNCTION public.touch_updated_at();


--
-- Name: caminhao trg_caminhao_valida; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER trg_caminhao_valida BEFORE INSERT OR UPDATE ON public.caminhao FOR EACH ROW EXECUTE FUNCTION public.fn_caminhao_valida();


--
-- Name: corpo_prova trg_corpo_prova_touch; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER trg_corpo_prova_touch BEFORE UPDATE ON public.corpo_prova FOR EACH ROW EXECUTE FUNCTION public.touch_updated_at();


--
-- Name: descarga_carga trg_descarga_atualiza_aplicacao; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER trg_descarga_atualiza_aplicacao AFTER INSERT OR DELETE OR UPDATE ON public.descarga_carga FOR EACH ROW EXECUTE FUNCTION public.fn_descarga_atualiza_aplicacao();


--
-- Name: projeto_dosagem trg_dosagem_aprovacao; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER trg_dosagem_aprovacao BEFORE INSERT OR UPDATE ON public.projeto_dosagem FOR EACH ROW EXECUTE FUNCTION public.fn_dosagem_aprovacao();


--
-- Name: projeto_dosagem_componente trg_dosagem_componente_recalc; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER trg_dosagem_componente_recalc AFTER INSERT OR DELETE OR UPDATE ON public.projeto_dosagem_componente FOR EACH ROW EXECUTE FUNCTION public.fn_dosagem_recalc_teores();


--
-- Name: projeto_dosagem_componente trg_dosagem_componente_so_leitura; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER trg_dosagem_componente_so_leitura BEFORE INSERT OR DELETE OR UPDATE ON public.projeto_dosagem_componente FOR EACH ROW EXECUTE FUNCTION public.fn_dosagem_componente_so_leitura();


--
-- Name: projeto_dosagem_curva trg_dosagem_curva_so_leitura; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER trg_dosagem_curva_so_leitura BEFORE INSERT OR DELETE OR UPDATE ON public.projeto_dosagem_curva FOR EACH ROW EXECUTE FUNCTION public.fn_dosagem_curva_so_leitura();


--
-- Name: projeto_dosagem trg_dosagem_so_leitura; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER trg_dosagem_so_leitura BEFORE DELETE OR UPDATE ON public.projeto_dosagem FOR EACH ROW EXECUTE FUNCTION public.fn_dosagem_so_leitura();


--
-- Name: projeto_dosagem trg_dosagem_touch; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER trg_dosagem_touch BEFORE UPDATE ON public.projeto_dosagem FOR EACH ROW EXECUTE FUNCTION public.touch_updated_at();


--
-- Name: empreiteira trg_empreiteira_brasilapi_reduzir; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER trg_empreiteira_brasilapi_reduzir BEFORE INSERT OR UPDATE OF dados_brasilapi ON public.empreiteira FOR EACH ROW EXECUTE FUNCTION public.fn_dados_brasilapi_reduzir();


--
-- Name: empreiteira trg_empreiteira_touch; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER trg_empreiteira_touch BEFORE UPDATE ON public.empreiteira FOR EACH ROW EXECUTE FUNCTION public.touch_updated_at();


--
-- Name: ensaio_campo trg_ensaio_campo_touch; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER trg_ensaio_campo_touch BEFORE UPDATE ON public.ensaio_campo FOR EACH ROW EXECUTE FUNCTION public.touch_updated_at();


--
-- Name: ensaio trg_ensaio_touch; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER trg_ensaio_touch BEFORE UPDATE ON public.ensaio FOR EACH ROW EXECUTE FUNCTION public.touch_updated_at();


--
-- Name: equipamento trg_equipamento_codigo; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER trg_equipamento_codigo BEFORE INSERT ON public.equipamento FOR EACH ROW EXECUTE FUNCTION public.fn_equipamento_gera_codigo();


--
-- Name: equipamento trg_equipamento_touch; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER trg_equipamento_touch BEFORE UPDATE ON public.equipamento FOR EACH ROW EXECUTE FUNCTION public.touch_updated_at();


--
-- Name: estudo_concreto trg_estudo_concreto_touch; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER trg_estudo_concreto_touch BEFORE UPDATE ON public.estudo_concreto FOR EACH ROW EXECUTE FUNCTION public.touch_updated_at();


--
-- Name: estudo_solo trg_estudo_solo_touch; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER trg_estudo_solo_touch BEFORE UPDATE ON public.estudo_solo FOR EACH ROW EXECUTE FUNCTION public.touch_updated_at();


--
-- Name: etapa_obra trg_etapa_obra_touch; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER trg_etapa_obra_touch BEFORE UPDATE ON public.etapa_obra FOR EACH ROW EXECUTE FUNCTION public.touch_updated_at();


--
-- Name: fe_habilitada trg_fe_habilitada_touch; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER trg_fe_habilitada_touch BEFORE UPDATE ON public.fe_habilitada FOR EACH ROW EXECUTE FUNCTION public.touch_updated_at();


--
-- Name: ficha_en_saio trg_ficha_codigo_exibicao; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER trg_ficha_codigo_exibicao BEFORE INSERT ON public.ficha_en_saio FOR EACH ROW EXECUTE FUNCTION public.fn_ficha_codigo_exibicao();


--
-- Name: ficha_equipamento trg_ficha_equipamento_trava_final; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER trg_ficha_equipamento_trava_final BEFORE INSERT OR DELETE OR UPDATE ON public.ficha_equipamento FOR EACH ROW EXECUTE FUNCTION public.fn_ficha_equipamento_trava_final();


--
-- Name: ficha_en_saio trg_ficha_touch; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER trg_ficha_touch BEFORE UPDATE ON public.ficha_en_saio FOR EACH ROW EXECUTE FUNCTION public.touch_updated_at();


--
-- Name: ficha_en_saio trg_ficha_trava_final; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER trg_ficha_trava_final BEFORE DELETE OR UPDATE ON public.ficha_en_saio FOR EACH ROW EXECUTE FUNCTION public.fn_ficha_trava_final();


--
-- Name: ficha_en_saio trg_ficha_unique_id; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER trg_ficha_unique_id BEFORE INSERT ON public.ficha_en_saio FOR EACH ROW EXECUTE FUNCTION public.fn_ficha_unique_id();


--
-- Name: ficha_en_saio trg_ficha_versao; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER trg_ficha_versao BEFORE UPDATE ON public.ficha_en_saio FOR EACH ROW EXECUTE FUNCTION public.fn_ficha_versao();


--
-- Name: fornecedor trg_fornecedor_brasilapi_reduzir; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER trg_fornecedor_brasilapi_reduzir BEFORE INSERT OR UPDATE OF dados_brasilapi ON public.fornecedor FOR EACH ROW EXECUTE FUNCTION public.fn_dados_brasilapi_reduzir();


--
-- Name: fornecedor trg_fornecedor_touch; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER trg_fornecedor_touch BEFORE UPDATE ON public.fornecedor FOR EACH ROW EXECUTE FUNCTION public.touch_updated_at();


--
-- Name: fresagem_registro trg_fresagem_touch; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER trg_fresagem_touch BEFORE UPDATE ON public.fresagem_registro FOR EACH ROW EXECUTE FUNCTION public.touch_updated_at();


--
-- Name: gate_regra trg_gate_regra_touch; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER trg_gate_regra_touch BEFORE UPDATE ON public.gate_regra FOR EACH ROW EXECUTE FUNCTION public.touch_updated_at();


--
-- Name: jazida_analise trg_jazida_analise_touch; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER trg_jazida_analise_touch BEFORE UPDATE ON public.jazida_analise FOR EACH ROW EXECUTE FUNCTION public.touch_updated_at();


--
-- Name: jazida_etapa trg_jazida_etapa_touch; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER trg_jazida_etapa_touch BEFORE UPDATE ON public.jazida_etapa FOR EACH ROW EXECUTE FUNCTION public.touch_updated_at();


--
-- Name: jazida_evidencia trg_jazida_evidencia_touch; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER trg_jazida_evidencia_touch BEFORE UPDATE ON public.jazida_evidencia FOR EACH ROW EXECUTE FUNCTION public.touch_updated_at();


--
-- Name: jazida_malha trg_jazida_malha_touch; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER trg_jazida_malha_touch BEFORE UPDATE ON public.jazida_malha FOR EACH ROW EXECUTE FUNCTION public.touch_updated_at();


--
-- Name: jazida_nc trg_jazida_nc_touch; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER trg_jazida_nc_touch BEFORE UPDATE ON public.jazida_nc FOR EACH ROW EXECUTE FUNCTION public.touch_updated_at();


--
-- Name: jazida trg_jazida_touch; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER trg_jazida_touch BEFORE UPDATE ON public.jazida FOR EACH ROW EXECUTE FUNCTION public.touch_updated_at();


--
-- Name: laboratorio trg_laboratorio_touch; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER trg_laboratorio_touch BEFORE UPDATE ON public.laboratorio FOR EACH ROW EXECUTE FUNCTION public.touch_updated_at();


--
-- Name: limite_aceite trg_limite_aceite_touch; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER trg_limite_aceite_touch BEFORE UPDATE ON public.limite_aceite FOR EACH ROW EXECUTE FUNCTION public.touch_updated_at();


--
-- Name: limite_aceite trg_limite_obra_mais_restritivo; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER trg_limite_obra_mais_restritivo BEFORE INSERT OR UPDATE ON public.limite_aceite FOR EACH ROW EXECUTE FUNCTION public.fn_limite_obra_mais_restritivo();


--
-- Name: lote_usinagem trg_lote_ciclo_guard; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER trg_lote_ciclo_guard BEFORE INSERT OR UPDATE ON public.lote_usinagem FOR EACH ROW EXECUTE FUNCTION public.fn_lote_ciclo_guard();


--
-- Name: lote_concessao trg_lote_concessao_touch; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER trg_lote_concessao_touch BEFORE UPDATE ON public.lote_concessao FOR EACH ROW EXECUTE FUNCTION public.touch_updated_at();


--
-- Name: lote_faixa trg_lote_faixa_sobreposicao_fisica; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER trg_lote_faixa_sobreposicao_fisica BEFORE INSERT OR UPDATE OF projeto_id, rodovia, km_inicial, km_final ON public.lote_faixa FOR EACH ROW EXECUTE FUNCTION public.lote_faixa_checa_sobreposicao_fisica();


--
-- Name: lote_faixa trg_lote_faixa_th; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER trg_lote_faixa_th AFTER INSERT OR DELETE OR UPDATE OF rodovia, km_inicial, km_final, lote_concessao_id ON public.lote_faixa FOR EACH ROW EXECUTE FUNCTION public.lote_faixa_atualizar_th();


--
-- Name: lote_faixa trg_lote_faixa_touch; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER trg_lote_faixa_touch BEFORE UPDATE ON public.lote_faixa FOR EACH ROW EXECUTE FUNCTION public.touch_updated_at();


--
-- Name: lote_usinagem trg_lote_touch; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER trg_lote_touch BEFORE UPDATE ON public.lote_usinagem FOR EACH ROW EXECUTE FUNCTION public.touch_updated_at();


--
-- Name: malha_marco trg_malha_marco_touch; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER trg_malha_marco_touch BEFORE UPDATE ON public.malha_marco FOR EACH ROW EXECUTE FUNCTION public.touch_updated_at();


--
-- Name: projeto_membership trg_membership_touch; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER trg_membership_touch BEFORE UPDATE ON public.projeto_membership FOR EACH ROW EXECUTE FUNCTION public.touch_updated_at();


--
-- Name: nota_fiscal trg_nf_touch; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER trg_nf_touch BEFORE UPDATE ON public.nota_fiscal FOR EACH ROW EXECUTE FUNCTION public.touch_updated_at();


--
-- Name: obra_faixa trg_obra_faixa_derivar_geom; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER trg_obra_faixa_derivar_geom BEFORE INSERT OR UPDATE OF rodovia, km_inicial, km_final ON public.obra_faixa FOR EACH ROW EXECUTE FUNCTION public.obra_faixa_derivar_geom();


--
-- Name: obra_faixa trg_obra_faixa_preencher_obra_geom; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER trg_obra_faixa_preencher_obra_geom AFTER INSERT ON public.obra_faixa FOR EACH ROW EXECUTE FUNCTION public.obra_faixa_preencher_obra_geom();


--
-- Name: obra_faixa trg_obra_faixa_renomear_obra; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER trg_obra_faixa_renomear_obra AFTER INSERT OR UPDATE OF rodovia, km_inicial, km_final, ordem, sentido ON public.obra_faixa FOR EACH ROW EXECUTE FUNCTION public.obra_faixa_renomear_obra();


--
-- Name: obra_faixa trg_obra_faixa_th; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER trg_obra_faixa_th AFTER INSERT OR DELETE OR UPDATE OF rodovia, km_inicial, km_final ON public.obra_faixa FOR EACH ROW EXECUTE FUNCTION public.obra_faixa_atualizar_th();


--
-- Name: obra_faixa trg_obra_faixa_touch; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER trg_obra_faixa_touch BEFORE UPDATE ON public.obra_faixa FOR EACH ROW EXECUTE FUNCTION public.touch_updated_at();


--
-- Name: obra trg_obra_guardar_nome_base; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER trg_obra_guardar_nome_base BEFORE INSERT OR UPDATE OF nome_base ON public.obra FOR EACH ROW EXECUTE FUNCTION public.obra_guardar_nome_base();


--
-- Name: obra trg_obra_localizacao_valida; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER trg_obra_localizacao_valida BEFORE INSERT OR UPDATE OF tipo_catalogo, localizacao_estado, localizacao_estudo_data, localizacao_estudo_ref, localizacao_confirmada_por, localizacao_confirmada_em ON public.obra FOR EACH ROW EXECUTE FUNCTION public.obra_localizacao_valida();


--
-- Name: obra trg_obra_principal_valida; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER trg_obra_principal_valida BEFORE INSERT OR UPDATE OF obra_principal_id, tipo_catalogo ON public.obra FOR EACH ROW EXECUTE FUNCTION public.obra_principal_valida();


--
-- Name: obra trg_obra_tipo_renomear_obra; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER trg_obra_tipo_renomear_obra AFTER UPDATE OF tipo_catalogo, tipo_cliente_id ON public.obra FOR EACH ROW WHEN (((old.tipo_catalogo IS DISTINCT FROM new.tipo_catalogo) OR (old.tipo_cliente_id IS DISTINCT FROM new.tipo_cliente_id))) EXECUTE FUNCTION public.obra_tipo_renomear_obra();


--
-- Name: obra trg_obra_touch; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER trg_obra_touch BEFORE UPDATE ON public.obra FOR EACH ROW EXECUTE FUNCTION public.touch_updated_at();


--
-- Name: obra_empreiteira trg_oe_touch; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER trg_oe_touch BEFORE UPDATE ON public.obra_empreiteira FOR EACH ROW EXECUTE FUNCTION public.touch_updated_at();


--
-- Name: obra_laboratorio trg_ol_touch; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER trg_ol_touch BEFORE UPDATE ON public.obra_laboratorio FOR EACH ROW EXECUTE FUNCTION public.touch_updated_at();


--
-- Name: pavimento_camada_tipo trg_pav_camada_tipo_touch; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER trg_pav_camada_tipo_touch BEFORE UPDATE ON public.pavimento_camada_tipo FOR EACH ROW EXECUTE FUNCTION public.touch_updated_at();


--
-- Name: pavimento_dimensionamento trg_pav_dim_touch; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER trg_pav_dim_touch BEFORE UPDATE ON public.pavimento_dimensionamento FOR EACH ROW EXECUTE FUNCTION public.touch_updated_at();


--
-- Name: plano_controle_tecnologico trg_pct_touch; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER trg_pct_touch BEFORE UPDATE ON public.plano_controle_tecnologico FOR EACH ROW EXECUTE FUNCTION public.touch_updated_at();


--
-- Name: producao_etapa trg_pe_touch; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER trg_pe_touch BEFORE UPDATE ON public.producao_etapa FOR EACH ROW EXECUTE FUNCTION public.touch_updated_at();


--
-- Name: estoque_pilha trg_pilha_touch; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER trg_pilha_touch BEFORE UPDATE ON public.estoque_pilha FOR EACH ROW EXECUTE FUNCTION public.touch_updated_at();


--
-- Name: periodo_medicao trg_pm_aplicacao_aberta; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER trg_pm_aplicacao_aberta BEFORE UPDATE OF status ON public.periodo_medicao FOR EACH ROW WHEN (((old.status = 'aberto'::text) AND (new.status IS DISTINCT FROM 'aberto'::text))) EXECUTE FUNCTION public.fn_pm_aplicacao_aberta();


--
-- Name: periodo_medicao trg_pm_immutable; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER trg_pm_immutable BEFORE UPDATE ON public.periodo_medicao FOR EACH ROW EXECUTE FUNCTION public.fn_periodo_medicao_immutable();


--
-- Name: periodo_medicao trg_pm_touch; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER trg_pm_touch BEFORE UPDATE ON public.periodo_medicao FOR EACH ROW EXECUTE FUNCTION public.touch_updated_at();


--
-- Name: periodo_medicao trg_pm_vincula_aplicacoes; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER trg_pm_vincula_aplicacoes AFTER INSERT ON public.periodo_medicao FOR EACH ROW EXECUTE FUNCTION public.fn_pm_vincula_aplicacoes();


--
-- Name: ponto_coleta_camada trg_ponto_coleta_camada_touch; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER trg_ponto_coleta_camada_touch BEFORE UPDATE ON public.ponto_coleta_camada FOR EACH ROW EXECUTE FUNCTION public.touch_updated_at();


--
-- Name: ponto_coleta trg_ponto_coleta_touch; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER trg_ponto_coleta_touch BEFORE UPDATE ON public.ponto_coleta FOR EACH ROW EXECUTE FUNCTION public.touch_updated_at();


--
-- Name: plano_qualidade_meta trg_pqm_touch; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER trg_pqm_touch BEFORE UPDATE ON public.plano_qualidade_meta FOR EACH ROW EXECUTE FUNCTION public.touch_updated_at();


--
-- Name: producao_etapa trg_producao_periodo_aberto; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER trg_producao_periodo_aberto BEFORE INSERT OR DELETE OR UPDATE ON public.producao_etapa FOR EACH ROW EXECUTE FUNCTION public.fn_producao_periodo_aberto();


--
-- Name: projeto trg_projeto_touch; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER trg_projeto_touch BEFORE UPDATE ON public.projeto FOR EACH ROW EXECUTE FUNCTION public.touch_updated_at();


--
-- Name: saida_carga trg_saida_atualiza_lote; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER trg_saida_atualiza_lote AFTER INSERT OR UPDATE OF status, peso_t ON public.saida_carga FOR EACH ROW EXECUTE FUNCTION public.fn_saida_atualiza_lote();


--
-- Name: saida_carga trg_saida_sem_foto_original; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER trg_saida_sem_foto_original BEFORE INSERT OR UPDATE OF foto_caminhao_original_key ON public.saida_carga FOR EACH ROW EXECUTE FUNCTION public.fn_saida_sem_foto_original();


--
-- Name: spot_check_acesso trg_sca_touch; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER trg_sca_touch BEFORE UPDATE ON public.spot_check_acesso FOR EACH ROW EXECUTE FUNCTION public.touch_updated_at();


--
-- Name: segmento trg_segmento_touch; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER trg_segmento_touch BEFORE UPDATE ON public.segmento FOR EACH ROW EXECUTE FUNCTION public.touch_updated_at();


--
-- Name: sondagem_anexo trg_sondagem_anexo_rascunho_sem_pdf; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER trg_sondagem_anexo_rascunho_sem_pdf AFTER DELETE ON public.sondagem_anexo FOR EACH ROW EXECUTE FUNCTION public.sondagem_anexo_rascunho_sem_pdf();


--
-- Name: sondagem_camada trg_sondagem_camada_sobreposicao; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER trg_sondagem_camada_sobreposicao BEFORE INSERT OR UPDATE OF prof_de_m, prof_ate_m, sondagem_id ON public.sondagem_camada FOR EACH ROW EXECUTE FUNCTION public.sondagem_camada_sem_sobreposicao();


--
-- Name: sondagem_camada trg_sondagem_camada_touch; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER trg_sondagem_camada_touch BEFORE UPDATE ON public.sondagem_camada FOR EACH ROW EXECUTE FUNCTION public.touch_updated_at();


--
-- Name: sondagem trg_sondagem_soft_delete_admin; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER trg_sondagem_soft_delete_admin BEFORE UPDATE OF excluido_em ON public.sondagem FOR EACH ROW EXECUTE FUNCTION public.sondagem_soft_delete_admin();


--
-- Name: sondagem trg_sondagem_touch; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER trg_sondagem_touch BEFORE UPDATE ON public.sondagem FOR EACH ROW EXECUTE FUNCTION public.touch_updated_at();


--
-- Name: sondagem_unidade trg_sondagem_unidade_touch; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER trg_sondagem_unidade_touch BEFORE UPDATE ON public.sondagem_unidade FOR EACH ROW EXECUTE FUNCTION public.touch_updated_at();


--
-- Name: tanque_ligante trg_tanque_ligante_touch; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER trg_tanque_ligante_touch BEFORE UPDATE ON public.tanque_ligante FOR EACH ROW EXECUTE FUNCTION public.touch_updated_at();


--
-- Name: tarefa trg_tarefa_nc_antes_insert; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER trg_tarefa_nc_antes_insert BEFORE INSERT ON public.tarefa FOR EACH ROW WHEN ((new.origem_tipo = 'nc'::text)) EXECUTE FUNCTION public.tarefa_nc_antes_insert();


--
-- Name: tarefa trg_tarefa_nc_antes_update; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER trg_tarefa_nc_antes_update BEFORE UPDATE ON public.tarefa FOR EACH ROW WHEN ((old.origem_tipo = 'nc'::text)) EXECUTE FUNCTION public.tarefa_nc_antes_update();


--
-- Name: tarefa_nc trg_tarefa_nc_dados_antes_update; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER trg_tarefa_nc_dados_antes_update BEFORE UPDATE ON public.tarefa_nc FOR EACH ROW EXECUTE FUNCTION public.tarefa_nc_dados_antes_update();


--
-- Name: tarefa trg_tarefa_nc_depois_insert; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER trg_tarefa_nc_depois_insert AFTER INSERT ON public.tarefa FOR EACH ROW WHEN ((new.origem_tipo = 'nc'::text)) EXECUTE FUNCTION public.tarefa_nc_depois_insert();


--
-- Name: tarefa trg_tarefa_numero_imutavel; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER trg_tarefa_numero_imutavel BEFORE UPDATE ON public.tarefa FOR EACH ROW WHEN ((old.numero IS DISTINCT FROM new.numero)) EXECUTE FUNCTION public.fn_tarefa_numero_imutavel();


--
-- Name: tarefa trg_tarefa_numero_insert; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER trg_tarefa_numero_insert BEFORE INSERT ON public.tarefa FOR EACH ROW EXECUTE FUNCTION public.fn_tarefa_numero_insert();


--
-- Name: tarefa trg_tarefa_posicao_padrao; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER trg_tarefa_posicao_padrao BEFORE INSERT OR UPDATE OF status, posicao ON public.tarefa FOR EACH ROW EXECUTE FUNCTION public.tarefa_posicao_padrao();


--
-- Name: tarefa_subtarefa trg_tarefa_subtarefa_touch; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER trg_tarefa_subtarefa_touch BEFORE UPDATE ON public.tarefa_subtarefa FOR EACH ROW EXECUTE FUNCTION public.touch_updated_at();


--
-- Name: tarefa trg_tarefa_touch; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER trg_tarefa_touch BEFORE UPDATE ON public.tarefa FOR EACH ROW EXECUTE FUNCTION public.touch_updated_at();


--
-- Name: tenant trg_tenant_seed_pavimento_camada_tipo; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER trg_tenant_seed_pavimento_camada_tipo AFTER INSERT ON public.tenant FOR EACH ROW EXECUTE FUNCTION public.fn_pavimento_camada_tipo_seed();


--
-- Name: tenant trg_tenant_touch; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER trg_tenant_touch BEFORE UPDATE ON public.tenant FOR EACH ROW EXECUTE FUNCTION public.touch_updated_at();


--
-- Name: tipo_obra_cliente trg_tipo_obra_cliente_touch; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER trg_tipo_obra_cliente_touch BEFORE UPDATE ON public.tipo_obra_cliente FOR EACH ROW EXECUTE FUNCTION public.touch_updated_at();


--
-- Name: tenant_politica_privacidade trg_tpp_antes_insert; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER trg_tpp_antes_insert BEFORE INSERT ON public.tenant_politica_privacidade FOR EACH ROW EXECUTE FUNCTION public.fn_tpp_antes_insert();


--
-- Name: transferencia_rap trg_transferencia_touch; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER trg_transferencia_touch BEFORE UPDATE ON public.transferencia_rap FOR EACH ROW EXECUTE FUNCTION public.touch_updated_at();


--
-- Name: trecho_homogeneo trg_trecho_homogeneo_touch; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER trg_trecho_homogeneo_touch BEFORE UPDATE ON public.trecho_homogeneo FOR EACH ROW EXECUTE FUNCTION public.touch_updated_at();


--
-- Name: trecho trg_trecho_touch; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER trg_trecho_touch BEFORE UPDATE ON public.trecho FOR EACH ROW EXECUTE FUNCTION public.touch_updated_at();


--
-- Name: usina trg_usina_brasilapi_reduzir; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER trg_usina_brasilapi_reduzir BEFORE INSERT OR UPDATE OF dados_brasilapi ON public.usina FOR EACH ROW EXECUTE FUNCTION public.fn_dados_brasilapi_reduzir();


--
-- Name: usina trg_usina_codigo_nao_apaga; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER trg_usina_codigo_nao_apaga BEFORE UPDATE OF codigo ON public.usina FOR EACH ROW EXECUTE FUNCTION public.fn_usina_codigo_nao_apaga();


--
-- Name: usina trg_usina_touch; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER trg_usina_touch BEFORE UPDATE ON public.usina FOR EACH ROW EXECUTE FUNCTION public.touch_updated_at();


--
-- Name: usina trg_usina_vincula_obra_origem; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER trg_usina_vincula_obra_origem AFTER INSERT ON public.usina FOR EACH ROW EXECUTE FUNCTION public.fn_usina_vincula_obra_origem();


--
-- Name: aceite_termos aceite_termos_tenant_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.aceite_termos
    ADD CONSTRAINT aceite_termos_tenant_id_fkey FOREIGN KEY (tenant_id) REFERENCES public.tenant(id) ON DELETE CASCADE;


--
-- Name: aceite_termos aceite_termos_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.aceite_termos
    ADD CONSTRAINT aceite_termos_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.app_user(id) ON DELETE CASCADE;


--
-- Name: amostra amostra_criado_por_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.amostra
    ADD CONSTRAINT amostra_criado_por_fkey FOREIGN KEY (criado_por) REFERENCES public.app_user(id) ON DELETE SET NULL;


--
-- Name: amostra amostra_ponto_coleta_camada_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.amostra
    ADD CONSTRAINT amostra_ponto_coleta_camada_id_fkey FOREIGN KEY (ponto_coleta_camada_id) REFERENCES public.ponto_coleta_camada(id) ON DELETE CASCADE;


--
-- Name: amostra amostra_tenant_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.amostra
    ADD CONSTRAINT amostra_tenant_id_fkey FOREIGN KEY (tenant_id) REFERENCES public.tenant(id) ON DELETE CASCADE;


--
-- Name: anexo anexo_criado_por_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.anexo
    ADD CONSTRAINT anexo_criado_por_fkey FOREIGN KEY (criado_por) REFERENCES public.app_user(id);


--
-- Name: anexo anexo_obra_fk; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.anexo
    ADD CONSTRAINT anexo_obra_fk FOREIGN KEY (obra_id) REFERENCES public.obra(id) ON DELETE CASCADE;


--
-- Name: anexo anexo_tenant_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.anexo
    ADD CONSTRAINT anexo_tenant_id_fkey FOREIGN KEY (tenant_id) REFERENCES public.tenant(id) ON DELETE CASCADE;


--
-- Name: aplicacao_cbuq aplicacao_cbuq_criado_por_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.aplicacao_cbuq
    ADD CONSTRAINT aplicacao_cbuq_criado_por_fkey FOREIGN KEY (criado_por) REFERENCES public.app_user(id) ON DELETE SET NULL;


--
-- Name: aplicacao_cbuq aplicacao_cbuq_fechada_por_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.aplicacao_cbuq
    ADD CONSTRAINT aplicacao_cbuq_fechada_por_fkey FOREIGN KEY (fechada_por) REFERENCES public.app_user(id) ON DELETE SET NULL;


--
-- Name: aplicacao_cbuq aplicacao_cbuq_lote_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.aplicacao_cbuq
    ADD CONSTRAINT aplicacao_cbuq_lote_id_fkey FOREIGN KEY (lote_id) REFERENCES public.lote_usinagem(id) ON DELETE SET NULL;


--
-- Name: aplicacao_cbuq aplicacao_cbuq_obra_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.aplicacao_cbuq
    ADD CONSTRAINT aplicacao_cbuq_obra_id_fkey FOREIGN KEY (obra_id) REFERENCES public.obra(id) ON DELETE CASCADE;


--
-- Name: aplicacao_cbuq aplicacao_cbuq_periodo_medicao_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.aplicacao_cbuq
    ADD CONSTRAINT aplicacao_cbuq_periodo_medicao_id_fkey FOREIGN KEY (periodo_medicao_id) REFERENCES public.periodo_medicao(id);


--
-- Name: aplicacao_cbuq aplicacao_cbuq_tenant_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.aplicacao_cbuq
    ADD CONSTRAINT aplicacao_cbuq_tenant_id_fkey FOREIGN KEY (tenant_id) REFERENCES public.tenant(id) ON DELETE CASCADE;


--
-- Name: aplicacao_cbuq aplicacao_cbuq_trecho_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.aplicacao_cbuq
    ADD CONSTRAINT aplicacao_cbuq_trecho_id_fkey FOREIGN KEY (trecho_id) REFERENCES public.trecho(id) ON DELETE RESTRICT;


--
-- Name: aplicacao_cbuq aplicacao_cbuq_usina_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.aplicacao_cbuq
    ADD CONSTRAINT aplicacao_cbuq_usina_id_fkey FOREIGN KEY (usina_id) REFERENCES public.usina(id) ON DELETE SET NULL;


--
-- Name: app_user app_user_tenant_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.app_user
    ADD CONSTRAINT app_user_tenant_id_fkey FOREIGN KEY (tenant_id) REFERENCES public.tenant(id) ON DELETE CASCADE;


--
-- Name: auditoria auditoria_obra_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.auditoria
    ADD CONSTRAINT auditoria_obra_id_fkey FOREIGN KEY (obra_id) REFERENCES public.obra(id) ON DELETE SET NULL;


--
-- Name: auditoria auditoria_project_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.auditoria
    ADD CONSTRAINT auditoria_project_id_fkey FOREIGN KEY (project_id) REFERENCES public.projeto(id) ON DELETE SET NULL;


--
-- Name: auditoria auditoria_tenant_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.auditoria
    ADD CONSTRAINT auditoria_tenant_id_fkey FOREIGN KEY (tenant_id) REFERENCES public.tenant(id) ON DELETE CASCADE;


--
-- Name: caminhao caminhao_empreiteira_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.caminhao
    ADD CONSTRAINT caminhao_empreiteira_id_fkey FOREIGN KEY (empreiteira_id) REFERENCES public.empreiteira(id);


--
-- Name: caminhao_foto caminhao_foto_caminhao_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.caminhao_foto
    ADD CONSTRAINT caminhao_foto_caminhao_id_fkey FOREIGN KEY (caminhao_id) REFERENCES public.caminhao(id) ON DELETE CASCADE;


--
-- Name: caminhao_foto caminhao_foto_tenant_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.caminhao_foto
    ADD CONSTRAINT caminhao_foto_tenant_id_fkey FOREIGN KEY (tenant_id) REFERENCES public.tenant(id) ON DELETE CASCADE;


--
-- Name: caminhao_motorista caminhao_motorista_atualizado_por_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.caminhao_motorista
    ADD CONSTRAINT caminhao_motorista_atualizado_por_fkey FOREIGN KEY (atualizado_por) REFERENCES public.app_user(id) ON DELETE SET NULL;


--
-- Name: caminhao_motorista caminhao_motorista_caminhao_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.caminhao_motorista
    ADD CONSTRAINT caminhao_motorista_caminhao_id_fkey FOREIGN KEY (caminhao_id) REFERENCES public.caminhao(id) ON DELETE CASCADE;


--
-- Name: caminhao_motorista caminhao_motorista_tenant_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.caminhao_motorista
    ADD CONSTRAINT caminhao_motorista_tenant_id_fkey FOREIGN KEY (tenant_id) REFERENCES public.tenant(id) ON DELETE CASCADE;


--
-- Name: caminhao caminhao_tenant_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.caminhao
    ADD CONSTRAINT caminhao_tenant_id_fkey FOREIGN KEY (tenant_id) REFERENCES public.tenant(id) ON DELETE CASCADE;


--
-- Name: conta_cancelada conta_cancelada_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.conta_cancelada
    ADD CONSTRAINT conta_cancelada_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.app_user(id) ON DELETE CASCADE;


--
-- Name: corpo_prova corpo_prova_criado_por_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.corpo_prova
    ADD CONSTRAINT corpo_prova_criado_por_fkey FOREIGN KEY (criado_por) REFERENCES public.app_user(id) ON DELETE SET NULL;


--
-- Name: corpo_prova corpo_prova_ensaio_campo_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.corpo_prova
    ADD CONSTRAINT corpo_prova_ensaio_campo_id_fkey FOREIGN KEY (ensaio_campo_id) REFERENCES public.ensaio_campo(id) ON DELETE CASCADE;


--
-- Name: corpo_prova corpo_prova_tenant_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.corpo_prova
    ADD CONSTRAINT corpo_prova_tenant_id_fkey FOREIGN KEY (tenant_id) REFERENCES public.tenant(id) ON DELETE CASCADE;


--
-- Name: descarga_carga descarga_carga_aplicacao_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.descarga_carga
    ADD CONSTRAINT descarga_carga_aplicacao_id_fkey FOREIGN KEY (aplicacao_id) REFERENCES public.aplicacao_cbuq(id) ON DELETE SET NULL;


--
-- Name: descarga_carga descarga_carga_cancelada_por_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.descarga_carga
    ADD CONSTRAINT descarga_carga_cancelada_por_fkey FOREIGN KEY (cancelada_por) REFERENCES public.app_user(id) ON DELETE SET NULL;


--
-- Name: descarga_carga descarga_carga_conferencia_resolvida_por_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.descarga_carga
    ADD CONSTRAINT descarga_carga_conferencia_resolvida_por_fkey FOREIGN KEY (conferencia_resolvida_por) REFERENCES public.app_user(id) ON DELETE SET NULL;


--
-- Name: descarga_carga descarga_carga_criado_por_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.descarga_carga
    ADD CONSTRAINT descarga_carga_criado_por_fkey FOREIGN KEY (criado_por) REFERENCES public.app_user(id) ON DELETE SET NULL;


--
-- Name: descarga_carga descarga_carga_lote_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.descarga_carga
    ADD CONSTRAINT descarga_carga_lote_id_fkey FOREIGN KEY (lote_id) REFERENCES public.lote_usinagem(id) ON DELETE RESTRICT;


--
-- Name: descarga_carga descarga_carga_nc_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.descarga_carga
    ADD CONSTRAINT descarga_carga_nc_id_fkey FOREIGN KEY (nc_id) REFERENCES public.tarefa(id) ON DELETE SET NULL;


--
-- Name: descarga_carga descarga_carga_nc_localizacao_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.descarga_carga
    ADD CONSTRAINT descarga_carga_nc_localizacao_id_fkey FOREIGN KEY (nc_localizacao_id) REFERENCES public.tarefa(id) ON DELETE SET NULL;


--
-- Name: descarga_carga descarga_carga_obra_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.descarga_carga
    ADD CONSTRAINT descarga_carga_obra_id_fkey FOREIGN KEY (obra_id) REFERENCES public.obra(id) ON DELETE RESTRICT;


--
-- Name: descarga_carga descarga_carga_recusa_destino_por_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.descarga_carga
    ADD CONSTRAINT descarga_carga_recusa_destino_por_fkey FOREIGN KEY (recusa_destino_por) REFERENCES public.app_user(id) ON DELETE SET NULL;


--
-- Name: descarga_carga descarga_carga_recusa_encerrada_por_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.descarga_carga
    ADD CONSTRAINT descarga_carga_recusa_encerrada_por_fkey FOREIGN KEY (recusa_encerrada_por) REFERENCES public.app_user(id) ON DELETE SET NULL;


--
-- Name: descarga_carga descarga_carga_saida_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.descarga_carga
    ADD CONSTRAINT descarga_carga_saida_id_fkey FOREIGN KEY (saida_id) REFERENCES public.saida_carga(id) ON DELETE RESTRICT;


--
-- Name: descarga_carga descarga_carga_tenant_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.descarga_carga
    ADD CONSTRAINT descarga_carga_tenant_id_fkey FOREIGN KEY (tenant_id) REFERENCES public.tenant(id) ON DELETE CASCADE;


--
-- Name: descarga_carga descarga_carga_termometro_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.descarga_carga
    ADD CONSTRAINT descarga_carga_termometro_id_fkey FOREIGN KEY (termometro_id) REFERENCES public.equipamento(id) ON DELETE RESTRICT;


--
-- Name: descarga_carga descarga_carga_usina_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.descarga_carga
    ADD CONSTRAINT descarga_carga_usina_id_fkey FOREIGN KEY (usina_id) REFERENCES public.usina(id) ON DELETE RESTRICT;


--
-- Name: empreiteira empreiteira_criado_por_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.empreiteira
    ADD CONSTRAINT empreiteira_criado_por_fkey FOREIGN KEY (criado_por) REFERENCES public.app_user(id) ON DELETE SET NULL;


--
-- Name: empreiteira empreiteira_tenant_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.empreiteira
    ADD CONSTRAINT empreiteira_tenant_id_fkey FOREIGN KEY (tenant_id) REFERENCES public.tenant(id) ON DELETE CASCADE;


--
-- Name: ensaio_campo ensaio_campo_aplicacao_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.ensaio_campo
    ADD CONSTRAINT ensaio_campo_aplicacao_id_fkey FOREIGN KEY (aplicacao_id) REFERENCES public.aplicacao_cbuq(id) ON DELETE SET NULL;


--
-- Name: ensaio_campo ensaio_campo_criado_por_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.ensaio_campo
    ADD CONSTRAINT ensaio_campo_criado_por_fkey FOREIGN KEY (criado_por) REFERENCES public.app_user(id) ON DELETE SET NULL;


--
-- Name: ensaio_campo ensaio_campo_obra_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.ensaio_campo
    ADD CONSTRAINT ensaio_campo_obra_id_fkey FOREIGN KEY (obra_id) REFERENCES public.obra(id) ON DELETE CASCADE;


--
-- Name: ensaio_campo ensaio_campo_tenant_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.ensaio_campo
    ADD CONSTRAINT ensaio_campo_tenant_id_fkey FOREIGN KEY (tenant_id) REFERENCES public.tenant(id) ON DELETE CASCADE;


--
-- Name: ensaio_campo ensaio_campo_trecho_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.ensaio_campo
    ADD CONSTRAINT ensaio_campo_trecho_id_fkey FOREIGN KEY (trecho_id) REFERENCES public.trecho(id) ON DELETE RESTRICT;


--
-- Name: ensaio ensaio_criado_por_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.ensaio
    ADD CONSTRAINT ensaio_criado_por_fkey FOREIGN KEY (criado_por) REFERENCES public.app_user(id) ON DELETE SET NULL;


--
-- Name: ensaio_equipamento ensaio_equipamento_ensaio_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.ensaio_equipamento
    ADD CONSTRAINT ensaio_equipamento_ensaio_id_fkey FOREIGN KEY (ensaio_id) REFERENCES public.ensaio(id) ON DELETE CASCADE;


--
-- Name: ensaio_equipamento ensaio_equipamento_equipamento_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.ensaio_equipamento
    ADD CONSTRAINT ensaio_equipamento_equipamento_id_fkey FOREIGN KEY (equipamento_id) REFERENCES public.equipamento(id) ON DELETE RESTRICT;


--
-- Name: ensaio_equipamento ensaio_equipamento_tenant_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.ensaio_equipamento
    ADD CONSTRAINT ensaio_equipamento_tenant_id_fkey FOREIGN KEY (tenant_id) REFERENCES public.tenant(id) ON DELETE CASCADE;


--
-- Name: ensaio ensaio_laboratorio_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.ensaio
    ADD CONSTRAINT ensaio_laboratorio_id_fkey FOREIGN KEY (laboratorio_id) REFERENCES public.laboratorio(id) ON DELETE SET NULL;


--
-- Name: ensaio ensaio_obra_fk; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.ensaio
    ADD CONSTRAINT ensaio_obra_fk FOREIGN KEY (obra_id) REFERENCES public.obra(id) ON DELETE CASCADE;


--
-- Name: ensaio ensaio_tenant_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.ensaio
    ADD CONSTRAINT ensaio_tenant_id_fkey FOREIGN KEY (tenant_id) REFERENCES public.tenant(id) ON DELETE CASCADE;


--
-- Name: equipamento equipamento_criado_por_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.equipamento
    ADD CONSTRAINT equipamento_criado_por_fkey FOREIGN KEY (criado_por) REFERENCES public.app_user(id) ON DELETE SET NULL;


--
-- Name: equipamento equipamento_tenant_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.equipamento
    ADD CONSTRAINT equipamento_tenant_id_fkey FOREIGN KEY (tenant_id) REFERENCES public.tenant(id) ON DELETE CASCADE;


--
-- Name: equipamento_tipo_ensaio equipamento_tipo_ensaio_equipamento_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.equipamento_tipo_ensaio
    ADD CONSTRAINT equipamento_tipo_ensaio_equipamento_id_fkey FOREIGN KEY (equipamento_id) REFERENCES public.equipamento(id) ON DELETE CASCADE;


--
-- Name: equipamento_tipo_ensaio equipamento_tipo_ensaio_tenant_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.equipamento_tipo_ensaio
    ADD CONSTRAINT equipamento_tipo_ensaio_tenant_id_fkey FOREIGN KEY (tenant_id) REFERENCES public.tenant(id) ON DELETE CASCADE;


--
-- Name: estoque_pilha estoque_pilha_criado_por_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.estoque_pilha
    ADD CONSTRAINT estoque_pilha_criado_por_fkey FOREIGN KEY (criado_por) REFERENCES public.app_user(id) ON DELETE SET NULL;


--
-- Name: estoque_pilha estoque_pilha_obra_fk; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.estoque_pilha
    ADD CONSTRAINT estoque_pilha_obra_fk FOREIGN KEY (obra_id) REFERENCES public.obra(id) ON DELETE CASCADE;


--
-- Name: estoque_pilha estoque_pilha_tenant_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.estoque_pilha
    ADD CONSTRAINT estoque_pilha_tenant_id_fkey FOREIGN KEY (tenant_id) REFERENCES public.tenant(id) ON DELETE CASCADE;


--
-- Name: estoque_pilha estoque_pilha_usina_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.estoque_pilha
    ADD CONSTRAINT estoque_pilha_usina_id_fkey FOREIGN KEY (usina_id) REFERENCES public.usina(id) ON DELETE SET NULL;


--
-- Name: estudo_concreto estudo_concreto_criado_por_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.estudo_concreto
    ADD CONSTRAINT estudo_concreto_criado_por_fkey FOREIGN KEY (criado_por) REFERENCES public.app_user(id) ON DELETE SET NULL;


--
-- Name: estudo_concreto estudo_concreto_project_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.estudo_concreto
    ADD CONSTRAINT estudo_concreto_project_id_fkey FOREIGN KEY (project_id) REFERENCES public.projeto(id) ON DELETE CASCADE;


--
-- Name: estudo_concreto estudo_concreto_tenant_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.estudo_concreto
    ADD CONSTRAINT estudo_concreto_tenant_id_fkey FOREIGN KEY (tenant_id) REFERENCES public.tenant(id) ON DELETE CASCADE;


--
-- Name: estudo_solo estudo_solo_criado_por_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.estudo_solo
    ADD CONSTRAINT estudo_solo_criado_por_fkey FOREIGN KEY (criado_por) REFERENCES public.app_user(id) ON DELETE SET NULL;


--
-- Name: estudo_solo estudo_solo_jazida_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.estudo_solo
    ADD CONSTRAINT estudo_solo_jazida_id_fkey FOREIGN KEY (jazida_id) REFERENCES public.jazida(id) ON DELETE SET NULL;


--
-- Name: estudo_solo estudo_solo_project_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.estudo_solo
    ADD CONSTRAINT estudo_solo_project_id_fkey FOREIGN KEY (project_id) REFERENCES public.projeto(id) ON DELETE CASCADE;


--
-- Name: estudo_solo estudo_solo_tenant_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.estudo_solo
    ADD CONSTRAINT estudo_solo_tenant_id_fkey FOREIGN KEY (tenant_id) REFERENCES public.tenant(id) ON DELETE CASCADE;


--
-- Name: etapa_obra etapa_obra_criado_por_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.etapa_obra
    ADD CONSTRAINT etapa_obra_criado_por_fkey FOREIGN KEY (criado_por) REFERENCES public.app_user(id);


--
-- Name: etapa_obra etapa_obra_obra_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.etapa_obra
    ADD CONSTRAINT etapa_obra_obra_id_fkey FOREIGN KEY (obra_id) REFERENCES public.obra(id) ON DELETE CASCADE;


--
-- Name: etapa_obra etapa_obra_tenant_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.etapa_obra
    ADD CONSTRAINT etapa_obra_tenant_id_fkey FOREIGN KEY (tenant_id) REFERENCES public.tenant(id) ON DELETE CASCADE;


--
-- Name: fe_habilitada fe_habilitada_criado_por_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.fe_habilitada
    ADD CONSTRAINT fe_habilitada_criado_por_fkey FOREIGN KEY (criado_por) REFERENCES public.app_user(id) ON DELETE SET NULL;


--
-- Name: fe_habilitada fe_habilitada_obra_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.fe_habilitada
    ADD CONSTRAINT fe_habilitada_obra_id_fkey FOREIGN KEY (obra_id) REFERENCES public.obra(id) ON DELETE CASCADE;


--
-- Name: fe_habilitada fe_habilitada_tenant_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.fe_habilitada
    ADD CONSTRAINT fe_habilitada_tenant_id_fkey FOREIGN KEY (tenant_id) REFERENCES public.tenant(id) ON DELETE CASCADE;


--
-- Name: ficha_en_saio ficha_en_saio_atualizado_por_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.ficha_en_saio
    ADD CONSTRAINT ficha_en_saio_atualizado_por_fkey FOREIGN KEY (atualizado_por) REFERENCES public.app_user(id) ON DELETE SET NULL;


--
-- Name: ficha_en_saio ficha_en_saio_criado_por_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.ficha_en_saio
    ADD CONSTRAINT ficha_en_saio_criado_por_fkey FOREIGN KEY (criado_por) REFERENCES public.app_user(id) ON DELETE SET NULL;


--
-- Name: ficha_en_saio ficha_en_saio_ensaiado_por_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.ficha_en_saio
    ADD CONSTRAINT ficha_en_saio_ensaiado_por_fkey FOREIGN KEY (ensaiado_por) REFERENCES public.app_user(id) ON DELETE SET NULL;


--
-- Name: ficha_en_saio ficha_en_saio_ensaio_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.ficha_en_saio
    ADD CONSTRAINT ficha_en_saio_ensaio_id_fkey FOREIGN KEY (ensaio_id) REFERENCES public.ensaio(id) ON DELETE SET NULL;


--
-- Name: ficha_en_saio ficha_en_saio_etapa_obra_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.ficha_en_saio
    ADD CONSTRAINT ficha_en_saio_etapa_obra_id_fkey FOREIGN KEY (etapa_obra_id) REFERENCES public.etapa_obra(id) ON DELETE SET NULL;


--
-- Name: ficha_en_saio ficha_en_saio_lote_usinagem_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.ficha_en_saio
    ADD CONSTRAINT ficha_en_saio_lote_usinagem_id_fkey FOREIGN KEY (lote_usinagem_id) REFERENCES public.lote_usinagem(id) ON DELETE SET NULL;


--
-- Name: ficha_en_saio ficha_en_saio_nfe_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.ficha_en_saio
    ADD CONSTRAINT ficha_en_saio_nfe_id_fkey FOREIGN KEY (nfe_id) REFERENCES public.nota_fiscal(id) ON DELETE SET NULL;


--
-- Name: ficha_en_saio ficha_en_saio_obra_fk; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.ficha_en_saio
    ADD CONSTRAINT ficha_en_saio_obra_fk FOREIGN KEY (obra_id) REFERENCES public.obra(id) ON DELETE CASCADE;


--
-- Name: ficha_en_saio ficha_en_saio_projeto_dosagem_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.ficha_en_saio
    ADD CONSTRAINT ficha_en_saio_projeto_dosagem_id_fkey FOREIGN KEY (projeto_dosagem_id) REFERENCES public.projeto_dosagem(id) ON DELETE SET NULL;


--
-- Name: ficha_en_saio ficha_en_saio_tenant_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.ficha_en_saio
    ADD CONSTRAINT ficha_en_saio_tenant_id_fkey FOREIGN KEY (tenant_id) REFERENCES public.tenant(id) ON DELETE CASCADE;


--
-- Name: ficha_en_saio ficha_en_saio_validado_por_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.ficha_en_saio
    ADD CONSTRAINT ficha_en_saio_validado_por_fkey FOREIGN KEY (validado_por) REFERENCES public.app_user(id) ON DELETE SET NULL;


--
-- Name: ficha_en_saio_versao ficha_en_saio_versao_alterado_por_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.ficha_en_saio_versao
    ADD CONSTRAINT ficha_en_saio_versao_alterado_por_fkey FOREIGN KEY (alterado_por) REFERENCES public.app_user(id) ON DELETE SET NULL;


--
-- Name: ficha_en_saio_versao ficha_en_saio_versao_ficha_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.ficha_en_saio_versao
    ADD CONSTRAINT ficha_en_saio_versao_ficha_id_fkey FOREIGN KEY (ficha_id) REFERENCES public.ficha_en_saio(id) ON DELETE CASCADE;


--
-- Name: ficha_en_saio_versao ficha_en_saio_versao_tenant_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.ficha_en_saio_versao
    ADD CONSTRAINT ficha_en_saio_versao_tenant_id_fkey FOREIGN KEY (tenant_id) REFERENCES public.tenant(id) ON DELETE CASCADE;


--
-- Name: ficha_equipamento ficha_equipamento_equipamento_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.ficha_equipamento
    ADD CONSTRAINT ficha_equipamento_equipamento_id_fkey FOREIGN KEY (equipamento_id) REFERENCES public.equipamento(id) ON DELETE RESTRICT;


--
-- Name: ficha_equipamento ficha_equipamento_ficha_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.ficha_equipamento
    ADD CONSTRAINT ficha_equipamento_ficha_id_fkey FOREIGN KEY (ficha_id) REFERENCES public.ficha_en_saio(id) ON DELETE CASCADE;


--
-- Name: ficha_equipamento ficha_equipamento_tenant_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.ficha_equipamento
    ADD CONSTRAINT ficha_equipamento_tenant_id_fkey FOREIGN KEY (tenant_id) REFERENCES public.tenant(id) ON DELETE CASCADE;


--
-- Name: fornecedor fornecedor_tenant_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.fornecedor
    ADD CONSTRAINT fornecedor_tenant_id_fkey FOREIGN KEY (tenant_id) REFERENCES public.tenant(id) ON DELETE CASCADE;


--
-- Name: fresagem_registro fresagem_registro_criado_por_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.fresagem_registro
    ADD CONSTRAINT fresagem_registro_criado_por_fkey FOREIGN KEY (criado_por) REFERENCES public.app_user(id) ON DELETE SET NULL;


--
-- Name: fresagem_registro fresagem_registro_empreiteira_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.fresagem_registro
    ADD CONSTRAINT fresagem_registro_empreiteira_id_fkey FOREIGN KEY (empreiteira_id) REFERENCES public.empreiteira(id) ON DELETE RESTRICT;


--
-- Name: fresagem_registro fresagem_registro_equipamento_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.fresagem_registro
    ADD CONSTRAINT fresagem_registro_equipamento_id_fkey FOREIGN KEY (equipamento_id) REFERENCES public.equipamento(id) ON DELETE RESTRICT;


--
-- Name: fresagem_registro fresagem_registro_obra_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.fresagem_registro
    ADD CONSTRAINT fresagem_registro_obra_id_fkey FOREIGN KEY (obra_id) REFERENCES public.obra(id) ON DELETE CASCADE;


--
-- Name: fresagem_registro fresagem_registro_patio_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.fresagem_registro
    ADD CONSTRAINT fresagem_registro_patio_id_fkey FOREIGN KEY (patio_id) REFERENCES public.estoque_pilha(id) ON DELETE RESTRICT;


--
-- Name: fresagem_registro fresagem_registro_tenant_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.fresagem_registro
    ADD CONSTRAINT fresagem_registro_tenant_id_fkey FOREIGN KEY (tenant_id) REFERENCES public.tenant(id) ON DELETE CASCADE;


--
-- Name: fresagem_registro fresagem_registro_trecho_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.fresagem_registro
    ADD CONSTRAINT fresagem_registro_trecho_id_fkey FOREIGN KEY (trecho_id) REFERENCES public.trecho(id) ON DELETE RESTRICT;


--
-- Name: fresagem_registro fresagem_registro_usina_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.fresagem_registro
    ADD CONSTRAINT fresagem_registro_usina_id_fkey FOREIGN KEY (usina_id) REFERENCES public.usina(id) ON DELETE RESTRICT;


--
-- Name: gate_regra gate_regra_criado_por_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.gate_regra
    ADD CONSTRAINT gate_regra_criado_por_fkey FOREIGN KEY (criado_por) REFERENCES public.app_user(id) ON DELETE SET NULL;


--
-- Name: gate_regra gate_regra_obra_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.gate_regra
    ADD CONSTRAINT gate_regra_obra_id_fkey FOREIGN KEY (obra_id) REFERENCES public.obra(id) ON DELETE CASCADE;


--
-- Name: gate_regra gate_regra_tenant_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.gate_regra
    ADD CONSTRAINT gate_regra_tenant_id_fkey FOREIGN KEY (tenant_id) REFERENCES public.tenant(id) ON DELETE CASCADE;


--
-- Name: jazida_analise jazida_analise_criado_por_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.jazida_analise
    ADD CONSTRAINT jazida_analise_criado_por_fkey FOREIGN KEY (criado_por) REFERENCES public.app_user(id) ON DELETE SET NULL;


--
-- Name: jazida_analise jazida_analise_jazida_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.jazida_analise
    ADD CONSTRAINT jazida_analise_jazida_id_fkey FOREIGN KEY (jazida_id) REFERENCES public.jazida(id) ON DELETE CASCADE;


--
-- Name: jazida_analise jazida_analise_tenant_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.jazida_analise
    ADD CONSTRAINT jazida_analise_tenant_id_fkey FOREIGN KEY (tenant_id) REFERENCES public.tenant(id) ON DELETE CASCADE;


--
-- Name: jazida_analise jazida_analise_validado_por_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.jazida_analise
    ADD CONSTRAINT jazida_analise_validado_por_fkey FOREIGN KEY (validado_por) REFERENCES public.app_user(id) ON DELETE SET NULL;


--
-- Name: jazida jazida_criado_por_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.jazida
    ADD CONSTRAINT jazida_criado_por_fkey FOREIGN KEY (criado_por) REFERENCES public.app_user(id) ON DELETE SET NULL;


--
-- Name: jazida_etapa jazida_etapa_criado_por_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.jazida_etapa
    ADD CONSTRAINT jazida_etapa_criado_por_fkey FOREIGN KEY (criado_por) REFERENCES public.app_user(id) ON DELETE SET NULL;


--
-- Name: jazida_etapa jazida_etapa_jazida_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.jazida_etapa
    ADD CONSTRAINT jazida_etapa_jazida_id_fkey FOREIGN KEY (jazida_id) REFERENCES public.jazida(id) ON DELETE CASCADE;


--
-- Name: jazida_etapa jazida_etapa_liberado_por_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.jazida_etapa
    ADD CONSTRAINT jazida_etapa_liberado_por_fkey FOREIGN KEY (liberado_por) REFERENCES public.app_user(id) ON DELETE SET NULL;


--
-- Name: jazida_etapa jazida_etapa_responsavel_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.jazida_etapa
    ADD CONSTRAINT jazida_etapa_responsavel_fkey FOREIGN KEY (responsavel) REFERENCES public.app_user(id) ON DELETE SET NULL;


--
-- Name: jazida_etapa jazida_etapa_tenant_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.jazida_etapa
    ADD CONSTRAINT jazida_etapa_tenant_id_fkey FOREIGN KEY (tenant_id) REFERENCES public.tenant(id) ON DELETE CASCADE;


--
-- Name: jazida_evidencia jazida_evidencia_criado_por_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.jazida_evidencia
    ADD CONSTRAINT jazida_evidencia_criado_por_fkey FOREIGN KEY (criado_por) REFERENCES public.app_user(id) ON DELETE SET NULL;


--
-- Name: jazida_evidencia jazida_evidencia_jazida_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.jazida_evidencia
    ADD CONSTRAINT jazida_evidencia_jazida_id_fkey FOREIGN KEY (jazida_id) REFERENCES public.jazida(id) ON DELETE CASCADE;


--
-- Name: jazida_evidencia jazida_evidencia_tenant_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.jazida_evidencia
    ADD CONSTRAINT jazida_evidencia_tenant_id_fkey FOREIGN KEY (tenant_id) REFERENCES public.tenant(id) ON DELETE CASCADE;


--
-- Name: jazida_malha jazida_malha_criado_por_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.jazida_malha
    ADD CONSTRAINT jazida_malha_criado_por_fkey FOREIGN KEY (criado_por) REFERENCES public.app_user(id) ON DELETE SET NULL;


--
-- Name: jazida_malha jazida_malha_jazida_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.jazida_malha
    ADD CONSTRAINT jazida_malha_jazida_id_fkey FOREIGN KEY (jazida_id) REFERENCES public.jazida(id) ON DELETE CASCADE;


--
-- Name: jazida_malha jazida_malha_tenant_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.jazida_malha
    ADD CONSTRAINT jazida_malha_tenant_id_fkey FOREIGN KEY (tenant_id) REFERENCES public.tenant(id) ON DELETE CASCADE;


--
-- Name: jazida_nc jazida_nc_criado_por_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.jazida_nc
    ADD CONSTRAINT jazida_nc_criado_por_fkey FOREIGN KEY (criado_por) REFERENCES public.app_user(id) ON DELETE SET NULL;


--
-- Name: jazida_nc jazida_nc_jazida_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.jazida_nc
    ADD CONSTRAINT jazida_nc_jazida_id_fkey FOREIGN KEY (jazida_id) REFERENCES public.jazida(id) ON DELETE CASCADE;


--
-- Name: jazida_nc jazida_nc_tenant_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.jazida_nc
    ADD CONSTRAINT jazida_nc_tenant_id_fkey FOREIGN KEY (tenant_id) REFERENCES public.tenant(id) ON DELETE CASCADE;


--
-- Name: jazida jazida_proprietario_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.jazida
    ADD CONSTRAINT jazida_proprietario_id_fkey FOREIGN KEY (proprietario_id) REFERENCES public.fornecedor(id) ON DELETE SET NULL;


--
-- Name: jazida jazida_tenant_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.jazida
    ADD CONSTRAINT jazida_tenant_id_fkey FOREIGN KEY (tenant_id) REFERENCES public.tenant(id) ON DELETE CASCADE;


--
-- Name: laboratorio laboratorio_criado_por_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.laboratorio
    ADD CONSTRAINT laboratorio_criado_por_fkey FOREIGN KEY (criado_por) REFERENCES public.app_user(id) ON DELETE SET NULL;


--
-- Name: laboratorio laboratorio_empreiteira_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.laboratorio
    ADD CONSTRAINT laboratorio_empreiteira_id_fkey FOREIGN KEY (empreiteira_id) REFERENCES public.empreiteira(id) ON DELETE SET NULL;


--
-- Name: laboratorio laboratorio_tenant_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.laboratorio
    ADD CONSTRAINT laboratorio_tenant_id_fkey FOREIGN KEY (tenant_id) REFERENCES public.tenant(id) ON DELETE CASCADE;


--
-- Name: laboratorio_tipo_ensaio laboratorio_tipo_ensaio_laboratorio_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.laboratorio_tipo_ensaio
    ADD CONSTRAINT laboratorio_tipo_ensaio_laboratorio_id_fkey FOREIGN KEY (laboratorio_id) REFERENCES public.laboratorio(id) ON DELETE CASCADE;


--
-- Name: laboratorio_tipo_ensaio laboratorio_tipo_ensaio_tenant_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.laboratorio_tipo_ensaio
    ADD CONSTRAINT laboratorio_tipo_ensaio_tenant_id_fkey FOREIGN KEY (tenant_id) REFERENCES public.tenant(id) ON DELETE CASCADE;


--
-- Name: levantamento_rap levantamento_rap_criado_por_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.levantamento_rap
    ADD CONSTRAINT levantamento_rap_criado_por_fkey FOREIGN KEY (criado_por) REFERENCES public.app_user(id);


--
-- Name: levantamento_rap levantamento_rap_obra_fk; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.levantamento_rap
    ADD CONSTRAINT levantamento_rap_obra_fk FOREIGN KEY (obra_id) REFERENCES public.obra(id) ON DELETE CASCADE;


--
-- Name: levantamento_rap levantamento_rap_pilha_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.levantamento_rap
    ADD CONSTRAINT levantamento_rap_pilha_id_fkey FOREIGN KEY (pilha_id) REFERENCES public.estoque_pilha(id) ON DELETE CASCADE;


--
-- Name: levantamento_rap levantamento_rap_tenant_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.levantamento_rap
    ADD CONSTRAINT levantamento_rap_tenant_id_fkey FOREIGN KEY (tenant_id) REFERENCES public.tenant(id) ON DELETE CASCADE;


--
-- Name: ligante_ajuste_estoque ligante_ajuste_estoque_criado_por_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.ligante_ajuste_estoque
    ADD CONSTRAINT ligante_ajuste_estoque_criado_por_fkey FOREIGN KEY (criado_por) REFERENCES public.app_user(id) ON DELETE SET NULL;


--
-- Name: ligante_ajuste_estoque ligante_ajuste_estoque_ligante_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.ligante_ajuste_estoque
    ADD CONSTRAINT ligante_ajuste_estoque_ligante_id_fkey FOREIGN KEY (ligante_id) REFERENCES public.ligante(id);


--
-- Name: ligante_ajuste_estoque ligante_ajuste_estoque_obra_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.ligante_ajuste_estoque
    ADD CONSTRAINT ligante_ajuste_estoque_obra_id_fkey FOREIGN KEY (obra_id) REFERENCES public.obra(id) ON DELETE CASCADE;


--
-- Name: ligante_ajuste_estoque ligante_ajuste_estoque_tanque_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.ligante_ajuste_estoque
    ADD CONSTRAINT ligante_ajuste_estoque_tanque_id_fkey FOREIGN KEY (tanque_id) REFERENCES public.tanque_ligante(id) ON DELETE SET NULL;


--
-- Name: ligante_ajuste_estoque ligante_ajuste_estoque_tenant_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.ligante_ajuste_estoque
    ADD CONSTRAINT ligante_ajuste_estoque_tenant_id_fkey FOREIGN KEY (tenant_id) REFERENCES public.tenant(id) ON DELETE CASCADE;


--
-- Name: ligante_ajuste_estoque ligante_ajuste_estoque_usina_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.ligante_ajuste_estoque
    ADD CONSTRAINT ligante_ajuste_estoque_usina_id_fkey FOREIGN KEY (usina_id) REFERENCES public.usina(id) ON DELETE RESTRICT;


--
-- Name: limite_aceite limite_aceite_criado_por_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.limite_aceite
    ADD CONSTRAINT limite_aceite_criado_por_fkey FOREIGN KEY (criado_por) REFERENCES public.app_user(id) ON DELETE SET NULL;


--
-- Name: limite_aceite limite_aceite_obra_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.limite_aceite
    ADD CONSTRAINT limite_aceite_obra_id_fkey FOREIGN KEY (obra_id) REFERENCES public.obra(id) ON DELETE CASCADE;


--
-- Name: limite_aceite limite_aceite_tenant_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.limite_aceite
    ADD CONSTRAINT limite_aceite_tenant_id_fkey FOREIGN KEY (tenant_id) REFERENCES public.tenant(id) ON DELETE CASCADE;


--
-- Name: local_entrega local_entrega_obra_fk; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.local_entrega
    ADD CONSTRAINT local_entrega_obra_fk FOREIGN KEY (obra_id) REFERENCES public.obra(id) ON DELETE CASCADE;


--
-- Name: local_entrega local_entrega_tenant_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.local_entrega
    ADD CONSTRAINT local_entrega_tenant_id_fkey FOREIGN KEY (tenant_id) REFERENCES public.tenant(id) ON DELETE CASCADE;


--
-- Name: lote_concessao lote_concessao_criado_por_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.lote_concessao
    ADD CONSTRAINT lote_concessao_criado_por_fkey FOREIGN KEY (criado_por) REFERENCES public.app_user(id) ON DELETE SET NULL;


--
-- Name: lote_concessao lote_concessao_projeto_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.lote_concessao
    ADD CONSTRAINT lote_concessao_projeto_id_fkey FOREIGN KEY (projeto_id) REFERENCES public.projeto(id) ON DELETE CASCADE;


--
-- Name: lote_concessao lote_concessao_tenant_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.lote_concessao
    ADD CONSTRAINT lote_concessao_tenant_id_fkey FOREIGN KEY (tenant_id) REFERENCES public.tenant(id) ON DELETE CASCADE;


--
-- Name: lote_faixa lote_faixa_criado_por_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.lote_faixa
    ADD CONSTRAINT lote_faixa_criado_por_fkey FOREIGN KEY (criado_por) REFERENCES public.app_user(id) ON DELETE SET NULL;


--
-- Name: lote_faixa lote_faixa_lote_mesma_concessao_fk; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.lote_faixa
    ADD CONSTRAINT lote_faixa_lote_mesma_concessao_fk FOREIGN KEY (lote_concessao_id, projeto_id) REFERENCES public.lote_concessao(id, projeto_id) ON DELETE CASCADE;


--
-- Name: lote_faixa lote_faixa_tenant_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.lote_faixa
    ADD CONSTRAINT lote_faixa_tenant_id_fkey FOREIGN KEY (tenant_id) REFERENCES public.tenant(id) ON DELETE CASCADE;


--
-- Name: lote_usinagem lote_usinagem_aberto_por_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.lote_usinagem
    ADD CONSTRAINT lote_usinagem_aberto_por_fkey FOREIGN KEY (aberto_por) REFERENCES public.app_user(id) ON DELETE SET NULL;


--
-- Name: lote_usinagem lote_usinagem_criado_por_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.lote_usinagem
    ADD CONSTRAINT lote_usinagem_criado_por_fkey FOREIGN KEY (criado_por) REFERENCES public.app_user(id);


--
-- Name: lote_usinagem lote_usinagem_dosagem_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.lote_usinagem
    ADD CONSTRAINT lote_usinagem_dosagem_id_fkey FOREIGN KEY (dosagem_id) REFERENCES public.projeto_dosagem(id);


--
-- Name: lote_usinagem lote_usinagem_fechado_por_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.lote_usinagem
    ADD CONSTRAINT lote_usinagem_fechado_por_fkey FOREIGN KEY (fechado_por) REFERENCES public.app_user(id) ON DELETE SET NULL;


--
-- Name: lote_usinagem lote_usinagem_nfe_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.lote_usinagem
    ADD CONSTRAINT lote_usinagem_nfe_id_fkey FOREIGN KEY (nfe_id) REFERENCES public.nota_fiscal(id) ON DELETE SET NULL;


--
-- Name: lote_usinagem lote_usinagem_obra_fk; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.lote_usinagem
    ADD CONSTRAINT lote_usinagem_obra_fk FOREIGN KEY (obra_id) REFERENCES public.obra(id) ON DELETE CASCADE;


--
-- Name: lote_usinagem lote_usinagem_pilha_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.lote_usinagem
    ADD CONSTRAINT lote_usinagem_pilha_id_fkey FOREIGN KEY (pilha_id) REFERENCES public.estoque_pilha(id) ON DELETE SET NULL;


--
-- Name: lote_usinagem lote_usinagem_reaberto_por_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.lote_usinagem
    ADD CONSTRAINT lote_usinagem_reaberto_por_fkey FOREIGN KEY (reaberto_por) REFERENCES public.app_user(id) ON DELETE SET NULL;


--
-- Name: lote_usinagem lote_usinagem_tenant_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.lote_usinagem
    ADD CONSTRAINT lote_usinagem_tenant_id_fkey FOREIGN KEY (tenant_id) REFERENCES public.tenant(id) ON DELETE CASCADE;


--
-- Name: lote_usinagem lote_usinagem_usina_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.lote_usinagem
    ADD CONSTRAINT lote_usinagem_usina_id_fkey FOREIGN KEY (usina_id) REFERENCES public.usina(id) ON DELETE SET NULL;


--
-- Name: malha_cota malha_cota_malha_marco_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.malha_cota
    ADD CONSTRAINT malha_cota_malha_marco_id_fkey FOREIGN KEY (malha_marco_id) REFERENCES public.malha_marco(id) ON DELETE CASCADE;


--
-- Name: malha_cota malha_cota_projeto_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.malha_cota
    ADD CONSTRAINT malha_cota_projeto_id_fkey FOREIGN KEY (projeto_id) REFERENCES public.projeto(id) ON DELETE CASCADE;


--
-- Name: malha_cota malha_cota_tenant_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.malha_cota
    ADD CONSTRAINT malha_cota_tenant_id_fkey FOREIGN KEY (tenant_id) REFERENCES public.tenant(id) ON DELETE CASCADE;


--
-- Name: malha_marco malha_marco_criado_por_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.malha_marco
    ADD CONSTRAINT malha_marco_criado_por_fkey FOREIGN KEY (criado_por) REFERENCES public.app_user(id) ON DELETE SET NULL;


--
-- Name: malha_marco malha_marco_projeto_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.malha_marco
    ADD CONSTRAINT malha_marco_projeto_id_fkey FOREIGN KEY (projeto_id) REFERENCES public.projeto(id) ON DELETE CASCADE;


--
-- Name: malha_marco malha_marco_tenant_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.malha_marco
    ADD CONSTRAINT malha_marco_tenant_id_fkey FOREIGN KEY (tenant_id) REFERENCES public.tenant(id) ON DELETE CASCADE;


--
-- Name: nota_fiscal nota_fiscal_criado_por_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.nota_fiscal
    ADD CONSTRAINT nota_fiscal_criado_por_fkey FOREIGN KEY (criado_por) REFERENCES public.app_user(id);


--
-- Name: nota_fiscal nota_fiscal_fornecedor_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.nota_fiscal
    ADD CONSTRAINT nota_fiscal_fornecedor_id_fkey FOREIGN KEY (fornecedor_id) REFERENCES public.fornecedor(id) ON DELETE SET NULL;


--
-- Name: nota_fiscal nota_fiscal_ligante_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.nota_fiscal
    ADD CONSTRAINT nota_fiscal_ligante_id_fkey FOREIGN KEY (ligante_id) REFERENCES public.ligante(id);


--
-- Name: nota_fiscal nota_fiscal_local_entrega_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.nota_fiscal
    ADD CONSTRAINT nota_fiscal_local_entrega_id_fkey FOREIGN KEY (local_entrega_id) REFERENCES public.local_entrega(id) ON DELETE SET NULL;


--
-- Name: nota_fiscal nota_fiscal_obra_fk; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.nota_fiscal
    ADD CONSTRAINT nota_fiscal_obra_fk FOREIGN KEY (obra_id) REFERENCES public.obra(id) ON DELETE CASCADE;


--
-- Name: nota_fiscal nota_fiscal_tanque_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.nota_fiscal
    ADD CONSTRAINT nota_fiscal_tanque_id_fkey FOREIGN KEY (tanque_id) REFERENCES public.tanque_ligante(id) ON DELETE SET NULL;


--
-- Name: nota_fiscal nota_fiscal_tenant_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.nota_fiscal
    ADD CONSTRAINT nota_fiscal_tenant_id_fkey FOREIGN KEY (tenant_id) REFERENCES public.tenant(id) ON DELETE CASCADE;


--
-- Name: nota_fiscal nota_fiscal_usina_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.nota_fiscal
    ADD CONSTRAINT nota_fiscal_usina_id_fkey FOREIGN KEY (usina_id) REFERENCES public.usina(id) ON DELETE SET NULL;


--
-- Name: obra obra_criado_por_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.obra
    ADD CONSTRAINT obra_criado_por_fkey FOREIGN KEY (criado_por) REFERENCES public.app_user(id) ON DELETE SET NULL;


--
-- Name: obra_empreiteira obra_empreiteira_criado_por_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.obra_empreiteira
    ADD CONSTRAINT obra_empreiteira_criado_por_fkey FOREIGN KEY (criado_por) REFERENCES public.app_user(id) ON DELETE SET NULL;


--
-- Name: obra_empreiteira obra_empreiteira_empreiteira_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.obra_empreiteira
    ADD CONSTRAINT obra_empreiteira_empreiteira_id_fkey FOREIGN KEY (empreiteira_id) REFERENCES public.empreiteira(id) ON DELETE CASCADE;


--
-- Name: obra_empreiteira obra_empreiteira_obra_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.obra_empreiteira
    ADD CONSTRAINT obra_empreiteira_obra_id_fkey FOREIGN KEY (obra_id) REFERENCES public.obra(id) ON DELETE CASCADE;


--
-- Name: obra_empreiteira obra_empreiteira_tenant_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.obra_empreiteira
    ADD CONSTRAINT obra_empreiteira_tenant_id_fkey FOREIGN KEY (tenant_id) REFERENCES public.tenant(id) ON DELETE CASCADE;


--
-- Name: obra_faixa obra_faixa_criado_por_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.obra_faixa
    ADD CONSTRAINT obra_faixa_criado_por_fkey FOREIGN KEY (criado_por) REFERENCES public.app_user(id) ON DELETE SET NULL;


--
-- Name: obra_faixa obra_faixa_obra_mesma_concessao_fk; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.obra_faixa
    ADD CONSTRAINT obra_faixa_obra_mesma_concessao_fk FOREIGN KEY (obra_id, projeto_id) REFERENCES public.obra(id, projeto_id) ON DELETE CASCADE;


--
-- Name: obra_faixa obra_faixa_tenant_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.obra_faixa
    ADD CONSTRAINT obra_faixa_tenant_id_fkey FOREIGN KEY (tenant_id) REFERENCES public.tenant(id) ON DELETE CASCADE;


--
-- Name: obra_laboratorio obra_laboratorio_criado_por_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.obra_laboratorio
    ADD CONSTRAINT obra_laboratorio_criado_por_fkey FOREIGN KEY (criado_por) REFERENCES public.app_user(id) ON DELETE SET NULL;


--
-- Name: obra_laboratorio obra_laboratorio_laboratorio_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.obra_laboratorio
    ADD CONSTRAINT obra_laboratorio_laboratorio_id_fkey FOREIGN KEY (laboratorio_id) REFERENCES public.laboratorio(id) ON DELETE CASCADE;


--
-- Name: obra_laboratorio obra_laboratorio_obra_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.obra_laboratorio
    ADD CONSTRAINT obra_laboratorio_obra_id_fkey FOREIGN KEY (obra_id) REFERENCES public.obra(id) ON DELETE CASCADE;


--
-- Name: obra_laboratorio obra_laboratorio_tenant_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.obra_laboratorio
    ADD CONSTRAINT obra_laboratorio_tenant_id_fkey FOREIGN KEY (tenant_id) REFERENCES public.tenant(id) ON DELETE CASCADE;


--
-- Name: obra obra_localizacao_confirmada_por_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.obra
    ADD CONSTRAINT obra_localizacao_confirmada_por_fkey FOREIGN KEY (localizacao_confirmada_por) REFERENCES public.app_user(id) ON DELETE SET NULL;


--
-- Name: obra obra_lote_concessao_mesma_concessao_fk; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.obra
    ADD CONSTRAINT obra_lote_concessao_mesma_concessao_fk FOREIGN KEY (lote_concessao_id, projeto_id) REFERENCES public.lote_concessao(id, projeto_id) ON DELETE SET NULL (lote_concessao_id);




--
-- Name: obra_nome_backup_t210 obra_nome_backup_t210_obra_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.obra_nome_backup_t210
    ADD CONSTRAINT obra_nome_backup_t210_obra_id_fkey FOREIGN KEY (obra_id) REFERENCES public.obra(id) ON DELETE CASCADE;


--
-- Name: obra_nome_backup_t211 obra_nome_backup_t211_obra_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.obra_nome_backup_t211
    ADD CONSTRAINT obra_nome_backup_t211_obra_id_fkey FOREIGN KEY (obra_id) REFERENCES public.obra(id) ON DELETE CASCADE;


--
-- Name: obra obra_origem_mesma_concessao_fk; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.obra
    ADD CONSTRAINT obra_origem_mesma_concessao_fk FOREIGN KEY (obra_origem_id, projeto_id) REFERENCES public.obra(id, projeto_id) ON DELETE RESTRICT;


--
-- Name: obra obra_principal_mesma_concessao_fk; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.obra
    ADD CONSTRAINT obra_principal_mesma_concessao_fk FOREIGN KEY (obra_principal_id, projeto_id) REFERENCES public.obra(id, projeto_id) ON DELETE SET NULL (obra_principal_id);


--
-- Name: obra obra_projeto_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.obra
    ADD CONSTRAINT obra_projeto_id_fkey FOREIGN KEY (projeto_id) REFERENCES public.projeto(id) ON DELETE CASCADE;


--
-- Name: obra obra_tenant_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.obra
    ADD CONSTRAINT obra_tenant_id_fkey FOREIGN KEY (tenant_id) REFERENCES public.tenant(id) ON DELETE CASCADE;


--
-- Name: obra obra_th_mesma_concessao_fk; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.obra
    ADD CONSTRAINT obra_th_mesma_concessao_fk FOREIGN KEY (trecho_homogeneo_id, projeto_id) REFERENCES public.trecho_homogeneo(id, projeto_id) ON DELETE SET NULL (trecho_homogeneo_id);


--
-- Name: obra obra_tipo_cliente_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.obra
    ADD CONSTRAINT obra_tipo_cliente_id_fkey FOREIGN KEY (tipo_cliente_id) REFERENCES public.tipo_obra_cliente(id) ON DELETE SET NULL;


--
-- Name: pavimento_camada pavimento_camada_dimensionamento_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.pavimento_camada
    ADD CONSTRAINT pavimento_camada_dimensionamento_id_fkey FOREIGN KEY (dimensionamento_id) REFERENCES public.pavimento_dimensionamento(id) ON DELETE CASCADE;


--
-- Name: pavimento_camada pavimento_camada_obra_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.pavimento_camada
    ADD CONSTRAINT pavimento_camada_obra_id_fkey FOREIGN KEY (obra_id) REFERENCES public.obra(id) ON DELETE CASCADE;


--
-- Name: pavimento_camada pavimento_camada_tenant_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.pavimento_camada
    ADD CONSTRAINT pavimento_camada_tenant_id_fkey FOREIGN KEY (tenant_id) REFERENCES public.tenant(id) ON DELETE CASCADE;


--
-- Name: pavimento_camada pavimento_camada_tipo_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.pavimento_camada
    ADD CONSTRAINT pavimento_camada_tipo_id_fkey FOREIGN KEY (tipo_id) REFERENCES public.pavimento_camada_tipo(id) ON DELETE RESTRICT;


--
-- Name: pavimento_camada_tipo pavimento_camada_tipo_tenant_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.pavimento_camada_tipo
    ADD CONSTRAINT pavimento_camada_tipo_tenant_id_fkey FOREIGN KEY (tenant_id) REFERENCES public.tenant(id) ON DELETE CASCADE;


--
-- Name: pavimento_dimensionamento pavimento_dimensionamento_criado_por_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.pavimento_dimensionamento
    ADD CONSTRAINT pavimento_dimensionamento_criado_por_fkey FOREIGN KEY (criado_por) REFERENCES public.app_user(id) ON DELETE SET NULL;


--
-- Name: pavimento_dimensionamento pavimento_dimensionamento_obra_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.pavimento_dimensionamento
    ADD CONSTRAINT pavimento_dimensionamento_obra_id_fkey FOREIGN KEY (obra_id) REFERENCES public.obra(id) ON DELETE CASCADE;


--
-- Name: pavimento_dimensionamento pavimento_dimensionamento_tenant_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.pavimento_dimensionamento
    ADD CONSTRAINT pavimento_dimensionamento_tenant_id_fkey FOREIGN KEY (tenant_id) REFERENCES public.tenant(id) ON DELETE CASCADE;


--
-- Name: pavimento_dimensionamento pavimento_dimensionamento_trecho_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.pavimento_dimensionamento
    ADD CONSTRAINT pavimento_dimensionamento_trecho_id_fkey FOREIGN KEY (trecho_id) REFERENCES public.trecho(id) ON DELETE RESTRICT;


--
-- Name: periodo_medicao periodo_medicao_criado_por_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.periodo_medicao
    ADD CONSTRAINT periodo_medicao_criado_por_fkey FOREIGN KEY (criado_por) REFERENCES public.app_user(id) ON DELETE SET NULL;


--
-- Name: periodo_medicao periodo_medicao_empreiteira_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.periodo_medicao
    ADD CONSTRAINT periodo_medicao_empreiteira_id_fkey FOREIGN KEY (empreiteira_id) REFERENCES public.empreiteira(id) ON DELETE RESTRICT;


--
-- Name: periodo_medicao periodo_medicao_obra_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.periodo_medicao
    ADD CONSTRAINT periodo_medicao_obra_id_fkey FOREIGN KEY (obra_id) REFERENCES public.obra(id) ON DELETE CASCADE;


--
-- Name: periodo_medicao periodo_medicao_tenant_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.periodo_medicao
    ADD CONSTRAINT periodo_medicao_tenant_id_fkey FOREIGN KEY (tenant_id) REFERENCES public.tenant(id) ON DELETE CASCADE;


--
-- Name: plano_controle_tecnologico plano_controle_tecnologico_criado_por_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.plano_controle_tecnologico
    ADD CONSTRAINT plano_controle_tecnologico_criado_por_fkey FOREIGN KEY (criado_por) REFERENCES public.app_user(id) ON DELETE SET NULL;


--
-- Name: plano_controle_tecnologico plano_controle_tecnologico_obra_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.plano_controle_tecnologico
    ADD CONSTRAINT plano_controle_tecnologico_obra_id_fkey FOREIGN KEY (obra_id) REFERENCES public.obra(id) ON DELETE CASCADE;


--
-- Name: plano_controle_tecnologico plano_controle_tecnologico_tenant_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.plano_controle_tecnologico
    ADD CONSTRAINT plano_controle_tecnologico_tenant_id_fkey FOREIGN KEY (tenant_id) REFERENCES public.tenant(id) ON DELETE CASCADE;


--
-- Name: plano_qualidade_meta plano_qualidade_meta_criado_por_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.plano_qualidade_meta
    ADD CONSTRAINT plano_qualidade_meta_criado_por_fkey FOREIGN KEY (criado_por) REFERENCES public.app_user(id) ON DELETE SET NULL;


--
-- Name: plano_qualidade_meta plano_qualidade_meta_obra_fk; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.plano_qualidade_meta
    ADD CONSTRAINT plano_qualidade_meta_obra_fk FOREIGN KEY (obra_id) REFERENCES public.obra(id) ON DELETE CASCADE;


--
-- Name: plano_qualidade_meta plano_qualidade_meta_tenant_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.plano_qualidade_meta
    ADD CONSTRAINT plano_qualidade_meta_tenant_id_fkey FOREIGN KEY (tenant_id) REFERENCES public.tenant(id) ON DELETE CASCADE;


--
-- Name: platform_admin platform_admin_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.platform_admin
    ADD CONSTRAINT platform_admin_id_fkey FOREIGN KEY (id) REFERENCES public.app_user(id) ON DELETE CASCADE;


--
-- Name: platform_admin platform_admin_impersonando_tenant_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.platform_admin
    ADD CONSTRAINT platform_admin_impersonando_tenant_id_fkey FOREIGN KEY (impersonando_tenant_id) REFERENCES public.tenant(id) ON DELETE SET NULL;


--
-- Name: platform_admin platform_admin_ultimo_tenant_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.platform_admin
    ADD CONSTRAINT platform_admin_ultimo_tenant_id_fkey FOREIGN KEY (ultimo_tenant_id) REFERENCES public.tenant(id) ON DELETE SET NULL;


--
-- Name: platform_assuncao platform_assuncao_tenant_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.platform_assuncao
    ADD CONSTRAINT platform_assuncao_tenant_id_fkey FOREIGN KEY (tenant_id) REFERENCES public.tenant(id) ON DELETE CASCADE;


--
-- Name: ponto_coleta_camada ponto_coleta_camada_ponto_coleta_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.ponto_coleta_camada
    ADD CONSTRAINT ponto_coleta_camada_ponto_coleta_id_fkey FOREIGN KEY (ponto_coleta_id) REFERENCES public.ponto_coleta(id) ON DELETE CASCADE;


--
-- Name: ponto_coleta_camada ponto_coleta_camada_tenant_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.ponto_coleta_camada
    ADD CONSTRAINT ponto_coleta_camada_tenant_id_fkey FOREIGN KEY (tenant_id) REFERENCES public.tenant(id) ON DELETE CASCADE;


--
-- Name: ponto_coleta ponto_coleta_criado_por_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.ponto_coleta
    ADD CONSTRAINT ponto_coleta_criado_por_fkey FOREIGN KEY (criado_por) REFERENCES public.app_user(id) ON DELETE SET NULL;


--
-- Name: ponto_coleta_foto ponto_coleta_foto_criado_por_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.ponto_coleta_foto
    ADD CONSTRAINT ponto_coleta_foto_criado_por_fkey FOREIGN KEY (criado_por) REFERENCES public.app_user(id) ON DELETE SET NULL;


--
-- Name: ponto_coleta_foto ponto_coleta_foto_ponto_coleta_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.ponto_coleta_foto
    ADD CONSTRAINT ponto_coleta_foto_ponto_coleta_id_fkey FOREIGN KEY (ponto_coleta_id) REFERENCES public.ponto_coleta(id) ON DELETE CASCADE;


--
-- Name: ponto_coleta_foto ponto_coleta_foto_tenant_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.ponto_coleta_foto
    ADD CONSTRAINT ponto_coleta_foto_tenant_id_fkey FOREIGN KEY (tenant_id) REFERENCES public.tenant(id) ON DELETE CASCADE;


--
-- Name: ponto_coleta ponto_coleta_jazida_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.ponto_coleta
    ADD CONSTRAINT ponto_coleta_jazida_id_fkey FOREIGN KEY (jazida_id) REFERENCES public.jazida(id) ON DELETE CASCADE;


--
-- Name: ponto_coleta ponto_coleta_malha_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.ponto_coleta
    ADD CONSTRAINT ponto_coleta_malha_id_fkey FOREIGN KEY (malha_id) REFERENCES public.jazida_malha(id) ON DELETE SET NULL;


--
-- Name: ponto_coleta ponto_coleta_tenant_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.ponto_coleta
    ADD CONSTRAINT ponto_coleta_tenant_id_fkey FOREIGN KEY (tenant_id) REFERENCES public.tenant(id) ON DELETE CASCADE;


--
-- Name: producao_etapa producao_etapa_criado_por_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.producao_etapa
    ADD CONSTRAINT producao_etapa_criado_por_fkey FOREIGN KEY (criado_por) REFERENCES public.app_user(id) ON DELETE SET NULL;


--
-- Name: producao_etapa producao_etapa_empreiteira_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.producao_etapa
    ADD CONSTRAINT producao_etapa_empreiteira_id_fkey FOREIGN KEY (empreiteira_id) REFERENCES public.empreiteira(id) ON DELETE RESTRICT;


--
-- Name: producao_etapa producao_etapa_obra_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.producao_etapa
    ADD CONSTRAINT producao_etapa_obra_id_fkey FOREIGN KEY (obra_id) REFERENCES public.obra(id) ON DELETE CASCADE;


--
-- Name: producao_etapa producao_etapa_periodo_medicao_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.producao_etapa
    ADD CONSTRAINT producao_etapa_periodo_medicao_id_fkey FOREIGN KEY (periodo_medicao_id) REFERENCES public.periodo_medicao(id) ON DELETE CASCADE;


--
-- Name: producao_etapa producao_etapa_tenant_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.producao_etapa
    ADD CONSTRAINT producao_etapa_tenant_id_fkey FOREIGN KEY (tenant_id) REFERENCES public.tenant(id) ON DELETE CASCADE;


--
-- Name: producao_etapa producao_etapa_trecho_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.producao_etapa
    ADD CONSTRAINT producao_etapa_trecho_id_fkey FOREIGN KEY (trecho_id) REFERENCES public.trecho(id) ON DELETE RESTRICT;


--
-- Name: projeto projeto_criado_por_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.projeto
    ADD CONSTRAINT projeto_criado_por_fkey FOREIGN KEY (criado_por) REFERENCES public.app_user(id);


--
-- Name: projeto_dosagem projeto_dosagem_aprovado_por_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.projeto_dosagem
    ADD CONSTRAINT projeto_dosagem_aprovado_por_fkey FOREIGN KEY (aprovado_por) REFERENCES public.app_user(id) ON DELETE SET NULL;


--
-- Name: projeto_dosagem_componente projeto_dosagem_componente_dosagem_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.projeto_dosagem_componente
    ADD CONSTRAINT projeto_dosagem_componente_dosagem_id_fkey FOREIGN KEY (dosagem_id) REFERENCES public.projeto_dosagem(id) ON DELETE CASCADE;


--
-- Name: projeto_dosagem_componente projeto_dosagem_componente_ligante_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.projeto_dosagem_componente
    ADD CONSTRAINT projeto_dosagem_componente_ligante_id_fkey FOREIGN KEY (ligante_id) REFERENCES public.ligante(id) ON DELETE RESTRICT;


--
-- Name: projeto_dosagem_componente projeto_dosagem_componente_material_petreo_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.projeto_dosagem_componente
    ADD CONSTRAINT projeto_dosagem_componente_material_petreo_id_fkey FOREIGN KEY (material_petreo_id) REFERENCES public.material_petreo_padrao(id) ON DELETE RESTRICT;


--
-- Name: projeto_dosagem_componente projeto_dosagem_componente_origem_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.projeto_dosagem_componente
    ADD CONSTRAINT projeto_dosagem_componente_origem_id_fkey FOREIGN KEY (origem_id) REFERENCES public.jazida(id) ON DELETE SET NULL;


--
-- Name: projeto_dosagem_componente projeto_dosagem_componente_tenant_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.projeto_dosagem_componente
    ADD CONSTRAINT projeto_dosagem_componente_tenant_id_fkey FOREIGN KEY (tenant_id) REFERENCES public.tenant(id) ON DELETE CASCADE;


--
-- Name: projeto_dosagem projeto_dosagem_criado_por_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.projeto_dosagem
    ADD CONSTRAINT projeto_dosagem_criado_por_fkey FOREIGN KEY (criado_por) REFERENCES public.app_user(id) ON DELETE SET NULL;


--
-- Name: projeto_dosagem_curva projeto_dosagem_curva_dosagem_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.projeto_dosagem_curva
    ADD CONSTRAINT projeto_dosagem_curva_dosagem_id_fkey FOREIGN KEY (dosagem_id) REFERENCES public.projeto_dosagem(id) ON DELETE CASCADE;


--
-- Name: projeto_dosagem_curva projeto_dosagem_curva_tenant_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.projeto_dosagem_curva
    ADD CONSTRAINT projeto_dosagem_curva_tenant_id_fkey FOREIGN KEY (tenant_id) REFERENCES public.tenant(id) ON DELETE CASCADE;


--
-- Name: projeto_dosagem projeto_dosagem_ligante_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.projeto_dosagem
    ADD CONSTRAINT projeto_dosagem_ligante_id_fkey FOREIGN KEY (ligante_id) REFERENCES public.ligante(id) ON DELETE SET NULL;


--
-- Name: projeto_dosagem projeto_dosagem_project_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.projeto_dosagem
    ADD CONSTRAINT projeto_dosagem_project_id_fkey FOREIGN KEY (project_id) REFERENCES public.projeto(id) ON DELETE CASCADE;


--
-- Name: projeto_dosagem projeto_dosagem_tenant_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.projeto_dosagem
    ADD CONSTRAINT projeto_dosagem_tenant_id_fkey FOREIGN KEY (tenant_id) REFERENCES public.tenant(id) ON DELETE CASCADE;


--
-- Name: projeto_membership projeto_membership_projeto_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.projeto_membership
    ADD CONSTRAINT projeto_membership_projeto_id_fkey FOREIGN KEY (projeto_id) REFERENCES public.projeto(id) ON DELETE CASCADE;


--
-- Name: projeto_membership projeto_membership_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.projeto_membership
    ADD CONSTRAINT projeto_membership_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.app_user(id) ON DELETE CASCADE;


--
-- Name: projeto projeto_tenant_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.projeto
    ADD CONSTRAINT projeto_tenant_id_fkey FOREIGN KEY (tenant_id) REFERENCES public.tenant(id) ON DELETE CASCADE;


--
-- Name: rap_ajuste_estoque rap_ajuste_estoque_criado_por_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.rap_ajuste_estoque
    ADD CONSTRAINT rap_ajuste_estoque_criado_por_fkey FOREIGN KEY (criado_por) REFERENCES public.app_user(id) ON DELETE SET NULL;


--
-- Name: rap_ajuste_estoque rap_ajuste_estoque_obra_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.rap_ajuste_estoque
    ADD CONSTRAINT rap_ajuste_estoque_obra_id_fkey FOREIGN KEY (obra_id) REFERENCES public.obra(id) ON DELETE CASCADE;


--
-- Name: rap_ajuste_estoque rap_ajuste_estoque_tenant_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.rap_ajuste_estoque
    ADD CONSTRAINT rap_ajuste_estoque_tenant_id_fkey FOREIGN KEY (tenant_id) REFERENCES public.tenant(id) ON DELETE CASCADE;


--
-- Name: rap_ajuste_estoque rap_ajuste_estoque_usina_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.rap_ajuste_estoque
    ADD CONSTRAINT rap_ajuste_estoque_usina_id_fkey FOREIGN KEY (usina_id) REFERENCES public.usina(id) ON DELETE RESTRICT;


--
-- Name: recalculo_job recalculo_job_obra_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.recalculo_job
    ADD CONSTRAINT recalculo_job_obra_id_fkey FOREIGN KEY (obra_id) REFERENCES public.obra(id) ON DELETE CASCADE;


--
-- Name: recalculo_job recalculo_job_tenant_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.recalculo_job
    ADD CONSTRAINT recalculo_job_tenant_id_fkey FOREIGN KEY (tenant_id) REFERENCES public.tenant(id) ON DELETE CASCADE;


--
-- Name: rota_transporte rota_transporte_obra_fk; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.rota_transporte
    ADD CONSTRAINT rota_transporte_obra_fk FOREIGN KEY (obra_id) REFERENCES public.obra(id) ON DELETE CASCADE;


--
-- Name: rota_transporte rota_transporte_tenant_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.rota_transporte
    ADD CONSTRAINT rota_transporte_tenant_id_fkey FOREIGN KEY (tenant_id) REFERENCES public.tenant(id) ON DELETE CASCADE;


--
-- Name: saida_carga saida_carga_caminhao_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.saida_carga
    ADD CONSTRAINT saida_carga_caminhao_id_fkey FOREIGN KEY (caminhao_id) REFERENCES public.caminhao(id) ON DELETE RESTRICT;


--
-- Name: saida_carga saida_carga_cancelada_por_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.saida_carga
    ADD CONSTRAINT saida_carga_cancelada_por_fkey FOREIGN KEY (cancelada_por) REFERENCES public.app_user(id) ON DELETE SET NULL;


--
-- Name: saida_carga saida_carga_conferencia_resolvida_por_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.saida_carga
    ADD CONSTRAINT saida_carga_conferencia_resolvida_por_fkey FOREIGN KEY (conferencia_resolvida_por) REFERENCES public.app_user(id) ON DELETE SET NULL;


--
-- Name: saida_carga saida_carga_criado_por_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.saida_carga
    ADD CONSTRAINT saida_carga_criado_por_fkey FOREIGN KEY (criado_por) REFERENCES public.app_user(id) ON DELETE SET NULL;


--
-- Name: saida_carga saida_carga_lote_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.saida_carga
    ADD CONSTRAINT saida_carga_lote_id_fkey FOREIGN KEY (lote_id) REFERENCES public.lote_usinagem(id) ON DELETE RESTRICT;


--
-- Name: saida_carga_motorista saida_carga_motorista_obra_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.saida_carga_motorista
    ADD CONSTRAINT saida_carga_motorista_obra_id_fkey FOREIGN KEY (obra_id) REFERENCES public.obra(id) ON DELETE CASCADE;


--
-- Name: saida_carga_motorista saida_carga_motorista_saida_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.saida_carga_motorista
    ADD CONSTRAINT saida_carga_motorista_saida_id_fkey FOREIGN KEY (saida_id) REFERENCES public.saida_carga(id) ON DELETE CASCADE;


--
-- Name: saida_carga_motorista saida_carga_motorista_tenant_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.saida_carga_motorista
    ADD CONSTRAINT saida_carga_motorista_tenant_id_fkey FOREIGN KEY (tenant_id) REFERENCES public.tenant(id) ON DELETE CASCADE;


--
-- Name: saida_carga_motorista saida_carga_motorista_usina_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.saida_carga_motorista
    ADD CONSTRAINT saida_carga_motorista_usina_id_fkey FOREIGN KEY (usina_id) REFERENCES public.usina(id) ON DELETE CASCADE;


--
-- Name: saida_carga saida_carga_nc_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.saida_carga
    ADD CONSTRAINT saida_carga_nc_id_fkey FOREIGN KEY (nc_id) REFERENCES public.tarefa(id) ON DELETE SET NULL;


--
-- Name: saida_carga saida_carga_nc_localizacao_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.saida_carga
    ADD CONSTRAINT saida_carga_nc_localizacao_id_fkey FOREIGN KEY (nc_localizacao_id) REFERENCES public.tarefa(id) ON DELETE SET NULL;


--
-- Name: saida_carga saida_carga_obra_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.saida_carga
    ADD CONSTRAINT saida_carga_obra_id_fkey FOREIGN KEY (obra_id) REFERENCES public.obra(id) ON DELETE RESTRICT;


--
-- Name: saida_carga saida_carga_retencao_destino_por_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.saida_carga
    ADD CONSTRAINT saida_carga_retencao_destino_por_fkey FOREIGN KEY (retencao_destino_por) REFERENCES public.app_user(id) ON DELETE SET NULL;


--
-- Name: saida_carga saida_carga_retencao_encerrada_por_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.saida_carga
    ADD CONSTRAINT saida_carga_retencao_encerrada_por_fkey FOREIGN KEY (retencao_encerrada_por) REFERENCES public.app_user(id) ON DELETE SET NULL;


--
-- Name: saida_carga saida_carga_tenant_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.saida_carga
    ADD CONSTRAINT saida_carga_tenant_id_fkey FOREIGN KEY (tenant_id) REFERENCES public.tenant(id) ON DELETE CASCADE;


--
-- Name: saida_carga saida_carga_termometro_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.saida_carga
    ADD CONSTRAINT saida_carga_termometro_id_fkey FOREIGN KEY (termometro_id) REFERENCES public.equipamento(id) ON DELETE RESTRICT;


--
-- Name: saida_carga saida_carga_usina_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.saida_carga
    ADD CONSTRAINT saida_carga_usina_id_fkey FOREIGN KEY (usina_id) REFERENCES public.usina(id) ON DELETE RESTRICT;


--
-- Name: segmento segmento_criado_por_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.segmento
    ADD CONSTRAINT segmento_criado_por_fkey FOREIGN KEY (criado_por) REFERENCES public.app_user(id) ON DELETE SET NULL;


--
-- Name: segmento segmento_obra_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.segmento
    ADD CONSTRAINT segmento_obra_id_fkey FOREIGN KEY (obra_id) REFERENCES public.obra(id) ON DELETE CASCADE;


--
-- Name: segmento segmento_tenant_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.segmento
    ADD CONSTRAINT segmento_tenant_id_fkey FOREIGN KEY (tenant_id) REFERENCES public.tenant(id) ON DELETE CASCADE;


--
-- Name: segmento segmento_trecho_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.segmento
    ADD CONSTRAINT segmento_trecho_id_fkey FOREIGN KEY (trecho_id) REFERENCES public.trecho(id) ON DELETE CASCADE;


--
-- Name: sondagem_anexo sondagem_anexo_criado_por_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.sondagem_anexo
    ADD CONSTRAINT sondagem_anexo_criado_por_fkey FOREIGN KEY (criado_por) REFERENCES public.app_user(id) ON DELETE SET NULL;


--
-- Name: sondagem_anexo sondagem_anexo_sondagem_fk; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.sondagem_anexo
    ADD CONSTRAINT sondagem_anexo_sondagem_fk FOREIGN KEY (sondagem_id, projeto_id) REFERENCES public.sondagem(id, projeto_id) ON DELETE CASCADE;


--
-- Name: sondagem_anexo sondagem_anexo_tenant_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.sondagem_anexo
    ADD CONSTRAINT sondagem_anexo_tenant_id_fkey FOREIGN KEY (tenant_id) REFERENCES public.tenant(id) ON DELETE CASCADE;


--
-- Name: sondagem_camada sondagem_camada_sondagem_fk; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.sondagem_camada
    ADD CONSTRAINT sondagem_camada_sondagem_fk FOREIGN KEY (sondagem_id, projeto_id) REFERENCES public.sondagem(id, projeto_id) ON DELETE CASCADE;


--
-- Name: sondagem_camada sondagem_camada_tenant_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.sondagem_camada
    ADD CONSTRAINT sondagem_camada_tenant_id_fkey FOREIGN KEY (tenant_id) REFERENCES public.tenant(id) ON DELETE CASCADE;


--
-- Name: sondagem_camada sondagem_camada_unidade_fk; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.sondagem_camada
    ADD CONSTRAINT sondagem_camada_unidade_fk FOREIGN KEY (unidade_id, projeto_id) REFERENCES public.sondagem_unidade(id, projeto_id) ON DELETE SET NULL (unidade_id);


--
-- Name: sondagem sondagem_criado_por_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.sondagem
    ADD CONSTRAINT sondagem_criado_por_fkey FOREIGN KEY (criado_por) REFERENCES public.app_user(id) ON DELETE SET NULL;


--
-- Name: sondagem_dcp sondagem_dcp_sondagem_fk; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.sondagem_dcp
    ADD CONSTRAINT sondagem_dcp_sondagem_fk FOREIGN KEY (sondagem_id, projeto_id) REFERENCES public.sondagem(id, projeto_id) ON DELETE CASCADE;


--
-- Name: sondagem_dcp sondagem_dcp_tenant_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.sondagem_dcp
    ADD CONSTRAINT sondagem_dcp_tenant_id_fkey FOREIGN KEY (tenant_id) REFERENCES public.tenant(id) ON DELETE CASCADE;


--
-- Name: sondagem_lavagem sondagem_lavagem_sondagem_fk; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.sondagem_lavagem
    ADD CONSTRAINT sondagem_lavagem_sondagem_fk FOREIGN KEY (sondagem_id, projeto_id) REFERENCES public.sondagem(id, projeto_id) ON DELETE CASCADE;


--
-- Name: sondagem_lavagem sondagem_lavagem_tenant_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.sondagem_lavagem
    ADD CONSTRAINT sondagem_lavagem_tenant_id_fkey FOREIGN KEY (tenant_id) REFERENCES public.tenant(id) ON DELETE CASCADE;


--
-- Name: sondagem_manobra sondagem_manobra_sondagem_fk; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.sondagem_manobra
    ADD CONSTRAINT sondagem_manobra_sondagem_fk FOREIGN KEY (sondagem_id, projeto_id) REFERENCES public.sondagem(id, projeto_id) ON DELETE CASCADE;


--
-- Name: sondagem_manobra sondagem_manobra_tenant_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.sondagem_manobra
    ADD CONSTRAINT sondagem_manobra_tenant_id_fkey FOREIGN KEY (tenant_id) REFERENCES public.tenant(id) ON DELETE CASCADE;


--
-- Name: sondagem_na sondagem_na_sondagem_fk; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.sondagem_na
    ADD CONSTRAINT sondagem_na_sondagem_fk FOREIGN KEY (sondagem_id, projeto_id) REFERENCES public.sondagem(id, projeto_id) ON DELETE CASCADE;


--
-- Name: sondagem_na sondagem_na_tenant_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.sondagem_na
    ADD CONSTRAINT sondagem_na_tenant_id_fkey FOREIGN KEY (tenant_id) REFERENCES public.tenant(id) ON DELETE CASCADE;


--
-- Name: sondagem sondagem_origem_fk; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.sondagem
    ADD CONSTRAINT sondagem_origem_fk FOREIGN KEY (sondagem_origem_id, projeto_id) REFERENCES public.sondagem(id, projeto_id) ON DELETE SET NULL (sondagem_origem_id);


--
-- Name: sondagem sondagem_projeto_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.sondagem
    ADD CONSTRAINT sondagem_projeto_id_fkey FOREIGN KEY (projeto_id) REFERENCES public.projeto(id) ON DELETE CASCADE;


--
-- Name: sondagem_spt sondagem_spt_sondagem_fk; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.sondagem_spt
    ADD CONSTRAINT sondagem_spt_sondagem_fk FOREIGN KEY (sondagem_id, projeto_id) REFERENCES public.sondagem(id, projeto_id) ON DELETE CASCADE;


--
-- Name: sondagem_spt sondagem_spt_tenant_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.sondagem_spt
    ADD CONSTRAINT sondagem_spt_tenant_id_fkey FOREIGN KEY (tenant_id) REFERENCES public.tenant(id) ON DELETE CASCADE;


--
-- Name: sondagem sondagem_tenant_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.sondagem
    ADD CONSTRAINT sondagem_tenant_id_fkey FOREIGN KEY (tenant_id) REFERENCES public.tenant(id) ON DELETE CASCADE;


--
-- Name: sondagem_unidade sondagem_unidade_projeto_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.sondagem_unidade
    ADD CONSTRAINT sondagem_unidade_projeto_id_fkey FOREIGN KEY (projeto_id) REFERENCES public.projeto(id) ON DELETE CASCADE;


--
-- Name: sondagem_unidade sondagem_unidade_tenant_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.sondagem_unidade
    ADD CONSTRAINT sondagem_unidade_tenant_id_fkey FOREIGN KEY (tenant_id) REFERENCES public.tenant(id) ON DELETE CASCADE;


--
-- Name: spot_check_acesso spot_check_acesso_concedido_por_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.spot_check_acesso
    ADD CONSTRAINT spot_check_acesso_concedido_por_fkey FOREIGN KEY (concedido_por) REFERENCES public.app_user(id) ON DELETE SET NULL;


--
-- Name: spot_check_acesso spot_check_acesso_obra_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.spot_check_acesso
    ADD CONSTRAINT spot_check_acesso_obra_id_fkey FOREIGN KEY (obra_id) REFERENCES public.obra(id) ON DELETE CASCADE;


--
-- Name: spot_check_acesso spot_check_acesso_tenant_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.spot_check_acesso
    ADD CONSTRAINT spot_check_acesso_tenant_id_fkey FOREIGN KEY (tenant_id) REFERENCES public.tenant(id) ON DELETE CASCADE;


--
-- Name: spot_check_acesso spot_check_acesso_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.spot_check_acesso
    ADD CONSTRAINT spot_check_acesso_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.app_user(id) ON DELETE CASCADE;


--
-- Name: tanque_ligante tanque_ligante_criado_por_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.tanque_ligante
    ADD CONSTRAINT tanque_ligante_criado_por_fkey FOREIGN KEY (criado_por) REFERENCES public.app_user(id) ON DELETE SET NULL;


--
-- Name: tanque_ligante tanque_ligante_ligante_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.tanque_ligante
    ADD CONSTRAINT tanque_ligante_ligante_id_fkey FOREIGN KEY (ligante_id) REFERENCES public.ligante(id);


--
-- Name: tanque_ligante tanque_ligante_obra_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.tanque_ligante
    ADD CONSTRAINT tanque_ligante_obra_id_fkey FOREIGN KEY (obra_id) REFERENCES public.obra(id) ON DELETE CASCADE;


--
-- Name: tanque_ligante tanque_ligante_tenant_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.tanque_ligante
    ADD CONSTRAINT tanque_ligante_tenant_id_fkey FOREIGN KEY (tenant_id) REFERENCES public.tenant(id) ON DELETE CASCADE;


--
-- Name: tanque_ligante tanque_ligante_usina_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.tanque_ligante
    ADD CONSTRAINT tanque_ligante_usina_id_fkey FOREIGN KEY (usina_id) REFERENCES public.usina(id) ON DELETE CASCADE;


--
-- Name: tarefa_atribuicao tarefa_atribuicao_atribuido_por_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.tarefa_atribuicao
    ADD CONSTRAINT tarefa_atribuicao_atribuido_por_fkey FOREIGN KEY (atribuido_por) REFERENCES public.app_user(id) ON DELETE SET NULL;


--
-- Name: tarefa_atribuicao tarefa_atribuicao_tarefa_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.tarefa_atribuicao
    ADD CONSTRAINT tarefa_atribuicao_tarefa_id_fkey FOREIGN KEY (tarefa_id) REFERENCES public.tarefa(id) ON DELETE CASCADE;


--
-- Name: tarefa_atribuicao tarefa_atribuicao_tenant_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.tarefa_atribuicao
    ADD CONSTRAINT tarefa_atribuicao_tenant_id_fkey FOREIGN KEY (tenant_id) REFERENCES public.tenant(id) ON DELETE CASCADE;


--
-- Name: tarefa_atribuicao tarefa_atribuicao_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.tarefa_atribuicao
    ADD CONSTRAINT tarefa_atribuicao_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.app_user(id) ON DELETE CASCADE;


--
-- Name: tarefa_comentario tarefa_comentario_autor_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.tarefa_comentario
    ADD CONSTRAINT tarefa_comentario_autor_fkey FOREIGN KEY (autor) REFERENCES public.app_user(id) ON DELETE CASCADE;


--
-- Name: tarefa_comentario tarefa_comentario_tarefa_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.tarefa_comentario
    ADD CONSTRAINT tarefa_comentario_tarefa_id_fkey FOREIGN KEY (tarefa_id) REFERENCES public.tarefa(id) ON DELETE CASCADE;


--
-- Name: tarefa_comentario tarefa_comentario_tenant_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.tarefa_comentario
    ADD CONSTRAINT tarefa_comentario_tenant_id_fkey FOREIGN KEY (tenant_id) REFERENCES public.tenant(id) ON DELETE CASCADE;


--
-- Name: tarefa tarefa_concluida_por_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.tarefa
    ADD CONSTRAINT tarefa_concluida_por_fkey FOREIGN KEY (concluida_por) REFERENCES public.app_user(id) ON DELETE SET NULL;


--
-- Name: tarefa tarefa_criado_por_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.tarefa
    ADD CONSTRAINT tarefa_criado_por_fkey FOREIGN KEY (criado_por) REFERENCES public.app_user(id) ON DELETE SET NULL;


--
-- Name: tarefa_ficha tarefa_ficha_ficha_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.tarefa_ficha
    ADD CONSTRAINT tarefa_ficha_ficha_id_fkey FOREIGN KEY (ficha_id) REFERENCES public.ficha_en_saio(id) ON DELETE CASCADE;


--
-- Name: tarefa_ficha tarefa_ficha_tarefa_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.tarefa_ficha
    ADD CONSTRAINT tarefa_ficha_tarefa_id_fkey FOREIGN KEY (tarefa_id) REFERENCES public.tarefa(id) ON DELETE CASCADE;


--
-- Name: tarefa_ficha tarefa_ficha_tenant_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.tarefa_ficha
    ADD CONSTRAINT tarefa_ficha_tenant_id_fkey FOREIGN KEY (tenant_id) REFERENCES public.tenant(id) ON DELETE CASCADE;


--
-- Name: tarefa_nc tarefa_nc_disposicao_por_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.tarefa_nc
    ADD CONSTRAINT tarefa_nc_disposicao_por_fkey FOREIGN KEY (disposicao_por) REFERENCES public.app_user(id) ON DELETE SET NULL;


--
-- Name: tarefa_nc tarefa_nc_obra_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.tarefa_nc
    ADD CONSTRAINT tarefa_nc_obra_id_fkey FOREIGN KEY (obra_id) REFERENCES public.obra(id) ON DELETE CASCADE;


--
-- Name: tarefa_nc tarefa_nc_tarefa_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.tarefa_nc
    ADD CONSTRAINT tarefa_nc_tarefa_id_fkey FOREIGN KEY (tarefa_id) REFERENCES public.tarefa(id) ON DELETE CASCADE;


--
-- Name: tarefa_nc tarefa_nc_tenant_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.tarefa_nc
    ADD CONSTRAINT tarefa_nc_tenant_id_fkey FOREIGN KEY (tenant_id) REFERENCES public.tenant(id) ON DELETE CASCADE;


--
-- Name: tarefa_nc tarefa_nc_verificado_por_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.tarefa_nc
    ADD CONSTRAINT tarefa_nc_verificado_por_fkey FOREIGN KEY (verificado_por) REFERENCES public.app_user(id) ON DELETE SET NULL;


--
-- Name: tarefa tarefa_obra_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.tarefa
    ADD CONSTRAINT tarefa_obra_id_fkey FOREIGN KEY (obra_id) REFERENCES public.obra(id) ON DELETE CASCADE;


--
-- Name: tarefa_subtarefa tarefa_subtarefa_concluida_por_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.tarefa_subtarefa
    ADD CONSTRAINT tarefa_subtarefa_concluida_por_fkey FOREIGN KEY (concluida_por) REFERENCES public.app_user(id) ON DELETE SET NULL;


--
-- Name: tarefa_subtarefa tarefa_subtarefa_criado_por_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.tarefa_subtarefa
    ADD CONSTRAINT tarefa_subtarefa_criado_por_fkey FOREIGN KEY (criado_por) REFERENCES public.app_user(id) ON DELETE SET NULL;


--
-- Name: tarefa_subtarefa tarefa_subtarefa_tarefa_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.tarefa_subtarefa
    ADD CONSTRAINT tarefa_subtarefa_tarefa_id_fkey FOREIGN KEY (tarefa_id) REFERENCES public.tarefa(id) ON DELETE CASCADE;


--
-- Name: tarefa_subtarefa tarefa_subtarefa_tenant_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.tarefa_subtarefa
    ADD CONSTRAINT tarefa_subtarefa_tenant_id_fkey FOREIGN KEY (tenant_id) REFERENCES public.tenant(id) ON DELETE CASCADE;


--
-- Name: tarefa tarefa_tenant_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.tarefa
    ADD CONSTRAINT tarefa_tenant_id_fkey FOREIGN KEY (tenant_id) REFERENCES public.tenant(id) ON DELETE CASCADE;


--
-- Name: tenant tenant_criado_por_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.tenant
    ADD CONSTRAINT tenant_criado_por_fkey FOREIGN KEY (criado_por) REFERENCES public.app_user(id);


--
-- Name: tenant_politica_privacidade tenant_politica_privacidade_tenant_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.tenant_politica_privacidade
    ADD CONSTRAINT tenant_politica_privacidade_tenant_id_fkey FOREIGN KEY (tenant_id) REFERENCES public.tenant(id) ON DELETE CASCADE;


--
-- Name: tipo_obra_cliente tipo_obra_cliente_criado_por_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.tipo_obra_cliente
    ADD CONSTRAINT tipo_obra_cliente_criado_por_fkey FOREIGN KEY (criado_por) REFERENCES public.app_user(id) ON DELETE SET NULL;


--
-- Name: tipo_obra_cliente tipo_obra_cliente_tenant_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.tipo_obra_cliente
    ADD CONSTRAINT tipo_obra_cliente_tenant_id_fkey FOREIGN KEY (tenant_id) REFERENCES public.tenant(id) ON DELETE CASCADE;


--
-- Name: transferencia_rap transferencia_rap_criado_por_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.transferencia_rap
    ADD CONSTRAINT transferencia_rap_criado_por_fkey FOREIGN KEY (criado_por) REFERENCES public.app_user(id) ON DELETE SET NULL;


--
-- Name: transferencia_rap transferencia_rap_obra_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.transferencia_rap
    ADD CONSTRAINT transferencia_rap_obra_id_fkey FOREIGN KEY (obra_id) REFERENCES public.obra(id) ON DELETE CASCADE;


--
-- Name: transferencia_rap transferencia_rap_pilha_origem_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.transferencia_rap
    ADD CONSTRAINT transferencia_rap_pilha_origem_id_fkey FOREIGN KEY (pilha_origem_id) REFERENCES public.estoque_pilha(id) ON DELETE RESTRICT;


--
-- Name: transferencia_rap transferencia_rap_tenant_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.transferencia_rap
    ADD CONSTRAINT transferencia_rap_tenant_id_fkey FOREIGN KEY (tenant_id) REFERENCES public.tenant(id) ON DELETE CASCADE;


--
-- Name: transferencia_rap transferencia_rap_usina_destino_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.transferencia_rap
    ADD CONSTRAINT transferencia_rap_usina_destino_id_fkey FOREIGN KEY (usina_destino_id) REFERENCES public.usina(id) ON DELETE RESTRICT;


--
-- Name: trecho trecho_criado_por_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.trecho
    ADD CONSTRAINT trecho_criado_por_fkey FOREIGN KEY (criado_por) REFERENCES public.app_user(id) ON DELETE SET NULL;


--
-- Name: trecho_homogeneo_faixa trecho_homogeneo_faixa_tenant_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.trecho_homogeneo_faixa
    ADD CONSTRAINT trecho_homogeneo_faixa_tenant_id_fkey FOREIGN KEY (tenant_id) REFERENCES public.tenant(id) ON DELETE CASCADE;


--
-- Name: trecho_homogeneo_faixa trecho_homogeneo_faixa_th_mesma_concessao_fk; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.trecho_homogeneo_faixa
    ADD CONSTRAINT trecho_homogeneo_faixa_th_mesma_concessao_fk FOREIGN KEY (trecho_homogeneo_id, projeto_id) REFERENCES public.trecho_homogeneo(id, projeto_id) ON DELETE CASCADE;


--
-- Name: trecho_homogeneo trecho_homogeneo_lote_mesma_concessao_fk; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.trecho_homogeneo
    ADD CONSTRAINT trecho_homogeneo_lote_mesma_concessao_fk FOREIGN KEY (lote_concessao_id, projeto_id) REFERENCES public.lote_concessao(id, projeto_id) ON DELETE SET NULL (lote_concessao_id);


--
-- Name: trecho_homogeneo trecho_homogeneo_projeto_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.trecho_homogeneo
    ADD CONSTRAINT trecho_homogeneo_projeto_id_fkey FOREIGN KEY (projeto_id) REFERENCES public.projeto(id) ON DELETE CASCADE;


--
-- Name: trecho_homogeneo trecho_homogeneo_tenant_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.trecho_homogeneo
    ADD CONSTRAINT trecho_homogeneo_tenant_id_fkey FOREIGN KEY (tenant_id) REFERENCES public.tenant(id) ON DELETE CASCADE;


--
-- Name: trecho trecho_obra_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.trecho
    ADD CONSTRAINT trecho_obra_id_fkey FOREIGN KEY (obra_id) REFERENCES public.obra(id) ON DELETE CASCADE;


--
-- Name: trecho trecho_tenant_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.trecho
    ADD CONSTRAINT trecho_tenant_id_fkey FOREIGN KEY (tenant_id) REFERENCES public.tenant(id) ON DELETE CASCADE;


--
-- Name: usina usina_criado_por_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.usina
    ADD CONSTRAINT usina_criado_por_fkey FOREIGN KEY (criado_por) REFERENCES public.app_user(id) ON DELETE SET NULL;


--
-- Name: usina usina_obra_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.usina
    ADD CONSTRAINT usina_obra_id_fkey FOREIGN KEY (obra_id) REFERENCES public.obra(id) ON DELETE CASCADE;


--
-- Name: usina_obra usina_obra_obra_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.usina_obra
    ADD CONSTRAINT usina_obra_obra_id_fkey FOREIGN KEY (obra_id) REFERENCES public.obra(id) ON DELETE CASCADE;


--
-- Name: usina_obra usina_obra_tenant_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.usina_obra
    ADD CONSTRAINT usina_obra_tenant_id_fkey FOREIGN KEY (tenant_id) REFERENCES public.tenant(id) ON DELETE CASCADE;


--
-- Name: usina_obra usina_obra_usina_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.usina_obra
    ADD CONSTRAINT usina_obra_usina_id_fkey FOREIGN KEY (usina_id) REFERENCES public.usina(id) ON DELETE CASCADE;


--
-- Name: usina usina_tecnico_responsavel_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.usina
    ADD CONSTRAINT usina_tecnico_responsavel_id_fkey FOREIGN KEY (tecnico_responsavel_id) REFERENCES public.app_user(id) ON DELETE SET NULL;


--
-- Name: usina usina_tenant_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.usina
    ADD CONSTRAINT usina_tenant_id_fkey FOREIGN KEY (tenant_id) REFERENCES public.tenant(id) ON DELETE CASCADE;


--
-- Name: aplicacao_cbuq acbq_select; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY acbq_select ON public.aplicacao_cbuq FOR SELECT USING (((tenant_id = ( SELECT public.current_tenant_id() AS current_tenant_id)) AND (obra_id IN ( SELECT public.user_obra_ids() AS user_obra_ids)) AND (excluido_em IS NULL)));


--
-- Name: aplicacao_cbuq acbq_write; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY acbq_write ON public.aplicacao_cbuq USING (((tenant_id = ( SELECT public.current_tenant_id() AS current_tenant_id)) AND (obra_id IN ( SELECT public.user_obra_ids() AS user_obra_ids)) AND (excluido_em IS NULL))) WITH CHECK (((tenant_id = ( SELECT public.current_tenant_id() AS current_tenant_id)) AND (obra_id IN ( SELECT public.user_obra_ids() AS user_obra_ids))));


--
-- Name: aceite_termos; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.aceite_termos ENABLE ROW LEVEL SECURITY;

--
-- Name: aceite_termos aceite_termos_select; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY aceite_termos_select ON public.aceite_termos FOR SELECT TO authenticated USING (((user_id = ( SELECT auth.uid() AS uid)) OR ((tenant_id = ( SELECT public.current_tenant_id() AS current_tenant_id)) AND ( SELECT public.is_tenant_admin() AS is_tenant_admin))));


--
-- Name: amostra; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.amostra ENABLE ROW LEVEL SECURITY;

--
-- Name: amostra amostra_select; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY amostra_select ON public.amostra FOR SELECT USING (((tenant_id = ( SELECT public.current_tenant_id() AS current_tenant_id)) AND (excluido_em IS NULL)));


--
-- Name: amostra amostra_write; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY amostra_write ON public.amostra USING ((tenant_id = ( SELECT public.current_tenant_id() AS current_tenant_id))) WITH CHECK ((tenant_id = ( SELECT public.current_tenant_id() AS current_tenant_id)));


--
-- Name: anexo; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.anexo ENABLE ROW LEVEL SECURITY;

--
-- Name: anexo anexo_delete_autor_ou_gestor; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY anexo_delete_autor_ou_gestor ON public.anexo AS RESTRICTIVE FOR DELETE TO authenticated USING (((criado_por = ( SELECT auth.uid() AS uid)) OR ( SELECT public.is_tenant_admin() AS is_tenant_admin) OR (obra_id IN ( SELECT public.gestor_obra_ids() AS gestor_obra_ids))));


--
-- Name: anexo anexo_select; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY anexo_select ON public.anexo FOR SELECT USING (((tenant_id = ( SELECT public.current_tenant_id() AS current_tenant_id)) AND (obra_id IN ( SELECT public.user_obra_ids() AS user_obra_ids))));


--
-- Name: anexo anexo_tarefa_visivel; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY anexo_tarefa_visivel ON public.anexo AS RESTRICTIVE TO authenticated USING (((entidade_tipo <> 'tarefa'::text) OR (EXISTS ( SELECT 1
   FROM public.tarefa t
  WHERE (t.id = anexo.entidade_id))))) WITH CHECK (((entidade_tipo <> 'tarefa'::text) OR (EXISTS ( SELECT 1
   FROM public.tarefa t
  WHERE (t.id = anexo.entidade_id)))));


--
-- Name: anexo anexo_write; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY anexo_write ON public.anexo USING (((tenant_id = ( SELECT public.current_tenant_id() AS current_tenant_id)) AND (obra_id IN ( SELECT public.user_obra_ids() AS user_obra_ids)))) WITH CHECK (((tenant_id = ( SELECT public.current_tenant_id() AS current_tenant_id)) AND (obra_id IN ( SELECT public.user_obra_ids() AS user_obra_ids))));


--
-- Name: aplicacao_cbuq; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.aplicacao_cbuq ENABLE ROW LEVEL SECURITY;

--
-- Name: app_user; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.app_user ENABLE ROW LEVEL SECURITY;

--
-- Name: app_user app_user_admin_write; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY app_user_admin_write ON public.app_user USING (((tenant_id = ( SELECT public.current_tenant_id() AS current_tenant_id)) AND ( SELECT public.is_tenant_admin() AS is_tenant_admin))) WITH CHECK (((tenant_id = ( SELECT public.current_tenant_id() AS current_tenant_id)) AND ( SELECT public.is_tenant_admin() AS is_tenant_admin)));


--
-- Name: app_user app_user_select; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY app_user_select ON public.app_user FOR SELECT USING ((tenant_id = ( SELECT public.current_tenant_id() AS current_tenant_id)));


--
-- Name: app_user app_user_update_self; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY app_user_update_self ON public.app_user FOR UPDATE USING ((id = ( SELECT auth.uid() AS uid))) WITH CHECK ((id = ( SELECT auth.uid() AS uid)));


--
-- Name: auditoria; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.auditoria ENABLE ROW LEVEL SECURITY;

--
-- Name: auditoria auditoria_select; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY auditoria_select ON public.auditoria FOR SELECT USING ((tenant_id = ( SELECT public.current_tenant_id() AS current_tenant_id)));


--
-- Name: auditoria auditoria_select_platform; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY auditoria_select_platform ON public.auditoria FOR SELECT USING (((tenant_id IS NULL) AND ( SELECT public.is_platform_admin() AS is_platform_admin)));


--
-- Name: caminhao; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.caminhao ENABLE ROW LEVEL SECURITY;

--
-- Name: caminhao_foto; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.caminhao_foto ENABLE ROW LEVEL SECURITY;

--
-- Name: caminhao_foto caminhao_foto_insert; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY caminhao_foto_insert ON public.caminhao_foto FOR INSERT WITH CHECK (((tenant_id = ( SELECT public.current_tenant_id() AS current_tenant_id)) AND ( SELECT public.pode_cadastrar_caminhao() AS pode_cadastrar_caminhao) AND (EXISTS ( SELECT 1
   FROM public.caminhao c
  WHERE ((c.id = caminhao_foto.caminhao_id) AND (c.tenant_id = caminhao_foto.tenant_id))))));


--
-- Name: caminhao_foto caminhao_foto_select; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY caminhao_foto_select ON public.caminhao_foto FOR SELECT USING ((tenant_id = ( SELECT public.current_tenant_id() AS current_tenant_id)));


--
-- Name: caminhao_foto caminhao_foto_update; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY caminhao_foto_update ON public.caminhao_foto FOR UPDATE USING (((tenant_id = ( SELECT public.current_tenant_id() AS current_tenant_id)) AND ( SELECT public.pode_cadastrar_caminhao() AS pode_cadastrar_caminhao))) WITH CHECK (((tenant_id = ( SELECT public.current_tenant_id() AS current_tenant_id)) AND ( SELECT public.pode_cadastrar_caminhao() AS pode_cadastrar_caminhao) AND (EXISTS ( SELECT 1
   FROM public.caminhao c
  WHERE ((c.id = caminhao_foto.caminhao_id) AND (c.tenant_id = caminhao_foto.tenant_id))))));


--
-- Name: caminhao caminhao_insert; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY caminhao_insert ON public.caminhao FOR INSERT WITH CHECK (((tenant_id = ( SELECT public.current_tenant_id() AS current_tenant_id)) AND ( SELECT public.pode_cadastrar_caminhao() AS pode_cadastrar_caminhao)));


--
-- Name: caminhao_motorista; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.caminhao_motorista ENABLE ROW LEVEL SECURITY;

--
-- Name: caminhao_motorista caminhao_motorista_select; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY caminhao_motorista_select ON public.caminhao_motorista FOR SELECT USING (((tenant_id = ( SELECT public.current_tenant_id() AS current_tenant_id)) AND ( SELECT public.pode_ver_motorista() AS pode_ver_motorista)));


--
-- Name: caminhao caminhao_select; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY caminhao_select ON public.caminhao FOR SELECT USING (((tenant_id = ( SELECT public.current_tenant_id() AS current_tenant_id)) AND (excluido_em IS NULL)));


--
-- Name: caminhao caminhao_update; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY caminhao_update ON public.caminhao FOR UPDATE USING (((tenant_id = ( SELECT public.current_tenant_id() AS current_tenant_id)) AND ( SELECT public.pode_cadastrar_caminhao() AS pode_cadastrar_caminhao))) WITH CHECK (((tenant_id = ( SELECT public.current_tenant_id() AS current_tenant_id)) AND ( SELECT public.pode_cadastrar_caminhao() AS pode_cadastrar_caminhao)));


--
-- Name: conta_cancelada; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.conta_cancelada ENABLE ROW LEVEL SECURITY;

--
-- Name: corpo_prova; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.corpo_prova ENABLE ROW LEVEL SECURITY;

--
-- Name: corpo_prova corpo_prova_select; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY corpo_prova_select ON public.corpo_prova FOR SELECT USING (((tenant_id = ( SELECT public.current_tenant_id() AS current_tenant_id)) AND (excluido_em IS NULL) AND (EXISTS ( SELECT 1
   FROM public.ensaio_campo ec
  WHERE (ec.id = corpo_prova.ensaio_campo_id)))));


--
-- Name: corpo_prova corpo_prova_write; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY corpo_prova_write ON public.corpo_prova USING (((tenant_id = ( SELECT public.current_tenant_id() AS current_tenant_id)) AND (EXISTS ( SELECT 1
   FROM public.ensaio_campo ec
  WHERE (ec.id = corpo_prova.ensaio_campo_id))))) WITH CHECK (((tenant_id = ( SELECT public.current_tenant_id() AS current_tenant_id)) AND (EXISTS ( SELECT 1
   FROM public.ensaio_campo ec
  WHERE (ec.id = corpo_prova.ensaio_campo_id)))));


--
-- Name: descarga_carga; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.descarga_carga ENABLE ROW LEVEL SECURITY;

--
-- Name: descarga_carga descarga_carga_select; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY descarga_carga_select ON public.descarga_carga FOR SELECT USING (((tenant_id = ( SELECT public.current_tenant_id() AS current_tenant_id)) AND (( SELECT public.is_tenant_admin() AS is_tenant_admin) OR (obra_id IN ( SELECT public.user_obra_ids() AS user_obra_ids)) OR (usina_id IN ( SELECT public.user_usina_ids() AS user_usina_ids)))));


--
-- Name: projeto_dosagem dosagem_select; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY dosagem_select ON public.projeto_dosagem FOR SELECT USING (((tenant_id = ( SELECT public.current_tenant_id() AS current_tenant_id)) AND (project_id IN ( SELECT public.user_project_ids() AS user_project_ids))));


--
-- Name: projeto_dosagem dosagem_write; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY dosagem_write ON public.projeto_dosagem USING (((tenant_id = ( SELECT public.current_tenant_id() AS current_tenant_id)) AND (project_id IN ( SELECT public.user_project_ids() AS user_project_ids)))) WITH CHECK (((tenant_id = ( SELECT public.current_tenant_id() AS current_tenant_id)) AND (project_id IN ( SELECT public.user_project_ids() AS user_project_ids))));


--
-- Name: empreiteira; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.empreiteira ENABLE ROW LEVEL SECURITY;

--
-- Name: empreiteira empreiteira_select; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY empreiteira_select ON public.empreiteira FOR SELECT USING (((tenant_id = ( SELECT public.current_tenant_id() AS current_tenant_id)) AND (excluido_em IS NULL)));


--
-- Name: empreiteira empreiteira_write; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY empreiteira_write ON public.empreiteira USING (((tenant_id = ( SELECT public.current_tenant_id() AS current_tenant_id)) AND ( SELECT public.is_tenant_admin() AS is_tenant_admin))) WITH CHECK (((tenant_id = ( SELECT public.current_tenant_id() AS current_tenant_id)) AND ( SELECT public.is_tenant_admin() AS is_tenant_admin)));


--
-- Name: ensaio; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.ensaio ENABLE ROW LEVEL SECURITY;

--
-- Name: ensaio_campo; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.ensaio_campo ENABLE ROW LEVEL SECURITY;

--
-- Name: ensaio_campo ensaio_campo_select; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY ensaio_campo_select ON public.ensaio_campo FOR SELECT USING (((tenant_id = ( SELECT public.current_tenant_id() AS current_tenant_id)) AND (obra_id IN ( SELECT public.user_obra_ids() AS user_obra_ids)) AND (excluido_em IS NULL)));


--
-- Name: ensaio_campo ensaio_campo_write; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY ensaio_campo_write ON public.ensaio_campo USING (((tenant_id = ( SELECT public.current_tenant_id() AS current_tenant_id)) AND (obra_id IN ( SELECT public.user_obra_ids() AS user_obra_ids)) AND (excluido_em IS NULL))) WITH CHECK (((tenant_id = ( SELECT public.current_tenant_id() AS current_tenant_id)) AND (obra_id IN ( SELECT public.user_obra_ids() AS user_obra_ids))));


--
-- Name: ensaio_equipamento ensaio_equip_select; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY ensaio_equip_select ON public.ensaio_equipamento FOR SELECT USING ((tenant_id = ( SELECT public.current_tenant_id() AS current_tenant_id)));


--
-- Name: ensaio_equipamento ensaio_equip_write; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY ensaio_equip_write ON public.ensaio_equipamento USING ((tenant_id = ( SELECT public.current_tenant_id() AS current_tenant_id))) WITH CHECK ((tenant_id = ( SELECT public.current_tenant_id() AS current_tenant_id)));


--
-- Name: ensaio_equipamento; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.ensaio_equipamento ENABLE ROW LEVEL SECURITY;

--
-- Name: ensaio ensaio_select; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY ensaio_select ON public.ensaio FOR SELECT USING (((tenant_id = ( SELECT public.current_tenant_id() AS current_tenant_id)) AND (obra_id IN ( SELECT public.user_obra_ids() AS user_obra_ids))));


--
-- Name: ensaio ensaio_write; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY ensaio_write ON public.ensaio USING (((tenant_id = ( SELECT public.current_tenant_id() AS current_tenant_id)) AND (obra_id IN ( SELECT public.user_obra_ids() AS user_obra_ids)))) WITH CHECK (((tenant_id = ( SELECT public.current_tenant_id() AS current_tenant_id)) AND (obra_id IN ( SELECT public.user_obra_ids() AS user_obra_ids))));


--
-- Name: equipamento_tipo_ensaio eqte_select; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY eqte_select ON public.equipamento_tipo_ensaio FOR SELECT USING ((tenant_id = ( SELECT public.current_tenant_id() AS current_tenant_id)));


--
-- Name: equipamento_tipo_ensaio eqte_write; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY eqte_write ON public.equipamento_tipo_ensaio USING (((tenant_id = ( SELECT public.current_tenant_id() AS current_tenant_id)) AND public.fn_equipamento_gestor())) WITH CHECK (((tenant_id = ( SELECT public.current_tenant_id() AS current_tenant_id)) AND public.fn_equipamento_gestor()));


--
-- Name: equipamento; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.equipamento ENABLE ROW LEVEL SECURITY;

--
-- Name: equipamento equipamento_select; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY equipamento_select ON public.equipamento FOR SELECT USING (((tenant_id = ( SELECT public.current_tenant_id() AS current_tenant_id)) AND (excluido_em IS NULL)));


--
-- Name: equipamento_tipo_ensaio; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.equipamento_tipo_ensaio ENABLE ROW LEVEL SECURITY;

--
-- Name: equipamento equipamento_write; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY equipamento_write ON public.equipamento USING (((tenant_id = ( SELECT public.current_tenant_id() AS current_tenant_id)) AND public.fn_equipamento_gestor())) WITH CHECK (((tenant_id = ( SELECT public.current_tenant_id() AS current_tenant_id)) AND public.fn_equipamento_gestor()));


--
-- Name: estoque_pilha; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.estoque_pilha ENABLE ROW LEVEL SECURITY;

--
-- Name: estudo_concreto; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.estudo_concreto ENABLE ROW LEVEL SECURITY;

--
-- Name: estudo_concreto estudo_concreto_select; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY estudo_concreto_select ON public.estudo_concreto FOR SELECT USING (((tenant_id = ( SELECT public.current_tenant_id() AS current_tenant_id)) AND (project_id IN ( SELECT public.user_project_ids() AS user_project_ids))));


--
-- Name: estudo_concreto estudo_concreto_write; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY estudo_concreto_write ON public.estudo_concreto USING (((tenant_id = ( SELECT public.current_tenant_id() AS current_tenant_id)) AND (project_id IN ( SELECT public.user_project_ids() AS user_project_ids)))) WITH CHECK (((tenant_id = ( SELECT public.current_tenant_id() AS current_tenant_id)) AND (project_id IN ( SELECT public.user_project_ids() AS user_project_ids))));


--
-- Name: estudo_solo; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.estudo_solo ENABLE ROW LEVEL SECURITY;

--
-- Name: estudo_solo estudo_solo_select; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY estudo_solo_select ON public.estudo_solo FOR SELECT USING (((tenant_id = ( SELECT public.current_tenant_id() AS current_tenant_id)) AND (project_id IN ( SELECT public.user_project_ids() AS user_project_ids))));


--
-- Name: estudo_solo estudo_solo_write; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY estudo_solo_write ON public.estudo_solo USING (((tenant_id = ( SELECT public.current_tenant_id() AS current_tenant_id)) AND (project_id IN ( SELECT public.user_project_ids() AS user_project_ids)))) WITH CHECK (((tenant_id = ( SELECT public.current_tenant_id() AS current_tenant_id)) AND (project_id IN ( SELECT public.user_project_ids() AS user_project_ids))));


--
-- Name: etapa_obra; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.etapa_obra ENABLE ROW LEVEL SECURITY;

--
-- Name: etapa_obra etapa_obra_select; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY etapa_obra_select ON public.etapa_obra FOR SELECT USING (((tenant_id = ( SELECT public.current_tenant_id() AS current_tenant_id)) AND (obra_id IN ( SELECT public.user_obra_ids() AS user_obra_ids))));


--
-- Name: etapa_obra etapa_obra_write; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY etapa_obra_write ON public.etapa_obra USING (((tenant_id = ( SELECT public.current_tenant_id() AS current_tenant_id)) AND (obra_id IN ( SELECT public.user_obra_ids() AS user_obra_ids)) AND ( SELECT public.is_tenant_admin() AS is_tenant_admin))) WITH CHECK (((tenant_id = ( SELECT public.current_tenant_id() AS current_tenant_id)) AND (obra_id IN ( SELECT public.user_obra_ids() AS user_obra_ids)) AND ( SELECT public.is_tenant_admin() AS is_tenant_admin)));


--
-- Name: fe_habilitada; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.fe_habilitada ENABLE ROW LEVEL SECURITY;

--
-- Name: fe_habilitada fe_habilitada_select; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY fe_habilitada_select ON public.fe_habilitada FOR SELECT USING (((tenant_id = ( SELECT public.current_tenant_id() AS current_tenant_id)) AND ((obra_id IS NULL) OR (obra_id IN ( SELECT public.user_obra_ids() AS user_obra_ids)))));


--
-- Name: fe_habilitada fe_habilitada_write; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY fe_habilitada_write ON public.fe_habilitada USING (((tenant_id = ( SELECT public.current_tenant_id() AS current_tenant_id)) AND (((obra_id IS NOT NULL) AND (( SELECT public.is_tenant_admin() AS is_tenant_admin) OR (obra_id IN ( SELECT public.gestor_obra_ids() AS gestor_obra_ids)))) OR ((obra_id IS NULL) AND ( SELECT public.is_tenant_admin() AS is_tenant_admin))))) WITH CHECK (((tenant_id = ( SELECT public.current_tenant_id() AS current_tenant_id)) AND (((obra_id IS NOT NULL) AND (( SELECT public.is_tenant_admin() AS is_tenant_admin) OR (obra_id IN ( SELECT public.gestor_obra_ids() AS gestor_obra_ids)))) OR ((obra_id IS NULL) AND ( SELECT public.is_tenant_admin() AS is_tenant_admin)))));


--
-- Name: ficha_en_saio; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.ficha_en_saio ENABLE ROW LEVEL SECURITY;

--
-- Name: ficha_en_saio_versao; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.ficha_en_saio_versao ENABLE ROW LEVEL SECURITY;

--
-- Name: ficha_equipamento ficha_equip_select; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY ficha_equip_select ON public.ficha_equipamento FOR SELECT USING ((tenant_id = ( SELECT public.current_tenant_id() AS current_tenant_id)));


--
-- Name: ficha_equipamento ficha_equip_write; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY ficha_equip_write ON public.ficha_equipamento USING ((tenant_id = ( SELECT public.current_tenant_id() AS current_tenant_id))) WITH CHECK ((tenant_id = ( SELECT public.current_tenant_id() AS current_tenant_id)));


--
-- Name: ficha_equipamento; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.ficha_equipamento ENABLE ROW LEVEL SECURITY;

--
-- Name: ficha_en_saio ficha_select; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY ficha_select ON public.ficha_en_saio FOR SELECT USING (((tenant_id = ( SELECT public.current_tenant_id() AS current_tenant_id)) AND (obra_id IN ( SELECT public.user_obra_ids() AS user_obra_ids)) AND (excluido_em IS NULL)));


--
-- Name: ficha_en_saio_versao ficha_versao_select; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY ficha_versao_select ON public.ficha_en_saio_versao FOR SELECT USING (((tenant_id = ( SELECT public.current_tenant_id() AS current_tenant_id)) AND (EXISTS ( SELECT 1
   FROM public.ficha_en_saio f
  WHERE ((f.id = ficha_en_saio_versao.ficha_id) AND (f.obra_id IN ( SELECT public.user_obra_ids() AS user_obra_ids)))))));


--
-- Name: ficha_en_saio ficha_write; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY ficha_write ON public.ficha_en_saio USING (((tenant_id = ( SELECT public.current_tenant_id() AS current_tenant_id)) AND (obra_id IN ( SELECT public.user_obra_ids() AS user_obra_ids)) AND (excluido_em IS NULL))) WITH CHECK (((tenant_id = ( SELECT public.current_tenant_id() AS current_tenant_id)) AND (obra_id IN ( SELECT public.user_obra_ids() AS user_obra_ids)) AND ((status IS NULL) OR (status <> ALL (ARRAY['validado'::text, 'reprovado'::text, 'repetido'::text])) OR ( SELECT public.is_tenant_admin() AS is_tenant_admin) OR (obra_id IN ( SELECT public.gestor_obra_ids() AS gestor_obra_ids)))));


--
-- Name: fornecedor; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.fornecedor ENABLE ROW LEVEL SECURITY;

--
-- Name: fornecedor fornecedor_select; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY fornecedor_select ON public.fornecedor FOR SELECT USING ((tenant_id = ( SELECT public.current_tenant_id() AS current_tenant_id)));


--
-- Name: fornecedor fornecedor_write; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY fornecedor_write ON public.fornecedor USING ((tenant_id = ( SELECT public.current_tenant_id() AS current_tenant_id))) WITH CHECK ((tenant_id = ( SELECT public.current_tenant_id() AS current_tenant_id)));


--
-- Name: foto_original_purga; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.foto_original_purga ENABLE ROW LEVEL SECURITY;

--
-- Name: fresagem_registro; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.fresagem_registro ENABLE ROW LEVEL SECURITY;

--
-- Name: fresagem_registro fresagem_select; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY fresagem_select ON public.fresagem_registro FOR SELECT USING (((tenant_id = ( SELECT public.current_tenant_id() AS current_tenant_id)) AND (obra_id IN ( SELECT public.user_obra_ids() AS user_obra_ids)) AND (excluido_em IS NULL)));


--
-- Name: fresagem_registro fresagem_write; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY fresagem_write ON public.fresagem_registro USING (((tenant_id = ( SELECT public.current_tenant_id() AS current_tenant_id)) AND (obra_id IN ( SELECT public.user_obra_ids() AS user_obra_ids)) AND (excluido_em IS NULL))) WITH CHECK (((tenant_id = ( SELECT public.current_tenant_id() AS current_tenant_id)) AND (obra_id IN ( SELECT public.user_obra_ids() AS user_obra_ids))));


--
-- Name: gate_regra; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.gate_regra ENABLE ROW LEVEL SECURITY;

--
-- Name: gate_regra gate_regra_select; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY gate_regra_select ON public.gate_regra FOR SELECT USING (((tenant_id = ( SELECT public.current_tenant_id() AS current_tenant_id)) AND ((obra_id IS NULL) OR (obra_id IN ( SELECT public.user_obra_ids() AS user_obra_ids)))));


--
-- Name: gate_regra gate_regra_write; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY gate_regra_write ON public.gate_regra USING (((tenant_id = ( SELECT public.current_tenant_id() AS current_tenant_id)) AND (((obra_id IS NOT NULL) AND (( SELECT public.is_tenant_admin() AS is_tenant_admin) OR (obra_id IN ( SELECT public.gestor_obra_ids() AS gestor_obra_ids)))) OR ((obra_id IS NULL) AND ( SELECT public.is_tenant_admin() AS is_tenant_admin))))) WITH CHECK (((tenant_id = ( SELECT public.current_tenant_id() AS current_tenant_id)) AND (((obra_id IS NOT NULL) AND (( SELECT public.is_tenant_admin() AS is_tenant_admin) OR (obra_id IN ( SELECT public.gestor_obra_ids() AS gestor_obra_ids)))) OR ((obra_id IS NULL) AND ( SELECT public.is_tenant_admin() AS is_tenant_admin)))));


--
-- Name: jazida; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.jazida ENABLE ROW LEVEL SECURITY;

--
-- Name: jazida_analise; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.jazida_analise ENABLE ROW LEVEL SECURITY;

--
-- Name: jazida_analise jazida_analise_select; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY jazida_analise_select ON public.jazida_analise FOR SELECT USING (((tenant_id = ( SELECT public.current_tenant_id() AS current_tenant_id)) AND (excluido_em IS NULL)));


--
-- Name: jazida_analise jazida_analise_write; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY jazida_analise_write ON public.jazida_analise USING (((tenant_id = ( SELECT public.current_tenant_id() AS current_tenant_id)) AND ( SELECT public.is_tenant_admin() AS is_tenant_admin))) WITH CHECK (((tenant_id = ( SELECT public.current_tenant_id() AS current_tenant_id)) AND ( SELECT public.is_tenant_admin() AS is_tenant_admin)));


--
-- Name: jazida_etapa; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.jazida_etapa ENABLE ROW LEVEL SECURITY;

--
-- Name: jazida_etapa jazida_etapa_select; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY jazida_etapa_select ON public.jazida_etapa FOR SELECT USING (((tenant_id = ( SELECT public.current_tenant_id() AS current_tenant_id)) AND (excluido_em IS NULL)));


--
-- Name: jazida_etapa jazida_etapa_write; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY jazida_etapa_write ON public.jazida_etapa USING (((tenant_id = ( SELECT public.current_tenant_id() AS current_tenant_id)) AND ((liberado_por IS NULL) OR ( SELECT public.is_tenant_admin() AS is_tenant_admin)))) WITH CHECK (((tenant_id = ( SELECT public.current_tenant_id() AS current_tenant_id)) AND ((liberado_por IS NULL) OR ( SELECT public.is_tenant_admin() AS is_tenant_admin))));


--
-- Name: jazida_evidencia; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.jazida_evidencia ENABLE ROW LEVEL SECURITY;

--
-- Name: jazida_evidencia jazida_evidencia_select; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY jazida_evidencia_select ON public.jazida_evidencia FOR SELECT USING (((tenant_id = ( SELECT public.current_tenant_id() AS current_tenant_id)) AND (excluido_em IS NULL)));


--
-- Name: jazida_evidencia jazida_evidencia_write; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY jazida_evidencia_write ON public.jazida_evidencia USING ((tenant_id = ( SELECT public.current_tenant_id() AS current_tenant_id))) WITH CHECK ((tenant_id = ( SELECT public.current_tenant_id() AS current_tenant_id)));


--
-- Name: jazida_malha; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.jazida_malha ENABLE ROW LEVEL SECURITY;

--
-- Name: jazida_malha jazida_malha_select; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY jazida_malha_select ON public.jazida_malha FOR SELECT USING (((tenant_id = ( SELECT public.current_tenant_id() AS current_tenant_id)) AND (excluido_em IS NULL)));


--
-- Name: jazida_malha jazida_malha_write; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY jazida_malha_write ON public.jazida_malha USING ((tenant_id = ( SELECT public.current_tenant_id() AS current_tenant_id))) WITH CHECK ((tenant_id = ( SELECT public.current_tenant_id() AS current_tenant_id)));


--
-- Name: jazida_nc; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.jazida_nc ENABLE ROW LEVEL SECURITY;

--
-- Name: jazida_nc jazida_nc_select; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY jazida_nc_select ON public.jazida_nc FOR SELECT USING (((tenant_id = ( SELECT public.current_tenant_id() AS current_tenant_id)) AND (excluido_em IS NULL)));


--
-- Name: jazida_nc jazida_nc_write; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY jazida_nc_write ON public.jazida_nc USING ((tenant_id = ( SELECT public.current_tenant_id() AS current_tenant_id))) WITH CHECK ((tenant_id = ( SELECT public.current_tenant_id() AS current_tenant_id)));


--
-- Name: jazida jazida_select; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY jazida_select ON public.jazida FOR SELECT USING (((tenant_id = ( SELECT public.current_tenant_id() AS current_tenant_id)) AND (excluido_em IS NULL)));


--
-- Name: jazida jazida_write; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY jazida_write ON public.jazida USING (((tenant_id = ( SELECT public.current_tenant_id() AS current_tenant_id)) AND ( SELECT public.is_tenant_admin() AS is_tenant_admin))) WITH CHECK (((tenant_id = ( SELECT public.current_tenant_id() AS current_tenant_id)) AND ( SELECT public.is_tenant_admin() AS is_tenant_admin)));


--
-- Name: laboratorio; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.laboratorio ENABLE ROW LEVEL SECURITY;

--
-- Name: laboratorio laboratorio_select; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY laboratorio_select ON public.laboratorio FOR SELECT USING (((tenant_id = ( SELECT public.current_tenant_id() AS current_tenant_id)) AND (excluido_em IS NULL)));


--
-- Name: laboratorio_tipo_ensaio; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.laboratorio_tipo_ensaio ENABLE ROW LEVEL SECURITY;

--
-- Name: laboratorio laboratorio_write; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY laboratorio_write ON public.laboratorio USING (((tenant_id = ( SELECT public.current_tenant_id() AS current_tenant_id)) AND public.fn_laboratorio_gestor())) WITH CHECK (((tenant_id = ( SELECT public.current_tenant_id() AS current_tenant_id)) AND public.fn_laboratorio_gestor()));


--
-- Name: ligante_ajuste_estoque lae_select; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY lae_select ON public.ligante_ajuste_estoque FOR SELECT USING (((tenant_id = ( SELECT public.current_tenant_id() AS current_tenant_id)) AND (obra_id IN ( SELECT public.user_obra_ids() AS user_obra_ids))));


--
-- Name: ligante_ajuste_estoque lae_write; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY lae_write ON public.ligante_ajuste_estoque USING (((tenant_id = ( SELECT public.current_tenant_id() AS current_tenant_id)) AND (obra_id IN ( SELECT public.user_obra_ids() AS user_obra_ids)) AND (( SELECT public.is_tenant_admin() AS is_tenant_admin) OR (obra_id IN ( SELECT public.gestor_obra_ids() AS gestor_obra_ids))))) WITH CHECK (((tenant_id = ( SELECT public.current_tenant_id() AS current_tenant_id)) AND (obra_id IN ( SELECT public.user_obra_ids() AS user_obra_ids)) AND (( SELECT public.is_tenant_admin() AS is_tenant_admin) OR (obra_id IN ( SELECT public.gestor_obra_ids() AS gestor_obra_ids)))));


--
-- Name: aceite_termos leitor_sem_escrita_del; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY leitor_sem_escrita_del ON public.aceite_termos AS RESTRICTIVE FOR DELETE TO authenticated USING (false);


--
-- Name: amostra leitor_sem_escrita_del; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY leitor_sem_escrita_del ON public.amostra AS RESTRICTIVE FOR DELETE TO authenticated USING (( SELECT public.pode_escrever_tenant() AS pode_escrever_tenant));


--
-- Name: anexo leitor_sem_escrita_del; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY leitor_sem_escrita_del ON public.anexo AS RESTRICTIVE FOR DELETE TO authenticated USING ((((obra_id IS NULL) AND ( SELECT public.pode_escrever_tenant() AS pode_escrever_tenant)) OR (obra_id IN ( SELECT public.pode_escrever_obra_ids() AS pode_escrever_obra_ids))));


--
-- Name: aplicacao_cbuq leitor_sem_escrita_del; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY leitor_sem_escrita_del ON public.aplicacao_cbuq AS RESTRICTIVE FOR DELETE TO authenticated USING ((((obra_id IS NULL) AND ( SELECT public.pode_escrever_tenant() AS pode_escrever_tenant)) OR (obra_id IN ( SELECT public.pode_escrever_obra_ids() AS pode_escrever_obra_ids))));


--
-- Name: caminhao leitor_sem_escrita_del; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY leitor_sem_escrita_del ON public.caminhao AS RESTRICTIVE FOR DELETE TO authenticated USING (( SELECT public.pode_cadastrar_caminhao() AS pode_cadastrar_caminhao));


--
-- Name: caminhao_foto leitor_sem_escrita_del; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY leitor_sem_escrita_del ON public.caminhao_foto AS RESTRICTIVE FOR DELETE TO authenticated USING (( SELECT public.pode_cadastrar_caminhao() AS pode_cadastrar_caminhao));


--
-- Name: caminhao_motorista leitor_sem_escrita_del; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY leitor_sem_escrita_del ON public.caminhao_motorista AS RESTRICTIVE FOR DELETE TO authenticated USING (false);


--
-- Name: corpo_prova leitor_sem_escrita_del; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY leitor_sem_escrita_del ON public.corpo_prova AS RESTRICTIVE FOR DELETE TO authenticated USING ((EXISTS ( SELECT 1
   FROM public.ensaio_campo ec
  WHERE ((ec.id = corpo_prova.ensaio_campo_id) AND (ec.obra_id IN ( SELECT public.pode_escrever_obra_ids() AS pode_escrever_obra_ids))))));


--
-- Name: descarga_carga leitor_sem_escrita_del; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY leitor_sem_escrita_del ON public.descarga_carga AS RESTRICTIVE FOR DELETE TO authenticated USING (false);


--
-- Name: empreiteira leitor_sem_escrita_del; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY leitor_sem_escrita_del ON public.empreiteira AS RESTRICTIVE FOR DELETE TO authenticated USING (( SELECT public.pode_escrever_tenant() AS pode_escrever_tenant));


--
-- Name: ensaio leitor_sem_escrita_del; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY leitor_sem_escrita_del ON public.ensaio AS RESTRICTIVE FOR DELETE TO authenticated USING ((((obra_id IS NULL) AND ( SELECT public.pode_escrever_tenant() AS pode_escrever_tenant)) OR (obra_id IN ( SELECT public.pode_escrever_obra_ids() AS pode_escrever_obra_ids))));


--
-- Name: ensaio_campo leitor_sem_escrita_del; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY leitor_sem_escrita_del ON public.ensaio_campo AS RESTRICTIVE FOR DELETE TO authenticated USING ((((obra_id IS NULL) AND ( SELECT public.pode_escrever_tenant() AS pode_escrever_tenant)) OR (obra_id IN ( SELECT public.pode_escrever_obra_ids() AS pode_escrever_obra_ids))));


--
-- Name: ensaio_equipamento leitor_sem_escrita_del; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY leitor_sem_escrita_del ON public.ensaio_equipamento AS RESTRICTIVE FOR DELETE TO authenticated USING (( SELECT public.pode_escrever_tenant() AS pode_escrever_tenant));


--
-- Name: equipamento leitor_sem_escrita_del; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY leitor_sem_escrita_del ON public.equipamento AS RESTRICTIVE FOR DELETE TO authenticated USING (( SELECT public.pode_escrever_tenant() AS pode_escrever_tenant));


--
-- Name: equipamento_tipo_ensaio leitor_sem_escrita_del; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY leitor_sem_escrita_del ON public.equipamento_tipo_ensaio AS RESTRICTIVE FOR DELETE TO authenticated USING (( SELECT public.pode_escrever_tenant() AS pode_escrever_tenant));


--
-- Name: estoque_pilha leitor_sem_escrita_del; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY leitor_sem_escrita_del ON public.estoque_pilha AS RESTRICTIVE FOR DELETE TO authenticated USING ((((obra_id IS NULL) AND ( SELECT public.pode_escrever_tenant() AS pode_escrever_tenant)) OR (obra_id IN ( SELECT public.pode_escrever_obra_ids() AS pode_escrever_obra_ids))));


--
-- Name: estudo_concreto leitor_sem_escrita_del; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY leitor_sem_escrita_del ON public.estudo_concreto AS RESTRICTIVE FOR DELETE TO authenticated USING ((project_id IN ( SELECT public.pode_escrever_projeto_ids() AS pode_escrever_projeto_ids)));


--
-- Name: estudo_solo leitor_sem_escrita_del; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY leitor_sem_escrita_del ON public.estudo_solo AS RESTRICTIVE FOR DELETE TO authenticated USING ((project_id IN ( SELECT public.pode_escrever_projeto_ids() AS pode_escrever_projeto_ids)));


--
-- Name: etapa_obra leitor_sem_escrita_del; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY leitor_sem_escrita_del ON public.etapa_obra AS RESTRICTIVE FOR DELETE TO authenticated USING ((((obra_id IS NULL) AND ( SELECT public.pode_escrever_tenant() AS pode_escrever_tenant)) OR (obra_id IN ( SELECT public.pode_escrever_obra_ids() AS pode_escrever_obra_ids))));


--
-- Name: fe_habilitada leitor_sem_escrita_del; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY leitor_sem_escrita_del ON public.fe_habilitada AS RESTRICTIVE FOR DELETE TO authenticated USING ((((obra_id IS NULL) AND ( SELECT public.pode_escrever_tenant() AS pode_escrever_tenant)) OR (obra_id IN ( SELECT public.pode_escrever_obra_ids() AS pode_escrever_obra_ids))));


--
-- Name: ficha_en_saio leitor_sem_escrita_del; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY leitor_sem_escrita_del ON public.ficha_en_saio AS RESTRICTIVE FOR DELETE TO authenticated USING ((((obra_id IS NULL) AND ( SELECT public.pode_escrever_tenant() AS pode_escrever_tenant)) OR (obra_id IN ( SELECT public.pode_escrever_obra_ids() AS pode_escrever_obra_ids))));


--
-- Name: ficha_equipamento leitor_sem_escrita_del; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY leitor_sem_escrita_del ON public.ficha_equipamento AS RESTRICTIVE FOR DELETE TO authenticated USING (( SELECT public.pode_escrever_tenant() AS pode_escrever_tenant));


--
-- Name: fornecedor leitor_sem_escrita_del; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY leitor_sem_escrita_del ON public.fornecedor AS RESTRICTIVE FOR DELETE TO authenticated USING (( SELECT public.pode_escrever_tenant() AS pode_escrever_tenant));


--
-- Name: foto_original_purga leitor_sem_escrita_del; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY leitor_sem_escrita_del ON public.foto_original_purga AS RESTRICTIVE FOR DELETE TO authenticated USING (false);


--
-- Name: fresagem_registro leitor_sem_escrita_del; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY leitor_sem_escrita_del ON public.fresagem_registro AS RESTRICTIVE FOR DELETE TO authenticated USING ((((obra_id IS NULL) AND ( SELECT public.pode_escrever_tenant() AS pode_escrever_tenant)) OR (obra_id IN ( SELECT public.pode_escrever_obra_ids() AS pode_escrever_obra_ids))));


--
-- Name: gate_regra leitor_sem_escrita_del; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY leitor_sem_escrita_del ON public.gate_regra AS RESTRICTIVE FOR DELETE TO authenticated USING ((((obra_id IS NULL) AND ( SELECT public.pode_escrever_tenant() AS pode_escrever_tenant)) OR (obra_id IN ( SELECT public.pode_escrever_obra_ids() AS pode_escrever_obra_ids))));


--
-- Name: jazida leitor_sem_escrita_del; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY leitor_sem_escrita_del ON public.jazida AS RESTRICTIVE FOR DELETE TO authenticated USING (( SELECT public.pode_escrever_tenant() AS pode_escrever_tenant));


--
-- Name: jazida_analise leitor_sem_escrita_del; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY leitor_sem_escrita_del ON public.jazida_analise AS RESTRICTIVE FOR DELETE TO authenticated USING (( SELECT public.pode_escrever_tenant() AS pode_escrever_tenant));


--
-- Name: jazida_etapa leitor_sem_escrita_del; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY leitor_sem_escrita_del ON public.jazida_etapa AS RESTRICTIVE FOR DELETE TO authenticated USING (( SELECT public.pode_escrever_tenant() AS pode_escrever_tenant));


--
-- Name: jazida_evidencia leitor_sem_escrita_del; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY leitor_sem_escrita_del ON public.jazida_evidencia AS RESTRICTIVE FOR DELETE TO authenticated USING (( SELECT public.pode_escrever_tenant() AS pode_escrever_tenant));


--
-- Name: jazida_malha leitor_sem_escrita_del; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY leitor_sem_escrita_del ON public.jazida_malha AS RESTRICTIVE FOR DELETE TO authenticated USING (( SELECT public.pode_escrever_tenant() AS pode_escrever_tenant));


--
-- Name: jazida_nc leitor_sem_escrita_del; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY leitor_sem_escrita_del ON public.jazida_nc AS RESTRICTIVE FOR DELETE TO authenticated USING (( SELECT public.pode_escrever_tenant() AS pode_escrever_tenant));


--
-- Name: laboratorio leitor_sem_escrita_del; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY leitor_sem_escrita_del ON public.laboratorio AS RESTRICTIVE FOR DELETE TO authenticated USING (( SELECT public.pode_escrever_tenant() AS pode_escrever_tenant));


--
-- Name: laboratorio_tipo_ensaio leitor_sem_escrita_del; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY leitor_sem_escrita_del ON public.laboratorio_tipo_ensaio AS RESTRICTIVE FOR DELETE TO authenticated USING (( SELECT public.pode_escrever_tenant() AS pode_escrever_tenant));


--
-- Name: levantamento_rap leitor_sem_escrita_del; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY leitor_sem_escrita_del ON public.levantamento_rap AS RESTRICTIVE FOR DELETE TO authenticated USING ((((obra_id IS NULL) AND ( SELECT public.pode_escrever_tenant() AS pode_escrever_tenant)) OR (obra_id IN ( SELECT public.pode_escrever_obra_ids() AS pode_escrever_obra_ids))));


--
-- Name: ligante leitor_sem_escrita_del; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY leitor_sem_escrita_del ON public.ligante AS RESTRICTIVE FOR DELETE TO authenticated USING (( SELECT public.pode_escrever_tenant() AS pode_escrever_tenant));


--
-- Name: ligante_ajuste_estoque leitor_sem_escrita_del; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY leitor_sem_escrita_del ON public.ligante_ajuste_estoque AS RESTRICTIVE FOR DELETE TO authenticated USING ((((obra_id IS NULL) AND ( SELECT public.pode_escrever_tenant() AS pode_escrever_tenant)) OR (obra_id IN ( SELECT public.pode_escrever_obra_ids() AS pode_escrever_obra_ids))));


--
-- Name: limite_aceite leitor_sem_escrita_del; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY leitor_sem_escrita_del ON public.limite_aceite AS RESTRICTIVE FOR DELETE TO authenticated USING ((((obra_id IS NULL) AND ( SELECT public.pode_escrever_tenant() AS pode_escrever_tenant)) OR (obra_id IN ( SELECT public.pode_escrever_obra_ids() AS pode_escrever_obra_ids))));


--
-- Name: limite_campo_regra leitor_sem_escrita_del; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY leitor_sem_escrita_del ON public.limite_campo_regra AS RESTRICTIVE FOR DELETE TO authenticated USING (false);


--
-- Name: local_entrega leitor_sem_escrita_del; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY leitor_sem_escrita_del ON public.local_entrega AS RESTRICTIVE FOR DELETE TO authenticated USING ((((obra_id IS NULL) AND ( SELECT public.pode_escrever_tenant() AS pode_escrever_tenant)) OR (obra_id IN ( SELECT public.pode_escrever_obra_ids() AS pode_escrever_obra_ids))));


--
-- Name: lote_concessao leitor_sem_escrita_del; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY leitor_sem_escrita_del ON public.lote_concessao AS RESTRICTIVE FOR DELETE TO authenticated USING ((projeto_id IN ( SELECT public.pode_escrever_projeto_ids() AS pode_escrever_projeto_ids)));


--
-- Name: lote_faixa leitor_sem_escrita_del; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY leitor_sem_escrita_del ON public.lote_faixa AS RESTRICTIVE FOR DELETE TO authenticated USING ((projeto_id IN ( SELECT public.pode_escrever_projeto_ids() AS pode_escrever_projeto_ids)));


--
-- Name: lote_usinagem leitor_sem_escrita_del; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY leitor_sem_escrita_del ON public.lote_usinagem AS RESTRICTIVE FOR DELETE TO authenticated USING ((((obra_id IS NULL) AND ( SELECT public.pode_escrever_tenant() AS pode_escrever_tenant)) OR (obra_id IN ( SELECT public.pode_escrever_obra_ids() AS pode_escrever_obra_ids))));


--
-- Name: malha_cota leitor_sem_escrita_del; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY leitor_sem_escrita_del ON public.malha_cota AS RESTRICTIVE FOR DELETE TO authenticated USING ((projeto_id IN ( SELECT public.pode_escrever_projeto_ids() AS pode_escrever_projeto_ids)));


--
-- Name: malha_marco leitor_sem_escrita_del; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY leitor_sem_escrita_del ON public.malha_marco AS RESTRICTIVE FOR DELETE TO authenticated USING ((projeto_id IN ( SELECT public.pode_escrever_projeto_ids() AS pode_escrever_projeto_ids)));


--
-- Name: material_petreo_padrao leitor_sem_escrita_del; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY leitor_sem_escrita_del ON public.material_petreo_padrao AS RESTRICTIVE FOR DELETE TO authenticated USING (( SELECT public.pode_escrever_tenant() AS pode_escrever_tenant));


--
-- Name: nota_fiscal leitor_sem_escrita_del; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY leitor_sem_escrita_del ON public.nota_fiscal AS RESTRICTIVE FOR DELETE TO authenticated USING ((((obra_id IS NULL) AND ( SELECT public.pode_escrever_tenant() AS pode_escrever_tenant)) OR (obra_id IN ( SELECT public.pode_escrever_obra_ids() AS pode_escrever_obra_ids))));


--
-- Name: obra leitor_sem_escrita_del; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY leitor_sem_escrita_del ON public.obra AS RESTRICTIVE FOR DELETE TO authenticated USING ((projeto_id IN ( SELECT public.pode_escrever_projeto_ids() AS pode_escrever_projeto_ids)));


--
-- Name: obra_empreiteira leitor_sem_escrita_del; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY leitor_sem_escrita_del ON public.obra_empreiteira AS RESTRICTIVE FOR DELETE TO authenticated USING ((((obra_id IS NULL) AND ( SELECT public.pode_escrever_tenant() AS pode_escrever_tenant)) OR (obra_id IN ( SELECT public.pode_escrever_obra_ids() AS pode_escrever_obra_ids))));


--
-- Name: obra_faixa leitor_sem_escrita_del; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY leitor_sem_escrita_del ON public.obra_faixa AS RESTRICTIVE FOR DELETE TO authenticated USING ((((obra_id IS NULL) AND ( SELECT public.pode_escrever_tenant() AS pode_escrever_tenant)) OR (obra_id IN ( SELECT public.pode_escrever_obra_ids() AS pode_escrever_obra_ids))));


--
-- Name: obra_laboratorio leitor_sem_escrita_del; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY leitor_sem_escrita_del ON public.obra_laboratorio AS RESTRICTIVE FOR DELETE TO authenticated USING ((((obra_id IS NULL) AND ( SELECT public.pode_escrever_tenant() AS pode_escrever_tenant)) OR (obra_id IN ( SELECT public.pode_escrever_obra_ids() AS pode_escrever_obra_ids))));


--
-- Name: pavimento_camada leitor_sem_escrita_del; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY leitor_sem_escrita_del ON public.pavimento_camada AS RESTRICTIVE FOR DELETE TO authenticated USING ((((obra_id IS NULL) AND ( SELECT public.pode_escrever_tenant() AS pode_escrever_tenant)) OR (obra_id IN ( SELECT public.pode_escrever_obra_ids() AS pode_escrever_obra_ids))));


--
-- Name: pavimento_camada_tipo leitor_sem_escrita_del; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY leitor_sem_escrita_del ON public.pavimento_camada_tipo AS RESTRICTIVE FOR DELETE TO authenticated USING (( SELECT public.pode_escrever_tenant() AS pode_escrever_tenant));


--
-- Name: pavimento_dimensionamento leitor_sem_escrita_del; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY leitor_sem_escrita_del ON public.pavimento_dimensionamento AS RESTRICTIVE FOR DELETE TO authenticated USING ((((obra_id IS NULL) AND ( SELECT public.pode_escrever_tenant() AS pode_escrever_tenant)) OR (obra_id IN ( SELECT public.pode_escrever_obra_ids() AS pode_escrever_obra_ids))));


--
-- Name: periodo_medicao leitor_sem_escrita_del; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY leitor_sem_escrita_del ON public.periodo_medicao AS RESTRICTIVE FOR DELETE TO authenticated USING ((((obra_id IS NULL) AND ( SELECT public.pode_escrever_tenant() AS pode_escrever_tenant)) OR (obra_id IN ( SELECT public.pode_escrever_obra_ids() AS pode_escrever_obra_ids))));


--
-- Name: plano_controle_tecnologico leitor_sem_escrita_del; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY leitor_sem_escrita_del ON public.plano_controle_tecnologico AS RESTRICTIVE FOR DELETE TO authenticated USING ((((obra_id IS NULL) AND ( SELECT public.pode_escrever_tenant() AS pode_escrever_tenant)) OR (obra_id IN ( SELECT public.pode_escrever_obra_ids() AS pode_escrever_obra_ids))));


--
-- Name: plano_qualidade_meta leitor_sem_escrita_del; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY leitor_sem_escrita_del ON public.plano_qualidade_meta AS RESTRICTIVE FOR DELETE TO authenticated USING ((((obra_id IS NULL) AND ( SELECT public.pode_escrever_tenant() AS pode_escrever_tenant)) OR (obra_id IN ( SELECT public.pode_escrever_obra_ids() AS pode_escrever_obra_ids))));


--
-- Name: platform_assuncao leitor_sem_escrita_del; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY leitor_sem_escrita_del ON public.platform_assuncao AS RESTRICTIVE FOR DELETE TO authenticated USING (false);


--
-- Name: ponto_coleta leitor_sem_escrita_del; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY leitor_sem_escrita_del ON public.ponto_coleta AS RESTRICTIVE FOR DELETE TO authenticated USING (( SELECT public.pode_escrever_tenant() AS pode_escrever_tenant));


--
-- Name: ponto_coleta_camada leitor_sem_escrita_del; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY leitor_sem_escrita_del ON public.ponto_coleta_camada AS RESTRICTIVE FOR DELETE TO authenticated USING (( SELECT public.pode_escrever_tenant() AS pode_escrever_tenant));


--
-- Name: ponto_coleta_foto leitor_sem_escrita_del; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY leitor_sem_escrita_del ON public.ponto_coleta_foto AS RESTRICTIVE FOR DELETE TO authenticated USING (( SELECT public.pode_escrever_tenant() AS pode_escrever_tenant));


--
-- Name: producao_etapa leitor_sem_escrita_del; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY leitor_sem_escrita_del ON public.producao_etapa AS RESTRICTIVE FOR DELETE TO authenticated USING ((((obra_id IS NULL) AND ( SELECT public.pode_escrever_tenant() AS pode_escrever_tenant)) OR (obra_id IN ( SELECT public.pode_escrever_obra_ids() AS pode_escrever_obra_ids))));


--
-- Name: projeto leitor_sem_escrita_del; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY leitor_sem_escrita_del ON public.projeto AS RESTRICTIVE FOR DELETE TO authenticated USING (( SELECT public.pode_escrever_tenant() AS pode_escrever_tenant));


--
-- Name: projeto_dosagem leitor_sem_escrita_del; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY leitor_sem_escrita_del ON public.projeto_dosagem AS RESTRICTIVE FOR DELETE TO authenticated USING ((project_id IN ( SELECT public.pode_escrever_projeto_ids() AS pode_escrever_projeto_ids)));


--
-- Name: projeto_dosagem_componente leitor_sem_escrita_del; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY leitor_sem_escrita_del ON public.projeto_dosagem_componente AS RESTRICTIVE FOR DELETE TO authenticated USING (( SELECT public.pode_escrever_tenant() AS pode_escrever_tenant));


--
-- Name: projeto_dosagem_curva leitor_sem_escrita_del; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY leitor_sem_escrita_del ON public.projeto_dosagem_curva AS RESTRICTIVE FOR DELETE TO authenticated USING (( SELECT public.pode_escrever_tenant() AS pode_escrever_tenant));


--
-- Name: projeto_membership leitor_sem_escrita_del; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY leitor_sem_escrita_del ON public.projeto_membership AS RESTRICTIVE FOR DELETE TO authenticated USING ((projeto_id IN ( SELECT public.pode_escrever_projeto_ids() AS pode_escrever_projeto_ids)));


--
-- Name: rap_ajuste_estoque leitor_sem_escrita_del; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY leitor_sem_escrita_del ON public.rap_ajuste_estoque AS RESTRICTIVE FOR DELETE TO authenticated USING ((((obra_id IS NULL) AND ( SELECT public.pode_escrever_tenant() AS pode_escrever_tenant)) OR (obra_id IN ( SELECT public.pode_escrever_obra_ids() AS pode_escrever_obra_ids))));


--
-- Name: recalculo_job leitor_sem_escrita_del; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY leitor_sem_escrita_del ON public.recalculo_job AS RESTRICTIVE FOR DELETE TO authenticated USING ((((obra_id IS NULL) AND ( SELECT public.pode_escrever_tenant() AS pode_escrever_tenant)) OR (obra_id IN ( SELECT public.pode_escrever_obra_ids() AS pode_escrever_obra_ids))));


--
-- Name: rota_transporte leitor_sem_escrita_del; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY leitor_sem_escrita_del ON public.rota_transporte AS RESTRICTIVE FOR DELETE TO authenticated USING ((((obra_id IS NULL) AND ( SELECT public.pode_escrever_tenant() AS pode_escrever_tenant)) OR (obra_id IN ( SELECT public.pode_escrever_obra_ids() AS pode_escrever_obra_ids))));


--
-- Name: saida_carga leitor_sem_escrita_del; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY leitor_sem_escrita_del ON public.saida_carga AS RESTRICTIVE FOR DELETE TO authenticated USING (false);


--
-- Name: saida_carga_motorista leitor_sem_escrita_del; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY leitor_sem_escrita_del ON public.saida_carga_motorista AS RESTRICTIVE FOR DELETE TO authenticated USING (false);


--
-- Name: segmento leitor_sem_escrita_del; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY leitor_sem_escrita_del ON public.segmento AS RESTRICTIVE FOR DELETE TO authenticated USING ((((obra_id IS NULL) AND ( SELECT public.pode_escrever_tenant() AS pode_escrever_tenant)) OR (obra_id IN ( SELECT public.pode_escrever_obra_ids() AS pode_escrever_obra_ids))));


--
-- Name: sondagem leitor_sem_escrita_del; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY leitor_sem_escrita_del ON public.sondagem AS RESTRICTIVE FOR DELETE TO authenticated USING ((projeto_id IN ( SELECT public.pode_escrever_projeto_ids() AS pode_escrever_projeto_ids)));


--
-- Name: sondagem_anexo leitor_sem_escrita_del; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY leitor_sem_escrita_del ON public.sondagem_anexo AS RESTRICTIVE FOR DELETE TO authenticated USING ((projeto_id IN ( SELECT public.pode_escrever_projeto_ids() AS pode_escrever_projeto_ids)));


--
-- Name: sondagem_camada leitor_sem_escrita_del; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY leitor_sem_escrita_del ON public.sondagem_camada AS RESTRICTIVE FOR DELETE TO authenticated USING ((projeto_id IN ( SELECT public.pode_escrever_projeto_ids() AS pode_escrever_projeto_ids)));


--
-- Name: sondagem_dcp leitor_sem_escrita_del; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY leitor_sem_escrita_del ON public.sondagem_dcp AS RESTRICTIVE FOR DELETE TO authenticated USING ((projeto_id IN ( SELECT public.pode_escrever_projeto_ids() AS pode_escrever_projeto_ids)));


--
-- Name: sondagem_lavagem leitor_sem_escrita_del; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY leitor_sem_escrita_del ON public.sondagem_lavagem AS RESTRICTIVE FOR DELETE TO authenticated USING ((projeto_id IN ( SELECT public.pode_escrever_projeto_ids() AS pode_escrever_projeto_ids)));


--
-- Name: sondagem_manobra leitor_sem_escrita_del; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY leitor_sem_escrita_del ON public.sondagem_manobra AS RESTRICTIVE FOR DELETE TO authenticated USING ((projeto_id IN ( SELECT public.pode_escrever_projeto_ids() AS pode_escrever_projeto_ids)));


--
-- Name: sondagem_na leitor_sem_escrita_del; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY leitor_sem_escrita_del ON public.sondagem_na AS RESTRICTIVE FOR DELETE TO authenticated USING ((projeto_id IN ( SELECT public.pode_escrever_projeto_ids() AS pode_escrever_projeto_ids)));


--
-- Name: sondagem_spt leitor_sem_escrita_del; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY leitor_sem_escrita_del ON public.sondagem_spt AS RESTRICTIVE FOR DELETE TO authenticated USING ((projeto_id IN ( SELECT public.pode_escrever_projeto_ids() AS pode_escrever_projeto_ids)));


--
-- Name: sondagem_unidade leitor_sem_escrita_del; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY leitor_sem_escrita_del ON public.sondagem_unidade AS RESTRICTIVE FOR DELETE TO authenticated USING ((projeto_id IN ( SELECT public.pode_escrever_projeto_ids() AS pode_escrever_projeto_ids)));


--
-- Name: sp_credencial leitor_sem_escrita_del; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY leitor_sem_escrita_del ON public.sp_credencial AS RESTRICTIVE FOR DELETE TO authenticated USING (false);


--
-- Name: spot_check_acesso leitor_sem_escrita_del; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY leitor_sem_escrita_del ON public.spot_check_acesso AS RESTRICTIVE FOR DELETE TO authenticated USING ((((obra_id IS NULL) AND ( SELECT public.pode_escrever_tenant() AS pode_escrever_tenant)) OR (obra_id IN ( SELECT public.pode_escrever_obra_ids() AS pode_escrever_obra_ids))));


--
-- Name: tanque_ligante leitor_sem_escrita_del; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY leitor_sem_escrita_del ON public.tanque_ligante AS RESTRICTIVE FOR DELETE TO authenticated USING ((((obra_id IS NULL) AND ( SELECT public.pode_escrever_tenant() AS pode_escrever_tenant)) OR (obra_id IN ( SELECT public.pode_escrever_obra_ids() AS pode_escrever_obra_ids))));


--
-- Name: tarefa leitor_sem_escrita_del; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY leitor_sem_escrita_del ON public.tarefa AS RESTRICTIVE FOR DELETE TO authenticated USING ((((obra_id IS NULL) AND ( SELECT public.pode_escrever_tenant() AS pode_escrever_tenant)) OR (obra_id IN ( SELECT public.pode_escrever_obra_ids() AS pode_escrever_obra_ids))));


--
-- Name: tarefa_atribuicao leitor_sem_escrita_del; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY leitor_sem_escrita_del ON public.tarefa_atribuicao AS RESTRICTIVE FOR DELETE TO authenticated USING (( SELECT public.pode_escrever_tenant() AS pode_escrever_tenant));


--
-- Name: tarefa_comentario leitor_sem_escrita_del; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY leitor_sem_escrita_del ON public.tarefa_comentario AS RESTRICTIVE FOR DELETE TO authenticated USING (( SELECT public.pode_escrever_tenant() AS pode_escrever_tenant));


--
-- Name: tarefa_ficha leitor_sem_escrita_del; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY leitor_sem_escrita_del ON public.tarefa_ficha AS RESTRICTIVE FOR DELETE TO authenticated USING (((public.fn_tarefa_obra(tarefa_id) IN ( SELECT public.pode_escrever_obra_ids() AS pode_escrever_obra_ids)) AND (EXISTS ( SELECT 1
   FROM public.ficha_en_saio f
  WHERE ((f.id = tarefa_ficha.ficha_id) AND (f.obra_id IN ( SELECT public.pode_escrever_obra_ids() AS pode_escrever_obra_ids)))))));


--
-- Name: tarefa_nc leitor_sem_escrita_del; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY leitor_sem_escrita_del ON public.tarefa_nc AS RESTRICTIVE FOR DELETE TO authenticated USING ((((obra_id IS NULL) AND ( SELECT public.pode_escrever_tenant() AS pode_escrever_tenant)) OR (obra_id IN ( SELECT public.pode_escrever_obra_ids() AS pode_escrever_obra_ids))));


--
-- Name: tarefa_subtarefa leitor_sem_escrita_del; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY leitor_sem_escrita_del ON public.tarefa_subtarefa AS RESTRICTIVE FOR DELETE TO authenticated USING (( SELECT public.pode_escrever_tenant() AS pode_escrever_tenant));


--
-- Name: tenant leitor_sem_escrita_del; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY leitor_sem_escrita_del ON public.tenant AS RESTRICTIVE FOR DELETE TO authenticated USING (( SELECT public.pode_escrever_tenant() AS pode_escrever_tenant));


--
-- Name: tenant_politica_privacidade leitor_sem_escrita_del; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY leitor_sem_escrita_del ON public.tenant_politica_privacidade AS RESTRICTIVE FOR DELETE TO authenticated USING (false);


--
-- Name: tipo_obra_cliente leitor_sem_escrita_del; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY leitor_sem_escrita_del ON public.tipo_obra_cliente AS RESTRICTIVE FOR DELETE TO authenticated USING (( SELECT public.pode_escrever_tenant() AS pode_escrever_tenant));


--
-- Name: transferencia_rap leitor_sem_escrita_del; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY leitor_sem_escrita_del ON public.transferencia_rap AS RESTRICTIVE FOR DELETE TO authenticated USING ((((obra_id IS NULL) AND ( SELECT public.pode_escrever_tenant() AS pode_escrever_tenant)) OR (obra_id IN ( SELECT public.pode_escrever_obra_ids() AS pode_escrever_obra_ids))));


--
-- Name: trecho leitor_sem_escrita_del; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY leitor_sem_escrita_del ON public.trecho AS RESTRICTIVE FOR DELETE TO authenticated USING ((((obra_id IS NULL) AND ( SELECT public.pode_escrever_tenant() AS pode_escrever_tenant)) OR (obra_id IN ( SELECT public.pode_escrever_obra_ids() AS pode_escrever_obra_ids))));


--
-- Name: trecho_homogeneo leitor_sem_escrita_del; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY leitor_sem_escrita_del ON public.trecho_homogeneo AS RESTRICTIVE FOR DELETE TO authenticated USING (false);


--
-- Name: trecho_homogeneo_faixa leitor_sem_escrita_del; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY leitor_sem_escrita_del ON public.trecho_homogeneo_faixa AS RESTRICTIVE FOR DELETE TO authenticated USING (false);


--
-- Name: usina leitor_sem_escrita_del; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY leitor_sem_escrita_del ON public.usina AS RESTRICTIVE FOR DELETE TO authenticated USING (( SELECT public.pode_escrever_tenant() AS pode_escrever_tenant));


--
-- Name: usina_obra leitor_sem_escrita_del; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY leitor_sem_escrita_del ON public.usina_obra AS RESTRICTIVE FOR DELETE TO authenticated USING ((obra_id IN ( SELECT public.pode_escrever_obra_ids() AS pode_escrever_obra_ids)));


--
-- Name: aceite_termos leitor_sem_escrita_ins; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY leitor_sem_escrita_ins ON public.aceite_termos AS RESTRICTIVE FOR INSERT TO authenticated WITH CHECK (false);


--
-- Name: amostra leitor_sem_escrita_ins; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY leitor_sem_escrita_ins ON public.amostra AS RESTRICTIVE FOR INSERT TO authenticated WITH CHECK (( SELECT public.pode_escrever_tenant() AS pode_escrever_tenant));


--
-- Name: anexo leitor_sem_escrita_ins; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY leitor_sem_escrita_ins ON public.anexo AS RESTRICTIVE FOR INSERT TO authenticated WITH CHECK ((((obra_id IS NULL) AND ( SELECT public.pode_escrever_tenant() AS pode_escrever_tenant)) OR (obra_id IN ( SELECT public.pode_escrever_obra_ids() AS pode_escrever_obra_ids))));


--
-- Name: aplicacao_cbuq leitor_sem_escrita_ins; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY leitor_sem_escrita_ins ON public.aplicacao_cbuq AS RESTRICTIVE FOR INSERT TO authenticated WITH CHECK ((((obra_id IS NULL) AND ( SELECT public.pode_escrever_tenant() AS pode_escrever_tenant)) OR (obra_id IN ( SELECT public.pode_escrever_obra_ids() AS pode_escrever_obra_ids))));


--
-- Name: caminhao leitor_sem_escrita_ins; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY leitor_sem_escrita_ins ON public.caminhao AS RESTRICTIVE FOR INSERT TO authenticated WITH CHECK (( SELECT public.pode_cadastrar_caminhao() AS pode_cadastrar_caminhao));


--
-- Name: caminhao_foto leitor_sem_escrita_ins; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY leitor_sem_escrita_ins ON public.caminhao_foto AS RESTRICTIVE FOR INSERT TO authenticated WITH CHECK (( SELECT public.pode_cadastrar_caminhao() AS pode_cadastrar_caminhao));


--
-- Name: caminhao_motorista leitor_sem_escrita_ins; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY leitor_sem_escrita_ins ON public.caminhao_motorista AS RESTRICTIVE FOR INSERT TO authenticated WITH CHECK (false);


--
-- Name: corpo_prova leitor_sem_escrita_ins; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY leitor_sem_escrita_ins ON public.corpo_prova AS RESTRICTIVE FOR INSERT TO authenticated WITH CHECK ((EXISTS ( SELECT 1
   FROM public.ensaio_campo ec
  WHERE ((ec.id = corpo_prova.ensaio_campo_id) AND (ec.obra_id IN ( SELECT public.pode_escrever_obra_ids() AS pode_escrever_obra_ids))))));


--
-- Name: descarga_carga leitor_sem_escrita_ins; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY leitor_sem_escrita_ins ON public.descarga_carga AS RESTRICTIVE FOR INSERT TO authenticated WITH CHECK (false);


--
-- Name: empreiteira leitor_sem_escrita_ins; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY leitor_sem_escrita_ins ON public.empreiteira AS RESTRICTIVE FOR INSERT TO authenticated WITH CHECK (( SELECT public.pode_escrever_tenant() AS pode_escrever_tenant));


--
-- Name: ensaio leitor_sem_escrita_ins; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY leitor_sem_escrita_ins ON public.ensaio AS RESTRICTIVE FOR INSERT TO authenticated WITH CHECK ((((obra_id IS NULL) AND ( SELECT public.pode_escrever_tenant() AS pode_escrever_tenant)) OR (obra_id IN ( SELECT public.pode_escrever_obra_ids() AS pode_escrever_obra_ids))));


--
-- Name: ensaio_campo leitor_sem_escrita_ins; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY leitor_sem_escrita_ins ON public.ensaio_campo AS RESTRICTIVE FOR INSERT TO authenticated WITH CHECK ((((obra_id IS NULL) AND ( SELECT public.pode_escrever_tenant() AS pode_escrever_tenant)) OR (obra_id IN ( SELECT public.pode_escrever_obra_ids() AS pode_escrever_obra_ids))));


--
-- Name: ensaio_equipamento leitor_sem_escrita_ins; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY leitor_sem_escrita_ins ON public.ensaio_equipamento AS RESTRICTIVE FOR INSERT TO authenticated WITH CHECK (( SELECT public.pode_escrever_tenant() AS pode_escrever_tenant));


--
-- Name: equipamento leitor_sem_escrita_ins; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY leitor_sem_escrita_ins ON public.equipamento AS RESTRICTIVE FOR INSERT TO authenticated WITH CHECK (( SELECT public.pode_escrever_tenant() AS pode_escrever_tenant));


--
-- Name: equipamento_tipo_ensaio leitor_sem_escrita_ins; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY leitor_sem_escrita_ins ON public.equipamento_tipo_ensaio AS RESTRICTIVE FOR INSERT TO authenticated WITH CHECK (( SELECT public.pode_escrever_tenant() AS pode_escrever_tenant));


--
-- Name: estoque_pilha leitor_sem_escrita_ins; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY leitor_sem_escrita_ins ON public.estoque_pilha AS RESTRICTIVE FOR INSERT TO authenticated WITH CHECK ((((obra_id IS NULL) AND ( SELECT public.pode_escrever_tenant() AS pode_escrever_tenant)) OR (obra_id IN ( SELECT public.pode_escrever_obra_ids() AS pode_escrever_obra_ids))));


--
-- Name: estudo_concreto leitor_sem_escrita_ins; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY leitor_sem_escrita_ins ON public.estudo_concreto AS RESTRICTIVE FOR INSERT TO authenticated WITH CHECK ((project_id IN ( SELECT public.pode_escrever_projeto_ids() AS pode_escrever_projeto_ids)));


--
-- Name: estudo_solo leitor_sem_escrita_ins; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY leitor_sem_escrita_ins ON public.estudo_solo AS RESTRICTIVE FOR INSERT TO authenticated WITH CHECK ((project_id IN ( SELECT public.pode_escrever_projeto_ids() AS pode_escrever_projeto_ids)));


--
-- Name: etapa_obra leitor_sem_escrita_ins; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY leitor_sem_escrita_ins ON public.etapa_obra AS RESTRICTIVE FOR INSERT TO authenticated WITH CHECK ((((obra_id IS NULL) AND ( SELECT public.pode_escrever_tenant() AS pode_escrever_tenant)) OR (obra_id IN ( SELECT public.pode_escrever_obra_ids() AS pode_escrever_obra_ids))));


--
-- Name: fe_habilitada leitor_sem_escrita_ins; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY leitor_sem_escrita_ins ON public.fe_habilitada AS RESTRICTIVE FOR INSERT TO authenticated WITH CHECK ((((obra_id IS NULL) AND ( SELECT public.pode_escrever_tenant() AS pode_escrever_tenant)) OR (obra_id IN ( SELECT public.pode_escrever_obra_ids() AS pode_escrever_obra_ids))));


--
-- Name: ficha_en_saio leitor_sem_escrita_ins; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY leitor_sem_escrita_ins ON public.ficha_en_saio AS RESTRICTIVE FOR INSERT TO authenticated WITH CHECK ((((obra_id IS NULL) AND ( SELECT public.pode_escrever_tenant() AS pode_escrever_tenant)) OR (obra_id IN ( SELECT public.pode_escrever_obra_ids() AS pode_escrever_obra_ids))));


--
-- Name: ficha_equipamento leitor_sem_escrita_ins; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY leitor_sem_escrita_ins ON public.ficha_equipamento AS RESTRICTIVE FOR INSERT TO authenticated WITH CHECK (( SELECT public.pode_escrever_tenant() AS pode_escrever_tenant));


--
-- Name: fornecedor leitor_sem_escrita_ins; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY leitor_sem_escrita_ins ON public.fornecedor AS RESTRICTIVE FOR INSERT TO authenticated WITH CHECK (( SELECT public.pode_escrever_tenant() AS pode_escrever_tenant));


--
-- Name: foto_original_purga leitor_sem_escrita_ins; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY leitor_sem_escrita_ins ON public.foto_original_purga AS RESTRICTIVE FOR INSERT TO authenticated WITH CHECK (false);


--
-- Name: fresagem_registro leitor_sem_escrita_ins; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY leitor_sem_escrita_ins ON public.fresagem_registro AS RESTRICTIVE FOR INSERT TO authenticated WITH CHECK ((((obra_id IS NULL) AND ( SELECT public.pode_escrever_tenant() AS pode_escrever_tenant)) OR (obra_id IN ( SELECT public.pode_escrever_obra_ids() AS pode_escrever_obra_ids))));


--
-- Name: gate_regra leitor_sem_escrita_ins; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY leitor_sem_escrita_ins ON public.gate_regra AS RESTRICTIVE FOR INSERT TO authenticated WITH CHECK ((((obra_id IS NULL) AND ( SELECT public.pode_escrever_tenant() AS pode_escrever_tenant)) OR (obra_id IN ( SELECT public.pode_escrever_obra_ids() AS pode_escrever_obra_ids))));


--
-- Name: jazida leitor_sem_escrita_ins; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY leitor_sem_escrita_ins ON public.jazida AS RESTRICTIVE FOR INSERT TO authenticated WITH CHECK (( SELECT public.pode_escrever_tenant() AS pode_escrever_tenant));


--
-- Name: jazida_analise leitor_sem_escrita_ins; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY leitor_sem_escrita_ins ON public.jazida_analise AS RESTRICTIVE FOR INSERT TO authenticated WITH CHECK (( SELECT public.pode_escrever_tenant() AS pode_escrever_tenant));


--
-- Name: jazida_etapa leitor_sem_escrita_ins; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY leitor_sem_escrita_ins ON public.jazida_etapa AS RESTRICTIVE FOR INSERT TO authenticated WITH CHECK (( SELECT public.pode_escrever_tenant() AS pode_escrever_tenant));


--
-- Name: jazida_evidencia leitor_sem_escrita_ins; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY leitor_sem_escrita_ins ON public.jazida_evidencia AS RESTRICTIVE FOR INSERT TO authenticated WITH CHECK (( SELECT public.pode_escrever_tenant() AS pode_escrever_tenant));


--
-- Name: jazida_malha leitor_sem_escrita_ins; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY leitor_sem_escrita_ins ON public.jazida_malha AS RESTRICTIVE FOR INSERT TO authenticated WITH CHECK (( SELECT public.pode_escrever_tenant() AS pode_escrever_tenant));


--
-- Name: jazida_nc leitor_sem_escrita_ins; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY leitor_sem_escrita_ins ON public.jazida_nc AS RESTRICTIVE FOR INSERT TO authenticated WITH CHECK (( SELECT public.pode_escrever_tenant() AS pode_escrever_tenant));


--
-- Name: laboratorio leitor_sem_escrita_ins; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY leitor_sem_escrita_ins ON public.laboratorio AS RESTRICTIVE FOR INSERT TO authenticated WITH CHECK (( SELECT public.pode_escrever_tenant() AS pode_escrever_tenant));


--
-- Name: laboratorio_tipo_ensaio leitor_sem_escrita_ins; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY leitor_sem_escrita_ins ON public.laboratorio_tipo_ensaio AS RESTRICTIVE FOR INSERT TO authenticated WITH CHECK (( SELECT public.pode_escrever_tenant() AS pode_escrever_tenant));


--
-- Name: levantamento_rap leitor_sem_escrita_ins; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY leitor_sem_escrita_ins ON public.levantamento_rap AS RESTRICTIVE FOR INSERT TO authenticated WITH CHECK ((((obra_id IS NULL) AND ( SELECT public.pode_escrever_tenant() AS pode_escrever_tenant)) OR (obra_id IN ( SELECT public.pode_escrever_obra_ids() AS pode_escrever_obra_ids))));


--
-- Name: ligante leitor_sem_escrita_ins; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY leitor_sem_escrita_ins ON public.ligante AS RESTRICTIVE FOR INSERT TO authenticated WITH CHECK (( SELECT public.pode_escrever_tenant() AS pode_escrever_tenant));


--
-- Name: ligante_ajuste_estoque leitor_sem_escrita_ins; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY leitor_sem_escrita_ins ON public.ligante_ajuste_estoque AS RESTRICTIVE FOR INSERT TO authenticated WITH CHECK ((((obra_id IS NULL) AND ( SELECT public.pode_escrever_tenant() AS pode_escrever_tenant)) OR (obra_id IN ( SELECT public.pode_escrever_obra_ids() AS pode_escrever_obra_ids))));


--
-- Name: limite_aceite leitor_sem_escrita_ins; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY leitor_sem_escrita_ins ON public.limite_aceite AS RESTRICTIVE FOR INSERT TO authenticated WITH CHECK ((((obra_id IS NULL) AND ( SELECT public.pode_escrever_tenant() AS pode_escrever_tenant)) OR (obra_id IN ( SELECT public.pode_escrever_obra_ids() AS pode_escrever_obra_ids))));


--
-- Name: limite_campo_regra leitor_sem_escrita_ins; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY leitor_sem_escrita_ins ON public.limite_campo_regra AS RESTRICTIVE FOR INSERT TO authenticated WITH CHECK (false);


--
-- Name: local_entrega leitor_sem_escrita_ins; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY leitor_sem_escrita_ins ON public.local_entrega AS RESTRICTIVE FOR INSERT TO authenticated WITH CHECK ((((obra_id IS NULL) AND ( SELECT public.pode_escrever_tenant() AS pode_escrever_tenant)) OR (obra_id IN ( SELECT public.pode_escrever_obra_ids() AS pode_escrever_obra_ids))));


--
-- Name: lote_concessao leitor_sem_escrita_ins; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY leitor_sem_escrita_ins ON public.lote_concessao AS RESTRICTIVE FOR INSERT TO authenticated WITH CHECK ((projeto_id IN ( SELECT public.pode_escrever_projeto_ids() AS pode_escrever_projeto_ids)));


--
-- Name: lote_faixa leitor_sem_escrita_ins; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY leitor_sem_escrita_ins ON public.lote_faixa AS RESTRICTIVE FOR INSERT TO authenticated WITH CHECK ((projeto_id IN ( SELECT public.pode_escrever_projeto_ids() AS pode_escrever_projeto_ids)));


--
-- Name: lote_usinagem leitor_sem_escrita_ins; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY leitor_sem_escrita_ins ON public.lote_usinagem AS RESTRICTIVE FOR INSERT TO authenticated WITH CHECK ((((obra_id IS NULL) AND ( SELECT public.pode_escrever_tenant() AS pode_escrever_tenant)) OR (obra_id IN ( SELECT public.pode_escrever_obra_ids() AS pode_escrever_obra_ids))));


--
-- Name: malha_cota leitor_sem_escrita_ins; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY leitor_sem_escrita_ins ON public.malha_cota AS RESTRICTIVE FOR INSERT TO authenticated WITH CHECK ((projeto_id IN ( SELECT public.pode_escrever_projeto_ids() AS pode_escrever_projeto_ids)));


--
-- Name: malha_marco leitor_sem_escrita_ins; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY leitor_sem_escrita_ins ON public.malha_marco AS RESTRICTIVE FOR INSERT TO authenticated WITH CHECK ((projeto_id IN ( SELECT public.pode_escrever_projeto_ids() AS pode_escrever_projeto_ids)));


--
-- Name: material_petreo_padrao leitor_sem_escrita_ins; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY leitor_sem_escrita_ins ON public.material_petreo_padrao AS RESTRICTIVE FOR INSERT TO authenticated WITH CHECK (( SELECT public.pode_escrever_tenant() AS pode_escrever_tenant));


--
-- Name: nota_fiscal leitor_sem_escrita_ins; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY leitor_sem_escrita_ins ON public.nota_fiscal AS RESTRICTIVE FOR INSERT TO authenticated WITH CHECK ((((obra_id IS NULL) AND ( SELECT public.pode_escrever_tenant() AS pode_escrever_tenant)) OR (obra_id IN ( SELECT public.pode_escrever_obra_ids() AS pode_escrever_obra_ids))));


--
-- Name: obra leitor_sem_escrita_ins; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY leitor_sem_escrita_ins ON public.obra AS RESTRICTIVE FOR INSERT TO authenticated WITH CHECK ((projeto_id IN ( SELECT public.pode_escrever_projeto_ids() AS pode_escrever_projeto_ids)));


--
-- Name: obra_empreiteira leitor_sem_escrita_ins; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY leitor_sem_escrita_ins ON public.obra_empreiteira AS RESTRICTIVE FOR INSERT TO authenticated WITH CHECK ((((obra_id IS NULL) AND ( SELECT public.pode_escrever_tenant() AS pode_escrever_tenant)) OR (obra_id IN ( SELECT public.pode_escrever_obra_ids() AS pode_escrever_obra_ids))));


--
-- Name: obra_faixa leitor_sem_escrita_ins; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY leitor_sem_escrita_ins ON public.obra_faixa AS RESTRICTIVE FOR INSERT TO authenticated WITH CHECK ((((obra_id IS NULL) AND ( SELECT public.pode_escrever_tenant() AS pode_escrever_tenant)) OR (obra_id IN ( SELECT public.pode_escrever_obra_ids() AS pode_escrever_obra_ids))));


--
-- Name: obra_laboratorio leitor_sem_escrita_ins; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY leitor_sem_escrita_ins ON public.obra_laboratorio AS RESTRICTIVE FOR INSERT TO authenticated WITH CHECK ((((obra_id IS NULL) AND ( SELECT public.pode_escrever_tenant() AS pode_escrever_tenant)) OR (obra_id IN ( SELECT public.pode_escrever_obra_ids() AS pode_escrever_obra_ids))));


--
-- Name: pavimento_camada leitor_sem_escrita_ins; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY leitor_sem_escrita_ins ON public.pavimento_camada AS RESTRICTIVE FOR INSERT TO authenticated WITH CHECK ((((obra_id IS NULL) AND ( SELECT public.pode_escrever_tenant() AS pode_escrever_tenant)) OR (obra_id IN ( SELECT public.pode_escrever_obra_ids() AS pode_escrever_obra_ids))));


--
-- Name: pavimento_camada_tipo leitor_sem_escrita_ins; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY leitor_sem_escrita_ins ON public.pavimento_camada_tipo AS RESTRICTIVE FOR INSERT TO authenticated WITH CHECK (( SELECT public.pode_escrever_tenant() AS pode_escrever_tenant));


--
-- Name: pavimento_dimensionamento leitor_sem_escrita_ins; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY leitor_sem_escrita_ins ON public.pavimento_dimensionamento AS RESTRICTIVE FOR INSERT TO authenticated WITH CHECK ((((obra_id IS NULL) AND ( SELECT public.pode_escrever_tenant() AS pode_escrever_tenant)) OR (obra_id IN ( SELECT public.pode_escrever_obra_ids() AS pode_escrever_obra_ids))));


--
-- Name: periodo_medicao leitor_sem_escrita_ins; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY leitor_sem_escrita_ins ON public.periodo_medicao AS RESTRICTIVE FOR INSERT TO authenticated WITH CHECK ((((obra_id IS NULL) AND ( SELECT public.pode_escrever_tenant() AS pode_escrever_tenant)) OR (obra_id IN ( SELECT public.pode_escrever_obra_ids() AS pode_escrever_obra_ids))));


--
-- Name: plano_controle_tecnologico leitor_sem_escrita_ins; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY leitor_sem_escrita_ins ON public.plano_controle_tecnologico AS RESTRICTIVE FOR INSERT TO authenticated WITH CHECK ((((obra_id IS NULL) AND ( SELECT public.pode_escrever_tenant() AS pode_escrever_tenant)) OR (obra_id IN ( SELECT public.pode_escrever_obra_ids() AS pode_escrever_obra_ids))));


--
-- Name: plano_qualidade_meta leitor_sem_escrita_ins; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY leitor_sem_escrita_ins ON public.plano_qualidade_meta AS RESTRICTIVE FOR INSERT TO authenticated WITH CHECK ((((obra_id IS NULL) AND ( SELECT public.pode_escrever_tenant() AS pode_escrever_tenant)) OR (obra_id IN ( SELECT public.pode_escrever_obra_ids() AS pode_escrever_obra_ids))));


--
-- Name: platform_assuncao leitor_sem_escrita_ins; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY leitor_sem_escrita_ins ON public.platform_assuncao AS RESTRICTIVE FOR INSERT TO authenticated WITH CHECK (false);


--
-- Name: ponto_coleta leitor_sem_escrita_ins; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY leitor_sem_escrita_ins ON public.ponto_coleta AS RESTRICTIVE FOR INSERT TO authenticated WITH CHECK (( SELECT public.pode_escrever_tenant() AS pode_escrever_tenant));


--
-- Name: ponto_coleta_camada leitor_sem_escrita_ins; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY leitor_sem_escrita_ins ON public.ponto_coleta_camada AS RESTRICTIVE FOR INSERT TO authenticated WITH CHECK (( SELECT public.pode_escrever_tenant() AS pode_escrever_tenant));


--
-- Name: ponto_coleta_foto leitor_sem_escrita_ins; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY leitor_sem_escrita_ins ON public.ponto_coleta_foto AS RESTRICTIVE FOR INSERT TO authenticated WITH CHECK (( SELECT public.pode_escrever_tenant() AS pode_escrever_tenant));


--
-- Name: producao_etapa leitor_sem_escrita_ins; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY leitor_sem_escrita_ins ON public.producao_etapa AS RESTRICTIVE FOR INSERT TO authenticated WITH CHECK ((((obra_id IS NULL) AND ( SELECT public.pode_escrever_tenant() AS pode_escrever_tenant)) OR (obra_id IN ( SELECT public.pode_escrever_obra_ids() AS pode_escrever_obra_ids))));


--
-- Name: projeto leitor_sem_escrita_ins; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY leitor_sem_escrita_ins ON public.projeto AS RESTRICTIVE FOR INSERT TO authenticated WITH CHECK (( SELECT public.pode_escrever_tenant() AS pode_escrever_tenant));


--
-- Name: projeto_dosagem leitor_sem_escrita_ins; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY leitor_sem_escrita_ins ON public.projeto_dosagem AS RESTRICTIVE FOR INSERT TO authenticated WITH CHECK ((project_id IN ( SELECT public.pode_escrever_projeto_ids() AS pode_escrever_projeto_ids)));


--
-- Name: projeto_dosagem_componente leitor_sem_escrita_ins; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY leitor_sem_escrita_ins ON public.projeto_dosagem_componente AS RESTRICTIVE FOR INSERT TO authenticated WITH CHECK (( SELECT public.pode_escrever_tenant() AS pode_escrever_tenant));


--
-- Name: projeto_dosagem_curva leitor_sem_escrita_ins; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY leitor_sem_escrita_ins ON public.projeto_dosagem_curva AS RESTRICTIVE FOR INSERT TO authenticated WITH CHECK (( SELECT public.pode_escrever_tenant() AS pode_escrever_tenant));


--
-- Name: projeto_membership leitor_sem_escrita_ins; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY leitor_sem_escrita_ins ON public.projeto_membership AS RESTRICTIVE FOR INSERT TO authenticated WITH CHECK ((projeto_id IN ( SELECT public.pode_escrever_projeto_ids() AS pode_escrever_projeto_ids)));


--
-- Name: rap_ajuste_estoque leitor_sem_escrita_ins; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY leitor_sem_escrita_ins ON public.rap_ajuste_estoque AS RESTRICTIVE FOR INSERT TO authenticated WITH CHECK ((((obra_id IS NULL) AND ( SELECT public.pode_escrever_tenant() AS pode_escrever_tenant)) OR (obra_id IN ( SELECT public.pode_escrever_obra_ids() AS pode_escrever_obra_ids))));


--
-- Name: recalculo_job leitor_sem_escrita_ins; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY leitor_sem_escrita_ins ON public.recalculo_job AS RESTRICTIVE FOR INSERT TO authenticated WITH CHECK ((((obra_id IS NULL) AND ( SELECT public.pode_escrever_tenant() AS pode_escrever_tenant)) OR (obra_id IN ( SELECT public.pode_escrever_obra_ids() AS pode_escrever_obra_ids))));


--
-- Name: rota_transporte leitor_sem_escrita_ins; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY leitor_sem_escrita_ins ON public.rota_transporte AS RESTRICTIVE FOR INSERT TO authenticated WITH CHECK ((((obra_id IS NULL) AND ( SELECT public.pode_escrever_tenant() AS pode_escrever_tenant)) OR (obra_id IN ( SELECT public.pode_escrever_obra_ids() AS pode_escrever_obra_ids))));


--
-- Name: saida_carga leitor_sem_escrita_ins; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY leitor_sem_escrita_ins ON public.saida_carga AS RESTRICTIVE FOR INSERT TO authenticated WITH CHECK (false);


--
-- Name: saida_carga_motorista leitor_sem_escrita_ins; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY leitor_sem_escrita_ins ON public.saida_carga_motorista AS RESTRICTIVE FOR INSERT TO authenticated WITH CHECK (false);


--
-- Name: segmento leitor_sem_escrita_ins; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY leitor_sem_escrita_ins ON public.segmento AS RESTRICTIVE FOR INSERT TO authenticated WITH CHECK ((((obra_id IS NULL) AND ( SELECT public.pode_escrever_tenant() AS pode_escrever_tenant)) OR (obra_id IN ( SELECT public.pode_escrever_obra_ids() AS pode_escrever_obra_ids))));


--
-- Name: sondagem leitor_sem_escrita_ins; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY leitor_sem_escrita_ins ON public.sondagem AS RESTRICTIVE FOR INSERT TO authenticated WITH CHECK ((projeto_id IN ( SELECT public.pode_escrever_projeto_ids() AS pode_escrever_projeto_ids)));


--
-- Name: sondagem_anexo leitor_sem_escrita_ins; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY leitor_sem_escrita_ins ON public.sondagem_anexo AS RESTRICTIVE FOR INSERT TO authenticated WITH CHECK ((projeto_id IN ( SELECT public.pode_escrever_projeto_ids() AS pode_escrever_projeto_ids)));


--
-- Name: sondagem_camada leitor_sem_escrita_ins; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY leitor_sem_escrita_ins ON public.sondagem_camada AS RESTRICTIVE FOR INSERT TO authenticated WITH CHECK ((projeto_id IN ( SELECT public.pode_escrever_projeto_ids() AS pode_escrever_projeto_ids)));


--
-- Name: sondagem_dcp leitor_sem_escrita_ins; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY leitor_sem_escrita_ins ON public.sondagem_dcp AS RESTRICTIVE FOR INSERT TO authenticated WITH CHECK ((projeto_id IN ( SELECT public.pode_escrever_projeto_ids() AS pode_escrever_projeto_ids)));


--
-- Name: sondagem_lavagem leitor_sem_escrita_ins; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY leitor_sem_escrita_ins ON public.sondagem_lavagem AS RESTRICTIVE FOR INSERT TO authenticated WITH CHECK ((projeto_id IN ( SELECT public.pode_escrever_projeto_ids() AS pode_escrever_projeto_ids)));


--
-- Name: sondagem_manobra leitor_sem_escrita_ins; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY leitor_sem_escrita_ins ON public.sondagem_manobra AS RESTRICTIVE FOR INSERT TO authenticated WITH CHECK ((projeto_id IN ( SELECT public.pode_escrever_projeto_ids() AS pode_escrever_projeto_ids)));


--
-- Name: sondagem_na leitor_sem_escrita_ins; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY leitor_sem_escrita_ins ON public.sondagem_na AS RESTRICTIVE FOR INSERT TO authenticated WITH CHECK ((projeto_id IN ( SELECT public.pode_escrever_projeto_ids() AS pode_escrever_projeto_ids)));


--
-- Name: sondagem_spt leitor_sem_escrita_ins; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY leitor_sem_escrita_ins ON public.sondagem_spt AS RESTRICTIVE FOR INSERT TO authenticated WITH CHECK ((projeto_id IN ( SELECT public.pode_escrever_projeto_ids() AS pode_escrever_projeto_ids)));


--
-- Name: sondagem_unidade leitor_sem_escrita_ins; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY leitor_sem_escrita_ins ON public.sondagem_unidade AS RESTRICTIVE FOR INSERT TO authenticated WITH CHECK ((projeto_id IN ( SELECT public.pode_escrever_projeto_ids() AS pode_escrever_projeto_ids)));


--
-- Name: sp_credencial leitor_sem_escrita_ins; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY leitor_sem_escrita_ins ON public.sp_credencial AS RESTRICTIVE FOR INSERT TO authenticated WITH CHECK (false);


--
-- Name: spot_check_acesso leitor_sem_escrita_ins; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY leitor_sem_escrita_ins ON public.spot_check_acesso AS RESTRICTIVE FOR INSERT TO authenticated WITH CHECK ((((obra_id IS NULL) AND ( SELECT public.pode_escrever_tenant() AS pode_escrever_tenant)) OR (obra_id IN ( SELECT public.pode_escrever_obra_ids() AS pode_escrever_obra_ids))));


--
-- Name: tanque_ligante leitor_sem_escrita_ins; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY leitor_sem_escrita_ins ON public.tanque_ligante AS RESTRICTIVE FOR INSERT TO authenticated WITH CHECK ((((obra_id IS NULL) AND ( SELECT public.pode_escrever_tenant() AS pode_escrever_tenant)) OR (obra_id IN ( SELECT public.pode_escrever_obra_ids() AS pode_escrever_obra_ids))));


--
-- Name: tarefa leitor_sem_escrita_ins; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY leitor_sem_escrita_ins ON public.tarefa AS RESTRICTIVE FOR INSERT TO authenticated WITH CHECK ((((obra_id IS NULL) AND ( SELECT public.pode_escrever_tenant() AS pode_escrever_tenant)) OR (obra_id IN ( SELECT public.pode_escrever_obra_ids() AS pode_escrever_obra_ids))));


--
-- Name: tarefa_atribuicao leitor_sem_escrita_ins; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY leitor_sem_escrita_ins ON public.tarefa_atribuicao AS RESTRICTIVE FOR INSERT TO authenticated WITH CHECK (( SELECT public.pode_escrever_tenant() AS pode_escrever_tenant));


--
-- Name: tarefa_comentario leitor_sem_escrita_ins; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY leitor_sem_escrita_ins ON public.tarefa_comentario AS RESTRICTIVE FOR INSERT TO authenticated WITH CHECK (( SELECT public.pode_escrever_tenant() AS pode_escrever_tenant));


--
-- Name: tarefa_ficha leitor_sem_escrita_ins; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY leitor_sem_escrita_ins ON public.tarefa_ficha AS RESTRICTIVE FOR INSERT TO authenticated WITH CHECK (((public.fn_tarefa_obra(tarefa_id) IN ( SELECT public.pode_escrever_obra_ids() AS pode_escrever_obra_ids)) AND (EXISTS ( SELECT 1
   FROM public.ficha_en_saio f
  WHERE ((f.id = tarefa_ficha.ficha_id) AND (f.obra_id IN ( SELECT public.pode_escrever_obra_ids() AS pode_escrever_obra_ids)))))));


--
-- Name: tarefa_nc leitor_sem_escrita_ins; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY leitor_sem_escrita_ins ON public.tarefa_nc AS RESTRICTIVE FOR INSERT TO authenticated WITH CHECK ((((obra_id IS NULL) AND ( SELECT public.pode_escrever_tenant() AS pode_escrever_tenant)) OR (obra_id IN ( SELECT public.pode_escrever_obra_ids() AS pode_escrever_obra_ids))));


--
-- Name: tarefa_subtarefa leitor_sem_escrita_ins; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY leitor_sem_escrita_ins ON public.tarefa_subtarefa AS RESTRICTIVE FOR INSERT TO authenticated WITH CHECK (( SELECT public.pode_escrever_tenant() AS pode_escrever_tenant));


--
-- Name: tenant leitor_sem_escrita_ins; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY leitor_sem_escrita_ins ON public.tenant AS RESTRICTIVE FOR INSERT TO authenticated WITH CHECK (( SELECT public.pode_escrever_tenant() AS pode_escrever_tenant));


--
-- Name: tenant_politica_privacidade leitor_sem_escrita_ins; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY leitor_sem_escrita_ins ON public.tenant_politica_privacidade AS RESTRICTIVE FOR INSERT TO authenticated WITH CHECK (( SELECT public.is_tenant_admin() AS is_tenant_admin));


--
-- Name: tipo_obra_cliente leitor_sem_escrita_ins; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY leitor_sem_escrita_ins ON public.tipo_obra_cliente AS RESTRICTIVE FOR INSERT TO authenticated WITH CHECK (( SELECT public.pode_escrever_tenant() AS pode_escrever_tenant));


--
-- Name: transferencia_rap leitor_sem_escrita_ins; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY leitor_sem_escrita_ins ON public.transferencia_rap AS RESTRICTIVE FOR INSERT TO authenticated WITH CHECK ((((obra_id IS NULL) AND ( SELECT public.pode_escrever_tenant() AS pode_escrever_tenant)) OR (obra_id IN ( SELECT public.pode_escrever_obra_ids() AS pode_escrever_obra_ids))));


--
-- Name: trecho leitor_sem_escrita_ins; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY leitor_sem_escrita_ins ON public.trecho AS RESTRICTIVE FOR INSERT TO authenticated WITH CHECK ((((obra_id IS NULL) AND ( SELECT public.pode_escrever_tenant() AS pode_escrever_tenant)) OR (obra_id IN ( SELECT public.pode_escrever_obra_ids() AS pode_escrever_obra_ids))));


--
-- Name: trecho_homogeneo leitor_sem_escrita_ins; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY leitor_sem_escrita_ins ON public.trecho_homogeneo AS RESTRICTIVE FOR INSERT TO authenticated WITH CHECK (false);


--
-- Name: trecho_homogeneo_faixa leitor_sem_escrita_ins; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY leitor_sem_escrita_ins ON public.trecho_homogeneo_faixa AS RESTRICTIVE FOR INSERT TO authenticated WITH CHECK (false);


--
-- Name: usina leitor_sem_escrita_ins; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY leitor_sem_escrita_ins ON public.usina AS RESTRICTIVE FOR INSERT TO authenticated WITH CHECK (( SELECT public.pode_escrever_tenant() AS pode_escrever_tenant));


--
-- Name: usina_obra leitor_sem_escrita_ins; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY leitor_sem_escrita_ins ON public.usina_obra AS RESTRICTIVE FOR INSERT TO authenticated WITH CHECK ((obra_id IN ( SELECT public.pode_escrever_obra_ids() AS pode_escrever_obra_ids)));


--
-- Name: aceite_termos leitor_sem_escrita_upd; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY leitor_sem_escrita_upd ON public.aceite_termos AS RESTRICTIVE FOR UPDATE TO authenticated USING (false) WITH CHECK (false);


--
-- Name: amostra leitor_sem_escrita_upd; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY leitor_sem_escrita_upd ON public.amostra AS RESTRICTIVE FOR UPDATE TO authenticated USING (( SELECT public.pode_escrever_tenant() AS pode_escrever_tenant)) WITH CHECK (( SELECT public.pode_escrever_tenant() AS pode_escrever_tenant));


--
-- Name: anexo leitor_sem_escrita_upd; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY leitor_sem_escrita_upd ON public.anexo AS RESTRICTIVE FOR UPDATE TO authenticated USING ((((obra_id IS NULL) AND ( SELECT public.pode_escrever_tenant() AS pode_escrever_tenant)) OR (obra_id IN ( SELECT public.pode_escrever_obra_ids() AS pode_escrever_obra_ids)))) WITH CHECK ((((obra_id IS NULL) AND ( SELECT public.pode_escrever_tenant() AS pode_escrever_tenant)) OR (obra_id IN ( SELECT public.pode_escrever_obra_ids() AS pode_escrever_obra_ids))));


--
-- Name: aplicacao_cbuq leitor_sem_escrita_upd; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY leitor_sem_escrita_upd ON public.aplicacao_cbuq AS RESTRICTIVE FOR UPDATE TO authenticated USING ((((obra_id IS NULL) AND ( SELECT public.pode_escrever_tenant() AS pode_escrever_tenant)) OR (obra_id IN ( SELECT public.pode_escrever_obra_ids() AS pode_escrever_obra_ids)))) WITH CHECK ((((obra_id IS NULL) AND ( SELECT public.pode_escrever_tenant() AS pode_escrever_tenant)) OR (obra_id IN ( SELECT public.pode_escrever_obra_ids() AS pode_escrever_obra_ids))));


--
-- Name: caminhao leitor_sem_escrita_upd; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY leitor_sem_escrita_upd ON public.caminhao AS RESTRICTIVE FOR UPDATE TO authenticated USING (( SELECT public.pode_cadastrar_caminhao() AS pode_cadastrar_caminhao)) WITH CHECK (( SELECT public.pode_cadastrar_caminhao() AS pode_cadastrar_caminhao));


--
-- Name: caminhao_foto leitor_sem_escrita_upd; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY leitor_sem_escrita_upd ON public.caminhao_foto AS RESTRICTIVE FOR UPDATE TO authenticated USING (( SELECT public.pode_cadastrar_caminhao() AS pode_cadastrar_caminhao)) WITH CHECK (( SELECT public.pode_cadastrar_caminhao() AS pode_cadastrar_caminhao));


--
-- Name: caminhao_motorista leitor_sem_escrita_upd; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY leitor_sem_escrita_upd ON public.caminhao_motorista AS RESTRICTIVE FOR UPDATE TO authenticated USING (false) WITH CHECK (false);


--
-- Name: corpo_prova leitor_sem_escrita_upd; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY leitor_sem_escrita_upd ON public.corpo_prova AS RESTRICTIVE FOR UPDATE TO authenticated USING ((EXISTS ( SELECT 1
   FROM public.ensaio_campo ec
  WHERE ((ec.id = corpo_prova.ensaio_campo_id) AND (ec.obra_id IN ( SELECT public.pode_escrever_obra_ids() AS pode_escrever_obra_ids)))))) WITH CHECK ((EXISTS ( SELECT 1
   FROM public.ensaio_campo ec
  WHERE ((ec.id = corpo_prova.ensaio_campo_id) AND (ec.obra_id IN ( SELECT public.pode_escrever_obra_ids() AS pode_escrever_obra_ids))))));


--
-- Name: descarga_carga leitor_sem_escrita_upd; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY leitor_sem_escrita_upd ON public.descarga_carga AS RESTRICTIVE FOR UPDATE TO authenticated USING (false) WITH CHECK (false);


--
-- Name: empreiteira leitor_sem_escrita_upd; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY leitor_sem_escrita_upd ON public.empreiteira AS RESTRICTIVE FOR UPDATE TO authenticated USING (( SELECT public.pode_escrever_tenant() AS pode_escrever_tenant)) WITH CHECK (( SELECT public.pode_escrever_tenant() AS pode_escrever_tenant));


--
-- Name: ensaio leitor_sem_escrita_upd; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY leitor_sem_escrita_upd ON public.ensaio AS RESTRICTIVE FOR UPDATE TO authenticated USING ((((obra_id IS NULL) AND ( SELECT public.pode_escrever_tenant() AS pode_escrever_tenant)) OR (obra_id IN ( SELECT public.pode_escrever_obra_ids() AS pode_escrever_obra_ids)))) WITH CHECK ((((obra_id IS NULL) AND ( SELECT public.pode_escrever_tenant() AS pode_escrever_tenant)) OR (obra_id IN ( SELECT public.pode_escrever_obra_ids() AS pode_escrever_obra_ids))));


--
-- Name: ensaio_campo leitor_sem_escrita_upd; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY leitor_sem_escrita_upd ON public.ensaio_campo AS RESTRICTIVE FOR UPDATE TO authenticated USING ((((obra_id IS NULL) AND ( SELECT public.pode_escrever_tenant() AS pode_escrever_tenant)) OR (obra_id IN ( SELECT public.pode_escrever_obra_ids() AS pode_escrever_obra_ids)))) WITH CHECK ((((obra_id IS NULL) AND ( SELECT public.pode_escrever_tenant() AS pode_escrever_tenant)) OR (obra_id IN ( SELECT public.pode_escrever_obra_ids() AS pode_escrever_obra_ids))));


--
-- Name: ensaio_equipamento leitor_sem_escrita_upd; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY leitor_sem_escrita_upd ON public.ensaio_equipamento AS RESTRICTIVE FOR UPDATE TO authenticated USING (( SELECT public.pode_escrever_tenant() AS pode_escrever_tenant)) WITH CHECK (( SELECT public.pode_escrever_tenant() AS pode_escrever_tenant));


--
-- Name: equipamento leitor_sem_escrita_upd; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY leitor_sem_escrita_upd ON public.equipamento AS RESTRICTIVE FOR UPDATE TO authenticated USING (( SELECT public.pode_escrever_tenant() AS pode_escrever_tenant)) WITH CHECK (( SELECT public.pode_escrever_tenant() AS pode_escrever_tenant));


--
-- Name: equipamento_tipo_ensaio leitor_sem_escrita_upd; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY leitor_sem_escrita_upd ON public.equipamento_tipo_ensaio AS RESTRICTIVE FOR UPDATE TO authenticated USING (( SELECT public.pode_escrever_tenant() AS pode_escrever_tenant)) WITH CHECK (( SELECT public.pode_escrever_tenant() AS pode_escrever_tenant));


--
-- Name: estoque_pilha leitor_sem_escrita_upd; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY leitor_sem_escrita_upd ON public.estoque_pilha AS RESTRICTIVE FOR UPDATE TO authenticated USING ((((obra_id IS NULL) AND ( SELECT public.pode_escrever_tenant() AS pode_escrever_tenant)) OR (obra_id IN ( SELECT public.pode_escrever_obra_ids() AS pode_escrever_obra_ids)))) WITH CHECK ((((obra_id IS NULL) AND ( SELECT public.pode_escrever_tenant() AS pode_escrever_tenant)) OR (obra_id IN ( SELECT public.pode_escrever_obra_ids() AS pode_escrever_obra_ids))));


--
-- Name: estudo_concreto leitor_sem_escrita_upd; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY leitor_sem_escrita_upd ON public.estudo_concreto AS RESTRICTIVE FOR UPDATE TO authenticated USING ((project_id IN ( SELECT public.pode_escrever_projeto_ids() AS pode_escrever_projeto_ids))) WITH CHECK ((project_id IN ( SELECT public.pode_escrever_projeto_ids() AS pode_escrever_projeto_ids)));


--
-- Name: estudo_solo leitor_sem_escrita_upd; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY leitor_sem_escrita_upd ON public.estudo_solo AS RESTRICTIVE FOR UPDATE TO authenticated USING ((project_id IN ( SELECT public.pode_escrever_projeto_ids() AS pode_escrever_projeto_ids))) WITH CHECK ((project_id IN ( SELECT public.pode_escrever_projeto_ids() AS pode_escrever_projeto_ids)));


--
-- Name: etapa_obra leitor_sem_escrita_upd; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY leitor_sem_escrita_upd ON public.etapa_obra AS RESTRICTIVE FOR UPDATE TO authenticated USING ((((obra_id IS NULL) AND ( SELECT public.pode_escrever_tenant() AS pode_escrever_tenant)) OR (obra_id IN ( SELECT public.pode_escrever_obra_ids() AS pode_escrever_obra_ids)))) WITH CHECK ((((obra_id IS NULL) AND ( SELECT public.pode_escrever_tenant() AS pode_escrever_tenant)) OR (obra_id IN ( SELECT public.pode_escrever_obra_ids() AS pode_escrever_obra_ids))));


--
-- Name: fe_habilitada leitor_sem_escrita_upd; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY leitor_sem_escrita_upd ON public.fe_habilitada AS RESTRICTIVE FOR UPDATE TO authenticated USING ((((obra_id IS NULL) AND ( SELECT public.pode_escrever_tenant() AS pode_escrever_tenant)) OR (obra_id IN ( SELECT public.pode_escrever_obra_ids() AS pode_escrever_obra_ids)))) WITH CHECK ((((obra_id IS NULL) AND ( SELECT public.pode_escrever_tenant() AS pode_escrever_tenant)) OR (obra_id IN ( SELECT public.pode_escrever_obra_ids() AS pode_escrever_obra_ids))));


--
-- Name: ficha_en_saio leitor_sem_escrita_upd; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY leitor_sem_escrita_upd ON public.ficha_en_saio AS RESTRICTIVE FOR UPDATE TO authenticated USING ((((obra_id IS NULL) AND ( SELECT public.pode_escrever_tenant() AS pode_escrever_tenant)) OR (obra_id IN ( SELECT public.pode_escrever_obra_ids() AS pode_escrever_obra_ids)))) WITH CHECK ((((obra_id IS NULL) AND ( SELECT public.pode_escrever_tenant() AS pode_escrever_tenant)) OR (obra_id IN ( SELECT public.pode_escrever_obra_ids() AS pode_escrever_obra_ids))));


--
-- Name: ficha_equipamento leitor_sem_escrita_upd; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY leitor_sem_escrita_upd ON public.ficha_equipamento AS RESTRICTIVE FOR UPDATE TO authenticated USING (( SELECT public.pode_escrever_tenant() AS pode_escrever_tenant)) WITH CHECK (( SELECT public.pode_escrever_tenant() AS pode_escrever_tenant));


--
-- Name: fornecedor leitor_sem_escrita_upd; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY leitor_sem_escrita_upd ON public.fornecedor AS RESTRICTIVE FOR UPDATE TO authenticated USING (( SELECT public.pode_escrever_tenant() AS pode_escrever_tenant)) WITH CHECK (( SELECT public.pode_escrever_tenant() AS pode_escrever_tenant));


--
-- Name: foto_original_purga leitor_sem_escrita_upd; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY leitor_sem_escrita_upd ON public.foto_original_purga AS RESTRICTIVE FOR UPDATE TO authenticated USING (false) WITH CHECK (false);


--
-- Name: fresagem_registro leitor_sem_escrita_upd; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY leitor_sem_escrita_upd ON public.fresagem_registro AS RESTRICTIVE FOR UPDATE TO authenticated USING ((((obra_id IS NULL) AND ( SELECT public.pode_escrever_tenant() AS pode_escrever_tenant)) OR (obra_id IN ( SELECT public.pode_escrever_obra_ids() AS pode_escrever_obra_ids)))) WITH CHECK ((((obra_id IS NULL) AND ( SELECT public.pode_escrever_tenant() AS pode_escrever_tenant)) OR (obra_id IN ( SELECT public.pode_escrever_obra_ids() AS pode_escrever_obra_ids))));


--
-- Name: gate_regra leitor_sem_escrita_upd; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY leitor_sem_escrita_upd ON public.gate_regra AS RESTRICTIVE FOR UPDATE TO authenticated USING ((((obra_id IS NULL) AND ( SELECT public.pode_escrever_tenant() AS pode_escrever_tenant)) OR (obra_id IN ( SELECT public.pode_escrever_obra_ids() AS pode_escrever_obra_ids)))) WITH CHECK ((((obra_id IS NULL) AND ( SELECT public.pode_escrever_tenant() AS pode_escrever_tenant)) OR (obra_id IN ( SELECT public.pode_escrever_obra_ids() AS pode_escrever_obra_ids))));


--
-- Name: jazida leitor_sem_escrita_upd; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY leitor_sem_escrita_upd ON public.jazida AS RESTRICTIVE FOR UPDATE TO authenticated USING (( SELECT public.pode_escrever_tenant() AS pode_escrever_tenant)) WITH CHECK (( SELECT public.pode_escrever_tenant() AS pode_escrever_tenant));


--
-- Name: jazida_analise leitor_sem_escrita_upd; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY leitor_sem_escrita_upd ON public.jazida_analise AS RESTRICTIVE FOR UPDATE TO authenticated USING (( SELECT public.pode_escrever_tenant() AS pode_escrever_tenant)) WITH CHECK (( SELECT public.pode_escrever_tenant() AS pode_escrever_tenant));


--
-- Name: jazida_etapa leitor_sem_escrita_upd; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY leitor_sem_escrita_upd ON public.jazida_etapa AS RESTRICTIVE FOR UPDATE TO authenticated USING (( SELECT public.pode_escrever_tenant() AS pode_escrever_tenant)) WITH CHECK (( SELECT public.pode_escrever_tenant() AS pode_escrever_tenant));


--
-- Name: jazida_evidencia leitor_sem_escrita_upd; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY leitor_sem_escrita_upd ON public.jazida_evidencia AS RESTRICTIVE FOR UPDATE TO authenticated USING (( SELECT public.pode_escrever_tenant() AS pode_escrever_tenant)) WITH CHECK (( SELECT public.pode_escrever_tenant() AS pode_escrever_tenant));


--
-- Name: jazida_malha leitor_sem_escrita_upd; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY leitor_sem_escrita_upd ON public.jazida_malha AS RESTRICTIVE FOR UPDATE TO authenticated USING (( SELECT public.pode_escrever_tenant() AS pode_escrever_tenant)) WITH CHECK (( SELECT public.pode_escrever_tenant() AS pode_escrever_tenant));


--
-- Name: jazida_nc leitor_sem_escrita_upd; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY leitor_sem_escrita_upd ON public.jazida_nc AS RESTRICTIVE FOR UPDATE TO authenticated USING (( SELECT public.pode_escrever_tenant() AS pode_escrever_tenant)) WITH CHECK (( SELECT public.pode_escrever_tenant() AS pode_escrever_tenant));


--
-- Name: laboratorio leitor_sem_escrita_upd; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY leitor_sem_escrita_upd ON public.laboratorio AS RESTRICTIVE FOR UPDATE TO authenticated USING (( SELECT public.pode_escrever_tenant() AS pode_escrever_tenant)) WITH CHECK (( SELECT public.pode_escrever_tenant() AS pode_escrever_tenant));


--
-- Name: laboratorio_tipo_ensaio leitor_sem_escrita_upd; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY leitor_sem_escrita_upd ON public.laboratorio_tipo_ensaio AS RESTRICTIVE FOR UPDATE TO authenticated USING (( SELECT public.pode_escrever_tenant() AS pode_escrever_tenant)) WITH CHECK (( SELECT public.pode_escrever_tenant() AS pode_escrever_tenant));


--
-- Name: levantamento_rap leitor_sem_escrita_upd; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY leitor_sem_escrita_upd ON public.levantamento_rap AS RESTRICTIVE FOR UPDATE TO authenticated USING ((((obra_id IS NULL) AND ( SELECT public.pode_escrever_tenant() AS pode_escrever_tenant)) OR (obra_id IN ( SELECT public.pode_escrever_obra_ids() AS pode_escrever_obra_ids)))) WITH CHECK ((((obra_id IS NULL) AND ( SELECT public.pode_escrever_tenant() AS pode_escrever_tenant)) OR (obra_id IN ( SELECT public.pode_escrever_obra_ids() AS pode_escrever_obra_ids))));


--
-- Name: ligante leitor_sem_escrita_upd; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY leitor_sem_escrita_upd ON public.ligante AS RESTRICTIVE FOR UPDATE TO authenticated USING (( SELECT public.pode_escrever_tenant() AS pode_escrever_tenant)) WITH CHECK (( SELECT public.pode_escrever_tenant() AS pode_escrever_tenant));


--
-- Name: ligante_ajuste_estoque leitor_sem_escrita_upd; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY leitor_sem_escrita_upd ON public.ligante_ajuste_estoque AS RESTRICTIVE FOR UPDATE TO authenticated USING ((((obra_id IS NULL) AND ( SELECT public.pode_escrever_tenant() AS pode_escrever_tenant)) OR (obra_id IN ( SELECT public.pode_escrever_obra_ids() AS pode_escrever_obra_ids)))) WITH CHECK ((((obra_id IS NULL) AND ( SELECT public.pode_escrever_tenant() AS pode_escrever_tenant)) OR (obra_id IN ( SELECT public.pode_escrever_obra_ids() AS pode_escrever_obra_ids))));


--
-- Name: limite_aceite leitor_sem_escrita_upd; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY leitor_sem_escrita_upd ON public.limite_aceite AS RESTRICTIVE FOR UPDATE TO authenticated USING ((((obra_id IS NULL) AND ( SELECT public.pode_escrever_tenant() AS pode_escrever_tenant)) OR (obra_id IN ( SELECT public.pode_escrever_obra_ids() AS pode_escrever_obra_ids)))) WITH CHECK ((((obra_id IS NULL) AND ( SELECT public.pode_escrever_tenant() AS pode_escrever_tenant)) OR (obra_id IN ( SELECT public.pode_escrever_obra_ids() AS pode_escrever_obra_ids))));


--
-- Name: limite_campo_regra leitor_sem_escrita_upd; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY leitor_sem_escrita_upd ON public.limite_campo_regra AS RESTRICTIVE FOR UPDATE TO authenticated USING (false) WITH CHECK (false);


--
-- Name: local_entrega leitor_sem_escrita_upd; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY leitor_sem_escrita_upd ON public.local_entrega AS RESTRICTIVE FOR UPDATE TO authenticated USING ((((obra_id IS NULL) AND ( SELECT public.pode_escrever_tenant() AS pode_escrever_tenant)) OR (obra_id IN ( SELECT public.pode_escrever_obra_ids() AS pode_escrever_obra_ids)))) WITH CHECK ((((obra_id IS NULL) AND ( SELECT public.pode_escrever_tenant() AS pode_escrever_tenant)) OR (obra_id IN ( SELECT public.pode_escrever_obra_ids() AS pode_escrever_obra_ids))));


--
-- Name: lote_concessao leitor_sem_escrita_upd; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY leitor_sem_escrita_upd ON public.lote_concessao AS RESTRICTIVE FOR UPDATE TO authenticated USING ((projeto_id IN ( SELECT public.pode_escrever_projeto_ids() AS pode_escrever_projeto_ids))) WITH CHECK ((projeto_id IN ( SELECT public.pode_escrever_projeto_ids() AS pode_escrever_projeto_ids)));


--
-- Name: lote_faixa leitor_sem_escrita_upd; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY leitor_sem_escrita_upd ON public.lote_faixa AS RESTRICTIVE FOR UPDATE TO authenticated USING ((projeto_id IN ( SELECT public.pode_escrever_projeto_ids() AS pode_escrever_projeto_ids))) WITH CHECK ((projeto_id IN ( SELECT public.pode_escrever_projeto_ids() AS pode_escrever_projeto_ids)));


--
-- Name: lote_usinagem leitor_sem_escrita_upd; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY leitor_sem_escrita_upd ON public.lote_usinagem AS RESTRICTIVE FOR UPDATE TO authenticated USING ((((obra_id IS NULL) AND ( SELECT public.pode_escrever_tenant() AS pode_escrever_tenant)) OR (obra_id IN ( SELECT public.pode_escrever_obra_ids() AS pode_escrever_obra_ids)))) WITH CHECK ((((obra_id IS NULL) AND ( SELECT public.pode_escrever_tenant() AS pode_escrever_tenant)) OR (obra_id IN ( SELECT public.pode_escrever_obra_ids() AS pode_escrever_obra_ids))));


--
-- Name: malha_cota leitor_sem_escrita_upd; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY leitor_sem_escrita_upd ON public.malha_cota AS RESTRICTIVE FOR UPDATE TO authenticated USING ((projeto_id IN ( SELECT public.pode_escrever_projeto_ids() AS pode_escrever_projeto_ids))) WITH CHECK ((projeto_id IN ( SELECT public.pode_escrever_projeto_ids() AS pode_escrever_projeto_ids)));


--
-- Name: malha_marco leitor_sem_escrita_upd; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY leitor_sem_escrita_upd ON public.malha_marco AS RESTRICTIVE FOR UPDATE TO authenticated USING ((projeto_id IN ( SELECT public.pode_escrever_projeto_ids() AS pode_escrever_projeto_ids))) WITH CHECK ((projeto_id IN ( SELECT public.pode_escrever_projeto_ids() AS pode_escrever_projeto_ids)));


--
-- Name: material_petreo_padrao leitor_sem_escrita_upd; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY leitor_sem_escrita_upd ON public.material_petreo_padrao AS RESTRICTIVE FOR UPDATE TO authenticated USING (( SELECT public.pode_escrever_tenant() AS pode_escrever_tenant)) WITH CHECK (( SELECT public.pode_escrever_tenant() AS pode_escrever_tenant));


--
-- Name: nota_fiscal leitor_sem_escrita_upd; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY leitor_sem_escrita_upd ON public.nota_fiscal AS RESTRICTIVE FOR UPDATE TO authenticated USING ((((obra_id IS NULL) AND ( SELECT public.pode_escrever_tenant() AS pode_escrever_tenant)) OR (obra_id IN ( SELECT public.pode_escrever_obra_ids() AS pode_escrever_obra_ids)))) WITH CHECK ((((obra_id IS NULL) AND ( SELECT public.pode_escrever_tenant() AS pode_escrever_tenant)) OR (obra_id IN ( SELECT public.pode_escrever_obra_ids() AS pode_escrever_obra_ids))));


--
-- Name: obra leitor_sem_escrita_upd; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY leitor_sem_escrita_upd ON public.obra AS RESTRICTIVE FOR UPDATE TO authenticated USING ((projeto_id IN ( SELECT public.pode_escrever_projeto_ids() AS pode_escrever_projeto_ids))) WITH CHECK ((projeto_id IN ( SELECT public.pode_escrever_projeto_ids() AS pode_escrever_projeto_ids)));


--
-- Name: obra_empreiteira leitor_sem_escrita_upd; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY leitor_sem_escrita_upd ON public.obra_empreiteira AS RESTRICTIVE FOR UPDATE TO authenticated USING ((((obra_id IS NULL) AND ( SELECT public.pode_escrever_tenant() AS pode_escrever_tenant)) OR (obra_id IN ( SELECT public.pode_escrever_obra_ids() AS pode_escrever_obra_ids)))) WITH CHECK ((((obra_id IS NULL) AND ( SELECT public.pode_escrever_tenant() AS pode_escrever_tenant)) OR (obra_id IN ( SELECT public.pode_escrever_obra_ids() AS pode_escrever_obra_ids))));


--
-- Name: obra_faixa leitor_sem_escrita_upd; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY leitor_sem_escrita_upd ON public.obra_faixa AS RESTRICTIVE FOR UPDATE TO authenticated USING ((((obra_id IS NULL) AND ( SELECT public.pode_escrever_tenant() AS pode_escrever_tenant)) OR (obra_id IN ( SELECT public.pode_escrever_obra_ids() AS pode_escrever_obra_ids)))) WITH CHECK ((((obra_id IS NULL) AND ( SELECT public.pode_escrever_tenant() AS pode_escrever_tenant)) OR (obra_id IN ( SELECT public.pode_escrever_obra_ids() AS pode_escrever_obra_ids))));


--
-- Name: obra_laboratorio leitor_sem_escrita_upd; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY leitor_sem_escrita_upd ON public.obra_laboratorio AS RESTRICTIVE FOR UPDATE TO authenticated USING ((((obra_id IS NULL) AND ( SELECT public.pode_escrever_tenant() AS pode_escrever_tenant)) OR (obra_id IN ( SELECT public.pode_escrever_obra_ids() AS pode_escrever_obra_ids)))) WITH CHECK ((((obra_id IS NULL) AND ( SELECT public.pode_escrever_tenant() AS pode_escrever_tenant)) OR (obra_id IN ( SELECT public.pode_escrever_obra_ids() AS pode_escrever_obra_ids))));


--
-- Name: pavimento_camada leitor_sem_escrita_upd; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY leitor_sem_escrita_upd ON public.pavimento_camada AS RESTRICTIVE FOR UPDATE TO authenticated USING ((((obra_id IS NULL) AND ( SELECT public.pode_escrever_tenant() AS pode_escrever_tenant)) OR (obra_id IN ( SELECT public.pode_escrever_obra_ids() AS pode_escrever_obra_ids)))) WITH CHECK ((((obra_id IS NULL) AND ( SELECT public.pode_escrever_tenant() AS pode_escrever_tenant)) OR (obra_id IN ( SELECT public.pode_escrever_obra_ids() AS pode_escrever_obra_ids))));


--
-- Name: pavimento_camada_tipo leitor_sem_escrita_upd; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY leitor_sem_escrita_upd ON public.pavimento_camada_tipo AS RESTRICTIVE FOR UPDATE TO authenticated USING (( SELECT public.pode_escrever_tenant() AS pode_escrever_tenant)) WITH CHECK (( SELECT public.pode_escrever_tenant() AS pode_escrever_tenant));


--
-- Name: pavimento_dimensionamento leitor_sem_escrita_upd; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY leitor_sem_escrita_upd ON public.pavimento_dimensionamento AS RESTRICTIVE FOR UPDATE TO authenticated USING ((((obra_id IS NULL) AND ( SELECT public.pode_escrever_tenant() AS pode_escrever_tenant)) OR (obra_id IN ( SELECT public.pode_escrever_obra_ids() AS pode_escrever_obra_ids)))) WITH CHECK ((((obra_id IS NULL) AND ( SELECT public.pode_escrever_tenant() AS pode_escrever_tenant)) OR (obra_id IN ( SELECT public.pode_escrever_obra_ids() AS pode_escrever_obra_ids))));


--
-- Name: periodo_medicao leitor_sem_escrita_upd; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY leitor_sem_escrita_upd ON public.periodo_medicao AS RESTRICTIVE FOR UPDATE TO authenticated USING ((((obra_id IS NULL) AND ( SELECT public.pode_escrever_tenant() AS pode_escrever_tenant)) OR (obra_id IN ( SELECT public.pode_escrever_obra_ids() AS pode_escrever_obra_ids)))) WITH CHECK ((((obra_id IS NULL) AND ( SELECT public.pode_escrever_tenant() AS pode_escrever_tenant)) OR (obra_id IN ( SELECT public.pode_escrever_obra_ids() AS pode_escrever_obra_ids))));


--
-- Name: plano_controle_tecnologico leitor_sem_escrita_upd; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY leitor_sem_escrita_upd ON public.plano_controle_tecnologico AS RESTRICTIVE FOR UPDATE TO authenticated USING ((((obra_id IS NULL) AND ( SELECT public.pode_escrever_tenant() AS pode_escrever_tenant)) OR (obra_id IN ( SELECT public.pode_escrever_obra_ids() AS pode_escrever_obra_ids)))) WITH CHECK ((((obra_id IS NULL) AND ( SELECT public.pode_escrever_tenant() AS pode_escrever_tenant)) OR (obra_id IN ( SELECT public.pode_escrever_obra_ids() AS pode_escrever_obra_ids))));


--
-- Name: plano_qualidade_meta leitor_sem_escrita_upd; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY leitor_sem_escrita_upd ON public.plano_qualidade_meta AS RESTRICTIVE FOR UPDATE TO authenticated USING ((((obra_id IS NULL) AND ( SELECT public.pode_escrever_tenant() AS pode_escrever_tenant)) OR (obra_id IN ( SELECT public.pode_escrever_obra_ids() AS pode_escrever_obra_ids)))) WITH CHECK ((((obra_id IS NULL) AND ( SELECT public.pode_escrever_tenant() AS pode_escrever_tenant)) OR (obra_id IN ( SELECT public.pode_escrever_obra_ids() AS pode_escrever_obra_ids))));


--
-- Name: platform_assuncao leitor_sem_escrita_upd; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY leitor_sem_escrita_upd ON public.platform_assuncao AS RESTRICTIVE FOR UPDATE TO authenticated USING (false) WITH CHECK (false);


--
-- Name: ponto_coleta leitor_sem_escrita_upd; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY leitor_sem_escrita_upd ON public.ponto_coleta AS RESTRICTIVE FOR UPDATE TO authenticated USING (( SELECT public.pode_escrever_tenant() AS pode_escrever_tenant)) WITH CHECK (( SELECT public.pode_escrever_tenant() AS pode_escrever_tenant));


--
-- Name: ponto_coleta_camada leitor_sem_escrita_upd; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY leitor_sem_escrita_upd ON public.ponto_coleta_camada AS RESTRICTIVE FOR UPDATE TO authenticated USING (( SELECT public.pode_escrever_tenant() AS pode_escrever_tenant)) WITH CHECK (( SELECT public.pode_escrever_tenant() AS pode_escrever_tenant));


--
-- Name: ponto_coleta_foto leitor_sem_escrita_upd; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY leitor_sem_escrita_upd ON public.ponto_coleta_foto AS RESTRICTIVE FOR UPDATE TO authenticated USING (( SELECT public.pode_escrever_tenant() AS pode_escrever_tenant)) WITH CHECK (( SELECT public.pode_escrever_tenant() AS pode_escrever_tenant));


--
-- Name: producao_etapa leitor_sem_escrita_upd; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY leitor_sem_escrita_upd ON public.producao_etapa AS RESTRICTIVE FOR UPDATE TO authenticated USING ((((obra_id IS NULL) AND ( SELECT public.pode_escrever_tenant() AS pode_escrever_tenant)) OR (obra_id IN ( SELECT public.pode_escrever_obra_ids() AS pode_escrever_obra_ids)))) WITH CHECK ((((obra_id IS NULL) AND ( SELECT public.pode_escrever_tenant() AS pode_escrever_tenant)) OR (obra_id IN ( SELECT public.pode_escrever_obra_ids() AS pode_escrever_obra_ids))));


--
-- Name: projeto leitor_sem_escrita_upd; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY leitor_sem_escrita_upd ON public.projeto AS RESTRICTIVE FOR UPDATE TO authenticated USING (( SELECT public.pode_escrever_tenant() AS pode_escrever_tenant)) WITH CHECK (( SELECT public.pode_escrever_tenant() AS pode_escrever_tenant));


--
-- Name: projeto_dosagem leitor_sem_escrita_upd; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY leitor_sem_escrita_upd ON public.projeto_dosagem AS RESTRICTIVE FOR UPDATE TO authenticated USING ((project_id IN ( SELECT public.pode_escrever_projeto_ids() AS pode_escrever_projeto_ids))) WITH CHECK ((project_id IN ( SELECT public.pode_escrever_projeto_ids() AS pode_escrever_projeto_ids)));


--
-- Name: projeto_dosagem_componente leitor_sem_escrita_upd; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY leitor_sem_escrita_upd ON public.projeto_dosagem_componente AS RESTRICTIVE FOR UPDATE TO authenticated USING (( SELECT public.pode_escrever_tenant() AS pode_escrever_tenant)) WITH CHECK (( SELECT public.pode_escrever_tenant() AS pode_escrever_tenant));


--
-- Name: projeto_dosagem_curva leitor_sem_escrita_upd; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY leitor_sem_escrita_upd ON public.projeto_dosagem_curva AS RESTRICTIVE FOR UPDATE TO authenticated USING (( SELECT public.pode_escrever_tenant() AS pode_escrever_tenant)) WITH CHECK (( SELECT public.pode_escrever_tenant() AS pode_escrever_tenant));


--
-- Name: projeto_membership leitor_sem_escrita_upd; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY leitor_sem_escrita_upd ON public.projeto_membership AS RESTRICTIVE FOR UPDATE TO authenticated USING ((projeto_id IN ( SELECT public.pode_escrever_projeto_ids() AS pode_escrever_projeto_ids))) WITH CHECK ((projeto_id IN ( SELECT public.pode_escrever_projeto_ids() AS pode_escrever_projeto_ids)));


--
-- Name: rap_ajuste_estoque leitor_sem_escrita_upd; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY leitor_sem_escrita_upd ON public.rap_ajuste_estoque AS RESTRICTIVE FOR UPDATE TO authenticated USING ((((obra_id IS NULL) AND ( SELECT public.pode_escrever_tenant() AS pode_escrever_tenant)) OR (obra_id IN ( SELECT public.pode_escrever_obra_ids() AS pode_escrever_obra_ids)))) WITH CHECK ((((obra_id IS NULL) AND ( SELECT public.pode_escrever_tenant() AS pode_escrever_tenant)) OR (obra_id IN ( SELECT public.pode_escrever_obra_ids() AS pode_escrever_obra_ids))));


--
-- Name: recalculo_job leitor_sem_escrita_upd; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY leitor_sem_escrita_upd ON public.recalculo_job AS RESTRICTIVE FOR UPDATE TO authenticated USING ((((obra_id IS NULL) AND ( SELECT public.pode_escrever_tenant() AS pode_escrever_tenant)) OR (obra_id IN ( SELECT public.pode_escrever_obra_ids() AS pode_escrever_obra_ids)))) WITH CHECK ((((obra_id IS NULL) AND ( SELECT public.pode_escrever_tenant() AS pode_escrever_tenant)) OR (obra_id IN ( SELECT public.pode_escrever_obra_ids() AS pode_escrever_obra_ids))));


--
-- Name: rota_transporte leitor_sem_escrita_upd; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY leitor_sem_escrita_upd ON public.rota_transporte AS RESTRICTIVE FOR UPDATE TO authenticated USING ((((obra_id IS NULL) AND ( SELECT public.pode_escrever_tenant() AS pode_escrever_tenant)) OR (obra_id IN ( SELECT public.pode_escrever_obra_ids() AS pode_escrever_obra_ids)))) WITH CHECK ((((obra_id IS NULL) AND ( SELECT public.pode_escrever_tenant() AS pode_escrever_tenant)) OR (obra_id IN ( SELECT public.pode_escrever_obra_ids() AS pode_escrever_obra_ids))));


--
-- Name: saida_carga leitor_sem_escrita_upd; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY leitor_sem_escrita_upd ON public.saida_carga AS RESTRICTIVE FOR UPDATE TO authenticated USING (false) WITH CHECK (false);


--
-- Name: saida_carga_motorista leitor_sem_escrita_upd; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY leitor_sem_escrita_upd ON public.saida_carga_motorista AS RESTRICTIVE FOR UPDATE TO authenticated USING (false) WITH CHECK (false);


--
-- Name: segmento leitor_sem_escrita_upd; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY leitor_sem_escrita_upd ON public.segmento AS RESTRICTIVE FOR UPDATE TO authenticated USING ((((obra_id IS NULL) AND ( SELECT public.pode_escrever_tenant() AS pode_escrever_tenant)) OR (obra_id IN ( SELECT public.pode_escrever_obra_ids() AS pode_escrever_obra_ids)))) WITH CHECK ((((obra_id IS NULL) AND ( SELECT public.pode_escrever_tenant() AS pode_escrever_tenant)) OR (obra_id IN ( SELECT public.pode_escrever_obra_ids() AS pode_escrever_obra_ids))));


--
-- Name: sondagem leitor_sem_escrita_upd; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY leitor_sem_escrita_upd ON public.sondagem AS RESTRICTIVE FOR UPDATE TO authenticated USING ((projeto_id IN ( SELECT public.pode_escrever_projeto_ids() AS pode_escrever_projeto_ids))) WITH CHECK ((projeto_id IN ( SELECT public.pode_escrever_projeto_ids() AS pode_escrever_projeto_ids)));


--
-- Name: sondagem_anexo leitor_sem_escrita_upd; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY leitor_sem_escrita_upd ON public.sondagem_anexo AS RESTRICTIVE FOR UPDATE TO authenticated USING ((projeto_id IN ( SELECT public.pode_escrever_projeto_ids() AS pode_escrever_projeto_ids))) WITH CHECK ((projeto_id IN ( SELECT public.pode_escrever_projeto_ids() AS pode_escrever_projeto_ids)));


--
-- Name: sondagem_camada leitor_sem_escrita_upd; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY leitor_sem_escrita_upd ON public.sondagem_camada AS RESTRICTIVE FOR UPDATE TO authenticated USING ((projeto_id IN ( SELECT public.pode_escrever_projeto_ids() AS pode_escrever_projeto_ids))) WITH CHECK ((projeto_id IN ( SELECT public.pode_escrever_projeto_ids() AS pode_escrever_projeto_ids)));


--
-- Name: sondagem_dcp leitor_sem_escrita_upd; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY leitor_sem_escrita_upd ON public.sondagem_dcp AS RESTRICTIVE FOR UPDATE TO authenticated USING ((projeto_id IN ( SELECT public.pode_escrever_projeto_ids() AS pode_escrever_projeto_ids))) WITH CHECK ((projeto_id IN ( SELECT public.pode_escrever_projeto_ids() AS pode_escrever_projeto_ids)));


--
-- Name: sondagem_lavagem leitor_sem_escrita_upd; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY leitor_sem_escrita_upd ON public.sondagem_lavagem AS RESTRICTIVE FOR UPDATE TO authenticated USING ((projeto_id IN ( SELECT public.pode_escrever_projeto_ids() AS pode_escrever_projeto_ids))) WITH CHECK ((projeto_id IN ( SELECT public.pode_escrever_projeto_ids() AS pode_escrever_projeto_ids)));


--
-- Name: sondagem_manobra leitor_sem_escrita_upd; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY leitor_sem_escrita_upd ON public.sondagem_manobra AS RESTRICTIVE FOR UPDATE TO authenticated USING ((projeto_id IN ( SELECT public.pode_escrever_projeto_ids() AS pode_escrever_projeto_ids))) WITH CHECK ((projeto_id IN ( SELECT public.pode_escrever_projeto_ids() AS pode_escrever_projeto_ids)));


--
-- Name: sondagem_na leitor_sem_escrita_upd; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY leitor_sem_escrita_upd ON public.sondagem_na AS RESTRICTIVE FOR UPDATE TO authenticated USING ((projeto_id IN ( SELECT public.pode_escrever_projeto_ids() AS pode_escrever_projeto_ids))) WITH CHECK ((projeto_id IN ( SELECT public.pode_escrever_projeto_ids() AS pode_escrever_projeto_ids)));


--
-- Name: sondagem_spt leitor_sem_escrita_upd; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY leitor_sem_escrita_upd ON public.sondagem_spt AS RESTRICTIVE FOR UPDATE TO authenticated USING ((projeto_id IN ( SELECT public.pode_escrever_projeto_ids() AS pode_escrever_projeto_ids))) WITH CHECK ((projeto_id IN ( SELECT public.pode_escrever_projeto_ids() AS pode_escrever_projeto_ids)));


--
-- Name: sondagem_unidade leitor_sem_escrita_upd; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY leitor_sem_escrita_upd ON public.sondagem_unidade AS RESTRICTIVE FOR UPDATE TO authenticated USING ((projeto_id IN ( SELECT public.pode_escrever_projeto_ids() AS pode_escrever_projeto_ids))) WITH CHECK ((projeto_id IN ( SELECT public.pode_escrever_projeto_ids() AS pode_escrever_projeto_ids)));


--
-- Name: sp_credencial leitor_sem_escrita_upd; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY leitor_sem_escrita_upd ON public.sp_credencial AS RESTRICTIVE FOR UPDATE TO authenticated USING (false) WITH CHECK (false);


--
-- Name: spot_check_acesso leitor_sem_escrita_upd; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY leitor_sem_escrita_upd ON public.spot_check_acesso AS RESTRICTIVE FOR UPDATE TO authenticated USING ((((obra_id IS NULL) AND ( SELECT public.pode_escrever_tenant() AS pode_escrever_tenant)) OR (obra_id IN ( SELECT public.pode_escrever_obra_ids() AS pode_escrever_obra_ids)))) WITH CHECK ((((obra_id IS NULL) AND ( SELECT public.pode_escrever_tenant() AS pode_escrever_tenant)) OR (obra_id IN ( SELECT public.pode_escrever_obra_ids() AS pode_escrever_obra_ids))));


--
-- Name: tanque_ligante leitor_sem_escrita_upd; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY leitor_sem_escrita_upd ON public.tanque_ligante AS RESTRICTIVE FOR UPDATE TO authenticated USING ((((obra_id IS NULL) AND ( SELECT public.pode_escrever_tenant() AS pode_escrever_tenant)) OR (obra_id IN ( SELECT public.pode_escrever_obra_ids() AS pode_escrever_obra_ids)))) WITH CHECK ((((obra_id IS NULL) AND ( SELECT public.pode_escrever_tenant() AS pode_escrever_tenant)) OR (obra_id IN ( SELECT public.pode_escrever_obra_ids() AS pode_escrever_obra_ids))));


--
-- Name: tarefa leitor_sem_escrita_upd; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY leitor_sem_escrita_upd ON public.tarefa AS RESTRICTIVE FOR UPDATE TO authenticated USING ((((obra_id IS NULL) AND ( SELECT public.pode_escrever_tenant() AS pode_escrever_tenant)) OR (obra_id IN ( SELECT public.pode_escrever_obra_ids() AS pode_escrever_obra_ids)))) WITH CHECK ((((obra_id IS NULL) AND ( SELECT public.pode_escrever_tenant() AS pode_escrever_tenant)) OR (obra_id IN ( SELECT public.pode_escrever_obra_ids() AS pode_escrever_obra_ids))));


--
-- Name: tarefa_atribuicao leitor_sem_escrita_upd; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY leitor_sem_escrita_upd ON public.tarefa_atribuicao AS RESTRICTIVE FOR UPDATE TO authenticated USING (( SELECT public.pode_escrever_tenant() AS pode_escrever_tenant)) WITH CHECK (( SELECT public.pode_escrever_tenant() AS pode_escrever_tenant));


--
-- Name: tarefa_comentario leitor_sem_escrita_upd; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY leitor_sem_escrita_upd ON public.tarefa_comentario AS RESTRICTIVE FOR UPDATE TO authenticated USING (( SELECT public.pode_escrever_tenant() AS pode_escrever_tenant)) WITH CHECK (( SELECT public.pode_escrever_tenant() AS pode_escrever_tenant));


--
-- Name: tarefa_ficha leitor_sem_escrita_upd; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY leitor_sem_escrita_upd ON public.tarefa_ficha AS RESTRICTIVE FOR UPDATE TO authenticated USING (((public.fn_tarefa_obra(tarefa_id) IN ( SELECT public.pode_escrever_obra_ids() AS pode_escrever_obra_ids)) AND (EXISTS ( SELECT 1
   FROM public.ficha_en_saio f
  WHERE ((f.id = tarefa_ficha.ficha_id) AND (f.obra_id IN ( SELECT public.pode_escrever_obra_ids() AS pode_escrever_obra_ids))))))) WITH CHECK (((public.fn_tarefa_obra(tarefa_id) IN ( SELECT public.pode_escrever_obra_ids() AS pode_escrever_obra_ids)) AND (EXISTS ( SELECT 1
   FROM public.ficha_en_saio f
  WHERE ((f.id = tarefa_ficha.ficha_id) AND (f.obra_id IN ( SELECT public.pode_escrever_obra_ids() AS pode_escrever_obra_ids)))))));


--
-- Name: tarefa_nc leitor_sem_escrita_upd; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY leitor_sem_escrita_upd ON public.tarefa_nc AS RESTRICTIVE FOR UPDATE TO authenticated USING ((((obra_id IS NULL) AND ( SELECT public.pode_escrever_tenant() AS pode_escrever_tenant)) OR (obra_id IN ( SELECT public.pode_escrever_obra_ids() AS pode_escrever_obra_ids)))) WITH CHECK ((((obra_id IS NULL) AND ( SELECT public.pode_escrever_tenant() AS pode_escrever_tenant)) OR (obra_id IN ( SELECT public.pode_escrever_obra_ids() AS pode_escrever_obra_ids))));


--
-- Name: tarefa_subtarefa leitor_sem_escrita_upd; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY leitor_sem_escrita_upd ON public.tarefa_subtarefa AS RESTRICTIVE FOR UPDATE TO authenticated USING (( SELECT public.pode_escrever_tenant() AS pode_escrever_tenant)) WITH CHECK (( SELECT public.pode_escrever_tenant() AS pode_escrever_tenant));


--
-- Name: tenant leitor_sem_escrita_upd; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY leitor_sem_escrita_upd ON public.tenant AS RESTRICTIVE FOR UPDATE TO authenticated USING (( SELECT public.pode_escrever_tenant() AS pode_escrever_tenant)) WITH CHECK (( SELECT public.pode_escrever_tenant() AS pode_escrever_tenant));


--
-- Name: tenant_politica_privacidade leitor_sem_escrita_upd; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY leitor_sem_escrita_upd ON public.tenant_politica_privacidade AS RESTRICTIVE FOR UPDATE TO authenticated USING (false) WITH CHECK (false);


--
-- Name: tipo_obra_cliente leitor_sem_escrita_upd; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY leitor_sem_escrita_upd ON public.tipo_obra_cliente AS RESTRICTIVE FOR UPDATE TO authenticated USING (( SELECT public.pode_escrever_tenant() AS pode_escrever_tenant)) WITH CHECK (( SELECT public.pode_escrever_tenant() AS pode_escrever_tenant));


--
-- Name: transferencia_rap leitor_sem_escrita_upd; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY leitor_sem_escrita_upd ON public.transferencia_rap AS RESTRICTIVE FOR UPDATE TO authenticated USING ((((obra_id IS NULL) AND ( SELECT public.pode_escrever_tenant() AS pode_escrever_tenant)) OR (obra_id IN ( SELECT public.pode_escrever_obra_ids() AS pode_escrever_obra_ids)))) WITH CHECK ((((obra_id IS NULL) AND ( SELECT public.pode_escrever_tenant() AS pode_escrever_tenant)) OR (obra_id IN ( SELECT public.pode_escrever_obra_ids() AS pode_escrever_obra_ids))));


--
-- Name: trecho leitor_sem_escrita_upd; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY leitor_sem_escrita_upd ON public.trecho AS RESTRICTIVE FOR UPDATE TO authenticated USING ((((obra_id IS NULL) AND ( SELECT public.pode_escrever_tenant() AS pode_escrever_tenant)) OR (obra_id IN ( SELECT public.pode_escrever_obra_ids() AS pode_escrever_obra_ids)))) WITH CHECK ((((obra_id IS NULL) AND ( SELECT public.pode_escrever_tenant() AS pode_escrever_tenant)) OR (obra_id IN ( SELECT public.pode_escrever_obra_ids() AS pode_escrever_obra_ids))));


--
-- Name: trecho_homogeneo leitor_sem_escrita_upd; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY leitor_sem_escrita_upd ON public.trecho_homogeneo AS RESTRICTIVE FOR UPDATE TO authenticated USING (false) WITH CHECK (false);


--
-- Name: trecho_homogeneo_faixa leitor_sem_escrita_upd; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY leitor_sem_escrita_upd ON public.trecho_homogeneo_faixa AS RESTRICTIVE FOR UPDATE TO authenticated USING (false) WITH CHECK (false);


--
-- Name: usina leitor_sem_escrita_upd; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY leitor_sem_escrita_upd ON public.usina AS RESTRICTIVE FOR UPDATE TO authenticated USING (( SELECT public.pode_escrever_tenant() AS pode_escrever_tenant)) WITH CHECK (( SELECT public.pode_escrever_tenant() AS pode_escrever_tenant));


--
-- Name: usina_obra leitor_sem_escrita_upd; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY leitor_sem_escrita_upd ON public.usina_obra AS RESTRICTIVE FOR UPDATE TO authenticated USING ((obra_id IN ( SELECT public.pode_escrever_obra_ids() AS pode_escrever_obra_ids))) WITH CHECK ((obra_id IN ( SELECT public.pode_escrever_obra_ids() AS pode_escrever_obra_ids)));


--
-- Name: levantamento_rap levant_select; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY levant_select ON public.levantamento_rap FOR SELECT USING (((tenant_id = ( SELECT public.current_tenant_id() AS current_tenant_id)) AND (obra_id IN ( SELECT public.user_obra_ids() AS user_obra_ids))));


--
-- Name: levantamento_rap levant_write; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY levant_write ON public.levantamento_rap USING (((tenant_id = ( SELECT public.current_tenant_id() AS current_tenant_id)) AND (obra_id IN ( SELECT public.user_obra_ids() AS user_obra_ids)))) WITH CHECK (((tenant_id = ( SELECT public.current_tenant_id() AS current_tenant_id)) AND (obra_id IN ( SELECT public.user_obra_ids() AS user_obra_ids))));


--
-- Name: levantamento_rap; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.levantamento_rap ENABLE ROW LEVEL SECURITY;

--
-- Name: ligante; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.ligante ENABLE ROW LEVEL SECURITY;

--
-- Name: ligante_ajuste_estoque; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.ligante_ajuste_estoque ENABLE ROW LEVEL SECURITY;

--
-- Name: ligante ligante_read; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY ligante_read ON public.ligante FOR SELECT USING (((auth.role() = 'authenticated'::text) OR (auth.role() = 'anon'::text)));


--
-- Name: limite_aceite; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.limite_aceite ENABLE ROW LEVEL SECURITY;

--
-- Name: limite_aceite limite_aceite_select; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY limite_aceite_select ON public.limite_aceite FOR SELECT USING (((tenant_id = ( SELECT public.current_tenant_id() AS current_tenant_id)) AND ((obra_id IS NULL) OR (obra_id IN ( SELECT public.user_obra_ids() AS user_obra_ids)))));


--
-- Name: limite_aceite limite_aceite_write; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY limite_aceite_write ON public.limite_aceite USING (((tenant_id = ( SELECT public.current_tenant_id() AS current_tenant_id)) AND (((obra_id IS NOT NULL) AND (( SELECT public.is_tenant_admin() AS is_tenant_admin) OR (obra_id IN ( SELECT public.gestor_obra_ids() AS gestor_obra_ids)))) OR ((obra_id IS NULL) AND ( SELECT public.is_tenant_admin() AS is_tenant_admin))))) WITH CHECK (((tenant_id = ( SELECT public.current_tenant_id() AS current_tenant_id)) AND (((obra_id IS NOT NULL) AND (( SELECT public.is_tenant_admin() AS is_tenant_admin) OR (obra_id IN ( SELECT public.gestor_obra_ids() AS gestor_obra_ids)))) OR ((obra_id IS NULL) AND ( SELECT public.is_tenant_admin() AS is_tenant_admin)))));


--
-- Name: limite_campo_regra; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.limite_campo_regra ENABLE ROW LEVEL SECURITY;

--
-- Name: limite_campo_regra limite_campo_regra_select; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY limite_campo_regra_select ON public.limite_campo_regra FOR SELECT TO authenticated USING (true);


--
-- Name: limite_tentativa; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.limite_tentativa ENABLE ROW LEVEL SECURITY;

--
-- Name: local_entrega; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.local_entrega ENABLE ROW LEVEL SECURITY;

--
-- Name: local_entrega local_select; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY local_select ON public.local_entrega FOR SELECT USING (((tenant_id = ( SELECT public.current_tenant_id() AS current_tenant_id)) AND (obra_id IN ( SELECT public.user_obra_ids() AS user_obra_ids))));


--
-- Name: local_entrega local_write; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY local_write ON public.local_entrega USING (((tenant_id = ( SELECT public.current_tenant_id() AS current_tenant_id)) AND (obra_id IN ( SELECT public.user_obra_ids() AS user_obra_ids)))) WITH CHECK (((tenant_id = ( SELECT public.current_tenant_id() AS current_tenant_id)) AND (obra_id IN ( SELECT public.user_obra_ids() AS user_obra_ids))));


--
-- Name: lote_concessao; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.lote_concessao ENABLE ROW LEVEL SECURITY;

--
-- Name: lote_concessao lote_concessao_delete; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY lote_concessao_delete ON public.lote_concessao FOR DELETE USING (((tenant_id = ( SELECT public.current_tenant_id() AS current_tenant_id)) AND (projeto_id IN ( SELECT public.user_project_ids() AS user_project_ids)) AND ( SELECT public.is_tenant_admin() AS is_tenant_admin)));


--
-- Name: lote_concessao lote_concessao_insert; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY lote_concessao_insert ON public.lote_concessao FOR INSERT WITH CHECK (((tenant_id = ( SELECT public.current_tenant_id() AS current_tenant_id)) AND (projeto_id IN ( SELECT public.user_project_ids() AS user_project_ids)) AND ( SELECT public.is_tenant_admin() AS is_tenant_admin)));


--
-- Name: lote_concessao lote_concessao_select; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY lote_concessao_select ON public.lote_concessao FOR SELECT USING (((tenant_id = ( SELECT public.current_tenant_id() AS current_tenant_id)) AND (projeto_id IN ( SELECT public.user_project_ids() AS user_project_ids)) AND (excluido_em IS NULL)));


--
-- Name: lote_concessao lote_concessao_update; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY lote_concessao_update ON public.lote_concessao FOR UPDATE USING (((tenant_id = ( SELECT public.current_tenant_id() AS current_tenant_id)) AND (projeto_id IN ( SELECT public.user_project_ids() AS user_project_ids)) AND ( SELECT public.is_tenant_admin() AS is_tenant_admin))) WITH CHECK (((tenant_id = ( SELECT public.current_tenant_id() AS current_tenant_id)) AND (projeto_id IN ( SELECT public.user_project_ids() AS user_project_ids)) AND ( SELECT public.is_tenant_admin() AS is_tenant_admin)));


--
-- Name: lote_faixa; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.lote_faixa ENABLE ROW LEVEL SECURITY;

--
-- Name: lote_faixa lote_faixa_delete; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY lote_faixa_delete ON public.lote_faixa FOR DELETE USING (((tenant_id = ( SELECT public.current_tenant_id() AS current_tenant_id)) AND (projeto_id IN ( SELECT public.user_project_ids() AS user_project_ids)) AND ( SELECT public.is_tenant_admin() AS is_tenant_admin)));


--
-- Name: lote_faixa lote_faixa_insert; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY lote_faixa_insert ON public.lote_faixa FOR INSERT WITH CHECK (((tenant_id = ( SELECT public.current_tenant_id() AS current_tenant_id)) AND (projeto_id IN ( SELECT public.user_project_ids() AS user_project_ids)) AND ( SELECT public.is_tenant_admin() AS is_tenant_admin)));


--
-- Name: lote_faixa lote_faixa_select; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY lote_faixa_select ON public.lote_faixa FOR SELECT USING (((tenant_id = ( SELECT public.current_tenant_id() AS current_tenant_id)) AND (projeto_id IN ( SELECT public.user_project_ids() AS user_project_ids))));


--
-- Name: lote_faixa lote_faixa_update; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY lote_faixa_update ON public.lote_faixa FOR UPDATE USING (((tenant_id = ( SELECT public.current_tenant_id() AS current_tenant_id)) AND (projeto_id IN ( SELECT public.user_project_ids() AS user_project_ids)) AND ( SELECT public.is_tenant_admin() AS is_tenant_admin))) WITH CHECK (((tenant_id = ( SELECT public.current_tenant_id() AS current_tenant_id)) AND (projeto_id IN ( SELECT public.user_project_ids() AS user_project_ids)) AND ( SELECT public.is_tenant_admin() AS is_tenant_admin)));


--
-- Name: lote_usinagem lote_select; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY lote_select ON public.lote_usinagem FOR SELECT USING (((tenant_id = ( SELECT public.current_tenant_id() AS current_tenant_id)) AND ((obra_id IN ( SELECT public.user_obra_ids() AS user_obra_ids)) OR ((obra_id IS NULL) AND (( SELECT public.is_tenant_admin() AS is_tenant_admin) OR (usina_id IN ( SELECT public.user_usina_ids() AS user_usina_ids)))))));


--
-- Name: lote_usinagem lote_usina_update; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY lote_usina_update ON public.lote_usinagem FOR UPDATE USING (((tenant_id = ( SELECT public.current_tenant_id() AS current_tenant_id)) AND (obra_id IS NULL) AND (( SELECT public.is_tenant_admin() AS is_tenant_admin) OR (usina_id IN ( SELECT public.user_usina_ids() AS user_usina_ids))))) WITH CHECK (((tenant_id = ( SELECT public.current_tenant_id() AS current_tenant_id)) AND (obra_id IS NULL) AND (( SELECT public.is_tenant_admin() AS is_tenant_admin) OR (usina_id IN ( SELECT public.user_usina_ids() AS user_usina_ids)))));


--
-- Name: lote_usinagem; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.lote_usinagem ENABLE ROW LEVEL SECURITY;

--
-- Name: lote_usinagem lote_write; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY lote_write ON public.lote_usinagem USING (((tenant_id = ( SELECT public.current_tenant_id() AS current_tenant_id)) AND (obra_id IN ( SELECT public.user_obra_ids() AS user_obra_ids)))) WITH CHECK (((tenant_id = ( SELECT public.current_tenant_id() AS current_tenant_id)) AND (obra_id IN ( SELECT public.user_obra_ids() AS user_obra_ids))));


--
-- Name: laboratorio_tipo_ensaio lte_select; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY lte_select ON public.laboratorio_tipo_ensaio FOR SELECT USING ((tenant_id = ( SELECT public.current_tenant_id() AS current_tenant_id)));


--
-- Name: laboratorio_tipo_ensaio lte_write; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY lte_write ON public.laboratorio_tipo_ensaio USING (((tenant_id = ( SELECT public.current_tenant_id() AS current_tenant_id)) AND public.fn_laboratorio_gestor())) WITH CHECK (((tenant_id = ( SELECT public.current_tenant_id() AS current_tenant_id)) AND public.fn_laboratorio_gestor()));


--
-- Name: malha_cota; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.malha_cota ENABLE ROW LEVEL SECURITY;

--
-- Name: malha_cota malha_cota_select; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY malha_cota_select ON public.malha_cota FOR SELECT USING (((tenant_id = ( SELECT public.current_tenant_id() AS current_tenant_id)) AND (projeto_id IN ( SELECT public.user_project_ids() AS user_project_ids))));


--
-- Name: malha_cota malha_cota_write; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY malha_cota_write ON public.malha_cota USING (((tenant_id = ( SELECT public.current_tenant_id() AS current_tenant_id)) AND (projeto_id IN ( SELECT public.user_project_ids() AS user_project_ids)) AND ( SELECT public.is_tenant_admin() AS is_tenant_admin))) WITH CHECK (((tenant_id = ( SELECT public.current_tenant_id() AS current_tenant_id)) AND (projeto_id IN ( SELECT public.user_project_ids() AS user_project_ids)) AND ( SELECT public.is_tenant_admin() AS is_tenant_admin)));


--
-- Name: malha_marco; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.malha_marco ENABLE ROW LEVEL SECURITY;

--
-- Name: malha_marco malha_marco_delete; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY malha_marco_delete ON public.malha_marco FOR DELETE USING (((tenant_id = ( SELECT public.current_tenant_id() AS current_tenant_id)) AND (projeto_id IN ( SELECT public.user_project_ids() AS user_project_ids)) AND ( SELECT public.is_tenant_admin() AS is_tenant_admin)));


--
-- Name: malha_marco malha_marco_insert; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY malha_marco_insert ON public.malha_marco FOR INSERT WITH CHECK (((tenant_id = ( SELECT public.current_tenant_id() AS current_tenant_id)) AND (projeto_id IN ( SELECT public.user_project_ids() AS user_project_ids)) AND ( SELECT public.is_tenant_admin() AS is_tenant_admin)));


--
-- Name: malha_marco malha_marco_select; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY malha_marco_select ON public.malha_marco FOR SELECT USING (((tenant_id = ( SELECT public.current_tenant_id() AS current_tenant_id)) AND (projeto_id IN ( SELECT public.user_project_ids() AS user_project_ids))));


--
-- Name: malha_marco malha_marco_update; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY malha_marco_update ON public.malha_marco FOR UPDATE USING (((tenant_id = ( SELECT public.current_tenant_id() AS current_tenant_id)) AND (projeto_id IN ( SELECT public.user_project_ids() AS user_project_ids)) AND ( SELECT public.is_tenant_admin() AS is_tenant_admin))) WITH CHECK (((tenant_id = ( SELECT public.current_tenant_id() AS current_tenant_id)) AND (projeto_id IN ( SELECT public.user_project_ids() AS user_project_ids)) AND ( SELECT public.is_tenant_admin() AS is_tenant_admin)));


--
-- Name: material_petreo_padrao; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.material_petreo_padrao ENABLE ROW LEVEL SECURITY;

--
-- Name: material_petreo_padrao material_petreo_padrao_read; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY material_petreo_padrao_read ON public.material_petreo_padrao FOR SELECT USING (((auth.role() = 'authenticated'::text) OR (auth.role() = 'anon'::text)));


--
-- Name: projeto_membership membership_admin_write; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY membership_admin_write ON public.projeto_membership USING ((( SELECT public.is_tenant_admin() AS is_tenant_admin) AND public.membership_in_tenant(user_id, projeto_id))) WITH CHECK ((( SELECT public.is_tenant_admin() AS is_tenant_admin) AND public.membership_in_tenant(user_id, projeto_id)));


--
-- Name: projeto_membership membership_select; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY membership_select ON public.projeto_membership FOR SELECT USING ((EXISTS ( SELECT 1
   FROM public.app_user u
  WHERE ((u.id = projeto_membership.user_id) AND (u.tenant_id = ( SELECT public.current_tenant_id() AS current_tenant_id))))));


--
-- Name: nota_fiscal nf_select; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY nf_select ON public.nota_fiscal FOR SELECT USING (((tenant_id = ( SELECT public.current_tenant_id() AS current_tenant_id)) AND (obra_id IN ( SELECT public.user_obra_ids() AS user_obra_ids))));


--
-- Name: nota_fiscal nf_write; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY nf_write ON public.nota_fiscal USING (((tenant_id = ( SELECT public.current_tenant_id() AS current_tenant_id)) AND (obra_id IN ( SELECT public.user_obra_ids() AS user_obra_ids)))) WITH CHECK (((tenant_id = ( SELECT public.current_tenant_id() AS current_tenant_id)) AND (obra_id IN ( SELECT public.user_obra_ids() AS user_obra_ids))));


--
-- Name: nota_fiscal; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.nota_fiscal ENABLE ROW LEVEL SECURITY;

--
-- Name: obra; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.obra ENABLE ROW LEVEL SECURITY;

--
-- Name: obra obra_delete; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY obra_delete ON public.obra FOR DELETE USING (((tenant_id = ( SELECT public.current_tenant_id() AS current_tenant_id)) AND (projeto_id IN ( SELECT public.user_project_ids() AS user_project_ids)) AND ( SELECT public.is_tenant_admin() AS is_tenant_admin)));


--
-- Name: obra_empreiteira; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.obra_empreiteira ENABLE ROW LEVEL SECURITY;

--
-- Name: obra_faixa; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.obra_faixa ENABLE ROW LEVEL SECURITY;

--
-- Name: obra_faixa obra_faixa_delete; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY obra_faixa_delete ON public.obra_faixa FOR DELETE USING (((tenant_id = ( SELECT public.current_tenant_id() AS current_tenant_id)) AND (projeto_id IN ( SELECT public.user_project_ids() AS user_project_ids)) AND ( SELECT public.is_tenant_admin() AS is_tenant_admin)));


--
-- Name: obra_faixa obra_faixa_insert; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY obra_faixa_insert ON public.obra_faixa FOR INSERT WITH CHECK (((tenant_id = ( SELECT public.current_tenant_id() AS current_tenant_id)) AND (projeto_id IN ( SELECT public.user_project_ids() AS user_project_ids)) AND ( SELECT public.is_tenant_admin() AS is_tenant_admin)));


--
-- Name: obra_faixa obra_faixa_select; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY obra_faixa_select ON public.obra_faixa FOR SELECT USING (((tenant_id = ( SELECT public.current_tenant_id() AS current_tenant_id)) AND (projeto_id IN ( SELECT public.user_project_ids() AS user_project_ids))));


--
-- Name: obra_faixa obra_faixa_update; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY obra_faixa_update ON public.obra_faixa FOR UPDATE USING (((tenant_id = ( SELECT public.current_tenant_id() AS current_tenant_id)) AND (projeto_id IN ( SELECT public.user_project_ids() AS user_project_ids)) AND ( SELECT public.is_tenant_admin() AS is_tenant_admin))) WITH CHECK (((tenant_id = ( SELECT public.current_tenant_id() AS current_tenant_id)) AND (projeto_id IN ( SELECT public.user_project_ids() AS user_project_ids)) AND ( SELECT public.is_tenant_admin() AS is_tenant_admin)));


--
-- Name: obra obra_insert; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY obra_insert ON public.obra FOR INSERT WITH CHECK (((tenant_id = ( SELECT public.current_tenant_id() AS current_tenant_id)) AND (projeto_id IN ( SELECT public.user_project_ids() AS user_project_ids)) AND ( SELECT public.is_tenant_admin() AS is_tenant_admin)));


--
-- Name: obra_laboratorio; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.obra_laboratorio ENABLE ROW LEVEL SECURITY;

--
-- Name: obra_nome_backup_t210; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.obra_nome_backup_t210 ENABLE ROW LEVEL SECURITY;

--
-- Name: obra_nome_backup_t211; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.obra_nome_backup_t211 ENABLE ROW LEVEL SECURITY;

--
-- Name: obra_nome_backup_t282; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.obra_nome_backup_t282 ENABLE ROW LEVEL SECURITY;

--
-- Name: obra obra_select; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY obra_select ON public.obra FOR SELECT USING (((tenant_id = ( SELECT public.current_tenant_id() AS current_tenant_id)) AND (projeto_id IN ( SELECT public.user_project_ids() AS user_project_ids)) AND (excluido_em IS NULL)));


--
-- Name: obra obra_update; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY obra_update ON public.obra FOR UPDATE USING (((tenant_id = ( SELECT public.current_tenant_id() AS current_tenant_id)) AND (projeto_id IN ( SELECT public.user_project_ids() AS user_project_ids)) AND ( SELECT public.is_tenant_admin() AS is_tenant_admin))) WITH CHECK (((tenant_id = ( SELECT public.current_tenant_id() AS current_tenant_id)) AND (projeto_id IN ( SELECT public.user_project_ids() AS user_project_ids)) AND ( SELECT public.is_tenant_admin() AS is_tenant_admin)));


--
-- Name: obra_empreiteira oe_manage; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY oe_manage ON public.obra_empreiteira USING (((tenant_id = ( SELECT public.current_tenant_id() AS current_tenant_id)) AND (obra_id IN ( SELECT public.user_obra_ids() AS user_obra_ids)) AND (( SELECT public.is_tenant_admin() AS is_tenant_admin) OR (obra_id IN ( SELECT public.gestor_obra_ids() AS gestor_obra_ids))))) WITH CHECK (((tenant_id = ( SELECT public.current_tenant_id() AS current_tenant_id)) AND (obra_id IN ( SELECT public.user_obra_ids() AS user_obra_ids)) AND (( SELECT public.is_tenant_admin() AS is_tenant_admin) OR (obra_id IN ( SELECT public.gestor_obra_ids() AS gestor_obra_ids))) AND (EXISTS ( SELECT 1
   FROM public.empreiteira e
  WHERE ((e.id = obra_empreiteira.empreiteira_id) AND (e.tenant_id = ( SELECT public.current_tenant_id() AS current_tenant_id)) AND (e.excluido_em IS NULL))))));


--
-- Name: obra_empreiteira oe_select; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY oe_select ON public.obra_empreiteira FOR SELECT USING (((tenant_id = ( SELECT public.current_tenant_id() AS current_tenant_id)) AND (obra_id IN ( SELECT public.user_obra_ids() AS user_obra_ids)) AND (excluido_em IS NULL)));


--
-- Name: obra_laboratorio ol_manage; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY ol_manage ON public.obra_laboratorio USING (((tenant_id = ( SELECT public.current_tenant_id() AS current_tenant_id)) AND (obra_id IN ( SELECT public.user_obra_ids() AS user_obra_ids)) AND (( SELECT public.is_tenant_admin() AS is_tenant_admin) OR (obra_id IN ( SELECT public.gestor_obra_ids() AS gestor_obra_ids))))) WITH CHECK (((tenant_id = ( SELECT public.current_tenant_id() AS current_tenant_id)) AND (obra_id IN ( SELECT public.user_obra_ids() AS user_obra_ids)) AND (( SELECT public.is_tenant_admin() AS is_tenant_admin) OR (obra_id IN ( SELECT public.gestor_obra_ids() AS gestor_obra_ids)))));


--
-- Name: obra_laboratorio ol_select; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY ol_select ON public.obra_laboratorio FOR SELECT USING (((tenant_id = ( SELECT public.current_tenant_id() AS current_tenant_id)) AND (obra_id IN ( SELECT public.user_obra_ids() AS user_obra_ids)) AND (excluido_em IS NULL)));


--
-- Name: pavimento_camada pav_camada_select; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY pav_camada_select ON public.pavimento_camada FOR SELECT USING (((tenant_id = ( SELECT public.current_tenant_id() AS current_tenant_id)) AND (obra_id IN ( SELECT public.user_obra_ids() AS user_obra_ids))));


--
-- Name: pavimento_camada_tipo pav_camada_tipo_select; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY pav_camada_tipo_select ON public.pavimento_camada_tipo FOR SELECT USING ((tenant_id = ( SELECT public.current_tenant_id() AS current_tenant_id)));


--
-- Name: pavimento_camada_tipo pav_camada_tipo_write; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY pav_camada_tipo_write ON public.pavimento_camada_tipo USING (((tenant_id = ( SELECT public.current_tenant_id() AS current_tenant_id)) AND ( SELECT public.is_tenant_admin() AS is_tenant_admin))) WITH CHECK (((tenant_id = ( SELECT public.current_tenant_id() AS current_tenant_id)) AND ( SELECT public.is_tenant_admin() AS is_tenant_admin)));


--
-- Name: pavimento_camada pav_camada_write; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY pav_camada_write ON public.pavimento_camada USING (((tenant_id = ( SELECT public.current_tenant_id() AS current_tenant_id)) AND (obra_id IN ( SELECT public.user_obra_ids() AS user_obra_ids)))) WITH CHECK (((tenant_id = ( SELECT public.current_tenant_id() AS current_tenant_id)) AND (obra_id IN ( SELECT public.user_obra_ids() AS user_obra_ids))));


--
-- Name: pavimento_dimensionamento pav_dim_select; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY pav_dim_select ON public.pavimento_dimensionamento FOR SELECT USING (((tenant_id = ( SELECT public.current_tenant_id() AS current_tenant_id)) AND (obra_id IN ( SELECT public.user_obra_ids() AS user_obra_ids))));


--
-- Name: pavimento_dimensionamento pav_dim_write; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY pav_dim_write ON public.pavimento_dimensionamento USING (((tenant_id = ( SELECT public.current_tenant_id() AS current_tenant_id)) AND (obra_id IN ( SELECT public.user_obra_ids() AS user_obra_ids)))) WITH CHECK (((tenant_id = ( SELECT public.current_tenant_id() AS current_tenant_id)) AND (obra_id IN ( SELECT public.user_obra_ids() AS user_obra_ids))));


--
-- Name: pavimento_camada; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.pavimento_camada ENABLE ROW LEVEL SECURITY;

--
-- Name: pavimento_camada_tipo; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.pavimento_camada_tipo ENABLE ROW LEVEL SECURITY;

--
-- Name: pavimento_dimensionamento; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.pavimento_dimensionamento ENABLE ROW LEVEL SECURITY;

--
-- Name: plano_controle_tecnologico pct_select; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY pct_select ON public.plano_controle_tecnologico FOR SELECT USING (((tenant_id = ( SELECT public.current_tenant_id() AS current_tenant_id)) AND ((obra_id IS NULL) OR (obra_id IN ( SELECT public.user_obra_ids() AS user_obra_ids)))));


--
-- Name: plano_controle_tecnologico pct_write; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY pct_write ON public.plano_controle_tecnologico USING (((tenant_id = ( SELECT public.current_tenant_id() AS current_tenant_id)) AND (((obra_id IS NULL) AND ( SELECT public.is_tenant_admin() AS is_tenant_admin)) OR ((obra_id IS NOT NULL) AND (( SELECT public.is_tenant_admin() AS is_tenant_admin) OR (obra_id IN ( SELECT public.gestor_obra_ids() AS gestor_obra_ids))))))) WITH CHECK (((tenant_id = ( SELECT public.current_tenant_id() AS current_tenant_id)) AND (((obra_id IS NULL) AND ( SELECT public.is_tenant_admin() AS is_tenant_admin)) OR ((obra_id IS NOT NULL) AND (( SELECT public.is_tenant_admin() AS is_tenant_admin) OR (obra_id IN ( SELECT public.gestor_obra_ids() AS gestor_obra_ids)))))));


--
-- Name: projeto_dosagem_componente pdc_select; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY pdc_select ON public.projeto_dosagem_componente FOR SELECT USING (((tenant_id = ( SELECT public.current_tenant_id() AS current_tenant_id)) AND (EXISTS ( SELECT 1
   FROM public.projeto_dosagem d
  WHERE ((d.id = projeto_dosagem_componente.dosagem_id) AND (d.project_id IN ( SELECT public.user_project_ids() AS user_project_ids)))))));


--
-- Name: projeto_dosagem_componente pdc_write; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY pdc_write ON public.projeto_dosagem_componente USING (((tenant_id = ( SELECT public.current_tenant_id() AS current_tenant_id)) AND (EXISTS ( SELECT 1
   FROM public.projeto_dosagem d
  WHERE ((d.id = projeto_dosagem_componente.dosagem_id) AND (d.project_id IN ( SELECT public.user_project_ids() AS user_project_ids))))))) WITH CHECK (((tenant_id = ( SELECT public.current_tenant_id() AS current_tenant_id)) AND (EXISTS ( SELECT 1
   FROM public.projeto_dosagem d
  WHERE ((d.id = projeto_dosagem_componente.dosagem_id) AND (d.project_id IN ( SELECT public.user_project_ids() AS user_project_ids)))))));


--
-- Name: projeto_dosagem_curva pdcurva_select; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY pdcurva_select ON public.projeto_dosagem_curva FOR SELECT USING (((tenant_id = ( SELECT public.current_tenant_id() AS current_tenant_id)) AND (EXISTS ( SELECT 1
   FROM public.projeto_dosagem d
  WHERE ((d.id = projeto_dosagem_curva.dosagem_id) AND (d.project_id IN ( SELECT public.user_project_ids() AS user_project_ids)))))));


--
-- Name: projeto_dosagem_curva pdcurva_write; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY pdcurva_write ON public.projeto_dosagem_curva USING (((tenant_id = ( SELECT public.current_tenant_id() AS current_tenant_id)) AND (EXISTS ( SELECT 1
   FROM public.projeto_dosagem d
  WHERE ((d.id = projeto_dosagem_curva.dosagem_id) AND (d.project_id IN ( SELECT public.user_project_ids() AS user_project_ids))))))) WITH CHECK (((tenant_id = ( SELECT public.current_tenant_id() AS current_tenant_id)) AND (EXISTS ( SELECT 1
   FROM public.projeto_dosagem d
  WHERE ((d.id = projeto_dosagem_curva.dosagem_id) AND (d.project_id IN ( SELECT public.user_project_ids() AS user_project_ids)))))));


--
-- Name: producao_etapa pe_select; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY pe_select ON public.producao_etapa FOR SELECT USING (((tenant_id = ( SELECT public.current_tenant_id() AS current_tenant_id)) AND (obra_id IN ( SELECT public.user_obra_ids() AS user_obra_ids)) AND (excluido_em IS NULL)));


--
-- Name: producao_etapa pe_write; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY pe_write ON public.producao_etapa USING (((tenant_id = ( SELECT public.current_tenant_id() AS current_tenant_id)) AND (obra_id IN ( SELECT public.user_obra_ids() AS user_obra_ids)) AND (excluido_em IS NULL))) WITH CHECK (((tenant_id = ( SELECT public.current_tenant_id() AS current_tenant_id)) AND (obra_id IN ( SELECT public.user_obra_ids() AS user_obra_ids))));


--
-- Name: periodo_medicao; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.periodo_medicao ENABLE ROW LEVEL SECURITY;

--
-- Name: estoque_pilha pilha_select; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY pilha_select ON public.estoque_pilha FOR SELECT USING (((tenant_id = ( SELECT public.current_tenant_id() AS current_tenant_id)) AND (obra_id IN ( SELECT public.user_obra_ids() AS user_obra_ids)) AND (excluido_em IS NULL)));


--
-- Name: estoque_pilha pilha_write; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY pilha_write ON public.estoque_pilha USING (((tenant_id = ( SELECT public.current_tenant_id() AS current_tenant_id)) AND (obra_id IN ( SELECT public.user_obra_ids() AS user_obra_ids)))) WITH CHECK (((tenant_id = ( SELECT public.current_tenant_id() AS current_tenant_id)) AND (obra_id IN ( SELECT public.user_obra_ids() AS user_obra_ids))));


--
-- Name: plano_controle_tecnologico; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.plano_controle_tecnologico ENABLE ROW LEVEL SECURITY;

--
-- Name: plano_qualidade_meta; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.plano_qualidade_meta ENABLE ROW LEVEL SECURITY;

--
-- Name: platform_admin; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.platform_admin ENABLE ROW LEVEL SECURITY;

--
-- Name: platform_assuncao; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.platform_assuncao ENABLE ROW LEVEL SECURITY;

--
-- Name: platform_assuncao platform_assuncao_select; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY platform_assuncao_select ON public.platform_assuncao FOR SELECT TO authenticated USING ((( SELECT public.is_platform_admin() AS is_platform_admin) OR ((tenant_id = ( SELECT public.current_tenant_id() AS current_tenant_id)) AND ( SELECT public.is_tenant_admin() AS is_tenant_admin))));


--
-- Name: periodo_medicao pm_insert; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY pm_insert ON public.periodo_medicao FOR INSERT WITH CHECK (((tenant_id = ( SELECT public.current_tenant_id() AS current_tenant_id)) AND (obra_id IN ( SELECT public.user_obra_ids() AS user_obra_ids)) AND (( SELECT public.is_tenant_admin() AS is_tenant_admin) OR (obra_id IN ( SELECT public.gestor_obra_ids() AS gestor_obra_ids)))));


--
-- Name: periodo_medicao pm_select; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY pm_select ON public.periodo_medicao FOR SELECT USING (((tenant_id = ( SELECT public.current_tenant_id() AS current_tenant_id)) AND (obra_id IN ( SELECT public.user_obra_ids() AS user_obra_ids)) AND (excluido_em IS NULL)));


--
-- Name: periodo_medicao pm_update; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY pm_update ON public.periodo_medicao FOR UPDATE USING (((tenant_id = ( SELECT public.current_tenant_id() AS current_tenant_id)) AND (obra_id IN ( SELECT public.user_obra_ids() AS user_obra_ids)) AND (( SELECT public.is_tenant_admin() AS is_tenant_admin) OR (obra_id IN ( SELECT public.gestor_obra_ids() AS gestor_obra_ids))))) WITH CHECK (((tenant_id = ( SELECT public.current_tenant_id() AS current_tenant_id)) AND (obra_id IN ( SELECT public.user_obra_ids() AS user_obra_ids)) AND (( SELECT public.is_tenant_admin() AS is_tenant_admin) OR (obra_id IN ( SELECT public.gestor_obra_ids() AS gestor_obra_ids)))));


--
-- Name: ponto_coleta; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.ponto_coleta ENABLE ROW LEVEL SECURITY;

--
-- Name: ponto_coleta_camada; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.ponto_coleta_camada ENABLE ROW LEVEL SECURITY;

--
-- Name: ponto_coleta_camada ponto_coleta_camada_select; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY ponto_coleta_camada_select ON public.ponto_coleta_camada FOR SELECT USING (((tenant_id = ( SELECT public.current_tenant_id() AS current_tenant_id)) AND (excluido_em IS NULL)));


--
-- Name: ponto_coleta_camada ponto_coleta_camada_write; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY ponto_coleta_camada_write ON public.ponto_coleta_camada USING ((tenant_id = ( SELECT public.current_tenant_id() AS current_tenant_id))) WITH CHECK ((tenant_id = ( SELECT public.current_tenant_id() AS current_tenant_id)));


--
-- Name: ponto_coleta_foto; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.ponto_coleta_foto ENABLE ROW LEVEL SECURITY;

--
-- Name: ponto_coleta_foto ponto_coleta_foto_insert; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY ponto_coleta_foto_insert ON public.ponto_coleta_foto FOR INSERT WITH CHECK ((tenant_id = ( SELECT public.current_tenant_id() AS current_tenant_id)));


--
-- Name: ponto_coleta_foto ponto_coleta_foto_select; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY ponto_coleta_foto_select ON public.ponto_coleta_foto FOR SELECT USING ((tenant_id = ( SELECT public.current_tenant_id() AS current_tenant_id)));


--
-- Name: ponto_coleta ponto_coleta_select; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY ponto_coleta_select ON public.ponto_coleta FOR SELECT USING (((tenant_id = ( SELECT public.current_tenant_id() AS current_tenant_id)) AND (excluido_em IS NULL)));


--
-- Name: ponto_coleta ponto_coleta_write; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY ponto_coleta_write ON public.ponto_coleta USING ((tenant_id = ( SELECT public.current_tenant_id() AS current_tenant_id))) WITH CHECK ((tenant_id = ( SELECT public.current_tenant_id() AS current_tenant_id)));


--
-- Name: plano_qualidade_meta pqm_select; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY pqm_select ON public.plano_qualidade_meta FOR SELECT USING (((tenant_id = ( SELECT public.current_tenant_id() AS current_tenant_id)) AND (obra_id IN ( SELECT public.user_obra_ids() AS user_obra_ids))));


--
-- Name: plano_qualidade_meta pqm_write; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY pqm_write ON public.plano_qualidade_meta USING (((tenant_id = ( SELECT public.current_tenant_id() AS current_tenant_id)) AND (obra_id IN ( SELECT public.user_obra_ids() AS user_obra_ids)))) WITH CHECK (((tenant_id = ( SELECT public.current_tenant_id() AS current_tenant_id)) AND (obra_id IN ( SELECT public.user_obra_ids() AS user_obra_ids))));


--
-- Name: producao_etapa; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.producao_etapa ENABLE ROW LEVEL SECURITY;

--
-- Name: projeto; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.projeto ENABLE ROW LEVEL SECURITY;

--
-- Name: projeto projeto_delete; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY projeto_delete ON public.projeto FOR DELETE USING (((tenant_id = ( SELECT public.current_tenant_id() AS current_tenant_id)) AND ( SELECT public.is_tenant_admin() AS is_tenant_admin)));


--
-- Name: projeto_dosagem; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.projeto_dosagem ENABLE ROW LEVEL SECURITY;

--
-- Name: projeto_dosagem_componente; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.projeto_dosagem_componente ENABLE ROW LEVEL SECURITY;

--
-- Name: projeto_dosagem_curva; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.projeto_dosagem_curva ENABLE ROW LEVEL SECURITY;

--
-- Name: projeto projeto_insert; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY projeto_insert ON public.projeto FOR INSERT WITH CHECK (((tenant_id = ( SELECT public.current_tenant_id() AS current_tenant_id)) AND ( SELECT public.is_tenant_admin() AS is_tenant_admin)));


--
-- Name: projeto_membership; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.projeto_membership ENABLE ROW LEVEL SECURITY;

--
-- Name: projeto projeto_select; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY projeto_select ON public.projeto FOR SELECT USING (((excluido_em IS NULL) AND (tenant_id = ( SELECT public.current_tenant_id() AS current_tenant_id)) AND (id IN ( SELECT public.user_project_ids() AS user_project_ids))));


--
-- Name: projeto projeto_update; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY projeto_update ON public.projeto FOR UPDATE USING (((tenant_id = ( SELECT public.current_tenant_id() AS current_tenant_id)) AND ( SELECT public.is_tenant_admin() AS is_tenant_admin))) WITH CHECK (((tenant_id = ( SELECT public.current_tenant_id() AS current_tenant_id)) AND ( SELECT public.is_tenant_admin() AS is_tenant_admin)));


--
-- Name: rap_ajuste_estoque rae_select; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY rae_select ON public.rap_ajuste_estoque FOR SELECT USING (((tenant_id = ( SELECT public.current_tenant_id() AS current_tenant_id)) AND (obra_id IN ( SELECT public.user_obra_ids() AS user_obra_ids))));


--
-- Name: rap_ajuste_estoque rae_write; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY rae_write ON public.rap_ajuste_estoque USING (((tenant_id = ( SELECT public.current_tenant_id() AS current_tenant_id)) AND (obra_id IN ( SELECT public.user_obra_ids() AS user_obra_ids)) AND (( SELECT public.is_tenant_admin() AS is_tenant_admin) OR (obra_id IN ( SELECT public.gestor_obra_ids() AS gestor_obra_ids))))) WITH CHECK (((tenant_id = ( SELECT public.current_tenant_id() AS current_tenant_id)) AND (obra_id IN ( SELECT public.user_obra_ids() AS user_obra_ids)) AND (( SELECT public.is_tenant_admin() AS is_tenant_admin) OR (obra_id IN ( SELECT public.gestor_obra_ids() AS gestor_obra_ids)))));


--
-- Name: rap_ajuste_estoque; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.rap_ajuste_estoque ENABLE ROW LEVEL SECURITY;

--
-- Name: recalculo_job; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.recalculo_job ENABLE ROW LEVEL SECURITY;

--
-- Name: recalculo_job recalculo_job_insert; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY recalculo_job_insert ON public.recalculo_job FOR INSERT WITH CHECK (((tenant_id = ( SELECT public.current_tenant_id() AS current_tenant_id)) AND (( SELECT public.is_tenant_admin() AS is_tenant_admin) OR ( SELECT public.is_platform_admin() AS is_platform_admin))));


--
-- Name: recalculo_job recalculo_job_select; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY recalculo_job_select ON public.recalculo_job FOR SELECT USING (((tenant_id = ( SELECT public.current_tenant_id() AS current_tenant_id)) AND (( SELECT public.is_tenant_admin() AS is_tenant_admin) OR ( SELECT public.is_platform_admin() AS is_platform_admin))));


--
-- Name: rota_transporte rota_select; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY rota_select ON public.rota_transporte FOR SELECT USING (((tenant_id = ( SELECT public.current_tenant_id() AS current_tenant_id)) AND (obra_id IN ( SELECT public.user_obra_ids() AS user_obra_ids))));


--
-- Name: rota_transporte; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.rota_transporte ENABLE ROW LEVEL SECURITY;

--
-- Name: rota_transporte rota_write; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY rota_write ON public.rota_transporte USING (((tenant_id = ( SELECT public.current_tenant_id() AS current_tenant_id)) AND (obra_id IN ( SELECT public.user_obra_ids() AS user_obra_ids)))) WITH CHECK (((tenant_id = ( SELECT public.current_tenant_id() AS current_tenant_id)) AND (obra_id IN ( SELECT public.user_obra_ids() AS user_obra_ids))));


--
-- Name: saida_carga; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.saida_carga ENABLE ROW LEVEL SECURITY;

--
-- Name: saida_carga_motorista; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.saida_carga_motorista ENABLE ROW LEVEL SECURITY;

--
-- Name: saida_carga_motorista saida_carga_motorista_select; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY saida_carga_motorista_select ON public.saida_carga_motorista FOR SELECT USING (((tenant_id = ( SELECT public.current_tenant_id() AS current_tenant_id)) AND (public.pode_ver_motorista_obra(obra_id) OR public.pode_registrar_saida(usina_id))));


--
-- Name: saida_carga saida_carga_select; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY saida_carga_select ON public.saida_carga FOR SELECT USING (((tenant_id = ( SELECT public.current_tenant_id() AS current_tenant_id)) AND (( SELECT public.is_tenant_admin() AS is_tenant_admin) OR (usina_id IN ( SELECT public.user_usina_ids() AS user_usina_ids)))));


--
-- Name: spot_check_acesso sca_manage; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY sca_manage ON public.spot_check_acesso USING (((tenant_id = ( SELECT public.current_tenant_id() AS current_tenant_id)) AND (obra_id IN ( SELECT public.user_obra_ids() AS user_obra_ids)) AND (( SELECT public.is_tenant_admin() AS is_tenant_admin) OR (obra_id IN ( SELECT public.gestor_obra_ids() AS gestor_obra_ids))))) WITH CHECK (((tenant_id = ( SELECT public.current_tenant_id() AS current_tenant_id)) AND (obra_id IN ( SELECT public.user_obra_ids() AS user_obra_ids)) AND (( SELECT public.is_tenant_admin() AS is_tenant_admin) OR (obra_id IN ( SELECT public.gestor_obra_ids() AS gestor_obra_ids)))));


--
-- Name: spot_check_acesso sca_select; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY sca_select ON public.spot_check_acesso FOR SELECT USING (((tenant_id = ( SELECT public.current_tenant_id() AS current_tenant_id)) AND ((user_id = ( SELECT auth.uid() AS uid)) OR (obra_id IN ( SELECT public.user_obra_ids() AS user_obra_ids))) AND (excluido_em IS NULL)));


--
-- Name: segmento; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.segmento ENABLE ROW LEVEL SECURITY;

--
-- Name: segmento segmento_select; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY segmento_select ON public.segmento FOR SELECT USING (((tenant_id = ( SELECT public.current_tenant_id() AS current_tenant_id)) AND (obra_id IN ( SELECT public.user_obra_ids() AS user_obra_ids)) AND (excluido_em IS NULL)));


--
-- Name: segmento segmento_write; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY segmento_write ON public.segmento USING (((tenant_id = ( SELECT public.current_tenant_id() AS current_tenant_id)) AND (obra_id IN ( SELECT public.user_obra_ids() AS user_obra_ids)) AND ( SELECT public.is_tenant_admin() AS is_tenant_admin))) WITH CHECK (((tenant_id = ( SELECT public.current_tenant_id() AS current_tenant_id)) AND (obra_id IN ( SELECT public.user_obra_ids() AS user_obra_ids)) AND ( SELECT public.is_tenant_admin() AS is_tenant_admin)));


--
-- Name: sondagem; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.sondagem ENABLE ROW LEVEL SECURITY;

--
-- Name: sondagem_anexo; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.sondagem_anexo ENABLE ROW LEVEL SECURITY;

--
-- Name: sondagem_anexo sondagem_anexo_delete; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY sondagem_anexo_delete ON public.sondagem_anexo FOR DELETE USING (((tenant_id = ( SELECT public.current_tenant_id() AS current_tenant_id)) AND (projeto_id IN ( SELECT public.user_project_ids() AS user_project_ids)) AND ( SELECT public.is_tenant_admin() AS is_tenant_admin)));


--
-- Name: sondagem_anexo sondagem_anexo_insert; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY sondagem_anexo_insert ON public.sondagem_anexo FOR INSERT WITH CHECK (((tenant_id = ( SELECT public.current_tenant_id() AS current_tenant_id)) AND (projeto_id IN ( SELECT public.user_project_ids() AS user_project_ids))));


--
-- Name: sondagem_anexo sondagem_anexo_select; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY sondagem_anexo_select ON public.sondagem_anexo FOR SELECT USING (((tenant_id = ( SELECT public.current_tenant_id() AS current_tenant_id)) AND (projeto_id IN ( SELECT public.user_project_ids() AS user_project_ids))));


--
-- Name: sondagem_anexo sondagem_anexo_update; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY sondagem_anexo_update ON public.sondagem_anexo FOR UPDATE USING (((tenant_id = ( SELECT public.current_tenant_id() AS current_tenant_id)) AND (projeto_id IN ( SELECT public.user_project_ids() AS user_project_ids)))) WITH CHECK (((tenant_id = ( SELECT public.current_tenant_id() AS current_tenant_id)) AND (projeto_id IN ( SELECT public.user_project_ids() AS user_project_ids))));


--
-- Name: sondagem_camada; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.sondagem_camada ENABLE ROW LEVEL SECURITY;

--
-- Name: sondagem_camada sondagem_camada_delete; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY sondagem_camada_delete ON public.sondagem_camada FOR DELETE USING (((tenant_id = ( SELECT public.current_tenant_id() AS current_tenant_id)) AND (projeto_id IN ( SELECT public.user_project_ids() AS user_project_ids)) AND ( SELECT public.is_tenant_admin() AS is_tenant_admin)));


--
-- Name: sondagem_camada sondagem_camada_insert; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY sondagem_camada_insert ON public.sondagem_camada FOR INSERT WITH CHECK (((tenant_id = ( SELECT public.current_tenant_id() AS current_tenant_id)) AND (projeto_id IN ( SELECT public.user_project_ids() AS user_project_ids))));


--
-- Name: sondagem_camada sondagem_camada_select; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY sondagem_camada_select ON public.sondagem_camada FOR SELECT USING (((tenant_id = ( SELECT public.current_tenant_id() AS current_tenant_id)) AND (projeto_id IN ( SELECT public.user_project_ids() AS user_project_ids))));


--
-- Name: sondagem_camada sondagem_camada_update; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY sondagem_camada_update ON public.sondagem_camada FOR UPDATE USING (((tenant_id = ( SELECT public.current_tenant_id() AS current_tenant_id)) AND (projeto_id IN ( SELECT public.user_project_ids() AS user_project_ids)))) WITH CHECK (((tenant_id = ( SELECT public.current_tenant_id() AS current_tenant_id)) AND (projeto_id IN ( SELECT public.user_project_ids() AS user_project_ids))));


--
-- Name: sondagem_dcp; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.sondagem_dcp ENABLE ROW LEVEL SECURITY;

--
-- Name: sondagem_dcp sondagem_dcp_delete; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY sondagem_dcp_delete ON public.sondagem_dcp FOR DELETE USING (((tenant_id = ( SELECT public.current_tenant_id() AS current_tenant_id)) AND (projeto_id IN ( SELECT public.user_project_ids() AS user_project_ids)) AND ( SELECT public.is_tenant_admin() AS is_tenant_admin)));


--
-- Name: sondagem_dcp sondagem_dcp_insert; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY sondagem_dcp_insert ON public.sondagem_dcp FOR INSERT WITH CHECK (((tenant_id = ( SELECT public.current_tenant_id() AS current_tenant_id)) AND (projeto_id IN ( SELECT public.user_project_ids() AS user_project_ids))));


--
-- Name: sondagem_dcp sondagem_dcp_select; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY sondagem_dcp_select ON public.sondagem_dcp FOR SELECT USING (((tenant_id = ( SELECT public.current_tenant_id() AS current_tenant_id)) AND (projeto_id IN ( SELECT public.user_project_ids() AS user_project_ids))));


--
-- Name: sondagem_dcp sondagem_dcp_update; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY sondagem_dcp_update ON public.sondagem_dcp FOR UPDATE USING (((tenant_id = ( SELECT public.current_tenant_id() AS current_tenant_id)) AND (projeto_id IN ( SELECT public.user_project_ids() AS user_project_ids)))) WITH CHECK (((tenant_id = ( SELECT public.current_tenant_id() AS current_tenant_id)) AND (projeto_id IN ( SELECT public.user_project_ids() AS user_project_ids))));


--
-- Name: sondagem sondagem_delete; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY sondagem_delete ON public.sondagem FOR DELETE USING (((tenant_id = ( SELECT public.current_tenant_id() AS current_tenant_id)) AND (projeto_id IN ( SELECT public.user_project_ids() AS user_project_ids)) AND ( SELECT public.is_tenant_admin() AS is_tenant_admin)));


--
-- Name: sondagem sondagem_insert; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY sondagem_insert ON public.sondagem FOR INSERT WITH CHECK (((tenant_id = ( SELECT public.current_tenant_id() AS current_tenant_id)) AND (projeto_id IN ( SELECT public.user_project_ids() AS user_project_ids))));


--
-- Name: sondagem_lavagem; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.sondagem_lavagem ENABLE ROW LEVEL SECURITY;

--
-- Name: sondagem_lavagem sondagem_lavagem_delete; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY sondagem_lavagem_delete ON public.sondagem_lavagem FOR DELETE USING (((tenant_id = ( SELECT public.current_tenant_id() AS current_tenant_id)) AND (projeto_id IN ( SELECT public.user_project_ids() AS user_project_ids)) AND ( SELECT public.is_tenant_admin() AS is_tenant_admin)));


--
-- Name: sondagem_lavagem sondagem_lavagem_insert; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY sondagem_lavagem_insert ON public.sondagem_lavagem FOR INSERT WITH CHECK (((tenant_id = ( SELECT public.current_tenant_id() AS current_tenant_id)) AND (projeto_id IN ( SELECT public.user_project_ids() AS user_project_ids))));


--
-- Name: sondagem_lavagem sondagem_lavagem_select; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY sondagem_lavagem_select ON public.sondagem_lavagem FOR SELECT USING (((tenant_id = ( SELECT public.current_tenant_id() AS current_tenant_id)) AND (projeto_id IN ( SELECT public.user_project_ids() AS user_project_ids))));


--
-- Name: sondagem_lavagem sondagem_lavagem_update; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY sondagem_lavagem_update ON public.sondagem_lavagem FOR UPDATE USING (((tenant_id = ( SELECT public.current_tenant_id() AS current_tenant_id)) AND (projeto_id IN ( SELECT public.user_project_ids() AS user_project_ids)))) WITH CHECK (((tenant_id = ( SELECT public.current_tenant_id() AS current_tenant_id)) AND (projeto_id IN ( SELECT public.user_project_ids() AS user_project_ids))));


--
-- Name: sondagem_manobra; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.sondagem_manobra ENABLE ROW LEVEL SECURITY;

--
-- Name: sondagem_manobra sondagem_manobra_delete; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY sondagem_manobra_delete ON public.sondagem_manobra FOR DELETE USING (((tenant_id = ( SELECT public.current_tenant_id() AS current_tenant_id)) AND (projeto_id IN ( SELECT public.user_project_ids() AS user_project_ids)) AND ( SELECT public.is_tenant_admin() AS is_tenant_admin)));


--
-- Name: sondagem_manobra sondagem_manobra_insert; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY sondagem_manobra_insert ON public.sondagem_manobra FOR INSERT WITH CHECK (((tenant_id = ( SELECT public.current_tenant_id() AS current_tenant_id)) AND (projeto_id IN ( SELECT public.user_project_ids() AS user_project_ids))));


--
-- Name: sondagem_manobra sondagem_manobra_select; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY sondagem_manobra_select ON public.sondagem_manobra FOR SELECT USING (((tenant_id = ( SELECT public.current_tenant_id() AS current_tenant_id)) AND (projeto_id IN ( SELECT public.user_project_ids() AS user_project_ids))));


--
-- Name: sondagem_manobra sondagem_manobra_update; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY sondagem_manobra_update ON public.sondagem_manobra FOR UPDATE USING (((tenant_id = ( SELECT public.current_tenant_id() AS current_tenant_id)) AND (projeto_id IN ( SELECT public.user_project_ids() AS user_project_ids)))) WITH CHECK (((tenant_id = ( SELECT public.current_tenant_id() AS current_tenant_id)) AND (projeto_id IN ( SELECT public.user_project_ids() AS user_project_ids))));


--
-- Name: sondagem_na; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.sondagem_na ENABLE ROW LEVEL SECURITY;

--
-- Name: sondagem_na sondagem_na_delete; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY sondagem_na_delete ON public.sondagem_na FOR DELETE USING (((tenant_id = ( SELECT public.current_tenant_id() AS current_tenant_id)) AND (projeto_id IN ( SELECT public.user_project_ids() AS user_project_ids)) AND ( SELECT public.is_tenant_admin() AS is_tenant_admin)));


--
-- Name: sondagem_na sondagem_na_insert; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY sondagem_na_insert ON public.sondagem_na FOR INSERT WITH CHECK (((tenant_id = ( SELECT public.current_tenant_id() AS current_tenant_id)) AND (projeto_id IN ( SELECT public.user_project_ids() AS user_project_ids))));


--
-- Name: sondagem_na sondagem_na_select; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY sondagem_na_select ON public.sondagem_na FOR SELECT USING (((tenant_id = ( SELECT public.current_tenant_id() AS current_tenant_id)) AND (projeto_id IN ( SELECT public.user_project_ids() AS user_project_ids))));


--
-- Name: sondagem_na sondagem_na_update; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY sondagem_na_update ON public.sondagem_na FOR UPDATE USING (((tenant_id = ( SELECT public.current_tenant_id() AS current_tenant_id)) AND (projeto_id IN ( SELECT public.user_project_ids() AS user_project_ids)))) WITH CHECK (((tenant_id = ( SELECT public.current_tenant_id() AS current_tenant_id)) AND (projeto_id IN ( SELECT public.user_project_ids() AS user_project_ids))));


--
-- Name: sondagem sondagem_select; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY sondagem_select ON public.sondagem FOR SELECT USING (((tenant_id = ( SELECT public.current_tenant_id() AS current_tenant_id)) AND (projeto_id IN ( SELECT public.user_project_ids() AS user_project_ids)) AND (excluido_em IS NULL)));


--
-- Name: sondagem_spt; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.sondagem_spt ENABLE ROW LEVEL SECURITY;

--
-- Name: sondagem_spt sondagem_spt_delete; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY sondagem_spt_delete ON public.sondagem_spt FOR DELETE USING (((tenant_id = ( SELECT public.current_tenant_id() AS current_tenant_id)) AND (projeto_id IN ( SELECT public.user_project_ids() AS user_project_ids)) AND ( SELECT public.is_tenant_admin() AS is_tenant_admin)));


--
-- Name: sondagem_spt sondagem_spt_insert; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY sondagem_spt_insert ON public.sondagem_spt FOR INSERT WITH CHECK (((tenant_id = ( SELECT public.current_tenant_id() AS current_tenant_id)) AND (projeto_id IN ( SELECT public.user_project_ids() AS user_project_ids))));


--
-- Name: sondagem_spt sondagem_spt_select; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY sondagem_spt_select ON public.sondagem_spt FOR SELECT USING (((tenant_id = ( SELECT public.current_tenant_id() AS current_tenant_id)) AND (projeto_id IN ( SELECT public.user_project_ids() AS user_project_ids))));


--
-- Name: sondagem_spt sondagem_spt_update; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY sondagem_spt_update ON public.sondagem_spt FOR UPDATE USING (((tenant_id = ( SELECT public.current_tenant_id() AS current_tenant_id)) AND (projeto_id IN ( SELECT public.user_project_ids() AS user_project_ids)))) WITH CHECK (((tenant_id = ( SELECT public.current_tenant_id() AS current_tenant_id)) AND (projeto_id IN ( SELECT public.user_project_ids() AS user_project_ids))));


--
-- Name: sondagem_unidade; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.sondagem_unidade ENABLE ROW LEVEL SECURITY;

--
-- Name: sondagem_unidade sondagem_unidade_select; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY sondagem_unidade_select ON public.sondagem_unidade FOR SELECT USING (((tenant_id = ( SELECT public.current_tenant_id() AS current_tenant_id)) AND (projeto_id IN ( SELECT public.user_project_ids() AS user_project_ids)) AND (excluido_em IS NULL)));


--
-- Name: sondagem_unidade sondagem_unidade_write; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY sondagem_unidade_write ON public.sondagem_unidade USING (((tenant_id = ( SELECT public.current_tenant_id() AS current_tenant_id)) AND (projeto_id IN ( SELECT public.user_project_ids() AS user_project_ids)) AND ( SELECT public.is_tenant_admin() AS is_tenant_admin))) WITH CHECK (((tenant_id = ( SELECT public.current_tenant_id() AS current_tenant_id)) AND (projeto_id IN ( SELECT public.user_project_ids() AS user_project_ids)) AND ( SELECT public.is_tenant_admin() AS is_tenant_admin)));


--
-- Name: sondagem sondagem_update; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY sondagem_update ON public.sondagem FOR UPDATE USING (((tenant_id = ( SELECT public.current_tenant_id() AS current_tenant_id)) AND (projeto_id IN ( SELECT public.user_project_ids() AS user_project_ids)))) WITH CHECK (((tenant_id = ( SELECT public.current_tenant_id() AS current_tenant_id)) AND (projeto_id IN ( SELECT public.user_project_ids() AS user_project_ids))));


--
-- Name: sp_credencial; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.sp_credencial ENABLE ROW LEVEL SECURITY;

--
-- Name: spot_check_acesso; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.spot_check_acesso ENABLE ROW LEVEL SECURITY;

--
-- Name: tanque_ligante; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.tanque_ligante ENABLE ROW LEVEL SECURITY;

--
-- Name: tanque_ligante tanque_ligante_select; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY tanque_ligante_select ON public.tanque_ligante FOR SELECT USING (((tenant_id = ( SELECT public.current_tenant_id() AS current_tenant_id)) AND (obra_id IN ( SELECT public.user_obra_ids() AS user_obra_ids))));


--
-- Name: tanque_ligante tanque_ligante_write; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY tanque_ligante_write ON public.tanque_ligante USING (((tenant_id = ( SELECT public.current_tenant_id() AS current_tenant_id)) AND (obra_id IN ( SELECT public.user_obra_ids() AS user_obra_ids)) AND (( SELECT public.is_tenant_admin() AS is_tenant_admin) OR (obra_id IN ( SELECT public.gestor_obra_ids() AS gestor_obra_ids))))) WITH CHECK (((tenant_id = ( SELECT public.current_tenant_id() AS current_tenant_id)) AND (obra_id IN ( SELECT public.user_obra_ids() AS user_obra_ids)) AND (( SELECT public.is_tenant_admin() AS is_tenant_admin) OR (obra_id IN ( SELECT public.gestor_obra_ids() AS gestor_obra_ids)))));


--
-- Name: tarefa; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.tarefa ENABLE ROW LEVEL SECURITY;

--
-- Name: tarefa_atribuicao; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.tarefa_atribuicao ENABLE ROW LEVEL SECURITY;

--
-- Name: tarefa_atribuicao tarefa_atribuicao_insert; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY tarefa_atribuicao_insert ON public.tarefa_atribuicao FOR INSERT WITH CHECK (((tenant_id = ( SELECT public.current_tenant_id() AS current_tenant_id)) AND public.fn_tarefa_gerente(tarefa_id)));


--
-- Name: tarefa_atribuicao tarefa_atribuicao_select; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY tarefa_atribuicao_select ON public.tarefa_atribuicao FOR SELECT USING (((tenant_id = ( SELECT public.current_tenant_id() AS current_tenant_id)) AND ((user_id = ( SELECT auth.uid() AS uid)) OR public.user_has_obra(public.fn_tarefa_obra(tarefa_id)))));


--
-- Name: tarefa_atribuicao tarefa_atribuicao_update; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY tarefa_atribuicao_update ON public.tarefa_atribuicao FOR UPDATE USING (((tenant_id = ( SELECT public.current_tenant_id() AS current_tenant_id)) AND public.fn_tarefa_gerente(tarefa_id))) WITH CHECK (((tenant_id = ( SELECT public.current_tenant_id() AS current_tenant_id)) AND public.fn_tarefa_gerente(tarefa_id)));


--
-- Name: tarefa_comentario; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.tarefa_comentario ENABLE ROW LEVEL SECURITY;

--
-- Name: tarefa_comentario tarefa_comentario_insert; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY tarefa_comentario_insert ON public.tarefa_comentario FOR INSERT WITH CHECK (((tenant_id = ( SELECT public.current_tenant_id() AS current_tenant_id)) AND public.fn_tarefa_visivel(tarefa_id) AND (autor = ( SELECT auth.uid() AS uid))));


--
-- Name: tarefa_comentario tarefa_comentario_select; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY tarefa_comentario_select ON public.tarefa_comentario FOR SELECT USING (((tenant_id = ( SELECT public.current_tenant_id() AS current_tenant_id)) AND (excluido_em IS NULL) AND public.fn_tarefa_visivel(tarefa_id)));


--
-- Name: tarefa_comentario tarefa_comentario_update; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY tarefa_comentario_update ON public.tarefa_comentario FOR UPDATE USING (((tenant_id = ( SELECT public.current_tenant_id() AS current_tenant_id)) AND ((autor = ( SELECT auth.uid() AS uid)) OR public.fn_tarefa_gerente(tarefa_id)))) WITH CHECK (((tenant_id = ( SELECT public.current_tenant_id() AS current_tenant_id)) AND ((autor = ( SELECT auth.uid() AS uid)) OR public.fn_tarefa_gerente(tarefa_id))));


--
-- Name: tarefa_ficha; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.tarefa_ficha ENABLE ROW LEVEL SECURITY;

--
-- Name: tarefa_ficha tarefa_ficha_select; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY tarefa_ficha_select ON public.tarefa_ficha FOR SELECT USING (((tenant_id = ( SELECT public.current_tenant_id() AS current_tenant_id)) AND (public.fn_tarefa_obra(tarefa_id) IN ( SELECT public.user_obra_ids() AS user_obra_ids)) AND (EXISTS ( SELECT 1
   FROM public.ficha_en_saio f
  WHERE (f.id = tarefa_ficha.ficha_id)))));


--
-- Name: tarefa_ficha tarefa_ficha_write; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY tarefa_ficha_write ON public.tarefa_ficha USING (((tenant_id = ( SELECT public.current_tenant_id() AS current_tenant_id)) AND (public.fn_tarefa_obra(tarefa_id) IN ( SELECT public.user_obra_ids() AS user_obra_ids)) AND (EXISTS ( SELECT 1
   FROM public.ficha_en_saio f
  WHERE (f.id = tarefa_ficha.ficha_id))))) WITH CHECK (((tenant_id = ( SELECT public.current_tenant_id() AS current_tenant_id)) AND (public.fn_tarefa_obra(tarefa_id) IN ( SELECT public.user_obra_ids() AS user_obra_ids)) AND (EXISTS ( SELECT 1
   FROM public.ficha_en_saio f
  WHERE (f.id = tarefa_ficha.ficha_id)))));


--
-- Name: tarefa tarefa_insert; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY tarefa_insert ON public.tarefa FOR INSERT WITH CHECK (((tenant_id = ( SELECT public.current_tenant_id() AS current_tenant_id)) AND (obra_id IN ( SELECT public.user_obra_ids() AS user_obra_ids))));


--
-- Name: tarefa_nc; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.tarefa_nc ENABLE ROW LEVEL SECURITY;

--
-- Name: tarefa_nc tarefa_nc_select; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY tarefa_nc_select ON public.tarefa_nc FOR SELECT USING (((tenant_id = ( SELECT public.current_tenant_id() AS current_tenant_id)) AND (obra_id IN ( SELECT public.user_obra_ids() AS user_obra_ids))));


--
-- Name: tarefa_nc tarefa_nc_update; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY tarefa_nc_update ON public.tarefa_nc FOR UPDATE USING (((tenant_id = ( SELECT public.current_tenant_id() AS current_tenant_id)) AND (obra_id IN ( SELECT public.user_obra_ids() AS user_obra_ids)) AND (public.pode_mover_nc(tarefa_id) OR (EXISTS ( SELECT 1
   FROM public.tarefa t
  WHERE ((t.id = tarefa_nc.tarefa_id) AND (t.criado_por = ( SELECT auth.uid() AS uid)) AND (t.etapa_nc = 'aberta'::text))))))) WITH CHECK (((tenant_id = ( SELECT public.current_tenant_id() AS current_tenant_id)) AND (obra_id IN ( SELECT public.user_obra_ids() AS user_obra_ids))));


--
-- Name: tarefa tarefa_select; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY tarefa_select ON public.tarefa FOR SELECT USING (((tenant_id = ( SELECT public.current_tenant_id() AS current_tenant_id)) AND (obra_id IN ( SELECT public.user_obra_ids() AS user_obra_ids)) AND (excluido_em IS NULL) AND ((origem_tipo = 'nc'::text) OR (criado_por = ( SELECT auth.uid() AS uid)) OR ( SELECT public.is_tenant_admin() AS is_tenant_admin) OR (obra_id IN ( SELECT public.gestor_obra_ids() AS gestor_obra_ids)) OR (EXISTS ( SELECT 1
   FROM public.tarefa_atribuicao a
  WHERE ((a.tarefa_id = tarefa.id) AND (a.user_id = ( SELECT auth.uid() AS uid)) AND (a.removido_em IS NULL)))))));


--
-- Name: tarefa_subtarefa; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.tarefa_subtarefa ENABLE ROW LEVEL SECURITY;

--
-- Name: tarefa_subtarefa tarefa_subtarefa_insert; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY tarefa_subtarefa_insert ON public.tarefa_subtarefa FOR INSERT WITH CHECK (((tenant_id = ( SELECT public.current_tenant_id() AS current_tenant_id)) AND public.fn_tarefa_gerente(tarefa_id)));


--
-- Name: tarefa_subtarefa tarefa_subtarefa_select; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY tarefa_subtarefa_select ON public.tarefa_subtarefa FOR SELECT USING (((tenant_id = ( SELECT public.current_tenant_id() AS current_tenant_id)) AND (excluido_em IS NULL) AND public.fn_tarefa_visivel(tarefa_id)));


--
-- Name: tarefa_subtarefa tarefa_subtarefa_update; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY tarefa_subtarefa_update ON public.tarefa_subtarefa FOR UPDATE USING (((tenant_id = ( SELECT public.current_tenant_id() AS current_tenant_id)) AND public.fn_tarefa_visivel(tarefa_id))) WITH CHECK (((tenant_id = ( SELECT public.current_tenant_id() AS current_tenant_id)) AND public.fn_tarefa_visivel(tarefa_id)));


--
-- Name: tarefa tarefa_update; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY tarefa_update ON public.tarefa FOR UPDATE USING (((tenant_id = ( SELECT public.current_tenant_id() AS current_tenant_id)) AND (obra_id IN ( SELECT public.user_obra_ids() AS user_obra_ids)) AND ((criado_por = ( SELECT auth.uid() AS uid)) OR ( SELECT public.is_tenant_admin() AS is_tenant_admin) OR (obra_id IN ( SELECT public.gestor_obra_ids() AS gestor_obra_ids)) OR (EXISTS ( SELECT 1
   FROM public.tarefa_atribuicao a
  WHERE ((a.tarefa_id = tarefa.id) AND (a.user_id = ( SELECT auth.uid() AS uid)) AND (a.removido_em IS NULL))))))) WITH CHECK (((tenant_id = ( SELECT public.current_tenant_id() AS current_tenant_id)) AND (obra_id IN ( SELECT public.user_obra_ids() AS user_obra_ids))));


--
-- Name: tenant; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.tenant ENABLE ROW LEVEL SECURITY;

--
-- Name: tenant_politica_privacidade; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.tenant_politica_privacidade ENABLE ROW LEVEL SECURITY;

--
-- Name: tenant tenant_select; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY tenant_select ON public.tenant FOR SELECT USING ((id = ( SELECT public.current_tenant_id() AS current_tenant_id)));


--
-- Name: tenant tenant_update; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY tenant_update ON public.tenant FOR UPDATE USING (((id = ( SELECT public.current_tenant_id() AS current_tenant_id)) AND ( SELECT public.is_tenant_admin() AS is_tenant_admin))) WITH CHECK (((id = ( SELECT public.current_tenant_id() AS current_tenant_id)) AND ( SELECT public.is_tenant_admin() AS is_tenant_admin)));


--
-- Name: tipo_obra_cliente; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.tipo_obra_cliente ENABLE ROW LEVEL SECURITY;

--
-- Name: tipo_obra_cliente tipo_obra_cliente_delete; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY tipo_obra_cliente_delete ON public.tipo_obra_cliente FOR DELETE USING (((tenant_id = ( SELECT public.current_tenant_id() AS current_tenant_id)) AND ( SELECT public.is_tenant_admin() AS is_tenant_admin)));


--
-- Name: tipo_obra_cliente tipo_obra_cliente_insert; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY tipo_obra_cliente_insert ON public.tipo_obra_cliente FOR INSERT WITH CHECK (((tenant_id = ( SELECT public.current_tenant_id() AS current_tenant_id)) AND ( SELECT public.is_tenant_admin() AS is_tenant_admin)));


--
-- Name: tipo_obra_cliente tipo_obra_cliente_select; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY tipo_obra_cliente_select ON public.tipo_obra_cliente FOR SELECT USING (((tenant_id = ( SELECT public.current_tenant_id() AS current_tenant_id)) AND (excluido_em IS NULL)));


--
-- Name: tipo_obra_cliente tipo_obra_cliente_update; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY tipo_obra_cliente_update ON public.tipo_obra_cliente FOR UPDATE USING (((tenant_id = ( SELECT public.current_tenant_id() AS current_tenant_id)) AND ( SELECT public.is_tenant_admin() AS is_tenant_admin))) WITH CHECK (((tenant_id = ( SELECT public.current_tenant_id() AS current_tenant_id)) AND ( SELECT public.is_tenant_admin() AS is_tenant_admin)));


--
-- Name: tenant_politica_privacidade tpp_insert; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY tpp_insert ON public.tenant_politica_privacidade FOR INSERT TO authenticated WITH CHECK (((tenant_id = ( SELECT public.current_tenant_id() AS current_tenant_id)) AND ( SELECT public.is_tenant_admin() AS is_tenant_admin)));


--
-- Name: tenant_politica_privacidade tpp_select; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY tpp_select ON public.tenant_politica_privacidade FOR SELECT TO authenticated USING ((tenant_id = ( SELECT public.current_tenant_id() AS current_tenant_id)));


--
-- Name: transferencia_rap; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.transferencia_rap ENABLE ROW LEVEL SECURITY;

--
-- Name: transferencia_rap transferencia_select; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY transferencia_select ON public.transferencia_rap FOR SELECT USING (((tenant_id = ( SELECT public.current_tenant_id() AS current_tenant_id)) AND (obra_id IN ( SELECT public.user_obra_ids() AS user_obra_ids)) AND (excluido_em IS NULL)));


--
-- Name: transferencia_rap transferencia_write; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY transferencia_write ON public.transferencia_rap USING (((tenant_id = ( SELECT public.current_tenant_id() AS current_tenant_id)) AND (obra_id IN ( SELECT public.user_obra_ids() AS user_obra_ids)) AND (excluido_em IS NULL))) WITH CHECK (((tenant_id = ( SELECT public.current_tenant_id() AS current_tenant_id)) AND (obra_id IN ( SELECT public.user_obra_ids() AS user_obra_ids))));


--
-- Name: trecho; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.trecho ENABLE ROW LEVEL SECURITY;

--
-- Name: trecho_homogeneo; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.trecho_homogeneo ENABLE ROW LEVEL SECURITY;

--
-- Name: trecho_homogeneo_faixa; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.trecho_homogeneo_faixa ENABLE ROW LEVEL SECURITY;

--
-- Name: trecho_homogeneo_faixa trecho_homogeneo_faixa_select; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY trecho_homogeneo_faixa_select ON public.trecho_homogeneo_faixa FOR SELECT USING (((tenant_id = ( SELECT public.current_tenant_id() AS current_tenant_id)) AND (projeto_id IN ( SELECT public.user_project_ids() AS user_project_ids))));


--
-- Name: trecho_homogeneo trecho_homogeneo_select; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY trecho_homogeneo_select ON public.trecho_homogeneo FOR SELECT USING (((tenant_id = ( SELECT public.current_tenant_id() AS current_tenant_id)) AND (projeto_id IN ( SELECT public.user_project_ids() AS user_project_ids))));


--
-- Name: trecho trecho_select; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY trecho_select ON public.trecho FOR SELECT USING (((tenant_id = ( SELECT public.current_tenant_id() AS current_tenant_id)) AND (obra_id IN ( SELECT public.user_obra_ids() AS user_obra_ids)) AND (excluido_em IS NULL)));


--
-- Name: trecho trecho_write; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY trecho_write ON public.trecho USING (((tenant_id = ( SELECT public.current_tenant_id() AS current_tenant_id)) AND (obra_id IN ( SELECT public.user_obra_ids() AS user_obra_ids)) AND (excluido_em IS NULL))) WITH CHECK (((tenant_id = ( SELECT public.current_tenant_id() AS current_tenant_id)) AND (obra_id IN ( SELECT public.user_obra_ids() AS user_obra_ids))));


--
-- Name: usina; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.usina ENABLE ROW LEVEL SECURITY;

--
-- Name: usina usina_insert; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY usina_insert ON public.usina FOR INSERT WITH CHECK (((tenant_id = ( SELECT public.current_tenant_id() AS current_tenant_id)) AND ( SELECT public.is_tenant_admin() AS is_tenant_admin)));


--
-- Name: usina_obra; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.usina_obra ENABLE ROW LEVEL SECURITY;

--
-- Name: usina_obra usina_obra_insert; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY usina_obra_insert ON public.usina_obra FOR INSERT WITH CHECK (((tenant_id = ( SELECT public.current_tenant_id() AS current_tenant_id)) AND public.usina_do_tenant(usina_id) AND ((( SELECT public.is_tenant_admin() AS is_tenant_admin) AND (obra_id IN ( SELECT public.user_obra_ids() AS user_obra_ids))) OR (obra_id IN ( SELECT public.gestor_obra_ids() AS gestor_obra_ids)))));


--
-- Name: usina_obra usina_obra_select; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY usina_obra_select ON public.usina_obra FOR SELECT USING (((tenant_id = ( SELECT public.current_tenant_id() AS current_tenant_id)) AND (( SELECT public.is_tenant_admin() AS is_tenant_admin) OR (obra_id IN ( SELECT public.user_obra_ids() AS user_obra_ids)))));


--
-- Name: usina usina_select; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY usina_select ON public.usina FOR SELECT USING (((tenant_id = ( SELECT public.current_tenant_id() AS current_tenant_id)) AND (excluido_em IS NULL) AND (( SELECT public.is_tenant_admin() AS is_tenant_admin) OR (id IN ( SELECT public.user_usina_ids() AS user_usina_ids)))));


--
-- Name: usina usina_update; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY usina_update ON public.usina FOR UPDATE USING (((tenant_id = ( SELECT public.current_tenant_id() AS current_tenant_id)) AND (( SELECT public.is_tenant_admin() AS is_tenant_admin) OR public.user_is_gestor_for_usina(id)))) WITH CHECK (((tenant_id = ( SELECT public.current_tenant_id() AS current_tenant_id)) AND (( SELECT public.is_tenant_admin() AS is_tenant_admin) OR public.user_is_gestor_for_usina(id))));


--
-- Name: SCHEMA public; Type: ACL; Schema: -; Owner: -
--

GRANT USAGE ON SCHEMA public TO anon;
GRANT USAGE ON SCHEMA public TO authenticated;
GRANT USAGE ON SCHEMA public TO service_role;


--
-- Name: FUNCTION abrir_lote(p_usina uuid, p_dosagem uuid, p_data date); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.abrir_lote(p_usina uuid, p_dosagem uuid, p_data date) FROM PUBLIC;
GRANT ALL ON FUNCTION public.abrir_lote(p_usina uuid, p_dosagem uuid, p_data date) TO authenticated;
GRANT ALL ON FUNCTION public.abrir_lote(p_usina uuid, p_dosagem uuid, p_data date) TO service_role;


--
-- Name: FUNCTION acesso_distancia_proxima_km(); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.acesso_distancia_proxima_km() FROM PUBLIC;
GRANT ALL ON FUNCTION public.acesso_distancia_proxima_km() TO authenticated;
GRANT ALL ON FUNCTION public.acesso_distancia_proxima_km() TO service_role;


--
-- Name: FUNCTION acesso_principal_proposta(p_acesso uuid); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.acesso_principal_proposta(p_acesso uuid) FROM PUBLIC;
GRANT ALL ON FUNCTION public.acesso_principal_proposta(p_acesso uuid) TO authenticated;
GRANT ALL ON FUNCTION public.acesso_principal_proposta(p_acesso uuid) TO service_role;


--
-- Name: FUNCTION acesso_religar(p_obra uuid, p_local_mudou boolean); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.acesso_religar(p_obra uuid, p_local_mudou boolean) FROM PUBLIC;


--
-- Name: FUNCTION acesso_vincular(p_projeto uuid); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.acesso_vincular(p_projeto uuid) FROM PUBLIC;
GRANT ALL ON FUNCTION public.acesso_vincular(p_projeto uuid) TO service_role;


--
-- Name: FUNCTION anexar_fotos_descarga(p_descarga uuid, p_foto_termometro_key text, p_foto_termometro_mime text, p_foto_descarga_key text, p_foto_descarga_mime text); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.anexar_fotos_descarga(p_descarga uuid, p_foto_termometro_key text, p_foto_termometro_mime text, p_foto_descarga_key text, p_foto_descarga_mime text) FROM PUBLIC;
GRANT ALL ON FUNCTION public.anexar_fotos_descarga(p_descarga uuid, p_foto_termometro_key text, p_foto_termometro_mime text, p_foto_descarga_key text, p_foto_descarga_mime text) TO authenticated;
GRANT ALL ON FUNCTION public.anexar_fotos_descarga(p_descarga uuid, p_foto_termometro_key text, p_foto_termometro_mime text, p_foto_descarga_key text, p_foto_descarga_mime text) TO service_role;


--
-- Name: FUNCTION anexar_fotos_saida(p_saida uuid, p_foto_termometro_key text, p_foto_termometro_mime text, p_foto_caminhao_key text, p_foto_caminhao_original_key text, p_foto_caminhao_mime text); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.anexar_fotos_saida(p_saida uuid, p_foto_termometro_key text, p_foto_termometro_mime text, p_foto_caminhao_key text, p_foto_caminhao_original_key text, p_foto_caminhao_mime text) FROM PUBLIC;
GRANT ALL ON FUNCTION public.anexar_fotos_saida(p_saida uuid, p_foto_termometro_key text, p_foto_termometro_mime text, p_foto_caminhao_key text, p_foto_caminhao_original_key text, p_foto_caminhao_mime text) TO authenticated;
GRANT ALL ON FUNCTION public.anexar_fotos_saida(p_saida uuid, p_foto_termometro_key text, p_foto_termometro_mime text, p_foto_caminhao_key text, p_foto_caminhao_original_key text, p_foto_caminhao_mime text) TO service_role;


--
-- Name: FUNCTION anexo_storage_key_em_uso(p_key text); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.anexo_storage_key_em_uso(p_key text) FROM PUBLIC;
GRANT ALL ON FUNCTION public.anexo_storage_key_em_uso(p_key text) TO authenticated;


--
-- Name: FUNCTION atribuir_numero_nc(p_tarefa uuid); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.atribuir_numero_nc(p_tarefa uuid) FROM PUBLIC;
GRANT ALL ON FUNCTION public.atribuir_numero_nc(p_tarefa uuid) TO authenticated;
GRANT ALL ON FUNCTION public.atribuir_numero_nc(p_tarefa uuid) TO service_role;


--
-- Name: FUNCTION caminhao_completo(p_caminhao uuid); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.caminhao_completo(p_caminhao uuid) FROM PUBLIC;
GRANT ALL ON FUNCTION public.caminhao_completo(p_caminhao uuid) TO authenticated;
GRANT ALL ON FUNCTION public.caminhao_completo(p_caminhao uuid) TO service_role;


--
-- Name: FUNCTION cancelar_descarga(p_descarga uuid, p_motivo text); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.cancelar_descarga(p_descarga uuid, p_motivo text) FROM PUBLIC;
GRANT ALL ON FUNCTION public.cancelar_descarga(p_descarga uuid, p_motivo text) TO authenticated;
GRANT ALL ON FUNCTION public.cancelar_descarga(p_descarga uuid, p_motivo text) TO service_role;


--
-- Name: FUNCTION cancelar_saida(p_saida uuid, p_motivo text); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.cancelar_saida(p_saida uuid, p_motivo text) FROM PUBLIC;
GRANT ALL ON FUNCTION public.cancelar_saida(p_saida uuid, p_motivo text) TO authenticated;
GRANT ALL ON FUNCTION public.cancelar_saida(p_saida uuid, p_motivo text) TO service_role;


--
-- Name: FUNCTION carga_para_descarga(p_codigo text, p_obra uuid); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.carga_para_descarga(p_codigo text, p_obra uuid) FROM PUBLIC;
GRANT ALL ON FUNCTION public.carga_para_descarga(p_codigo text, p_obra uuid) TO authenticated;
GRANT ALL ON FUNCTION public.carga_para_descarga(p_codigo text, p_obra uuid) TO service_role;


--
-- Name: FUNCTION cliente_assumido_header(); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.cliente_assumido_header() FROM PUBLIC;
GRANT ALL ON FUNCTION public.cliente_assumido_header() TO authenticated;


--
-- Name: FUNCTION cnpj_valido(p text); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.cnpj_valido(p text) FROM PUBLIC;
GRANT ALL ON FUNCTION public.cnpj_valido(p text) TO authenticated;
GRANT ALL ON FUNCTION public.cnpj_valido(p text) TO service_role;


--
-- Name: FUNCTION codigo_carga_valido(p_codigo text); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.codigo_carga_valido(p_codigo text) FROM PUBLIC;
GRANT ALL ON FUNCTION public.codigo_carga_valido(p_codigo text) TO authenticated;
GRANT ALL ON FUNCTION public.codigo_carga_valido(p_codigo text) TO service_role;


--
-- Name: FUNCTION codigo_usina_disponivel(p_codigo text); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.codigo_usina_disponivel(p_codigo text) FROM PUBLIC;
GRANT ALL ON FUNCTION public.codigo_usina_disponivel(p_codigo text) TO authenticated;
GRANT ALL ON FUNCTION public.codigo_usina_disponivel(p_codigo text) TO service_role;


--
-- Name: TABLE estoque_pilha; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.estoque_pilha TO authenticated;
GRANT ALL ON TABLE public.estoque_pilha TO service_role;


--
-- Name: FUNCTION create_pilha(p_nome text, p_obra_id uuid, p_rodovia text, p_km text, p_municipio text, p_sentido text, p_cerca_tela text, p_tipo_estoque text, p_latitude numeric, p_longitude numeric, p_observacao text, p_usina_id uuid, p_capturado_lat numeric, p_capturado_lng numeric, p_teor_cap_residual_percent numeric, p_umidade_percent numeric, p_finos_percent numeric, p_contaminacao text); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.create_pilha(p_nome text, p_obra_id uuid, p_rodovia text, p_km text, p_municipio text, p_sentido text, p_cerca_tela text, p_tipo_estoque text, p_latitude numeric, p_longitude numeric, p_observacao text, p_usina_id uuid, p_capturado_lat numeric, p_capturado_lng numeric, p_teor_cap_residual_percent numeric, p_umidade_percent numeric, p_finos_percent numeric, p_contaminacao text) FROM PUBLIC;
GRANT ALL ON FUNCTION public.create_pilha(p_nome text, p_obra_id uuid, p_rodovia text, p_km text, p_municipio text, p_sentido text, p_cerca_tela text, p_tipo_estoque text, p_latitude numeric, p_longitude numeric, p_observacao text, p_usina_id uuid, p_capturado_lat numeric, p_capturado_lng numeric, p_teor_cap_residual_percent numeric, p_umidade_percent numeric, p_finos_percent numeric, p_contaminacao text) TO authenticated;


--
-- Name: FUNCTION criar_caminhao(p_empreiteira uuid, p_placa text, p_capacidade_t numeric, p_capacidade_m3 numeric, p_observacao text, p_motorista_nome text, p_motorista_whatsapp text); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.criar_caminhao(p_empreiteira uuid, p_placa text, p_capacidade_t numeric, p_capacidade_m3 numeric, p_observacao text, p_motorista_nome text, p_motorista_whatsapp text) FROM PUBLIC;
GRANT ALL ON FUNCTION public.criar_caminhao(p_empreiteira uuid, p_placa text, p_capacidade_t numeric, p_capacidade_m3 numeric, p_observacao text, p_motorista_nome text, p_motorista_whatsapp text) TO authenticated;
GRANT ALL ON FUNCTION public.criar_caminhao(p_empreiteira uuid, p_placa text, p_capacidade_t numeric, p_capacidade_m3 numeric, p_observacao text, p_motorista_nome text, p_motorista_whatsapp text) TO service_role;


--
-- Name: FUNCTION criar_usina(p_obra uuid, p_nome text, p_codigo text, p_cnpj text, p_razao_social text, p_nome_fantasia text, p_situacao_cadastral text, p_cnae_descricao text, p_municipio text, p_uf text, p_cep text, p_latitude numeric, p_longitude numeric, p_ativo boolean, p_tecnico_responsavel_id uuid, p_dados_brasilapi jsonb); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.criar_usina(p_obra uuid, p_nome text, p_codigo text, p_cnpj text, p_razao_social text, p_nome_fantasia text, p_situacao_cadastral text, p_cnae_descricao text, p_municipio text, p_uf text, p_cep text, p_latitude numeric, p_longitude numeric, p_ativo boolean, p_tecnico_responsavel_id uuid, p_dados_brasilapi jsonb) FROM PUBLIC;
GRANT ALL ON FUNCTION public.criar_usina(p_obra uuid, p_nome text, p_codigo text, p_cnpj text, p_razao_social text, p_nome_fantasia text, p_situacao_cadastral text, p_cnae_descricao text, p_municipio text, p_uf text, p_cep text, p_latitude numeric, p_longitude numeric, p_ativo boolean, p_tecnico_responsavel_id uuid, p_dados_brasilapi jsonb) TO authenticated;
GRANT ALL ON FUNCTION public.criar_usina(p_obra uuid, p_nome text, p_codigo text, p_cnpj text, p_razao_social text, p_nome_fantasia text, p_situacao_cadastral text, p_cnae_descricao text, p_municipio text, p_uf text, p_cep text, p_latitude numeric, p_longitude numeric, p_ativo boolean, p_tecnico_responsavel_id uuid, p_dados_brasilapi jsonb) TO service_role;


--
-- Name: FUNCTION current_tenant_id(); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.current_tenant_id() FROM PUBLIC;
GRANT ALL ON FUNCTION public.current_tenant_id() TO authenticated;
GRANT ALL ON FUNCTION public.current_tenant_id() TO service_role;


--
-- Name: FUNCTION empreiteira_habilitada_para_mim(p_empreiteira uuid); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.empreiteira_habilitada_para_mim(p_empreiteira uuid) FROM PUBLIC;
GRANT ALL ON FUNCTION public.empreiteira_habilitada_para_mim(p_empreiteira uuid) TO authenticated;
GRANT ALL ON FUNCTION public.empreiteira_habilitada_para_mim(p_empreiteira uuid) TO service_role;


--
-- Name: FUNCTION empreiteiras_habilitadas(p_obra uuid); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.empreiteiras_habilitadas(p_obra uuid) FROM PUBLIC;
GRANT ALL ON FUNCTION public.empreiteiras_habilitadas(p_obra uuid) TO authenticated;
GRANT ALL ON FUNCTION public.empreiteiras_habilitadas(p_obra uuid) TO service_role;


--
-- Name: FUNCTION encerrar_recusa(p_descarga uuid, p_observacao text); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.encerrar_recusa(p_descarga uuid, p_observacao text) FROM PUBLIC;
GRANT ALL ON FUNCTION public.encerrar_recusa(p_descarga uuid, p_observacao text) TO authenticated;
GRANT ALL ON FUNCTION public.encerrar_recusa(p_descarga uuid, p_observacao text) TO service_role;


--
-- Name: FUNCTION encerrar_retencao(p_saida uuid, p_observacao text); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.encerrar_retencao(p_saida uuid, p_observacao text) FROM PUBLIC;
GRANT ALL ON FUNCTION public.encerrar_retencao(p_saida uuid, p_observacao text) TO authenticated;
GRANT ALL ON FUNCTION public.encerrar_retencao(p_saida uuid, p_observacao text) TO service_role;


--
-- Name: FUNCTION faixa_temperatura_chegada(p_saida uuid, p_obra uuid); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.faixa_temperatura_chegada(p_saida uuid, p_obra uuid) FROM PUBLIC;
GRANT ALL ON FUNCTION public.faixa_temperatura_chegada(p_saida uuid, p_obra uuid) TO service_role;


--
-- Name: FUNCTION faixa_temperatura_saida(p_dosagem uuid, p_obra uuid); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.faixa_temperatura_saida(p_dosagem uuid, p_obra uuid) FROM PUBLIC;
GRANT ALL ON FUNCTION public.faixa_temperatura_saida(p_dosagem uuid, p_obra uuid) TO service_role;


--
-- Name: FUNCTION faixas_temperatura_lote(p_lote uuid); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.faixas_temperatura_lote(p_lote uuid) FROM PUBLIC;
GRANT ALL ON FUNCTION public.faixas_temperatura_lote(p_lote uuid) TO authenticated;
GRANT ALL ON FUNCTION public.faixas_temperatura_lote(p_lote uuid) TO service_role;


--
-- Name: FUNCTION fechar_aplicacao_descarga(p_aplicacao uuid, p_area_m2 numeric); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.fechar_aplicacao_descarga(p_aplicacao uuid, p_area_m2 numeric) FROM PUBLIC;
GRANT ALL ON FUNCTION public.fechar_aplicacao_descarga(p_aplicacao uuid, p_area_m2 numeric) TO authenticated;
GRANT ALL ON FUNCTION public.fechar_aplicacao_descarga(p_aplicacao uuid, p_area_m2 numeric) TO service_role;


--
-- Name: FUNCTION fechar_lote(p_lote uuid); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.fechar_lote(p_lote uuid) FROM PUBLIC;
GRANT ALL ON FUNCTION public.fechar_lote(p_lote uuid) TO authenticated;
GRANT ALL ON FUNCTION public.fechar_lote(p_lote uuid) TO service_role;


--
-- Name: FUNCTION fn_amostra_gera_codigo(); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.fn_amostra_gera_codigo() FROM PUBLIC;
GRANT ALL ON FUNCTION public.fn_amostra_gera_codigo() TO authenticated;
GRANT ALL ON FUNCTION public.fn_amostra_gera_codigo() TO service_role;


--
-- Name: FUNCTION fn_aplicacao_periodo_aberto(); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.fn_aplicacao_periodo_aberto() FROM PUBLIC;


--
-- Name: FUNCTION fn_aplicacao_periodo_vinculo(); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.fn_aplicacao_periodo_vinculo() FROM PUBLIC;


--
-- Name: FUNCTION fn_aplicacao_quantidade_descarga(); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.fn_aplicacao_quantidade_descarga() FROM PUBLIC;


--
-- Name: FUNCTION fn_aplicacao_resolver_periodo(p_tenant uuid, p_obra uuid, p_data date, p_escolhido uuid); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.fn_aplicacao_resolver_periodo(p_tenant uuid, p_obra uuid, p_data date, p_escolhido uuid) FROM PUBLIC;


--
-- Name: FUNCTION fn_auditoria(); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.fn_auditoria() FROM PUBLIC;
GRANT ALL ON FUNCTION public.fn_auditoria() TO authenticated;


--
-- Name: FUNCTION fn_brasilapi_reduzir(p jsonb); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.fn_brasilapi_reduzir(p jsonb) FROM PUBLIC;


--
-- Name: FUNCTION fn_caminhao_valida(); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.fn_caminhao_valida() FROM PUBLIC;


--
-- Name: FUNCTION fn_chamador_privilegiado(p_rel regclass); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.fn_chamador_privilegiado(p_rel regclass) FROM PUBLIC;
GRANT ALL ON FUNCTION public.fn_chamador_privilegiado(p_rel regclass) TO authenticated;
GRANT ALL ON FUNCTION public.fn_chamador_privilegiado(p_rel regclass) TO service_role;


--
-- Name: FUNCTION fn_chave_e_foto_original(p_tenant uuid, p_chave text); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.fn_chave_e_foto_original(p_tenant uuid, p_chave text) FROM PUBLIC;


--
-- Name: FUNCTION fn_chaves_foto_em_uso(); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.fn_chaves_foto_em_uso() FROM PUBLIC;


--
-- Name: FUNCTION fn_dados_brasilapi_reduzir(); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.fn_dados_brasilapi_reduzir() FROM PUBLIC;


--
-- Name: FUNCTION fn_descarga_aplicacao(p_tenant uuid, p_obra uuid, p_dia date, p_aplicacao uuid, p_trecho uuid, p_motivo text, p_espessura numeric, p_camada text, p_lote uuid, p_usina uuid, p_aplicacao_periodo uuid); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.fn_descarga_aplicacao(p_tenant uuid, p_obra uuid, p_dia date, p_aplicacao uuid, p_trecho uuid, p_motivo text, p_espessura numeric, p_camada text, p_lote uuid, p_usina uuid, p_aplicacao_periodo uuid) FROM PUBLIC;


--
-- Name: FUNCTION fn_descarga_atualiza_aplicacao(); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.fn_descarga_atualiza_aplicacao() FROM PUBLIC;


--
-- Name: FUNCTION fn_descarga_distancia_malha(p_obra uuid, p_rodovia text, p_km numeric, p_lat numeric, p_lng numeric); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.fn_descarga_distancia_malha(p_obra uuid, p_rodovia text, p_km numeric, p_lat numeric, p_lng numeric) FROM PUBLIC;


--
-- Name: FUNCTION fn_descarga_gravar(p_offline boolean, p_id uuid, p_obra uuid, p_codigo text, p_data_hora timestamp with time zone, p_rodovia text, p_km numeric, p_faixa text, p_temperatura_c numeric, p_termometro uuid, p_foto_termometro_key text, p_foto_termometro_mime text, p_foto_descarga_key text, p_foto_descarga_mime text, p_gps_lat numeric, p_gps_lng numeric, p_gps_precisao_m numeric, p_gps_lido_em timestamp with time zone, p_aplicacao uuid, p_aplicacao_trecho uuid, p_aplicacao_motivo text, p_aplicacao_espessura numeric, p_aplicacao_camada text, p_justificativa_obra text, p_justificativa_km text, p_enfileirada_em timestamp with time zone, p_aplicacao_periodo uuid); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.fn_descarga_gravar(p_offline boolean, p_id uuid, p_obra uuid, p_codigo text, p_data_hora timestamp with time zone, p_rodovia text, p_km numeric, p_faixa text, p_temperatura_c numeric, p_termometro uuid, p_foto_termometro_key text, p_foto_termometro_mime text, p_foto_descarga_key text, p_foto_descarga_mime text, p_gps_lat numeric, p_gps_lng numeric, p_gps_precisao_m numeric, p_gps_lido_em timestamp with time zone, p_aplicacao uuid, p_aplicacao_trecho uuid, p_aplicacao_motivo text, p_aplicacao_espessura numeric, p_aplicacao_camada text, p_justificativa_obra text, p_justificativa_km text, p_enfileirada_em timestamp with time zone, p_aplicacao_periodo uuid) FROM PUBLIC;


--
-- Name: FUNCTION fn_dosagem_aprovacao(); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.fn_dosagem_aprovacao() FROM PUBLIC;


--
-- Name: FUNCTION fn_dosagem_componente_so_leitura(); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.fn_dosagem_componente_so_leitura() FROM PUBLIC;


--
-- Name: FUNCTION fn_dosagem_curva_so_leitura(); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.fn_dosagem_curva_so_leitura() FROM PUBLIC;


--
-- Name: FUNCTION fn_dosagem_recalc_teores(); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.fn_dosagem_recalc_teores() FROM PUBLIC;
GRANT ALL ON FUNCTION public.fn_dosagem_recalc_teores() TO authenticated;


--
-- Name: FUNCTION fn_dosagem_so_leitura(); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.fn_dosagem_so_leitura() FROM PUBLIC;


--
-- Name: FUNCTION fn_equipamento_gera_codigo(); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.fn_equipamento_gera_codigo() FROM PUBLIC;
GRANT ALL ON FUNCTION public.fn_equipamento_gera_codigo() TO authenticated;
GRANT ALL ON FUNCTION public.fn_equipamento_gera_codigo() TO service_role;


--
-- Name: FUNCTION fn_equipamento_gestor(); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.fn_equipamento_gestor() FROM PUBLIC;
GRANT ALL ON FUNCTION public.fn_equipamento_gestor() TO authenticated;


--
-- Name: FUNCTION fn_ficha_codigo_exibicao(); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.fn_ficha_codigo_exibicao() FROM PUBLIC;
GRANT ALL ON FUNCTION public.fn_ficha_codigo_exibicao() TO authenticated;


--
-- Name: FUNCTION fn_ficha_equipamento_trava_final(); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.fn_ficha_equipamento_trava_final() FROM PUBLIC;


--
-- Name: FUNCTION fn_ficha_trava_final(); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.fn_ficha_trava_final() FROM PUBLIC;


--
-- Name: FUNCTION fn_ficha_unique_id(); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.fn_ficha_unique_id() FROM PUBLIC;
GRANT ALL ON FUNCTION public.fn_ficha_unique_id() TO authenticated;


--
-- Name: FUNCTION fn_ficha_versao(); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.fn_ficha_versao() FROM PUBLIC;
GRANT ALL ON FUNCTION public.fn_ficha_versao() TO authenticated;


--
-- Name: FUNCTION fn_gravar_motorista(p_caminhao uuid, p_tenant uuid, p_nome text, p_whatsapp text); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.fn_gravar_motorista(p_caminhao uuid, p_tenant uuid, p_nome text, p_whatsapp text) FROM PUBLIC;


--
-- Name: FUNCTION fn_laboratorio_gestor(); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.fn_laboratorio_gestor() FROM PUBLIC;
GRANT ALL ON FUNCTION public.fn_laboratorio_gestor() TO authenticated;


--
-- Name: FUNCTION fn_limite_obra_mais_restritivo(); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.fn_limite_obra_mais_restritivo() FROM PUBLIC;


--
-- Name: FUNCTION fn_limite_padrao_do_cliente(p_tenant uuid, p_tipo text); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.fn_limite_padrao_do_cliente(p_tenant uuid, p_tipo text) FROM PUBLIC;
GRANT ALL ON FUNCTION public.fn_limite_padrao_do_cliente(p_tenant uuid, p_tipo text) TO authenticated;


--
-- Name: FUNCTION fn_lote_ciclo_guard(); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.fn_lote_ciclo_guard() FROM PUBLIC;


--
-- Name: FUNCTION fn_nc_carga_retida(p_tenant uuid, p_obra uuid, p_saida uuid, p_codigo text, p_usina_nome text, p_temp numeric, p_min numeric, p_max numeric); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.fn_nc_carga_retida(p_tenant uuid, p_obra uuid, p_saida uuid, p_codigo text, p_usina_nome text, p_temp numeric, p_min numeric, p_max numeric) FROM PUBLIC;


--
-- Name: FUNCTION fn_nc_descarga_recusada(p_tenant uuid, p_obra uuid, p_descarga uuid, p_codigo text, p_usina_nome text, p_temp numeric, p_min numeric, p_max numeric); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.fn_nc_descarga_recusada(p_tenant uuid, p_obra uuid, p_descarga uuid, p_codigo text, p_usina_nome text, p_temp numeric, p_min numeric, p_max numeric) FROM PUBLIC;


--
-- Name: FUNCTION fn_nc_localizacao(p_tenant uuid, p_obra uuid, p_lote uuid, p_lote_codigo text, p_saida uuid, p_codigo text, p_usina_nome text, p_motivo text, p_distancia numeric); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.fn_nc_localizacao(p_tenant uuid, p_obra uuid, p_lote uuid, p_lote_codigo text, p_saida uuid, p_codigo text, p_usina_nome text, p_motivo text, p_distancia numeric) FROM PUBLIC;


--
-- Name: FUNCTION fn_nc_localizacao_descarga(p_tenant uuid, p_obra uuid, p_lote uuid, p_lote_codigo text, p_descarga uuid, p_codigo text, p_rodovia text, p_km numeric, p_motivo text, p_distancia numeric); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.fn_nc_localizacao_descarga(p_tenant uuid, p_obra uuid, p_lote uuid, p_lote_codigo text, p_descarga uuid, p_codigo text, p_rodovia text, p_km numeric, p_motivo text, p_distancia numeric) FROM PUBLIC;


--
-- Name: FUNCTION fn_nc_numerar(p_nc uuid); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.fn_nc_numerar(p_nc uuid) FROM PUBLIC;


--
-- Name: FUNCTION fn_nc_proximo_numero(p_tenant uuid, p_obra uuid); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.fn_nc_proximo_numero(p_tenant uuid, p_obra uuid) FROM PUBLIC;
GRANT ALL ON FUNCTION public.fn_nc_proximo_numero(p_tenant uuid, p_obra uuid) TO authenticated;
GRANT ALL ON FUNCTION public.fn_nc_proximo_numero(p_tenant uuid, p_obra uuid) TO service_role;


--
-- Name: FUNCTION fn_pavimento_camada_tipo_seed(); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.fn_pavimento_camada_tipo_seed() FROM PUBLIC;
GRANT ALL ON FUNCTION public.fn_pavimento_camada_tipo_seed() TO authenticated;
GRANT ALL ON FUNCTION public.fn_pavimento_camada_tipo_seed() TO service_role;


--
-- Name: FUNCTION fn_periodo_aplicacoes_abertas(p_periodo uuid); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.fn_periodo_aplicacoes_abertas(p_periodo uuid) FROM PUBLIC;
GRANT ALL ON FUNCTION public.fn_periodo_aplicacoes_abertas(p_periodo uuid) TO authenticated;


--
-- Name: FUNCTION fn_periodo_assert_aberto(p_aplicacao uuid); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.fn_periodo_assert_aberto(p_aplicacao uuid) FROM PUBLIC;


--
-- Name: FUNCTION fn_periodo_medicao_immutable(); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.fn_periodo_medicao_immutable() FROM PUBLIC;
GRANT ALL ON FUNCTION public.fn_periodo_medicao_immutable() TO authenticated;


--
-- Name: FUNCTION fn_pm_aplicacao_aberta(); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.fn_pm_aplicacao_aberta() FROM PUBLIC;


--
-- Name: FUNCTION fn_pm_vincula_aplicacoes(); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.fn_pm_vincula_aplicacoes() FROM PUBLIC;


--
-- Name: FUNCTION fn_producao_periodo_aberto(); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.fn_producao_periodo_aberto() FROM PUBLIC;


--
-- Name: FUNCTION fn_saida_atualiza_lote(); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.fn_saida_atualiza_lote() FROM PUBLIC;


--
-- Name: FUNCTION fn_saida_gravar(p_offline boolean, p_id uuid, p_lote uuid, p_caminhao uuid, p_obra uuid, p_rodovia text, p_km numeric, p_sentido text, p_faixa text, p_peso_t numeric, p_temperatura_c numeric, p_termometro uuid, p_foto_termometro_key text, p_foto_termometro_mime text, p_ticket_balanca text, p_codigos text[], p_justificativa_peso text, p_justificativa_empreiteira text, p_motorista_nome text, p_motorista_whatsapp text, p_data_hora timestamp with time zone, p_gps_lat numeric, p_gps_lng numeric, p_gps_precisao_m numeric, p_gps_lido_em timestamp with time zone, p_foto_caminhao_key text, p_foto_caminhao_original_key text, p_foto_caminhao_mime text, p_copia_desatualizada boolean); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.fn_saida_gravar(p_offline boolean, p_id uuid, p_lote uuid, p_caminhao uuid, p_obra uuid, p_rodovia text, p_km numeric, p_sentido text, p_faixa text, p_peso_t numeric, p_temperatura_c numeric, p_termometro uuid, p_foto_termometro_key text, p_foto_termometro_mime text, p_ticket_balanca text, p_codigos text[], p_justificativa_peso text, p_justificativa_empreiteira text, p_motorista_nome text, p_motorista_whatsapp text, p_data_hora timestamp with time zone, p_gps_lat numeric, p_gps_lng numeric, p_gps_precisao_m numeric, p_gps_lido_em timestamp with time zone, p_foto_caminhao_key text, p_foto_caminhao_original_key text, p_foto_caminhao_mime text, p_copia_desatualizada boolean) FROM PUBLIC;


--
-- Name: FUNCTION fn_saida_sem_foto_original(); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.fn_saida_sem_foto_original() FROM PUBLIC;


--
-- Name: FUNCTION fn_sync_aplicacao_cbuq(p_payload jsonb); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.fn_sync_aplicacao_cbuq(p_payload jsonb) FROM PUBLIC;
GRANT ALL ON FUNCTION public.fn_sync_aplicacao_cbuq(p_payload jsonb) TO authenticated;


--
-- Name: FUNCTION fn_sync_descarga(p_id uuid, p_obra uuid, p_codigo text, p_rodovia text, p_km numeric, p_faixa text, p_temperatura_c numeric, p_termometro uuid, p_data_hora timestamp with time zone, p_gps_lat numeric, p_gps_lng numeric, p_gps_precisao_m numeric, p_gps_lido_em timestamp with time zone, p_aplicacao uuid, p_aplicacao_trecho uuid, p_aplicacao_motivo text, p_aplicacao_espessura numeric, p_aplicacao_camada text, p_justificativa_obra text, p_justificativa_km text, p_enfileirada_em timestamp with time zone, p_aplicacao_periodo uuid); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.fn_sync_descarga(p_id uuid, p_obra uuid, p_codigo text, p_rodovia text, p_km numeric, p_faixa text, p_temperatura_c numeric, p_termometro uuid, p_data_hora timestamp with time zone, p_gps_lat numeric, p_gps_lng numeric, p_gps_precisao_m numeric, p_gps_lido_em timestamp with time zone, p_aplicacao uuid, p_aplicacao_trecho uuid, p_aplicacao_motivo text, p_aplicacao_espessura numeric, p_aplicacao_camada text, p_justificativa_obra text, p_justificativa_km text, p_enfileirada_em timestamp with time zone, p_aplicacao_periodo uuid) FROM PUBLIC;
GRANT ALL ON FUNCTION public.fn_sync_descarga(p_id uuid, p_obra uuid, p_codigo text, p_rodovia text, p_km numeric, p_faixa text, p_temperatura_c numeric, p_termometro uuid, p_data_hora timestamp with time zone, p_gps_lat numeric, p_gps_lng numeric, p_gps_precisao_m numeric, p_gps_lido_em timestamp with time zone, p_aplicacao uuid, p_aplicacao_trecho uuid, p_aplicacao_motivo text, p_aplicacao_espessura numeric, p_aplicacao_camada text, p_justificativa_obra text, p_justificativa_km text, p_enfileirada_em timestamp with time zone, p_aplicacao_periodo uuid) TO authenticated;
GRANT ALL ON FUNCTION public.fn_sync_descarga(p_id uuid, p_obra uuid, p_codigo text, p_rodovia text, p_km numeric, p_faixa text, p_temperatura_c numeric, p_termometro uuid, p_data_hora timestamp with time zone, p_gps_lat numeric, p_gps_lng numeric, p_gps_precisao_m numeric, p_gps_lido_em timestamp with time zone, p_aplicacao uuid, p_aplicacao_trecho uuid, p_aplicacao_motivo text, p_aplicacao_espessura numeric, p_aplicacao_camada text, p_justificativa_obra text, p_justificativa_km text, p_enfileirada_em timestamp with time zone, p_aplicacao_periodo uuid) TO service_role;


--
-- Name: FUNCTION fn_sync_ensaio_campo(p_payload jsonb); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.fn_sync_ensaio_campo(p_payload jsonb) FROM PUBLIC;
GRANT ALL ON FUNCTION public.fn_sync_ensaio_campo(p_payload jsonb) TO authenticated;


--
-- Name: FUNCTION fn_sync_ponto_coleta(p_payload jsonb); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.fn_sync_ponto_coleta(p_payload jsonb) FROM PUBLIC;
GRANT ALL ON FUNCTION public.fn_sync_ponto_coleta(p_payload jsonb) TO authenticated;


--
-- Name: FUNCTION fn_sync_saida(p_id uuid, p_lote uuid, p_caminhao uuid, p_obra uuid, p_rodovia text, p_km numeric, p_sentido text, p_faixa text, p_peso_t numeric, p_temperatura_c numeric, p_termometro uuid, p_ticket_balanca text, p_codigo text, p_data_hora timestamp with time zone, p_justificativa_peso text, p_justificativa_empreiteira text, p_motorista_nome text, p_motorista_whatsapp text, p_gps_lat numeric, p_gps_lng numeric, p_gps_precisao_m numeric, p_gps_lido_em timestamp with time zone, p_copia_desatualizada boolean); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.fn_sync_saida(p_id uuid, p_lote uuid, p_caminhao uuid, p_obra uuid, p_rodovia text, p_km numeric, p_sentido text, p_faixa text, p_peso_t numeric, p_temperatura_c numeric, p_termometro uuid, p_ticket_balanca text, p_codigo text, p_data_hora timestamp with time zone, p_justificativa_peso text, p_justificativa_empreiteira text, p_motorista_nome text, p_motorista_whatsapp text, p_gps_lat numeric, p_gps_lng numeric, p_gps_precisao_m numeric, p_gps_lido_em timestamp with time zone, p_copia_desatualizada boolean) FROM PUBLIC;
GRANT ALL ON FUNCTION public.fn_sync_saida(p_id uuid, p_lote uuid, p_caminhao uuid, p_obra uuid, p_rodovia text, p_km numeric, p_sentido text, p_faixa text, p_peso_t numeric, p_temperatura_c numeric, p_termometro uuid, p_ticket_balanca text, p_codigo text, p_data_hora timestamp with time zone, p_justificativa_peso text, p_justificativa_empreiteira text, p_motorista_nome text, p_motorista_whatsapp text, p_gps_lat numeric, p_gps_lng numeric, p_gps_precisao_m numeric, p_gps_lido_em timestamp with time zone, p_copia_desatualizada boolean) TO authenticated;
GRANT ALL ON FUNCTION public.fn_sync_saida(p_id uuid, p_lote uuid, p_caminhao uuid, p_obra uuid, p_rodovia text, p_km numeric, p_sentido text, p_faixa text, p_peso_t numeric, p_temperatura_c numeric, p_termometro uuid, p_ticket_balanca text, p_codigo text, p_data_hora timestamp with time zone, p_justificativa_peso text, p_justificativa_empreiteira text, p_motorista_nome text, p_motorista_whatsapp text, p_gps_lat numeric, p_gps_lng numeric, p_gps_precisao_m numeric, p_gps_lido_em timestamp with time zone, p_copia_desatualizada boolean) TO service_role;


--
-- Name: FUNCTION fn_sync_status_update(p_entity text, p_id uuid, p_novo_status text, p_justificativa text, p_client_op_id uuid, p_client_updated_at timestamp with time zone, p_from_statuses text[]); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.fn_sync_status_update(p_entity text, p_id uuid, p_novo_status text, p_justificativa text, p_client_op_id uuid, p_client_updated_at timestamp with time zone, p_from_statuses text[]) FROM PUBLIC;
GRANT ALL ON FUNCTION public.fn_sync_status_update(p_entity text, p_id uuid, p_novo_status text, p_justificativa text, p_client_op_id uuid, p_client_updated_at timestamp with time zone, p_from_statuses text[]) TO authenticated;


--
-- Name: FUNCTION fn_tarefa_gerente(p_tarefa uuid); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.fn_tarefa_gerente(p_tarefa uuid) FROM PUBLIC;
GRANT ALL ON FUNCTION public.fn_tarefa_gerente(p_tarefa uuid) TO authenticated;


--
-- Name: FUNCTION fn_tarefa_numero_imutavel(); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.fn_tarefa_numero_imutavel() FROM PUBLIC;


--
-- Name: FUNCTION fn_tarefa_numero_insert(); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.fn_tarefa_numero_insert() FROM PUBLIC;


--
-- Name: FUNCTION fn_tarefa_obra(p_tarefa uuid); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.fn_tarefa_obra(p_tarefa uuid) FROM PUBLIC;
GRANT ALL ON FUNCTION public.fn_tarefa_obra(p_tarefa uuid) TO authenticated;


--
-- Name: FUNCTION fn_tarefa_visivel(p_tarefa uuid); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.fn_tarefa_visivel(p_tarefa uuid) FROM PUBLIC;
GRANT ALL ON FUNCTION public.fn_tarefa_visivel(p_tarefa uuid) TO authenticated;


--
-- Name: FUNCTION fn_tpp_antes_insert(); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.fn_tpp_antes_insert() FROM PUBLIC;


--
-- Name: FUNCTION fn_usina_codigo_nao_apaga(); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.fn_usina_codigo_nao_apaga() FROM PUBLIC;


--
-- Name: FUNCTION fn_usina_vincula_obra_origem(); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.fn_usina_vincula_obra_origem() FROM PUBLIC;


--
-- Name: FUNCTION gestor_obra_ids(); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.gestor_obra_ids() FROM PUBLIC;
GRANT ALL ON FUNCTION public.gestor_obra_ids() TO authenticated;
GRANT ALL ON FUNCTION public.gestor_obra_ids() TO service_role;


--
-- Name: FUNCTION health_ping(); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.health_ping() FROM PUBLIC;
GRANT ALL ON FUNCTION public.health_ping() TO authenticated;
GRANT ALL ON FUNCTION public.health_ping() TO service_role;


--
-- Name: FUNCTION indicar_destino_recusada(p_descarga uuid, p_foto_key text, p_foto_mime text, p_observacao text, p_destino text); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.indicar_destino_recusada(p_descarga uuid, p_foto_key text, p_foto_mime text, p_observacao text, p_destino text) FROM PUBLIC;
GRANT ALL ON FUNCTION public.indicar_destino_recusada(p_descarga uuid, p_foto_key text, p_foto_mime text, p_observacao text, p_destino text) TO authenticated;
GRANT ALL ON FUNCTION public.indicar_destino_recusada(p_descarga uuid, p_foto_key text, p_foto_mime text, p_observacao text, p_destino text) TO service_role;


--
-- Name: FUNCTION indicar_destino_retida(p_saida uuid, p_foto_key text, p_foto_mime text, p_observacao text, p_destino text); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.indicar_destino_retida(p_saida uuid, p_foto_key text, p_foto_mime text, p_observacao text, p_destino text) FROM PUBLIC;
GRANT ALL ON FUNCTION public.indicar_destino_retida(p_saida uuid, p_foto_key text, p_foto_mime text, p_observacao text, p_destino text) TO authenticated;
GRANT ALL ON FUNCTION public.indicar_destino_retida(p_saida uuid, p_foto_key text, p_foto_mime text, p_observacao text, p_destino text) TO service_role;


--
-- Name: FUNCTION is_platform_admin(); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.is_platform_admin() FROM PUBLIC;
GRANT ALL ON FUNCTION public.is_platform_admin() TO authenticated;


--
-- Name: FUNCTION is_tenant_admin(); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.is_tenant_admin() FROM PUBLIC;
GRANT ALL ON FUNCTION public.is_tenant_admin() TO authenticated;
GRANT ALL ON FUNCTION public.is_tenant_admin() TO service_role;


--
-- Name: FUNCTION leitor_sem_escrita_excecoes(); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.leitor_sem_escrita_excecoes() FROM PUBLIC;
GRANT ALL ON FUNCTION public.leitor_sem_escrita_excecoes() TO authenticated;
GRANT ALL ON FUNCTION public.leitor_sem_escrita_excecoes() TO service_role;


--
-- Name: FUNCTION ligar_descarga_carga(p_descarga uuid, p_codigo text); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.ligar_descarga_carga(p_descarga uuid, p_codigo text) FROM PUBLIC;
GRANT ALL ON FUNCTION public.ligar_descarga_carga(p_descarga uuid, p_codigo text) TO authenticated;
GRANT ALL ON FUNCTION public.ligar_descarga_carga(p_descarga uuid, p_codigo text) TO service_role;


--
-- Name: FUNCTION limite_aceite_migrar_temperatura_mistura(); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.limite_aceite_migrar_temperatura_mistura() FROM PUBLIC;


--
-- Name: FUNCTION lote_faixa_atualizar_th(); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.lote_faixa_atualizar_th() FROM PUBLIC;


--
-- Name: FUNCTION lote_faixa_checa_sobreposicao_fisica(); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.lote_faixa_checa_sobreposicao_fisica() FROM PUBLIC;


--
-- Name: FUNCTION malha_atributos_no_km(p_projeto uuid, p_rodovia text, p_km numeric); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.malha_atributos_no_km(p_projeto uuid, p_rodovia text, p_km numeric) FROM PUBLIC;
GRANT ALL ON FUNCTION public.malha_atributos_no_km(p_projeto uuid, p_rodovia text, p_km numeric) TO authenticated;
GRANT ALL ON FUNCTION public.malha_atributos_no_km(p_projeto uuid, p_rodovia text, p_km numeric) TO service_role;


--
-- Name: FUNCTION malha_cota_no_km(p_projeto uuid, p_rodovia text, p_km numeric); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.malha_cota_no_km(p_projeto uuid, p_rodovia text, p_km numeric) FROM PUBLIC;
GRANT ALL ON FUNCTION public.malha_cota_no_km(p_projeto uuid, p_rodovia text, p_km numeric) TO authenticated;
GRANT ALL ON FUNCTION public.malha_cota_no_km(p_projeto uuid, p_rodovia text, p_km numeric) TO service_role;


--
-- Name: FUNCTION malha_linha(p_projeto uuid, p_rodovia text, p_km_ini numeric, p_km_fim numeric); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.malha_linha(p_projeto uuid, p_rodovia text, p_km_ini numeric, p_km_fim numeric) FROM PUBLIC;
GRANT ALL ON FUNCTION public.malha_linha(p_projeto uuid, p_rodovia text, p_km_ini numeric, p_km_fim numeric) TO authenticated;
GRANT ALL ON FUNCTION public.malha_linha(p_projeto uuid, p_rodovia text, p_km_ini numeric, p_km_fim numeric) TO service_role;


--
-- Name: FUNCTION malha_marco_atualizar_atributos(p_projeto_id uuid, p_alteracoes jsonb); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.malha_marco_atualizar_atributos(p_projeto_id uuid, p_alteracoes jsonb) FROM PUBLIC;
GRANT ALL ON FUNCTION public.malha_marco_atualizar_atributos(p_projeto_id uuid, p_alteracoes jsonb) TO service_role;


--
-- Name: FUNCTION malha_ponto(p_projeto uuid, p_rodovia text, p_km numeric); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.malha_ponto(p_projeto uuid, p_rodovia text, p_km numeric) FROM PUBLIC;
GRANT ALL ON FUNCTION public.malha_ponto(p_projeto uuid, p_rodovia text, p_km numeric) TO authenticated;
GRANT ALL ON FUNCTION public.malha_ponto(p_projeto uuid, p_rodovia text, p_km numeric) TO service_role;


--
-- Name: FUNCTION membership_in_tenant(p_user_id uuid, p_projeto_id uuid); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.membership_in_tenant(p_user_id uuid, p_projeto_id uuid) FROM PUBLIC;
GRANT ALL ON FUNCTION public.membership_in_tenant(p_user_id uuid, p_projeto_id uuid) TO authenticated;


--
-- Name: FUNCTION normalizar_whatsapp(p text); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.normalizar_whatsapp(p text) FROM PUBLIC;
GRANT ALL ON FUNCTION public.normalizar_whatsapp(p text) TO authenticated;
GRANT ALL ON FUNCTION public.normalizar_whatsapp(p text) TO service_role;


--
-- Name: FUNCTION obra_dividir_por_th(p_obras uuid[]); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.obra_dividir_por_th(p_obras uuid[]) FROM PUBLIC;
GRANT ALL ON FUNCTION public.obra_dividir_por_th(p_obras uuid[]) TO service_role;


--
-- Name: FUNCTION obra_divisao_avaliar(p_obra uuid); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.obra_divisao_avaliar(p_obra uuid) FROM PUBLIC;
GRANT ALL ON FUNCTION public.obra_divisao_avaliar(p_obra uuid) TO service_role;


--
-- Name: FUNCTION obra_divisao_pedacos(p_obra uuid); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.obra_divisao_pedacos(p_obra uuid) FROM PUBLIC;
GRANT ALL ON FUNCTION public.obra_divisao_pedacos(p_obra uuid) TO service_role;


--
-- Name: FUNCTION obra_divisao_previa(p_obras uuid[]); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.obra_divisao_previa(p_obras uuid[]) FROM PUBLIC;
GRANT ALL ON FUNCTION public.obra_divisao_previa(p_obras uuid[]) TO service_role;


--
-- Name: FUNCTION obra_faixa_atualizar_th(); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.obra_faixa_atualizar_th() FROM PUBLIC;


--
-- Name: FUNCTION obra_faixa_derivar_geom(); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.obra_faixa_derivar_geom() FROM PUBLIC;
GRANT ALL ON FUNCTION public.obra_faixa_derivar_geom() TO authenticated;
GRANT ALL ON FUNCTION public.obra_faixa_derivar_geom() TO service_role;


--
-- Name: FUNCTION obra_faixa_preencher_obra_geom(); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.obra_faixa_preencher_obra_geom() FROM PUBLIC;
GRANT ALL ON FUNCTION public.obra_faixa_preencher_obra_geom() TO authenticated;
GRANT ALL ON FUNCTION public.obra_faixa_preencher_obra_geom() TO service_role;


--
-- Name: FUNCTION obra_faixa_renomear_obra(); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.obra_faixa_renomear_obra() FROM PUBLIC;
GRANT ALL ON FUNCTION public.obra_faixa_renomear_obra() TO authenticated;
GRANT ALL ON FUNCTION public.obra_faixa_renomear_obra() TO service_role;


--
-- Name: FUNCTION obra_guardar_nome_base(); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.obra_guardar_nome_base() FROM PUBLIC;


--
-- Name: FUNCTION obra_hierarquia_recalcular(p_projeto uuid); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.obra_hierarquia_recalcular(p_projeto uuid) FROM PUBLIC;
GRANT ALL ON FUNCTION public.obra_hierarquia_recalcular(p_projeto uuid) TO service_role;


--
-- Name: FUNCTION obra_km_texto(p_km numeric); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.obra_km_texto(p_km numeric) FROM PUBLIC;
GRANT ALL ON FUNCTION public.obra_km_texto(p_km numeric) TO authenticated;
GRANT ALL ON FUNCTION public.obra_km_texto(p_km numeric) TO service_role;


--
-- Name: FUNCTION obra_localizacao_valida(); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.obra_localizacao_valida() FROM PUBLIC;


--
-- Name: FUNCTION obra_nome_bloco(p_ini text, p_fim text, p_sep text); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.obra_nome_bloco(p_ini text, p_fim text, p_sep text) FROM PUBLIC;
GRANT ALL ON FUNCTION public.obra_nome_bloco(p_ini text, p_fim text, p_sep text) TO authenticated;
GRANT ALL ON FUNCTION public.obra_nome_bloco(p_ini text, p_fim text, p_sep text) TO service_role;


--
-- Name: FUNCTION obra_nome_padrao(p_obra uuid); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.obra_nome_padrao(p_obra uuid) FROM PUBLIC;
GRANT ALL ON FUNCTION public.obra_nome_padrao(p_obra uuid) TO authenticated;
GRANT ALL ON FUNCTION public.obra_nome_padrao(p_obra uuid) TO service_role;


--
-- Name: FUNCTION obra_nome_sem_prefixo(p_nome text); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.obra_nome_sem_prefixo(p_nome text) FROM PUBLIC;
GRANT ALL ON FUNCTION public.obra_nome_sem_prefixo(p_nome text) TO authenticated;
GRANT ALL ON FUNCTION public.obra_nome_sem_prefixo(p_nome text) TO service_role;


--
-- Name: FUNCTION obra_principal_valida(); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.obra_principal_valida() FROM PUBLIC;


--
-- Name: FUNCTION obra_renomear_automaticas(p_projeto uuid); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.obra_renomear_automaticas(p_projeto uuid) FROM PUBLIC;
GRANT ALL ON FUNCTION public.obra_renomear_automaticas(p_projeto uuid) TO authenticated;
GRANT ALL ON FUNCTION public.obra_renomear_automaticas(p_projeto uuid) TO service_role;


--
-- Name: FUNCTION obra_th_calcular(p_obra uuid); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.obra_th_calcular(p_obra uuid) FROM PUBLIC;
GRANT ALL ON FUNCTION public.obra_th_calcular(p_obra uuid) TO authenticated;
GRANT ALL ON FUNCTION public.obra_th_calcular(p_obra uuid) TO service_role;


--
-- Name: FUNCTION obra_th_principal(p_projeto uuid, p_th text); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.obra_th_principal(p_projeto uuid, p_th text) FROM PUBLIC;
GRANT ALL ON FUNCTION public.obra_th_principal(p_projeto uuid, p_th text) TO authenticated;
GRANT ALL ON FUNCTION public.obra_th_principal(p_projeto uuid, p_th text) TO service_role;


--
-- Name: FUNCTION obra_th_principal_da_obra(p_obra uuid); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.obra_th_principal_da_obra(p_obra uuid) FROM PUBLIC;
GRANT ALL ON FUNCTION public.obra_th_principal_da_obra(p_obra uuid) TO authenticated;
GRANT ALL ON FUNCTION public.obra_th_principal_da_obra(p_obra uuid) TO service_role;


--
-- Name: FUNCTION obra_tipo_peso_principal(p_chave text); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.obra_tipo_peso_principal(p_chave text) FROM PUBLIC;
GRANT ALL ON FUNCTION public.obra_tipo_peso_principal(p_chave text) TO authenticated;
GRANT ALL ON FUNCTION public.obra_tipo_peso_principal(p_chave text) TO service_role;


--
-- Name: FUNCTION obra_tipo_renomear_obra(); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.obra_tipo_renomear_obra() FROM PUBLIC;


--
-- Name: FUNCTION obra_tipo_rotulo(p_chave text); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.obra_tipo_rotulo(p_chave text) FROM PUBLIC;
GRANT ALL ON FUNCTION public.obra_tipo_rotulo(p_chave text) TO authenticated;
GRANT ALL ON FUNCTION public.obra_tipo_rotulo(p_chave text) TO service_role;


--
-- Name: FUNCTION platform_admin_conceder(p_user uuid); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.platform_admin_conceder(p_user uuid) FROM PUBLIC;
GRANT ALL ON FUNCTION public.platform_admin_conceder(p_user uuid) TO authenticated;


--
-- Name: FUNCTION platform_admin_elegiveis(); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.platform_admin_elegiveis() FROM PUBLIC;
GRANT ALL ON FUNCTION public.platform_admin_elegiveis() TO authenticated;


--
-- Name: FUNCTION platform_admin_listar(); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.platform_admin_listar() FROM PUBLIC;
GRANT ALL ON FUNCTION public.platform_admin_listar() TO authenticated;


--
-- Name: FUNCTION platform_admin_revogar(p_user uuid); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.platform_admin_revogar(p_user uuid) FROM PUBLIC;
GRANT ALL ON FUNCTION public.platform_admin_revogar(p_user uuid) TO authenticated;


--
-- Name: FUNCTION platform_assumir_tenant(p_tenant_id uuid, p_motivo_tipo text, p_motivo_texto text); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.platform_assumir_tenant(p_tenant_id uuid, p_motivo_tipo text, p_motivo_texto text) FROM PUBLIC;
GRANT ALL ON FUNCTION public.platform_assumir_tenant(p_tenant_id uuid, p_motivo_tipo text, p_motivo_texto text) TO authenticated;


--
-- Name: FUNCTION platform_assuncao_encerrar(p_id uuid, p_tipo text); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.platform_assuncao_encerrar(p_id uuid, p_tipo text) FROM PUBLIC;
GRANT ALL ON FUNCTION public.platform_assuncao_encerrar(p_id uuid, p_tipo text) TO authenticated;


--
-- Name: FUNCTION platform_assuncao_tocar(p_id uuid); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.platform_assuncao_tocar(p_id uuid) FROM PUBLIC;
GRANT ALL ON FUNCTION public.platform_assuncao_tocar(p_id uuid) TO authenticated;


--
-- Name: FUNCTION platform_contexto(); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.platform_contexto() FROM PUBLIC;
GRANT ALL ON FUNCTION public.platform_contexto() TO authenticated;


--
-- Name: FUNCTION platform_voltar_tenant(); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.platform_voltar_tenant() FROM PUBLIC;
GRANT ALL ON FUNCTION public.platform_voltar_tenant() TO authenticated;


--
-- Name: FUNCTION pode_abrir_lote(p_usina uuid); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.pode_abrir_lote(p_usina uuid) FROM PUBLIC;
GRANT ALL ON FUNCTION public.pode_abrir_lote(p_usina uuid) TO authenticated;
GRANT ALL ON FUNCTION public.pode_abrir_lote(p_usina uuid) TO service_role;


--
-- Name: FUNCTION pode_apontar(p_obra uuid); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.pode_apontar(p_obra uuid) FROM PUBLIC;
GRANT ALL ON FUNCTION public.pode_apontar(p_obra uuid) TO authenticated;
GRANT ALL ON FUNCTION public.pode_apontar(p_obra uuid) TO service_role;


--
-- Name: FUNCTION pode_aprovar_dosagem(); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.pode_aprovar_dosagem() FROM PUBLIC;
GRANT ALL ON FUNCTION public.pode_aprovar_dosagem() TO authenticated;
GRANT ALL ON FUNCTION public.pode_aprovar_dosagem() TO service_role;


--
-- Name: FUNCTION pode_cadastrar_caminhao(); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.pode_cadastrar_caminhao() FROM PUBLIC;
GRANT ALL ON FUNCTION public.pode_cadastrar_caminhao() TO authenticated;
GRANT ALL ON FUNCTION public.pode_cadastrar_caminhao() TO service_role;


--
-- Name: FUNCTION pode_conferir_descarga(p_obra uuid); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.pode_conferir_descarga(p_obra uuid) FROM PUBLIC;
GRANT ALL ON FUNCTION public.pode_conferir_descarga(p_obra uuid) TO authenticated;
GRANT ALL ON FUNCTION public.pode_conferir_descarga(p_obra uuid) TO service_role;


--
-- Name: FUNCTION pode_encerrar_retencao(p_usina uuid); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.pode_encerrar_retencao(p_usina uuid) FROM PUBLIC;
GRANT ALL ON FUNCTION public.pode_encerrar_retencao(p_usina uuid) TO authenticated;
GRANT ALL ON FUNCTION public.pode_encerrar_retencao(p_usina uuid) TO service_role;


--
-- Name: FUNCTION pode_escrever_obra(p_obra uuid); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.pode_escrever_obra(p_obra uuid) FROM PUBLIC;
GRANT ALL ON FUNCTION public.pode_escrever_obra(p_obra uuid) TO authenticated;
GRANT ALL ON FUNCTION public.pode_escrever_obra(p_obra uuid) TO service_role;


--
-- Name: FUNCTION pode_escrever_obra_ids(); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.pode_escrever_obra_ids() FROM PUBLIC;
GRANT ALL ON FUNCTION public.pode_escrever_obra_ids() TO authenticated;
GRANT ALL ON FUNCTION public.pode_escrever_obra_ids() TO service_role;


--
-- Name: FUNCTION pode_escrever_projeto(p_projeto uuid); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.pode_escrever_projeto(p_projeto uuid) FROM PUBLIC;
GRANT ALL ON FUNCTION public.pode_escrever_projeto(p_projeto uuid) TO authenticated;
GRANT ALL ON FUNCTION public.pode_escrever_projeto(p_projeto uuid) TO service_role;


--
-- Name: FUNCTION pode_escrever_projeto_ids(); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.pode_escrever_projeto_ids() FROM PUBLIC;
GRANT ALL ON FUNCTION public.pode_escrever_projeto_ids() TO authenticated;
GRANT ALL ON FUNCTION public.pode_escrever_projeto_ids() TO service_role;


--
-- Name: FUNCTION pode_escrever_tenant(); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.pode_escrever_tenant() FROM PUBLIC;
GRANT ALL ON FUNCTION public.pode_escrever_tenant() TO authenticated;
GRANT ALL ON FUNCTION public.pode_escrever_tenant() TO service_role;


--
-- Name: FUNCTION pode_fiscalizar_usina(p_obra uuid); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.pode_fiscalizar_usina(p_obra uuid) FROM PUBLIC;
GRANT ALL ON FUNCTION public.pode_fiscalizar_usina(p_obra uuid) TO authenticated;
GRANT ALL ON FUNCTION public.pode_fiscalizar_usina(p_obra uuid) TO service_role;


--
-- Name: FUNCTION pode_gerir_nc(p_obra uuid); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.pode_gerir_nc(p_obra uuid) FROM PUBLIC;
GRANT ALL ON FUNCTION public.pode_gerir_nc(p_obra uuid) TO authenticated;
GRANT ALL ON FUNCTION public.pode_gerir_nc(p_obra uuid) TO service_role;


--
-- Name: FUNCTION pode_mover_nc(p_tarefa uuid); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.pode_mover_nc(p_tarefa uuid) FROM PUBLIC;
GRANT ALL ON FUNCTION public.pode_mover_nc(p_tarefa uuid) TO authenticated;
GRANT ALL ON FUNCTION public.pode_mover_nc(p_tarefa uuid) TO service_role;


--
-- Name: FUNCTION pode_reabrir_lote(p_usina uuid); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.pode_reabrir_lote(p_usina uuid) FROM PUBLIC;
GRANT ALL ON FUNCTION public.pode_reabrir_lote(p_usina uuid) TO authenticated;
GRANT ALL ON FUNCTION public.pode_reabrir_lote(p_usina uuid) TO service_role;


--
-- Name: FUNCTION pode_registrar_saida(p_usina uuid); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.pode_registrar_saida(p_usina uuid) FROM PUBLIC;
GRANT ALL ON FUNCTION public.pode_registrar_saida(p_usina uuid) TO authenticated;
GRANT ALL ON FUNCTION public.pode_registrar_saida(p_usina uuid) TO service_role;


--
-- Name: FUNCTION pode_resolver_conferencia(p_usina uuid); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.pode_resolver_conferencia(p_usina uuid) FROM PUBLIC;
GRANT ALL ON FUNCTION public.pode_resolver_conferencia(p_usina uuid) TO authenticated;
GRANT ALL ON FUNCTION public.pode_resolver_conferencia(p_usina uuid) TO service_role;


--
-- Name: FUNCTION pode_ver_motorista(); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.pode_ver_motorista() FROM PUBLIC;
GRANT ALL ON FUNCTION public.pode_ver_motorista() TO authenticated;
GRANT ALL ON FUNCTION public.pode_ver_motorista() TO service_role;


--
-- Name: FUNCTION pode_ver_motorista_obra(p_obra uuid); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.pode_ver_motorista_obra(p_obra uuid) FROM PUBLIC;
GRANT ALL ON FUNCTION public.pode_ver_motorista_obra(p_obra uuid) TO authenticated;
GRANT ALL ON FUNCTION public.pode_ver_motorista_obra(p_obra uuid) TO service_role;


--
-- Name: FUNCTION reabrir_lote(p_lote uuid, p_justificativa text); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.reabrir_lote(p_lote uuid, p_justificativa text) FROM PUBLIC;
GRANT ALL ON FUNCTION public.reabrir_lote(p_lote uuid, p_justificativa text) TO authenticated;
GRANT ALL ON FUNCTION public.reabrir_lote(p_lote uuid, p_justificativa text) TO service_role;


--
-- Name: FUNCTION recalculo_job_marcar_rodando(p_job uuid); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.recalculo_job_marcar_rodando(p_job uuid) FROM PUBLIC;


--
-- Name: FUNCTION registrar_descarga(p_id uuid, p_obra uuid, p_codigo text, p_rodovia text, p_km numeric, p_faixa text, p_temperatura_c numeric, p_termometro uuid, p_foto_termometro_key text, p_foto_termometro_mime text, p_foto_descarga_key text, p_foto_descarga_mime text, p_data_hora timestamp with time zone, p_gps_lat numeric, p_gps_lng numeric, p_gps_precisao_m numeric, p_gps_lido_em timestamp with time zone, p_aplicacao uuid, p_aplicacao_trecho uuid, p_aplicacao_motivo text, p_aplicacao_espessura numeric, p_aplicacao_camada text, p_justificativa_obra text, p_justificativa_km text, p_aplicacao_periodo uuid); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.registrar_descarga(p_id uuid, p_obra uuid, p_codigo text, p_rodovia text, p_km numeric, p_faixa text, p_temperatura_c numeric, p_termometro uuid, p_foto_termometro_key text, p_foto_termometro_mime text, p_foto_descarga_key text, p_foto_descarga_mime text, p_data_hora timestamp with time zone, p_gps_lat numeric, p_gps_lng numeric, p_gps_precisao_m numeric, p_gps_lido_em timestamp with time zone, p_aplicacao uuid, p_aplicacao_trecho uuid, p_aplicacao_motivo text, p_aplicacao_espessura numeric, p_aplicacao_camada text, p_justificativa_obra text, p_justificativa_km text, p_aplicacao_periodo uuid) FROM PUBLIC;
GRANT ALL ON FUNCTION public.registrar_descarga(p_id uuid, p_obra uuid, p_codigo text, p_rodovia text, p_km numeric, p_faixa text, p_temperatura_c numeric, p_termometro uuid, p_foto_termometro_key text, p_foto_termometro_mime text, p_foto_descarga_key text, p_foto_descarga_mime text, p_data_hora timestamp with time zone, p_gps_lat numeric, p_gps_lng numeric, p_gps_precisao_m numeric, p_gps_lido_em timestamp with time zone, p_aplicacao uuid, p_aplicacao_trecho uuid, p_aplicacao_motivo text, p_aplicacao_espessura numeric, p_aplicacao_camada text, p_justificativa_obra text, p_justificativa_km text, p_aplicacao_periodo uuid) TO authenticated;
GRANT ALL ON FUNCTION public.registrar_descarga(p_id uuid, p_obra uuid, p_codigo text, p_rodovia text, p_km numeric, p_faixa text, p_temperatura_c numeric, p_termometro uuid, p_foto_termometro_key text, p_foto_termometro_mime text, p_foto_descarga_key text, p_foto_descarga_mime text, p_data_hora timestamp with time zone, p_gps_lat numeric, p_gps_lng numeric, p_gps_precisao_m numeric, p_gps_lido_em timestamp with time zone, p_aplicacao uuid, p_aplicacao_trecho uuid, p_aplicacao_motivo text, p_aplicacao_espessura numeric, p_aplicacao_camada text, p_justificativa_obra text, p_justificativa_km text, p_aplicacao_periodo uuid) TO service_role;


--
-- Name: FUNCTION registrar_saida(p_lote uuid, p_caminhao uuid, p_obra uuid, p_rodovia text, p_km numeric, p_sentido text, p_faixa text, p_peso_t numeric, p_temperatura_c numeric, p_termometro uuid, p_foto_termometro_key text, p_foto_termometro_mime text, p_ticket_balanca text, p_codigos text[], p_justificativa_peso text, p_justificativa_empreiteira text, p_motorista_nome text, p_motorista_whatsapp text, p_data_hora timestamp with time zone, p_gps_lat numeric, p_gps_lng numeric, p_gps_precisao_m numeric, p_foto_caminhao_key text, p_foto_caminhao_original_key text, p_foto_caminhao_mime text, p_gps_lido_em timestamp with time zone, p_id uuid); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.registrar_saida(p_lote uuid, p_caminhao uuid, p_obra uuid, p_rodovia text, p_km numeric, p_sentido text, p_faixa text, p_peso_t numeric, p_temperatura_c numeric, p_termometro uuid, p_foto_termometro_key text, p_foto_termometro_mime text, p_ticket_balanca text, p_codigos text[], p_justificativa_peso text, p_justificativa_empreiteira text, p_motorista_nome text, p_motorista_whatsapp text, p_data_hora timestamp with time zone, p_gps_lat numeric, p_gps_lng numeric, p_gps_precisao_m numeric, p_foto_caminhao_key text, p_foto_caminhao_original_key text, p_foto_caminhao_mime text, p_gps_lido_em timestamp with time zone, p_id uuid) FROM PUBLIC;
GRANT ALL ON FUNCTION public.registrar_saida(p_lote uuid, p_caminhao uuid, p_obra uuid, p_rodovia text, p_km numeric, p_sentido text, p_faixa text, p_peso_t numeric, p_temperatura_c numeric, p_termometro uuid, p_foto_termometro_key text, p_foto_termometro_mime text, p_ticket_balanca text, p_codigos text[], p_justificativa_peso text, p_justificativa_empreiteira text, p_motorista_nome text, p_motorista_whatsapp text, p_data_hora timestamp with time zone, p_gps_lat numeric, p_gps_lng numeric, p_gps_precisao_m numeric, p_foto_caminhao_key text, p_foto_caminhao_original_key text, p_foto_caminhao_mime text, p_gps_lido_em timestamp with time zone, p_id uuid) TO authenticated;
GRANT ALL ON FUNCTION public.registrar_saida(p_lote uuid, p_caminhao uuid, p_obra uuid, p_rodovia text, p_km numeric, p_sentido text, p_faixa text, p_peso_t numeric, p_temperatura_c numeric, p_termometro uuid, p_foto_termometro_key text, p_foto_termometro_mime text, p_ticket_balanca text, p_codigos text[], p_justificativa_peso text, p_justificativa_empreiteira text, p_motorista_nome text, p_motorista_whatsapp text, p_data_hora timestamp with time zone, p_gps_lat numeric, p_gps_lng numeric, p_gps_precisao_m numeric, p_foto_caminhao_key text, p_foto_caminhao_original_key text, p_foto_caminhao_mime text, p_gps_lido_em timestamp with time zone, p_id uuid) TO service_role;


--
-- Name: FUNCTION registrar_tentativa(p_chave text, p_limite integer, p_janela_s integer); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.registrar_tentativa(p_chave text, p_limite integer, p_janela_s integer) FROM PUBLIC;


--
-- Name: FUNCTION resolver_conferencia_descarga(p_descarga uuid, p_decisao text, p_justificativa text); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.resolver_conferencia_descarga(p_descarga uuid, p_decisao text, p_justificativa text) FROM PUBLIC;
GRANT ALL ON FUNCTION public.resolver_conferencia_descarga(p_descarga uuid, p_decisao text, p_justificativa text) TO authenticated;
GRANT ALL ON FUNCTION public.resolver_conferencia_descarga(p_descarga uuid, p_decisao text, p_justificativa text) TO service_role;


--
-- Name: FUNCTION resolver_conferencia_saida(p_saida uuid, p_decisao text, p_justificativa text); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.resolver_conferencia_saida(p_saida uuid, p_decisao text, p_justificativa text) FROM PUBLIC;
GRANT ALL ON FUNCTION public.resolver_conferencia_saida(p_saida uuid, p_decisao text, p_justificativa text) TO authenticated;
GRANT ALL ON FUNCTION public.resolver_conferencia_saida(p_saida uuid, p_decisao text, p_justificativa text) TO service_role;


--
-- Name: FUNCTION restaurar_versao(p_entidade_tipo text, p_entidade_id uuid, p_auditoria_id uuid, p_capturado_lat numeric, p_capturado_lng numeric); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.restaurar_versao(p_entidade_tipo text, p_entidade_id uuid, p_auditoria_id uuid, p_capturado_lat numeric, p_capturado_lng numeric) FROM PUBLIC;
GRANT ALL ON FUNCTION public.restaurar_versao(p_entidade_tipo text, p_entidade_id uuid, p_auditoria_id uuid, p_capturado_lat numeric, p_capturado_lng numeric) TO authenticated;


--
-- Name: FUNCTION saida_tem_descarga(p_saida uuid); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.saida_tem_descarga(p_saida uuid) FROM PUBLIC;
GRANT ALL ON FUNCTION public.saida_tem_descarga(p_saida uuid) TO authenticated;
GRANT ALL ON FUNCTION public.saida_tem_descarga(p_saida uuid) TO service_role;


--
-- Name: FUNCTION sondagem_anexo_rascunho_sem_pdf(); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.sondagem_anexo_rascunho_sem_pdf() FROM PUBLIC;


--
-- Name: FUNCTION sondagem_anexo_storage_key_em_uso(p_key text); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.sondagem_anexo_storage_key_em_uso(p_key text) FROM PUBLIC;
GRANT ALL ON FUNCTION public.sondagem_anexo_storage_key_em_uso(p_key text) TO authenticated;


--
-- Name: FUNCTION sondagem_camada_sem_sobreposicao(); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.sondagem_camada_sem_sobreposicao() FROM PUBLIC;
GRANT ALL ON FUNCTION public.sondagem_camada_sem_sobreposicao() TO authenticated;
GRANT ALL ON FUNCTION public.sondagem_camada_sem_sobreposicao() TO service_role;


--
-- Name: FUNCTION sondagem_km_por_ponto(p_projeto uuid, p_ponto public.geometry); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.sondagem_km_por_ponto(p_projeto uuid, p_ponto public.geometry) FROM PUBLIC;
GRANT ALL ON FUNCTION public.sondagem_km_por_ponto(p_projeto uuid, p_ponto public.geometry) TO authenticated;
GRANT ALL ON FUNCTION public.sondagem_km_por_ponto(p_projeto uuid, p_ponto public.geometry) TO service_role;


--
-- Name: FUNCTION sondagem_ponto_por_km(p_projeto uuid, p_rodovia text, p_km numeric, p_lado text, p_afastamento numeric); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.sondagem_ponto_por_km(p_projeto uuid, p_rodovia text, p_km numeric, p_lado text, p_afastamento numeric) FROM PUBLIC;
GRANT ALL ON FUNCTION public.sondagem_ponto_por_km(p_projeto uuid, p_rodovia text, p_km numeric, p_lado text, p_afastamento numeric) TO authenticated;
GRANT ALL ON FUNCTION public.sondagem_ponto_por_km(p_projeto uuid, p_rodovia text, p_km numeric, p_lado text, p_afastamento numeric) TO service_role;


--
-- Name: FUNCTION sondagem_recalcular_cotas(p_projeto uuid); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.sondagem_recalcular_cotas(p_projeto uuid) FROM PUBLIC;
GRANT ALL ON FUNCTION public.sondagem_recalcular_cotas(p_projeto uuid) TO authenticated;


--
-- Name: FUNCTION sondagem_soft_delete_admin(); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.sondagem_soft_delete_admin() FROM PUBLIC;
GRANT ALL ON FUNCTION public.sondagem_soft_delete_admin() TO authenticated;
GRANT ALL ON FUNCTION public.sondagem_soft_delete_admin() TO service_role;


--
-- Name: FUNCTION sondagem_utm_para_ponto(p_e numeric, p_n numeric, p_fuso smallint, p_datum text); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.sondagem_utm_para_ponto(p_e numeric, p_n numeric, p_fuso smallint, p_datum text) FROM PUBLIC;
GRANT ALL ON FUNCTION public.sondagem_utm_para_ponto(p_e numeric, p_n numeric, p_fuso smallint, p_datum text) TO authenticated;
GRANT ALL ON FUNCTION public.sondagem_utm_para_ponto(p_e numeric, p_n numeric, p_fuso smallint, p_datum text) TO service_role;


--
-- Name: FUNCTION sugerir_codigo_usina(p_base text); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.sugerir_codigo_usina(p_base text) FROM PUBLIC;
GRANT ALL ON FUNCTION public.sugerir_codigo_usina(p_base text) TO authenticated;
GRANT ALL ON FUNCTION public.sugerir_codigo_usina(p_base text) TO service_role;


--
-- Name: FUNCTION tarefa_nc_antes_insert(); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.tarefa_nc_antes_insert() FROM PUBLIC;


--
-- Name: FUNCTION tarefa_nc_antes_update(); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.tarefa_nc_antes_update() FROM PUBLIC;


--
-- Name: FUNCTION tarefa_nc_dados_antes_update(); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.tarefa_nc_dados_antes_update() FROM PUBLIC;


--
-- Name: FUNCTION tarefa_nc_depois_insert(); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.tarefa_nc_depois_insert() FROM PUBLIC;


--
-- Name: FUNCTION tarefa_posicao_padrao(); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.tarefa_posicao_padrao() FROM PUBLIC;


--
-- Name: FUNCTION tarefa_rebalancear_coluna(p_obra_id uuid, p_status text); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.tarefa_rebalancear_coluna(p_obra_id uuid, p_status text) FROM PUBLIC;
GRANT ALL ON FUNCTION public.tarefa_rebalancear_coluna(p_obra_id uuid, p_status text) TO authenticated;


--
-- Name: FUNCTION th_corridas(p_projeto uuid); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.th_corridas(p_projeto uuid) FROM PUBLIC;
GRANT ALL ON FUNCTION public.th_corridas(p_projeto uuid) TO service_role;


--
-- Name: FUNCTION th_definir_lotes(p_projeto uuid); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.th_definir_lotes(p_projeto uuid) FROM PUBLIC;
GRANT ALL ON FUNCTION public.th_definir_lotes(p_projeto uuid) TO service_role;


--
-- Name: FUNCTION th_sincronizar(p_projeto uuid); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.th_sincronizar(p_projeto uuid) FROM PUBLIC;
GRANT ALL ON FUNCTION public.th_sincronizar(p_projeto uuid) TO service_role;


--
-- Name: FUNCTION ticket_carga_publico(p_codigo text); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.ticket_carga_publico(p_codigo text) FROM PUBLIC;
GRANT ALL ON FUNCTION public.ticket_carga_publico(p_codigo text) TO service_role;


--
-- Name: FUNCTION touch_updated_at(); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.touch_updated_at() FROM PUBLIC;
GRANT ALL ON FUNCTION public.touch_updated_at() TO authenticated;
GRANT ALL ON FUNCTION public.touch_updated_at() TO service_role;


--
-- Name: FUNCTION trocar_motorista_caminhao(p_caminhao uuid, p_nome text, p_whatsapp text); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.trocar_motorista_caminhao(p_caminhao uuid, p_nome text, p_whatsapp text) FROM PUBLIC;
GRANT ALL ON FUNCTION public.trocar_motorista_caminhao(p_caminhao uuid, p_nome text, p_whatsapp text) TO authenticated;
GRANT ALL ON FUNCTION public.trocar_motorista_caminhao(p_caminhao uuid, p_nome text, p_whatsapp text) TO service_role;


--
-- Name: FUNCTION user_has_obra(p_obra uuid); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.user_has_obra(p_obra uuid) FROM PUBLIC;
GRANT ALL ON FUNCTION public.user_has_obra(p_obra uuid) TO authenticated;


--
-- Name: FUNCTION user_has_project(p_projeto uuid); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.user_has_project(p_projeto uuid) FROM PUBLIC;
GRANT ALL ON FUNCTION public.user_has_project(p_projeto uuid) TO authenticated;
GRANT ALL ON FUNCTION public.user_has_project(p_projeto uuid) TO service_role;


--
-- Name: FUNCTION user_is_gestor_for_obra(p_obra uuid); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.user_is_gestor_for_obra(p_obra uuid) FROM PUBLIC;
GRANT ALL ON FUNCTION public.user_is_gestor_for_obra(p_obra uuid) TO authenticated;


--
-- Name: FUNCTION user_is_gestor_for_usina(p_usina uuid); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.user_is_gestor_for_usina(p_usina uuid) FROM PUBLIC;
GRANT ALL ON FUNCTION public.user_is_gestor_for_usina(p_usina uuid) TO authenticated;
GRANT ALL ON FUNCTION public.user_is_gestor_for_usina(p_usina uuid) TO service_role;


--
-- Name: FUNCTION user_obra_ids(); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.user_obra_ids() FROM PUBLIC;
GRANT ALL ON FUNCTION public.user_obra_ids() TO authenticated;
GRANT ALL ON FUNCTION public.user_obra_ids() TO service_role;


--
-- Name: FUNCTION user_project_ids(); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.user_project_ids() FROM PUBLIC;
GRANT ALL ON FUNCTION public.user_project_ids() TO authenticated;
GRANT ALL ON FUNCTION public.user_project_ids() TO service_role;


--
-- Name: FUNCTION user_usina_ids(); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.user_usina_ids() FROM PUBLIC;
GRANT ALL ON FUNCTION public.user_usina_ids() TO authenticated;
GRANT ALL ON FUNCTION public.user_usina_ids() TO service_role;


--
-- Name: FUNCTION usina_do_tenant(p_usina uuid); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.usina_do_tenant(p_usina uuid) FROM PUBLIC;
GRANT ALL ON FUNCTION public.usina_do_tenant(p_usina uuid) TO authenticated;
GRANT ALL ON FUNCTION public.usina_do_tenant(p_usina uuid) TO service_role;


--
-- Name: FUNCTION usuario_aceitou_politica_vigente(); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.usuario_aceitou_politica_vigente() FROM PUBLIC;
GRANT ALL ON FUNCTION public.usuario_aceitou_politica_vigente() TO authenticated;
GRANT ALL ON FUNCTION public.usuario_aceitou_politica_vigente() TO service_role;


--
-- Name: TABLE aceite_termos; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT ON TABLE public.aceite_termos TO authenticated;


--
-- Name: TABLE amostra; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT,INSERT,UPDATE ON TABLE public.amostra TO authenticated;
GRANT ALL ON TABLE public.amostra TO service_role;


--
-- Name: SEQUENCE amostra_codigo_seq; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT,USAGE ON SEQUENCE public.amostra_codigo_seq TO authenticated;
GRANT ALL ON SEQUENCE public.amostra_codigo_seq TO service_role;


--
-- Name: TABLE anexo; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.anexo TO authenticated;
GRANT ALL ON TABLE public.anexo TO service_role;


--
-- Name: TABLE aplicacao_cbuq; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT,INSERT,UPDATE ON TABLE public.aplicacao_cbuq TO authenticated;
GRANT ALL ON TABLE public.aplicacao_cbuq TO service_role;


--
-- Name: TABLE app_user; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT,INSERT,DELETE ON TABLE public.app_user TO authenticated;
GRANT ALL ON TABLE public.app_user TO service_role;


--
-- Name: COLUMN app_user.nome; Type: ACL; Schema: public; Owner: -
--

GRANT UPDATE(nome) ON TABLE public.app_user TO authenticated;


--
-- Name: COLUMN app_user.email; Type: ACL; Schema: public; Owner: -
--

GRANT UPDATE(email) ON TABLE public.app_user TO authenticated;


--
-- Name: COLUMN app_user.cargo; Type: ACL; Schema: public; Owner: -
--

GRANT UPDATE(cargo) ON TABLE public.app_user TO authenticated;


--
-- Name: COLUMN app_user.setor; Type: ACL; Schema: public; Owner: -
--

GRANT UPDATE(setor) ON TABLE public.app_user TO authenticated;


--
-- Name: TABLE auditoria; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT ON TABLE public.auditoria TO authenticated;
GRANT ALL ON TABLE public.auditoria TO service_role;


--
-- Name: TABLE caminhao; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT,INSERT,UPDATE ON TABLE public.caminhao TO authenticated;
GRANT ALL ON TABLE public.caminhao TO service_role;


--
-- Name: TABLE caminhao_foto; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT,INSERT,UPDATE ON TABLE public.caminhao_foto TO authenticated;
GRANT ALL ON TABLE public.caminhao_foto TO service_role;


--
-- Name: TABLE caminhao_motorista; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT ON TABLE public.caminhao_motorista TO authenticated;
GRANT ALL ON TABLE public.caminhao_motorista TO service_role;


--
-- Name: TABLE corpo_prova; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT,INSERT,UPDATE ON TABLE public.corpo_prova TO authenticated;
GRANT ALL ON TABLE public.corpo_prova TO service_role;


--
-- Name: TABLE descarga_carga; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT ON TABLE public.descarga_carga TO authenticated;
GRANT ALL ON TABLE public.descarga_carga TO service_role;


--
-- Name: TABLE empreiteira; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.empreiteira TO authenticated;
GRANT ALL ON TABLE public.empreiteira TO service_role;


--
-- Name: TABLE ensaio; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.ensaio TO authenticated;
GRANT ALL ON TABLE public.ensaio TO service_role;


--
-- Name: TABLE ensaio_campo; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT,INSERT,UPDATE ON TABLE public.ensaio_campo TO authenticated;
GRANT ALL ON TABLE public.ensaio_campo TO service_role;


--
-- Name: TABLE ensaio_equipamento; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.ensaio_equipamento TO authenticated;
GRANT ALL ON TABLE public.ensaio_equipamento TO service_role;


--
-- Name: TABLE equipamento; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.equipamento TO authenticated;
GRANT ALL ON TABLE public.equipamento TO service_role;


--
-- Name: SEQUENCE equipamento_codigo_seq; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT,USAGE ON SEQUENCE public.equipamento_codigo_seq TO authenticated;
GRANT ALL ON SEQUENCE public.equipamento_codigo_seq TO service_role;


--
-- Name: TABLE equipamento_tipo_ensaio; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.equipamento_tipo_ensaio TO authenticated;
GRANT ALL ON TABLE public.equipamento_tipo_ensaio TO service_role;


--
-- Name: TABLE estudo_concreto; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.estudo_concreto TO authenticated;
GRANT ALL ON TABLE public.estudo_concreto TO service_role;


--
-- Name: TABLE estudo_solo; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.estudo_solo TO authenticated;
GRANT ALL ON TABLE public.estudo_solo TO service_role;


--
-- Name: TABLE etapa_obra; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.etapa_obra TO authenticated;
GRANT ALL ON TABLE public.etapa_obra TO service_role;


--
-- Name: TABLE fe_habilitada; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.fe_habilitada TO authenticated;
GRANT ALL ON TABLE public.fe_habilitada TO service_role;


--
-- Name: SEQUENCE ficha_codigo_exibicao_seq; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT,USAGE ON SEQUENCE public.ficha_codigo_exibicao_seq TO authenticated;
GRANT ALL ON SEQUENCE public.ficha_codigo_exibicao_seq TO service_role;


--
-- Name: TABLE ficha_en_saio; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.ficha_en_saio TO authenticated;
GRANT ALL ON TABLE public.ficha_en_saio TO service_role;


--
-- Name: SEQUENCE ficha_en_saio_seq; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT,USAGE ON SEQUENCE public.ficha_en_saio_seq TO authenticated;
GRANT SELECT,USAGE ON SEQUENCE public.ficha_en_saio_seq TO anon;
GRANT SELECT,USAGE ON SEQUENCE public.ficha_en_saio_seq TO service_role;


--
-- Name: TABLE ficha_en_saio_versao; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT ON TABLE public.ficha_en_saio_versao TO authenticated;
GRANT ALL ON TABLE public.ficha_en_saio_versao TO service_role;


--
-- Name: TABLE ficha_equipamento; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.ficha_equipamento TO authenticated;
GRANT ALL ON TABLE public.ficha_equipamento TO service_role;


--
-- Name: TABLE fornecedor; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.fornecedor TO authenticated;
GRANT ALL ON TABLE public.fornecedor TO service_role;


--
-- Name: TABLE fresagem_registro; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT,INSERT,UPDATE ON TABLE public.fresagem_registro TO authenticated;
GRANT ALL ON TABLE public.fresagem_registro TO service_role;


--
-- Name: TABLE gate_regra; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.gate_regra TO authenticated;
GRANT ALL ON TABLE public.gate_regra TO service_role;


--
-- Name: TABLE jazida; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT,INSERT,UPDATE ON TABLE public.jazida TO authenticated;
GRANT ALL ON TABLE public.jazida TO service_role;


--
-- Name: TABLE jazida_analise; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT,INSERT,UPDATE ON TABLE public.jazida_analise TO authenticated;
GRANT ALL ON TABLE public.jazida_analise TO service_role;


--
-- Name: TABLE jazida_etapa; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT,INSERT,UPDATE ON TABLE public.jazida_etapa TO authenticated;
GRANT ALL ON TABLE public.jazida_etapa TO service_role;


--
-- Name: TABLE jazida_evidencia; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT,INSERT,UPDATE ON TABLE public.jazida_evidencia TO authenticated;
GRANT ALL ON TABLE public.jazida_evidencia TO service_role;


--
-- Name: TABLE jazida_malha; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT,INSERT,UPDATE ON TABLE public.jazida_malha TO authenticated;
GRANT ALL ON TABLE public.jazida_malha TO service_role;


--
-- Name: TABLE jazida_nc; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT,INSERT,UPDATE ON TABLE public.jazida_nc TO authenticated;
GRANT ALL ON TABLE public.jazida_nc TO service_role;


--
-- Name: TABLE laboratorio; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.laboratorio TO authenticated;
GRANT ALL ON TABLE public.laboratorio TO service_role;


--
-- Name: TABLE laboratorio_tipo_ensaio; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.laboratorio_tipo_ensaio TO authenticated;
GRANT ALL ON TABLE public.laboratorio_tipo_ensaio TO service_role;


--
-- Name: TABLE levantamento_rap; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.levantamento_rap TO authenticated;
GRANT ALL ON TABLE public.levantamento_rap TO service_role;


--
-- Name: TABLE ligante; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT ON TABLE public.ligante TO anon;
GRANT SELECT ON TABLE public.ligante TO authenticated;
GRANT ALL ON TABLE public.ligante TO service_role;


--
-- Name: TABLE ligante_ajuste_estoque; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.ligante_ajuste_estoque TO authenticated;
GRANT ALL ON TABLE public.ligante_ajuste_estoque TO service_role;


--
-- Name: TABLE limite_aceite; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.limite_aceite TO authenticated;
GRANT ALL ON TABLE public.limite_aceite TO service_role;


--
-- Name: TABLE limite_campo_regra; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT ON TABLE public.limite_campo_regra TO authenticated;


--
-- Name: TABLE local_entrega; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.local_entrega TO authenticated;
GRANT ALL ON TABLE public.local_entrega TO service_role;


--
-- Name: TABLE lote_concessao; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.lote_concessao TO authenticated;
GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.lote_concessao TO service_role;


--
-- Name: TABLE lote_faixa; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.lote_faixa TO authenticated;
GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.lote_faixa TO service_role;


--
-- Name: TABLE lote_usinagem; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.lote_usinagem TO authenticated;
GRANT ALL ON TABLE public.lote_usinagem TO service_role;


--
-- Name: TABLE malha_cota; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.malha_cota TO authenticated;
GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.malha_cota TO service_role;


--
-- Name: TABLE malha_marco; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.malha_marco TO authenticated;
GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.malha_marco TO service_role;


--
-- Name: TABLE material_petreo_padrao; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT ON TABLE public.material_petreo_padrao TO anon;
GRANT SELECT ON TABLE public.material_petreo_padrao TO authenticated;
GRANT ALL ON TABLE public.material_petreo_padrao TO service_role;


--
-- Name: TABLE nota_fiscal; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.nota_fiscal TO authenticated;
GRANT ALL ON TABLE public.nota_fiscal TO service_role;


--
-- Name: TABLE obra; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.obra TO authenticated;
GRANT ALL ON TABLE public.obra TO service_role;


--
-- Name: TABLE obra_empreiteira; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.obra_empreiteira TO authenticated;
GRANT ALL ON TABLE public.obra_empreiteira TO service_role;


--
-- Name: TABLE obra_faixa; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.obra_faixa TO authenticated;
GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.obra_faixa TO service_role;


--
-- Name: TABLE obra_laboratorio; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.obra_laboratorio TO authenticated;
GRANT ALL ON TABLE public.obra_laboratorio TO service_role;


--
-- Name: TABLE pavimento_camada; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.pavimento_camada TO authenticated;
GRANT ALL ON TABLE public.pavimento_camada TO service_role;


--
-- Name: TABLE pavimento_camada_tipo; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.pavimento_camada_tipo TO authenticated;
GRANT ALL ON TABLE public.pavimento_camada_tipo TO service_role;


--
-- Name: TABLE pavimento_dimensionamento; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.pavimento_dimensionamento TO authenticated;
GRANT ALL ON TABLE public.pavimento_dimensionamento TO service_role;


--
-- Name: TABLE periodo_medicao; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT,INSERT,UPDATE ON TABLE public.periodo_medicao TO authenticated;
GRANT ALL ON TABLE public.periodo_medicao TO service_role;


--
-- Name: TABLE plano_controle_tecnologico; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.plano_controle_tecnologico TO authenticated;
GRANT ALL ON TABLE public.plano_controle_tecnologico TO service_role;


--
-- Name: TABLE plano_qualidade_meta; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.plano_qualidade_meta TO authenticated;
GRANT ALL ON TABLE public.plano_qualidade_meta TO service_role;


--
-- Name: TABLE platform_admin; Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON TABLE public.platform_admin TO service_role;


--
-- Name: TABLE platform_assuncao; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT ON TABLE public.platform_assuncao TO authenticated;
GRANT ALL ON TABLE public.platform_assuncao TO service_role;


--
-- Name: TABLE ponto_coleta; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT,INSERT,UPDATE ON TABLE public.ponto_coleta TO authenticated;
GRANT ALL ON TABLE public.ponto_coleta TO service_role;


--
-- Name: TABLE ponto_coleta_camada; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT,INSERT,UPDATE ON TABLE public.ponto_coleta_camada TO authenticated;
GRANT ALL ON TABLE public.ponto_coleta_camada TO service_role;


--
-- Name: TABLE ponto_coleta_foto; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT,INSERT ON TABLE public.ponto_coleta_foto TO authenticated;
GRANT ALL ON TABLE public.ponto_coleta_foto TO service_role;


--
-- Name: TABLE producao_etapa; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT,INSERT,UPDATE ON TABLE public.producao_etapa TO authenticated;
GRANT ALL ON TABLE public.producao_etapa TO service_role;


--
-- Name: TABLE projeto; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.projeto TO authenticated;
GRANT ALL ON TABLE public.projeto TO service_role;


--
-- Name: TABLE projeto_dosagem; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.projeto_dosagem TO authenticated;
GRANT ALL ON TABLE public.projeto_dosagem TO service_role;


--
-- Name: TABLE projeto_dosagem_componente; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.projeto_dosagem_componente TO authenticated;
GRANT ALL ON TABLE public.projeto_dosagem_componente TO service_role;


--
-- Name: TABLE projeto_dosagem_curva; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.projeto_dosagem_curva TO authenticated;
GRANT ALL ON TABLE public.projeto_dosagem_curva TO service_role;


--
-- Name: TABLE projeto_membership; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.projeto_membership TO authenticated;
GRANT ALL ON TABLE public.projeto_membership TO service_role;


--
-- Name: TABLE rap_ajuste_estoque; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.rap_ajuste_estoque TO authenticated;
GRANT ALL ON TABLE public.rap_ajuste_estoque TO service_role;


--
-- Name: TABLE recalculo_job; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT,INSERT ON TABLE public.recalculo_job TO authenticated;
GRANT ALL ON TABLE public.recalculo_job TO service_role;


--
-- Name: TABLE rota_transporte; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.rota_transporte TO authenticated;
GRANT ALL ON TABLE public.rota_transporte TO service_role;


--
-- Name: TABLE saida_carga; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT ON TABLE public.saida_carga TO authenticated;
GRANT ALL ON TABLE public.saida_carga TO service_role;


--
-- Name: TABLE saida_carga_motorista; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT ON TABLE public.saida_carga_motorista TO authenticated;
GRANT ALL ON TABLE public.saida_carga_motorista TO service_role;


--
-- Name: TABLE segmento; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.segmento TO authenticated;
GRANT ALL ON TABLE public.segmento TO service_role;


--
-- Name: TABLE sondagem; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.sondagem TO authenticated;
GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.sondagem TO service_role;


--
-- Name: TABLE sondagem_anexo; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.sondagem_anexo TO authenticated;
GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.sondagem_anexo TO service_role;


--
-- Name: TABLE sondagem_camada; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.sondagem_camada TO authenticated;
GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.sondagem_camada TO service_role;


--
-- Name: TABLE sondagem_dcp; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.sondagem_dcp TO authenticated;
GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.sondagem_dcp TO service_role;


--
-- Name: TABLE sondagem_lavagem; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.sondagem_lavagem TO authenticated;
GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.sondagem_lavagem TO service_role;


--
-- Name: TABLE sondagem_manobra; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.sondagem_manobra TO authenticated;
GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.sondagem_manobra TO service_role;


--
-- Name: TABLE sondagem_na; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.sondagem_na TO authenticated;
GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.sondagem_na TO service_role;


--
-- Name: TABLE sondagem_spt; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.sondagem_spt TO authenticated;
GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.sondagem_spt TO service_role;


--
-- Name: TABLE sondagem_unidade; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.sondagem_unidade TO authenticated;
GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.sondagem_unidade TO service_role;


--
-- Name: TABLE spot_check_acesso; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.spot_check_acesso TO authenticated;
GRANT ALL ON TABLE public.spot_check_acesso TO service_role;


--
-- Name: TABLE tanque_ligante; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.tanque_ligante TO authenticated;
GRANT ALL ON TABLE public.tanque_ligante TO service_role;


--
-- Name: TABLE tarefa; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT,INSERT,UPDATE ON TABLE public.tarefa TO authenticated;
GRANT ALL ON TABLE public.tarefa TO service_role;


--
-- Name: TABLE tarefa_atribuicao; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT,INSERT,UPDATE ON TABLE public.tarefa_atribuicao TO authenticated;
GRANT ALL ON TABLE public.tarefa_atribuicao TO service_role;


--
-- Name: TABLE tarefa_comentario; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT,INSERT,UPDATE ON TABLE public.tarefa_comentario TO authenticated;
GRANT ALL ON TABLE public.tarefa_comentario TO service_role;


--
-- Name: TABLE tarefa_ficha; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.tarefa_ficha TO authenticated;
GRANT ALL ON TABLE public.tarefa_ficha TO service_role;


--
-- Name: TABLE tarefa_nc; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT ON TABLE public.tarefa_nc TO authenticated;
GRANT ALL ON TABLE public.tarefa_nc TO service_role;


--
-- Name: COLUMN tarefa_nc.origem_nc; Type: ACL; Schema: public; Owner: -
--

GRANT UPDATE(origem_nc) ON TABLE public.tarefa_nc TO authenticated;


--
-- Name: COLUMN tarefa_nc.referencia; Type: ACL; Schema: public; Owner: -
--

GRANT UPDATE(referencia) ON TABLE public.tarefa_nc TO authenticated;


--
-- Name: COLUMN tarefa_nc.disposicao; Type: ACL; Schema: public; Owner: -
--

GRANT UPDATE(disposicao) ON TABLE public.tarefa_nc TO authenticated;


--
-- Name: COLUMN tarefa_nc.disposicao_justificativa; Type: ACL; Schema: public; Owner: -
--

GRANT UPDATE(disposicao_justificativa) ON TABLE public.tarefa_nc TO authenticated;


--
-- Name: COLUMN tarefa_nc.causa_raiz; Type: ACL; Schema: public; Owner: -
--

GRANT UPDATE(causa_raiz) ON TABLE public.tarefa_nc TO authenticated;


--
-- Name: COLUMN tarefa_nc.acao_corretiva; Type: ACL; Schema: public; Owner: -
--

GRANT UPDATE(acao_corretiva) ON TABLE public.tarefa_nc TO authenticated;


--
-- Name: COLUMN tarefa_nc.evidencia_eficacia; Type: ACL; Schema: public; Owner: -
--

GRANT UPDATE(evidencia_eficacia) ON TABLE public.tarefa_nc TO authenticated;


--
-- Name: COLUMN tarefa_nc.motivo_cancelamento; Type: ACL; Schema: public; Owner: -
--

GRANT UPDATE(motivo_cancelamento) ON TABLE public.tarefa_nc TO authenticated;


--
-- Name: TABLE tarefa_subtarefa; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT,INSERT,UPDATE ON TABLE public.tarefa_subtarefa TO authenticated;
GRANT ALL ON TABLE public.tarefa_subtarefa TO service_role;


--
-- Name: TABLE tenant; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT ON TABLE public.tenant TO authenticated;
GRANT ALL ON TABLE public.tenant TO service_role;


--
-- Name: COLUMN tenant.nome; Type: ACL; Schema: public; Owner: -
--

GRANT UPDATE(nome) ON TABLE public.tenant TO authenticated;


--
-- Name: COLUMN tenant.cnpj; Type: ACL; Schema: public; Owner: -
--

GRANT UPDATE(cnpj) ON TABLE public.tenant TO authenticated;


--
-- Name: COLUMN tenant.atualizado_em; Type: ACL; Schema: public; Owner: -
--

GRANT UPDATE(atualizado_em) ON TABLE public.tenant TO authenticated;


--
-- Name: COLUMN tenant.cor_acento; Type: ACL; Schema: public; Owner: -
--

GRANT UPDATE(cor_acento) ON TABLE public.tenant TO authenticated;


--
-- Name: COLUMN tenant.logo_url; Type: ACL; Schema: public; Owner: -
--

GRANT UPDATE(logo_url) ON TABLE public.tenant TO authenticated;


--
-- Name: COLUMN tenant.endereco; Type: ACL; Schema: public; Owner: -
--

GRANT UPDATE(endereco) ON TABLE public.tenant TO authenticated;


--
-- Name: COLUMN tenant.municipio; Type: ACL; Schema: public; Owner: -
--

GRANT UPDATE(municipio) ON TABLE public.tenant TO authenticated;


--
-- Name: COLUMN tenant.uf; Type: ACL; Schema: public; Owner: -
--

GRANT UPDATE(uf) ON TABLE public.tenant TO authenticated;


--
-- Name: COLUMN tenant.cep; Type: ACL; Schema: public; Owner: -
--

GRANT UPDATE(cep) ON TABLE public.tenant TO authenticated;


--
-- Name: COLUMN tenant.politica_qualidade_nome; Type: ACL; Schema: public; Owner: -
--

GRANT UPDATE(politica_qualidade_nome) ON TABLE public.tenant TO authenticated;


--
-- Name: COLUMN tenant.politica_qualidade_codigo; Type: ACL; Schema: public; Owner: -
--

GRANT UPDATE(politica_qualidade_codigo) ON TABLE public.tenant TO authenticated;


--
-- Name: TABLE tenant_politica_privacidade; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT,INSERT ON TABLE public.tenant_politica_privacidade TO authenticated;


--
-- Name: TABLE tipo_obra_cliente; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.tipo_obra_cliente TO authenticated;
GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.tipo_obra_cliente TO service_role;


--
-- Name: TABLE transferencia_rap; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.transferencia_rap TO authenticated;
GRANT ALL ON TABLE public.transferencia_rap TO service_role;


--
-- Name: TABLE trecho; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT,INSERT,UPDATE ON TABLE public.trecho TO authenticated;
GRANT ALL ON TABLE public.trecho TO service_role;


--
-- Name: TABLE trecho_homogeneo; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT ON TABLE public.trecho_homogeneo TO authenticated;
GRANT ALL ON TABLE public.trecho_homogeneo TO service_role;


--
-- Name: TABLE trecho_homogeneo_faixa; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT ON TABLE public.trecho_homogeneo_faixa TO authenticated;
GRANT ALL ON TABLE public.trecho_homogeneo_faixa TO service_role;


--
-- Name: TABLE usina; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT,INSERT,UPDATE ON TABLE public.usina TO authenticated;
GRANT ALL ON TABLE public.usina TO service_role;


--
-- Name: TABLE usina_obra; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT,INSERT ON TABLE public.usina_obra TO authenticated;
GRANT ALL ON TABLE public.usina_obra TO service_role;


--
-- Name: TABLE vw_estoque_ligante_saldo; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT ON TABLE public.vw_estoque_ligante_saldo TO authenticated;


--
-- Name: TABLE vw_estoque_pilha_saldo; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT ON TABLE public.vw_estoque_pilha_saldo TO authenticated;


--
-- Name: TABLE vw_estoque_rap_saldo; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT ON TABLE public.vw_estoque_rap_saldo TO authenticated;


--
-- Name: TABLE vw_estoque_tanque_saldo; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT ON TABLE public.vw_estoque_tanque_saldo TO authenticated;


--
-- Name: TABLE vw_kpi_cep; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT ON TABLE public.vw_kpi_cep TO authenticated;
GRANT SELECT ON TABLE public.vw_kpi_cep TO service_role;


--
-- Name: TABLE vw_kpi_cumprimento; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT ON TABLE public.vw_kpi_cumprimento TO authenticated;
GRANT SELECT ON TABLE public.vw_kpi_cumprimento TO service_role;


--
-- Name: TABLE vw_kpi_fp_medio; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT ON TABLE public.vw_kpi_fp_medio TO authenticated;
GRANT SELECT ON TABLE public.vw_kpi_fp_medio TO service_role;


--
-- Name: TABLE vw_kpi_repeticoes; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT ON TABLE public.vw_kpi_repeticoes TO authenticated;
GRANT SELECT ON TABLE public.vw_kpi_repeticoes TO service_role;


--
-- Name: TABLE vw_kpi_taxa_nc; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT ON TABLE public.vw_kpi_taxa_nc TO authenticated;
GRANT SELECT ON TABLE public.vw_kpi_taxa_nc TO service_role;


--
-- Name: TABLE vw_kpi_tempo_medio; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT ON TABLE public.vw_kpi_tempo_medio TO authenticated;
GRANT SELECT ON TABLE public.vw_kpi_tempo_medio TO service_role;


--
-- Name: TABLE vw_minhas_tarefas; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT ON TABLE public.vw_minhas_tarefas TO authenticated;
GRANT SELECT ON TABLE public.vw_minhas_tarefas TO service_role;


--
-- Name: TABLE vw_pilha_ultimo_levantamento; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT ON TABLE public.vw_pilha_ultimo_levantamento TO authenticated;


--
-- Name: TABLE vw_saida_volume_obra; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT ON TABLE public.vw_saida_volume_obra TO authenticated;
GRANT ALL ON TABLE public.vw_saida_volume_obra TO service_role;


--
-- Name: TABLE vw_tarefas_obra; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT ON TABLE public.vw_tarefas_obra TO authenticated;
GRANT SELECT ON TABLE public.vw_tarefas_obra TO service_role;


--

-- Políticas do storage
CREATE POLICY "campo-fotos insert authenticated" ON storage.objects FOR INSERT TO authenticated WITH CHECK (((bucket_id = 'campo-fotos'::text) AND ((storage.foldername(name))[1] = (public.current_tenant_id())::text)));
CREATE POLICY "campo-fotos read authenticated" ON storage.objects FOR SELECT TO authenticated USING (((bucket_id = 'campo-fotos'::text) AND ((storage.foldername(name))[1] = (public.current_tenant_id())::text)));
CREATE POLICY "nfe-anexos insert authenticated" ON storage.objects FOR INSERT TO authenticated WITH CHECK (((bucket_id = 'nfe-anexos'::text) AND ((storage.foldername(name))[1] = (public.current_tenant_id())::text)));
CREATE POLICY "nfe-anexos read authenticated" ON storage.objects FOR SELECT TO authenticated USING (((bucket_id = 'nfe-anexos'::text) AND ((storage.foldername(name))[1] = (public.current_tenant_id())::text)));
CREATE POLICY "nfe-anexos update authenticated" ON storage.objects FOR UPDATE TO authenticated USING (((bucket_id = 'nfe-anexos'::text) AND ((storage.foldername(name))[1] = (public.current_tenant_id())::text))) WITH CHECK (((bucket_id = 'nfe-anexos'::text) AND ((storage.foldername(name))[1] = (public.current_tenant_id())::text)));
CREATE POLICY "sondagem-anexos delete orfao" ON storage.objects FOR DELETE TO authenticated USING (((bucket_id = 'sondagem-anexos'::text) AND ((storage.foldername(name))[1] = (public.current_tenant_id())::text) AND (NOT public.sondagem_anexo_storage_key_em_uso(name))));
CREATE POLICY "sondagem-anexos insert tenant" ON storage.objects FOR INSERT TO authenticated WITH CHECK (((bucket_id = 'sondagem-anexos'::text) AND ((storage.foldername(name))[1] = (public.current_tenant_id())::text)));
CREATE POLICY "sondagem-anexos read tenant" ON storage.objects FOR SELECT TO authenticated USING (((bucket_id = 'sondagem-anexos'::text) AND ((storage.foldername(name))[1] = (public.current_tenant_id())::text)));
CREATE POLICY "tarefa-anexos delete orfao" ON storage.objects FOR DELETE TO authenticated USING (((bucket_id = 'tarefa-anexos'::text) AND ((storage.foldername(name))[1] = (public.current_tenant_id())::text) AND (NOT public.anexo_storage_key_em_uso(name))));
CREATE POLICY "tarefa-anexos insert tenant" ON storage.objects FOR INSERT TO authenticated WITH CHECK (((bucket_id = 'tarefa-anexos'::text) AND ((storage.foldername(name))[1] = (public.current_tenant_id())::text)));
CREATE POLICY "tarefa-anexos read tenant" ON storage.objects FOR SELECT TO authenticated USING (((bucket_id = 'tarefa-anexos'::text) AND ((storage.foldername(name))[1] = (public.current_tenant_id())::text)));
CREATE POLICY "tenant-logos read public" ON storage.objects FOR SELECT USING ((bucket_id = 'tenant-logos'::text));

-- Catálogo EPSG do PostGIS: leitura aberta, escrita barrada por RLS.
DO $$
BEGIN
  ALTER TABLE public.spatial_ref_sys ENABLE ROW LEVEL SECURITY;
  CREATE POLICY spatial_ref_sys_select ON public.spatial_ref_sys FOR SELECT USING (true);
  GRANT SELECT ON public.spatial_ref_sys, public.geography_columns, public.geometry_columns TO anon;
  GRANT SELECT, INSERT, UPDATE, DELETE ON public.spatial_ref_sys, public.geography_columns, public.geometry_columns TO authenticated;
  GRANT ALL ON public.spatial_ref_sys, public.geography_columns, public.geometry_columns TO service_role;
EXCEPTION WHEN insufficient_privilege THEN
  RAISE NOTICE 'sem permissão de dono sobre as tabelas do PostGIS: RLS e permissões não alteradas';
END $$;

-- Linhas de referência (sem gerar registro de auditoria)
ALTER TABLE public.ligante DISABLE TRIGGER USER;
ALTER TABLE public.limite_campo_regra DISABLE TRIGGER USER;
ALTER TABLE public.material_petreo_padrao DISABLE TRIGGER USER;
INSERT INTO public.ligante (id, codigo, nome, ativo, criado_em, categoria, nome_anp_oficial, descricao_padrao, norma_referencia, url_referencia) VALUES ('ddbe0bf7-dbf5-44ee-96cf-551f3e6f2c53', 'CAP-AB8', 'CAP Borracha (AB-8)', true, '2026-12-07 10:19:46.69936+00', 'cap_modificado_borracha', 'CAP MODIFICADO POR BORRACHA DE PNEU AB8', 'Asfalto-borracha via processo úmido, teor de borracha moída de pneu ~8%. Grau de uso corrente em revestimento.', 'DNIT 111/2009', 'https://www.gov.br/anp/pt-br/assuntos/precos-e-defesa-da-concorrencia/precos/precos-de-produtos-asfalticos');
INSERT INTO public.ligante (id, codigo, nome, ativo, criado_em, categoria, nome_anp_oficial, descricao_padrao, norma_referencia, url_referencia) VALUES ('5d16d156-053c-415c-8704-452c909008ce', 'CAP-60-85-E', 'CAP 60/85 Polímero', true, '2026-12-07 10:19:46.69936+00', 'cap_modificado_polimero', 'CAP MODIFICADO POR POLÍMERO 60-85-E', 'CAP elastomérico SBS 60/85-E: ponto de amolecimento ≥60°C e recuperação elástica ≥85%.', 'DNIT 129/2011', 'https://www.gov.br/anp/pt-br/assuntos/precos-e-defesa-da-concorrencia/precos/precos-de-produtos-asfalticos');
INSERT INTO public.ligante (id, codigo, nome, ativo, criado_em, categoria, nome_anp_oficial, descricao_padrao, norma_referencia, url_referencia) VALUES ('30e22399-8216-4db2-9e7b-e70aa698914f', 'CAP-50-70', 'CAP 50/70', true, '2026-12-07 10:19:46.69936+00', 'cap_convencional', 'CIMENTOS ASFÁLTICOS CAP-50-70', 'Cimento asfáltico de petróleo classificado por penetração 50-70 dmm.', 'Resolução ANP nº 897/2022', 'https://www.gov.br/anp/pt-br/assuntos/precos-e-defesa-da-concorrencia/precos/precos-de-produtos-asfalticos');
INSERT INTO public.ligante (id, codigo, nome, ativo, criado_em, categoria, nome_anp_oficial, descricao_padrao, norma_referencia, url_referencia) VALUES ('2a00de68-14f3-4bd5-bd2b-072a49452382', 'CAP-30-45', 'CAP 30/45', true, '2026-12-07 10:19:46.69936+00', 'cap_convencional', 'CIMENTOS ASFÁLTICOS CAP-30-45', 'Cimento asfáltico de petróleo classificado por penetração 30-45 dmm.', 'Resolução ANP nº 897/2022', 'https://www.gov.br/anp/pt-br/assuntos/precos-e-defesa-da-concorrencia/precos/precos-de-produtos-asfalticos');
INSERT INTO public.ligante (id, codigo, nome, ativo, criado_em, categoria, nome_anp_oficial, descricao_padrao, norma_referencia, url_referencia) VALUES ('bf804233-ea62-4f49-889b-38d08d68ac4d', 'CAP-15-30', 'CAP 15/30 (alto módulo)', true, '2026-12-07 10:19:46.69936+00', 'cap_convencional', NULL, 'CAP de alto módulo, penetração 15-30 dmm. Sem série de preços regional na ANP — cotação direta com a distribuidora.', 'DNIT 184/2018', NULL);
INSERT INTO public.ligante (id, codigo, nome, ativo, criado_em, categoria, nome_anp_oficial, descricao_padrao, norma_referencia, url_referencia) VALUES ('bd0f49f1-e9f9-4982-86b0-c3f2eed74517', 'EMU-RC1C-E', 'Emulsão RC-1C-E (polímero)', true, '2026-12-07 10:19:46.69936+00', 'emulsao_modificada', 'EMULSÕES ASF. MOD. POR POLÍMEROS RC1C-E', 'Emulsão catiônica de ruptura controlada modificada por polímero.', 'DNIT 165/2013', 'https://www.gov.br/anp/pt-br/assuntos/precos-e-defesa-da-concorrencia/precos/precos-de-produtos-asfalticos');
INSERT INTO public.ligante (id, codigo, nome, ativo, criado_em, categoria, nome_anp_oficial, descricao_padrao, norma_referencia, url_referencia) VALUES ('32c448cc-9ec5-4902-8826-96f53435d878', 'EMU-RR2C-E', 'Emulsão RR-2C-E (polímero)', true, '2026-12-07 10:19:46.69936+00', 'emulsao_modificada', 'EMULSÕES ASF. MOD. POR POLÍMEROS RR2C-E', 'Emulsão catiônica de ruptura rápida modificada por polímero.', 'DNIT 165/2013', 'https://www.gov.br/anp/pt-br/assuntos/precos-e-defesa-da-concorrencia/precos/precos-de-produtos-asfalticos');
INSERT INTO public.ligante (id, codigo, nome, ativo, criado_em, categoria, nome_anp_oficial, descricao_padrao, norma_referencia, url_referencia) VALUES ('b96f6685-6909-4cf6-b992-b0f811ea628e', 'EMU-RR1C', 'Emulsão RR-1C', true, '2026-12-07 10:19:46.69936+00', 'emulsao_convencional', 'EMULSÕES ASFÁLTICAS RR-1C', 'Emulsão catiônica convencional de ruptura rápida, mín. 62% CAP.', 'Resolução ANP nº 36/2012', 'https://www.gov.br/anp/pt-br/assuntos/precos-e-defesa-da-concorrencia/precos/precos-de-produtos-asfalticos');
INSERT INTO public.ligante (id, codigo, nome, ativo, criado_em, categoria, nome_anp_oficial, descricao_padrao, norma_referencia, url_referencia) VALUES ('f134ec03-a700-4441-86c0-4c6257c804d9', 'EMU-RR2C', 'Emulsão RR-2C', true, '2026-12-07 10:19:46.69936+00', 'emulsao_convencional', 'EMULSÕES ASFÁLTICAS RR-2C', 'Emulsão catiônica convencional de ruptura rápida, mín. 67% CAP.', 'Resolução ANP nº 36/2012', 'https://www.gov.br/anp/pt-br/assuntos/precos-e-defesa-da-concorrencia/precos/precos-de-produtos-asfalticos');
INSERT INTO public.ligante (id, codigo, nome, ativo, criado_em, categoria, nome_anp_oficial, descricao_padrao, norma_referencia, url_referencia) VALUES ('a51e5d85-caf2-4e1f-99cc-5b7b15816d4f', 'EMU-SELA-TRINCAS', 'Emulsão sela-trincas', true, '2026-12-07 10:19:46.69936+00', 'emulsao_convencional', NULL, 'Produto especial proprietário para selagem de trincas. Sem série de preços na ANP.', NULL, NULL);
INSERT INTO public.ligante (id, codigo, nome, ativo, criado_em, categoria, nome_anp_oficial, descricao_padrao, norma_referencia, url_referencia) VALUES ('c3bb631c-c92e-47a6-a682-a39a13c3db2b', 'ADP-CM30', 'Asfalto diluído CM-30', true, '2026-12-07 10:19:46.69936+00', 'asfalto_diluido', 'ASFALTOS DILUÍDOS CM-30', 'Asfalto diluído de cura média CM-30. Uso típico em imprimação.', 'Resolução ANP nº 2/2010', 'https://www.gov.br/anp/pt-br/assuntos/precos-e-defesa-da-concorrencia/precos/precos-de-produtos-asfalticos');
INSERT INTO public.ligante (id, codigo, nome, ativo, criado_em, categoria, nome_anp_oficial, descricao_padrao, norma_referencia, url_referencia) VALUES ('d22a2b93-7f81-4f67-a5b4-1c38b81b66d8', 'EMU-EAI', 'Emulsão para imprimação (EAI)', true, '2026-12-07 10:19:46.69936+00', 'emulsao_convencional', 'EMULSÃO ASFÁLTICA PARA SERVIÇO DE IMPRIMAÇÃO', 'Emulsão específica para serviço de imprimação — não confundir com RL-1C (lama asfáltica).', 'DNIT 195/2018', 'https://www.gov.br/anp/pt-br/assuntos/precos-e-defesa-da-concorrencia/precos/precos-de-produtos-asfalticos');
INSERT INTO public.ligante (id, codigo, nome, ativo, criado_em, categoria, nome_anp_oficial, descricao_padrao, norma_referencia, url_referencia) VALUES ('654d658e-009b-4874-8fde-e038b7a49747', 'CAP-85-100', 'CAP 85/100', true, '2026-12-07 10:19:49.179046+00', 'cap_convencional', 'CIMENTOS ASFÁLTICOS CAP-85-100', 'Cimento asfáltico de petróleo classificado por penetração 85-100 dmm.', 'Resolução ANP nº 897/2022', 'https://www.gov.br/anp/pt-br/assuntos/precos-e-defesa-da-concorrencia/precos/precos-de-produtos-asfalticos');
INSERT INTO public.ligante (id, codigo, nome, ativo, criado_em, categoria, nome_anp_oficial, descricao_padrao, norma_referencia, url_referencia) VALUES ('20dd236e-1562-463a-9f30-b7d94d925dbe', 'CAP-150-200', 'CAP 150/200', true, '2026-12-07 10:19:49.179046+00', 'cap_convencional', 'CIMENTOS ASFÁLTICOS CAP-150-200', 'Cimento asfáltico de petróleo classificado por penetração 150-200 dmm.', 'Resolução ANP nº 897/2022', 'https://www.gov.br/anp/pt-br/assuntos/precos-e-defesa-da-concorrencia/precos/precos-de-produtos-asfalticos');
INSERT INTO public.ligante (id, codigo, nome, ativo, criado_em, categoria, nome_anp_oficial, descricao_padrao, norma_referencia, url_referencia) VALUES ('3b6e8e3a-4224-4d7a-8781-dfc40ecb4745', 'CAP-55-75-E', 'CAP 55/75 Polímero', true, '2026-12-07 10:19:49.179046+00', 'cap_modificado_polimero', 'CAP MODIFICADO POR POLÍMERO 55-75-E', 'CAP elastomérico SBS 55/75-E.', 'DNIT 129/2011', 'https://www.gov.br/anp/pt-br/assuntos/precos-e-defesa-da-concorrencia/precos/precos-de-produtos-asfalticos');
INSERT INTO public.ligante (id, codigo, nome, ativo, criado_em, categoria, nome_anp_oficial, descricao_padrao, norma_referencia, url_referencia) VALUES ('363b9147-977b-468c-86b7-7e0b322b1454', 'CAP-65-90-E', 'CAP 65/90 Polímero', true, '2026-12-07 10:19:49.179046+00', 'cap_modificado_polimero', 'CAP MODIFICADO POR POLÍMERO 65-90-E', 'CAP elastomérico SBS 65/90-E.', 'DNIT 129/2011', 'https://www.gov.br/anp/pt-br/assuntos/precos-e-defesa-da-concorrencia/precos/precos-de-produtos-asfalticos');
INSERT INTO public.ligante (id, codigo, nome, ativo, criado_em, categoria, nome_anp_oficial, descricao_padrao, norma_referencia, url_referencia) VALUES ('9fd11115-5094-4d2a-a22e-1bee8911a2a9', 'CAP-AB22', 'CAP Borracha (AB-22)', true, '2026-12-07 10:19:49.179046+00', 'cap_modificado_borracha', 'CAP MODIFICADO POR BORRACHA DE PNEU AB22', 'Asfalto-borracha via processo úmido, teor de borracha moída de pneu ~22%.', 'DNIT 111/2009', 'https://www.gov.br/anp/pt-br/assuntos/precos-e-defesa-da-concorrencia/precos/precos-de-produtos-asfalticos');
INSERT INTO public.ligante (id, codigo, nome, ativo, criado_em, categoria, nome_anp_oficial, descricao_padrao, norma_referencia, url_referencia) VALUES ('a348f1f5-9d7b-44e4-9b65-5897d4e37b3d', 'ADP-CM70', 'Asfalto diluído CM-70', true, '2026-12-07 10:19:49.179046+00', 'asfalto_diluido', 'ASFALTOS DILUÍDOS CM-70', 'Asfalto diluído de cura média CM-70.', 'Resolução ANP nº 2/2010', 'https://www.gov.br/anp/pt-br/assuntos/precos-e-defesa-da-concorrencia/precos/precos-de-produtos-asfalticos');
INSERT INTO public.ligante (id, codigo, nome, ativo, criado_em, categoria, nome_anp_oficial, descricao_padrao, norma_referencia, url_referencia) VALUES ('8d8b8fcd-8f80-4615-85f2-a1eef99cb6be', 'ADP-CR70', 'Asfalto diluído CR-70', true, '2026-12-07 10:19:49.179046+00', 'asfalto_diluido', 'ASFALTOS DILUÍDOS CR-70', 'Asfalto diluído de cura rápida CR-70.', 'Resolução ANP nº 2/2010', 'https://www.gov.br/anp/pt-br/assuntos/precos-e-defesa-da-concorrencia/precos/precos-de-produtos-asfalticos');
INSERT INTO public.ligante (id, codigo, nome, ativo, criado_em, categoria, nome_anp_oficial, descricao_padrao, norma_referencia, url_referencia) VALUES ('a07ecc50-ac4d-4990-b94a-c053e7bb5680', 'ADP-CR250', 'Asfalto diluído CR-250', true, '2026-12-07 10:19:49.179046+00', 'asfalto_diluido', 'ASFALTOS DILUÍDOS CR-250', 'Asfalto diluído de cura rápida CR-250.', 'Resolução ANP nº 2/2010', 'https://www.gov.br/anp/pt-br/assuntos/precos-e-defesa-da-concorrencia/precos/precos-de-produtos-asfalticos');
INSERT INTO public.ligante (id, codigo, nome, ativo, criado_em, categoria, nome_anp_oficial, descricao_padrao, norma_referencia, url_referencia) VALUES ('7860f809-043b-4530-a941-f20f097dff57', 'EMU-RM1C', 'Emulsão RM-1C', true, '2026-12-07 10:19:49.179046+00', 'emulsao_convencional', 'EMULSÕES ASFÁLTICAS RM-1C', 'Emulsão catiônica convencional de ruptura média, mín. 62% CAP.', 'Resolução ANP nº 36/2012', 'https://www.gov.br/anp/pt-br/assuntos/precos-e-defesa-da-concorrencia/precos/precos-de-produtos-asfalticos');
INSERT INTO public.ligante (id, codigo, nome, ativo, criado_em, categoria, nome_anp_oficial, descricao_padrao, norma_referencia, url_referencia) VALUES ('50bc01c7-7d2e-4fac-a590-c96b2fd57b45', 'EMU-RM2C', 'Emulsão RM-2C', true, '2026-12-07 10:19:49.179046+00', 'emulsao_convencional', 'EMULSÕES ASFÁLTICAS RM-2C', 'Emulsão catiônica convencional de ruptura média, mín. 65% CAP.', 'Resolução ANP nº 36/2012', 'https://www.gov.br/anp/pt-br/assuntos/precos-e-defesa-da-concorrencia/precos/precos-de-produtos-asfalticos');
INSERT INTO public.ligante (id, codigo, nome, ativo, criado_em, categoria, nome_anp_oficial, descricao_padrao, norma_referencia, url_referencia) VALUES ('7c2bd6ae-5602-41e7-bd71-1989dd847bbb', 'EMU-RL1C', 'Emulsão RL-1C', true, '2026-12-07 10:19:49.179046+00', 'emulsao_convencional', 'EMULSÕES ASFÁLTICAS RL-1C', 'Emulsão catiônica convencional de ruptura lenta, mín. 60% CAP.', 'Resolução ANP nº 36/2012', 'https://www.gov.br/anp/pt-br/assuntos/precos-e-defesa-da-concorrencia/precos/precos-de-produtos-asfalticos');
INSERT INTO public.ligante (id, codigo, nome, ativo, criado_em, categoria, nome_anp_oficial, descricao_padrao, norma_referencia, url_referencia) VALUES ('347fe8b8-94f5-4896-89ae-8c9b46924488', 'EMU-RR1C-E', 'Emulsão RR-1C-E (polímero)', true, '2026-12-07 10:19:49.179046+00', 'emulsao_modificada', 'EMULSÕES ASF. MOD. POR POLÍMEROS RR1C-E', 'Emulsão catiônica de ruptura rápida modificada por polímero.', 'DNIT 165/2013', 'https://www.gov.br/anp/pt-br/assuntos/precos-e-defesa-da-concorrencia/precos/precos-de-produtos-asfalticos');
INSERT INTO public.ligante (id, codigo, nome, ativo, criado_em, categoria, nome_anp_oficial, descricao_padrao, norma_referencia, url_referencia) VALUES ('1ab06aa7-8975-4ee6-a0d0-1db8581b8883', 'EMU-RL1C-E', 'Emulsão RL-1C-E (polímero)', true, '2026-12-07 10:19:49.179046+00', 'emulsao_modificada', 'EMULSÕES ASF. MOD. POR POLÍMEROS RL1C-E', 'Emulsão catiônica de ruptura lenta modificada por polímero.', 'DNIT 165/2013', 'https://www.gov.br/anp/pt-br/assuntos/precos-e-defesa-da-concorrencia/precos/precos-de-produtos-asfalticos');
INSERT INTO public.ligante (id, codigo, nome, ativo, criado_em, categoria, nome_anp_oficial, descricao_padrao, norma_referencia, url_referencia) VALUES ('7073b1d0-5124-4c5a-9571-70a38aea615c', 'EMU-RM1C-E', 'Emulsão RM-1C-E (polímero)', true, '2026-12-07 10:19:49.179046+00', 'emulsao_modificada', 'EMULSÕES ASF. MOD. POR POLÍMEROS RM1C-E', 'Emulsão catiônica de ruptura média modificada por polímero.', 'DNIT 165/2013', 'https://www.gov.br/anp/pt-br/assuntos/precos-e-defesa-da-concorrencia/precos/precos-de-produtos-asfalticos');
INSERT INTO public.limite_campo_regra (tipo, campo, direcao, normativo) VALUES ('asfalto_borracha', 'visc_175_min_cp_ab8', 'min', 800);
INSERT INTO public.limite_campo_regra (tipo, campo, direcao, normativo) VALUES ('asfalto_borracha', 'visc_175_max_cp_ab8', 'max', 2000);
INSERT INTO public.limite_campo_regra (tipo, campo, direcao, normativo) VALUES ('asfalto_borracha', 'visc_175_min_cp_ab22', 'min', 2200);
INSERT INTO public.limite_campo_regra (tipo, campo, direcao, normativo) VALUES ('asfalto_borracha', 'visc_175_max_cp_ab22', 'max', 4000);
INSERT INTO public.limite_campo_regra (tipo, campo, direcao, normativo) VALUES ('asfalto_borracha', 'pa_min_c_ab8', 'min', 55);
INSERT INTO public.limite_campo_regra (tipo, campo, direcao, normativo) VALUES ('asfalto_borracha', 'pa_min_c_ab22', 'min', 57);
INSERT INTO public.limite_campo_regra (tipo, campo, direcao, normativo) VALUES ('asfalto_borracha', 'rec_elastica_min_pct_ab8', 'min', 50);
INSERT INTO public.limite_campo_regra (tipo, campo, direcao, normativo) VALUES ('asfalto_borracha', 'rec_elastica_min_pct_ab22', 'min', 55);
INSERT INTO public.limite_campo_regra (tipo, campo, direcao, normativo) VALUES ('asfalto_borracha', 'delta_pa_rtfot_max_c', 'max', 10);
INSERT INTO public.limite_campo_regra (tipo, campo, direcao, normativo) VALUES ('asfalto_borracha', 'fulgor_min_c', 'min', 235);
INSERT INTO public.limite_campo_regra (tipo, campo, direcao, normativo) VALUES ('asfalto_borracha', 'separacao_fase_max_c', 'max', 9);
INSERT INTO public.limite_campo_regra (tipo, campo, direcao, normativo) VALUES ('asfalto_borracha', 'pen_retida_min_pct', 'min', 55);
INSERT INTO public.limite_campo_regra (tipo, campo, direcao, normativo) VALUES ('asfalto_borracha', 'rec_elastica_rtfot_min_pct', 'min', 100);
INSERT INTO public.limite_campo_regra (tipo, campo, direcao, normativo) VALUES ('asfalto_borracha', 'perda_massa_max_pct', 'max', 1);
INSERT INTO public.limite_campo_regra (tipo, campo, direcao, normativo) VALUES ('asfalto_borracha', 'pen_min_dmm', 'min', 30);
INSERT INTO public.limite_campo_regra (tipo, campo, direcao, normativo) VALUES ('asfalto_borracha', 'pen_max_dmm', 'max', 70);
INSERT INTO public.limite_campo_regra (tipo, campo, direcao, normativo) VALUES ('cap_30_45', 'visc_135_min_cp', 'min', 374);
INSERT INTO public.limite_campo_regra (tipo, campo, direcao, normativo) VALUES ('cap_30_45', 'visc_150_min_cp', 'min', 203);
INSERT INTO public.limite_campo_regra (tipo, campo, direcao, normativo) VALUES ('cap_30_45', 'visc_177_min_cp', 'min', 76);
INSERT INTO public.limite_campo_regra (tipo, campo, direcao, normativo) VALUES ('cap_30_45', 'visc_177_max_cp', 'max', 285);
INSERT INTO public.limite_campo_regra (tipo, campo, direcao, normativo) VALUES ('cap_30_45', 'fulgor_min_c', 'min', 235);
INSERT INTO public.limite_campo_regra (tipo, campo, direcao, normativo) VALUES ('cap_30_45', 'pen_retida_min_pct', 'min', 60);
INSERT INTO public.limite_campo_regra (tipo, campo, direcao, normativo) VALUES ('cap_30_45', 'duct_rtfot_min_cm', 'min', 10);
INSERT INTO public.limite_campo_regra (tipo, campo, direcao, normativo) VALUES ('cap_30_45', 'pen_min_dmm', 'min', 30);
INSERT INTO public.limite_campo_regra (tipo, campo, direcao, normativo) VALUES ('cap_30_45', 'pen_max_dmm', 'max', 45);
INSERT INTO public.limite_campo_regra (tipo, campo, direcao, normativo) VALUES ('cap_30_45', 'duct_min_cm', 'min', 60);
INSERT INTO public.limite_campo_regra (tipo, campo, direcao, normativo) VALUES ('cap_30_45', 'pa_min_c', 'min', 52);
INSERT INTO public.limite_campo_regra (tipo, campo, direcao, normativo) VALUES ('cap_30_45', 'pa_max_c', 'max', 1000);
INSERT INTO public.limite_campo_regra (tipo, campo, direcao, normativo) VALUES ('cap_30_45', 'ist_min', 'min', -1.5);
INSERT INTO public.limite_campo_regra (tipo, campo, direcao, normativo) VALUES ('cap_30_45', 'ist_max', 'max', 0.7);
INSERT INTO public.limite_campo_regra (tipo, campo, direcao, normativo) VALUES ('cap_30_45', 'perda_massa_max_pct', 'max', 0.5);
INSERT INTO public.limite_campo_regra (tipo, campo, direcao, normativo) VALUES ('cap_30_45', 'delta_pa_rtfot_max_c', 'max', 8);
INSERT INTO public.limite_campo_regra (tipo, campo, direcao, normativo) VALUES ('cap_50_70', 'visc_135_min_cp', 'min', 274);
INSERT INTO public.limite_campo_regra (tipo, campo, direcao, normativo) VALUES ('cap_50_70', 'visc_150_min_cp', 'min', 112);
INSERT INTO public.limite_campo_regra (tipo, campo, direcao, normativo) VALUES ('cap_50_70', 'visc_177_min_cp', 'min', 57);
INSERT INTO public.limite_campo_regra (tipo, campo, direcao, normativo) VALUES ('cap_50_70', 'visc_177_max_cp', 'max', 285);
INSERT INTO public.limite_campo_regra (tipo, campo, direcao, normativo) VALUES ('cap_50_70', 'fulgor_min_c', 'min', 235);
INSERT INTO public.limite_campo_regra (tipo, campo, direcao, normativo) VALUES ('cap_50_70', 'pen_retida_min_pct', 'min', 55);
INSERT INTO public.limite_campo_regra (tipo, campo, direcao, normativo) VALUES ('cap_50_70', 'duct_rtfot_min_cm', 'min', 20);
INSERT INTO public.limite_campo_regra (tipo, campo, direcao, normativo) VALUES ('cap_50_70', 'pen_min_dmm', 'min', 50);
INSERT INTO public.limite_campo_regra (tipo, campo, direcao, normativo) VALUES ('cap_50_70', 'pen_max_dmm', 'max', 70);
INSERT INTO public.limite_campo_regra (tipo, campo, direcao, normativo) VALUES ('cap_50_70', 'duct_min_cm', 'min', 60);
INSERT INTO public.limite_campo_regra (tipo, campo, direcao, normativo) VALUES ('cap_50_70', 'pa_min_c', 'min', 46);
INSERT INTO public.limite_campo_regra (tipo, campo, direcao, normativo) VALUES ('cap_50_70', 'pa_max_c', 'max', 1000);
INSERT INTO public.limite_campo_regra (tipo, campo, direcao, normativo) VALUES ('cap_50_70', 'ist_min', 'min', -1.5);
INSERT INTO public.limite_campo_regra (tipo, campo, direcao, normativo) VALUES ('cap_50_70', 'ist_max', 'max', 0.7);
INSERT INTO public.limite_campo_regra (tipo, campo, direcao, normativo) VALUES ('cap_50_70', 'perda_massa_max_pct', 'max', 0.5);
INSERT INTO public.limite_campo_regra (tipo, campo, direcao, normativo) VALUES ('cap_50_70', 'delta_pa_rtfot_max_c', 'max', 8);
INSERT INTO public.limite_campo_regra (tipo, campo, direcao, normativo) VALUES ('cap_polimero_60_85', 'visc_135_max_cp', 'max', 3000);
INSERT INTO public.limite_campo_regra (tipo, campo, direcao, normativo) VALUES ('cap_polimero_60_85', 'visc_150_max_cp', 'max', 2000);
INSERT INTO public.limite_campo_regra (tipo, campo, direcao, normativo) VALUES ('cap_polimero_60_85', 'visc_177_max_cp', 'max', 1000);
INSERT INTO public.limite_campo_regra (tipo, campo, direcao, normativo) VALUES ('cap_polimero_60_85', 'pen_min_dmm', 'min', 40);
INSERT INTO public.limite_campo_regra (tipo, campo, direcao, normativo) VALUES ('cap_polimero_60_85', 'pen_max_dmm', 'max', 70);
INSERT INTO public.limite_campo_regra (tipo, campo, direcao, normativo) VALUES ('cap_polimero_60_85', 'pa_min_c', 'min', 60);
INSERT INTO public.limite_campo_regra (tipo, campo, direcao, normativo) VALUES ('cap_polimero_60_85', 'rec_elastica_min_pct', 'min', 85);
INSERT INTO public.limite_campo_regra (tipo, campo, direcao, normativo) VALUES ('cap_polimero_60_85', 'fulgor_min_c', 'min', 235);
INSERT INTO public.limite_campo_regra (tipo, campo, direcao, normativo) VALUES ('cap_polimero_60_85', 'separacao_fase_max_c', 'max', 5);
INSERT INTO public.limite_campo_regra (tipo, campo, direcao, normativo) VALUES ('cap_polimero_60_85', 'pen_retida_min_pct', 'min', 60);
INSERT INTO public.limite_campo_regra (tipo, campo, direcao, normativo) VALUES ('cap_polimero_60_85', 'delta_pa_rtfot_min_c', 'min', -5);
INSERT INTO public.limite_campo_regra (tipo, campo, direcao, normativo) VALUES ('cap_polimero_60_85', 'delta_pa_rtfot_max_c', 'max', 7);
INSERT INTO public.limite_campo_regra (tipo, campo, direcao, normativo) VALUES ('cap_polimero_60_85', 'rec_elastica_retida_min_pct', 'min', 80);
INSERT INTO public.limite_campo_regra (tipo, campo, direcao, normativo) VALUES ('cap_polimero_60_85', 'perda_massa_max_pct', 'max', 1);
INSERT INTO public.limite_campo_regra (tipo, campo, direcao, normativo) VALUES ('dui_rrt', 'rrt_min_percent', 'min', 70);
INSERT INTO public.limite_campo_regra (tipo, campo, direcao, normativo) VALUES ('equivalente_areia', 'ea_min_pct', 'min', 55);
INSERT INTO public.limite_campo_regra (tipo, campo, direcao, normativo) VALUES ('faixa_temperatura', 'aplicacao_tol_c', 'max', 5);
INSERT INTO public.limite_campo_regra (tipo, campo, direcao, normativo) VALUES ('faixa_temperatura', 'ambiente_min_c', 'min', 10);
INSERT INTO public.limite_campo_regra (tipo, campo, direcao, normativo) VALUES ('faixa_temperatura', 'trafego_max_c', 'max', 46);
INSERT INTO public.limite_campo_regra (tipo, campo, direcao, normativo) VALUES ('faixa_temperatura', 'ambiente_min_fino_c', 'min', 15);
INSERT INTO public.limite_campo_regra (tipo, campo, direcao, normativo) VALUES ('faixa_temperatura', 'espessura_fina_cm', 'min', 3);
INSERT INTO public.limite_campo_regra (tipo, campo, direcao, normativo) VALUES ('faixa_trabalho', 'tol_1', 'max', 7);
INSERT INTO public.limite_campo_regra (tipo, campo, direcao, normativo) VALUES ('faixa_trabalho', 'tol_3_4', 'max', 7);
INSERT INTO public.limite_campo_regra (tipo, campo, direcao, normativo) VALUES ('faixa_trabalho', 'tol_1_2', 'max', 7);
INSERT INTO public.limite_campo_regra (tipo, campo, direcao, normativo) VALUES ('faixa_trabalho', 'tol_3_8', 'max', 7);
INSERT INTO public.limite_campo_regra (tipo, campo, direcao, normativo) VALUES ('faixa_trabalho', 'tol_1_4', 'max', 7);
INSERT INTO public.limite_campo_regra (tipo, campo, direcao, normativo) VALUES ('faixa_trabalho', 'tol_4', 'max', 5);
INSERT INTO public.limite_campo_regra (tipo, campo, direcao, normativo) VALUES ('faixa_trabalho', 'tol_8', 'max', 5);
INSERT INTO public.limite_campo_regra (tipo, campo, direcao, normativo) VALUES ('faixa_trabalho', 'tol_16', 'max', 5);
INSERT INTO public.limite_campo_regra (tipo, campo, direcao, normativo) VALUES ('faixa_trabalho', 'tol_30', 'max', 5);
INSERT INTO public.limite_campo_regra (tipo, campo, direcao, normativo) VALUES ('faixa_trabalho', 'tol_50', 'max', 4);
INSERT INTO public.limite_campo_regra (tipo, campo, direcao, normativo) VALUES ('faixa_trabalho', 'tol_100', 'max', 3);
INSERT INTO public.limite_campo_regra (tipo, campo, direcao, normativo) VALUES ('faixa_trabalho', 'tol_200', 'max', 2);
INSERT INTO public.limite_campo_regra (tipo, campo, direcao, normativo) VALUES ('filer_betume', 'filer_min', 'min', 0.6);
INSERT INTO public.limite_campo_regra (tipo, campo, direcao, normativo) VALUES ('filer_betume', 'filer_max', 'max', 1.6);
INSERT INTO public.limite_campo_regra (tipo, campo, direcao, normativo) VALUES ('gc_solo', 'corpo_aterro_min_pct', 'min', 100);
INSERT INTO public.limite_campo_regra (tipo, campo, direcao, normativo) VALUES ('gc_solo', 'camada_final_min_pct', 'min', 100);
INSERT INTO public.limite_campo_regra (tipo, campo, direcao, normativo) VALUES ('gc_solo', 'subleito_reforco_min_pct', 'min', 100);
INSERT INTO public.limite_campo_regra (tipo, campo, direcao, normativo) VALUES ('gc_solo', 'sub_base_min_pct', 'min', 100);
INSERT INTO public.limite_campo_regra (tipo, campo, direcao, normativo) VALUES ('gc_solo', 'base_min_pct', 'min', 100);
INSERT INTO public.limite_campo_regra (tipo, campo, direcao, normativo) VALUES ('grau_compactacao', 'gc_min_percent', 'min', 92);
INSERT INTO public.limite_campo_regra (tipo, campo, direcao, normativo) VALUES ('grau_compactacao', 'gc_max_percent', 'max', 100);
INSERT INTO public.limite_campo_regra (tipo, campo, direcao, normativo) VALUES ('iri', 'novo_max_m_km', 'max', 1.9);
INSERT INTO public.limite_campo_regra (tipo, campo, direcao, normativo) VALUES ('iri', 'restauracao_max_m_km', 'max', 2.4);
INSERT INTO public.limite_campo_regra (tipo, campo, direcao, normativo) VALUES ('isc_expansao', 'aterro_corpo_isc_min', 'min', 2);
INSERT INTO public.limite_campo_regra (tipo, campo, direcao, normativo) VALUES ('isc_expansao', 'aterro_corpo_exp_max', 'max', 4);
INSERT INTO public.limite_campo_regra (tipo, campo, direcao, normativo) VALUES ('isc_expansao', 'aterro_camada_final_isc_min', 'min', 2);
INSERT INTO public.limite_campo_regra (tipo, campo, direcao, normativo) VALUES ('isc_expansao', 'aterro_camada_final_exp_max', 'max', 2);
INSERT INTO public.limite_campo_regra (tipo, campo, direcao, normativo) VALUES ('isc_expansao', 'reforco_isc_min', 'min', 20);
INSERT INTO public.limite_campo_regra (tipo, campo, direcao, normativo) VALUES ('isc_expansao', 'reforco_exp_max', 'max', 1);
INSERT INTO public.limite_campo_regra (tipo, campo, direcao, normativo) VALUES ('isc_expansao', 'sub_base_isc_min', 'min', 20);
INSERT INTO public.limite_campo_regra (tipo, campo, direcao, normativo) VALUES ('isc_expansao', 'sub_base_exp_max', 'max', 1);
INSERT INTO public.limite_campo_regra (tipo, campo, direcao, normativo) VALUES ('isc_expansao', 'base_isc_min', 'min', 60);
INSERT INTO public.limite_campo_regra (tipo, campo, direcao, normativo) VALUES ('isc_expansao', 'base_exp_max', 'max', 0.5);
INSERT INTO public.limite_campo_regra (tipo, campo, direcao, normativo) VALUES ('marshall_cp', 'absorcao_max_pct', 'max', 2);
INSERT INTO public.limite_campo_regra (tipo, campo, direcao, normativo) VALUES ('marshall_cp', 'espessura_min_mm', 'min', 61);
INSERT INTO public.limite_campo_regra (tipo, campo, direcao, normativo) VALUES ('marshall_cp', 'espessura_max_mm', 'max', 66);
INSERT INTO public.limite_campo_regra (tipo, campo, direcao, normativo) VALUES ('marshall_cp', 'estab_min_kn', 'min', 4.903);
INSERT INTO public.limite_campo_regra (tipo, campo, direcao, normativo) VALUES ('marshall_cp', 'fluxo_min_mm', 'min', 2);
INSERT INTO public.limite_campo_regra (tipo, campo, direcao, normativo) VALUES ('marshall_cp', 'fluxo_max_mm', 'max', 4);
INSERT INTO public.limite_campo_regra (tipo, campo, direcao, normativo) VALUES ('meta_gc', 'min_percent', 'min', 97);
INSERT INTO public.limite_campo_regra (tipo, campo, direcao, normativo) VALUES ('rt_minima', 'rt_min_mpa', 'min', 0.65);
INSERT INTO public.limite_campo_regra (tipo, campo, direcao, normativo) VALUES ('temperatura_mistura', 'tol_c', 'max', 5);
INSERT INTO public.limite_campo_regra (tipo, campo, direcao, normativo) VALUES ('temperatura_mistura', 'compactacao_min_c', 'min', 145);
INSERT INTO public.limite_campo_regra (tipo, campo, direcao, normativo) VALUES ('temperatura_mistura', 'teto_sem_alvo_c', 'max', 177);
INSERT INTO public.limite_campo_regra (tipo, campo, direcao, normativo) VALUES ('textura_pista', 'hs_min_mm', 'min', 0);
INSERT INTO public.limite_campo_regra (tipo, campo, direcao, normativo) VALUES ('textura_pista', 'hs_max_mm', 'max', 100);
INSERT INTO public.limite_campo_regra (tipo, campo, direcao, normativo) VALUES ('textura_pista', 'hs_abs_min_mm', 'min', 0);
INSERT INTO public.limite_campo_regra (tipo, campo, direcao, normativo) VALUES ('textura_pista', 'vrd_min', 'min', 47);
INSERT INTO public.limite_campo_regra (tipo, campo, direcao, normativo) VALUES ('tolerancia_densidade', 'gmm_replicas_max', 'max', 0.02);
INSERT INTO public.limite_campo_regra (tipo, campo, direcao, normativo) VALUES ('tolerancia_densidade', 'gmb_grupo_max', 'max', 0.02);
INSERT INTO public.limite_campo_regra (tipo, campo, direcao, normativo) VALUES ('tolerancia_densidade', 'calibracao_densimetro_max', 'max', 0.04);
INSERT INTO public.limite_campo_regra (tipo, campo, direcao, normativo) VALUES ('tolerancia_espessura', 'tol_percent', 'max', 5);
INSERT INTO public.limite_campo_regra (tipo, campo, direcao, normativo) VALUES ('tolerancia_espessura', 'janela_m', 'max', 100);
INSERT INTO public.limite_campo_regra (tipo, campo, direcao, normativo) VALUES ('tolerancia_espessura', 'tol_media_percent', 'max', 5);
INSERT INTO public.limite_campo_regra (tipo, campo, direcao, normativo) VALUES ('tolerancia_teor', 'pp_ate_20_rap', 'max', 0.7);
INSERT INTO public.limite_campo_regra (tipo, campo, direcao, normativo) VALUES ('tolerancia_teor', 'pp_20_30_rap', 'max', 0.4);
INSERT INTO public.limite_campo_regra (tipo, campo, direcao, normativo) VALUES ('tolerancia_teor', 'pp_acima_30_rap', 'max', 0.3);
INSERT INTO public.limite_campo_regra (tipo, campo, direcao, normativo) VALUES ('tolerancia_teor_contrato', 'tolerancia_pct', 'max', 0.3);
INSERT INTO public.limite_campo_regra (tipo, campo, direcao, normativo) VALUES ('tolerancia_teor_contrato', 'tolerancia_media_pct', 'max', 0.3);
INSERT INTO public.limite_campo_regra (tipo, campo, direcao, normativo) VALUES ('umidade_agregado', 'graudo_max_pct', 'max', 100);
INSERT INTO public.limite_campo_regra (tipo, campo, direcao, normativo) VALUES ('umidade_agregado', 'miudo_max_pct', 'max', 100);
INSERT INTO public.limite_campo_regra (tipo, campo, direcao, normativo) VALUES ('umidade_compactacao', 'corpo_aterro_abaixo_pp', 'max', 2);
INSERT INTO public.limite_campo_regra (tipo, campo, direcao, normativo) VALUES ('umidade_compactacao', 'corpo_aterro_acima_pp', 'max', 2);
INSERT INTO public.limite_campo_regra (tipo, campo, direcao, normativo) VALUES ('umidade_compactacao', 'camada_final_abaixo_pp', 'max', 2);
INSERT INTO public.limite_campo_regra (tipo, campo, direcao, normativo) VALUES ('umidade_compactacao', 'camada_final_acima_pp', 'max', 2);
INSERT INTO public.limite_campo_regra (tipo, campo, direcao, normativo) VALUES ('umidade_compactacao', 'subleito_reforco_abaixo_pp', 'max', 2);
INSERT INTO public.limite_campo_regra (tipo, campo, direcao, normativo) VALUES ('umidade_compactacao', 'subleito_reforco_acima_pp', 'max', 2);
INSERT INTO public.limite_campo_regra (tipo, campo, direcao, normativo) VALUES ('umidade_compactacao', 'sub_base_abaixo_pp', 'max', 2);
INSERT INTO public.limite_campo_regra (tipo, campo, direcao, normativo) VALUES ('umidade_compactacao', 'sub_base_acima_pp', 'max', 2);
INSERT INTO public.limite_campo_regra (tipo, campo, direcao, normativo) VALUES ('umidade_compactacao', 'base_abaixo_pp', 'max', 2);
INSERT INTO public.limite_campo_regra (tipo, campo, direcao, normativo) VALUES ('umidade_compactacao', 'base_acima_pp', 'max', 2);
INSERT INTO public.limite_campo_regra (tipo, campo, direcao, normativo) VALUES ('umidade_mistura', 'max_pct', 'max', 0.3);
INSERT INTO public.limite_campo_regra (tipo, campo, direcao, normativo) VALUES ('umidade_mistura', 'max_pct_basaltico', 'max', 0.3);
INSERT INTO public.limite_campo_regra (tipo, campo, direcao, normativo) VALUES ('volumetria_rbv', 'min', 'min', 65);
INSERT INTO public.limite_campo_regra (tipo, campo, direcao, normativo) VALUES ('volumetria_rbv', 'max', 'max', 75);
INSERT INTO public.limite_campo_regra (tipo, campo, direcao, normativo) VALUES ('volumetria_vam', 'tnm_9_5_vv3', 'min', 14);
INSERT INTO public.limite_campo_regra (tipo, campo, direcao, normativo) VALUES ('volumetria_vam', 'tnm_9_5_vv4', 'min', 15);
INSERT INTO public.limite_campo_regra (tipo, campo, direcao, normativo) VALUES ('volumetria_vam', 'tnm_9_5_vv5', 'min', 16);
INSERT INTO public.limite_campo_regra (tipo, campo, direcao, normativo) VALUES ('volumetria_vam', 'tnm_12_5_vv3', 'min', 13);
INSERT INTO public.limite_campo_regra (tipo, campo, direcao, normativo) VALUES ('volumetria_vam', 'tnm_12_5_vv4', 'min', 14);
INSERT INTO public.limite_campo_regra (tipo, campo, direcao, normativo) VALUES ('volumetria_vam', 'tnm_12_5_vv5', 'min', 15);
INSERT INTO public.limite_campo_regra (tipo, campo, direcao, normativo) VALUES ('volumetria_vam', 'tnm_19_vv3', 'min', 12);
INSERT INTO public.limite_campo_regra (tipo, campo, direcao, normativo) VALUES ('volumetria_vam', 'tnm_19_vv4', 'min', 13);
INSERT INTO public.limite_campo_regra (tipo, campo, direcao, normativo) VALUES ('volumetria_vam', 'tnm_19_vv5', 'min', 14);
INSERT INTO public.limite_campo_regra (tipo, campo, direcao, normativo) VALUES ('volumetria_vam', 'tnm_25_vv3', 'min', 11);
INSERT INTO public.limite_campo_regra (tipo, campo, direcao, normativo) VALUES ('volumetria_vam', 'tnm_25_vv4', 'min', 12);
INSERT INTO public.limite_campo_regra (tipo, campo, direcao, normativo) VALUES ('volumetria_vam', 'tnm_25_vv5', 'min', 13);
INSERT INTO public.limite_campo_regra (tipo, campo, direcao, normativo) VALUES ('volumetria_vv', 'rolamento_min', 'min', 3);
INSERT INTO public.limite_campo_regra (tipo, campo, direcao, normativo) VALUES ('volumetria_vv', 'rolamento_max', 'max', 5);
INSERT INTO public.limite_campo_regra (tipo, campo, direcao, normativo) VALUES ('volumetria_vv', 'binder_min', 'min', 3);
INSERT INTO public.limite_campo_regra (tipo, campo, direcao, normativo) VALUES ('volumetria_vv', 'binder_max', 'max', 5);
INSERT INTO public.limite_campo_regra (tipo, campo, direcao, normativo) VALUES ('vv_campo', 'vv_min_pct', 'min', 0);
INSERT INTO public.limite_campo_regra (tipo, campo, direcao, normativo) VALUES ('vv_campo', 'vv_max_pct', 'max', 100);
INSERT INTO public.limite_campo_regra (tipo, campo, direcao, normativo) VALUES ('indice_forma', 'forma_max', 'max', 2);
INSERT INTO public.material_petreo_padrao (id, codigo, nome, categoria, densidade_solta_t_m3, densidade_compactada_t_m3, densidade_real_t_m3, descricao_padrao, norma_referencia, url_referencia, ativo, criado_em) VALUES ('633abdaa-4da9-4ad9-8a4b-ae6812b56ae5', 'PETREO-BRITA0', 'Brita 0 (pedrisco)', 'petreo', 1.450, 1.550, 2.680, 'Agregado britado, granulometria fina (pedrisco).', 'DNIT/FGV — agregado britado', NULL, true, '2026-12-07 10:19:49.179046+00');
INSERT INTO public.material_petreo_padrao (id, codigo, nome, categoria, densidade_solta_t_m3, densidade_compactada_t_m3, densidade_real_t_m3, descricao_padrao, norma_referencia, url_referencia, ativo, criado_em) VALUES ('635dce5d-96a1-415e-b5f8-8fed25cbc4c3', 'PETREO-BRITA1', 'Brita 1', 'petreo', 1.400, 1.550, 2.680, 'Agregado britado, granulometria média.', 'DNIT/FGV — agregado britado', NULL, true, '2026-12-07 10:19:49.179046+00');
INSERT INTO public.material_petreo_padrao (id, codigo, nome, categoria, densidade_solta_t_m3, densidade_compactada_t_m3, densidade_real_t_m3, descricao_padrao, norma_referencia, url_referencia, ativo, criado_em) VALUES ('56481df3-426c-4ca8-9a7a-b80b0593c4a6', 'PETREO-BRITA2', 'Brita 2', 'petreo', 1.380, 1.520, 2.680, 'Agregado britado, granulometria média-grossa.', 'DNIT/FGV — agregado britado', NULL, true, '2026-12-07 10:19:49.179046+00');
INSERT INTO public.material_petreo_padrao (id, codigo, nome, categoria, densidade_solta_t_m3, densidade_compactada_t_m3, densidade_real_t_m3, descricao_padrao, norma_referencia, url_referencia, ativo, criado_em) VALUES ('959650ef-4334-48a1-bd7f-cd243a7dd623', 'PETREO-BRITA3', 'Brita 3', 'petreo', 1.360, 1.500, 2.680, 'Agregado britado, granulometria grossa.', 'DNIT/FGV — agregado britado', NULL, true, '2026-12-07 10:19:49.179046+00');
INSERT INTO public.material_petreo_padrao (id, codigo, nome, categoria, densidade_solta_t_m3, densidade_compactada_t_m3, densidade_real_t_m3, descricao_padrao, norma_referencia, url_referencia, ativo, criado_em) VALUES ('80331ddc-e6bd-4f72-bf1f-118c50f7bfaa', 'PETREO-PODEPEDRA', 'Pó de pedra', 'petreo', 1.500, 1.750, 2.700, 'Finos de britagem.', 'DNIT/FGV — finos de britagem', NULL, true, '2026-12-07 10:19:49.179046+00');
INSERT INTO public.material_petreo_padrao (id, codigo, nome, categoria, densidade_solta_t_m3, densidade_compactada_t_m3, densidade_real_t_m3, descricao_padrao, norma_referencia, url_referencia, ativo, criado_em) VALUES ('74e045ae-18f8-4d58-b78b-6b12553d772d', 'PETREO-BICACORRIDA', 'Bica corrida', 'petreo', 1.600, 1.950, 2.680, 'Material britado sem classificação granulométrica.', 'DNIT/FGV — bica corrida', NULL, true, '2026-12-07 10:19:49.179046+00');
INSERT INTO public.material_petreo_padrao (id, codigo, nome, categoria, densidade_solta_t_m3, densidade_compactada_t_m3, densidade_real_t_m3, descricao_padrao, norma_referencia, url_referencia, ativo, criado_em) VALUES ('3ccb7e95-6596-41fa-9e7f-09697e164af4', 'PETREO-AREIA', 'Areia natural', 'petreo', 1.450, 1.650, 2.630, 'Agregado miúdo natural.', 'DNIT/FGV — areia', NULL, true, '2026-12-07 10:19:49.179046+00');
INSERT INTO public.material_petreo_padrao (id, codigo, nome, categoria, densidade_solta_t_m3, densidade_compactada_t_m3, densidade_real_t_m3, descricao_padrao, norma_referencia, url_referencia, ativo, criado_em) VALUES ('ecb608b7-7215-472b-99a8-703ac2fb6754', 'PETREO-BGS', 'BGS - Brita graduada simples', 'petreo', 1.800, 2.150, 2.680, 'Base/sub-base granular.', 'DNIT ES 141 — BGS', NULL, true, '2026-12-07 10:19:49.179046+00');
INSERT INTO public.material_petreo_padrao (id, codigo, nome, categoria, densidade_solta_t_m3, densidade_compactada_t_m3, densidade_real_t_m3, descricao_padrao, norma_referencia, url_referencia, ativo, criado_em) VALUES ('ab1d4448-f5f6-46e9-96a3-a3ba235616bf', 'PETREO-SOLOBRITA', 'Solo-brita', 'petreo', 1.800, 2.100, 2.670, 'Mistura solo + agregado britado para base/sub-base.', 'DNIT — solo-brita', NULL, true, '2026-12-07 10:19:49.179046+00');
INSERT INTO public.material_petreo_padrao (id, codigo, nome, categoria, densidade_solta_t_m3, densidade_compactada_t_m3, densidade_real_t_m3, descricao_padrao, norma_referencia, url_referencia, ativo, criado_em) VALUES ('ff44eb01-297c-4529-a260-fdf89b652a7a', 'SOLO-ARGILOSO', 'Solo argiloso (A-6/A-7)', 'solo_nobre', 1.200, 1.650, 2.700, 'Classificação HRB A-6/A-7.', 'Literatura geotécnica — Proctor', NULL, true, '2026-12-07 10:19:49.179046+00');
INSERT INTO public.material_petreo_padrao (id, codigo, nome, categoria, densidade_solta_t_m3, densidade_compactada_t_m3, densidade_real_t_m3, descricao_padrao, norma_referencia, url_referencia, ativo, criado_em) VALUES ('d3d5d9b8-6d52-4e34-aac3-2fecb23bb2c0', 'SOLO-SILTOSO', 'Solo siltoso (A-4/A-5)', 'solo_nobre', 1.250, 1.700, 2.700, 'Classificação HRB A-4/A-5.', 'Literatura geotécnica — Proctor', NULL, true, '2026-12-07 10:19:49.179046+00');
INSERT INTO public.material_petreo_padrao (id, codigo, nome, categoria, densidade_solta_t_m3, densidade_compactada_t_m3, densidade_real_t_m3, descricao_padrao, norma_referencia, url_referencia, ativo, criado_em) VALUES ('2f91f0fe-10f3-41da-ba25-c90750295698', 'SOLO-ARENOSO', 'Solo arenoso (A-2)', 'solo_nobre', 1.400, 1.850, 2.660, 'Classificação HRB A-2.', 'Literatura geotécnica — Proctor', NULL, true, '2026-12-07 10:19:49.179046+00');
INSERT INTO public.material_petreo_padrao (id, codigo, nome, categoria, densidade_solta_t_m3, densidade_compactada_t_m3, densidade_real_t_m3, descricao_padrao, norma_referencia, url_referencia, ativo, criado_em) VALUES ('f82088dd-2c24-4abe-be7e-5f4fe417468c', 'SOLO-LATERITICO', 'Solo laterítico', 'solo_nobre', 1.300, 1.800, 2.750, 'Solo residual tropical, uso comum em bases.', 'Literatura geotécnica — Proctor', NULL, true, '2026-12-07 10:19:49.179046+00');
INSERT INTO public.material_petreo_padrao (id, codigo, nome, categoria, densidade_solta_t_m3, densidade_compactada_t_m3, densidade_real_t_m3, descricao_padrao, norma_referencia, url_referencia, ativo, criado_em) VALUES ('b10db5f5-4557-4959-b06e-d9c86fe6b6ed', 'SOLO-SAIBRO', 'Saibro / cascalho', 'solo_nobre', 1.500, 1.900, 2.650, 'Material de jazida, uso em sub-base/reforço.', 'Literatura geotécnica', NULL, true, '2026-12-07 10:19:49.179046+00');
INSERT INTO public.material_petreo_padrao (id, codigo, nome, categoria, densidade_solta_t_m3, densidade_compactada_t_m3, densidade_real_t_m3, descricao_padrao, norma_referencia, url_referencia, ativo, criado_em) VALUES ('5a8e8bc7-295b-4490-8bba-9bb142cdaa02', 'RECICLADO-RAP', 'Fresado asfáltico (RAP)', 'reciclado_rap', 1.450, 1.900, 2.450, 'Material fresado de pavimento asfáltico, reaproveitado em nova mistura.', 'Literatura — RAP', NULL, true, '2026-12-07 10:19:49.179046+00');
INSERT INTO storage.buckets (id, name, owner, public, file_size_limit, allowed_mime_types, created_at, updated_at) VALUES ('nfe-anexos', 'nfe-anexos', NULL, false, 10485760, '{application/pdf}', '2026-12-07 10:19:47.030265+00', '2026-12-07 10:19:47.030265+00') ON CONFLICT (id) DO NOTHING;
INSERT INTO storage.buckets (id, name, owner, public, file_size_limit, allowed_mime_types, created_at, updated_at) VALUES ('campo-fotos', 'campo-fotos', NULL, false, NULL, NULL, '2026-12-07 10:19:47.894813+00', '2026-12-07 10:19:47.894813+00') ON CONFLICT (id) DO NOTHING;
INSERT INTO storage.buckets (id, name, owner, public, file_size_limit, allowed_mime_types, created_at, updated_at) VALUES ('tenant-logos', 'tenant-logos', NULL, true, 2097152, '{image/png,image/jpeg,image/svg+xml,image/webp}', '2026-12-07 10:19:48.625838+00', '2026-12-07 10:19:48.625838+00') ON CONFLICT (id) DO NOTHING;
INSERT INTO storage.buckets (id, name, owner, public, file_size_limit, allowed_mime_types, created_at, updated_at) VALUES ('tarefa-anexos', 'tarefa-anexos', NULL, false, 10485760, '{application/pdf,image/png,image/jpeg,image/webp,application/vnd.openxmlformats-officedocument.wordprocessingml.document,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet}', '2026-12-07 10:19:50.859453+00', '2026-12-07 10:19:50.859453+00') ON CONFLICT (id) DO NOTHING;
INSERT INTO storage.buckets (id, name, owner, public, file_size_limit, allowed_mime_types, created_at, updated_at) VALUES ('sondagem-anexos', 'sondagem-anexos', NULL, false, 10485760, '{application/pdf,image/png,image/jpeg,image/webp,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet}', '2026-12-07 10:19:51.205368+00', '2026-12-07 10:19:51.205368+00') ON CONFLICT (id) DO NOTHING;
ALTER TABLE public.ligante ENABLE TRIGGER USER;
ALTER TABLE public.limite_campo_regra ENABLE TRIGGER USER;
ALTER TABLE public.material_petreo_padrao ENABLE TRIGGER USER;

-- Privilégios padrão
ALTER DEFAULT PRIVILEGES FOR ROLE postgres REVOKE ALL ON FUNCTIONS FROM PUBLIC;
