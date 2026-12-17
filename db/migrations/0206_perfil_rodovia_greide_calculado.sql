-- 0206_perfil_rodovia_greide_calculado: camada de banco da tela "Perfil da rodovia".
--
-- Sobre a 0205 (que já está em produção e NÃO é editada), esta migration faz seis coisas:
--   1. As rampas do greide de projeto deixam de ser digitadas: o administrador informa km, cota e comprimento da curva
--      vertical; o banco calcula `rampa_entrada_pct` e `rampa_saida_pct` a partir dos pontos vizinhos do mesmo eixo, trecho SNV e
--      cenário (só os pontos vigentes, `vig_fim` nulo). O primeiro ponto do trecho fica sem rampa de entrada e o último sem
--      rampa de saída. As colunas continuam existindo (guardam o valor calculado, que K, início e fim da curva usam); um valor
--      enviado por insert ou update é ignorado. Inserir, alterar km/cota ou apagar um ponto recalcula os vizinhos. Os dados que
--      já existem são recalculados no fim desta migration.
--   2. Gravação em lote, tudo ou nada, com justificativa obrigatória: `cadastro_greide_gravar` (um ponto ou 40; alteração por
--      km, "upsert") e `cadastro_greide_remover_ponto`. Quem grava, quando e por quê ficam em `auditoria` (que `authenticated`
--      só lê). A escrita direta na tabela é retirada de `authenticated`: a trilha não pode ser contornada.
--   3. Só o administrador do cliente grava (`is_tenant_admin()`, a função compartilhada); todos com vínculo na concessão leem.
--   4. Recarga automática do perfil: gravar `malha_cota` ou corrigir a posição de um `malha_marco` recarrega, ao fim do comando
--      (gatilho `for each statement`, uma vez por comando e não por linha), o perfil dos eixos principais das rodovias
--      afetadas, só deles e só no projeto afetado. Erro na recarga desfaz a gravação inteira. Os gatilhos de marcação de
--      "desatualizado" da 0205 saem (a marca nunca sobreviveria à recarga); a coluna `desatualizado` fica.
--      Dois marcos no mesmo ponto (mesmo trecho e km SNV, comum na ponta do trecho): a carga aceita; vale a cota do marco de menor
--      km e o outro fica fora do perfil (nenhum marco é alterado). `cadastro_perfil_marcos_fora(eixo)` lista os deixados de fora.
--   5. `cadastro_greide_celulas`: célula pedida em km da concessão, dividida em uma por trecho SNV quando cruza a emenda.
--   6. Leitura por trecho para a tela: nada novo além da 5; ver docs/cadastro-rodoviario.md.
-- Teste: C1012 em diante (e os casos C974 a C989 adaptados) de db/tests/rls_isolation_test.sql.

-- ---------------------------------------------------------------------------
-- 1. Rampas calculadas
-- ---------------------------------------------------------------------------

-- A curva exigia as duas rampas na própria linha; agora elas nascem depois do insert, por gatilho. A regra "curva precisa de
-- ponto antes e depois" passa a ser conferida no fim da gravação em lote (`fn_greide_validar_curvas`).
alter table public.eixo_greide_piv drop constraint if exists eixo_greide_piv_curva_rampas;

-- O derivador da 0205, mais uma regra: rampa não é dado de entrada. No insert nasce nula; no update fica a que está, salvo
-- quando o recálculo (`fn_greide_recalcular`) liga a marca `estrata.greide_recalc` na transação.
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

  if tg_op = 'INSERT' then
    new.rampa_entrada_pct := null;
    new.rampa_saida_pct := null;
  elsif coalesce(current_setting('estrata.greide_recalc', true), '') <> '1' then
    new.rampa_entrada_pct := old.rampa_entrada_pct;
    new.rampa_saida_pct := old.rampa_saida_pct;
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

