-- Virada do eixo: troca o eixo e os marcos em uso pelos propostos (0210), converte o km dos registros que apontam para a rodovia e guarda o
-- km anterior (colunas da 0211), o histórico do eixo e dos marcos e a lista do que precisa de revisão. Quem chama é o administrador do cliente,
-- uma vez por concessão; antes de gravar, o ensaio (`p_gravar` falso) faz todo o trabalho e desfaz, e devolve o mesmo resumo.
-- Nada daqui é chamado por tela ou gatilho: a função só roda quando o administrador a chama.
-- A migration em si só cria tabelas e funções (e troca `cadastro_gerar_eixos_principais`, com o mesmo contrato); nada é apagado ao aplicá-la.
-- Desfazer: `drop function eixo_virada_vigente, eixo_virar, eixo_virada_executar, cadastro_gerar_snv_eixo; drop table eixo_virada_revisao, eixo_virada;`
-- e recriar `cadastro_gerar_eixos_principais` como na 0203, `fn_perfil_recarregar` como na 0206 e `fn_malha_marco_recalcular_topografia` como na 0207. Depois de uma virada gravada, os marcos e eixos antigos ficam em `eixo_historico`,
-- `malha_marco_historico` e `eixo` (encerrado), e o km antigo dos registros nas colunas `*_anterior`.

-- ---------------------------------------------------------------------------
-- Tabelas: uma linha por virada e a lista de revisão guardada na virada. O aplicativo só lê (padrão de `eixo_historico`): quem grava é a função
-- `eixo_virar`, com `security definer`.
-- ---------------------------------------------------------------------------

create table if not exists public.eixo_virada (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenant(id) on delete cascade,
  projeto_id uuid not null references public.projeto(id) on delete cascade,
  virada_em timestamptz not null default now(),
  virada_por uuid,
  resumo jsonb not null default '{}'::jsonb
);

create table if not exists public.eixo_virada_revisao (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenant(id) on delete cascade,
  projeto_id uuid not null references public.projeto(id) on delete cascade,
  eixo_virada_id uuid not null references public.eixo_virada(id) on delete cascade,
  tipo text not null,
  registro_id uuid not null,
  ponta text,
  rodovia_anterior text,
  km_anterior numeric(10,3),
  rodovia_nova text,
  km_novo numeric(10,3),
  afastamento_m numeric,
  motivo text not null,
  constraint eixo_virada_revisao_ponta_check check (ponta is null or ponta in ('inicio', 'fim'))
);

create index if not exists ix_eixo_virada_projeto on public.eixo_virada (projeto_id, virada_em desc);
create index if not exists ix_eixo_virada_revisao_virada on public.eixo_virada_revisao (eixo_virada_id);
create index if not exists ix_eixo_virada_revisao_projeto on public.eixo_virada_revisao (projeto_id);

alter table public.eixo_virada enable row level security;
alter table public.eixo_virada_revisao enable row level security;

revoke all on public.eixo_virada, public.eixo_virada_revisao from anon;
revoke all on public.eixo_virada, public.eixo_virada_revisao from authenticated;
grant select on public.eixo_virada, public.eixo_virada_revisao to authenticated;

drop policy if exists eixo_virada_select on public.eixo_virada;
create policy eixo_virada_select on public.eixo_virada for select
  using (tenant_id = (select public.current_tenant_id()) and projeto_id in (select public.user_project_ids()));

drop policy if exists eixo_virada_revisao_select on public.eixo_virada_revisao;
create policy eixo_virada_revisao_select on public.eixo_virada_revisao for select
  using (tenant_id = (select public.current_tenant_id()) and projeto_id in (select public.user_project_ids()));

-- Trava de leitor (guarda da suíte: toda tabela com RLS tem as três). Nenhuma policy permissiva de escrita existe.
drop policy if exists leitor_sem_escrita_ins on public.eixo_virada;
create policy leitor_sem_escrita_ins on public.eixo_virada as restrictive for insert to authenticated
  with check (projeto_id in (select public.pode_escrever_projeto_ids()));
drop policy if exists leitor_sem_escrita_upd on public.eixo_virada;
create policy leitor_sem_escrita_upd on public.eixo_virada as restrictive for update to authenticated using (false) with check (false);
drop policy if exists leitor_sem_escrita_del on public.eixo_virada;
create policy leitor_sem_escrita_del on public.eixo_virada as restrictive for delete to authenticated
  using (projeto_id in (select public.pode_escrever_projeto_ids()));

drop policy if exists leitor_sem_escrita_ins on public.eixo_virada_revisao;
create policy leitor_sem_escrita_ins on public.eixo_virada_revisao as restrictive for insert to authenticated
  with check (projeto_id in (select public.pode_escrever_projeto_ids()));
drop policy if exists leitor_sem_escrita_upd on public.eixo_virada_revisao;
create policy leitor_sem_escrita_upd on public.eixo_virada_revisao as restrictive for update to authenticated using (false) with check (false);
drop policy if exists leitor_sem_escrita_del on public.eixo_virada_revisao;
create policy leitor_sem_escrita_del on public.eixo_virada_revisao as restrictive for delete to authenticated
  using (projeto_id in (select public.pode_escrever_projeto_ids()));

-- ---------------------------------------------------------------------------
-- Partes por trecho SNV de um eixo (o trecho da 0203, agora numa função própria que `eixo_virar` também usa) e geração dos eixos principais com o
-- código vindo da UF sem repetir: a rodovia 'XX-000/AA' com UF 'AA' gera 'XX000AA-PS' (antes 'XX000AAAA-PS'). O eixo em uso da rodovia e UF é achado
-- por rodovia e UF (não pelo código), para que um eixo gerado com o código antigo seja atualizado e não duplicado.
-- ---------------------------------------------------------------------------

create or replace function public.cadastro_gerar_snv_eixo(p_eixo uuid)
returns void
language plpgsql security definer
set search_path to 'public', 'extensions'
as $$
declare
  v record;
