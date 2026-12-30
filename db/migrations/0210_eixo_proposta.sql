-- Eixo e marcos propostos: guarda um eixo novo e os marcos novos (um a cada 20 m) AO LADO da malha em uso.
-- Nada em uso lê estas tabelas (nem o perfil, nem a conversão de km, nem o mapa) e elas não têm gatilho: gravar
-- nelas não recarrega nada. O administrador do cliente carrega (insere e apaga, nunca atualiza) na própria concessão; os demais só leem.
-- `eixo_proposta_comparar` mostra, para cada marco em uso, o marco proposto mais próximo.

-- ---------------------------------------------------------------------------
-- Tabelas
-- ---------------------------------------------------------------------------

create table if not exists public.eixo_proposta (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenant(id) on delete cascade,
  projeto_id uuid not null references public.projeto(id) on delete cascade,
  codigo text not null,
  rodovia text,
  uf character(2),
  km_ini numeric(10,3),
  km_fim numeric(10,3),
  geom public.geometry(LineStringM, 4326) not null,
  origem text not null,
  criado_em timestamptz not null default now(),
  constraint eixo_proposta_codigo_uk unique (projeto_id, codigo),
  constraint eixo_proposta_codigo_check check (length(btrim(codigo)) > 0),
  constraint eixo_proposta_rodovia_check check (rodovia is null or length(btrim(rodovia)) > 0),
  constraint eixo_proposta_uf_check check (uf is null or uf ~ '^[A-Z]{2}$'),
  constraint eixo_proposta_origem_check check (length(btrim(origem)) > 0),
  constraint eixo_proposta_km_check check (km_ini is null or km_fim is null or km_fim >= km_ini)
);

create table if not exists public.malha_marco_proposta (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenant(id) on delete cascade,
  projeto_id uuid not null references public.projeto(id) on delete cascade,
  eixo_proposta_id uuid not null references public.eixo_proposta(id) on delete cascade,
  rodovia text,
  uf character(2),
  km numeric(10,3) not null,
  geom public.geometry(Point, 4326) not null,
  km_snv numeric(10,3),
  trecho_snv text,
  criado_em timestamptz not null default now(),
  constraint malha_marco_proposta_km_uk unique (eixo_proposta_id, km),
  constraint malha_marco_proposta_km_check check (km >= 0)
);

create index if not exists ix_malha_marco_proposta_geom on public.malha_marco_proposta using gist (geom);
create index if not exists ix_malha_marco_proposta_projeto on public.malha_marco_proposta (projeto_id);

-- ---------------------------------------------------------------------------
-- Acesso: leitura por cliente e concessão (padrão de `eixo_select`); inserir e apagar só o administrador do cliente
-- (padrão de `eixo_insert` e `eixo_delete`); ninguém atualiza (carga errada se apaga e se carrega de novo).
-- ---------------------------------------------------------------------------

alter table public.eixo_proposta enable row level security;
alter table public.malha_marco_proposta enable row level security;

revoke all on public.eixo_proposta, public.malha_marco_proposta from anon;
revoke all on public.eixo_proposta, public.malha_marco_proposta from authenticated;
grant select, insert, delete on public.eixo_proposta, public.malha_marco_proposta to authenticated;

drop policy if exists eixo_proposta_select on public.eixo_proposta;
create policy eixo_proposta_select on public.eixo_proposta for select
  using (tenant_id = (select public.current_tenant_id()) and projeto_id in (select public.user_project_ids()));

drop policy if exists malha_marco_proposta_select on public.malha_marco_proposta;
create policy malha_marco_proposta_select on public.malha_marco_proposta for select
  using (tenant_id = (select public.current_tenant_id()) and projeto_id in (select public.user_project_ids()));

drop policy if exists eixo_proposta_insert on public.eixo_proposta;
create policy eixo_proposta_insert on public.eixo_proposta for insert
  with check (tenant_id = (select public.current_tenant_id()) and projeto_id in (select public.user_project_ids()) and (select public.is_tenant_admin()));
