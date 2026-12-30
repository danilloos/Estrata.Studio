-- ============================================================================
-- 0218_superficie_leitura.sql — Superfície topográfica, fatia 5: leitura da cota no ponto e da seção no km.
-- ============================================================================
-- O que entra: duas funções que leem os blocos de pontos (formato SBL1, 0215) direto no banco, sem tabela nova e sem índice novo.
--   `superficie_cota_no_ponto(superficie, norte, leste, raio_m = 5)`: a medida mais próxima do ponto, até `raio_m` (0 a 5 m, limite incluído).
--   `superficie_secao_no_km(superficie, eixo, trecho_snv, km_snv, esquerda_m, direita_m, faixa_m = 1)`: as medidas numa faixa em torno da perpendicular ao eixo no km.
-- Decisões:
--   · Nada é calculado: não há média, interpolação nem malha. Só voltam pontos medidos. Várias medidas no mesmo lugar (a 1 cm ou menos) não são fundidas: vale a do
--     levantamento de data mais recente (sem data perde; empate: arquivo criado depois), e a resposta traz quantas são e a menor e a maior cota.
--   · Só vale arquivo com a carga completa (`fase = 'completo'`); arquivo em `blocos` ou `ladrilhos` não aparece.
--   · Unidades: o banco guarda dmm (0,1 mm). A conta é toda em inteiro; a resposta volta em metros com 4 casas.
--   · A seção usa só o eixo principal (PS, PC ou PD). Distância ao eixo negativa = esquerda, no sentido do km crescente. Teto de 50 000 pontos por seção (54000).
--   · Dois tetos na seção, com o mesmo erro 54000: 50 000 pontos na SAÍDA e 400 000 pontos de TRABALHO. O de trabalho soma, pelo índice do bloco (sem decodificar ponto), os pontos das
--     células candidatas, antes de ler qualquer ponto. Valor: medido ~4 µs por ponto candidato (4 arquivos de 250 000 pontos no bloco do eixo: ~200 000 candidatos, ~0,8 s),
--     logo 400 000 dá pior caso de ~1,6 s no contêiner local. Terreno muito denso (2 500 pontos por célula de 10 m) pode bater nele: estreitar a faixa resolve.
--   · A largura padrão (esquerda e direita nulas) fica em 500 m por lado: o desenho fixa "toda a largura medida" e 500 m é o teto de cada lado.
--   · O arquivo do bloco tem de ser da MESMA superfície do bloco (`a.superficie_id = b.superficie_id`), além de `fase = 'completo'`: nenhuma trava de inserção impede um bloco
--     apontar para arquivo de outra superfície, então a função não confia só no `arquivo_id`.
--   · Eixo vazio (sem ponto no km): 22023 "O eixo não tem ponto neste km."
--   · `set jit to off` nas duas funções: o planejador estima mil linhas por `generate_series`, o custo passa do limite e o JIT gastava uns 500 ms compilando uma conta de poucos milissegundos.
--   · Leitura de bytes: o índice de células (404 bytes) é lido uma vez por bloco e só as fatias das células que tocam o ponto, ou a faixa, saem do `dados` (TOAST, `external`).
-- Acesso: `security definer` com `search_path` fixo (a coluna `dados` não tem leitura direta); a regra de quem lê é a de `fn_superficie_contexto(p, false)` (a da política de
--   leitura de `superficie`): outro cliente, concessão fora do alcance, superfície anulada ou em carga (para quem não é administrador) e superfície que não existe dão o mesmo
--   42501 e o mesmo texto. `anon` não executa; `authenticated` executa.
-- Como desfazer: `drop function public.superficie_cota_no_ponto(uuid, numeric, numeric, numeric); drop function public.superficie_secao_no_km(uuid, uuid, text, numeric, numeric, numeric, numeric);`
-- ============================================================================

create or replace function public.superficie_cota_no_ponto(p_superficie uuid, p_norte numeric, p_leste numeric, p_raio_m numeric default 5)
returns table (achou boolean, cota_m numeric, norte_m numeric, leste_m numeric, distancia_m numeric, n_no_lugar integer, cota_min_m numeric, cota_max_m numeric,
               arquivo_id uuid, datum_vertical text, dt_levantamento date, versao integer)
language plpgsql stable security definer
set search_path to 'public', 'extensions'
set jit to off
as $$
#variable_conflict use_column
declare
  v_c record;
  v_cn bigint;
  v_ce bigint;
  v_raio bigint;
  v_folga bigint;
  v_versao integer;