begin
  select e.id, e.tenant_id, e.projeto_id, e.rodovia, e.uf into v from public.eixo e where e.id = p_eixo;
  if v.id is null then
    return;
  end if;

  delete from public.eixo_snv where eixo_id = v.id;

  insert into public.eixo_snv (tenant_id, projeto_id, eixo_id, ordem, trecho_snv,
                               km_snv_ini, km_snv_fim, km_conc_ini, km_conc_fim, geom)
  with marcos as (
    select m.km, m.geom as pt,
           case when jsonb_typeof(m.atributos -> 'km_snv') = 'number' then (m.atributos ->> 'km_snv')::numeric end as snv,
           nullif(btrim(m.atributos ->> 'trecho_snv'), '') as trecho
      from public.malha_marco m
     where m.projeto_id = v.projeto_id and m.rodovia = v.rodovia and m.uf = v.uf),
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
  select v.tenant_id, v.projeto_id, v.id,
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
end;
$$;

revoke all on function public.cadastro_gerar_snv_eixo(uuid) from public, anon, authenticated;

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
                   regexp_replace(upper(split_part(m.rodovia, '/', 1)), '[^A-Z0-9]', '', 'g') || m.uf || '-PS' as cod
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
    v_codigo := regexp_replace(upper(split_part(v_eixo.rodovia, '/', 1)), '[^A-Z0-9]', '', 'g') || v_eixo.uf || '-PS';

    select e.id into v_id
      from public.eixo e
     where e.projeto_id = p_projeto and e.rodovia = v_eixo.rodovia and e.uf = v_eixo.uf and e.tipo = 'PS' and e.vig_fim is null
     order by e.criado_em, e.id
     limit 1;

    if v_id is not null then
      update public.eixo set geom = v_eixo.geom where id = v_id;
      v_atualizados := v_atualizados + 1;
    else
      insert into public.eixo (tenant_id, projeto_id, codigo, rodovia, uf, tipo, cenario, vig_ini, geom)
      values (v_tenant, p_projeto, v_codigo, v_eixo.rodovia, v_eixo.uf, 'PS', 'EXISTENTE', current_date, v_eixo.geom)
      on conflict (projeto_id, codigo) do update set geom = excluded.geom
      returning id, (xmax = 0) into v_id, v_novo;
      if v_novo then v_criados := v_criados + 1; else v_atualizados := v_atualizados + 1; end if;
    end if;

    perform public.cadastro_gerar_snv_eixo(v_id);
  end loop;

  return query select v_criados, v_atualizados;
end;
$$;

-- ---------------------------------------------------------------------------
-- Depois da virada há dois eixos principais por rodovia e UF: o encerrado (com o perfil que tinha) e o novo. As duas funções abaixo procuravam o
-- eixo só por projeto, rodovia e tipo e recarregariam também o encerrado, com os marcos novos, estragando o perfil guardado. Só mudou o filtro
-- `e.vig_fim is null`; o resto é igual ao da 0206 (`fn_perfil_recarregar`) e ao da 0207 (`fn_malha_marco_recalcular_topografia`).
-- ---------------------------------------------------------------------------

create or replace function public.fn_perfil_recarregar(p_projeto uuid, p_rodovias text[])
returns void
language plpgsql security definer
set search_path to 'public', 'extensions'
as $$
declare v_eixo uuid;
begin
  if not exists (select 1 from public.projeto p join public.tenant t on t.id = p.tenant_id where p.id = p_projeto) then
    return;
  end if;
  for v_eixo in
    select e.id from public.eixo e
     where e.projeto_id = p_projeto and e.tipo in ('PS', 'PC', 'PD') and e.vig_fim is null
       and (p_rodovias is null or e.rodovia = any (p_rodovias))
     order by e.id
  loop
    perform public.fn_perfil_carregar_eixo(v_eixo);
  end loop;
end;
$$;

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
      join public.eixo e on e.projeto_id = n.projeto_id and e.rodovia = n.rodovia and e.tipo in ('PS', 'PC', 'PD') and e.vig_fim is null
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

-- ---------------------------------------------------------------------------
-- A virada propriamente dita (interna). Roda tudo na ordem: histórico, conversão calculada com os marcos em uso, troca dos marcos, troca dos
-- eixos, gravação dos registros convertidos (já com os marcos novos, para os gatilhos de cada tabela refazerem o que derivam), virada e revisão.
-- Os gatilhos por comando de `malha_marco` (insert e delete) e de `malha_cota` (delete) recarregam o perfil da rodovia; aqui ficam desligados
-- durante a troca (o perfil dos eixos novos é carga à parte e os eixos antigos ficam com o perfil que tinham). O desligamento vale só dentro da
-- transação: se algo falha, ou se é ensaio, tudo volta.
-- ---------------------------------------------------------------------------

create or replace function public.eixo_virada_executar(p_projeto uuid, p_tenant uuid, p_gravar boolean)
returns jsonb
language plpgsql security definer
set search_path to 'public', 'extensions'
as $$
declare
  v_t timestamptz;
  v_ms jsonb := '{}'::jsonb;
  v_antes integer;
  v_depois integer;
  v_enc integer;
  v_cri integer;
  v_snv integer;
  v_ids uuid[];
  v_conv jsonb;
  v_revc jsonb;
  v_resumo jsonb;
  v_virada uuid;
  v_eixo uuid;
