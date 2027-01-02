-- 0267: referência de km SNV/PER e conversão do km de levantamento.
--
-- O que muda:
--   1. Tabela `km_referencia`: a correspondência entre o km SNV e o km PER (concessão) de cada trecho, com o traçado.
--      Cópia própria, para a conversão não depender do eixo vigente em `eixo_snv`. Só se lê; quem grava é a função do item 2.
--   2. `km_referencia_copiar`: copia os trechos de um eixo para a tabela. Só o administrador do cliente.
--   3. `pavimento_converter`: converte, por conjunto, os segmentos de uma carga para km SNV e km PER.
--
-- Regra da conversão: com coordenada a até 100 m do traçado, o começo do segmento vem da projeção do ponto no trecho mais
-- próximo. Sem coordenada, ou com ela mais longe, vem do km escrito na referência informada. Sem trecho que contenha o
-- km escrito, a linha volta sem correspondência. O fim é o começo mais a extensão escrita (`abs(km_fim - km_ini)`) no mesmo
-- avanço físico: a medida da referência informada anda no sinal do km escrito; a outra anda no sinal que lhe corresponde no trecho.
-- A interpolação é linear entre o começo e o fim do trecho.
--
-- Rodovia: uma regra só, em maiúsculas, sem espaço nas pontas e com os espaços internos repetidos reduzidos a um. A cópia grava assim e a
-- conversão compara os dois lados assim, então referência antiga em caixa mista também é achada.
--
-- Desfazer: apagar as duas funções e a tabela `km_referencia`.

-- ---------------------------------------------------------------------------
-- 1. Tabela
-- ---------------------------------------------------------------------------
create table public.km_referencia (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenant(id) on delete cascade,
  projeto_id uuid not null references public.projeto(id) on delete cascade,
  rodovia text not null,
  uf text not null,
  versao_snv text not null,
  trecho_snv text not null,
  km_snv_ini numeric(10,3) not null,
  km_snv_fim numeric(10,3) not null,
  km_per_ini numeric(10,3) not null,
  km_per_fim numeric(10,3) not null,
  geom public.geometry(LineString, 4326) not null,
  fonte text,
  criado_em timestamptz not null default now(),
  constraint km_referencia_rodovia_check check (length(btrim(rodovia)) > 0),
  constraint km_referencia_uf_check check (uf ~ '^[A-Z]{2}$'),
  constraint km_referencia_versao_check check (length(btrim(versao_snv)) > 0),
  constraint km_referencia_trecho_check check (length(btrim(trecho_snv)) > 0),
  constraint km_referencia_extensao_check check (km_snv_ini <> km_snv_fim and km_per_ini <> km_per_fim),
  constraint km_referencia_per_ordem_check check (km_per_ini < km_per_fim),
  constraint km_referencia_sem_sobreposicao_snv exclude using gist (
    projeto_id with =, rodovia with =, uf with =, versao_snv with =, trecho_snv with =,
    numrange(least(km_snv_ini, km_snv_fim), greatest(km_snv_ini, km_snv_fim), '[)') with &&
  ),
  constraint km_referencia_sem_sobreposicao_per exclude using gist (
    projeto_id with =, rodovia with =, uf with =, versao_snv with =,
    numrange(km_per_ini, km_per_fim, '[)') with &&
  )
);
create index ix_km_referencia_busca on public.km_referencia (projeto_id, rodovia, uf);
create index ix_km_referencia_tenant on public.km_referencia (tenant_id);
create index ix_km_referencia_geom on public.km_referencia using gist (geom);

comment on table public.km_referencia is
  'Correspondência entre km SNV e km PER por trecho, com o traçado em 2D. Cópia de `eixo_snv` feita por `km_referencia_copiar`; só essa função grava. 0267.';
comment on column public.km_referencia.km_per_ini is
  'Km PER (da concessão) no começo do traçado; o traçado anda do km PER menor para o maior. O km SNV do começo é `km_snv_ini` e pode ser maior que `km_snv_fim`.';
comment on column public.km_referencia.fonte is
  'Origem da correspondência, em texto livre (documento e versão conferidos).';

alter table public.km_referencia enable row level security;
revoke all on table public.km_referencia from public, anon, authenticated;
grant select on table public.km_referencia to authenticated;
grant all on table public.km_referencia to service_role;
create policy km_referencia_select on public.km_referencia for select to authenticated
  using (tenant_id = (select public.current_tenant_id()) and projeto_id in (select public.user_project_ids()));