drop policy if exists eixo_proposta_delete on public.eixo_proposta;
create policy eixo_proposta_delete on public.eixo_proposta for delete
  using (tenant_id = (select public.current_tenant_id()) and projeto_id in (select public.user_project_ids()) and (select public.is_tenant_admin()));

drop policy if exists malha_marco_proposta_insert on public.malha_marco_proposta;
create policy malha_marco_proposta_insert on public.malha_marco_proposta for insert
  with check (tenant_id = (select public.current_tenant_id()) and projeto_id in (select public.user_project_ids()) and (select public.is_tenant_admin()));
drop policy if exists malha_marco_proposta_delete on public.malha_marco_proposta;
create policy malha_marco_proposta_delete on public.malha_marco_proposta for delete
  using (tenant_id = (select public.current_tenant_id()) and projeto_id in (select public.user_project_ids()) and (select public.is_tenant_admin()));

-- Trava de leitor (guarda da suíte: toda tabela com RLS tem as três): insert e delete só com permissão de escrita na concessão
-- (padrão de `malha_marco`); update nunca, por isso a tabela nem tem policy permissiva de update.
drop policy if exists leitor_sem_escrita_ins on public.eixo_proposta;
create policy leitor_sem_escrita_ins on public.eixo_proposta as restrictive for insert to authenticated
  with check (projeto_id in (select public.pode_escrever_projeto_ids()));
drop policy if exists leitor_sem_escrita_upd on public.eixo_proposta;
create policy leitor_sem_escrita_upd on public.eixo_proposta as restrictive for update to authenticated using (false) with check (false);
drop policy if exists leitor_sem_escrita_del on public.eixo_proposta;
create policy leitor_sem_escrita_del on public.eixo_proposta as restrictive for delete to authenticated
  using (projeto_id in (select public.pode_escrever_projeto_ids()));

drop policy if exists leitor_sem_escrita_ins on public.malha_marco_proposta;
create policy leitor_sem_escrita_ins on public.malha_marco_proposta as restrictive for insert to authenticated
  with check (projeto_id in (select public.pode_escrever_projeto_ids()));
drop policy if exists leitor_sem_escrita_upd on public.malha_marco_proposta;
create policy leitor_sem_escrita_upd on public.malha_marco_proposta as restrictive for update to authenticated using (false) with check (false);
drop policy if exists leitor_sem_escrita_del on public.malha_marco_proposta;
create policy leitor_sem_escrita_del on public.malha_marco_proposta as restrictive for delete to authenticated
  using (projeto_id in (select public.pode_escrever_projeto_ids()));

-- ---------------------------------------------------------------------------
-- Comparação: para cada marco em uso da concessão, o marco proposto mais próximo da mesma rodovia e UF.
-- A ordem vem do índice (vizinho mais próximo em graus); a distância devolvida é em metros, sobre o elipsoide.
-- ---------------------------------------------------------------------------

create or replace function public.eixo_proposta_comparar(p_projeto uuid)
returns table (rodovia text, uf character(2), km_atual numeric, km_novo numeric, afastamento_m numeric)
language sql stable security invoker
set search_path to 'public'
as $$
  select m.rodovia, m.uf, m.km, n.km, round(n.dist::numeric, 1)
    from public.malha_marco m
   cross join lateral (
     select p.km, ST_Distance(p.geom::geography, m.geom::geography) as dist
       from public.malha_marco_proposta p
      where p.projeto_id = m.projeto_id and p.rodovia = m.rodovia and p.uf = m.uf
      order by p.geom <-> m.geom
      limit 1) n
   where m.projeto_id = p_projeto
   order by m.rodovia, m.uf, m.km
$$;

revoke all on function public.eixo_proposta_comparar(uuid) from public, anon;
grant execute on function public.eixo_proposta_comparar(uuid) to authenticated;
