-- Cadastro rodoviário, greide: PIVs do perfil de projeto ou as built (`eixo_greide_piv`), perfil levantado a partir das
-- cotas dos marcos da malha (`eixo_perfil`), carga do perfil do eixo principal, marcação de perfil desatualizado quando
-- a cota da malha muda e cota, rampa e curva por célula.
--
-- Medida: o km de `eixo_greide_piv.km_piv` e de `eixo_perfil.km` é o km SNV (cadastro federal). Ele recomeça a cada trecho
-- SNV, por isso os dois levam `trecho_snv` junto e a chave de cada ponto é (eixo, trecho SNV, km SNV). A conversão com o km da
-- concessão é de `cadastro_km_conc` / `cadastro_km_snv` (0203); esta migration não repete a regra, só chama a função.
-- Rampa em %, com sinal no sentido crescente do km.
-- Dois pontos vizinhos do perfil a mais de 0.2 km (200 m) um do outro não são ligados: a cota entre eles não é interpolada
-- e a célula que toca o intervalo fica sem rampa média e sem rampa máxima (mesmo limite das cotas da malha).
-- A regra de cálculo (K, início e fim da curva, tipo, rampas da célula) está AQUI; o espelho em TypeScript é
-- `app/lib/domain/cadastro/greide.ts`, e os mesmos casos rodam nos dois lados (suíte de acesso e
-- `app/lib/__tests__/cadastro_paridade_sql.test.ts`).

-- ---------------------------------------------------------------------------
-- Tabelas
-- ---------------------------------------------------------------------------

create table if not exists public.eixo_greide_piv (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenant(id) on delete cascade,
  projeto_id uuid not null references public.projeto(id) on delete cascade,
  eixo_id uuid not null references public.eixo(id) on delete cascade,
  trecho_snv text not null,
  km_piv numeric(10,3) not null,
  cota_piv numeric(8,3) not null,
  rampa_entrada_pct numeric(7,4),
  rampa_saida_pct numeric(7,4),
  comp_curva_m numeric(8,3) not null default 0,
  km_pcv numeric(10,3),
  km_ptv numeric(10,3),
  tipo_curva text,
  valor_k numeric(12,3),
  cenario text not null default 'EXISTENTE',
  vig_ini date not null default current_date,
  vig_fim date,
  criado_em timestamptz not null default now(),
  atualizado_em timestamptz not null default now(),
  constraint eixo_greide_piv_uk unique (eixo_id, trecho_snv, km_piv, cenario, vig_ini),
  constraint eixo_greide_piv_trecho_check check (length(btrim(trecho_snv)) > 0),
  constraint eixo_greide_piv_tipo_curva_check check (tipo_curva is null or tipo_curva in ('concava', 'convexa')),
  constraint eixo_greide_piv_cenario_check check (cenario in ('EXISTENTE', 'PLANEJADO', 'EXECUTADO')),
  constraint eixo_greide_piv_comp_check check (comp_curva_m >= 0),
  constraint eixo_greide_piv_curva_rampas check (comp_curva_m = 0 or (rampa_entrada_pct is not null and rampa_saida_pct is not null)),
  constraint eixo_greide_piv_vigencia_check check (vig_fim is null or vig_fim >= vig_ini)
);

create table if not exists public.eixo_perfil (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenant(id) on delete cascade,
  projeto_id uuid not null references public.projeto(id) on delete cascade,
  eixo_id uuid not null references public.eixo(id) on delete cascade,
  trecho_snv text not null,
  km numeric(10,3) not null,
  cota_m numeric(8,3) not null,
  fonte text not null,
  fonte_ref text,
  precisao_m numeric(6,3),
  dt_levantamento date,
  datum_vertical text,
  desatualizado boolean not null default false,
  criado_em timestamptz not null default now(),
  atualizado_em timestamptz not null default now(),
  constraint eixo_perfil_uk unique (eixo_id, fonte, trecho_snv, km),
  constraint eixo_perfil_trecho_check check (length(btrim(trecho_snv)) > 0),
  constraint eixo_perfil_fonte_check check (fonte in ('malha_cota', 'lidar', 'gnss', 'topografia', 'bim'))
);

