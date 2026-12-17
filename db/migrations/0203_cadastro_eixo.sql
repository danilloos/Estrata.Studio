-- Cadastro rodoviário, rede: eixos, partes do eixo por trecho SNV e dispositivos; conversão entre o
-- km da concessão e o km SNV; geração do eixo principal de cada rodovia e UF a partir de `malha_marco`.

-- ---------------------------------------------------------------------------
-- Tabelas
-- ---------------------------------------------------------------------------

create table if not exists public.eixo (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenant(id) on delete cascade,
  projeto_id uuid not null references public.projeto(id) on delete cascade,
  codigo text not null,
  rodovia text not null,
  uf character(2) not null,
  tipo text not null,
  sentido text,
  eixo_pai_id uuid references public.eixo(id) on delete restrict,
  dispositivo_id uuid,
  lado text,
  amarracao_ini numeric(10,3),
  amarracao_fim numeric(10,3),
  geom public.geometry(LineStringM, 4326),
  cenario text not null default 'EXISTENTE',
  vig_ini date not null default current_date,
  vig_fim date,
  criado_em timestamptz not null default now(),
  atualizado_em timestamptz not null default now(),
  constraint eixo_codigo_uk unique (projeto_id, codigo),
  constraint eixo_codigo_check check (length(btrim(codigo)) > 0),
  constraint eixo_rodovia_check check (length(btrim(rodovia)) > 0),
  constraint eixo_uf_check check (uf ~ '^[A-Z]{2}$'),
  constraint eixo_tipo_check check (tipo in ('PS', 'PC', 'PD', 'MD', 'ME', 'RA', 'RT', 'AC')),
  constraint eixo_sentido_check check (sentido is null or sentido in ('crescente', 'decrescente')),
  constraint eixo_lado_check check (lado is null or lado in ('D', 'E')),
  constraint eixo_cenario_check check (cenario in ('EXISTENTE', 'PLANEJADO', 'EXECUTADO')),
  constraint eixo_vigencia_check check (vig_fim is null or vig_fim >= vig_ini),
  constraint eixo_sentido_pista_dupla check (tipo not in ('PC', 'PD') or sentido is not null),
  constraint eixo_pai_obrigatorio check (tipo not in ('MD', 'ME', 'RA', 'AC') or eixo_pai_id is not null),
  constraint eixo_dispositivo_ramo check (tipo <> 'RA' or dispositivo_id is not null)
);

create table if not exists public.dispositivo (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenant(id) on delete cascade,
  projeto_id uuid not null references public.projeto(id) on delete cascade,
  codigo text not null,
  tipo text not null,
  eixo_ref_id uuid references public.eixo(id) on delete set null,
  km_ref numeric(10,3),
  criado_em timestamptz not null default now(),
  atualizado_em timestamptz not null default now(),
  constraint dispositivo_codigo_uk unique (projeto_id, codigo),
  constraint dispositivo_codigo_check check (length(btrim(codigo)) > 0),
  constraint dispositivo_tipo_check check (tipo in ('intersecao', 'trevo', 'retorno'))
);

do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'eixo_dispositivo_fk') then
    alter table public.eixo
      add constraint eixo_dispositivo_fk foreign key (dispositivo_id) references public.dispositivo(id) on delete restrict;
  end if;
end $$;

create table if not exists public.eixo_snv (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenant(id) on delete cascade,
  projeto_id uuid not null references public.projeto(id) on delete cascade,
  eixo_id uuid not null references public.eixo(id) on delete cascade,
  ordem integer not null,
  versao_snv text not null default '202607A',
  trecho_snv text not null,
  km_snv_ini numeric(10,3) not null,
  km_snv_fim numeric(10,3) not null,
  km_conc_ini numeric(10,3) not null,
  km_conc_fim numeric(10,3) not null,
  geom public.geometry(LineStringM, 4326) not null,
  criado_em timestamptz not null default now(),
  atualizado_em timestamptz not null default now(),
  constraint eixo_snv_ordem_uk unique (eixo_id, ordem),
  constraint eixo_snv_versao_check check (versao_snv in ('202607A')),
  constraint eixo_snv_trecho_check check (length(btrim(trecho_snv)) > 0),
  constraint eixo_snv_sem_sobreposicao exclude using gist (
    eixo_id with =,
    trecho_snv with =,
    numrange(least(km_snv_ini, km_snv_fim), greatest(km_snv_ini, km_snv_fim), '[)') with &&
  )
);