-- Rampa de um ponto = (cota do ponto - cota do vizinho) / distância em metros x 100, em %, com sinal no sentido crescente do
-- km. Entrada: vizinho de trás; saída: vizinho da frente. Vizinhos: mesmo eixo, trecho SNV e cenário, só vigentes. Dois pontos
-- no mesmo km (dados antigos) não geram rampa entre si. Só grava a linha cuja rampa mudou.
create or replace function public.fn_greide_recalcular(p_eixo uuid, p_trecho_snv text, p_cenario text)
returns void
language plpgsql security invoker
set search_path to 'public'
as $$
begin
  perform set_config('estrata.greide_recalc', '1', true);
  with ord as (
    select g.id, g.km_piv, g.cota_piv,
           lag(g.km_piv) over w as km_a, lag(g.cota_piv) over w as cota_a,
           lead(g.km_piv) over w as km_p, lead(g.cota_piv) over w as cota_p
      from public.eixo_greide_piv g
     where g.eixo_id = p_eixo and g.trecho_snv = p_trecho_snv and g.cenario = p_cenario and g.vig_fim is null
    window w as (order by g.km_piv, g.vig_ini)),
  calc as (
    select id,
           case when km_a is not null and km_piv > km_a then round((cota_piv - cota_a) / ((km_piv - km_a) * 1000) * 100, 4) end as ent,
           case when km_p is not null and km_p > km_piv then round((cota_p - cota_piv) / ((km_p - km_piv) * 1000) * 100, 4) end as sai
      from ord)
  update public.eixo_greide_piv g
     set rampa_entrada_pct = c.ent, rampa_saida_pct = c.sai
    from calc c
   where g.id = c.id
     and (g.rampa_entrada_pct, g.rampa_saida_pct) is distinct from (c.ent, c.sai);
  perform set_config('estrata.greide_recalc', '', true);
end;
$$;

create or replace function public.fn_eixo_greide_piv_recalcular()
returns trigger
language plpgsql security invoker
set search_path to 'public'
as $$
begin
  if tg_op <> 'INSERT' then
    perform public.fn_greide_recalcular(old.eixo_id, old.trecho_snv, old.cenario);
  end if;
  if tg_op = 'INSERT' or (tg_op = 'UPDATE' and (new.eixo_id, new.trecho_snv, new.cenario) is distinct from (old.eixo_id, old.trecho_snv, old.cenario)) then
    perform public.fn_greide_recalcular(new.eixo_id, new.trecho_snv, new.cenario);
  end if;
  return null;
end;
$$;

-- Dispara só em insert, delete e update das colunas que mudam a vizinhança; o recálculo grava só as colunas de rampa e por
-- isso não dispara de novo.
drop trigger if exists trg_eixo_greide_piv_recalcular on public.eixo_greide_piv;
create trigger trg_eixo_greide_piv_recalcular
  after insert or delete or update of eixo_id, trecho_snv, cenario, km_piv, cota_piv, vig_fim on public.eixo_greide_piv
  for each row execute function public.fn_eixo_greide_piv_recalcular();

-- Dados que já existem: recalcula todos os grupos vigentes (a rampa digitada deixa de valer). Linhas com `vig_fim` preenchido
-- (histórico) não entram na vizinhança e ficam como estão.
do $$
declare g record;
begin
  for g in select distinct eixo_id, trecho_snv, cenario from public.eixo_greide_piv where vig_fim is null loop
    perform public.fn_greide_recalcular(g.eixo_id, g.trecho_snv, g.cenario);
  end loop;
end $$;

-- ---------------------------------------------------------------------------
-- 2. e 3. Escrita só pelas funções, só do administrador, com justificativa e trilha
-- ---------------------------------------------------------------------------

revoke insert, update, delete on public.eixo_greide_piv from authenticated;

-- Confere quem chama, o eixo, a justificativa, o cenário e o trecho; devolve o cliente, a concessão, a justificativa aparada e
-- o intervalo de km SNV do trecho. Interna: só as funções públicas abaixo a chamam.
create or replace function public.fn_greide_conferir(p_eixo uuid, p_trecho_snv text, p_cenario text, p_justificativa text)
returns table (tenant_id uuid, projeto_id uuid, justificativa text, km_min numeric, km_max numeric)
language plpgsql security definer
set search_path to 'public'
as $$
declare
  v_just text := nullif(btrim(coalesce(p_justificativa, ''), E' \t\r\n'), '');
  v_tenant uuid;
  v_projeto uuid;
  v_min numeric;
  v_max numeric;
