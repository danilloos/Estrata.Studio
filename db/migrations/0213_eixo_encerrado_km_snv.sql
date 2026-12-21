-- Eixo encerrado e km do SNV dos marcos novos (retornos e obras de arte entram neste mesmo arquivo nas fatias seguintes).
--
-- 1. Eixo encerrado: depois da virada o eixo antigo fica na tabela com `vig_fim` preenchido, e três funções ainda aceitavam o id dele (recarregar o perfil,
--    a conferência do greide, o contexto da topografia). Passam a recusar com 23514 ("Este eixo foi encerrado em dd/mm/aaaa..."). Só mudou isso; o resto
--    dos corpos é o da 0206 (`fn_greide_conferir`, `cadastro_carregar_perfil`) e da 0207 (`fn_topografia_contexto`). Mesmas assinaturas e mesmos acessos.
-- 2. Km do SNV dos marcos novos: a virada (0212) herda o trecho do marco antigo mais perto sem olhar a UF (a ponta de um eixo pode ficar com o trecho do
--    eixo vizinho de outra UF) e, junto à troca de trecho, repete o km do SNV em 2 a 4 marcos seguidos (platô). `eixo_snv_corrigir_executar` refaz só
--    `trecho_snv` e `km_snv` desses marcos: o marco da ponta recebe o trecho do vizinho do MESMO eixo e o km do SNV extrapolado dele; o do platô refaz o km
--    do SNV pelo vizinho do mesmo trecho; o km do SNV continua além do fim do trecho (decisão do dono); só a conta abaixo de zero ou sem vizinho não corrige e vai para
--    revisão. `eixo_virar` passa a chamá-la depois da virada (viradas futuras saem certas). `eixo_snv_corrigir` é a entrada única para os marcos já gravados:
--    o modo conferir (padrão) faz tudo e desfaz; o modo gravar é só do administrador do cliente, regenera `eixo_snv` e recarrega o perfil dos eixos tocados.
--    A função aborta (P0001) se achar mais de 2 000 marcos para corrigir.
-- 3. Busca do km por ponto (`fn_topografia_km_por_ponto`) pelos 4 marcos mais próximos, pelo índice, em vez da janela de 1250 m (mesmo resultado, cerca de 10 vezes mais rápida).
-- 4. Retornos: tabela `eixo_retorno` (limite de 30 a 100 m por trecho de rodovia, padrão 45) e `cadastro_retornos_gravar`.
-- 5. Topografia: `fn_topografia_avaliar` devolve `limite_aplicado_m` (o do retorno quando o ponto cai nele) e `cadastro_topografia_gravar` o guarda em `eixo_perfil.limite_m`.
-- 6. Obras de arte: tabela `obra_arte` (tipo ponte, viaduto ou passarela, km inicial e final no km da concessão, nome e extensão do inventário `extensao_m`; ponte e viaduto exigem os dois),
--    `cadastro_obras_arte_gravar` (carga por lote, só o administrador do cliente) e `cadastro_perfil_obras` (as obras do trecho em km SNV, com nome e extensão, para a barra do
--    perfil e o rótulo; eixo encerrado é recusado como nas outras funções).
-- 7. Terreno primitivo: a carga da topografia (`cadastro_topografia_gravar`) deixa de apagar e de trocar. Só acrescenta a linha cujo km SNV ainda não existe no eixo; ponto que cai num km já
--    gravado é descartado (as linhas antigas não mudam). O retorno ganha `acrescentados` e `ja_existentes` (`substituidos` fica, sempre 0); `cadastro_topografia_conferir` ganha a coluna
--    `ja_existe` por ponto. TRAVA no banco (gatilho `trg_eixo_perfil_trava_topografia`): linha `fonte = 'topografia'` não é apagada (salvo na exclusão em cascata do eixo) e não muda de cota, posição,
--    referência, datum, data, precisão, dono nem fonte; só `trecho_snv`, `km`, `desatualizado`, `limite_m` e `atualizado_em` mudam. `fn_topografia_recalcular` é reescrita sem apagar e sem fundir: a
--    linha mais perto do eixo vence a colisão de km e as outras ficam no km antigo, `desatualizado`; se o km antigo de uma delas for o km novo de uma vencedora, o recálculo recusa (23514) e nada muda.
-- 8. Greide sem "Existente": `eixo_greide_piv.cenario` passa a aceitar só PLANEJADO e EXECUTADO (padrão PLANEJADO) e `fn_greide_conferir` recusa EXISTENTE. O cenário do eixo (`eixo.cenario`)
--    não muda. A restrição é validada: se já houver ponto de greide EXISTENTE no banco a migration falha inteira (nada é gravado) e o dono decide o destino desses pontos.
-- A migration só cria e troca funções, cria tabelas vazias e troca a restrição do cenário do greide; nenhum dado é gravado ao aplicá-la.
-- Desfazer: `drop trigger trg_eixo_perfil_trava_topografia on eixo_perfil; drop function fn_eixo_perfil_trava_topografia;` e recriar `fn_topografia_recalcular` como na `0207`; depois `drop function eixo_snv_corrigir, eixo_snv_corrigir_executar, cadastro_retornos_gravar, cadastro_obras_arte_gravar, cadastro_perfil_obras; drop table eixo_retorno, obra_arte;` e recriar `fn_topografia_km_por_ponto`,
-- `fn_topografia_avaliar` (com `drop function` antes, por causa da coluna de saída a mais), `cadastro_topografia_conferir` (com `drop function` antes, por causa da coluna `ja_existe`) e
-- `cadastro_topografia_gravar` como na `0207`, `eixo_virar` como na `0212`, `fn_greide_conferir` e `cadastro_carregar_perfil` como na `0206` e `fn_topografia_contexto` como na `0207`; e voltar o cenário do
-- greide: `alter table eixo_greide_piv drop constraint eixo_greide_piv_cenario_check, alter column cenario set default 'EXISTENTE'` e `add constraint eixo_greide_piv_cenario_check check (cenario in ('EXISTENTE', 'PLANEJADO', 'EXECUTADO'))`.

-- ---------------------------------------------------------------------------
-- 1. Eixo encerrado
-- ---------------------------------------------------------------------------

-- Greide sem "Existente" (item 8 do cabeçalho): o cenário só pode ser PLANEJADO ou EXECUTADO. A mesma recusa vale na função abaixo (`fn_greide_conferir`, usada por gravar e remover ponto).
do $$
declare v_n bigint;
begin
  select count(*) into v_n from public.eixo_greide_piv where cenario = 'EXISTENTE';
  if v_n > 0 then
    raise exception 'Há % ponto(s) de greide no cenário EXISTENTE. O greide passa a aceitar só PLANEJADO e EXECUTADO: reclassifique ou remova esses pontos antes de aplicar esta migration. Nada foi alterado.', v_n
      using errcode = '23514';
  end if;
end $$;

alter table public.eixo_greide_piv alter column cenario set default 'PLANEJADO';
alter table public.eixo_greide_piv drop constraint if exists eixo_greide_piv_cenario_check;
alter table public.eixo_greide_piv add constraint eixo_greide_piv_cenario_check check (cenario in ('PLANEJADO', 'EXECUTADO'));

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
  if p_cenario is null or p_cenario not in ('PLANEJADO', 'EXECUTADO') then
    raise exception 'Cenário inválido: use PLANEJADO ou EXECUTADO.' using errcode = '22023';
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
              else round(a.snv + sign(sl.inclinacao)::integer * (t.km - a.km), 3) end as calc
    from _sc_k t
    left join lateral (select k.id, k.trecho, k.snv, k.km from _sc_k k
                        where t.tipo <> 'empate' and k.ek = t.ek and k.tipo is null and k.snv is not null and k.trecho is not null
                          and (t.tipo = 'estrangeiro' or k.trecho = t.trecho)
                        order by abs(k.km - t.km), k.km limit 1) a on true
    left join lateral (select regr_slope(k.snv::float8, k.km::float8) as inclinacao from _sc_k k
                        where k.ek = t.ek and k.trecho = a.trecho and k.tipo is null and k.snv is not null) sl on true
   where t.tipo is not null;

  alter table _sc_alvo add column motivo text, add column corrigir boolean, add column mudou_trecho boolean, add column mudou_km boolean;
  update _sc_alvo a
     set motivo = case when a.tipo = 'empate' then 'trecho com marcos em mais de um eixo, sem eixo dono'
                       when a.calc is null then 'sem âncora no trecho'
                       when a.calc < 0 then 'km do SNV calculado abaixo de zero'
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

