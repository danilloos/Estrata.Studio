-- Eixo encerrado e km do SNV dos marcos novos (retornos e obras de arte entram neste mesmo arquivo nas fatias seguintes).
--
-- 1. Eixo encerrado: depois da virada o eixo antigo fica na tabela com `vig_fim` preenchido, e três funções ainda aceitavam o id dele (recarregar o perfil,
--    a conferência do greide, o contexto da topografia). Passam a recusar com 23514 ("Este eixo foi encerrado em dd/mm/aaaa..."). Só mudou isso; o resto
--    dos corpos é o da 0206 (`fn_greide_conferir`, `cadastro_carregar_perfil`) e da 0207 (`fn_topografia_contexto`). Mesmas assinaturas e mesmos acessos.
-- 2. Km do SNV dos marcos novos: a virada (0212) herda o trecho do marco antigo mais perto sem olhar a UF (a ponta de um eixo pode ficar com o trecho do
--    eixo vizinho de outra UF) e, junto à troca de trecho, repete o km do SNV em 2 a 4 marcos seguidos (platô). `eixo_snv_corrigir_executar` refaz só
--    `trecho_snv` e `km_snv` desses marcos: o marco da ponta recebe o trecho do vizinho do MESMO eixo e o km do SNV extrapolado dele; o do platô refaz o km
--    do SNV pelo vizinho do mesmo trecho; a conta que cai fora da faixa do trecho (abaixo de zero ou acima do maior km do trecho) não corrige e vai para
--    revisão. `eixo_virar` passa a chamá-la depois da virada (viradas futuras saem certas). `eixo_snv_corrigir` é a entrada única para os marcos já gravados:
--    o modo conferir (padrão) faz tudo e desfaz; o modo gravar é só do administrador do cliente, regenera `eixo_snv` e recarrega o perfil dos eixos tocados.
--    A função aborta (P0001) se achar mais de 2 000 marcos para corrigir.
-- A migration só cria e troca funções; nenhum dado é gravado ao aplicá-la.
-- Desfazer: `drop function eixo_snv_corrigir, eixo_snv_corrigir_executar;` e recriar `eixo_virar` como na 0212, `fn_greide_conferir` e
-- `cadastro_carregar_perfil` como na 0206 e `fn_topografia_contexto` como na 0207.

-- ---------------------------------------------------------------------------
-- 1. Eixo encerrado
-- ---------------------------------------------------------------------------

create or replace function public.fn_greide_conferir(p_eixo uuid, p_trecho_snv text, p_cenario text, p_justificativa text)
returns table (tenant_id uuid, projeto_id uuid, justificativa text, km_min numeric, km_max numeric)
language plpgsql security definer
set search_path to 'public'
as $$
declare
  v_just text := nullif(btrim(coalesce(p_justificativa, ''), E' \t\r\n'), '');
  v_tenant uuid;
  v_projeto uuid;
  v_fim date;
  v_min numeric;
  v_max numeric;
begin
  if not (select public.is_tenant_admin()) then
    raise exception 'Sem permissão para gravar o greide.' using errcode = '42501';
  end if;
  select e.tenant_id, e.projeto_id, e.vig_fim into v_tenant, v_projeto, v_fim
    from public.eixo e
   where e.id = p_eixo
     and e.tenant_id = (select public.current_tenant_id())
     and e.projeto_id in (select public.user_project_ids())
     and e.projeto_id in (select public.pode_escrever_projeto_ids());
  if not found then
    raise exception 'Eixo fora do seu cliente ou da sua concessão.' using errcode = '42501';
  end if;
  if v_fim is not null then
    raise exception 'Este eixo foi encerrado em %. Use o eixo em uso da rodovia.', to_char(v_fim, 'DD/MM/YYYY') using errcode = '23514';
  end if;
  if v_just is null or char_length(v_just) < 5 then
    raise exception 'A justificativa é obrigatória (mínimo de 5 caracteres).' using errcode = '22023';
  end if;
  if char_length(v_just) > 500 then
    raise exception 'A justificativa passa de 500 caracteres.' using errcode = '22001';
  end if;
  if p_cenario is null or p_cenario not in ('EXISTENTE', 'PLANEJADO', 'EXECUTADO') then
    raise exception 'Cenário inválido.' using errcode = '22023';
  end if;
  select min(least(s.km_snv_ini, s.km_snv_fim)), max(greatest(s.km_snv_ini, s.km_snv_fim)) into v_min, v_max
    from public.eixo_snv s where s.eixo_id = p_eixo and s.trecho_snv = p_trecho_snv;
  if v_min is null then
    raise exception 'O trecho SNV não existe no eixo.' using errcode = '23514';
  end if;
  return query select v_tenant, v_projeto, v_just, v_min, v_max;
