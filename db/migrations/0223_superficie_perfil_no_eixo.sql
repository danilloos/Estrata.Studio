-- ============================================================================
-- 0223_superficie_perfil_no_eixo.sql — Superfície topográfica, fatia 6: o terreno do perfil longitudinal lido da superfície carregada.
-- ============================================================================
-- O que entra: uma função de leitura em lote, sem tabela, coluna ou índice novo.
--   `superficie_perfil_no_eixo(superficie, eixo, km_ini, km_fim, passo_m = 20, raio_m = 5)`: uma linha por km amostrado ao longo do eixo (de `km_ini` a `km_fim`, de `passo_m` em `passo_m`),
--   com a cota medida mais próxima do ponto do eixo naquele km, até `raio_m` (0 a 5 m). Sem medida no raio: `cota_m` nulo (o perfil deixa um trecho em branco; nada é interpolado nem inventado).
-- Decisões:
--   · Mesma conta da `superficie_cota_no_ponto` (0220), em lote: a cota de cada linha é a que `superficie_cota_no_ponto(superficie, norte_m, leste_m, raio_m)` dá para o ponto devolvido
--     na mesma linha (norte e leste voltam em metros, com 4 casas = a unidade de 0,1 mm da conta). Mesmo desempate (distância, depois levantamento mais recente, depois arquivo criado depois,
--     depois bloco, arquivo, parte e posição). O que muda é só o caminho: as células de 10 m que tocam algum ponto amostrado são lidas UMA vez, não uma vez por ponto; o bloco é achado pela chave
--     (superfície, bn, be), a mesma do índice da tabela.
--   · O km é o km da concessão (a medida M do eixo, a mesma de `cadastro_km_conc`). O ponto do eixo vem de `ST_LocateAlong`, como em `superficie_secao_no_km`, e vai ao SRID da superfície.
--     Km fora do alcance do eixo, ou sem ponto no traçado (medida com salto), dá linha com cota nula.
--   · Só vale arquivo com a carga completa (`fase = 'completo'`) e da MESMA superfície do bloco, como nas funções irmãs.
--   · Travas de entrada (22023): vão de 0 a 30 km (`km_fim` não menor que `km_ini`); passo de 5 a 1 000 m; raio de 0 a 5 m (o limite da `superficie_cota_no_ponto`). Teto de trabalho: 2 000 000
--     pontos nas células lidas, contados pelo índice do bloco antes de decodificar ponto, com o mesmo erro 54000 das irmãs. Uma consulta de 30 km a 20 m (1 501 pontos) fica longe disso em terreno
--     comum (até 250 000 pontos por bloco de 100 m, mas só as células de 10 m ao lado do eixo são lidas).
--   · O que o perfil amostra de uma superfície é a escolha de quem chama: esta função não decide qual superfície vale. O aplicativo lê a superfície vigente do terreno primitivo da concessão
--     (tabela `superficie`: `tipo = 'primitivo'`, `estado = 'publicada'`, não anulada; a data do levantamento vem de `dt_levantamento`) pela própria política de leitura da tabela.
--   · Memória: o bloco inteiro (até ~3 MB) não circula entre as etapas da consulta; elas levam só as chaves e o índice de células (404 bytes). O vetor de cada célula lida é cortado do bloco
--     relido pela chave primária. A caixa do ponto contra a caixa de pontos do bloco (`n_min`..`e_max`, 0 a 999 999 pela check da tabela) já garante que o ponto está no quadrado do bloco
--     mais o raio; por isso não há condição extra de quadrado.
--   · `set jit to off`, como nas irmãs.
-- Acesso: `security definer` com `search_path` fixo; a regra de quem lê é a de `fn_superficie_contexto(p, false)`. O eixo tem de ser da mesma concessão e do mesmo cliente da superfície, e ser
--   principal (PS, PC ou PD). Outro cliente, concessão fora do alcance, superfície anulada ou em carga (para quem não é administrador), superfície inexistente e eixo de outra concessão dão 42501.
--   `anon` não executa; `authenticated` executa.
-- Como desfazer: `drop function public.superficie_perfil_no_eixo(uuid, uuid, numeric, numeric, numeric, numeric);`
-- ============================================================================