begin
  if not (select public.is_tenant_admin()) then
    raise exception 'Sem permissão para gravar o greide.' using errcode = '42501';
  end if;
  select e.tenant_id, e.projeto_id into v_tenant, v_projeto
    from public.eixo e
   where e.id = p_eixo
     and e.tenant_id = (select public.current_tenant_id())
     and e.projeto_id in (select public.user_project_ids())
     and e.projeto_id in (select public.pode_escrever_projeto_ids());
  if not found then
    raise exception 'Eixo fora do seu cliente ou da sua concessão.' using errcode = '42501';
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

-- Curva vertical exige ponto antes e depois (rampa de entrada e de saída calculadas). Chamada no fim da gravação, quando todos
-- os pontos da lista já estão no lugar.
create or replace function public.fn_greide_validar_curvas(p_eixo uuid, p_trecho_snv text, p_cenario text)
returns void
language plpgsql security definer
set search_path to 'public'
as $$
declare v_kms text;
begin
  select string_agg(g.km_piv::text, ', ' order by g.km_piv) into v_kms
    from public.eixo_greide_piv g
   where g.eixo_id = p_eixo and g.trecho_snv = p_trecho_snv and g.cenario = p_cenario and g.vig_fim is null
     and g.comp_curva_m > 0 and (g.rampa_entrada_pct is null or g.rampa_saida_pct is null);
  if v_kms is not null then
    raise exception 'Curva vertical exige um ponto antes e um depois (km %). Nada foi gravado.', v_kms using errcode = '23514';
  end if;
end;
$$;

-- Os pontos vigentes de um eixo, trecho SNV e cenário, com rampas e curva, em ordem de km: o retorno das duas funções públicas.
create or replace function public.fn_greide_pontos(p_eixo uuid, p_trecho_snv text, p_cenario text)
returns jsonb
language sql stable security definer
set search_path to 'public'
as $$
  select coalesce(jsonb_agg(jsonb_build_object(
           'km', g.km_piv, 'cota', g.cota_piv, 'comp_curva_m', g.comp_curva_m,
           'rampa_entrada_pct', g.rampa_entrada_pct, 'rampa_saida_pct', g.rampa_saida_pct,
           'km_pcv', g.km_pcv, 'km_ptv', g.km_ptv, 'tipo_curva', g.tipo_curva, 'valor_k', g.valor_k) order by g.km_piv), '[]'::jsonb)
    from public.eixo_greide_piv g
   where g.eixo_id = p_eixo and g.trecho_snv = p_trecho_snv and g.cenario = p_cenario and g.vig_fim is null
$$;

-- Grava, de uma vez e tudo ou nada, os pontos do greide de projeto de um cenário num eixo e trecho SNV. Cada item de
-- `p_pontos`: {"km": 20.2, "cota": 101, "comp_curva_m": 0}; `comp_curva_m` é opcional (0). Alteração por km: o ponto vigente
-- do mesmo km é alterado; km novo é incluído; o que não está na lista não é tocado. Linha inválida recusa tudo (23514) com a
-- lista das linhas no `detail` (JSON: [{"linha": 2, "motivo": "..."}]). Justificativa obrigatória (22023).
create or replace function public.cadastro_greide_gravar(
  p_eixo uuid, p_trecho_snv text, p_cenario text, p_pontos jsonb, p_justificativa text)
returns jsonb
language plpgsql security definer
set search_path to 'public'
as $$
declare
  v_c record;
  v_erros jsonb;
  v_norm jsonb;
  v_antes jsonb := '[]'::jsonb;
  v_ex record;
  r record;
  v_ins integer := 0;
  v_alt integer := 0;
  v_igual integer := 0;
  v_n integer;
