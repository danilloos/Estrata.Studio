-- 0269: a conversão de km da monitoração do pavimento deixa de refazer o traçado em geografia a cada ponto.
--
-- O que muda:
--   1. `pavimento_converter` (0267): o traçado de cada trecho vira geografia UMA vez por chamada (na CTE `ref`, materializada), e a
--      distância de cada ponto ao trecho usa essa geografia. Antes, `z.geom::geography` era refeito por ponto: a conversão do traçado
--      e a árvore de distância (PostGIS) eram reconstruídas a cada ponto, e o custo por ponto crescia com o número de vértices do
--      traçado (medido: 14 ms por ponto com 100 mil vértices; com a geografia compartilhada, a árvore é reaproveitada entre os pontos).
--      Uma carga de 5.000 segmentos com coordenada, pela prévia (blocos de 500) e pela gravação (`gravar_carga_pavimento`, que
--      converte tudo de uma vez), não terminava em tempo útil e deixava o banco ocupado (medido: 192 s na gravação).
--   2. Na mesma função, a posição do ponto no traçado (`ST_LineLocatePoint`) era uma expressão repetida por quem a usa (km SNV e
--      km PER do começo); agora sai calculada uma vez por ponto, junto da distância (`offset 0` impede o planejador de copiá-la).
--
-- O resultado não muda: mesma função, mesmos argumentos, mesmas colunas, mesma regra (coordenada até 100 m do traçado; senão km escrito).
--
-- Desfazer: reaplicar a definição de `pavimento_converter` da 0267.

create or replace function public.pavimento_converter(p_projeto uuid, p_rodovia text, p_uf text, p_referencia text, p_pontos jsonb)
    returns table (n int, trecho_snv text, km_snv_ini numeric, km_snv_fim numeric, km_per_ini numeric, km_per_fim numeric,
                   afastamento_m numeric, metodo text)
    language plpgsql stable security invoker
    set search_path to 'public', 'extensions'
    as $$
#variable_conflict use_column
begin
  if p_referencia is null or p_referencia not in ('SNV', 'PER') then
    raise exception 'Referência de km inválida: use SNV ou PER.' using errcode = '22023';
  end if;
  return query
  with ref as materialized (
    select r.*, r.geom::geography as geog from public.km_referencia r
     where r.projeto_id = p_projeto and r.uf = p_uf
       and upper(btrim(regexp_replace(r.rodovia, '\s+', ' ', 'g'))) = upper(btrim(regexp_replace(p_rodovia, '\s+', ' ', 'g')))),
  ponto as (
    select x.n, x.km_ini, x.km_fim,
           case when x.lat between -90 and 90 and x.lon between -180 and 180
                then ST_SetSRID(ST_MakePoint(x.lon, x.lat), 4326) end as pt
      from jsonb_to_recordset(p_pontos) as x(n int, km_ini numeric, km_fim numeric, lat float8, lon float8)),
  sel as (
    select p.n, p.km_ini, p.km_fim, c.dist,
           case when c.dist <= 100 then 'coordenada'
                when e.trecho_snv is not null then 'km_escrito'
                else 'sem_correspondencia' end as metodo,
           case when c.dist <= 100 then c.trecho_snv else e.trecho_snv end as trecho,
           case when c.dist <= 100 then c.km_snv_ini else e.km_snv_ini end as sa,
           case when c.dist <= 100 then c.km_snv_fim else e.km_snv_fim end as sb,
           case when c.dist <= 100 then c.km_per_ini else e.km_per_ini end as pa,
           case when c.dist <= 100 then c.km_per_fim else e.km_per_fim end as pb,
           case when c.dist <= 100 then c.fr else e.fr end as fr
      from ponto p
      left join lateral (
        select y.trecho_snv, y.km_snv_ini, y.km_snv_fim, y.km_per_ini, y.km_per_fim, y.dist,
               case when y.dist <= 100 then ST_LineLocatePoint(y.geom, p.pt)::numeric end as fr
          from (select z.trecho_snv, z.km_snv_ini, z.km_snv_fim, z.km_per_ini, z.km_per_fim, z.geom,
                       ST_Distance(z.geog, p.pt::geography) as dist
                  from (select r.trecho_snv, r.km_snv_ini, r.km_snv_fim, r.km_per_ini, r.km_per_fim, r.geom, r.geog
                          from ref r
                         where p.pt is not null
                         order by r.geom <-> p.pt
                         limit 1) z
                offset 0) y
        offset 0) c on true
      left join lateral (
        select r.trecho_snv, r.km_snv_ini, r.km_snv_fim, r.km_per_ini, r.km_per_fim,
               case when p_referencia = 'SNV' then (p.km_ini - r.km_snv_ini) / (r.km_snv_fim - r.km_snv_ini)
                    else (p.km_ini - r.km_per_ini) / (r.km_per_fim - r.km_per_ini) end as fr
          from ref r
         where p.km_ini between
                 case when p_referencia = 'SNV' then least(r.km_snv_ini, r.km_snv_fim) else r.km_per_ini end
             and case when p_referencia = 'SNV' then greatest(r.km_snv_ini, r.km_snv_fim) else r.km_per_fim end
         order by r.km_per_ini
         limit 1) e on true),
  calc as (
    select s.*,
           s.sa + s.fr * (s.sb - s.sa) as snv0,
           s.pa + s.fr * (s.pb - s.pa) as per0,
           (case when s.km_fim < s.km_ini then -1 else 1 end) * abs(s.km_fim - s.km_ini) as avanco,
           case when (s.pb - s.pa) * (s.sb - s.sa) < 0 then -1 else 1 end as rel
      from sel s)
  select c.n, c.trecho,
         round(c.snv0, 3),
         round(c.snv0 + case when p_referencia = 'SNV' then c.avanco else c.avanco * c.rel end, 3),
         round(c.per0, 3),
         round(c.per0 + case when p_referencia = 'PER' then c.avanco else c.avanco * c.rel end, 3),
         round(c.dist::numeric, 1),
         c.metodo
    from calc c;
end;
$$;
