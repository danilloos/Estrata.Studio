-- Perfil da rodovia: cota do terreno vinda da topografia (fonte `topografia` de `eixo_perfil`).
--
-- Só estrutura e funções; nenhum dado. O administrador do cliente carrega uma lista de pontos (norte, leste, cota) em UTM
-- SIRGAS 2000; o banco converte, acha o km de cada ponto pelas coordenadas dos marcos da rodovia do eixo e grava a cota no
-- perfil. A coordenada de cada ponto fica guardada em `eixo_perfil.ponto`: quando os marcos mudam (km, km SNV, trecho SNV ou
-- posição), a recarga do perfil refaz o km e o trecho SNV dos pontos da topografia por essa coordenada.

-- ---------------------------------------------------------------------------
-- 1. Colunas novas
-- ---------------------------------------------------------------------------

-- `ponto`: coordenada do ponto levantado (graus, SIRGAS 2000). `limite_m`: distância máxima ao eixo com que o ponto foi aceito;
-- a recarga do perfil usa o mesmo limite. As duas só existem na fonte `topografia` e são nulas nas outras.
alter table public.eixo_perfil
  add column if not exists ponto geometry(Point, 4326),
  add column if not exists limite_m numeric(6,1);

-- `not valid`: vale para toda linha nova ou alterada; a validação das linhas antigas não é feita aqui.
do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'eixo_perfil_topografia_ponto_check'
                    and conrelid = 'public.eixo_perfil'::regclass) then
    alter table public.eixo_perfil add constraint eixo_perfil_topografia_ponto_check
      check ((fonte = 'topografia') = (ponto is not null) and (ponto is null) = (limite_m is null)) not valid;
  end if;
end $$;

-- ---------------------------------------------------------------------------
-- 2. Km de um ponto pelas coordenadas, só na rodovia do eixo
-- ---------------------------------------------------------------------------

-- Projeta o ponto na aresta marco a marco mais próxima DA RODOVIA e UF dadas (aresta de até 0,2 km, como em
-- `sondagem_km_por_ponto`) e devolve o km da concessão por interpolação e a distância em metros (sem arredondar). Procura só
-- nas arestas a até 1250 m do ponto, com o índice de `malha_cota.geom` (a medida em graus é folgada de propósito: 1 grau de
-- longitude vale pelo menos 90 km no Brasil). Sem aresta por perto: nenhuma linha. `security invoker`: a RLS decide.
create or replace function public.fn_topografia_km_por_ponto(p_projeto uuid, p_rodovia text, p_uf text, p_pt geometry)
returns table (km numeric, distancia_m double precision)
language sql stable security invoker
set search_path to 'public', 'extensions'
as $$
  select round(x.ka + x.t::numeric * (x.kb - x.ka), 3), x.d
    from (
      select e.ka, e.kb, ST_LineLocatePoint(e.l, p_pt) as t, ST_Distance(e.l::geography, p_pt::geography) as d
        from (
          select a.km as ka, b.km as kb, ST_MakeLine(a.geom, b.geom) as l
            from public.malha_marco a
           cross join lateral (
             select n.km, n.geom from public.malha_marco n
              where n.projeto_id = a.projeto_id and n.rodovia = a.rodovia and n.km > a.km
              order by n.km limit 1) b
           where a.projeto_id = p_projeto and a.rodovia = p_rodovia and a.uf = p_uf
             and ST_DWithin(a.geom, p_pt, 1250.0 / 90000.0)
             and b.km - a.km <= 0.2 and not ST_Equals(a.geom, b.geom)) e
       order by ST_Distance(e.l::geography, p_pt::geography), e.ka
       limit 1) x
   where x.d <= 1000
$$;

