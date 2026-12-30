-- Virada do eixo, preparo: nada aqui muda o que o usuário vê. Colunas de km anterior (vazias, sem carga), o histórico do eixo e dos
-- marcos encerrados (só leitura para o aplicativo), a busca de km da sondagem com pré-filtro por índice (mesmo resultado) e duas funções
-- de leitura: ponto → km no eixo proposto e km em uso → km no eixo proposto. Nenhuma tela nem gatilho lê as colunas e as tabelas novas.

-- ---------------------------------------------------------------------------
-- Km anterior: o valor que o registro tinha antes da virada. Sem padrão e sem carga retroativa (todas nulas); mesmo tipo e precisão
-- da coluna de km de cada tabela (a pilha guarda o km em texto, como `estoque_pilha.km`).
-- ---------------------------------------------------------------------------

alter table public.sondagem add column if not exists km_anterior numeric(10,3);
alter table public.sondagem add column if not exists rodovia_anterior text;

alter table public.jazida add column if not exists km_ref_anterior numeric(8,2);
alter table public.jazida add column if not exists rodovia_anterior text;

alter table public.obra_faixa add column if not exists km_inicial_anterior numeric(10,3);
alter table public.obra_faixa add column if not exists km_final_anterior numeric(10,3);

alter table public.trecho_homogeneo_faixa add column if not exists km_inicial_anterior numeric(10,3);
alter table public.trecho_homogeneo_faixa add column if not exists km_final_anterior numeric(10,3);

alter table public.lote_faixa add column if not exists km_inicial_anterior numeric(10,3);
alter table public.lote_faixa add column if not exists km_final_anterior numeric(10,3);

alter table public.trecho add column if not exists km_inicial_anterior numeric(10,3);
alter table public.trecho add column if not exists km_final_anterior numeric(10,3);

alter table public.estoque_pilha add column if not exists km_anterior text;

alter table public.ficha_en_saio add column if not exists estaca_km_anterior text;

-- ---------------------------------------------------------------------------
-- Histórico: as versões encerradas do eixo em uso e dos seus marcos. Sem chave estrangeira para `eixo` e `malha_marco` (a linha de
-- origem pode sumir; o histórico fica). Leitura por cliente e concessão (padrão de `eixo_select`); ninguém grava pela API: uma migration
-- futura grava por função com `security definer`.
-- ---------------------------------------------------------------------------

create table if not exists public.eixo_historico (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenant(id) on delete cascade,
  projeto_id uuid not null references public.projeto(id) on delete cascade,
  eixo_id uuid not null,
  codigo text not null,
  rodovia text not null,
  uf character(2) not null,
  tipo text not null,
  geom public.geometry(LineStringM, 4326),
  vig_ini date not null,
  vig_fim date,
  encerrado_em timestamptz not null default now(),
  motivo text
);

create table if not exists public.malha_marco_historico (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenant(id) on delete cascade,
  projeto_id uuid not null references public.projeto(id) on delete cascade,
  eixo_historico_id uuid not null references public.eixo_historico(id) on delete cascade,
  marco_id uuid not null,
  rodovia text not null,
  uf character(2) not null,
  km numeric(10,3) not null,
  geom public.geometry(Point, 4326) not null,
  atributos jsonb not null default '{}'::jsonb,
  extras jsonb not null default '{}'::jsonb,
  encerrado_em timestamptz not null default now()
);

create index if not exists ix_eixo_historico_projeto on public.eixo_historico (projeto_id, eixo_id);
create index if not exists ix_malha_marco_historico_projeto_km on public.malha_marco_historico (projeto_id, rodovia, km);
create index if not exists ix_malha_marco_historico_eixo on public.malha_marco_historico (eixo_historico_id);
create index if not exists ix_malha_marco_historico_geom on public.malha_marco_historico using gist (geom);

alter table public.eixo_historico enable row level security;
alter table public.malha_marco_historico enable row level security;

revoke all on public.eixo_historico, public.malha_marco_historico from anon;
revoke all on public.eixo_historico, public.malha_marco_historico from authenticated;
grant select on public.eixo_historico, public.malha_marco_historico to authenticated;