end;
$$;

create or replace function public.cadastro_carregar_perfil(p_eixo uuid)
returns integer
language plpgsql security definer
set search_path to 'public', 'extensions'
as $$
declare
  v_eixo record;
begin
  if not (select public.is_tenant_admin()) then
    raise exception 'Sem permissão para carregar o perfil.' using errcode = '42501';
  end if;
  select e.id, e.tipo, e.vig_fim into v_eixo
    from public.eixo e
   where e.id = p_eixo
     and e.tenant_id = (select public.current_tenant_id())
     and e.projeto_id in (select public.user_project_ids());
  if not found then
    raise exception 'Eixo fora do seu cliente ou da sua concessão.' using errcode = '42501';
  end if;
  if v_eixo.vig_fim is not null then
    raise exception 'Este eixo foi encerrado em %. Use o eixo em uso da rodovia.', to_char(v_eixo.vig_fim, 'DD/MM/YYYY') using errcode = '23514';
  end if;
  if v_eixo.tipo not in ('PS', 'PC', 'PD') then
    raise exception 'Só o eixo principal tem perfil.' using errcode = '23514';
  end if;
  return public.fn_perfil_carregar_eixo(v_eixo.id);
end;
$$;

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
  select e.tenant_id, e.projeto_id, e.rodovia, e.uf, e.tipo, e.vig_fim into v
    from public.eixo e
   where e.id = p_eixo
     and e.projeto_id = p_projeto
     and e.tenant_id = (select public.current_tenant_id())
     and e.projeto_id in (select public.user_project_ids())
     and (not p_escrita or e.projeto_id in (select public.pode_escrever_projeto_ids()));
  if not found then
    raise exception 'Eixo fora do seu cliente ou da sua concessão.' using errcode = '42501';
  end if;
  if v.vig_fim is not null then
    raise exception 'Este eixo foi encerrado em %. Use o eixo em uso da rodovia.', to_char(v.vig_fim, 'DD/MM/YYYY') using errcode = '23514';
  end if;
  if v.tipo not in ('PS', 'PC', 'PD') then
    raise exception 'Só o eixo principal tem perfil.' using errcode = '23514';
  end if;
  return query select v.tenant_id, v.projeto_id, v.rodovia, v.uf::text;
end;
$$;

-- ---------------------------------------------------------------------------
-- 2. Km do SNV dos marcos novos
-- ---------------------------------------------------------------------------

-- Interna (sem execute para ninguém): quem chama (`eixo_snv_corrigir`, `eixo_virar`) já conferiu quem pode e tem a trava.
-- "Eixo" aqui é a rodovia com a UF (o par que `cadastro_gerar_snv_eixo` usa), de um eixo principal em uso.
--  - dono do trecho: o eixo com mais marcos daquele código de trecho; marco do mesmo código em outro eixo é estrangeiro (empate de contagem: sem dono,
--    os marcos vão para revisão);
--  - platô: marcos seguidos do mesmo eixo com o mesmo trecho e o mesmo km do SNV;
--  - âncora: marco que não é estrangeiro nem platô, com trecho e km do SNV.
-- Estrangeiro recebe o trecho e o km da âncora mais perto do mesmo eixo; platô, o km pela âncora mais perta do mesmo trecho. Km novo = km da âncora
-- + sinal * (km do marco - km da âncora), com o sinal da inclinação do km do SNV sobre o km nas âncoras do trecho, em 3 casas. Sem âncora, ou fora de
-- [0; maior km do SNV do trecho no eixo]: o marco não muda e vai para a lista de revisão.
create or replace function public.eixo_snv_corrigir_executar(p_projeto uuid, p_tenant uuid, p_recarregar boolean)
returns jsonb
language plpgsql security definer
set search_path to 'public', 'extensions'
as $$
declare
  v_t timestamptz := clock_timestamp();
  v_alvos integer;
  v_estr integer;
  v_plato integer;
  v_mtrecho integer;
  v_mkm integer;
  v_rev integer;
  v_antes integer;
  v_depois integer;
  v_lista jsonb;
  v_incl jsonb;
  v_eixo uuid;