-- Mesma conta de `cadastro_km_snv` (interpolação linear entre os dois marcos vizinhos do mesmo trecho SNV; fora do alcance,
-- nenhuma linha), mas com busca por índice em `(projeto_id, rodovia, km)` em vez de ler todos os marcos da rodovia a cada chamada:
-- num lote de dezenas de milhares de pontos isso muda o tempo de minutos para segundos. Um caso de teste confere as duas.
create or replace function public.fn_topografia_km_snv(p_projeto uuid, p_rodovia text, p_km_conc numeric)
returns table (trecho_snv text, km_snv numeric)
language sql stable security invoker
set search_path to 'public'
as $$
  select a.trecho,
         case when a.km = p_km_conc then round(a.snv, 3)
              else round(a.snv + (p_km_conc - a.km) / (b.km - a.km) * (b.snv - a.snv), 3) end
    from (select m.km,
                 case when jsonb_typeof(m.atributos -> 'km_snv') = 'number' then (m.atributos ->> 'km_snv')::numeric end as snv,
                 nullif(btrim(m.atributos ->> 'trecho_snv'), '') as trecho
            from public.malha_marco m
           where m.projeto_id = p_projeto and m.rodovia = p_rodovia and m.km <= p_km_conc
           order by m.km desc limit 1) a,
         (select m.km,
                 case when jsonb_typeof(m.atributos -> 'km_snv') = 'number' then (m.atributos ->> 'km_snv')::numeric end as snv,
                 nullif(btrim(m.atributos ->> 'trecho_snv'), '') as trecho
            from public.malha_marco m
           where m.projeto_id = p_projeto and m.rodovia = p_rodovia and m.km >= p_km_conc
           order by m.km limit 1) b
   where a.snv is not null and a.trecho is not null
     and (a.km = p_km_conc or (b.snv is not null and b.trecho = a.trecho))
$$;

-- ---------------------------------------------------------------------------
-- 3. Avaliação dos pontos (interna)
-- ---------------------------------------------------------------------------

-- Confere o lote e avalia cada ponto. Cada item de `p_pontos`: {"n": norte_m, "e": leste_m, "cota": cota_m}, UTM SIRGAS 2000 no
-- fuso e hemisfério dados. Dado malformado (não é objeto, campo ausente ou não numérico, coordenada fora da faixa UTM, cota
-- fora do limite de `numeric(8,3)`) recusa o LOTE (23514) e cita cada item no `detail` (JSON: [{"indice": 2, "motivo": "..."}]).
-- Parâmetro inválido: 22023. Ponto fora do limite de distância, fora da malha ou sem km SNV não derruba o lote: sai com
-- `aceito = false` e o motivo. Uma linha por ponto de entrada; pontos aceitos no mesmo trecho e km SNV continuam aceitos (quem
-- grava faz a média). `indice` é a posição do ponto em `p_pontos`, a partir de 1. Interna: só as funções públicas a chamam.
create or replace function public.fn_topografia_avaliar(
  p_projeto uuid, p_rodovia text, p_uf text, p_pontos jsonb, p_fuso integer, p_hemisferio text, p_limite_m numeric)
returns table (indice integer, cota numeric, ponto geometry, km_conc numeric, trecho_snv text, km_snv numeric,
               distancia_m numeric, aceito boolean, motivo text)
language plpgsql stable security invoker
set search_path to 'public', 'extensions'
as $$
#variable_conflict use_column
declare
  v_hem text := upper(btrim(coalesce(p_hemisferio, '')));
  v_srid integer;
  v_erros jsonb;
  v_n integer;