begin
  select * into v_c from public.fn_greide_conferir(p_eixo, p_trecho_snv, p_cenario, p_justificativa);
  if p_pontos is null or jsonb_typeof(p_pontos) <> 'array' or jsonb_array_length(p_pontos) = 0 then
    raise exception 'Informe ao menos um ponto.' using errcode = '22023';
  end if;

  with l as (select o.ord::integer as linha, o.v from jsonb_array_elements(p_pontos) with ordinality o(v, ord)),
  p as (
    select linha,
           case when jsonb_typeof(v -> 'km') = 'number' then round((v ->> 'km')::numeric, 3) end as km,
           case when jsonb_typeof(v -> 'cota') = 'number' then (v ->> 'cota')::numeric end as cota,
           case when v -> 'comp_curva_m' is null or jsonb_typeof(v -> 'comp_curva_m') = 'null' then 0
                when jsonb_typeof(v -> 'comp_curva_m') = 'number' then (v ->> 'comp_curva_m')::numeric end as comp
      from l),
  e as (
    select linha, 'km ausente ou não numérico' as motivo from p where km is null
    union all
    select linha, format('km fora do trecho (%s a %s)', v_c.km_min, v_c.km_max) from p
     where km is not null and (km < v_c.km_min or km > v_c.km_max)
    union all
    select linha, 'cota ausente ou não numérica' from p where cota is null
    union all
    select linha, 'cota fora do limite' from p where cota is not null and abs(cota) > 99999.999
    union all
    select linha, 'comprimento da curva não numérico' from p where comp is null
    union all
    select linha, 'comprimento da curva negativo' from p where comp < 0
    union all
    select linha, 'comprimento da curva fora do limite' from p where comp > 99999.999
    union all
    select q.linha, format('km repetido (já na linha %s)', q.primeira)
      from (select linha, min(linha) over (partition by km) as primeira from p where km is not null) q
     where q.linha <> q.primeira)
  select coalesce((select jsonb_agg(jsonb_build_object('linha', linha, 'motivo', motivo) order by linha, motivo) from e), '[]'::jsonb),
         coalesce((select jsonb_agg(jsonb_build_object('linha', linha, 'km', km, 'cota', cota, 'comp_curva_m', comp) order by km) from p), '[]'::jsonb)
    into v_erros, v_norm;

  if jsonb_array_length(v_erros) > 0 then
    v_n := jsonb_array_length(v_erros);
    raise exception 'Linhas inválidas; nada foi gravado. %',
      (select string_agg(format('linha %s: %s', x ->> 'linha', x ->> 'motivo'), '; ')
         from (select x from jsonb_array_elements(v_erros) x limit 10) t)
      || case when v_n > 10 then format(' (e mais %s)', v_n - 10) else '' end
      using errcode = '23514', detail = v_erros::text;
  end if;

  for r in select (x ->> 'km')::numeric as km, (x ->> 'cota')::numeric as cota, (x ->> 'comp_curva_m')::numeric as comp
             from jsonb_array_elements(v_norm) x order by 1 loop
    select g.id, g.cota_piv, g.comp_curva_m into v_ex
      from public.eixo_greide_piv g
     where g.eixo_id = p_eixo and g.trecho_snv = p_trecho_snv and g.cenario = p_cenario and g.km_piv = r.km and g.vig_fim is null
     order by g.vig_ini desc limit 1;
    if not found then
      insert into public.eixo_greide_piv (tenant_id, projeto_id, eixo_id, trecho_snv, km_piv, cota_piv, comp_curva_m, cenario)
      values (v_c.tenant_id, v_c.projeto_id, p_eixo, p_trecho_snv, r.km, r.cota, r.comp, p_cenario);
      v_ins := v_ins + 1;
    else
      v_antes := v_antes || jsonb_build_object('km', r.km, 'cota', v_ex.cota_piv, 'comp_curva_m', v_ex.comp_curva_m);
      if (v_ex.cota_piv, v_ex.comp_curva_m) is distinct from (r.cota, r.comp) then
        update public.eixo_greide_piv set cota_piv = r.cota, comp_curva_m = r.comp where id = v_ex.id;
        v_alt := v_alt + 1;
      else
        v_igual := v_igual + 1;
      end if;
    end if;
  end loop;

  perform public.fn_greide_validar_curvas(p_eixo, p_trecho_snv, p_cenario);

  insert into public.auditoria (tenant_id, project_id, user_id, acao, entidade_tipo, entidade_id, antes, depois)
  values (v_c.tenant_id, v_c.projeto_id, auth.uid(), 'EVENTO', 'eixo_greide', p_eixo, v_antes,
          jsonb_build_object('evento', 'greide_gravado', 'trecho_snv', p_trecho_snv, 'cenario', p_cenario,
                             'justificativa', v_c.justificativa, 'pontos', v_norm));

  return jsonb_build_object('inseridos', v_ins, 'alterados', v_alt, 'sem_mudanca', v_igual,
                            'pontos', public.fn_greide_pontos(p_eixo, p_trecho_snv, p_cenario));