create index if not exists ix_eixo_greide_piv_projeto on public.eixo_greide_piv (projeto_id);
create index if not exists ix_eixo_perfil_projeto on public.eixo_perfil (projeto_id);
create index if not exists ix_eixo_perfil_malha_em_dia on public.eixo_perfil (projeto_id)
  where fonte = 'malha_cota' and not desatualizado;

drop trigger if exists trg_eixo_greide_piv_touch on public.eixo_greide_piv;
create trigger trg_eixo_greide_piv_touch before update on public.eixo_greide_piv for each row execute function public.touch_updated_at();
drop trigger if exists trg_eixo_perfil_touch on public.eixo_perfil;
create trigger trg_eixo_perfil_touch before update on public.eixo_perfil for each row execute function public.touch_updated_at();

-- ---------------------------------------------------------------------------
-- Derivados do PIV (nunca digitados): início e fim da curva, tipo e K.
-- K = comprimento / |saída − entrada|, sempre positivo; saída menor que entrada = convexa, maior = côncava.
-- Sem curva (comprimento zero, rampa faltando ou rampas iguais) os quatro ficam nulos.
-- O gatilho também confere que o eixo é do mesmo cliente e da mesma concessão do PIV (a chave estrangeira não olha a RLS)
-- e que o trecho SNV do PIV é um dos trechos do eixo (`eixo_snv`); o km do PIV pode cair fora da malha existente (projeto).
-- ---------------------------------------------------------------------------

create or replace function public.fn_eixo_greide_piv_derivar()
returns trigger
language plpgsql security invoker
set search_path to 'public'
as $$
declare
  v_eixo record;
  v_a numeric;
begin
  select e.tenant_id, e.projeto_id into v_eixo from public.eixo e where e.id = new.eixo_id;
  if not found or v_eixo.tenant_id <> new.tenant_id or v_eixo.projeto_id <> new.projeto_id then
    raise exception 'O eixo do PIV é de outro cliente ou de outra concessão.' using errcode = '23514';
  end if;
  if not exists (select 1 from public.eixo_snv s where s.eixo_id = new.eixo_id and s.trecho_snv = new.trecho_snv) then
    raise exception 'O trecho SNV do PIV não existe no eixo.' using errcode = '23514';
  end if;

  v_a := new.rampa_saida_pct - new.rampa_entrada_pct;
  if new.comp_curva_m > 0 and v_a is not null and v_a <> 0 then
    new.valor_k := round(new.comp_curva_m / abs(v_a), 3);
    new.km_pcv := round(new.km_piv - new.comp_curva_m / 2000, 3);
    new.km_ptv := round(new.km_piv + new.comp_curva_m / 2000, 3);
    new.tipo_curva := case when v_a < 0 then 'convexa' else 'concava' end;
  else
    new.valor_k := null;
    new.km_pcv := null;
    new.km_ptv := null;
    new.tipo_curva := null;
  end if;
  return new;
end;
$$;

drop trigger if exists trg_eixo_greide_piv_derivar on public.eixo_greide_piv;
create trigger trg_eixo_greide_piv_derivar before insert or update on public.eixo_greide_piv
  for each row execute function public.fn_eixo_greide_piv_derivar();

-- ---------------------------------------------------------------------------
-- Cota da malha mudou: o perfil carregado dela fica desatualizado (a tabela derivada só a função grava).
-- Marca só os pontos da fonte `malha_cota` dos eixos da MESMA RODOVIA do marco alterado na concessão, em qualquer UF (nos
-- dois marcos, se a cota mudou de marco); outra rodovia não é marcada. Recarregar o perfil limpa a marca. Se o marco já não
-- existe (exclusão em cascata), marca a concessão toda.
-- ---------------------------------------------------------------------------

create or replace function public.fn_malha_cota_marca_perfil()
returns trigger
language plpgsql security definer
set search_path to 'public'
as $$
declare
  v_projeto uuid := case when tg_op = 'DELETE' then old.projeto_id else new.projeto_id end;
  v_marcos uuid[] := array[case when tg_op <> 'INSERT' then old.malha_marco_id end,
                           case when tg_op <> 'DELETE' then new.malha_marco_id end];
begin
  update public.eixo_perfil p
     set desatualizado = true
   where p.projeto_id = v_projeto
     and p.fonte = 'malha_cota'
     and not p.desatualizado
     and (not exists (select 1 from public.malha_marco m where m.id = any (v_marcos))
          or exists (select 1
                       from public.eixo e
                       join public.malha_marco m on m.id = any (v_marcos)
                      where e.id = p.eixo_id and e.rodovia = m.rodovia));
  return null;