-- ---------------------------------------------------------------------------
-- 3. Km de um ponto pelas coordenadas: os 4 marcos mais perto, não a janela de 1250 m
-- ---------------------------------------------------------------------------

-- Mesma conta e mesmo resultado da 0207 (aresta de até 0,2 km mais perto, até 1000 m, desempate pelo menor km inicial). O que muda é só onde se
-- procura: em vez de ler toda aresta cujo marco inicial está a até 1250 m (com 20 m entre marcos, cerca de 125 arestas e uma distância em esfera
-- para cada uma, a cada ponto), pega os 4 marcos mais perto da rodovia e UF pelo índice de `malha_marco.geom` (ordem `<->`, como a 0212) e olha as
-- arestas que começam neles e as que começam no marco anterior a cada um (a aresta que termina no marco). No máximo 8 arestas por ponto.
-- Sem aresta por perto (mais de 1000 m): nenhuma linha. `security invoker`: a RLS decide.
create or replace function public.fn_topografia_km_por_ponto(p_projeto uuid, p_rodovia text, p_uf text, p_pt geometry)
returns table (km numeric, distancia_m double precision)
language sql stable security invoker
set search_path to 'public', 'extensions'
as $$
  with perto as (
    select m.km
      from public.malha_marco m
     where m.projeto_id = p_projeto and m.rodovia = p_rodovia and m.uf = p_uf
     order by m.geom <-> p_pt
     limit 4),
  inicio as (
    select km from perto
    union
    select (select z.km from public.malha_marco z
             where z.projeto_id = p_projeto and z.rodovia = p_rodovia and z.uf = p_uf and z.km < perto.km
             order by z.km desc limit 1)
      from perto)
  select round(x.ka + x.t::numeric * (x.kb - x.ka), 3), x.d
    from (
      select e.ka, e.kb, ST_LineLocatePoint(e.l, p_pt) as t, ST_Distance(e.l::geography, p_pt::geography) as d
        from (
          select a.km as ka, b.km as kb, ST_MakeLine(a.geom, b.geom) as l
            from public.malha_marco a
            join inicio i on i.km = a.km
           cross join lateral (
             select n.km, n.geom from public.malha_marco n
              where n.projeto_id = a.projeto_id and n.rodovia = a.rodovia and n.km > a.km
              order by n.km limit 1) b
           where a.projeto_id = p_projeto and a.rodovia = p_rodovia and a.uf = p_uf
             and b.km - a.km <= 0.2 and not ST_Equals(a.geom, b.geom)) e
       order by ST_Distance(e.l::geography, p_pt::geography), e.ka
       limit 1) x
   where x.d <= 1000
$$;

revoke all on function public.fn_topografia_km_por_ponto(uuid, text, text, geometry) from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- 4. Retornos: trechos da rodovia onde o limite de distância ao eixo é maior
-- ---------------------------------------------------------------------------

-- Dentro de um retorno ou alça o ponto levantado pode ficar mais longe do eixo que o limite padrão (30 m). `eixo_retorno` guarda, por concessão, o trecho
-- (rodovia e km da concessão, o de `malha_marco.km`) e o limite que vale ali (30 a 100 m, padrão 45). Só estrutura: a lista entra pela função
-- `cadastro_retornos_gravar`. Padrão de acesso de `eixo_virada` (0212): leitura por RLS, nenhuma política permissiva de escrita.
create table if not exists public.eixo_retorno (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenant(id) on delete cascade,
  projeto_id uuid not null references public.projeto(id) on delete cascade,
  rodovia text not null,
  km_inicial numeric(10,3) not null,
  km_final numeric(10,3) not null,
  limite_m numeric(6,1) not null default 45,
  observacao text,
  criado_em timestamptz not null default now(),
  criado_por uuid,
  constraint eixo_retorno_km_check check (km_final > km_inicial),
  constraint eixo_retorno_limite_check check (limite_m between 30 and 100),
  constraint eixo_retorno_uk unique (projeto_id, rodovia, km_inicial)
);

alter table public.eixo_retorno enable row level security;

revoke all on public.eixo_retorno from anon;
revoke all on public.eixo_retorno from authenticated;
grant select on public.eixo_retorno to authenticated;

drop policy if exists eixo_retorno_select on public.eixo_retorno;
create policy eixo_retorno_select on public.eixo_retorno for select
  using (tenant_id = (select public.current_tenant_id()) and projeto_id in (select public.user_project_ids()));

drop policy if exists leitor_sem_escrita_ins on public.eixo_retorno;
create policy leitor_sem_escrita_ins on public.eixo_retorno as restrictive for insert to authenticated
  with check (projeto_id in (select public.pode_escrever_projeto_ids()));
drop policy if exists leitor_sem_escrita_upd on public.eixo_retorno;
create policy leitor_sem_escrita_upd on public.eixo_retorno as restrictive for update to authenticated using (false) with check (false);
drop policy if exists leitor_sem_escrita_del on public.eixo_retorno;
create policy leitor_sem_escrita_del on public.eixo_retorno as restrictive for delete to authenticated
  using (projeto_id in (select public.pode_escrever_projeto_ids()));

-- Troca TODOS os retornos da concessão pela lista (lista vazia apaga todos). Cada item de `p_trechos`: {"rodovia": "...", "km_inicial": n, "km_final": n,
-- "limite_m": n (opcional, de 30 a 100, padrão 45), "observacao": "..." (opcional, até 200 caracteres)}. Só o administrador do cliente, na concessão do
-- cliente e com escrita (42501); justificativa de 5 a 500 caracteres (22023, 22001). Lote malformado recusa tudo (23514, itens no `detail`): item que não é
-- objeto, campo ausente ou fora do tipo, km final menor ou igual ao inicial, limite fora de 30 a 100, rodovia que não existe nos marcos da concessão, dois itens
-- com a mesma rodovia e km inicial. `p_gravar` falso (padrão) só confere e devolve as contagens. Gravar deixa em `auditoria` o resumo (total e hash da lista),
-- nunca a lista.
create or replace function public.cadastro_retornos_gravar(
  p_projeto uuid, p_trechos jsonb, p_justificativa text, p_gravar boolean default false)
returns jsonb
language plpgsql security definer
set search_path to 'public', 'extensions'
as $$
#variable_conflict use_column
declare
  v_just text := nullif(btrim(coalesce(p_justificativa, ''), E' \t\r\n'), '');
  v_tenant uuid;
  v_erros jsonb;
  v_n integer;
  v_total integer;
  v_antes integer;