create index if not exists ix_eixo_projeto on public.eixo (projeto_id);
create index if not exists ix_eixo_geom on public.eixo using gist (geom);
create index if not exists ix_dispositivo_projeto on public.dispositivo (projeto_id);
create index if not exists ix_eixo_snv_eixo on public.eixo_snv (eixo_id);
create index if not exists ix_eixo_snv_projeto on public.eixo_snv (projeto_id);
create index if not exists ix_eixo_snv_geom on public.eixo_snv using gist (geom);

drop trigger if exists trg_eixo_touch on public.eixo;
create trigger trg_eixo_touch before update on public.eixo for each row execute function public.touch_updated_at();
drop trigger if exists trg_dispositivo_touch on public.dispositivo;
create trigger trg_dispositivo_touch before update on public.dispositivo for each row execute function public.touch_updated_at();
drop trigger if exists trg_eixo_snv_touch on public.eixo_snv;
create trigger trg_eixo_snv_touch before update on public.eixo_snv for each row execute function public.touch_updated_at();

-- ---------------------------------------------------------------------------
-- Acesso: leitura por cliente e concessão; escrita do administrador do cliente (padrão de malha_marco);
-- `eixo_snv` é derivada e só a função de geração grava.
-- ---------------------------------------------------------------------------

alter table public.eixo enable row level security;
alter table public.dispositivo enable row level security;
alter table public.eixo_snv enable row level security;

revoke all on public.eixo, public.dispositivo, public.eixo_snv from anon;
revoke insert, update, delete on public.eixo_snv from authenticated;
grant select, insert, update, delete on public.eixo, public.dispositivo to authenticated;
grant select on public.eixo_snv to authenticated;

drop policy if exists eixo_select on public.eixo;
create policy eixo_select on public.eixo for select
  using (tenant_id = (select public.current_tenant_id()) and projeto_id in (select public.user_project_ids()));
drop policy if exists eixo_insert on public.eixo;
create policy eixo_insert on public.eixo for insert
  with check (tenant_id = (select public.current_tenant_id()) and projeto_id in (select public.user_project_ids()) and (select public.is_tenant_admin()));
drop policy if exists eixo_update on public.eixo;
create policy eixo_update on public.eixo for update
  using (tenant_id = (select public.current_tenant_id()) and projeto_id in (select public.user_project_ids()) and (select public.is_tenant_admin()))
  with check (tenant_id = (select public.current_tenant_id()) and projeto_id in (select public.user_project_ids()) and (select public.is_tenant_admin()));
drop policy if exists eixo_delete on public.eixo;
create policy eixo_delete on public.eixo for delete
  using (tenant_id = (select public.current_tenant_id()) and projeto_id in (select public.user_project_ids()) and (select public.is_tenant_admin()));

drop policy if exists dispositivo_select on public.dispositivo;
create policy dispositivo_select on public.dispositivo for select
  using (tenant_id = (select public.current_tenant_id()) and projeto_id in (select public.user_project_ids()));
drop policy if exists dispositivo_insert on public.dispositivo;
create policy dispositivo_insert on public.dispositivo for insert
  with check (tenant_id = (select public.current_tenant_id()) and projeto_id in (select public.user_project_ids()) and (select public.is_tenant_admin()));
drop policy if exists dispositivo_update on public.dispositivo;
create policy dispositivo_update on public.dispositivo for update
  using (tenant_id = (select public.current_tenant_id()) and projeto_id in (select public.user_project_ids()) and (select public.is_tenant_admin()))
  with check (tenant_id = (select public.current_tenant_id()) and projeto_id in (select public.user_project_ids()) and (select public.is_tenant_admin()));
drop policy if exists dispositivo_delete on public.dispositivo;
create policy dispositivo_delete on public.dispositivo for delete
  using (tenant_id = (select public.current_tenant_id()) and projeto_id in (select public.user_project_ids()) and (select public.is_tenant_admin()));

drop policy if exists eixo_snv_select on public.eixo_snv;
create policy eixo_snv_select on public.eixo_snv for select
  using (tenant_id = (select public.current_tenant_id()) and projeto_id in (select public.user_project_ids()));

drop policy if exists leitor_sem_escrita_ins on public.eixo;
create policy leitor_sem_escrita_ins on public.eixo as restrictive for insert to authenticated
  with check (projeto_id in (select public.pode_escrever_projeto_ids()));
drop policy if exists leitor_sem_escrita_upd on public.eixo;
create policy leitor_sem_escrita_upd on public.eixo as restrictive for update to authenticated
  using (projeto_id in (select public.pode_escrever_projeto_ids()))
  with check (projeto_id in (select public.pode_escrever_projeto_ids()));