end;
$$;

drop trigger if exists trg_malha_cota_marca_perfil on public.malha_cota;
create trigger trg_malha_cota_marca_perfil after insert or update or delete on public.malha_cota
  for each row execute function public.fn_malha_cota_marca_perfil();

-- ---------------------------------------------------------------------------
-- Posição do marco mudou: a correção de km, km SNV, trecho SNV ou rodovia também deixa o perfil desatualizado, porque o
-- ponto do perfil nasce dessas medidas (`cadastro_km_snv` lê `malha_marco.km`, `atributos.km_snv` e `atributos.trecho_snv`).
-- Marca a rodovia inteira do marco (a antiga e a nova, se a rodovia mudou), em qualquer UF. Só essas quatro medidas contam:
-- o gatilho nem dispara para outro campo do marco nem para outra chave de `atributos`.
-- ---------------------------------------------------------------------------

create or replace function public.fn_malha_marco_marca_perfil()
returns trigger
language plpgsql security definer
set search_path to 'public'
as $$
begin
  update public.eixo_perfil p
     set desatualizado = true
    from public.eixo e
   where e.id = p.eixo_id
     and p.projeto_id = new.projeto_id
     and p.fonte = 'malha_cota'
     and not p.desatualizado
     and e.rodovia in (old.rodovia, new.rodovia);
  return null;
end;
$$;

drop trigger if exists trg_malha_marco_marca_perfil on public.malha_marco;
create trigger trg_malha_marco_marca_perfil after update on public.malha_marco
  for each row
  when (old.km is distinct from new.km
        or old.rodovia is distinct from new.rodovia
        or old.atributos -> 'km_snv' is distinct from new.atributos -> 'km_snv'
        or old.atributos -> 'trecho_snv' is distinct from new.atributos -> 'trecho_snv')
  execute function public.fn_malha_marco_marca_perfil();

-- ---------------------------------------------------------------------------
-- Acesso: leitura por cliente e concessão; os PIVs são escritos pelo administrador do cliente (padrão de `eixo`);
-- `eixo_perfil` é derivada e só a função de carga grava.
-- ---------------------------------------------------------------------------

alter table public.eixo_greide_piv enable row level security;
alter table public.eixo_perfil enable row level security;

revoke all on public.eixo_greide_piv, public.eixo_perfil from anon;
revoke insert, update, delete on public.eixo_perfil from authenticated;
grant select, insert, update, delete on public.eixo_greide_piv to authenticated;
grant select on public.eixo_perfil to authenticated;

drop policy if exists eixo_greide_piv_select on public.eixo_greide_piv;
create policy eixo_greide_piv_select on public.eixo_greide_piv for select
  using (tenant_id = (select public.current_tenant_id()) and projeto_id in (select public.user_project_ids()));
drop policy if exists eixo_greide_piv_insert on public.eixo_greide_piv;
create policy eixo_greide_piv_insert on public.eixo_greide_piv for insert
  with check (tenant_id = (select public.current_tenant_id()) and projeto_id in (select public.user_project_ids()) and (select public.is_tenant_admin()));
drop policy if exists eixo_greide_piv_update on public.eixo_greide_piv;
create policy eixo_greide_piv_update on public.eixo_greide_piv for update
  using (tenant_id = (select public.current_tenant_id()) and projeto_id in (select public.user_project_ids()) and (select public.is_tenant_admin()))
  with check (tenant_id = (select public.current_tenant_id()) and projeto_id in (select public.user_project_ids()) and (select public.is_tenant_admin()));
drop policy if exists eixo_greide_piv_delete on public.eixo_greide_piv;
create policy eixo_greide_piv_delete on public.eixo_greide_piv for delete
  using (tenant_id = (select public.current_tenant_id()) and projeto_id in (select public.user_project_ids()) and (select public.is_tenant_admin()));

drop policy if exists eixo_perfil_select on public.eixo_perfil;
create policy eixo_perfil_select on public.eixo_perfil for select
  using (tenant_id = (select public.current_tenant_id()) and projeto_id in (select public.user_project_ids()));