end;
$$;

-- Remove um ponto vigente (apaga a linha) com justificativa; os vizinhos são recalculados pelo gatilho. Recusa (23514) se o
-- ponto não existe ou se a remoção deixaria uma curva vertical sem ponto antes ou depois.
create or replace function public.cadastro_greide_remover_ponto(
  p_eixo uuid, p_trecho_snv text, p_cenario text, p_km numeric, p_justificativa text)
returns jsonb
language plpgsql security definer
set search_path to 'public'
as $$
declare
  v_c record;
  v_antes jsonb;
begin
  select * into v_c from public.fn_greide_conferir(p_eixo, p_trecho_snv, p_cenario, p_justificativa);

  with d as (
    delete from public.eixo_greide_piv g
     where g.eixo_id = p_eixo and g.trecho_snv = p_trecho_snv and g.cenario = p_cenario and g.km_piv = round(p_km, 3) and g.vig_fim is null
    returning g.km_piv, g.cota_piv, g.comp_curva_m)
  select jsonb_agg(jsonb_build_object('km', km_piv, 'cota', cota_piv, 'comp_curva_m', comp_curva_m)) into v_antes from d;
  if v_antes is null then
    raise exception 'Não há ponto vigente no km % do trecho.', p_km using errcode = '23514';
  end if;

  perform public.fn_greide_validar_curvas(p_eixo, p_trecho_snv, p_cenario);

  insert into public.auditoria (tenant_id, project_id, user_id, acao, entidade_tipo, entidade_id, antes, depois)
  values (v_c.tenant_id, v_c.projeto_id, auth.uid(), 'EVENTO', 'eixo_greide', p_eixo, v_antes,
          jsonb_build_object('evento', 'greide_ponto_removido', 'trecho_snv', p_trecho_snv, 'cenario', p_cenario,
                             'justificativa', v_c.justificativa, 'km', round(p_km, 3)));

  return jsonb_build_object('removidos', 1, 'pontos', public.fn_greide_pontos(p_eixo, p_trecho_snv, p_cenario));
end;
$$;

-- ---------------------------------------------------------------------------
-- 4. Recarga automática do perfil
-- ---------------------------------------------------------------------------

-- Pontos que a carga tira dos marcos da rodovia e UF do eixo: um por marco com cota (a topografia de projeto vale mais que as
-- outras fontes no MESMO marco), com trecho e km SNV de `cadastro_km_snv`. Dois marcos podem cair no mesmo ponto (mesmo trecho
-- SNV e mesmo km SNV; acontece na ponta do trecho, onde marcos depois do fim são encostados no fim): `ordem` 1 é o marco de
-- menor km (desempate pelo id), o que vale; `ordem` maior é o que fica de fora. `km_usado` é o km do marco que vale no ponto.
-- `security invoker`: a RLS decide o que cada um vê; a carga a chama como dono do banco e a tela, por `cadastro_perfil_marcos_fora`.
create or replace function public.fn_perfil_pontos_marco(p_eixo uuid)
returns table (trecho_snv text, km_snv numeric, marco_km numeric, cota_m numeric, fonte text, ordem integer, km_usado numeric)
language sql stable security invoker
set search_path to 'public'
as $$
  with e as (select x.projeto_id, x.rodovia, x.uf from public.eixo x where x.id = p_eixo),
  base as (
    select distinct on (m.id) m.id as marco_id, m.km, c.cota_m, c.fonte
      from e
      join public.malha_marco m on m.projeto_id = e.projeto_id and m.rodovia = e.rodovia and m.uf = e.uf
      join public.malha_cota c on c.malha_marco_id = m.id
     order by m.id, (c.fonte = 'topografia_projeto') desc, c.fonte),
  pts as (
    select s.trecho_snv, s.km_snv, b.marco_id, b.km, b.cota_m, b.fonte
      from base b
     cross join lateral public.cadastro_km_snv((select projeto_id from e), (select rodovia from e), b.km) s)
  select p.trecho_snv, p.km_snv, p.km, p.cota_m, p.fonte,
         (row_number() over w)::integer, first_value(p.km) over w
    from pts p
  window w as (partition by p.trecho_snv, p.km_snv order by p.km, p.marco_id)