drop policy if exists eixo_historico_select on public.eixo_historico;
create policy eixo_historico_select on public.eixo_historico for select
  using (tenant_id = (select public.current_tenant_id()) and projeto_id in (select public.user_project_ids()));

drop policy if exists malha_marco_historico_select on public.malha_marco_historico;
create policy malha_marco_historico_select on public.malha_marco_historico for select
  using (tenant_id = (select public.current_tenant_id()) and projeto_id in (select public.user_project_ids()));

-- Trava de leitor (guarda da suíte: toda tabela com RLS tem as três). Nenhuma policy permissiva de escrita existe: as travas só
-- completam o conjunto exigido.
drop policy if exists leitor_sem_escrita_ins on public.eixo_historico;
create policy leitor_sem_escrita_ins on public.eixo_historico as restrictive for insert to authenticated
  with check (projeto_id in (select public.pode_escrever_projeto_ids()));
drop policy if exists leitor_sem_escrita_upd on public.eixo_historico;
create policy leitor_sem_escrita_upd on public.eixo_historico as restrictive for update to authenticated using (false) with check (false);
drop policy if exists leitor_sem_escrita_del on public.eixo_historico;
create policy leitor_sem_escrita_del on public.eixo_historico as restrictive for delete to authenticated
  using (projeto_id in (select public.pode_escrever_projeto_ids()));

drop policy if exists leitor_sem_escrita_ins on public.malha_marco_historico;
create policy leitor_sem_escrita_ins on public.malha_marco_historico as restrictive for insert to authenticated
  with check (projeto_id in (select public.pode_escrever_projeto_ids()));
drop policy if exists leitor_sem_escrita_upd on public.malha_marco_historico;
create policy leitor_sem_escrita_upd on public.malha_marco_historico as restrictive for update to authenticated using (false) with check (false);
drop policy if exists leitor_sem_escrita_del on public.malha_marco_historico;
create policy leitor_sem_escrita_del on public.malha_marco_historico as restrictive for delete to authenticated
  using (projeto_id in (select public.pode_escrever_projeto_ids()));

-- ---------------------------------------------------------------------------
-- Km da sondagem por ponto: mesma função, com um pré-filtro em graus sobre a geometria (usa `ix_malha_marco_geom`). Só a geografia
-- de 1 200 m varria todos os marcos da concessão (cerca de 75 ms por chamada com 25 mil marcos); a caixa de 1 500 m / 90 000 graus
-- contém o círculo de 1 200 m nestas latitudes, então o resultado não muda.
-- ---------------------------------------------------------------------------