begin
  select * into v_c from public.fn_superficie_contexto(p_superficie, false);
  if p_raio_m is null or p_raio_m < 0 or p_raio_m > 5 then
    raise exception 'O raio vai de 0 a 5 m.' using errcode = '22023';
  end if;
  if p_norte is null or p_leste is null then
    raise exception 'Informe o norte e o leste.' using errcode = '22023';
  end if;
  -- Faixa UTM do fuso (SIRGAS 2000 sul: 31978 a 31985): a mesma que a gravação do bloco aceita.
  if p_leste < 100000 or p_leste > 900000
     or (v_c.srid between 31978 and 31985 and (p_norte < 6000000 or p_norte > 10000000))
     or (not (v_c.srid between 31978 and 31985) and (p_norte < 0 or p_norte > 1200000)) then
    raise exception 'Coordenada fora da faixa do fuso da superfície.' using errcode = '22023';
  end if;
  v_cn := round(p_norte * 10000);
  v_ce := round(p_leste * 10000);
  v_raio := round(p_raio_m * 10000);
  v_folga := v_raio + 100; -- 1 cm além do raio: para contar as medidas no mesmo lugar do ponto escolhido

  return query
  with blk as materialized (
    select b.bn, b.be, b.parte, b.dados, b.arquivo_id as arq, a.dt_levantamento as dt, a.criado_em as cri, substr(b.dados, 37, 404) as ci
      from public.superficie_bloco b
      join public.superficie_arquivo a on a.id = b.arquivo_id and a.superficie_id = b.superficie_id and a.fase = 'completo'
     where b.superficie_id = p_superficie
       and b.bn between floor((v_cn - v_folga) / 1000000.0)::int and floor((v_cn + v_folga) / 1000000.0)::int
       and b.be between floor((v_ce - v_folga) / 1000000.0)::int and floor((v_ce + v_folga) / 1000000.0)::int
       and b.bn::bigint * 1000000 + b.n_max >= v_cn - v_folga and b.bn::bigint * 1000000 + b.n_min <= v_cn + v_folga
       and b.be::bigint * 1000000 + b.e_max >= v_ce - v_folga and b.be::bigint * 1000000 + b.e_min <= v_ce + v_folga),
  cel as materialized (
    select blk.*, public.fn_superficie_i4(blk.ci, 400) as n,
           public.fn_superficie_i4(blk.ci, 4 * (rr.r * 10 + cc.c)) as ini,
           public.fn_superficie_i4(blk.ci, 4 * (rr.r * 10 + cc.c + 1)) as fim
      from blk
     cross join lateral generate_series(greatest(0, floor((v_cn - blk.bn::bigint * 1000000 - v_folga) / 100000.0)::int),
                                        least(9, floor((v_cn - blk.bn::bigint * 1000000 + v_folga) / 100000.0)::int)) as rr(r)
     cross join lateral generate_series(greatest(0, floor((v_ce - blk.be::bigint * 1000000 - v_folga) / 100000.0)::int),
                                        least(9, floor((v_ce - blk.be::bigint * 1000000 + v_folga) / 100000.0)::int)) as cc(c)),
  vet as materialized (
    select cel.bn, cel.be, cel.parte, cel.arq, cel.dt, cel.cri, cel.ini, cel.fim,
           substr(cel.dados, 441 + 4 * cel.ini, 4 * (cel.fim - cel.ini)) as vn,
           substr(cel.dados, 441 + 4 * cel.n + 4 * cel.ini, 4 * (cel.fim - cel.ini)) as ve,
           substr(cel.dados, 441 + 8 * cel.n + 4 * cel.ini, 4 * (cel.fim - cel.ini)) as vz
      from cel where cel.fim > cel.ini),
  pts as materialized (
    select vet.bn, vet.be, vet.parte, vet.arq, vet.dt, vet.cri, vet.ini + k.k as i,
           vet.bn::bigint * 1000000 + public.fn_superficie_i4(vet.vn, 4 * k.k) as pn,
           vet.be::bigint * 1000000 + public.fn_superficie_i4(vet.ve, 4 * k.k) as pe,
           public.fn_superficie_i4(vet.vz, 4 * k.k)::bigint as dz
      from vet cross join lateral generate_series(0, vet.fim - vet.ini - 1) as k(k)),
  cand as (
    select pts.*, (pts.pn - v_cn) * (pts.pn - v_cn) + (pts.pe - v_ce) * (pts.pe - v_ce) as d2 from pts),
  perto as (select cand.* from cand where cand.d2 <= v_folga * v_folga),
  esc as (
    select perto.* from perto where perto.d2 <= v_raio * v_raio
     order by perto.d2, perto.dt desc nulls last, perto.cri desc, perto.bn, perto.be, perto.arq, perto.parte, perto.i
     limit 1)
  select true, (esc.dz / 10000.0)::numeric, (esc.pn / 10000.0)::numeric, (esc.pe / 10000.0)::numeric, round(sqrt(esc.d2::numeric) / 10000.0, 4),
         viz.n::integer, (viz.zmin / 10000.0)::numeric, (viz.zmax / 10000.0)::numeric, esc.arq, v_c.datum_vertical, esc.dt, (select s.versao from public.superficie s where s.id = p_superficie)
    from esc
   cross join lateral (select count(*) as n, min(p.dz) as zmin, max(p.dz) as zmax from perto p
                        where (p.pn - esc.pn) * (p.pn - esc.pn) + (p.pe - esc.pe) * (p.pe - esc.pe) <= 10000) viz;
  if not found then
    select s.versao into v_versao from public.superficie s where s.id = p_superficie;
    return query select false, null::numeric, null::numeric, null::numeric, null::numeric, null::integer, null::numeric, null::numeric, null::uuid, v_c.datum_vertical, null::date, v_versao;
  end if;