begin
  if v_hem not in ('S', 'N') then
    raise exception 'Hemisfério inválido (use S ou N).' using errcode = '22023';
  end if;
  if p_fuso is null or (v_hem = 'S' and p_fuso not between 18 and 25) or (v_hem = 'N' and p_fuso not between 18 and 22) then
    raise exception 'Fuso UTM inválido para o hemisfério %.', v_hem using errcode = '22023';
  end if;
  if p_limite_m is null or p_limite_m <= 0 or p_limite_m > 1000 then
    raise exception 'O limite de distância ao eixo deve ficar entre 0 e 1000 m.' using errcode = '22023';
  end if;
  if p_pontos is null or jsonb_typeof(p_pontos) <> 'array' or jsonb_array_length(p_pontos) = 0 then
    raise exception 'Informe ao menos um ponto.' using errcode = '22023';
  end if;
  if jsonb_array_length(p_pontos) > 100000 then
    raise exception 'O lote passa de 100000 pontos.' using errcode = '22023';
  end if;
  v_srid := case v_hem when 'S' then 31960 + p_fuso else 31954 + p_fuso end;

  with l as (select o.ord::integer as indice, o.v from jsonb_array_elements(p_pontos) with ordinality o(v, ord)),
  p as (
    select l.indice, jsonb_typeof(l.v) = 'object' as objeto,
           case when jsonb_typeof(l.v -> 'n') = 'number' then (l.v ->> 'n')::numeric end as n,
           case when jsonb_typeof(l.v -> 'e') = 'number' then (l.v ->> 'e')::numeric end as e,
           case when jsonb_typeof(l.v -> 'cota') = 'number' then (l.v ->> 'cota')::numeric end as cota
      from l),
  x as (
    select indice, 'item não é um objeto' as motivo from p where not objeto
    union all
    select indice, 'n (norte) ausente ou não numérico' from p where objeto and n is null
    union all
    select indice, 'e (leste) ausente ou não numérico' from p where objeto and e is null
    union all
    select indice, 'cota ausente ou não numérica' from p where objeto and cota is null
    union all
    select indice, 'n (norte) fora da faixa UTM' from p
     where n is not null and not (case v_hem when 'S' then n between 6000000 and 10000000 else n between 0 and 1200000 end)
    union all
    select indice, 'e (leste) fora da faixa UTM' from p where e is not null and e not between 100000 and 900000
    union all
    select indice, 'cota fora do limite' from p where cota is not null and abs(cota) > 99999.999)
  select coalesce(jsonb_agg(jsonb_build_object('indice', x.indice, 'motivo', x.motivo) order by x.indice, x.motivo), '[]'::jsonb)
    into v_erros from x;

  if jsonb_array_length(v_erros) > 0 then
    v_n := jsonb_array_length(v_erros);
    raise exception 'Pontos inválidos; nada foi gravado. %',
      (select string_agg(format('ponto %s: %s', t.x ->> 'indice', t.x ->> 'motivo'), '; ')
         from (select x from jsonb_array_elements(v_erros) x limit 10) t)
      || case when v_n > 10 then format(' (e mais %s)', v_n - 10) else '' end
      using errcode = '23514', detail = (select coalesce(jsonb_agg(t.x), '[]'::jsonb) from (select x from jsonb_array_elements(v_erros) x limit 200) t)::text;
  end if;

  return query
  with l as (select o.ord::integer as indice, o.v from jsonb_array_elements(p_pontos) with ordinality o(v, ord)),
  p as (
    select l.indice, round((l.v ->> 'cota')::numeric, 3) as cota,
           ST_Transform(ST_SetSRID(ST_MakePoint(((l.v ->> 'e')::numeric)::float8, ((l.v ->> 'n')::numeric)::float8), v_srid), 4326) as pt
      from l),
  r as (
    select p.indice, p.cota, p.pt, k.km as km_conc, k.distancia_m as dist
      from p left join lateral public.fn_topografia_km_por_ponto(p_projeto, p_rodovia, p_uf, p.pt) k on true),
  s as (
    select r.*, z.trecho_snv as trecho, z.km_snv as kms
      from r left join lateral public.fn_topografia_km_snv(p_projeto, p_rodovia, r.km_conc) z on r.km_conc is not null),
  t as (
    select s.*,
           case when s.km_conc is null then 'fora da malha: nenhum trecho de marcos da rodovia a menos de 1000 m'
                when s.dist > p_limite_m then format('a %s m do eixo (limite %s m)', round(s.dist::numeric, 1), p_limite_m)
                when s.kms is null then 'sem km SNV neste ponto (marco sem trecho SNV)' end as m0
      from s)
  select t.indice, t.cota, t.pt, t.km_conc, t.trecho, t.kms, round(t.dist::numeric, 1), (t.m0 is null), t.m0
    from t
   order by t.indice;
end;
$$;

-- ---------------------------------------------------------------------------
-- 4. Quem chama, eixo e concessão (interna)
-- ---------------------------------------------------------------------------