begin
  if exists (select 1 from public.eixo_proposta e where e.projeto_id = p_projeto and (e.rodovia is null or e.uf is null))
     or exists (select 1 from public.malha_marco_proposta p join public.eixo_proposta e on e.id = p.eixo_proposta_id
                 where p.projeto_id = p_projeto and (coalesce(p.rodovia, e.rodovia) is null or coalesce(p.uf, e.uf) is null)) then
    raise exception 'Eixo ou marco proposto sem rodovia ou UF.' using errcode = '23502';
  end if;

  v_t := clock_timestamp();
  drop table if exists _vi_old, _vi_prop, _vi_eix, _vi_eh, _vi_ponta, _vi_lugar, _vi_faixa, _vi_rev;

  -- Cópias de trabalho: marcos em uso e marcos propostos, com o número da rodovia (parte antes da barra), índice de lugar e de km.
  create temp table _vi_old on commit drop as
  select m.id, m.rodovia, m.uf, m.km, m.geom, m.atributos, m.extras, m.criado_em,
         split_part(m.rodovia, '/', 1) as num,
         case when jsonb_typeof(m.atributos -> 'km_snv') = 'number' then (m.atributos ->> 'km_snv')::numeric end as snv,
         nullif(btrim(m.atributos ->> 'trecho_snv'), '') as trecho
    from public.malha_marco m
   where m.projeto_id = p_projeto;
  create index on _vi_old using gist (geom);
  create index on _vi_old (rodovia, km);
  analyze _vi_old;

  create temp table _vi_prop on commit drop as
  select p.id, p.eixo_proposta_id, coalesce(p.rodovia, e.rodovia) as rodovia, coalesce(p.uf, e.uf) as uf, p.km, p.geom, p.km_snv, p.trecho_snv,
         split_part(coalesce(p.rodovia, e.rodovia), '/', 1) as num
    from public.malha_marco_proposta p
    join public.eixo_proposta e on e.id = p.eixo_proposta_id
   where p.projeto_id = p_projeto;
  create index on _vi_prop using gist (geom);
  create index on _vi_prop (eixo_proposta_id, km);
  create index on _vi_prop (rodovia, km);
  create index on _vi_prop (num);
  analyze _vi_prop;

  select count(*) into v_antes from _vi_old;

  -- a) Histórico: os eixos em uso e, ligados ao eixo da mesma rodovia e UF, os marcos em uso. Marco de rodovia e UF sem eixo cadastrado ganha
  -- um eixo de reserva (código gerado, linha dos marcos quando há dois ou mais) para o marco não ficar sem histórico.
  -- Só os eixos principais em uso que a proposta substitui (tipo PS, rodovia e UF nos marcos em uso ou na proposta) são guardados e encerrados;
  -- eixo de outro tipo, ou já encerrado, não é tocado.
  create temp table _vi_eix on commit drop as
  select e.id
    from public.eixo e
   where e.projeto_id = p_projeto and e.tipo = 'PS' and e.vig_fim is null
     and (exists (select 1 from _vi_old o where o.rodovia = e.rodovia and o.uf = e.uf)
          or exists (select 1 from _vi_prop pr where pr.rodovia = e.rodovia and pr.uf = e.uf));

  insert into public.eixo_historico (tenant_id, projeto_id, eixo_id, codigo, rodovia, uf, tipo, geom, vig_ini, vig_fim, motivo)
  select e.tenant_id, e.projeto_id, e.id, e.codigo, e.rodovia, e.uf, e.tipo, e.geom, e.vig_ini,
         greatest(current_date, e.vig_ini), 'virada do eixo'
    from public.eixo e
    join _vi_eix x on x.id = e.id;

  insert into public.eixo_historico (tenant_id, projeto_id, eixo_id, codigo, rodovia, uf, tipo, geom, vig_ini, vig_fim, motivo)
  select p_tenant, p_projeto, gen_random_uuid(),
         regexp_replace(upper(split_part(g.rodovia, '/', 1)), '[^A-Z0-9]', '', 'g') || g.uf || '-PS',
         g.rodovia, g.uf, 'PS', l.linha, g.ini, greatest(current_date, g.ini), 'virada do eixo (marcos sem eixo cadastrado)'
    from (select o.rodovia, o.uf, count(*) as n, min(o.criado_em)::date as ini from _vi_old o group by o.rodovia, o.uf) g
    left join lateral (
      select ST_SetSRID(ST_MakeLine(ST_MakePointM(ST_X(o.geom), ST_Y(o.geom), o.km::float8) order by o.km), 4326)
        from _vi_old o where o.rodovia = g.rodovia and o.uf = g.uf and g.n >= 2) l(linha) on true
   where not exists (select 1 from public.eixo e join _vi_eix x on x.id = e.id where e.rodovia = g.rodovia and e.uf = g.uf);

  create temp table _vi_eh on commit drop as
  select distinct on (h.rodovia, h.uf) h.rodovia, h.uf, h.id
    from public.eixo_historico h
   where h.projeto_id = p_projeto
   order by h.rodovia, h.uf, (h.tipo = 'PS') desc, h.id;

  insert into public.malha_marco_historico (tenant_id, projeto_id, eixo_historico_id, marco_id, rodovia, uf, km, geom, atributos, extras)
  select p_tenant, p_projeto, h.id, o.id, o.rodovia, o.uf, o.km, o.geom, o.atributos, o.extras
    from _vi_old o
    join _vi_eh h on h.rodovia = o.rodovia and h.uf = o.uf;

  v_ms := v_ms || jsonb_build_object('historico', round(extract(epoch from clock_timestamp() - v_t) * 1000));
  v_t := clock_timestamp();

  -- b) Conversão calculada (nada é gravado nos registros ainda). Cada ponta (de faixa) ou ponto (sondagem, pilha, ficha) vira uma linha:
  -- rodovia e km em uso, lugar sobre o eixo em uso e, depois, rodovia, km e afastamento no eixo proposto da MESMA rodovia (número antes da barra).
  create temp table _vi_ponta (
    n serial primary key, tipo text not null, registro_id uuid not null, ponta text,
    rodovia_ant text not null, km_ant numeric not null,
    lugar public.geometry, situacao text, rodovia_nov text, km_nov numeric, afast numeric) on commit drop;
  create temp table _vi_rev (
    tipo text, registro_id uuid, ponta text, rodovia_ant text, km_ant numeric, rodovia_nov text, km_nov numeric, afast numeric, motivo text) on commit drop;

  insert into _vi_ponta (tipo, registro_id, ponta, rodovia_ant, km_ant, lugar, situacao)
  select 'sondagem', s.id, null, s.rodovia, s.km, s.geom, 'ponto'
    from public.sondagem s
   where s.projeto_id = p_projeto and s.rodovia is not null and s.km is not null;
  insert into _vi_rev (tipo, registro_id, km_ant, motivo)
  select 'sondagem', s.id, s.km, 'sem rodovia'
    from public.sondagem s
   where s.projeto_id = p_projeto and s.rodovia is null;

  insert into _vi_ponta (tipo, registro_id, ponta, rodovia_ant, km_ant)
  select t.tipo, t.id, e.ponta, t.rodovia, e.km
    from (select 'obra_faixa' as tipo, f.id, f.rodovia, f.km_inicial, f.km_final from public.obra_faixa f where f.projeto_id = p_projeto
          union all
          select 'trecho_homogeneo_faixa', f.id, f.rodovia, f.km_inicial, f.km_final from public.trecho_homogeneo_faixa f where f.projeto_id = p_projeto
          union all
          select 'lote_faixa', f.id, f.rodovia, f.km_inicial, f.km_final from public.lote_faixa f where f.projeto_id = p_projeto
          union all
          select 'trecho', f.id, f.rodovia, f.km_inicial, f.km_final from public.trecho f join public.obra o on o.id = f.obra_id where o.projeto_id = p_projeto) t
   cross join lateral (values ('inicio', t.km_inicial), ('fim', t.km_final)) e(ponta, km)
   where e.km is not null;

  insert into _vi_ponta (tipo, registro_id, ponta, rodovia_ant, km_ant, lugar, situacao)
  select 'estoque_pilha', pi.id, null, pi.rodovia, replace(btrim(pi.km), ',', '.')::numeric, null, null
    from public.estoque_pilha pi join public.obra o on o.id = pi.obra_id
   where o.projeto_id = p_projeto and pi.rodovia is not null and pi.km ~ '^\s*[0-9]+([.,][0-9]+)?\s*$';
  insert into _vi_ponta (tipo, registro_id, ponta, rodovia_ant, km_ant, lugar, situacao)
  select 'ficha_en_saio', fi.id, null, fi.rodovia, replace(btrim(fi.estaca_km), ',', '.')::numeric, null, null
    from public.ficha_en_saio fi join public.obra o on o.id = fi.obra_id
   where o.projeto_id = p_projeto and fi.rodovia is not null and fi.estaca_km ~ '^\s*[0-9]+([.,][0-9]+)?\s*$';
  insert into _vi_rev (tipo, registro_id, rodovia_ant, motivo)
  select 'estoque_pilha', pi.id, pi.rodovia, 'texto não é km'
    from public.estoque_pilha pi join public.obra o on o.id = pi.obra_id
   where o.projeto_id = p_projeto and btrim(coalesce(pi.km, '')) <> '' and pi.km !~ '^\s*[0-9]+([.,][0-9]+)?\s*$';
  insert into _vi_rev (tipo, registro_id, rodovia_ant, motivo)
  select 'ficha_en_saio', fi.id, fi.rodovia, 'texto não é km'
    from public.ficha_en_saio fi join public.obra o on o.id = fi.obra_id
   where o.projeto_id = p_projeto and btrim(coalesce(fi.estaca_km, '')) <> '' and fi.estaca_km !~ '^\s*[0-9]+([.,][0-9]+)?\s*$';
  insert into _vi_rev (tipo, registro_id, rodovia_ant, km_ant, motivo)
  select 'estoque_pilha', pi.id, null, replace(btrim(pi.km), ',', '.')::numeric, 'sem rodovia'
    from public.estoque_pilha pi join public.obra o on o.id = pi.obra_id
   where o.projeto_id = p_projeto and pi.rodovia is null and pi.km ~ '^\s*[0-9]+([.,][0-9]+)?\s*$';
  insert into _vi_rev (tipo, registro_id, rodovia_ant, km_ant, motivo)
  select 'ficha_en_saio', fi.id, null, replace(btrim(fi.estaca_km), ',', '.')::numeric, 'sem rodovia'
    from public.ficha_en_saio fi join public.obra o on o.id = fi.obra_id
   where o.projeto_id = p_projeto and fi.rodovia is null and fi.estaca_km ~ '^\s*[0-9]+([.,][0-9]+)?\s*$';

  -- Lugar do km em uso sobre o eixo em uso: interpolado entre os dois marcos da rodovia que cercam o km. Km abaixo do primeiro ou acima do último
  -- marco da rodovia ('abaixo' e 'acima'); entre dois marcos a mais de 0,2 km um do outro ('lacuna', usa o marco mais próximo em km);
  -- rodovia sem marcos em uso ('sem_marcos').
  create temp table _vi_lugar on commit drop as
  select d.rodovia_ant, d.km_ant, l.lugar, l.sit
    from (select distinct q.rodovia_ant, q.km_ant from _vi_ponta q where q.situacao is null) d
   cross join lateral (
     select case when ab.km is null and ac.km is null then null::public.geometry
                 when ab.km is null then ac.geom
                 when ac.km is null then ab.geom
                 when ab.km = ac.km then ab.geom
                 when ac.km - ab.km <= 0.2 then ST_LineInterpolatePoint(ST_MakeLine(ab.geom, ac.geom), ((d.km_ant - ab.km) / (ac.km - ab.km))::float8)
                 when d.km_ant - ab.km <= ac.km - d.km_ant then ab.geom
                 else ac.geom end as lugar,
            case when ab.km is null and ac.km is null then 'sem_marcos'
                 when ab.km is null then 'abaixo'
                 when ac.km is null then 'acima'
                 when ab.km = ac.km or ac.km - ab.km <= 0.2 then 'ok'
                 else 'lacuna' end as sit
       from (select 1) u
       left join lateral (select o.km, o.geom from _vi_old o where o.rodovia = d.rodovia_ant and o.km <= d.km_ant order by o.km desc limit 1) ab on true
       left join lateral (select o.km, o.geom from _vi_old o where o.rodovia = d.rodovia_ant and o.km >= d.km_ant order by o.km asc limit 1) ac on true) l;

  update _vi_ponta p
     set lugar = l.lugar, situacao = l.sit
    from _vi_lugar l
   where p.situacao is null and l.rodovia_ant = p.rodovia_ant and l.km_ant = p.km_ant;

  -- Lugar → rodovia, km e afastamento no eixo proposto, só entre os marcos propostos com o mesmo número de rodovia: o marco proposto mais próximo
  -- (pelo índice), os trechos até o marco anterior e o próximo do mesmo eixo proposto, o mais perto do lugar (metros, elipsoide) e o km interpolado.
  update _vi_ponta p
     set rodovia_nov = r.rodovia, km_nov = r.km, afast = r.afast
    from (
      select q.n, x.rodovia, x.km, x.afast
        from _vi_ponta q
       cross join lateral (
         with prox as (
           select pr.eixo_proposta_id, pr.rodovia, pr.km, pr.geom
             from _vi_prop pr
            where pr.num = split_part(q.rodovia_ant, '/', 1)
            order by pr.geom <-> q.lugar
            limit 1),
         trechos as (
           select ant.km as ka, a.km as kb, ST_MakeLine(ant.geom, a.geom) as l
             from prox a
            cross join lateral (select z.km, z.geom from _vi_prop z where z.eixo_proposta_id = a.eixo_proposta_id and z.km < a.km order by z.km desc limit 1) ant
           union all
           select a.km, dep.km, ST_MakeLine(a.geom, dep.geom)
             from prox a
            cross join lateral (select z.km, z.geom from _vi_prop z where z.eixo_proposta_id = a.eixo_proposta_id and z.km > a.km order by z.km asc limit 1) dep),
         melhor as (
           select t.ka, t.kb, t.l, ST_Distance(t.l::geography, q.lugar::geography) as d
             from trechos t
            order by ST_Distance(t.l::geography, q.lugar::geography), t.ka
            limit 1)
         select a.rodovia,
                case when m.l is not null then round(m.ka + ST_LineLocatePoint(m.l, q.lugar)::numeric * (m.kb - m.ka), 3) else a.km end as km,
                case when m.l is not null then round(m.d::numeric, 1) else round(ST_Distance(a.geom::geography, q.lugar::geography)::numeric, 1) end as afast
           from prox a
           left join melhor m on true) x
       where q.situacao in ('ok', 'lacuna', 'ponto') and q.lugar is not null) r
   where r.n = p.n;

  -- Fora dos marcos em uso: vai ao fim do eixo novo DAQUELE LADO, isto é, o extremo (menor ou maior km) da própria rodovia mais perto do lugar
  -- (o marco extremo em uso); o sentido do km pode ter se invertido no eixo novo. Se a rodovia não existe mais no eixo proposto, vale a
  -- rodovia de mesmo número (a primeira por nome).
  update _vi_ponta p
     set rodovia_nov = x.rodovia, km_nov = x.km
    from (
      select q.n, e.rodovia, e.km
        from _vi_ponta q
       cross join lateral (
         select coalesce((select z.rodovia from _vi_prop z where z.rodovia = q.rodovia_ant limit 1),
                         (select z.rodovia from _vi_prop z where z.num = split_part(q.rodovia_ant, '/', 1) order by z.rodovia limit 1)) as rod) r
       cross join lateral (
         select u.rodovia, u.km
           from ((select pr.rodovia, pr.km, pr.geom from _vi_prop pr where pr.rodovia = r.rod order by pr.km asc limit 1)
                 union all
                 (select pr.rodovia, pr.km, pr.geom from _vi_prop pr where pr.rodovia = r.rod order by pr.km desc limit 1)) u
          order by u.geom <-> q.lugar
          limit 1) e
       where q.situacao in ('abaixo', 'acima')) x
   where x.n = p.n;

  insert into _vi_rev (tipo, registro_id, ponta, rodovia_ant, km_ant, motivo)
  select p.tipo, p.registro_id, p.ponta, p.rodovia_ant, p.km_ant,
         case when p.situacao = 'sem_marcos' then 'rodovia sem marcos anteriores' else 'rodovia sem eixo proposto' end
    from _vi_ponta p
   where p.rodovia_nov is null;

  -- Faixas (duas pontas): a faixa fica na própria rodovia; se as duas pontas caem na mesma outra rodovia (outra UF do mesmo número), a faixa
  -- muda de rodovia; se caem em rodovias diferentes, a ponta que saiu é cortada no fim da rodovia da faixa (o extremo mais próximo do lugar).
  -- Depois, início maior que fim: troca as pontas (o km anterior vai junto).
  create temp table _vi_faixa on commit drop as
  select i.tipo, i.registro_id, i.rodovia_ant as rod, i.km_ant as ki_ant, f.km_ant as kf_ant, (f.n is not null) as tem_fim,
         i.rodovia_nov as ri, i.km_nov as ki, i.lugar as li, f.rodovia_nov as rf, f.km_nov as kf, f.lugar as lf,
         null::text as rod_nov, null::numeric as ki2, null::numeric as kf2, null::numeric as ki2_ant, null::numeric as kf2_ant,
         false as cort_i, false as cort_f, false as valido
    from _vi_ponta i
    left join _vi_ponta f on f.tipo = i.tipo and f.registro_id = i.registro_id and f.ponta = 'fim'
   where i.ponta = 'inicio';

  update _vi_faixa set valido = (ri is not null and (not tem_fim or rf is not null));
  update _vi_faixa f
     set rod_nov = case when not f.tem_fim or f.ri = f.rf then f.ri
                        when exists (select 1 from _vi_prop pr where pr.rodovia = f.rod) then f.rod end
   where f.valido;
  insert into _vi_rev (tipo, registro_id, rodovia_ant, km_ant, motivo)
  select f.tipo, f.registro_id, f.rod, f.ki_ant, 'rodovia sem eixo proposto'
    from _vi_faixa f
   where f.valido and f.rod_nov is null;
  update _vi_faixa set valido = false where valido and rod_nov is null;

  update _vi_faixa
     set cort_i = (rod_nov = rod and ri <> rod),
         cort_f = (tem_fim and rod_nov = rod and rf <> rod)
   where valido;
  update _vi_faixa f
     set ki2 = case when f.cort_i then (select e.km from (
                       (select pr.km, pr.geom from _vi_prop pr where pr.rodovia = f.rod order by pr.km asc limit 1)
                       union all
                       (select pr.km, pr.geom from _vi_prop pr where pr.rodovia = f.rod order by pr.km desc limit 1)) e
                     order by e.geom <-> f.li limit 1) else f.ki end,
         kf2 = case when not f.tem_fim then null
                    when f.cort_f then (select e.km from (
                       (select pr.km, pr.geom from _vi_prop pr where pr.rodovia = f.rod order by pr.km asc limit 1)
                       union all
                       (select pr.km, pr.geom from _vi_prop pr where pr.rodovia = f.rod order by pr.km desc limit 1)) e
                     order by e.geom <-> f.lf limit 1) else f.kf end,
         ki2_ant = f.ki_ant, kf2_ant = f.kf_ant
   where f.valido;
  update _vi_faixa
     set ki2 = kf2, kf2 = ki2, ki2_ant = kf2_ant, kf2_ant = ki2_ant
   where valido and tem_fim and ki2 > kf2;

  -- Nas tabelas que exigem fim maior que início, a faixa que fica sem extensão não é convertida.
  insert into _vi_rev (tipo, registro_id, rodovia_ant, km_ant, motivo)
  select f.tipo, f.registro_id, f.rod, f.ki_ant, 'faixa vazia após conversão'
    from _vi_faixa f
   where f.valido and f.tem_fim and f.ki2 = f.kf2 and f.tipo in ('lote_faixa', 'trecho_homogeneo_faixa');
  update _vi_faixa set valido = false
   where valido and tem_fim and ki2 = kf2 and tipo in ('lote_faixa', 'trecho_homogeneo_faixa');

  -- Lista de revisão do que foi convertido.
  insert into _vi_rev (tipo, registro_id, ponta, rodovia_ant, km_ant, rodovia_nov, km_nov, afast, motivo)
  select p.tipo, p.registro_id, p.ponta, p.rodovia_ant, p.km_ant, p.rodovia_nov, p.km_nov, p.afast, m.motivo
    from _vi_ponta p
   cross join lateral (values ('fora dos marcos anteriores', coalesce(p.situacao in ('abaixo', 'acima', 'lacuna'), false)),
                              ('mais de 30 m do traçado', coalesce(p.afast, 0) > 30)) m(motivo, cond)
   where m.cond
     and ((p.ponta is null and p.rodovia_nov is not null)
          or exists (select 1 from _vi_faixa f where f.tipo = p.tipo and f.registro_id = p.registro_id and f.valido));
  insert into _vi_rev (tipo, registro_id, rodovia_ant, km_ant, rodovia_nov, km_nov, afast, motivo)
  select p.tipo, p.registro_id, p.rodovia_ant, p.km_ant, p.rodovia_nov, p.km_nov, p.afast, 'mudou de UF'
    from _vi_ponta p
   where p.ponta is null and p.rodovia_nov is not null and p.rodovia_nov <> p.rodovia_ant;
  insert into _vi_rev (tipo, registro_id, rodovia_ant, km_ant, rodovia_nov, km_nov, motivo)
  select f.tipo, f.registro_id, f.rod, f.ki_ant, f.rod_nov, f.ki2, 'mudou de UF'
    from _vi_faixa f
   where f.valido and f.rod_nov <> f.rod;
  insert into _vi_rev (tipo, registro_id, ponta, rodovia_ant, km_ant, rodovia_nov, km_nov, motivo)
  select f.tipo, f.registro_id, 'inicio', f.rod, f.ki_ant, f.rod_nov, f.ki2, 'cortada na divisa'
    from _vi_faixa f where f.valido and f.cort_i;
  insert into _vi_rev (tipo, registro_id, ponta, rodovia_ant, km_ant, rodovia_nov, km_nov, motivo)
  select f.tipo, f.registro_id, 'fim', f.rod, f.kf_ant, f.rod_nov, f.kf2, 'cortada na divisa'
    from _vi_faixa f where f.valido and f.cort_f;

  select coalesce(jsonb_object_agg(x.tipo, x.n), '{}'::jsonb) into v_conv
    from (select p.tipo, count(*) as n from _vi_ponta p where p.ponta is null and p.rodovia_nov is not null group by p.tipo
          union all
          select f.tipo, count(*) from _vi_faixa f where f.valido group by f.tipo) x;

  v_ms := v_ms || jsonb_build_object('conversao', round(extract(epoch from clock_timestamp() - v_t) * 1000));
  v_t := clock_timestamp();

  -- d) Marcos: sai tudo da concessão e entram os propostos. O marco novo herda atributos e extras do marco em uso mais próximo de mesmo número de
  -- rodovia (sem limite de distância). O km SNV não é copiado: é interpolado entre o marco mais próximo e o vizinho (anterior ou próximo, o que
  -- passa mais perto) quando o lugar cai entre os dois e o trecho SNV é o mesmo; senão, vale o do marco mais próximo. Km SNV e trecho SNV do
  -- marco proposto, quando preenchidos, valem mais. Coincidência (rodovia e km coincidentes) não é herdada.
  alter table public.malha_marco disable trigger trg_malha_marco_recarregar_ins;
  alter table public.malha_marco disable trigger trg_malha_marco_recarregar_del;
  alter table public.malha_cota disable trigger trg_malha_cota_recarregar_del;

  delete from public.malha_marco where projeto_id = p_projeto;

  insert into public.malha_marco (tenant_id, projeto_id, rodovia, uf, km, geom, atributos, extras)
  select p_tenant, p_projeto, p.rodovia, p.uf, p.km, p.geom,
         (case when n.id is null then '{}'::jsonb else n.atributos - 'km_snv' end)
           || (case when p.trecho_snv is not null then jsonb_build_object('trecho_snv', p.trecho_snv) else '{}'::jsonb end)
           || (case when coalesce(p.km_snv, s.snv_calc) is not null then jsonb_build_object('km_snv', coalesce(p.km_snv, s.snv_calc)) else '{}'::jsonb end),
         coalesce(n.extras, '{}'::jsonb)
    from _vi_prop p
    left join lateral (
      select o.id, o.rodovia, o.km, o.geom, o.atributos, o.extras, o.snv, o.trecho
        from _vi_old o where o.num = p.num order by o.geom <-> p.geom limit 1) n on true
    left join lateral (
      select case when n.snv is null then null
                  when x.t is null or x.t < 0 or x.t > 1 or x.snv_b is null or x.trecho_b is distinct from n.trecho then n.snv
                  else round(n.snv + x.t::numeric * (x.snv_b - n.snv), 3) end as snv_calc
        from (select 1) u
        left join lateral (
          select y.snv_b, y.trecho_b, ST_LineLocatePoint(ST_MakeLine(n.geom, y.geom_b), p.geom) as t
            from ((select o2.snv as snv_b, o2.trecho as trecho_b, o2.geom as geom_b from _vi_old o2
                    where o2.rodovia = n.rodovia and o2.km < n.km order by o2.km desc limit 1)
                  union all
                  (select o2.snv, o2.trecho, o2.geom from _vi_old o2
                    where o2.rodovia = n.rodovia and o2.km > n.km order by o2.km asc limit 1)) y
           order by ST_Distance(ST_MakeLine(n.geom, y.geom_b), p.geom)
           limit 1) x on true) s on true;
  get diagnostics v_depois = row_count;

  alter table public.malha_marco enable trigger trg_malha_marco_recarregar_ins;
  alter table public.malha_marco enable trigger trg_malha_marco_recarregar_del;
  alter table public.malha_cota enable trigger trg_malha_cota_recarregar_del;

  v_ms := v_ms || jsonb_build_object('marcos', round(extract(epoch from clock_timestamp() - v_t) * 1000));
  v_t := clock_timestamp();

  -- e) Eixos: o eixo em uso é encerrado (fica, com as partes por trecho SNV e o perfil que tinha); um eixo em uso com o mesmo código de um proposto
  -- ganha o sufixo da data para liberar o código. Os eixos novos vêm do eixo proposto, com a linha e o código dele; as partes por trecho SNV saem
  -- dos marcos novos. O perfil do terreno não é carregado aqui.
  update public.eixo e
     set codigo = e.codigo || '-' || to_char(current_date, 'YYYYMMDD')
   where e.projeto_id = p_projeto
     and e.codigo in (select ep.codigo from public.eixo_proposta ep where ep.projeto_id = p_projeto);
  update public.eixo e
     set vig_fim = greatest(current_date, e.vig_ini)
   where e.id in (select x.id from _vi_eix x);
  get diagnostics v_enc = row_count;

  with novo as (
    insert into public.eixo (tenant_id, projeto_id, codigo, rodovia, uf, tipo, cenario, vig_ini, geom)
    select p_tenant, p_projeto, ep.codigo, ep.rodovia, ep.uf, 'PS', 'EXISTENTE', current_date, ep.geom
      from public.eixo_proposta ep
     where ep.projeto_id = p_projeto
    returning id)
  select array_agg(id) into v_ids from novo;
  v_cri := coalesce(cardinality(v_ids), 0);
  foreach v_eixo in array coalesce(v_ids, '{}'::uuid[]) loop
    perform public.cadastro_gerar_snv_eixo(v_eixo);
  end loop;
  select count(*) into v_snv from public.eixo_snv s where s.eixo_id = any (coalesce(v_ids, '{}'::uuid[]));

  v_ms := v_ms || jsonb_build_object('eixos', round(extract(epoch from clock_timestamp() - v_t) * 1000));
  v_t := clock_timestamp();

  -- Gravação nos registros, já com os marcos novos (os gatilhos de faixa refazem a linha, o nome da obra e o trecho homogêneo).
  -- Trecho homogêneo: a tabela não admite faixas sobrepostas; as faixas saem do lugar (+1 000 000 km) e voltam já convertidas, para nenhum passo
  -- intermediário sobrepor outra.
  update public.trecho_homogeneo_faixa t
     set km_inicial = t.km_inicial + 1000000, km_final = t.km_final + 1000000
   where t.projeto_id = p_projeto;
  update public.trecho_homogeneo_faixa t
     set rodovia = f.rod_nov, km_inicial = f.ki2, km_final = f.kf2, km_inicial_anterior = f.ki2_ant, km_final_anterior = f.kf2_ant
    from _vi_faixa f
   where f.tipo = 'trecho_homogeneo_faixa' and f.registro_id = t.id and f.valido;
  update public.trecho_homogeneo_faixa t
     set km_inicial = t.km_inicial - 1000000, km_final = t.km_final - 1000000
   where t.projeto_id = p_projeto and t.km_inicial >= 1000000;

  -- Lote: a mesma restrição de faixas sem sobreposição, o mesmo deslocamento.
  update public.lote_faixa t
     set km_inicial = t.km_inicial + 1000000, km_final = t.km_final + 1000000
   where t.projeto_id = p_projeto;
  update public.lote_faixa t
     set rodovia = f.rod_nov, km_inicial = f.ki2, km_final = f.kf2, km_inicial_anterior = f.ki2_ant, km_final_anterior = f.kf2_ant
    from _vi_faixa f
   where f.tipo = 'lote_faixa' and f.registro_id = t.id and f.valido;
  update public.lote_faixa t
     set km_inicial = t.km_inicial - 1000000, km_final = t.km_final - 1000000
   where t.projeto_id = p_projeto and t.km_inicial >= 1000000;
  update public.obra_faixa t
     set rodovia = f.rod_nov, km_inicial = f.ki2, km_final = f.kf2, km_inicial_anterior = f.ki2_ant, km_final_anterior = f.kf2_ant
    from _vi_faixa f
   where f.tipo = 'obra_faixa' and f.registro_id = t.id and f.valido;
  update public.trecho t
     set rodovia = f.rod_nov, km_inicial = f.ki2, km_final = f.kf2, km_inicial_anterior = f.ki2_ant, km_final_anterior = f.kf2_ant
    from _vi_faixa f
   where f.tipo = 'trecho' and f.registro_id = t.id and f.valido;

  update public.sondagem s
     set rodovia_anterior = p.rodovia_ant, km_anterior = p.km_ant, rodovia = p.rodovia_nov, km = p.km_nov
    from _vi_ponta p
   where p.tipo = 'sondagem' and p.registro_id = s.id and p.rodovia_nov is not null;
  -- O km SNV da sondagem (quando existia) é refeito pelos marcos novos; sem resposta, fica o valor que tinha.
  update public.sondagem s
     set km_snv = k.km_snv
    from _vi_ponta p
   cross join lateral public.cadastro_km_snv(p_projeto, p.rodovia_nov, p.km_nov) k
   where p.tipo = 'sondagem' and p.registro_id = s.id and p.rodovia_nov is not null and s.km_snv is not null and k.km_snv is not null;

  update public.estoque_pilha pi
     set km_anterior = pi.km, rodovia = p.rodovia_nov,
         km = case when position(',' in pi.km) > 0 then replace(round(p.km_nov, 3)::text, '.', ',') else round(p.km_nov, 3)::text end
    from _vi_ponta p
   where p.tipo = 'estoque_pilha' and p.registro_id = pi.id and p.rodovia_nov is not null;
  update public.ficha_en_saio fi
     set estaca_km_anterior = fi.estaca_km, rodovia = p.rodovia_nov,
         estaca_km = case when position(',' in fi.estaca_km) > 0 then replace(round(p.km_nov, 3)::text, '.', ',') else round(p.km_nov, 3)::text end
    from _vi_ponta p
   where p.tipo = 'ficha_en_saio' and p.registro_id = fi.id and p.rodovia_nov is not null;

  v_ms := v_ms || jsonb_build_object('registros', round(extract(epoch from clock_timestamp() - v_t) * 1000));
  v_t := clock_timestamp();

  -- f) Virada e lista de revisão.
  select coalesce(jsonb_object_agg(x.motivo, x.n), '{}'::jsonb) into v_revc
    from (select r.motivo, count(*) as n from _vi_rev r group by r.motivo) x;

  v_resumo := jsonb_build_object(
    'gravado', p_gravar, 'marcos_antes', v_antes, 'marcos_depois', v_depois,
    'eixos_encerrados', v_enc, 'eixos_criados', v_cri, 'eixo_snv', v_snv,
    'convertidos', v_conv, 'revisao', v_revc, 'ms', v_ms);

  insert into public.eixo_virada (tenant_id, projeto_id, virada_por, resumo)
  values (p_tenant, p_projeto, auth.uid(), v_resumo)
  returning id into v_virada;

  insert into public.eixo_virada_revisao (tenant_id, projeto_id, eixo_virada_id, tipo, registro_id, ponta,
                                          rodovia_anterior, km_anterior, rodovia_nova, km_novo, afastamento_m, motivo)
  select p_tenant, p_projeto, v_virada, r.tipo, r.registro_id, r.ponta, r.rodovia_ant, r.km_ant, r.rodovia_nov, round(r.km_nov, 3), r.afast, r.motivo
    from _vi_rev r;

  v_ms := v_ms || jsonb_build_object('virada', round(extract(epoch from clock_timestamp() - v_t) * 1000));
  return v_resumo || jsonb_build_object('ms', v_ms);