begin
  if not (select public.is_tenant_admin()) then
    raise exception 'Sem permissão para os retornos da concessão.' using errcode = '42501';
  end if;
  select p.tenant_id into v_tenant
    from public.projeto p
   where p.id = p_projeto and p.tenant_id = (select public.current_tenant_id())
     and p.id in (select public.user_project_ids())
     and p.id in (select public.pode_escrever_projeto_ids());
  if v_tenant is null then
    raise exception 'Concessão fora do seu cliente ou sem permissão de escrita.' using errcode = '42501';
  end if;
  if v_just is null or char_length(v_just) < 5 then
    raise exception 'A justificativa é obrigatória (mínimo de 5 caracteres).' using errcode = '22023';
  end if;
  if char_length(v_just) > 500 then
    raise exception 'A justificativa passa de 500 caracteres.' using errcode = '22001';
  end if;
  if p_trechos is null or jsonb_typeof(p_trechos) <> 'array' then
    raise exception 'Informe a lista de retornos (vazia para apagar todos).' using errcode = '22023';
  end if;
  if jsonb_array_length(p_trechos) > 2000 then
    raise exception 'A lista passa de 2000 retornos.' using errcode = '22023';
  end if;

  with l as (select o.ord::integer as indice, o.v from jsonb_array_elements(p_trechos) with ordinality o(v, ord)),
  p as (
    select l.indice, jsonb_typeof(l.v) = 'object' as objeto,
           case when jsonb_typeof(l.v -> 'rodovia') = 'string' then btrim(l.v ->> 'rodovia') end as rodovia,
           case when jsonb_typeof(l.v -> 'km_inicial') = 'number' then (l.v ->> 'km_inicial')::numeric end as ki,
           case when jsonb_typeof(l.v -> 'km_final') = 'number' then (l.v ->> 'km_final')::numeric end as kf,
           (l.v ? 'limite_m') as tem_lim,
           case when jsonb_typeof(l.v -> 'limite_m') = 'number' then (l.v ->> 'limite_m')::numeric end as lim,
           (l.v ? 'observacao' and jsonb_typeof(l.v -> 'observacao') <> 'null') as tem_obs,
           l.v -> 'observacao' as obs
      from l),
  x as (
    select indice, 'item não é um objeto' as motivo from p where not objeto
    union all select indice, 'rodovia ausente ou vazia' from p where objeto and coalesce(rodovia, '') = ''
    union all select indice, 'rodovia não existe nos marcos da concessão' from p
     where rodovia <> '' and not exists (select 1 from public.malha_marco m where m.projeto_id = p_projeto and m.rodovia = p.rodovia)
    union all select indice, 'km_inicial ausente, não numérico ou fora da faixa' from p where objeto and (ki is null or ki not between 0 and 9999999)
    union all select indice, 'km_final ausente, não numérico ou fora da faixa' from p where objeto and (kf is null or kf not between 0 and 9999999)
    union all select indice, 'km_final tem de ser maior que km_inicial' from p where ki is not null and kf is not null and kf <= ki
    union all select indice, 'limite_m tem de ser um número de 30 a 100' from p where tem_lim and (lim is null or lim not between 30 and 100)
    union all select indice, 'observacao tem de ser texto de até 200 caracteres' from p
     where tem_obs and (jsonb_typeof(obs) <> 'string' or char_length(obs #>> '{}') > 200)
    union all select indice, 'mesma rodovia e km_inicial de outro item' from p
     where rodovia <> '' and ki is not null and exists (select 1 from p q where q.rodovia = p.rodovia and q.ki = p.ki and q.indice <> p.indice))
  select coalesce(jsonb_agg(jsonb_build_object('indice', x.indice, 'motivo', x.motivo) order by x.indice, x.motivo), '[]'::jsonb)
    into v_erros from x;

  if jsonb_array_length(v_erros) > 0 then
    v_n := jsonb_array_length(v_erros);
    raise exception 'Retornos inválidos; nada foi gravado. %',
      (select string_agg(format('item %s: %s', t.x ->> 'indice', t.x ->> 'motivo'), '; ')
         from (select x from jsonb_array_elements(v_erros) x limit 10) t)
      || case when v_n > 10 then format(' (e mais %s)', v_n - 10) else '' end
      using errcode = '23514', detail = (select coalesce(jsonb_agg(t.x), '[]'::jsonb) from (select x from jsonb_array_elements(v_erros) x limit 200) t)::text;
  end if;

  v_total := jsonb_array_length(p_trechos);
  select count(*) into v_antes from public.eixo_retorno where projeto_id = p_projeto;
  if not coalesce(p_gravar, false) then
    return jsonb_build_object('total', v_total, 'gravados', 0, 'substituidos', v_antes);
  end if;

  perform pg_advisory_xact_lock(hashtextextended('eixo_retorno:' || p_projeto::text, 0));
  delete from public.eixo_retorno where projeto_id = p_projeto;
  insert into public.eixo_retorno (tenant_id, projeto_id, rodovia, km_inicial, km_final, limite_m, observacao, criado_por)
  select v_tenant, p_projeto, btrim(o.v ->> 'rodovia'), (o.v ->> 'km_inicial')::numeric, (o.v ->> 'km_final')::numeric,
         coalesce((o.v ->> 'limite_m')::numeric, 45), nullif(btrim(o.v ->> 'observacao'), ''), auth.uid()
    from jsonb_array_elements(p_trechos) o(v);

  insert into public.auditoria (tenant_id, project_id, user_id, acao, entidade_tipo, entidade_id, antes, depois)
  values (v_tenant, p_projeto, auth.uid(), 'EVENTO', 'eixo_retorno', p_projeto,
          jsonb_build_object('retornos_anteriores', v_antes),
          jsonb_build_object('evento', 'retornos_gravados', 'justificativa', v_just, 'total', v_total,
                             'hash_lista', encode(sha256(convert_to(p_trechos::text, 'UTF8')), 'hex')));

  return jsonb_build_object('total', v_total, 'gravados', v_total, 'substituidos', v_antes);
end;
$$;

revoke all on function public.cadastro_retornos_gravar(uuid, jsonb, text, boolean) from public, anon;
grant execute on function public.cadastro_retornos_gravar(uuid, jsonb, text, boolean) to authenticated;

-- ---------------------------------------------------------------------------
-- 5. Topografia: limite maior dentro do retorno
-- ---------------------------------------------------------------------------

-- Igual à 0207, com uma coluna a mais na saída: `limite_aplicado_m`, o limite que valeu para o ponto. É o `p_limite_m` (padrão 30 m) ou, se o km da concessão do ponto
-- cai dentro de um retorno da rodovia, o maior limite entre os dois. A frase de recusa cita o limite aplicado e, em retorno, diz "dentro de retorno".
-- Mudou a lista de colunas de saída, então a função é apagada e criada de novo (só `conferir` e `gravar` a chamam, por nome de coluna).
drop function if exists public.fn_topografia_avaliar(uuid, text, text, jsonb, integer, text, numeric);
create function public.fn_topografia_avaliar(
  p_projeto uuid, p_rodovia text, p_uf text, p_pontos jsonb, p_fuso integer, p_hemisferio text, p_limite_m numeric)
returns table (indice integer, cota numeric, ponto geometry, km_conc numeric, trecho_snv text, km_snv numeric,
               distancia_m numeric, aceito boolean, motivo text, limite_aplicado_m numeric)
language plpgsql stable security invoker
set search_path to 'public', 'extensions'
as $$
#variable_conflict use_column
declare
  v_hem text := upper(btrim(coalesce(p_hemisferio, '')));
  v_srid integer;
  v_erros jsonb;
  v_n integer;
begin
  if v_hem not in ('S', 'N') then
    raise exception 'Hemisfério inválido (use S ou N).' using errcode = '22023';
  end if;
  if p_fuso is null or (v_hem = 'S' and p_fuso not between 18 and 25) or (v_hem = 'N' and p_fuso not between 18 and 22) then
    raise exception 'Fuso UTM inválido para o hemisfério %.', v_hem using errcode = '22023';
  end if;
  if p_limite_m is null or p_limite_m <= 0 or p_limite_m > 1000 then
    raise exception 'O limite de distância ao eixo deve ficar entre 0 e 1000 m.' using errcode = '22023';
  end if;
  if p_pontos is null or jsonb_typeof(p_pontos) <> 'array' or jsonb_array_length(p_pontos) = 0 then
    raise exception 'Informe ao menos um ponto.' using errcode = '22023';
  end if;
  if jsonb_array_length(p_pontos) > 100000 then
    raise exception 'O lote passa de 100000 pontos.' using errcode = '22023';
  end if;
  v_srid := case v_hem when 'S' then 31960 + p_fuso else 31954 + p_fuso end;

  with l as (select o.ord::integer as indice, o.v from jsonb_array_elements(p_pontos) with ordinality o(v, ord)),
  p as (
    select l.indice, jsonb_typeof(l.v) = 'object' as objeto,
           case when jsonb_typeof(l.v -> 'n') = 'number' then (l.v ->> 'n')::numeric end as n,
           case when jsonb_typeof(l.v -> 'e') = 'number' then (l.v ->> 'e')::numeric end as e,
           case when jsonb_typeof(l.v -> 'cota') = 'number' then (l.v ->> 'cota')::numeric end as cota
      from l),
  x as (
    select indice, 'item não é um objeto' as motivo from p where not objeto
    union all
    select indice, 'n (norte) ausente ou não numérico' from p where objeto and n is null
    union all
    select indice, 'e (leste) ausente ou não numérico' from p where objeto and e is null
    union all
    select indice, 'cota ausente ou não numérica' from p where objeto and cota is null
    union all
    select indice, 'n (norte) fora da faixa UTM' from p
     where n is not null and not (case v_hem when 'S' then n between 6000000 and 10000000 else n between 0 and 1200000 end)
    union all
    select indice, 'e (leste) fora da faixa UTM' from p where e is not null and e not between 100000 and 900000
    union all
    select indice, 'cota fora do limite' from p where cota is not null and abs(cota) > 99999.999)
  select coalesce(jsonb_agg(jsonb_build_object('indice', x.indice, 'motivo', x.motivo) order by x.indice, x.motivo), '[]'::jsonb)
    into v_erros from x;

  if jsonb_array_length(v_erros) > 0 then
    v_n := jsonb_array_length(v_erros);
    raise exception 'Pontos inválidos; nada foi gravado. %',
      (select string_agg(format('ponto %s: %s', t.x ->> 'indice', t.x ->> 'motivo'), '; ')
         from (select x from jsonb_array_elements(v_erros) x limit 10) t)
      || case when v_n > 10 then format(' (e mais %s)', v_n - 10) else '' end
      using errcode = '23514', detail = (select coalesce(jsonb_agg(t.x), '[]'::jsonb) from (select x from jsonb_array_elements(v_erros) x limit 200) t)::text;
  end if;

  return query
  with l as (select o.ord::integer as indice, o.v from jsonb_array_elements(p_pontos) with ordinality o(v, ord)),
  p as (
    select l.indice, round((l.v ->> 'cota')::numeric, 3) as cota,
           ST_Transform(ST_SetSRID(ST_MakePoint(((l.v ->> 'e')::numeric)::float8, ((l.v ->> 'n')::numeric)::float8), v_srid), 4326) as pt
      from l),
  r as (
    select p.indice, p.cota, p.pt, k.km as km_conc, k.distancia_m as dist
      from p left join lateral public.fn_topografia_km_por_ponto(p_projeto, p_rodovia, p_uf, p.pt) k on true),
  s as (
    select r.*, z.trecho_snv as trecho, z.km_snv as kms, rt.lim as lim_retorno
      from r
      left join lateral public.fn_topografia_km_snv(p_projeto, p_rodovia, r.km_conc) z on r.km_conc is not null
      left join lateral (
        select max(q.limite_m) as lim from public.eixo_retorno q
         where q.projeto_id = p_projeto and q.rodovia = p_rodovia
           and q.km_inicial <= r.km_conc and q.km_final >= r.km_conc) rt on r.km_conc is not null),
  t as (
    select s.*, greatest(p_limite_m, coalesce(s.lim_retorno, 0)) as lim,
           case when s.km_conc is null then 'fora da malha: nenhum trecho de marcos da rodovia a menos de 1000 m'
                when s.dist > greatest(p_limite_m, coalesce(s.lim_retorno, 0))
                  then format('a %s m do eixo (limite %s m%s)', round(s.dist::numeric, 1), trim_scale(greatest(p_limite_m, coalesce(s.lim_retorno, 0))),
                              case when s.lim_retorno > p_limite_m then ', dentro de retorno' else '' end)
                when s.kms is null then 'sem km SNV neste ponto (marco sem trecho SNV)' end as m0
      from s)
  select t.indice, t.cota, t.pt, t.km_conc, t.trecho, t.kms, round(t.dist::numeric, 1), (t.m0 is null), t.m0, t.lim
    from t
   order by t.indice;
end;
$$;

revoke all on function public.fn_topografia_avaliar(uuid, text, text, jsonb, integer, text, numeric) from public, anon, authenticated;

-- Conferência da 0207 com uma coluna a mais na saída: `ja_existe` (o ponto é aceito e o trecho e km SNV dele já têm linha `topografia` no eixo; a gravação o descarta, por causa do terreno
-- primitivo). Só leitura, mesmos erros da gravação (menos a justificativa). Mudou a lista de colunas de saída, então a função é apagada e criada de novo; mesmos acessos.
drop function if exists public.cadastro_topografia_conferir(uuid, uuid, jsonb, integer, text, numeric);
create function public.cadastro_topografia_conferir(
  p_projeto_id uuid, p_eixo_id uuid, p_pontos jsonb, p_fuso integer, p_hemisferio text, p_limite_m numeric default 30)
returns table (indice integer, km_conc numeric, km_snv numeric, trecho_snv text, distancia_m numeric, aceito boolean, motivo text, ja_existe boolean)
language plpgsql stable security definer
set search_path to 'public', 'extensions'
as $$
#variable_conflict use_column
declare v_c record;
begin
  select * into v_c from public.fn_topografia_contexto(p_projeto_id, p_eixo_id, false);
  return query
  select a.indice, a.km_conc, a.km_snv, a.trecho_snv, a.distancia_m, a.aceito, a.motivo,
         (a.aceito and exists (select 1 from public.eixo_perfil p
                                where p.eixo_id = p_eixo_id and p.fonte = 'topografia' and p.trecho_snv = a.trecho_snv and p.km = a.km_snv))
    from public.fn_topografia_avaliar(v_c.projeto_id, v_c.rodovia, v_c.uf, p_pontos, p_fuso, p_hemisferio, p_limite_m) a
   order by a.indice;
end;
$$;

revoke all on function public.cadastro_topografia_conferir(uuid, uuid, jsonb, integer, text, numeric) from public, anon;
grant execute on function public.cadastro_topografia_conferir(uuid, uuid, jsonb, integer, text, numeric) to authenticated;

-- Igual à 0207, com três trocas. (1) A linha do perfil guarda em `limite_m` o limite que valeu para o ponto escolhido (sem isso, um ponto aceito a 40 m dentro do
-- retorno viraria `desatualizado` no primeiro recálculo, que compara com `limite_m`), e o resumo ganha `em_retorno` (aceitos com limite aplicado maior que
-- `p_limite_m`), no retorno e em `auditoria`. (2) TERRENO PRIMITIVO: a carga não apaga mais as linhas `topografia` do eixo; só acrescenta a linha cujo trecho e km SNV ainda não
-- existem no eixo. Ponto aceito que cai num km já gravado é descartado (a linha antiga não muda); pontos do mesmo lote no mesmo km ainda viram uma linha com a média das cotas, se
-- esse km é novo. O retorno ganha `acrescentados` (linhas novas, igual a `gravados`) e `ja_existentes` (km já gravados que o lote repetiu, contados por linha, não por ponto);
-- `substituidos` continua no retorno e é sempre 0. Lote com todos os km já gravados não é erro (acrescenta 0). (3) A auditoria ganha `acrescentados` e `ja_existentes`.
-- Mesma assinatura e mesmos acessos.
create or replace function public.cadastro_topografia_gravar(
  p_projeto_id uuid, p_eixo_id uuid, p_pontos jsonb, p_fuso integer, p_hemisferio text, p_justificativa text,
  p_fonte_ref text, p_datum_vertical text, p_dt_levantamento date, p_limite_m numeric default 30)
returns jsonb
language plpgsql security definer
set search_path to 'public', 'extensions'
as $$
declare
  v_c record;
  v_just text := nullif(btrim(coalesce(p_justificativa, ''), E' \t\r\n'), '');
  v_ref text := nullif(btrim(coalesce(p_fonte_ref, ''), E' \t\r\n'), '');
  v_datum text := nullif(btrim(coalesce(p_datum_vertical, ''), E' \t\r\n'), '');
  v_antes integer;
  v_total integer;
  v_aceitos integer;
  v_grav integer;
  v_mediados integer;
  v_emmedia integer;
  v_emretorno integer;
  v_jaexiste integer;
  v_lista jsonb;
  v_rec integer;
begin
  select * into v_c from public.fn_topografia_contexto(p_projeto_id, p_eixo_id, true);
  if v_just is null or char_length(v_just) < 5 then
    raise exception 'A justificativa é obrigatória (mínimo de 5 caracteres).' using errcode = '22023';
  end if;
  if char_length(v_just) > 500 then
    raise exception 'A justificativa passa de 500 caracteres.' using errcode = '22001';
  end if;
  if v_ref is null or char_length(v_ref) > 200 then
    raise exception 'Informe a referência do arquivo (nome e hash, até 200 caracteres).' using errcode = '22023';
  end if;
  if char_length(coalesce(v_datum, '')) > 60 then
    raise exception 'O datum vertical passa de 60 caracteres.' using errcode = '22023';
  end if;
  if p_dt_levantamento is not null and p_dt_levantamento > current_date then
    raise exception 'A data do levantamento está no futuro.' using errcode = '22023';
  end if;

  -- mesma trava da recarga do perfil: a gravação e o recálculo do km não correm juntos no mesmo eixo
  perform pg_advisory_xact_lock(hashtextextended('perfil:' || p_eixo_id::text, 0));

  select count(*) into v_antes from public.eixo_perfil where eixo_id = p_eixo_id and fonte = 'topografia';

  with a as materialized (
    select x.*, (x.aceito and exists (select 1 from public.eixo_perfil p
                                       where p.eixo_id = p_eixo_id and p.fonte = 'topografia' and p.trecho_snv = x.trecho_snv and p.km = x.km_snv)) as ja
      from public.fn_topografia_avaliar(v_c.projeto_id, v_c.rodovia, v_c.uf, p_pontos, p_fuso, p_hemisferio, p_limite_m) x),
  ins as (
    insert into public.eixo_perfil (tenant_id, projeto_id, eixo_id, trecho_snv, km, cota_m, fonte, fonte_ref, dt_levantamento,
                                    datum_vertical, ponto, limite_m)
    select v_c.tenant_id, v_c.projeto_id, p_eixo_id, a.trecho_snv, a.km_snv, round(avg(a.cota), 3), 'topografia', v_ref,
           p_dt_levantamento, v_datum, (array_agg(a.ponto order by a.distancia_m, a.indice))[1],
           (array_agg(a.limite_aplicado_m order by a.distancia_m, a.indice))[1]
      from a where a.aceito and not a.ja
     group by a.trecho_snv, a.km_snv
    returning 1)
  select (select count(*) from a), (select count(*) from a where a.aceito), (select count(*) from ins),
         (select count(*) from (select 1 from a where a.aceito and not a.ja group by a.trecho_snv, a.km_snv having count(*) > 1) z),
         (select coalesce(sum(c), 0) from (select count(*) as c from a where a.aceito and not a.ja group by a.trecho_snv, a.km_snv having count(*) > 1) z),
         (select count(*) from a where a.aceito and a.limite_aplicado_m > p_limite_m),
         (select count(*) from (select 1 from a where a.ja group by a.trecho_snv, a.km_snv) z),
         (select coalesce(jsonb_agg(jsonb_build_object('indice', r.indice, 'motivo', r.motivo, 'distancia_m', r.distancia_m)
                                    order by r.indice), '[]'::jsonb)
            from (select a.indice, a.motivo, a.distancia_m from a where not a.aceito order by a.indice limit 1000) r)
    into v_total, v_aceitos, v_grav, v_mediados, v_emmedia, v_emretorno, v_jaexiste, v_lista;
  v_rec := v_total - v_aceitos;

  if v_aceitos = 0 then
    raise exception 'Nenhum ponto foi aceito; nada foi gravado. %',
      (select string_agg(format('ponto %s: %s', t.x ->> 'indice', t.x ->> 'motivo'), '; ')
         from (select x from jsonb_array_elements(v_lista) x limit 5) t)
      using errcode = '23514', detail = (select coalesce(jsonb_agg(t.x), '[]'::jsonb) from (select x from jsonb_array_elements(v_lista) x limit 200) t)::text;
  end if;

  insert into public.auditoria (tenant_id, project_id, user_id, acao, entidade_tipo, entidade_id, antes, depois)
  values (v_c.tenant_id, v_c.projeto_id, auth.uid(), 'EVENTO', 'eixo_perfil', p_eixo_id,
          jsonb_build_object('pontos_topografia_anteriores', v_antes),
          jsonb_build_object('evento', 'topografia_gravada', 'justificativa', v_just, 'fonte_ref', v_ref,
                             'hash_pontos', encode(sha256(convert_to(p_pontos::text, 'UTF8')), 'hex'),
                             'total', v_total, 'aceitos', v_aceitos, 'gravados', v_grav, 'acrescentados', v_grav, 'ja_existentes', v_jaexiste, 'recusados', v_rec,
                             'mediados', v_mediados, 'pontos_em_media', v_emmedia, 'em_retorno', v_emretorno, 'limite_m', p_limite_m,
                             'fuso', p_fuso, 'hemisferio', upper(btrim(p_hemisferio)), 'datum_vertical', v_datum,
                             'dt_levantamento', p_dt_levantamento));

  return jsonb_build_object('total', v_total, 'aceitos', v_aceitos, 'gravados', v_grav, 'acrescentados', v_grav, 'ja_existentes', v_jaexiste, 'recusados', v_rec,
                            'mediados', v_mediados, 'pontos_em_media', v_emmedia, 'em_retorno', v_emretorno, 'substituidos', 0,
                            'recusados_lista', v_lista, 'recusados_lista_cortada', v_rec > jsonb_array_length(v_lista));
end;
$$;

revoke all on function public.cadastro_topografia_gravar(uuid, uuid, jsonb, integer, text, text, text, text, date, numeric) from public, anon;
grant execute on function public.cadastro_topografia_gravar(uuid, uuid, jsonb, integer, text, text, text, text, date, numeric) to authenticated;

-- ---------------------------------------------------------------------------
-- 5b. Terreno primitivo travado: recálculo do km sem apagar nem fundir, e gatilho de trava
-- ---------------------------------------------------------------------------

-- Refaz o trecho e o km SNV de cada linha `topografia` do eixo pela coordenada guardada, com os marcos de agora. NÃO apaga, NÃO funde e NÃO mexe na cota.
-- Linha "em dia" = tem km e a distância ao eixo cabe no limite com que foi aceita. Entre as em dia que passam a cair no mesmo (trecho, km), vence a mais perto do eixo
-- (empate: menor id): ela recebe o trecho e o km novos e `desatualizado = false`. Todas as outras (fora do limite, sem km, ou perdedoras) ficam com o trecho e o km antigos
-- e `desatualizado = true`. Se uma linha que mantém o km antigo cair no mesmo (trecho, km) de uma vencedora, a função recusa tudo (23514) e nada muda.
-- A chave única (eixo, fonte, trecho, km) não é adiável: as linhas que mudam de km passam antes por uma faixa provisória (km + 5 000 000, fora do uso; a coluna é numeric(10,3)).
-- Só as linhas que mudam de fato são atualizadas (então `atualizado_em` só muda nelas). Quem chama já tem a trava do eixo. Devolve quantas linhas ficaram `desatualizado`.
create or replace function public.fn_topografia_recalcular(p_eixo uuid)
returns integer
language plpgsql security definer
set search_path to 'public', 'extensions'
as $$
declare
  v_eixo record;
  v_plano jsonb;
  v_dup record;
  v_desat integer;
begin
  select e.projeto_id, e.rodovia, e.uf into v_eixo from public.eixo e where e.id = p_eixo;
  if not found or not exists (select 1 from public.eixo_perfil where eixo_id = p_eixo and fonte = 'topografia') then
    return 0;
  end if;

  select coalesce(jsonb_agg(to_jsonb(z)), '[]'::jsonb) into v_plano
    from (
      with o as (
        select p.id, p.trecho_snv as t0, p.km as k0, p.desatualizado as d0, s.trecho_snv as t, s.km_snv as k, kk.distancia_m as d,
               coalesce(s.trecho_snv is not null and s.km_snv is not null and kk.distancia_m::numeric <= p.limite_m, false) as ok
          from public.eixo_perfil p
          left join lateral public.fn_topografia_km_por_ponto(v_eixo.projeto_id, v_eixo.rodovia, v_eixo.uf, p.ponto) kk on true
          left join lateral public.fn_topografia_km_snv(v_eixo.projeto_id, v_eixo.rodovia, kk.km) s on kk.km is not null
         where p.eixo_id = p_eixo and p.fonte = 'topografia'),
      g as (select o.id, row_number() over (partition by o.t, o.k order by o.d, o.id) as rn from o where o.ok)
      select o.id, o.t0, o.k0, o.d0,
             case when g.rn = 1 then o.t else o.t0 end as t1,
             case when g.rn = 1 then o.k else o.k0 end as k1,
             (g.rn is distinct from 1) as d1
        from o left join g on g.id = o.id) z;

  select x.t1, x.k1 into v_dup
    from jsonb_to_recordset(v_plano) as x(id uuid, t1 text, k1 numeric)
   group by x.t1, x.k1 having count(*) > 1
   limit 1;
  if found then
    raise exception 'O recálculo deixaria dois pontos medidos do terreno primitivo no mesmo km (trecho %, km %). Nada foi alterado.', v_dup.t1, v_dup.k1
      using errcode = '23514';
  end if;

  update public.eixo_perfil p set km = p.km + 5000000
    from jsonb_to_recordset(v_plano) as x(id uuid, t0 text, k0 numeric, d0 boolean, t1 text, k1 numeric, d1 boolean)
   where p.id = x.id and (x.t1 is distinct from x.t0 or x.k1 is distinct from x.k0);
  update public.eixo_perfil p set trecho_snv = x.t1, km = x.k1, desatualizado = x.d1
    from jsonb_to_recordset(v_plano) as x(id uuid, t0 text, k0 numeric, d0 boolean, t1 text, k1 numeric, d1 boolean)
   where p.id = x.id and (x.t1 is distinct from x.t0 or x.k1 is distinct from x.k0 or x.d1 is distinct from x.d0);

  select count(*) filter (where x.d1) into v_desat
    from jsonb_to_recordset(v_plano) as x(id uuid, d1 boolean);
  return v_desat;
end;
$$;

-- Trava do terreno primitivo: linha `fonte = 'topografia'` de `eixo_perfil` não é apagada e não muda de cota, posição, referência, datum, data, precisão, dono nem fonte
-- (nem entra na fonte `topografia` vinda de outra). Pode mudar: `trecho_snv`, `km`, `desatualizado`, `limite_m` e `atualizado_em` (o recálculo do km). Apagar só vale quando o eixo
-- pai já não existe (exclusão em cascata do eixo ou do cliente). A `malha_cota` e as outras fontes não são travadas.
create or replace function public.fn_eixo_perfil_trava_topografia()
returns trigger
language plpgsql security definer
set search_path to 'public'
as $$
begin
  if tg_op = 'DELETE' then
    if old.fonte = 'topografia' and exists (select 1 from public.eixo where id = old.eixo_id) then
      raise exception 'O terreno primitivo (fonte topografia) é travado: a linha do km % não pode ser apagada.', old.km using errcode = '23514';
    end if;
    return old;
  end if;
  if (old.fonte = 'topografia' or new.fonte = 'topografia')
     and (old.cota_m is distinct from new.cota_m or old.ponto is distinct from new.ponto or old.fonte is distinct from new.fonte
          or old.fonte_ref is distinct from new.fonte_ref or old.dt_levantamento is distinct from new.dt_levantamento
          or old.datum_vertical is distinct from new.datum_vertical or old.precisao_m is distinct from new.precisao_m
          or old.eixo_id is distinct from new.eixo_id or old.tenant_id is distinct from new.tenant_id or old.projeto_id is distinct from new.projeto_id
          or old.id is distinct from new.id or old.criado_em is distinct from new.criado_em) then
    raise exception 'O terreno primitivo (fonte topografia) é travado: a cota, a posição e a origem do ponto do km % não podem ser mudadas. Só o km, o trecho e a marca de desatualizado são recalculados.', old.km
      using errcode = '23514';
  end if;
  return new;
end;
$$;

drop trigger if exists trg_eixo_perfil_trava_topografia on public.eixo_perfil;
create trigger trg_eixo_perfil_trava_topografia before update or delete on public.eixo_perfil
  for each row execute function public.fn_eixo_perfil_trava_topografia();

revoke all on function public.fn_topografia_recalcular(uuid) from public, anon, authenticated;
revoke all on function public.fn_eixo_perfil_trava_topografia() from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- 6. Obras de arte (pontes, viadutos e passarelas) para a barra do perfil
-- ---------------------------------------------------------------------------

-- `obra_arte` guarda, por concessão, rodovia e UF, o trecho de cada obra no km do sistema (o de `malha_marco.km`): tipo, km inicial e final, nome, extensão do inventário
-- (`extensao_m`, em metros, até 2 casas) e a origem do dado. Ponte e viaduto exigem nome e extensão maior que zero; a passarela tem os dois opcionais. Só estrutura: a lista entra pela função `cadastro_obras_arte_gravar` (carga privada). A cota do terreno nunca é alterada; a marca "Ponte" no perfil
-- é calculada na leitura. Padrão de acesso de `eixo_retorno`: leitura por RLS, nenhuma política permissiva de escrita.
create table if not exists public.obra_arte (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenant(id) on delete cascade,
  projeto_id uuid not null references public.projeto(id) on delete cascade,
  rodovia text not null,
  uf text not null,
  tipo text not null,
  km_inicial numeric(10,3) not null,
  km_final numeric(10,3) not null,
  nome text,
  extensao_m numeric(8,2),
  origem text not null default 'carga',
  criado_em timestamptz not null default now(),
  criado_por uuid,
  constraint obra_arte_tipo_check check (tipo in ('ponte', 'viaduto', 'passarela')),
  constraint obra_arte_km_check check (km_final > km_inicial),
  constraint obra_arte_nome_check check (nome is null or char_length(btrim(nome)) between 1 and 120),
  constraint obra_arte_extensao_check check (extensao_m is null or extensao_m > 0),
  constraint obra_arte_ponte_viaduto_check check (tipo = 'passarela' or (nome is not null and extensao_m is not null)),
  constraint obra_arte_origem_check check (char_length(btrim(origem)) between 1 and 60)
);
create unique index if not exists obra_arte_uk on public.obra_arte (projeto_id, rodovia, uf, tipo, km_inicial, km_final, coalesce(nome, ''));
create index if not exists ix_obra_arte_trecho on public.obra_arte (projeto_id, rodovia, uf, km_inicial);

alter table public.obra_arte enable row level security;

revoke all on public.obra_arte from anon;
revoke all on public.obra_arte from authenticated;
grant select on public.obra_arte to authenticated;

drop policy if exists obra_arte_select on public.obra_arte;
create policy obra_arte_select on public.obra_arte for select
  using (tenant_id = (select public.current_tenant_id()) and projeto_id in (select public.user_project_ids()));

drop policy if exists leitor_sem_escrita_ins on public.obra_arte;
create policy leitor_sem_escrita_ins on public.obra_arte as restrictive for insert to authenticated
  with check (projeto_id in (select public.pode_escrever_projeto_ids()));
drop policy if exists leitor_sem_escrita_upd on public.obra_arte;
create policy leitor_sem_escrita_upd on public.obra_arte as restrictive for update to authenticated using (false) with check (false);
drop policy if exists leitor_sem_escrita_del on public.obra_arte;
create policy leitor_sem_escrita_del on public.obra_arte as restrictive for delete to authenticated
  using (projeto_id in (select public.pode_escrever_projeto_ids()));

-- Troca TODAS as obras da concessão pela lista (lista vazia apaga todas). Cada item de `p_obras`: {"rodovia": "...", "uf": "..", "tipo": "ponte" | "viaduto" | "passarela",
-- "km_inicial": n, "km_final": n, "nome": "..." (até 120 caracteres; obrigatório em ponte e viaduto), "extensao_m": n (maior que zero e menor que 1 000 000, com até 2 casas; obrigatório
-- em ponte e viaduto), "origem": "..." (opcional, até 60 caracteres, padrão "carga")}. Só o administrador do
-- cliente, na concessão do cliente e com escrita (42501); justificativa de 5 a 500 caracteres (22023, 22001). Lote malformado recusa tudo (23514, itens no `detail`): item que
-- não é objeto, campo ausente ou fora do tipo, tipo fora da lista, km final menor ou igual ao inicial, rodovia e UF sem eixo principal em uso na concessão, duas obras
-- iguais (mesma rodovia, UF, tipo, km inicial, km final e nome). `p_gravar` falso (padrão) só confere e devolve as contagens. Gravar deixa em `auditoria` o resumo
-- (total e hash da lista), nunca a lista.
create or replace function public.cadastro_obras_arte_gravar(
  p_projeto uuid, p_obras jsonb, p_justificativa text, p_gravar boolean default false)
returns jsonb
language plpgsql security definer
set search_path to 'public', 'extensions'
as $$
#variable_conflict use_column
declare
  v_just text := nullif(btrim(coalesce(p_justificativa, ''), E' \t\r\n'), '');
  v_tenant uuid;
  v_erros jsonb;
  v_n integer;
  v_total integer;
  v_antes integer;
begin
  if not (select public.is_tenant_admin()) then
    raise exception 'Sem permissão para as obras de arte da concessão.' using errcode = '42501';
  end if;
  select p.tenant_id into v_tenant
    from public.projeto p
   where p.id = p_projeto and p.tenant_id = (select public.current_tenant_id())
     and p.id in (select public.user_project_ids())
     and p.id in (select public.pode_escrever_projeto_ids());
  if v_tenant is null then
    raise exception 'Concessão fora do seu cliente ou sem permissão de escrita.' using errcode = '42501';
  end if;
  if v_just is null or char_length(v_just) < 5 then
    raise exception 'A justificativa é obrigatória (mínimo de 5 caracteres).' using errcode = '22023';
  end if;
  if char_length(v_just) > 500 then
    raise exception 'A justificativa passa de 500 caracteres.' using errcode = '22001';
  end if;
  if p_obras is null or jsonb_typeof(p_obras) <> 'array' then
    raise exception 'Informe a lista de obras de arte (vazia para apagar todas).' using errcode = '22023';
  end if;
  if jsonb_array_length(p_obras) > 2000 then
    raise exception 'A lista passa de 2000 obras.' using errcode = '22023';
  end if;

  with l as (select o.ord::integer as indice, o.v from jsonb_array_elements(p_obras) with ordinality o(v, ord)),
  p as (
    select l.indice, jsonb_typeof(l.v) = 'object' as objeto,
           case when jsonb_typeof(l.v -> 'rodovia') = 'string' then btrim(l.v ->> 'rodovia') end as rodovia,
           case when jsonb_typeof(l.v -> 'uf') = 'string' then btrim(l.v ->> 'uf') end as uf,
           case when jsonb_typeof(l.v -> 'tipo') = 'string' then l.v ->> 'tipo' end as tipo,
           case when jsonb_typeof(l.v -> 'km_inicial') = 'number' then (l.v ->> 'km_inicial')::numeric end as ki,
           case when jsonb_typeof(l.v -> 'km_final') = 'number' then (l.v ->> 'km_final')::numeric end as kf,
           (l.v ? 'nome' and jsonb_typeof(l.v -> 'nome') <> 'null') as tem_nome,
           l.v -> 'nome' as nome,
           (l.v ? 'extensao_m' and jsonb_typeof(l.v -> 'extensao_m') <> 'null') as tem_ext,
           case when jsonb_typeof(l.v -> 'extensao_m') = 'number' then (l.v ->> 'extensao_m')::numeric end as ext,
           (l.v ? 'origem' and jsonb_typeof(l.v -> 'origem') <> 'null') as tem_origem,
           l.v -> 'origem' as origem
      from l),
  x as (
    select indice, 'item não é um objeto' as motivo from p where not objeto
    union all select indice, 'rodovia ausente ou vazia' from p where objeto and coalesce(rodovia, '') = ''
    union all select indice, 'uf ausente ou vazia' from p where objeto and coalesce(uf, '') = ''
    union all select indice, 'rodovia e uf sem eixo principal em uso na concessão' from p
     where rodovia <> '' and uf <> ''
       and not exists (select 1 from public.eixo e where e.projeto_id = p_projeto and e.rodovia = p.rodovia and e.uf = p.uf and e.tipo in ('PS', 'PC', 'PD') and e.vig_fim is null)
    union all select indice, 'tipo tem de ser ponte, viaduto ou passarela' from p where objeto and (tipo is null or tipo not in ('ponte', 'viaduto', 'passarela'))
    union all select indice, 'km_inicial ausente, não numérico ou fora da faixa' from p where objeto and (ki is null or ki not between 0 and 9999999)
    union all select indice, 'km_final ausente, não numérico ou fora da faixa' from p where objeto and (kf is null or kf not between 0 and 9999999)
    union all select indice, 'km_final tem de ser maior que km_inicial' from p where ki is not null and kf is not null and kf <= ki
    union all select indice, 'nome tem de ser texto de 1 a 120 caracteres' from p
     where tem_nome and (jsonb_typeof(nome) <> 'string' or char_length(btrim(nome #>> '{}')) not between 1 and 120)
    union all select indice, 'nome é obrigatório em ponte e viaduto' from p where objeto and tipo in ('ponte', 'viaduto') and not tem_nome
    union all select indice, 'extensao_m é obrigatória em ponte e viaduto' from p where objeto and tipo in ('ponte', 'viaduto') and not tem_ext
    union all select indice, 'extensao_m tem de ser um número de 0,01 a 999999,99' from p where tem_ext and (ext is null or round(ext, 2) not between 0.01 and 999999.99)
    union all select indice, 'origem tem de ser texto de 1 a 60 caracteres' from p
     where tem_origem and (jsonb_typeof(origem) <> 'string' or char_length(btrim(origem #>> '{}')) not between 1 and 60)
    union all select indice, 'obra igual a outro item (rodovia, uf, tipo, km e nome)' from p
     where rodovia <> '' and uf <> '' and tipo is not null and ki is not null and kf is not null
       and exists (select 1 from p q where q.indice <> p.indice and q.rodovia = p.rodovia and q.uf = p.uf and q.tipo = p.tipo and q.ki = p.ki and q.kf = p.kf
                     and coalesce(nullif(btrim(q.nome #>> '{}'), ''), '') = coalesce(nullif(btrim(p.nome #>> '{}'), ''), '')))
  select coalesce(jsonb_agg(jsonb_build_object('indice', x.indice, 'motivo', x.motivo) order by x.indice, x.motivo), '[]'::jsonb)
    into v_erros from x;

  if jsonb_array_length(v_erros) > 0 then
    v_n := jsonb_array_length(v_erros);
    raise exception 'Obras de arte inválidas; nada foi gravado. %',
      (select string_agg(format('item %s: %s', t.x ->> 'indice', t.x ->> 'motivo'), '; ')
         from (select x from jsonb_array_elements(v_erros) x limit 10) t)
      || case when v_n > 10 then format(' (e mais %s)', v_n - 10) else '' end
      using errcode = '23514', detail = (select coalesce(jsonb_agg(t.x), '[]'::jsonb) from (select x from jsonb_array_elements(v_erros) x limit 200) t)::text;
  end if;

  v_total := jsonb_array_length(p_obras);
  select count(*) into v_antes from public.obra_arte where projeto_id = p_projeto;
  if not coalesce(p_gravar, false) then
    return jsonb_build_object('total', v_total, 'gravados', 0, 'substituidos', v_antes);
  end if;

  perform pg_advisory_xact_lock(hashtextextended('obra_arte:' || p_projeto::text, 0));
  delete from public.obra_arte where projeto_id = p_projeto;
  insert into public.obra_arte (tenant_id, projeto_id, rodovia, uf, tipo, km_inicial, km_final, nome, extensao_m, origem, criado_por)
  select v_tenant, p_projeto, btrim(o.v ->> 'rodovia'), btrim(o.v ->> 'uf'), o.v ->> 'tipo', (o.v ->> 'km_inicial')::numeric, (o.v ->> 'km_final')::numeric,
         nullif(btrim(o.v ->> 'nome'), ''), round((o.v ->> 'extensao_m')::numeric, 2), coalesce(nullif(btrim(o.v ->> 'origem'), ''), 'carga'), auth.uid()
    from jsonb_array_elements(p_obras) o(v);

  insert into public.auditoria (tenant_id, project_id, user_id, acao, entidade_tipo, entidade_id, antes, depois)
  values (v_tenant, p_projeto, auth.uid(), 'EVENTO', 'obra_arte', p_projeto,
          jsonb_build_object('obras_anteriores', v_antes),
          jsonb_build_object('evento', 'obras_arte_gravadas', 'justificativa', v_just, 'total', v_total,
                             'hash_lista', encode(sha256(convert_to(p_obras::text, 'UTF8')), 'hex')));

  return jsonb_build_object('total', v_total, 'gravados', v_total, 'substituidos', v_antes);
end;
$$;

revoke all on function public.cadastro_obras_arte_gravar(uuid, jsonb, text, boolean) from public, anon;
grant execute on function public.cadastro_obras_arte_gravar(uuid, jsonb, text, boolean) to authenticated;

-- Obras do eixo que cruzam o trecho SNV, com o intervalo em km SNV do trecho (3 casas; `km_snv_ini` <= `km_snv_fim`), o nome e a extensão do inventário (`extensao_m`, a da obra inteira,
-- sem corte pelo trecho; nula na passarela sem inventário), para a barra do perfil. Só as obras da rodovia e UF do
-- eixo. A obra é cortada nos limites do trecho: a que cruza a troca de trecho dá uma linha em cada trecho. A conversão é a de `fn_topografia_km_snv` (interpolação linear entre
-- os dois marcos vizinhos do mesmo trecho, buscados pelo índice de `(projeto_id, rodovia, km)`), escrita aqui porque aquela função não tem `execute` para `authenticated`. Eixo
-- encerrado: 23514, como nas outras funções desta migration; eixo de outro cliente: 42501. `security invoker`: a RLS decide o que cada um vê.
create or replace function public.cadastro_perfil_obras(p_eixo uuid, p_trecho text)
returns table (obra_id uuid, nome text, tipo text, km_snv_ini numeric, km_snv_fim numeric, extensao_m numeric)
language plpgsql stable security invoker
set search_path to 'public'
as $$
#variable_conflict use_column
declare
  v record;
begin
  select e.projeto_id, e.rodovia, e.uf, e.vig_fim into v
    from public.eixo e
   where e.id = p_eixo
     and e.tenant_id = (select public.current_tenant_id())
     and e.projeto_id in (select public.user_project_ids());
  if not found then
    raise exception 'Eixo fora do seu cliente ou da sua concessão.' using errcode = '42501';
  end if;
  if v.vig_fim is not null then
    raise exception 'Este eixo foi encerrado em %. Use o eixo em uso da rodovia.', to_char(v.vig_fim, 'DD/MM/YYYY') using errcode = '23514';
  end if;

  return query
  with c as (
    select o.id, o.nome, o.tipo, o.extensao_m,
           greatest(o.km_inicial, s.km_conc_ini) as ki, least(o.km_final, s.km_conc_fim) as kf
      from public.eixo_snv s
      join public.obra_arte o on o.km_inicial < s.km_conc_fim and o.km_final > s.km_conc_ini
     where s.eixo_id = p_eixo and s.trecho_snv = p_trecho
       and o.projeto_id = v.projeto_id and o.rodovia = v.rodovia and o.uf = v.uf),
  pt as (
    select c.id, 1 as lado, c.ki as km from c
    union all select c.id, 2, c.kf from c),
  s as (
    select pt.id, pt.lado,
           case when a.km = pt.km then round(a.snv, 3)
                else round(a.snv + (pt.km - a.km) / (b.km - a.km) * (b.snv - a.snv), 3) end as kms
      from pt
      cross join lateral (
        select m.km,
               case when jsonb_typeof(m.atributos -> 'km_snv') = 'number' then (m.atributos ->> 'km_snv')::numeric end as snv,
               nullif(btrim(m.atributos ->> 'trecho_snv'), '') as trecho
          from public.malha_marco m
         where m.projeto_id = v.projeto_id and m.rodovia = v.rodovia and m.uf = v.uf and m.km <= pt.km
         order by m.km desc limit 1) a
      cross join lateral (
        select m.km,
               case when jsonb_typeof(m.atributos -> 'km_snv') = 'number' then (m.atributos ->> 'km_snv')::numeric end as snv,
               nullif(btrim(m.atributos ->> 'trecho_snv'), '') as trecho
          from public.malha_marco m
         where m.projeto_id = v.projeto_id and m.rodovia = v.rodovia and m.uf = v.uf and m.km >= pt.km
         order by m.km limit 1) b
     where a.snv is not null and a.trecho = p_trecho
       and (a.km = pt.km or (b.snv is not null and b.trecho = a.trecho)))
  select c.id, c.nome, c.tipo, least(s1.kms, s2.kms), greatest(s1.kms, s2.kms), c.extensao_m
    from c
    join s s1 on s1.id = c.id and s1.lado = 1
    join s s2 on s2.id = c.id and s2.lado = 2
   order by least(s1.kms, s2.kms), c.tipo, c.id;
end;
$$;

revoke all on function public.cadastro_perfil_obras(uuid, text) from public, anon;
grant execute on function public.cadastro_perfil_obras(uuid, text) to authenticated;