-- Só administrador do cliente (42501); o eixo tem de ser do cliente, da concessão informada e da concessão do usuário (42501;
-- na escrita, também de uma concessão em que ele pode escrever); só eixo principal tem perfil (23514).
create or replace function public.fn_topografia_contexto(p_projeto uuid, p_eixo uuid, p_escrita boolean)
returns table (tenant_id uuid, projeto_id uuid, rodovia text, uf text)
language plpgsql stable security definer
set search_path to 'public'
as $$
#variable_conflict use_column
declare v record;
begin
  if not (select public.is_tenant_admin()) then
    raise exception 'Sem permissão para a topografia do perfil.' using errcode = '42501';
  end if;
  select e.tenant_id, e.projeto_id, e.rodovia, e.uf, e.tipo into v
    from public.eixo e
   where e.id = p_eixo
     and e.projeto_id = p_projeto
     and e.tenant_id = (select public.current_tenant_id())
     and e.projeto_id in (select public.user_project_ids())
     and (not p_escrita or e.projeto_id in (select public.pode_escrever_projeto_ids()));
  if not found then
    raise exception 'Eixo fora do seu cliente ou da sua concessão.' using errcode = '42501';
  end if;
  if v.tipo not in ('PS', 'PC', 'PD') then
    raise exception 'Só o eixo principal tem perfil.' using errcode = '23514';
  end if;
  return query select v.tenant_id, v.projeto_id, v.rodovia, v.uf::text;
end;
$$;

-- ---------------------------------------------------------------------------
-- 5. Conferir (só leitura) e gravar
-- ---------------------------------------------------------------------------

-- Mostra, ponto a ponto, o que a carga faria: km da concessão, km e trecho SNV, distância ao eixo do sistema, se entra e, se não
-- entra, por quê. Não grava nada. Mesmas conferências e mesmos erros da gravação, menos a justificativa.
create or replace function public.cadastro_topografia_conferir(
  p_projeto_id uuid, p_eixo_id uuid, p_pontos jsonb, p_fuso integer, p_hemisferio text, p_limite_m numeric default 30)
returns table (indice integer, km_conc numeric, km_snv numeric, trecho_snv text, distancia_m numeric, aceito boolean, motivo text)
language plpgsql stable security definer
set search_path to 'public', 'extensions'
as $$
#variable_conflict use_column
declare v_c record;
begin
  select * into v_c from public.fn_topografia_contexto(p_projeto_id, p_eixo_id, false);
  return query
  select a.indice, a.km_conc, a.km_snv, a.trecho_snv, a.distancia_m, a.aceito, a.motivo
    from public.fn_topografia_avaliar(v_c.projeto_id, v_c.rodovia, v_c.uf, p_pontos, p_fuso, p_hemisferio, p_limite_m) a
   order by a.indice;
end;
$$;

-- Grava a topografia de um eixo: troca TODAS as linhas `fonte = 'topografia'` do eixo pelos pontos aceitos (nunca toca outra
-- fonte). Só o administrador do cliente (42501), com justificativa de 5 a 500 caracteres (22023, 22001) e referência do arquivo
-- (nome e hash; até 200 caracteres). Lote malformado recusa tudo (23514, lista no `detail`); lote sem nenhum ponto aceito também.
-- Ponto recusado por distância, fora da malha ou sem km SNV não derruba o lote e volta na lista `recusados_lista`
-- (até 1000 itens; `recusados_lista_cortada` avisa). Dois ou mais pontos aceitos no mesmo trecho e km SNV (km já arredondado a
-- 3 casas; acontece nas emendas que se sobrepõem) viram UMA linha com a média das cotas e a coordenada do ponto mais próximo do
-- eixo; `mediados` conta essas linhas e `pontos_em_media` os pontos que entraram nelas. Grava em `auditoria` um resumo (totais, limite, referência, hash dos pontos),
-- nunca os pontos.
create or replace function public.cadastro_topografia_gravar(
  p_projeto_id uuid, p_eixo_id uuid, p_pontos jsonb, p_fuso integer, p_hemisferio text, p_justificativa text,
  p_fonte_ref text, p_datum_vertical text, p_dt_levantamento date, p_limite_m numeric default 30)
returns jsonb
language plpgsql security definer
set search_path to 'public', 'extensions'
as $$
declare
  v_c record;
  v_just text := nullif(btrim(coalesce(p_justificativa, ''), E' \t\r\n'), '');
  v_ref text := nullif(btrim(coalesce(p_fonte_ref, ''), E' \t\r\n'), '');
  v_datum text := nullif(btrim(coalesce(p_datum_vertical, ''), E' \t\r\n'), '');
  v_antes integer;
  v_total integer;
  v_aceitos integer;
  v_grav integer;
  v_mediados integer;
  v_emmedia integer;
  v_lista jsonb;
  v_rec integer;