begin
  drop table if exists _sc_m, _sc_dono, _sc_k, _sc_alvo;

  create temp table _sc_m on commit drop as
  select m.id, m.rodovia, m.uf, m.rodovia || '|' || m.uf as ek, m.km,
         nullif(btrim(m.atributos ->> 'trecho_snv'), '') as trecho,
         case when jsonb_typeof(m.atributos -> 'km_snv') = 'number' then (m.atributos ->> 'km_snv')::numeric end as snv
    from public.malha_marco m
   where m.projeto_id = p_projeto
     and exists (select 1 from public.eixo e
                  where e.projeto_id = m.projeto_id and e.rodovia = m.rodovia and e.uf = m.uf and e.tipo in ('PS', 'PC', 'PD') and e.vig_fim is null);

  create temp table _sc_dono on commit drop as
  select r.trecho, (array_agg(r.ek order by r.ek))[1] as ek, count(*) > 1 as empate
    from (select c.trecho, c.ek, rank() over (partition by c.trecho order by c.n desc) as rk
            from (select x.trecho, x.ek, count(*) as n from _sc_m x where x.trecho is not null group by x.trecho, x.ek) c) r
   where r.rk = 1
   group by r.trecho;

  create temp table _sc_k on commit drop as
  select q.id, q.rodovia, q.uf, q.ek, q.km, q.trecho, q.snv,
         case when q.trecho is null then null
              when d.empate then 'empate'
              when d.ek <> q.ek then 'estrangeiro'
              when q.snv is not null and ((q.tl = q.trecho and q.sl = q.snv) or (q.tn = q.trecho and q.sn = q.snv)) then 'plato'
         end as tipo
    from (select m.*, lag(m.trecho) over w as tl, lag(m.snv) over w as sl, lead(m.trecho) over w as tn, lead(m.snv) over w as sn
            from _sc_m m window w as (partition by m.ek order by m.km)) q
    join _sc_dono d on d.trecho = q.trecho;

  create temp table _sc_alvo on commit drop as
  select t.id, t.rodovia, t.uf, t.ek, t.km, t.trecho, t.snv, t.tipo,
         a.trecho as trecho_novo, a.snv as ancora_snv, a.km as ancora_km, sl.inclinacao,
         case when t.tipo = 'empate' then null
              when a.id is null or sl.inclinacao is null or sl.inclinacao = 0 then null
              else round(a.snv + sign(sl.inclinacao)::integer * (t.km - a.km), 3) end as calc,
         mx.maximo
    from _sc_k t
    left join lateral (select k.id, k.trecho, k.snv, k.km from _sc_k k
                        where t.tipo <> 'empate' and k.ek = t.ek and k.tipo is null and k.snv is not null and k.trecho is not null
                          and (t.tipo = 'estrangeiro' or k.trecho = t.trecho)
                        order by abs(k.km - t.km), k.km limit 1) a on true
    left join lateral (select regr_slope(k.snv::float8, k.km::float8) as inclinacao from _sc_k k
                        where k.ek = t.ek and k.trecho = a.trecho and k.tipo is null and k.snv is not null) sl on true
    left join lateral (select max(k.snv) as maximo from _sc_k k
                        where k.ek = t.ek and k.trecho = a.trecho and (k.tipo is null or k.tipo = 'plato') and k.snv is not null) mx on true
   where t.tipo is not null;

  alter table _sc_alvo add column motivo text, add column corrigir boolean, add column mudou_trecho boolean, add column mudou_km boolean;
  update _sc_alvo a
     set motivo = case when a.tipo = 'empate' then 'trecho com marcos em mais de um eixo, sem eixo dono'
                       when a.calc is null then 'sem âncora no trecho'
                       when a.calc < 0 or a.calc > a.maximo then 'fora da faixa do trecho'
                  end;
  update _sc_alvo a
     set corrigir = a.motivo is null,
         mudou_trecho = a.motivo is null and a.trecho_novo is distinct from a.trecho,
         mudou_km = a.motivo is null and a.calc is distinct from a.snv;

  select count(*), count(*) filter (where tipo = 'estrangeiro'), count(*) filter (where tipo = 'plato'),
         count(*) filter (where mudou_trecho), count(*) filter (where mudou_km), count(*) filter (where motivo is not null)
    into v_alvos, v_estr, v_plato, v_mtrecho, v_mkm, v_rev
    from _sc_alvo;
  if v_alvos > 2000 then
    raise exception 'A correção acharia % marcos (limite de 2000): a detecção está larga demais. Nada foi gravado.', v_alvos using errcode = 'P0001';
  end if;

  select count(*) into v_antes from public.eixo_snv s join public.eixo e on e.id = s.eixo_id
   where s.projeto_id = p_projeto and e.vig_fim is null;

  alter table public.malha_marco disable trigger trg_malha_marco_recarregar_upd;
  update public.malha_marco m
     set atributos = m.atributos || jsonb_build_object('trecho_snv', a.trecho_novo, 'km_snv', a.calc)
    from _sc_alvo a
   where a.id = m.id and (a.mudou_trecho or a.mudou_km);
  alter table public.malha_marco enable trigger trg_malha_marco_recarregar_upd;

  for v_eixo in
    select e.id from public.eixo e
     where e.projeto_id = p_projeto and e.vig_fim is null
       and exists (select 1 from _sc_alvo a where a.rodovia = e.rodovia and a.uf = e.uf and (a.mudou_trecho or a.mudou_km))
     order by e.id
  loop
    perform public.cadastro_gerar_snv_eixo(v_eixo);
    if p_recarregar then
      perform public.fn_perfil_carregar_eixo(v_eixo);
    end if;
  end loop;

  select count(*) into v_depois from public.eixo_snv s join public.eixo e on e.id = s.eixo_id
   where s.projeto_id = p_projeto and e.vig_fim is null;

  select coalesce(jsonb_agg(jsonb_build_object('marco_id', a.id, 'rodovia', a.rodovia, 'uf', a.uf, 'km', a.km, 'trecho_antes', a.trecho,
                                               'km_snv_antes', a.snv, 'trecho_proposto', a.trecho_novo, 'km_snv_calculado', a.calc, 'motivo', a.motivo)
                            order by a.rodovia, a.km), '[]'::jsonb)
    into v_lista from _sc_alvo a where a.motivo is not null;
  select coalesce(jsonb_object_agg(x.chave, x.inc), '{}'::jsonb) into v_incl
    from (select distinct a.ek || ':' || a.trecho_novo as chave, round(a.inclinacao::numeric, 4) as inc from _sc_alvo a where a.inclinacao is not null) x;

  return jsonb_build_object('gravado', p_recarregar, 'alvos', v_alvos, 'estrangeiros', v_estr, 'platos', v_plato,
                            'mudaram_trecho', v_mtrecho, 'mudaram_km_snv', v_mkm, 'revisao_n', v_rev, 'revisao', v_lista,
                            'partes_snv_antes', v_antes, 'partes_snv_depois', v_depois, 'inclinacao_por_trecho', v_incl,
                            'ms', round(extract(epoch from clock_timestamp() - v_t) * 1000));