end;
$$;

create or replace function public.superficie_secao_no_km(p_superficie uuid, p_eixo uuid, p_trecho_snv text, p_km_snv numeric,
                                                          p_esquerda_m numeric default null, p_direita_m numeric default null, p_faixa_m numeric default 1)
returns table (distancia_eixo_m numeric, afastamento_m numeric, cota_m numeric, norte_m numeric, leste_m numeric, arquivo_id uuid)
language plpgsql stable security definer
set search_path to 'public', 'extensions'
set jit to off
as $$
#variable_conflict use_column
declare
  v_c record;
  v_e record;
  v_km numeric;
  v_mmin numeric;
  v_mmax numeric;
  v_esq bigint;
  v_dir bigint;
  v_faixa bigint;
  v_pc geometry;
  v_pa geometry;
  v_pb geometry;
  v_cx float8; v_cy float8; v_ue float8; v_un float8; v_len float8;
  v_ce0 float8; v_cn0 float8;
  v_nmin bigint; v_nmax bigint; v_emin bigint; v_emax bigint;
  v_linhas bigint;
  v_cand bigint;
  -- Teto do TRABALHO da seção: pontos das células candidatas (as que tocam a faixa), contados pelo índice do bloco, antes de decodificar qualquer ponto. O teto de 50 000 da
  -- saída não limita o trabalho (uma faixa larga sobre terreno denso pode ler milhões de pontos e devolver poucos). Valor: ver a medida de tempo no §4.8 de docs/cadastro-rodoviario.md.
  v_teto_trabalho constant bigint := 400000;