drop policy if exists leitor_sem_escrita_ins on public.eixo_greide_piv;
create policy leitor_sem_escrita_ins on public.eixo_greide_piv as restrictive for insert to authenticated
  with check (projeto_id in (select public.pode_escrever_projeto_ids()));
drop policy if exists leitor_sem_escrita_upd on public.eixo_greide_piv;
create policy leitor_sem_escrita_upd on public.eixo_greide_piv as restrictive for update to authenticated
  using (projeto_id in (select public.pode_escrever_projeto_ids()))
  with check (projeto_id in (select public.pode_escrever_projeto_ids()));
drop policy if exists leitor_sem_escrita_del on public.eixo_greide_piv;
create policy leitor_sem_escrita_del on public.eixo_greide_piv as restrictive for delete to authenticated
  using (projeto_id in (select public.pode_escrever_projeto_ids()));

drop policy if exists leitor_sem_escrita_ins on public.eixo_perfil;
create policy leitor_sem_escrita_ins on public.eixo_perfil as restrictive for insert to authenticated with check (false);
drop policy if exists leitor_sem_escrita_upd on public.eixo_perfil;
create policy leitor_sem_escrita_upd on public.eixo_perfil as restrictive for update to authenticated using (false) with check (false);
drop policy if exists leitor_sem_escrita_del on public.eixo_perfil;
create policy leitor_sem_escrita_del on public.eixo_perfil as restrictive for delete to authenticated using (false);

-- ---------------------------------------------------------------------------
-- Carga do perfil do eixo principal a partir de `malha_cota` (só o administrador do cliente; idempotente)
-- Um ponto por marco da rodovia e UF do eixo, com a cota da topografia de projeto quando existe, senão a única que houver.
-- O trecho e o km SNV do ponto vêm de `cadastro_km_snv` (0203). Marco sem cota, ou sem km SNV e trecho, fica fora.
-- Refaz só os pontos da fonte `malha_cota`; devolve quantos pontos gravou.
-- ---------------------------------------------------------------------------

create or replace function public.cadastro_carregar_perfil(p_eixo uuid)
returns integer
language plpgsql security definer
set search_path to 'public', 'extensions'
as $$
declare
  v_eixo record;
  v_n integer;
begin
  if not (select public.is_tenant_admin()) then
    raise exception 'Sem permissão para carregar o perfil.' using errcode = '42501';
  end if;
  select e.id, e.tenant_id, e.projeto_id, e.rodovia, e.uf, e.tipo into v_eixo
    from public.eixo e
   where e.id = p_eixo
     and e.tenant_id = (select public.current_tenant_id())
     and e.projeto_id in (select public.user_project_ids());
  if not found then
    raise exception 'Eixo fora do seu cliente ou da sua concessão.' using errcode = '42501';
  end if;
  if v_eixo.tipo not in ('PS', 'PC', 'PD') then
    raise exception 'Só o eixo principal tem perfil.' using errcode = '23514';
  end if;

  delete from public.eixo_perfil where eixo_id = v_eixo.id and fonte = 'malha_cota';

  insert into public.eixo_perfil (tenant_id, projeto_id, eixo_id, trecho_snv, km, cota_m, fonte, fonte_ref)
  select v_eixo.tenant_id, v_eixo.projeto_id, v_eixo.id, s.trecho_snv, s.km_snv, x.cota_m, 'malha_cota', x.fonte
    from (select distinct on (m.id) m.km, c.cota_m, c.fonte
            from public.malha_marco m
            join public.malha_cota c on c.malha_marco_id = m.id
           where m.projeto_id = v_eixo.projeto_id and m.rodovia = v_eixo.rodovia and m.uf = v_eixo.uf
           order by m.id, (c.fonte = 'topografia_projeto') desc) x
   cross join lateral public.cadastro_km_snv(v_eixo.projeto_id, v_eixo.rodovia, x.km) s;
  get diagnostics v_n = row_count;
  return v_n;
end;
$$;