drop policy if exists leitor_sem_escrita_del on public.eixo;
create policy leitor_sem_escrita_del on public.eixo as restrictive for delete to authenticated
  using (projeto_id in (select public.pode_escrever_projeto_ids()));

drop policy if exists leitor_sem_escrita_ins on public.dispositivo;
create policy leitor_sem_escrita_ins on public.dispositivo as restrictive for insert to authenticated
  with check (projeto_id in (select public.pode_escrever_projeto_ids()));
drop policy if exists leitor_sem_escrita_upd on public.dispositivo;
create policy leitor_sem_escrita_upd on public.dispositivo as restrictive for update to authenticated
  using (projeto_id in (select public.pode_escrever_projeto_ids()))
  with check (projeto_id in (select public.pode_escrever_projeto_ids()));
drop policy if exists leitor_sem_escrita_del on public.dispositivo;
create policy leitor_sem_escrita_del on public.dispositivo as restrictive for delete to authenticated
  using (projeto_id in (select public.pode_escrever_projeto_ids()));

drop policy if exists leitor_sem_escrita_ins on public.eixo_snv;
create policy leitor_sem_escrita_ins on public.eixo_snv as restrictive for insert to authenticated with check (false);
drop policy if exists leitor_sem_escrita_upd on public.eixo_snv;
create policy leitor_sem_escrita_upd on public.eixo_snv as restrictive for update to authenticated using (false) with check (false);
drop policy if exists leitor_sem_escrita_del on public.eixo_snv;
create policy leitor_sem_escrita_del on public.eixo_snv as restrictive for delete to authenticated using (false);

-- ---------------------------------------------------------------------------
-- Conversão entre o km da concessão e o km SNV
-- (mesmas regras de app/lib/domain/cadastro/km.ts: interpolação linear entre dois marcos vizinhos do
-- mesmo trecho SNV; fora do alcance, nenhuma linha)
-- ---------------------------------------------------------------------------

create or replace function public.cadastro_km_snv(p_projeto uuid, p_rodovia text, p_km_conc numeric)
returns table (trecho_snv text, km_snv numeric)
language sql stable security invoker
set search_path to 'public'
as $$
  with marcos as (
    select m.km,
           case when jsonb_typeof(m.atributos -> 'km_snv') = 'number' then (m.atributos ->> 'km_snv')::numeric end as snv,
           nullif(btrim(m.atributos ->> 'trecho_snv'), '') as trecho
      from public.malha_marco m
     where m.projeto_id = p_projeto and m.rodovia = p_rodovia),
  a as (select * from marcos where km <= p_km_conc order by km desc limit 1),
  b as (select * from marcos where km >= p_km_conc order by km limit 1)
  select a.trecho,
         case when a.km = p_km_conc then round(a.snv, 3)
              else round(a.snv + (p_km_conc - a.km) / (b.km - a.km) * (b.snv - a.snv), 3) end
    from a, b
   where a.snv is not null and a.trecho is not null
     and (a.km = p_km_conc or (b.snv is not null and b.trecho = a.trecho))
$$;

create or replace function public.cadastro_km_conc(p_projeto uuid, p_trecho_snv text, p_km_snv numeric)
returns numeric
language sql stable security invoker
set search_path to 'public'
as $$
  with base as (
    select m.rodovia, m.km,
           case when jsonb_typeof(m.atributos -> 'km_snv') = 'number' then (m.atributos ->> 'km_snv')::numeric end as snv,
           nullif(btrim(m.atributos ->> 'trecho_snv'), '') as trecho
      from public.malha_marco m
     where m.projeto_id = p_projeto),
  marcos as (
    select b.*,
           lead(b.km) over w as km_b, lead(b.snv) over w as snv_b, lead(b.trecho) over w as trecho_b
      from base b
    window w as (partition by b.rodovia order by b.km)),
  cand as (
    select km as k from marcos where trecho = p_trecho_snv and snv = p_km_snv
    union all
    select km + (p_km_snv - snv) / (snv_b - snv) * (km_b - km)
      from marcos
     where trecho = p_trecho_snv and trecho_b = p_trecho_snv
       and snv is not null and snv_b is not null and snv <> snv_b
       and p_km_snv between least(snv, snv_b) and greatest(snv, snv_b))
  select round(min(k), 3) from cand
$$;

-- ---------------------------------------------------------------------------
-- Geração do eixo principal de cada rodovia e UF (só o administrador do cliente; idempotente)
-- ---------------------------------------------------------------------------