begin
  select * into v_c from public.fn_superficie_contexto(p_superficie, false);
  select e.tipo, e.geom into v_e from public.eixo e where e.id = p_eixo and e.projeto_id = v_c.projeto_id and e.tenant_id = v_c.tenant_id;
  if not found then
    raise exception 'Eixo fora da sua concessão.' using errcode = '42501';
  end if;
  if v_e.tipo not in ('PS', 'PC', 'PD') then
    raise exception 'A seção usa só o eixo principal (PS, PC ou PD).' using errcode = '23514';
  end if;
  if p_km_snv is null or p_trecho_snv is null or btrim(p_trecho_snv) = '' then
    raise exception 'Informe o trecho e o km.' using errcode = '22023';
  end if;
  if p_faixa_m is null or p_faixa_m < 0.1 or p_faixa_m > 5 then
    raise exception 'A faixa vai de 0,1 a 5 m.' using errcode = '22023';
  end if;
  if p_esquerda_m < 0 or p_esquerda_m > 500 or p_direita_m < 0 or p_direita_m > 500 then
    raise exception 'Esquerda e direita vão de 0 a 500 m.' using errcode = '22023';
  end if;
  v_esq := round(coalesce(p_esquerda_m, 500) * 10000);
  v_dir := round(coalesce(p_direita_m, 500) * 10000);
  v_faixa := round(p_faixa_m * 10000);

  v_km := public.cadastro_km_conc(v_c.projeto_id, p_trecho_snv, p_km_snv);
  if v_km is null then
    raise exception 'Km fora da malha.' using errcode = '22023';
  end if;
  if v_e.geom is null then
    raise exception 'O eixo não tem traçado.' using errcode = '22023';
  end if;
  v_mmin := ST_M(ST_StartPoint(v_e.geom));
  v_mmax := ST_M(ST_EndPoint(v_e.geom));
  if v_km < v_mmin or v_km > v_mmax or v_mmax <= v_mmin then
    raise exception 'Km fora do eixo.' using errcode = '22023';
  end if;
  -- Centro e tangente no sistema da superfície: o ponto do km e os pontos 5 m (0,005 km) antes e depois, presos às pontas do eixo.
  v_pc := ST_Transform(ST_Force2D(ST_GeometryN(ST_LocateAlong(v_e.geom, v_km::float8), 1)), v_c.srid);
  v_pa := ST_Transform(ST_Force2D(ST_GeometryN(ST_LocateAlong(v_e.geom, greatest(v_km - 0.005, v_mmin)::float8), 1)), v_c.srid);
  v_pb := ST_Transform(ST_Force2D(ST_GeometryN(ST_LocateAlong(v_e.geom, least(v_km + 0.005, v_mmax)::float8), 1)), v_c.srid);
  -- Km dentro do alcance da medida mas sem ponto no traçado (medida com salto): sem centro não há seção.
  if v_pc is null or v_pa is null or v_pb is null or ST_IsEmpty(v_pc) or ST_IsEmpty(v_pa) or ST_IsEmpty(v_pb) then
    raise exception 'O eixo não tem ponto neste km.' using errcode = '22023';
  end if;
  v_cx := ST_X(v_pc); v_cy := ST_Y(v_pc);
  v_len := sqrt((ST_X(v_pb) - ST_X(v_pa)) ^ 2 + (ST_Y(v_pb) - ST_Y(v_pa)) ^ 2);
  if v_len is null or v_len = 0 then
    raise exception 'O eixo não tem direção neste km.' using errcode = '22023';
  end if;
  v_ue := (ST_X(v_pb) - ST_X(v_pa)) / v_len;
  v_un := (ST_Y(v_pb) - ST_Y(v_pa)) / v_len;
  v_ce0 := v_cx * 10000; v_cn0 := v_cy * 10000;
  -- Caixa da faixa (dmm): os 4 cantos, a partir do centro, em (afastamento, distância) = (±faixa, -esquerda ou +direita).
  select floor(min(y)), ceil(max(y)), floor(min(x)), ceil(max(x)) into v_nmin, v_nmax, v_emin, v_emax
    from (select v_cn0 + a * v_un - d * v_ue as y, v_ce0 + a * v_ue + d * v_un as x
            from (values (-v_faixa::float8), (v_faixa::float8)) f(a), (values (-v_esq::float8), (v_dir::float8)) l(d)) q;

  -- Trabalho da seção: soma dos pontos das células candidatas, só pelo índice (nenhum ponto é decodificado). Mesma escolha de blocos e de células da consulta abaixo.
  select coalesce(sum(c.fim - c.ini), 0) into v_cand from (
    select public.fn_superficie_i4(substr(b.dados, 37, 404), 4 * w.w) as ini, public.fn_superficie_i4(substr(b.dados, 37, 404), 4 * (w.w + 1)) as fim,
           ((b.be::bigint * 1000000 + (w.w % 10) * 100000 + 50000) - v_ce0) * v_ue + ((b.bn::bigint * 1000000 + (w.w / 10) * 100000 + 50000) - v_cn0) * v_un as ac,
           ((b.be::bigint * 1000000 + (w.w % 10) * 100000 + 50000) - v_ce0) * v_un - ((b.bn::bigint * 1000000 + (w.w / 10) * 100000 + 50000) - v_cn0) * v_ue as dc
      from public.superficie_bloco b
      join public.superficie_arquivo a on a.id = b.arquivo_id and a.superficie_id = b.superficie_id and a.fase = 'completo'
     cross join lateral generate_series(0, 99) as w(w)
     where b.superficie_id = p_superficie
       and b.bn between floor(v_nmin / 1000000.0)::int and floor(v_nmax / 1000000.0)::int
       and b.be between floor(v_emin / 1000000.0)::int and floor(v_emax / 1000000.0)::int
       and b.bn::bigint * 1000000 + b.n_max >= v_nmin and b.bn::bigint * 1000000 + b.n_min <= v_nmax
       and b.be::bigint * 1000000 + b.e_max >= v_emin and b.be::bigint * 1000000 + b.e_min <= v_emax) c
   where c.fim > c.ini and abs(c.ac) <= v_faixa + 70711 and c.dc >= -v_esq - 70711 and c.dc <= v_dir + 70711;
  if v_cand > v_teto_trabalho then
    raise exception 'A seção passa de 50000 pontos. Estreite a faixa.' using errcode = '54000';
  end if;

  return query
  with blk as materialized (
    select b.bn, b.be, b.parte, b.dados, b.arquivo_id as arq, substr(b.dados, 37, 404) as ci
      from public.superficie_bloco b
      join public.superficie_arquivo a on a.id = b.arquivo_id and a.superficie_id = b.superficie_id and a.fase = 'completo'
     where b.superficie_id = p_superficie
       and b.bn between floor(v_nmin / 1000000.0)::int and floor(v_nmax / 1000000.0)::int
       and b.be between floor(v_emin / 1000000.0)::int and floor(v_emax / 1000000.0)::int
       and b.bn::bigint * 1000000 + b.n_max >= v_nmin and b.bn::bigint * 1000000 + b.n_min <= v_nmax
       and b.be::bigint * 1000000 + b.e_max >= v_emin and b.be::bigint * 1000000 + b.e_min <= v_emax),
  cel as materialized (
    select q.* from (
      select blk.bn, blk.be, blk.parte, blk.dados, blk.arq, public.fn_superficie_i4(blk.ci, 400) as n, w.w,
             public.fn_superficie_i4(blk.ci, 4 * w.w) as ini, public.fn_superficie_i4(blk.ci, 4 * (w.w + 1)) as fim,
             -- centro da célula de 10 m em relação ao centro da seção, no eixo (afastamento a, distância d) em dmm
             ((blk.be::bigint * 1000000 + (w.w % 10) * 100000 + 50000) - v_ce0) * v_ue + ((blk.bn::bigint * 1000000 + (w.w / 10) * 100000 + 50000) - v_cn0) * v_un as ac,
             ((blk.be::bigint * 1000000 + (w.w % 10) * 100000 + 50000) - v_ce0) * v_un - ((blk.bn::bigint * 1000000 + (w.w / 10) * 100000 + 50000) - v_cn0) * v_ue as dc
        from blk cross join lateral generate_series(0, 99) as w(w)) q
     where q.fim > q.ini and abs(q.ac) <= v_faixa + 70711 and q.dc >= -v_esq - 70711 and q.dc <= v_dir + 70711),
  vet as materialized (
    select cel.bn, cel.be, cel.arq, cel.ini, cel.fim,
           substr(cel.dados, 441 + 4 * cel.ini, 4 * (cel.fim - cel.ini)) as vn,
           substr(cel.dados, 441 + 4 * cel.n + 4 * cel.ini, 4 * (cel.fim - cel.ini)) as ve,
           substr(cel.dados, 441 + 8 * cel.n + 4 * cel.ini, 4 * (cel.fim - cel.ini)) as vz
      from cel),
  pts as materialized (
    select vet.arq,
           vet.bn::bigint * 1000000 + public.fn_superficie_i4(vet.vn, 4 * k.k) as pn,
           vet.be::bigint * 1000000 + public.fn_superficie_i4(vet.ve, 4 * k.k) as pe,
           public.fn_superficie_i4(vet.vz, 4 * k.k)::bigint as dz
      from vet cross join lateral generate_series(0, vet.fim - vet.ini - 1) as k(k)),
  med as (
    select pts.arq, pts.pn, pts.pe, pts.dz,
           round((pts.pe - v_ce0) * v_un - (pts.pn - v_cn0) * v_ue)::bigint as dd,
           round((pts.pe - v_ce0) * v_ue + (pts.pn - v_cn0) * v_un)::bigint as aa
      from pts)
  select (med.dd / 10000.0)::numeric, (abs(med.aa) / 10000.0)::numeric, (med.dz / 10000.0)::numeric, (med.pn / 10000.0)::numeric, (med.pe / 10000.0)::numeric, med.arq
    from med
   where abs(med.aa) <= v_faixa and med.dd >= -v_esq and med.dd <= v_dir
   order by med.dd, abs(med.aa), med.dz, med.arq
   limit 50001;
  get diagnostics v_linhas = row_count;
  if v_linhas > 50000 then
    raise exception 'A seção passa de 50000 pontos. Estreite a faixa.' using errcode = '54000';
  end if;
end;
$$;

revoke all on function public.superficie_cota_no_ponto(uuid, numeric, numeric, numeric) from public, anon;
revoke all on function public.superficie_secao_no_km(uuid, uuid, text, numeric, numeric, numeric, numeric) from public, anon;
grant execute on function public.superficie_cota_no_ponto(uuid, numeric, numeric, numeric) to authenticated;
grant execute on function public.superficie_secao_no_km(uuid, uuid, text, numeric, numeric, numeric, numeric) to authenticated;