create or replace function public.sondagem_km_por_ponto(p_projeto uuid, p_ponto public.geometry)
returns table (rodovia text, km numeric, distancia_eixo_m numeric, lado text)
language sql stable
set search_path to 'public', 'extensions'
as $$
  with marcos as (
    select m.rodovia, m.km, m.geom,
           lead(m.km)   over w as km_b,
           lead(m.geom) over w as geom_b
    from public.malha_marco m
    where m.projeto_id = p_projeto
      and ST_DWithin(m.geom, p_ponto, 1500.0 / 90000.0)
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

revoke all on function public.sondagem_km_por_ponto(uuid, public.geometry) from public, anon;
grant execute on function public.sondagem_km_por_ponto(uuid, public.geometry) to authenticated;

-- ---------------------------------------------------------------------------
-- Ponto → km no eixo proposto. Acha, entre todos os marcos propostos da concessão (qualquer rodovia), o mais próximo (pelo índice, em
-- graus); no mesmo eixo proposto, vê o trecho até o marco anterior e o trecho até o próximo marco (pelo km), fica com o mais perto do
-- ponto (em metros, sobre o elipsoide) e devolve o km interpolado sobre ele (3 casas), a rodovia e a UF do eixo proposto e o
-- afastamento (1 casa). Sem vizinho, devolve o km e a distância do próprio marco. Sem limite de distância: quem chama decide.
-- Sem marcos propostos na concessão, não devolve linha.
-- ---------------------------------------------------------------------------

create or replace function public.eixo_proposta_km_por_ponto(p_projeto uuid, p_ponto public.geometry)
returns table (rodovia text, uf text, km numeric, afastamento_m numeric)
language sql stable security invoker
set search_path to 'public', 'extensions'
as $$
  with prox as (
    select p.eixo_proposta_id, p.km, p.geom, p.rodovia as rodovia_marco, p.uf as uf_marco
      from public.malha_marco_proposta p
     where p.projeto_id = p_projeto
     order by p.geom <-> p_ponto
     limit 1),
  trechos as (
    select ant.km as ka, x.km as kb, ST_MakeLine(ant.geom, x.geom) as l
      from prox x
     cross join lateral (
       select q.km, q.geom from public.malha_marco_proposta q
        where q.eixo_proposta_id = x.eixo_proposta_id and q.km < x.km
        order by q.km desc limit 1) ant
    union all
    select x.km, dep.km, ST_MakeLine(x.geom, dep.geom)
      from prox x
     cross join lateral (
       select q.km, q.geom from public.malha_marco_proposta q
        where q.eixo_proposta_id = x.eixo_proposta_id and q.km > x.km
        order by q.km asc limit 1) dep),
  melhor as (
    select t.ka, t.kb, t.l, ST_Distance(t.l::geography, p_ponto::geography) as d
      from trechos t
     order by ST_Distance(t.l::geography, p_ponto::geography), t.ka
     limit 1),
  achado as (
    select round(m.ka + ST_LineLocatePoint(m.l, p_ponto)::numeric * (m.kb - m.ka), 3) as km,
           round(m.d::numeric, 1) as afastamento_m
      from melhor m
    union all
    select x.km, round(ST_Distance(x.geom::geography, p_ponto::geography)::numeric, 1)
      from prox x
     where not exists (select 1 from trechos))
  select coalesce(e.rodovia, x.rodovia_marco), coalesce(e.uf, x.uf_marco)::text, a.km, a.afastamento_m
    from achado a
   cross join prox x
    left join public.eixo_proposta e on e.id = x.eixo_proposta_id
$$;

revoke all on function public.eixo_proposta_km_por_ponto(uuid, public.geometry) from public, anon;
grant execute on function public.eixo_proposta_km_por_ponto(uuid, public.geometry) to authenticated;

-- ---------------------------------------------------------------------------
-- Km em uso → km no eixo proposto. O lugar é o ponto interpolado entre os dois marcos de `malha_marco` (da rodovia, na concessão) que
-- cercam o km; km igual ao de um marco usa o marco. Sem lugar (km fora dos marcos, ou marcos vizinhos a mais de 0,2 km um do outro),
-- não devolve linha. `malha_ponto` não serve: ela escolhe o marco mais próximo em 0,1 km, sem interpolar. Do lugar em diante, vale
-- `eixo_proposta_km_por_ponto`.
-- ---------------------------------------------------------------------------

create or replace function public.eixo_converter_km(p_projeto uuid, p_rodovia text, p_km numeric)
returns table (rodovia text, uf text, km numeric, afastamento_m numeric)
language sql stable security invoker
set search_path to 'public', 'extensions'
as $$
  with abaixo as (
    select m.km, m.geom from public.malha_marco m
     where m.projeto_id = p_projeto and m.rodovia = p_rodovia and m.km <= p_km
     order by m.km desc limit 1),
  acima as (
    select m.km, m.geom from public.malha_marco m
     where m.projeto_id = p_projeto and m.rodovia = p_rodovia and m.km >= p_km
     order by m.km asc limit 1),
  lugar as (
    select case when a.km = b.km then a.geom
                else ST_LineInterpolatePoint(ST_MakeLine(a.geom, b.geom), ((p_km - a.km) / (b.km - a.km))::float8) end as geom
      from abaixo a
     cross join acima b
     where b.km - a.km <= 0.2)
  select r.rodovia, r.uf, r.km, r.afastamento_m
    from lugar l
   cross join lateral public.eixo_proposta_km_por_ponto(p_projeto, l.geom) r
$$;

revoke all on function public.eixo_converter_km(uuid, text, numeric) from public, anon;
grant execute on function public.eixo_converter_km(uuid, text, numeric) to authenticated;