-- ---------------------------------------------------------------------------
-- Cota, rampa e curva de uma célula do eixo, em km SNV dentro de um trecho SNV. Lê o perfil de uma fonte e os PIVs vigentes
-- do cenário do eixo, só do trecho pedido.
-- Rampa média = (cota_fim − cota_ini) / comp_real_m × 100; `p_comp_m` é o comprimento medido no eixo (sem ele, a diferença dos km).
-- Rampa máxima = a de maior valor absoluto entre os trechos do perfil que a célula toca, com o sinal dela.
-- Célula que sai do alcance do perfil fica sem rampa. Dois pontos vizinhos do perfil a mais de 0.2 km um do outro: sem
-- cota interpolada entre eles (num ponto a cota existe) e, se a célula toca o intervalo, sem rampa média e sem rampa máxima.
-- Curva = 'nao', 'concava' ou 'convexa' (a de maior sobreposição).
-- Sem linha se o eixo não existe ou não é do cliente de quem chama (a RLS decide).
-- ---------------------------------------------------------------------------

create or replace function public.cadastro_greide_celula(
  p_eixo uuid, p_trecho_snv text, p_km_ini numeric, p_km_fim numeric, p_comp_m numeric default null, p_fonte text default 'malha_cota')
returns table (cota_ini numeric, cota_fim numeric, rampa_media_pct numeric, rampa_max_pct numeric, curva text)
language sql stable security invoker
set search_path to 'public'
as $$
  with pts as (
    select km, cota_m from public.eixo_perfil where eixo_id = p_eixo and fonte = p_fonte and trecho_snv = p_trecho_snv),
  alvos as (select p_km_ini as km, 1 as ord union all select p_km_fim, 2),
  cotas as (
    select t.ord,
           (select case when a.km = t.km then a.cota_m
                        when b.km - a.km <= 0.2
                          then round(a.cota_m + (b.cota_m - a.cota_m) * (t.km - a.km) / (b.km - a.km), 3) end
              from (select km, cota_m from pts where km <= t.km order by km desc limit 1) a,
                   (select km, cota_m from pts where km >= t.km order by km limit 1) b) as cota
      from alvos t),
  c as (select max(cota) filter (where ord = 1) as ci, max(cota) filter (where ord = 2) as cf from cotas),
  seg as (
    select km as k1, cota_m as c1, lead(km) over (order by km) as k2, lead(cota_m) over (order by km) as c2 from pts),
  tocados as (select * from seg s where s.k2 is not null and s.k1 < p_km_fim and s.k2 > p_km_ini),
  lacuna as (select exists (select 1 from tocados s where s.k2 - s.k1 > 0.2) as tem),
  maxr as (
    select round((s.c2 - s.c1) / ((s.k2 - s.k1) * 1000) * 100, 3) as r
      from tocados s
     order by abs(round((s.c2 - s.c1) / ((s.k2 - s.k1) * 1000) * 100, 3)) desc, s.k1
     limit 1),
  curv as (
    select g.tipo_curva as tipo
      from public.eixo_greide_piv g
      join public.eixo e on e.id = g.eixo_id
     where g.eixo_id = p_eixo and g.trecho_snv = p_trecho_snv and g.cenario = e.cenario
       and g.vig_ini <= current_date and (g.vig_fim is null or g.vig_fim >= current_date)
       and g.tipo_curva is not null and g.km_pcv < p_km_fim and g.km_ptv > p_km_ini
     order by least(g.km_ptv, p_km_fim) - greatest(g.km_pcv, p_km_ini) desc, g.km_piv
     limit 1)
  select c.ci, c.cf,
         case when c.ci is not null and c.cf is not null and not (select tem from lacuna)
                   and coalesce(p_comp_m, (p_km_fim - p_km_ini) * 1000) > 0
              then round((c.cf - c.ci) / coalesce(p_comp_m, (p_km_fim - p_km_ini) * 1000) * 100, 3) end,
         case when c.ci is not null and c.cf is not null and not (select tem from lacuna) then (select r from maxr) end,
         coalesce((select tipo from curv), 'nao')
    from c
   where exists (select 1 from public.eixo e where e.id = p_eixo)
$$;

revoke all on function public.fn_eixo_greide_piv_derivar() from public, anon, authenticated;
revoke all on function public.fn_malha_cota_marca_perfil() from public, anon, authenticated;
revoke all on function public.fn_malha_marco_marca_perfil() from public, anon, authenticated;
revoke all on function public.cadastro_carregar_perfil(uuid) from public;
revoke all on function public.cadastro_greide_celula(uuid, text, numeric, numeric, numeric, text) from public;
grant execute on function public.cadastro_carregar_perfil(uuid) to authenticated;
grant execute on function public.cadastro_greide_celula(uuid, text, numeric, numeric, numeric, text) to authenticated;