$$;

-- Marcos que ficaram fora do perfil de um eixo porque outro marco de menor km ocupa o mesmo ponto (trecho SNV e km SNV).
-- Calculada na hora a partir dos marcos e das cotas, sem tabela. Uma linha por marco deixado de fora; sem linhas = nenhum.
-- Nenhum marco é alterado. `security invoker`: eixo de outro cliente ou concessão sem vínculo devolve lista vazia.
create or replace function public.cadastro_perfil_marcos_fora(p_eixo uuid)
returns table (trecho_snv text, km_snv numeric, km_marco_usado numeric, km_marco_fora numeric, cota_m_fora numeric)
language sql stable security invoker
set search_path to 'public'
as $$
  select x.trecho_snv, x.km_snv, x.km_usado, x.marco_km, x.cota_m
    from public.fn_perfil_pontos_marco(p_eixo) x
   where x.ordem > 1
   order by x.trecho_snv, x.km_snv, x.marco_km
$$;

-- Carga de um eixo principal (a regra da 0205, sem a conferência de quem chama: só a usam a função pública e os gatilhos).
-- O bloqueio por eixo evita que duas recargas ao mesmo tempo gravem o mesmo ponto duas vezes. Dois marcos no mesmo ponto
-- (trecho e km SNV): entra só o de menor km (`fn_perfil_pontos_marco`), a carga não falha.
create or replace function public.fn_perfil_carregar_eixo(p_eixo uuid)
returns integer
language plpgsql security definer
set search_path to 'public', 'extensions'
as $$
declare
  v_eixo record;
  v_n integer;
begin
  perform pg_advisory_xact_lock(hashtextextended('perfil:' || p_eixo::text, 0));
  select e.id, e.tenant_id, e.projeto_id, e.rodovia, e.uf into v_eixo from public.eixo e where e.id = p_eixo;
  if not found then
    return 0;
  end if;

  delete from public.eixo_perfil where eixo_id = v_eixo.id and fonte = 'malha_cota';

  insert into public.eixo_perfil (tenant_id, projeto_id, eixo_id, trecho_snv, km, cota_m, fonte, fonte_ref)
  select v_eixo.tenant_id, v_eixo.projeto_id, v_eixo.id, x.trecho_snv, x.km_snv, x.cota_m, 'malha_cota', x.fonte
    from public.fn_perfil_pontos_marco(v_eixo.id) x
   where x.ordem = 1;
  get diagnostics v_n = row_count;
  return v_n;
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
  select e.id, e.tipo into v_eixo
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
  return public.fn_perfil_carregar_eixo(v_eixo.id);
end;
$$;

-- Recarrega os eixos principais (PS, PC, PD) das rodovias dadas no projeto; `p_rodovias` nulo = todas as rodovias do projeto
-- (marco que já não existe, apagado em cascata). Projeto ou cliente que já não existem (exclusão em cascata): não faz nada.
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
     where e.projeto_id = p_projeto and e.tipo in ('PS', 'PC', 'PD')
       and (p_rodovias is null or e.rodovia = any (p_rodovias))
     order by e.id
  loop
    perform public.fn_perfil_carregar_eixo(v_eixo);
  end loop;
end;
$$;

-- Fim de um comando em `malha_cota` (insert, update ou delete): recarrega, uma vez por projeto, as rodovias dos marcos tocados.
create or replace function public.fn_malha_cota_recarregar_perfil()
returns trigger
language plpgsql security definer
set search_path to 'public', 'extensions'
as $$
declare
  v_pares jsonb;
  r record;