begin
  select * into v_c from public.fn_topografia_contexto(p_projeto_id, p_eixo_id, true);
  if v_just is null or char_length(v_just) < 5 then
    raise exception 'A justificativa é obrigatória (mínimo de 5 caracteres).' using errcode = '22023';
  end if;
  if char_length(v_just) > 500 then
    raise exception 'A justificativa passa de 500 caracteres.' using errcode = '22001';
  end if;
  if v_ref is null or char_length(v_ref) > 200 then
    raise exception 'Informe a referência do arquivo (nome e hash, até 200 caracteres).' using errcode = '22023';
  end if;
  if char_length(coalesce(v_datum, '')) > 60 then
    raise exception 'O datum vertical passa de 60 caracteres.' using errcode = '22023';
  end if;
  if p_dt_levantamento is not null and p_dt_levantamento > current_date then
    raise exception 'A data do levantamento está no futuro.' using errcode = '22023';
  end if;

  -- mesma trava da recarga do perfil: a gravação e o recálculo do km não correm juntos no mesmo eixo
  perform pg_advisory_xact_lock(hashtextextended('perfil:' || p_eixo_id::text, 0));

  select count(*) into v_antes from public.eixo_perfil where eixo_id = p_eixo_id and fonte = 'topografia';
  delete from public.eixo_perfil where eixo_id = p_eixo_id and fonte = 'topografia';

  with a as materialized (
    select * from public.fn_topografia_avaliar(v_c.projeto_id, v_c.rodovia, v_c.uf, p_pontos, p_fuso, p_hemisferio, p_limite_m)),
  ins as (
    insert into public.eixo_perfil (tenant_id, projeto_id, eixo_id, trecho_snv, km, cota_m, fonte, fonte_ref, dt_levantamento,
                                    datum_vertical, ponto, limite_m)
    select v_c.tenant_id, v_c.projeto_id, p_eixo_id, a.trecho_snv, a.km_snv, round(avg(a.cota), 3), 'topografia', v_ref,
           p_dt_levantamento, v_datum, (array_agg(a.ponto order by a.distancia_m, a.indice))[1], p_limite_m
      from a where a.aceito
     group by a.trecho_snv, a.km_snv
    returning 1)
  select (select count(*) from a), (select count(*) from a where a.aceito), (select count(*) from ins),
         (select count(*) from (select 1 from a where a.aceito group by a.trecho_snv, a.km_snv having count(*) > 1) z),
         (select coalesce(sum(c), 0) from (select count(*) as c from a where a.aceito group by a.trecho_snv, a.km_snv having count(*) > 1) z),
         (select coalesce(jsonb_agg(jsonb_build_object('indice', r.indice, 'motivo', r.motivo, 'distancia_m', r.distancia_m)
                                    order by r.indice), '[]'::jsonb)
            from (select a.indice, a.motivo, a.distancia_m from a where not a.aceito order by a.indice limit 1000) r)
    into v_total, v_aceitos, v_grav, v_mediados, v_emmedia, v_lista;
  v_rec := v_total - v_aceitos;

  if v_aceitos = 0 then
    raise exception 'Nenhum ponto foi aceito; nada foi gravado. %',
      (select string_agg(format('ponto %s: %s', t.x ->> 'indice', t.x ->> 'motivo'), '; ')
         from (select x from jsonb_array_elements(v_lista) x limit 5) t)
      using errcode = '23514', detail = (select coalesce(jsonb_agg(t.x), '[]'::jsonb) from (select x from jsonb_array_elements(v_lista) x limit 200) t)::text;
  end if;

  insert into public.auditoria (tenant_id, project_id, user_id, acao, entidade_tipo, entidade_id, antes, depois)
  values (v_c.tenant_id, v_c.projeto_id, auth.uid(), 'EVENTO', 'eixo_perfil', p_eixo_id,
          jsonb_build_object('pontos_topografia_anteriores', v_antes),
          jsonb_build_object('evento', 'topografia_gravada', 'justificativa', v_just, 'fonte_ref', v_ref,
                             'hash_pontos', encode(sha256(convert_to(p_pontos::text, 'UTF8')), 'hex'),
                             'total', v_total, 'aceitos', v_aceitos, 'gravados', v_grav, 'recusados', v_rec,
                             'mediados', v_mediados, 'pontos_em_media', v_emmedia, 'limite_m', p_limite_m,
                             'fuso', p_fuso, 'hemisferio', upper(btrim(p_hemisferio)), 'datum_vertical', v_datum,
                             'dt_levantamento', p_dt_levantamento));

  return jsonb_build_object('total', v_total, 'aceitos', v_aceitos, 'gravados', v_grav, 'recusados', v_rec,
                            'mediados', v_mediados, 'pontos_em_media', v_emmedia, 'substituidos', v_antes,
                            'recusados_lista', v_lista, 'recusados_lista_cortada', v_rec > jsonb_array_length(v_lista));