end;
$$;

revoke all on function public.eixo_snv_corrigir_executar(uuid, uuid, boolean) from public, anon, authenticated;

-- Entrada: só o administrador do cliente, na concessão do próprio cliente e com escrita. Conferir (padrão) executa tudo e desfaz (erro interno
-- capturado aqui); gravar mantém, recarrega o perfil dos eixos tocados e deixa uma linha em `auditoria`.
create or replace function public.eixo_snv_corrigir(p_projeto uuid, p_gravar boolean default false)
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
    raise exception 'Sem permissão para corrigir o km do SNV.' using errcode = '42501';
  end if;
  select p.tenant_id into v_tenant
    from public.projeto p
   where p.id = p_projeto and p.tenant_id = (select public.current_tenant_id())
     and p.id in (select public.pode_escrever_projeto_ids());
  if v_tenant is null then
    raise exception 'Concessão fora do seu cliente.' using errcode = '42501';
  end if;

  perform pg_advisory_xact_lock(hashtextextended('eixo_snv_corrigir:' || p_projeto::text, 0));

  begin
    v_res := public.eixo_snv_corrigir_executar(p_projeto, v_tenant, coalesce(p_gravar, false));
    if coalesce(p_gravar, false) then
      insert into public.auditoria (tenant_id, project_id, user_id, acao, entidade_tipo, entidade_id, antes, depois)
      values (v_tenant, p_projeto, auth.uid(), 'EVENTO', 'eixo', p_projeto, '{}'::jsonb,
              jsonb_build_object('evento', 'snv_corrigido') || (v_res - 'revisao' - 'inclinacao_por_trecho'));
    else
      raise exception '%', v_res::text using errcode = 'EV001';
    end if;
  exception when sqlstate 'EV001' then
    get stacked diagnostics v_msg = message_text;
    v_res := v_msg::jsonb;
  end;
  return v_res;
end;
$$;

revoke all on function public.eixo_snv_corrigir(uuid, boolean) from public, anon;
grant execute on function public.eixo_snv_corrigir(uuid, boolean) to authenticated;

-- A virada passa a corrigir o trecho e o km do SNV dos marcos novos logo depois de trocá-los (mesmo resultado no ensaio e na gravação). O resto é o da 0212.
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
    v_res := v_res || jsonb_build_object('snv_corrigido',
      public.eixo_snv_corrigir_executar(p_projeto, v_tenant, false) - 'inclinacao_por_trecho');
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