begin
  if tg_op = 'INSERT' then
    select coalesce(jsonb_agg(distinct jsonb_build_array(projeto_id, malha_marco_id)), '[]') into v_pares from t_novas;
  elsif tg_op = 'DELETE' then
    select coalesce(jsonb_agg(distinct jsonb_build_array(projeto_id, malha_marco_id)), '[]') into v_pares from t_antigas;
  else
    select coalesce(jsonb_agg(distinct jsonb_build_array(projeto_id, malha_marco_id)), '[]') into v_pares
      from (select projeto_id, malha_marco_id from t_novas union select projeto_id, malha_marco_id from t_antigas) x;
  end if;

  for r in
    select p.projeto_id,
           array_agg(distinct m.rodovia) filter (where m.id is not null) as rodovias,
           bool_or(m.id is null) as sem_marco
      from (select (e ->> 0)::uuid as projeto_id, (e ->> 1)::uuid as marco_id from jsonb_array_elements(v_pares) e) p
      left join public.malha_marco m on m.id = p.marco_id
     group by p.projeto_id
  loop
    perform public.fn_perfil_recarregar(r.projeto_id, case when r.sem_marco then null else r.rodovias end);
  end loop;
  return null;
end;
$$;

-- Fim de um comando de update em `malha_marco`: só mudança de km, rodovia, km SNV ou trecho SNV conta; recarrega a rodovia
-- antiga e a nova do marco alterado.
create or replace function public.fn_malha_marco_recarregar_perfil()
returns trigger
language plpgsql security definer
set search_path to 'public', 'extensions'
as $$
declare r record;
begin
  for r in
    select n.projeto_id, array_agg(distinct x) as rodovias
      from t_novas n
      join t_antigas o on o.id = n.id
     cross join lateral unnest(array[o.rodovia, n.rodovia]) x
     where o.km is distinct from n.km
        or o.rodovia is distinct from n.rodovia
        or o.atributos -> 'km_snv' is distinct from n.atributos -> 'km_snv'
        or o.atributos -> 'trecho_snv' is distinct from n.atributos -> 'trecho_snv'
     group by n.projeto_id
  loop
    perform public.fn_perfil_recarregar(r.projeto_id, r.rodovias);
  end loop;
  return null;
end;
$$;

drop trigger if exists trg_malha_cota_marca_perfil on public.malha_cota;
drop trigger if exists trg_malha_marco_marca_perfil on public.malha_marco;
drop function if exists public.fn_malha_cota_marca_perfil();
drop function if exists public.fn_malha_marco_marca_perfil();

drop trigger if exists trg_malha_cota_recarregar_ins on public.malha_cota;
create trigger trg_malha_cota_recarregar_ins after insert on public.malha_cota
  referencing new table as t_novas for each statement execute function public.fn_malha_cota_recarregar_perfil();
drop trigger if exists trg_malha_cota_recarregar_upd on public.malha_cota;
create trigger trg_malha_cota_recarregar_upd after update on public.malha_cota
  referencing old table as t_antigas new table as t_novas for each statement execute function public.fn_malha_cota_recarregar_perfil();
drop trigger if exists trg_malha_cota_recarregar_del on public.malha_cota;
create trigger trg_malha_cota_recarregar_del after delete on public.malha_cota
  referencing old table as t_antigas for each statement execute function public.fn_malha_cota_recarregar_perfil();
drop trigger if exists trg_malha_marco_recarregar_upd on public.malha_marco;
create trigger trg_malha_marco_recarregar_upd after update on public.malha_marco
  referencing old table as t_antigas new table as t_novas for each statement execute function public.fn_malha_marco_recarregar_perfil();

-- ---------------------------------------------------------------------------
-- 5. Célula na emenda de trecho SNV
-- ---------------------------------------------------------------------------

-- Intervalo em km da concessão (a medida da grade da tela), dividido por trecho SNV: uma célula por trecho que o intervalo toca,
-- cortada nos limites do trecho (o vão entre dois trechos não gera célula), na ordem do eixo. Cada célula chama
-- `cadastro_greide_celula` com o km SNV do trecho; `p_comp_m`, se dado, é repartido entre as partes na proporção do km da
-- concessão. Intervalo que não toca nenhum trecho: nenhuma linha. A RLS decide o que o usuário vê.
create or replace function public.cadastro_greide_celulas(
  p_eixo uuid, p_km_conc_ini numeric, p_km_conc_fim numeric, p_comp_m numeric default null, p_fonte text default 'malha_cota')