end;
$$;

-- ---------------------------------------------------------------------------
-- 6. Recálculo do km quando os marcos mudam
-- ---------------------------------------------------------------------------

-- Refaz o trecho e o km SNV de cada ponto `topografia` do eixo pela coordenada guardada, com os marcos de agora. Ponto que passa
-- do limite com que foi aceito, que sai da malha ou que fica sem km SNV NÃO é apagado: fica com o trecho e o km antigos e
-- `desatualizado = true`. Dois pontos que passam a cair no mesmo km SNV: fica o mais próximo e o outro vira `desatualizado`
-- (se o km antigo dele já estiver ocupado, ele deixa de existir; só acontece com a chave repetida). Quem chama
-- (`fn_perfil_carregar_eixo`) já tem a trava do eixo. Devolve quantos pontos ficaram `desatualizado`.
-- Duas linhas que passam a cair no mesmo trecho e km SNV viram uma, com a média simples das cotas das linhas e a coordenada da
-- mais próxima do eixo (mesma regra da gravação).
create or replace function public.fn_topografia_recalcular(p_eixo uuid)
returns integer
language plpgsql security definer
set search_path to 'public', 'extensions'
as $$
declare
  v_eixo record;
  v_old jsonb;
  v_desat integer;
begin
  select e.projeto_id, e.rodovia, e.uf into v_eixo from public.eixo e where e.id = p_eixo;
  if not found or not exists (select 1 from public.eixo_perfil where eixo_id = p_eixo and fonte = 'topografia') then
    return 0;
  end if;

  with d as (delete from public.eixo_perfil where eixo_id = p_eixo and fonte = 'topografia' returning *)
  select jsonb_agg(to_jsonb(d)) into v_old from d;

  with o as (
    select q.*, (q.t is not null and q.d::numeric <= q.limite_m) as ok
      from (
        select r.*, z.trecho_snv as t, z.km_snv as k, kk.distancia_m as d
          from jsonb_populate_recordset(null::public.eixo_perfil, v_old) r
          left join lateral public.fn_topografia_km_por_ponto(v_eixo.projeto_id, v_eixo.rodovia, v_eixo.uf, r.ponto) kk on true
          left join lateral public.fn_topografia_km_snv(v_eixo.projeto_id, v_eixo.rodovia, kk.km) z on kk.km is not null) q),
  g as (
    select o.*, row_number() over (partition by o.t, o.k order by o.d, o.id) as rn,
           avg(o.cota_m) over (partition by o.t, o.k) as media
      from o where o.ok),
  ins as (
    insert into public.eixo_perfil (id, tenant_id, projeto_id, eixo_id, trecho_snv, km, cota_m, fonte, fonte_ref, precisao_m,
                                    dt_levantamento, datum_vertical, desatualizado, criado_em, atualizado_em, ponto, limite_m)
    select g.id, g.tenant_id, g.projeto_id, g.eixo_id, g.t, g.k, round(g.media, 3), g.fonte, g.fonte_ref, g.precisao_m,
           g.dt_levantamento, g.datum_vertical, false, g.criado_em, now(), g.ponto, g.limite_m
      from g where g.rn = 1
    union all
    select o.id, o.tenant_id, o.projeto_id, o.eixo_id, o.trecho_snv, o.km, o.cota_m, o.fonte, o.fonte_ref, o.precisao_m,
           o.dt_levantamento, o.datum_vertical, true, o.criado_em, now(), o.ponto, o.limite_m
      from o
     where not o.ok
       and not exists (select 1 from g where g.rn = 1 and g.t = o.trecho_snv and g.k = o.km)
    returning desatualizado)
  select count(*) filter (where desatualizado) into v_desat from ins;
  return v_desat;