create or replace function public.cadastro_gerar_eixos_principais(p_projeto uuid)
returns table (criados integer, atualizados integer)
language plpgsql security definer
set search_path to 'public', 'extensions'
as $$
declare
  v_tenant uuid;
  v_criados integer := 0;
  v_atualizados integer := 0;
  v_eixo record;
  v_id uuid;
  v_novo boolean;
  v_codigo text;
begin
  if not (select public.is_tenant_admin()) then
    raise exception 'Sem permissão para gerar os eixos.' using errcode = '42501';
  end if;
  select p.tenant_id into v_tenant
    from public.projeto p
   where p.id = p_projeto and p.tenant_id = (select public.current_tenant_id());
  if v_tenant is null then
    raise exception 'Concessão fora do seu cliente.' using errcode = '42501';
  end if;

  if exists (
    select 1
      from (select distinct m.rodovia, m.uf,
                   regexp_replace(upper(m.rodovia), '[^A-Z0-9]', '', 'g') || m.uf || '-PS' as cod
              from public.malha_marco m where m.projeto_id = p_projeto) x
     group by x.cod having count(*) > 1
  ) then
    raise exception 'Dois trechos da malha geram o mesmo código de eixo.' using errcode = '23505';
  end if;

  for v_eixo in
    select m.rodovia, m.uf,
           ST_SetSRID(ST_MakeLine(ST_MakePointM(ST_X(m.geom), ST_Y(m.geom), m.km::float8) order by m.km), 4326) as geom
      from public.malha_marco m
     where m.projeto_id = p_projeto
     group by m.rodovia, m.uf
    having count(*) >= 2
     order by m.rodovia, m.uf
  loop
    v_codigo := regexp_replace(upper(v_eixo.rodovia), '[^A-Z0-9]', '', 'g') || v_eixo.uf || '-PS';

    insert into public.eixo (tenant_id, projeto_id, codigo, rodovia, uf, tipo, cenario, vig_ini, geom)
    values (v_tenant, p_projeto, v_codigo, v_eixo.rodovia, v_eixo.uf, 'PS', 'EXISTENTE', current_date, v_eixo.geom)
    on conflict (projeto_id, codigo) do update set geom = excluded.geom
    returning id, (xmax = 0) into v_id, v_novo;

    if v_novo then v_criados := v_criados + 1; else v_atualizados := v_atualizados + 1; end if;

    delete from public.eixo_snv where eixo_id = v_id;

    insert into public.eixo_snv (tenant_id, projeto_id, eixo_id, ordem, trecho_snv,
                                 km_snv_ini, km_snv_fim, km_conc_ini, km_conc_fim, geom)
    with marcos as (
      select m.km, m.geom as pt,
             case when jsonb_typeof(m.atributos -> 'km_snv') = 'number' then (m.atributos ->> 'km_snv')::numeric end as snv,
             nullif(btrim(m.atributos ->> 'trecho_snv'), '') as trecho
        from public.malha_marco m
       where m.projeto_id = p_projeto and m.rodovia = v_eixo.rodovia and m.uf = v_eixo.uf),
    marcados as (
      select x.*, (x.snv is not null and x.trecho is not null) as ok,
             lag(x.trecho) over w as trecho_ant,
             coalesce(lag(x.snv is not null and x.trecho is not null) over w, false) as ok_ant
        from marcos x
      window w as (order by x.km)),
    grupos as (
      select y.*,
             sum(case when y.ok and y.ok_ant and y.trecho = y.trecho_ant then 0 else 1 end) over (order by y.km) as grp
        from marcados y)
    select v_tenant, p_projeto, v_id,
           (row_number() over (order by min(g.km)))::integer,
           min(g.trecho),
           (array_agg(g.snv order by g.km))[1],
           (array_agg(g.snv order by g.km desc))[1],
           min(g.km), max(g.km),
           ST_SetSRID(ST_MakeLine(ST_MakePointM(ST_X(g.pt), ST_Y(g.pt), g.snv::float8) order by g.km), 4326)
      from grupos g
     where g.ok
     group by g.grp
    having count(*) >= 2;
  end loop;

  return query select v_criados, v_atualizados;
end;
$$;

revoke all on function public.cadastro_km_snv(uuid, text, numeric) from public;
revoke all on function public.cadastro_km_conc(uuid, text, numeric) from public;
revoke all on function public.cadastro_gerar_eixos_principais(uuid) from public;
grant execute on function public.cadastro_km_snv(uuid, text, numeric) to authenticated;
grant execute on function public.cadastro_km_conc(uuid, text, numeric) to authenticated;
grant execute on function public.cadastro_gerar_eixos_principais(uuid) to authenticated;