create policy laboratorio_sem_leitura on public.km_referencia as restrictive for select to authenticated
  using (not (select public.eh_so_laboratorio()));
create policy leitor_sem_escrita_ins on public.km_referencia as restrictive for insert to authenticated with check (false);
create policy leitor_sem_escrita_upd on public.km_referencia as restrictive for update to authenticated using (false) with check (false);
create policy leitor_sem_escrita_del on public.km_referencia as restrictive for delete to authenticated using (false);

-- ---------------------------------------------------------------------------
-- 2. Cópia da referência a partir de um eixo
-- ---------------------------------------------------------------------------
create function public.km_referencia_copiar(p_eixo uuid, p_rodovia text, p_uf text, p_fonte text)
    returns integer
    language plpgsql security definer
    set search_path to 'public', 'extensions'
    as $$
declare
  v_projeto uuid;
  v_tenant uuid;
  v_rodovia text := upper(btrim(regexp_replace(p_rodovia, '\s+', ' ', 'g')));
  v_uf text := upper(btrim(p_uf));
  v_n integer;
begin
  if not (select public.is_tenant_admin()) then
    raise exception 'Sem permissão para copiar a referência de km.' using errcode = '42501';
  end if;
  select e.tenant_id, e.projeto_id into v_tenant, v_projeto
    from public.eixo e
   where e.id = p_eixo
     and e.tenant_id = (select public.current_tenant_id())
     and e.projeto_id in (select public.user_project_ids());
  if v_projeto is null then
    raise exception 'Eixo fora do seu cliente ou da sua concessão.' using errcode = '42501';
  end if;
  if v_rodovia is null or v_rodovia = '' or v_uf is null or v_uf !~ '^[A-Z]{2}$' then
    raise exception 'Rodovia ou UF inválida.' using errcode = '22023';
  end if;
  if not exists (select 1 from public.eixo_snv s where s.eixo_id = p_eixo) then
    raise exception 'O eixo não tem trechos SNV para copiar.' using errcode = 'P0002';
  end if;

  delete from public.km_referencia k
   where k.projeto_id = v_projeto and k.uf = v_uf
     and upper(btrim(regexp_replace(k.rodovia, '\s+', ' ', 'g'))) = v_rodovia;

  insert into public.km_referencia (tenant_id, projeto_id, rodovia, uf, versao_snv, trecho_snv,
                                    km_snv_ini, km_snv_fim, km_per_ini, km_per_fim, geom, fonte)
  select v_tenant, v_projeto, v_rodovia, v_uf, s.versao_snv, s.trecho_snv,
         s.km_snv_ini, s.km_snv_fim, s.km_conc_ini, s.km_conc_fim,
         ST_Force2D(s.geom)::geometry(LineString, 4326), p_fonte
    from public.eixo_snv s
   where s.eixo_id = p_eixo;
  get diagnostics v_n = row_count;
  return v_n;
end;
$$;
revoke all on function public.km_referencia_copiar(uuid, text, text, text) from public, anon;
grant execute on function public.km_referencia_copiar(uuid, text, text, text) to authenticated, service_role;

-- ---------------------------------------------------------------------------
-- 3. Conversão por conjunto
-- ---------------------------------------------------------------------------
-- p_pontos: [{n, km_ini, km_fim, lat, lon}]. Coordenada fora da faixa válida conta como ausente.
-- afastamento_m: distância do ponto ao trecho mais próximo (nula sem coordenada), mesmo quando o km escrito é que vale.
create function public.pavimento_converter(p_projeto uuid, p_rodovia text, p_uf text, p_referencia text, p_pontos jsonb)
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
  with ref as (
    select r.* from public.km_referencia r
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
           case when c.dist <= 100 then ST_LineLocatePoint(c.geom, p.pt)::numeric else e.fr end as fr
      from ponto p
      left join lateral (
        select z.trecho_snv, z.km_snv_ini, z.km_snv_fim, z.km_per_ini, z.km_per_fim, z.geom,
               ST_Distance(z.geom::geography, p.pt::geography) as dist
          from (select r.trecho_snv, r.km_snv_ini, r.km_snv_fim, r.km_per_ini, r.km_per_fim, r.geom
                  from ref r
                 where p.pt is not null
                 order by r.geom <-> p.pt
                 limit 1) z) c on true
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
revoke all on function public.pavimento_converter(uuid, text, text, text, jsonb) from public, anon;
grant execute on function public.pavimento_converter(uuid, text, text, text, jsonb) to authenticated, service_role;