end;
$$;

-- A recarga do perfil (a regra da 0206) passa a refazer também o km da topografia; o resto da função é o mesmo.
create or replace function public.fn_perfil_carregar_eixo(p_eixo uuid)
returns integer
language plpgsql security definer
set search_path to 'public', 'extensions'
as $$
declare
  v_eixo record;
  v_n integer;
begin
  perform pg_advisory_xact_lock(hashtextextended('perfil:' || p_eixo::text, 0));
  select e.id, e.tenant_id, e.projeto_id, e.rodovia, e.uf into v_eixo from public.eixo e where e.id = p_eixo;
  if not found then
    return 0;
  end if;

  delete from public.eixo_perfil where eixo_id = v_eixo.id and fonte = 'malha_cota';

  insert into public.eixo_perfil (tenant_id, projeto_id, eixo_id, trecho_snv, km, cota_m, fonte, fonte_ref)
  select v_eixo.tenant_id, v_eixo.projeto_id, v_eixo.id, x.trecho_snv, x.km_snv, x.cota_m, 'malha_cota', x.fonte
    from public.fn_perfil_pontos_marco(v_eixo.id) x
   where x.ordem = 1;
  get diagnostics v_n = row_count;

  perform public.fn_topografia_recalcular(v_eixo.id);
  return v_n;
end;
$$;

-- Mudança na posição do marco (`geom`): refaz só a topografia dos eixos da rodovia (o perfil das cotas dos marcos não depende da
-- posição e não é recarregado). Mudança de km, rodovia, km SNV ou trecho SNV já passa por `fn_malha_marco_recarregar_perfil`.
create or replace function public.fn_malha_marco_recalcular_topografia()
returns trigger
language plpgsql security definer
set search_path to 'public', 'extensions'
as $$
declare r record;
begin
  for r in
    select distinct e.id as eixo
      from t_novas n
      join t_antigas o on o.id = n.id
      join public.eixo e on e.projeto_id = n.projeto_id and e.rodovia = n.rodovia and e.tipo in ('PS', 'PC', 'PD')
     where o.geom is distinct from n.geom
       and exists (select 1 from public.eixo_perfil p where p.eixo_id = e.id and p.fonte = 'topografia')
     order by 1
  loop
    perform pg_advisory_xact_lock(hashtextextended('perfil:' || r.eixo::text, 0));
    perform public.fn_topografia_recalcular(r.eixo);
  end loop;
  return null;
end;
$$;

drop trigger if exists trg_malha_marco_topografia_upd on public.malha_marco;
create trigger trg_malha_marco_topografia_upd after update on public.malha_marco
  referencing old table as t_antigas new table as t_novas for each statement execute function public.fn_malha_marco_recalcular_topografia();

-- ---------------------------------------------------------------------------
-- 7. Acesso às funções
-- ---------------------------------------------------------------------------

revoke all on function public.fn_topografia_km_por_ponto(uuid, text, text, geometry) from public, anon, authenticated;
revoke all on function public.fn_topografia_km_snv(uuid, text, numeric) from public, anon, authenticated;
revoke all on function public.fn_topografia_avaliar(uuid, text, text, jsonb, integer, text, numeric) from public, anon, authenticated;
revoke all on function public.fn_topografia_contexto(uuid, uuid, boolean) from public, anon, authenticated;
revoke all on function public.fn_topografia_recalcular(uuid) from public, anon, authenticated;
revoke all on function public.fn_malha_marco_recalcular_topografia() from public, anon, authenticated;
revoke all on function public.cadastro_topografia_conferir(uuid, uuid, jsonb, integer, text, numeric) from public, anon;
revoke all on function public.cadastro_topografia_gravar(uuid, uuid, jsonb, integer, text, text, text, text, date, numeric) from public, anon;
grant execute on function public.cadastro_topografia_conferir(uuid, uuid, jsonb, integer, text, numeric) to authenticated;
grant execute on function public.cadastro_topografia_gravar(uuid, uuid, jsonb, integer, text, text, text, text, date, numeric) to authenticated;