returns table (trecho_snv text, km_snv_ini numeric, km_snv_fim numeric, km_conc_ini numeric, km_conc_fim numeric,
               cota_ini numeric, cota_fim numeric, rampa_media_pct numeric, rampa_max_pct numeric, curva text)
language sql stable security invoker
set search_path to 'public'
as $$
  with partes as (
    select s.ordem, s.trecho_snv as trecho, e.projeto_id, e.rodovia,
           greatest(p_km_conc_ini, s.km_conc_ini) as a, least(p_km_conc_fim, s.km_conc_fim) as b
      from public.eixo e
      join public.eixo_snv s on s.eixo_id = e.id
     where e.id = p_eixo and p_km_conc_ini <= p_km_conc_fim),
  uteis as (
    select p.*, sum(p.b - p.a) over () as total
      from partes p
     where p.a < p.b or (p.a = p.b and p_km_conc_ini = p_km_conc_fim))
  select u.trecho, i.km_snv, f.km_snv, u.a, u.b, c.cota_ini, c.cota_fim, c.rampa_media_pct, c.rampa_max_pct, c.curva
    from uteis u
   cross join lateral (select k.km_snv from public.cadastro_km_snv(u.projeto_id, u.rodovia, u.a) k where k.trecho_snv = u.trecho) i
   cross join lateral (select k.km_snv from public.cadastro_km_snv(u.projeto_id, u.rodovia, u.b) k where k.trecho_snv = u.trecho) f
   cross join lateral public.cadastro_greide_celula(
          p_eixo, u.trecho, i.km_snv, f.km_snv,
          case when p_comp_m is null then null when u.total = 0 then p_comp_m else round(p_comp_m * (u.b - u.a) / u.total, 3) end,
          p_fonte) c
   order by u.ordem
$$;

-- ---------------------------------------------------------------------------
-- Acesso às funções
-- ---------------------------------------------------------------------------

revoke all on function public.fn_eixo_greide_piv_recalcular() from public, anon, authenticated;
revoke all on function public.fn_greide_recalcular(uuid, text, text) from public, anon, authenticated;
revoke all on function public.fn_greide_conferir(uuid, text, text, text) from public, anon, authenticated;
revoke all on function public.fn_greide_validar_curvas(uuid, text, text) from public, anon, authenticated;
revoke all on function public.fn_greide_pontos(uuid, text, text) from public, anon, authenticated;
revoke all on function public.fn_perfil_carregar_eixo(uuid) from public, anon, authenticated;
revoke all on function public.fn_perfil_recarregar(uuid, text[]) from public, anon, authenticated;
revoke all on function public.fn_malha_cota_recarregar_perfil() from public, anon, authenticated;
revoke all on function public.fn_malha_marco_recarregar_perfil() from public, anon, authenticated;
revoke all on function public.cadastro_greide_gravar(uuid, text, text, jsonb, text) from public, anon;
revoke all on function public.cadastro_greide_remover_ponto(uuid, text, text, numeric, text) from public, anon;
revoke all on function public.cadastro_greide_celulas(uuid, numeric, numeric, numeric, text) from public, anon;
grant execute on function public.cadastro_greide_gravar(uuid, text, text, jsonb, text) to authenticated;
grant execute on function public.cadastro_greide_remover_ponto(uuid, text, text, numeric, text) to authenticated;
grant execute on function public.cadastro_greide_celulas(uuid, numeric, numeric, numeric, text) to authenticated;
-- A leitura é `security invoker` e chama o cálculo dos pontos como quem a chama: as duas precisam de execute para `authenticated`
-- (a RLS de `eixo`, `malha_marco` e `malha_cota` decide o que cada um vê).
revoke all on function public.fn_perfil_pontos_marco(uuid) from public, anon;
revoke all on function public.cadastro_perfil_marcos_fora(uuid) from public, anon;
grant execute on function public.fn_perfil_pontos_marco(uuid) to authenticated;
grant execute on function public.cadastro_perfil_marcos_fora(uuid) to authenticated;