create or replace function public.superficie_perfil_no_eixo(p_superficie uuid, p_eixo uuid, p_km_ini numeric, p_km_fim numeric, p_passo_m numeric default 20, p_raio_m numeric default 5)
returns table (km numeric, cota_m numeric, norte_m numeric, leste_m numeric, dt_levantamento date)
language plpgsql stable security definer
set search_path to 'public', 'extensions'
set jit to off
as $$
#variable_conflict use_column
declare
  v_c record;
  v_e record;
  v_mmin numeric;
  v_mmax numeric;
  v_n integer;
  v_i integer[];
  v_km numeric[];
  v_cn bigint[];
  v_ce bigint[];
  v_raio bigint;
  v_cand bigint;
  -- Teto do TRABALHO: pontos das células lidas (cada célula conta uma vez), pelo índice do bloco, antes de decodificar qualquer ponto.
  v_teto_trabalho constant bigint := 2000000;
begin
  select * into v_c from public.fn_superficie_contexto(p_superficie, false);
  select e.tipo, e.geom into v_e from public.eixo e where e.id = p_eixo and e.projeto_id = v_c.projeto_id and e.tenant_id = v_c.tenant_id;
  if not found then
    raise exception 'Eixo fora da sua concessão.' using errcode = '42501';
  end if;
  if v_e.tipo not in ('PS', 'PC', 'PD') then
    raise exception 'O perfil usa só o eixo principal (PS, PC ou PD).' using errcode = '23514';
  end if;
  if p_km_ini is null or p_km_fim is null or p_km_fim < p_km_ini or p_km_fim - p_km_ini > 30 then
    raise exception 'O intervalo vai de 0 a 30 km.' using errcode = '22023';
  end if;
  if p_passo_m is null or p_passo_m < 5 or p_passo_m > 1000 then
    raise exception 'O passo vai de 5 a 1000 m.' using errcode = '22023';
  end if;
  if p_raio_m is null or p_raio_m < 0 or p_raio_m > 5 then
    raise exception 'O raio vai de 0 a 5 m.' using errcode = '22023';
  end if;
  if v_e.geom is null or ST_IsEmpty(v_e.geom) then
    raise exception 'O eixo não tem traçado.' using errcode = '22023';
  end if;
  v_mmin := ST_M(ST_StartPoint(v_e.geom));
  v_mmax := ST_M(ST_EndPoint(v_e.geom));
  v_raio := round(p_raio_m * 10000);
  v_n := floor((p_km_fim - p_km_ini) * 1000 / p_passo_m)::integer;

  -- Os pontos do eixo em cada km amostrado (norte e leste em 0,1 mm, no SRID da superfície). Fora do alcance do eixo ou sem ponto no traçado: nulo.
  select array_agg(s.i order by s.i), array_agg(s.km order by s.i), array_agg(s.cn order by s.i), array_agg(s.ce order by s.i)
    into v_i, v_km, v_cn, v_ce
    from (select g.i, k.km, case when z.p is null or ST_IsEmpty(z.p) then null else round(ST_Y(z.p)::numeric * 10000)::bigint end as cn,
                 case when z.p is null or ST_IsEmpty(z.p) then null else round(ST_X(z.p)::numeric * 10000)::bigint end as ce
            from generate_series(0, v_n) as g(i)
           cross join lateral (select p_km_ini + g.i * p_passo_m / 1000 as km) k
           cross join lateral (select case when k.km between v_mmin and v_mmax
                                           then ST_Transform(ST_Force2D(ST_GeometryN(ST_LocateAlong(v_e.geom, k.km::float8), 1)), v_c.srid) end as p) z) s;

  -- Trabalho: soma dos pontos das células distintas que tocam o raio de algum ponto amostrado, só pelo índice (nenhum ponto é decodificado).
  with am as materialized (
    select t.i, t.cn, t.ce from unnest(v_i, v_km, v_cn, v_ce) as t(i, km, cn, ce) where t.cn is not null and t.ce is not null),
  par as materialized (
    select distinct bx.bn, ex.be
      from am
     cross join lateral generate_series(floor((am.cn - v_raio) / 1000000.0)::int, floor((am.cn + v_raio) / 1000000.0)::int) as bx(bn)
     cross join lateral generate_series(floor((am.ce - v_raio) / 1000000.0)::int, floor((am.ce + v_raio) / 1000000.0)::int) as ex(be)),
  blk as materialized (
    select b.bn, b.be, b.parte, b.arquivo_id as arq, substr(b.dados, 37, 404) as ci, b.n_min, b.n_max, b.e_min, b.e_max
      from par
      join public.superficie_bloco b on b.superficie_id = p_superficie and b.bn = par.bn and b.be = par.be
      join public.superficie_arquivo a on a.id = b.arquivo_id and a.superficie_id = b.superficie_id and a.fase = 'completo'),
  sc as materialized (
    select blk.bn, blk.be, blk.parte, blk.arq, rr.r * 10 + cc.c as w
      from am
      join blk on am.cn between blk.bn::bigint * 1000000 + blk.n_min - v_raio and blk.bn::bigint * 1000000 + blk.n_max + v_raio
              and am.ce between blk.be::bigint * 1000000 + blk.e_min - v_raio and blk.be::bigint * 1000000 + blk.e_max + v_raio
     cross join lateral generate_series(greatest(0, floor((am.cn - blk.bn::bigint * 1000000 - v_raio) / 100000.0)::int),
                                        least(9, floor((am.cn - blk.bn::bigint * 1000000 + v_raio) / 100000.0)::int)) as rr(r)
     cross join lateral generate_series(greatest(0, floor((am.ce - blk.be::bigint * 1000000 - v_raio) / 100000.0)::int),
                                        least(9, floor((am.ce - blk.be::bigint * 1000000 + v_raio) / 100000.0)::int)) as cc(c))
  select coalesce(sum(public.fn_superficie_i4(blk.ci, 4 * (k.w + 1)) - public.fn_superficie_i4(blk.ci, 4 * k.w)), 0) into v_cand
    from (select distinct sc.bn, sc.be, sc.parte, sc.arq, sc.w from sc) k
    join blk on blk.bn = k.bn and blk.be = k.be and blk.parte = k.parte and blk.arq = k.arq;
  if v_cand > v_teto_trabalho then
    raise exception 'O perfil passa de 2000000 pontos de trabalho. Reduza o intervalo.' using errcode = '54000';
  end if;

  return query
  with am as materialized (
    select t.i, t.cn, t.ce from unnest(v_i, v_km, v_cn, v_ce) as t(i, km, cn, ce) where t.cn is not null and t.ce is not null),
  par as materialized (
    select distinct bx.bn, ex.be
      from am
     cross join lateral generate_series(floor((am.cn - v_raio) / 1000000.0)::int, floor((am.cn + v_raio) / 1000000.0)::int) as bx(bn)
     cross join lateral generate_series(floor((am.ce - v_raio) / 1000000.0)::int, floor((am.ce + v_raio) / 1000000.0)::int) as ex(be)),
  blk as materialized (
    select b.bn, b.be, b.parte, b.arquivo_id as arq, a.dt_levantamento as dt, a.criado_em as cri, substr(b.dados, 37, 404) as ci, b.n_min, b.n_max, b.e_min, b.e_max
      from par
      join public.superficie_bloco b on b.superficie_id = p_superficie and b.bn = par.bn and b.be = par.be
      join public.superficie_arquivo a on a.id = b.arquivo_id and a.superficie_id = b.superficie_id and a.fase = 'completo'),
  sc as materialized (
    select am.i, am.cn, am.ce, blk.bn, blk.be, blk.parte, blk.arq, rr.r * 10 + cc.c as w
      from am
      join blk on am.cn between blk.bn::bigint * 1000000 + blk.n_min - v_raio and blk.bn::bigint * 1000000 + blk.n_max + v_raio
              and am.ce between blk.be::bigint * 1000000 + blk.e_min - v_raio and blk.be::bigint * 1000000 + blk.e_max + v_raio
     cross join lateral generate_series(greatest(0, floor((am.cn - blk.bn::bigint * 1000000 - v_raio) / 100000.0)::int),
                                        least(9, floor((am.cn - blk.bn::bigint * 1000000 + v_raio) / 100000.0)::int)) as rr(r)
     cross join lateral generate_series(greatest(0, floor((am.ce - blk.be::bigint * 1000000 - v_raio) / 100000.0)::int),
                                        least(9, floor((am.ce - blk.be::bigint * 1000000 + v_raio) / 100000.0)::int)) as cc(c)),
  cel as materialized (
    select c.bn, c.be, c.parte, c.arq, c.w, c.dt, c.cri, c.ini, c.fim,
           substr(sb.dados, 441 + 4 * c.ini, 4 * (c.fim - c.ini)) as vn,
           substr(sb.dados, 441 + 4 * c.n + 4 * c.ini, 4 * (c.fim - c.ini)) as ve,
           substr(sb.dados, 441 + 8 * c.n + 4 * c.ini, 4 * (c.fim - c.ini)) as vz
      from (select k.bn, k.be, k.parte, k.arq, k.w, blk.dt, blk.cri, public.fn_superficie_i4(blk.ci, 400) as n,
                   public.fn_superficie_i4(blk.ci, 4 * k.w) as ini, public.fn_superficie_i4(blk.ci, 4 * (k.w + 1)) as fim
              from (select distinct sc.bn, sc.be, sc.parte, sc.arq, sc.w from sc) k
              join blk on blk.bn = k.bn and blk.be = k.be and blk.parte = k.parte and blk.arq = k.arq) c
      join public.superficie_bloco sb on sb.superficie_id = p_superficie and sb.bn = c.bn and sb.be = c.be and sb.arquivo_id = c.arq and sb.parte = c.parte
     where c.fim > c.ini),
  pts as materialized (
    select cel.bn, cel.be, cel.parte, cel.arq, cel.w, cel.dt, cel.cri, cel.ini + k.k as pidx,
           cel.bn::bigint * 1000000 + public.fn_superficie_i4(cel.vn, 4 * k.k) as pn,
           cel.be::bigint * 1000000 + public.fn_superficie_i4(cel.ve, 4 * k.k) as pe,
           public.fn_superficie_i4(cel.vz, 4 * k.k)::bigint as dz
      from cel cross join lateral generate_series(0, cel.fim - cel.ini - 1) as k(k)),
  cand as (
    select sc.i, p.pn, p.pe, p.dz, p.dt, p.cri, p.bn, p.be, p.arq, p.parte, p.pidx,
           (p.pn - sc.cn) * (p.pn - sc.cn) + (p.pe - sc.ce) * (p.pe - sc.ce) as d2
      from sc join pts p on p.bn = sc.bn and p.be = sc.be and p.parte = sc.parte and p.arq = sc.arq and p.w = sc.w),
  esc as (
    select distinct on (cand.i) cand.*
      from cand where cand.d2 <= v_raio * v_raio
     order by cand.i, cand.d2, cand.dt desc nulls last, cand.cri desc, cand.bn, cand.be, cand.arq, cand.parte, cand.pidx)
  select t.km, (esc.dz / 10000.0)::numeric, (t.cn / 10000.0)::numeric, (t.ce / 10000.0)::numeric, esc.dt
    from unnest(v_i, v_km, v_cn, v_ce) as t(i, km, cn, ce)
    left join esc on esc.i = t.i
   order by t.i;
end;
$$;

revoke all on function public.superficie_perfil_no_eixo(uuid, uuid, numeric, numeric, numeric, numeric) from public, anon;
grant execute on function public.superficie_perfil_no_eixo(uuid, uuid, numeric, numeric, numeric, numeric) to authenticated;