end;
$$;

revoke all on function public.eixo_virada_executar(uuid, uuid, boolean) from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- Entrada: só o administrador do cliente, na concessão do próprio cliente, com marcos propostos e sem virada anterior. O ensaio (padrão) executa
-- tudo e desfaz (erro interno capturado aqui, que desfaz o bloco); gravar mantém.
-- ---------------------------------------------------------------------------

create or replace function public.eixo_virar(p_projeto uuid, p_gravar boolean default false)
returns jsonb
language plpgsql security definer
set search_path to 'public', 'extensions'
as $$
declare
  v_tenant uuid;
  v_res jsonb;
  v_msg text;
begin
  if not (select public.is_tenant_admin()) then
    raise exception 'Sem permissão para virar o eixo.' using errcode = '42501';
  end if;
  select p.tenant_id into v_tenant
    from public.projeto p
   where p.id = p_projeto and p.tenant_id = (select public.current_tenant_id());
  if v_tenant is null then
    raise exception 'Concessão fora do seu cliente.' using errcode = '42501';
  end if;
  if not exists (select 1 from public.malha_marco_proposta m where m.projeto_id = p_projeto) then
    raise exception 'Esta concessão não tem marcos propostos.' using errcode = 'P0002';
  end if;
  if exists (select 1 from public.eixo_virada v where v.projeto_id = p_projeto) then
    raise exception 'Esta concessão já passou pela virada do eixo.' using errcode = '23505';
  end if;

  perform pg_advisory_xact_lock(hashtextextended('eixo_virar:' || p_projeto::text, 0));

  begin
    v_res := public.eixo_virada_executar(p_projeto, v_tenant, coalesce(p_gravar, false));
    if not coalesce(p_gravar, false) then
      raise exception '%', v_res::text using errcode = 'EV001';
    end if;
  exception when sqlstate 'EV001' then
    get stacked diagnostics v_msg = message_text;
    v_res := v_msg::jsonb;
  end;
  return v_res;
end;
$$;

revoke all on function public.eixo_virar(uuid, boolean) from public, anon;
grant execute on function public.eixo_virar(uuid, boolean) to authenticated;

-- ---------------------------------------------------------------------------
-- A virada dos últimos 30 dias da concessão (o aviso na tela). A RLS decide o que o usuário vê.
-- ---------------------------------------------------------------------------

create or replace function public.eixo_virada_vigente(p_projeto uuid)
returns setof public.eixo_virada
language sql stable security invoker
set search_path to 'public'
as $$
  select v.*
    from public.eixo_virada v
   where v.projeto_id = p_projeto and v.virada_em > now() - interval '30 days'
   order by v.virada_em desc
   limit 1
$$;

revoke all on function public.eixo_virada_vigente(uuid) from public, anon;
grant execute on function public.eixo_virada_vigente(uuid) to authenticated;
