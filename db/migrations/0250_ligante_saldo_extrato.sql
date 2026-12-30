-- 0250 — conta de ligante da usina: saldo, extrato, medição de tanque, saída direta e trava do teor.
--
-- Decisão do dono: a primeira medição do tanque, feita pelo gestor, abre a conta; daí em diante o saldo é abertura + chegadas confirmadas − ligante das massas
-- produzidas (peso da carga × teor da receita) − saídas diretas para a pista ± ajustes decididos. O consumo pelo ensaio do laboratório aparece ao lado e
-- não muda o saldo. A nota fiscal não soma. Saldo baixo ou negativo só avisa.
--
-- O que muda:
--   1. Tabela `ligante_saida_direta`: emulsão que sai do tanque para a pista sem virar massa. Só acrescenta; o gestor anula com motivo.
--   2. `fn_ligante_movimentos(conta)`: a regra do saldo mora só aqui. Interna, sem permissão de uso para ninguém. Não há tabela de saldo.
--   3. Leitura: `ligante_contas()`, `ligante_extrato(...)` e `ligante_consumo_obra(...)`. São `security definer` porque o extrato mostra o gasto de todas as obras da
--      usina, com o nome, mesmo as de outra concessão do mesmo cliente; todas conferem antes o alcance da sessão (`ligante_conta_ids()`).
--   4. Gravação: `ligante_medir`, `ligante_saida_direta_registrar` e `ligante_saida_direta_anular`.
--   5. Depois do primeiro lote, o ligante e o teor da receita não mudam: mudar o teor mudaria o consumo já descontado. Receita ainda sem teor aceita a inclusão.
--
-- Fica para a próxima: o gestor decidir a diferença da medição (ajustar ou manter) e anular medição. O saldo já conta o ajuste, quando houver.
--
-- SQLSTATE das recusas, como na 0249: P0002 não encontrado (ou fora do alcance) · 42501 sem papel · 23503 referência inválida · 23514 o resto.
-- Desfazer: apagar as funções, os dois gatilhos da receita e a tabela `ligante_saida_direta`.
-- Teste: C1556 em diante de db/tests/rls_isolation_test.sql.

set local lock_timeout = '5s';

-- ---------------------------------------------------------------------------
-- 1. Saída direta
-- ---------------------------------------------------------------------------

create table public.ligante_saida_direta (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenant(id) on delete cascade,
  conta_id uuid not null references public.ligante_conta(id) on delete cascade,
  obra_id uuid not null references public.obra(id),
  t numeric(10,3) not null check (t > 0),
  saiu_em timestamptz not null,
  observacao text check (char_length(observacao) <= 500),
  registrado_por uuid references public.app_user(id) on delete set null,
  registrado_em timestamptz not null default now(),
  anulada_em timestamptz,
  anulada_por uuid,
  anulada_motivo text check (btrim(anulada_motivo) <> '' and char_length(anulada_motivo) <= 500),
  constraint ligante_saida_direta_anulada_check check ((anulada_em is null) = (anulada_motivo is null))
);
create index ix_ligante_saida_direta_tenant on public.ligante_saida_direta (tenant_id);
create index ix_ligante_saida_direta_conta on public.ligante_saida_direta (conta_id, saiu_em desc);
create index ix_ligante_saida_direta_obra on public.ligante_saida_direta (obra_id);
create index ix_ligante_saida_direta_registrado_por on public.ligante_saida_direta (registrado_por);
comment on table public.ligante_saida_direta is
  'Ligante que sai do tanque direto para a pista (pintura de ligação, por exemplo), sem virar massa. Só acrescenta; o gestor anula uma vez, com motivo. 0250.';

create function public.fn_ligante_saida_direta_guarda() returns trigger
    language plpgsql security definer
    set search_path to ''
    as $$
declare
  v_anula text[] := array['anulada_em', 'anulada_por', 'anulada_motivo'];
begin
  -- Cascata do cliente ou da conta e `on delete set null` do autor chegam por outro gatilho.
  if pg_trigger_depth() >= 2 then
    return coalesce(new, old);
  end if;
  if tg_op = 'UPDATE' and old.anulada_em is null and (to_jsonb(new) - v_anula) = (to_jsonb(old) - v_anula) then
    return new;
  end if;
  raise exception 'A saída direta não muda nem se apaga: ela só é anulada, uma vez.' using errcode = '23514';
end $$;
revoke all on function public.fn_ligante_saida_direta_guarda() from public, anon, authenticated;

create trigger trg_ligante_saida_direta_guarda before update or delete on public.ligante_saida_direta
    for each row execute function public.fn_ligante_saida_direta_guarda();
create trigger trg_audit_ligante_saida_direta after insert or delete or update on public.ligante_saida_direta
    for each row execute function public.fn_auditoria();

alter table public.ligante_saida_direta enable row level security;
revoke all on table public.ligante_saida_direta from public, anon, authenticated;
grant select on table public.ligante_saida_direta to authenticated;
grant all on table public.ligante_saida_direta to service_role;

create policy ligante_saida_direta_select on public.ligante_saida_direta for select to authenticated
  using (tenant_id = (select public.current_tenant_id()) and conta_id in (select public.ligante_conta_ids()));
create policy leitor_sem_escrita_ins on public.ligante_saida_direta as restrictive for insert to authenticated with check (false);
create policy leitor_sem_escrita_upd on public.ligante_saida_direta as restrictive for update to authenticated using (false) with check (false);
create policy leitor_sem_escrita_del on public.ligante_saida_direta as restrictive for delete to authenticated using (false);
create policy laboratorio_sem_leitura on public.ligante_saida_direta as restrictive for select to authenticated using (not (select public.eh_so_laboratorio()));

-- ---------------------------------------------------------------------------
-- 2. A regra do saldo (interna)
-- ---------------------------------------------------------------------------

-- Teor de ligante do lote pelo laboratório: teor da receita + média dos desvios das 10 fichas FE20 mais recentes, validadas ou reprovadas (a regra da média do
-- lote); sem ficha, o teor aferido no cadastro antigo do lote; sem nada, nulo. Receita com dois ligantes: nulo, porque o ensaio não separa um do outro.
create function public.fn_teor_laboratorio(p_lote uuid, p_teor numeric) returns numeric
    language sql stable security definer
    set search_path to ''
    as $$
  select case
           when (select count(distinct p.ligante_id) from public.projeto_dosagem_componente p
                  where p.dosagem_id = l.dosagem_id and p.classe in ('CAP', 'EMULSAO')) > 1 then null
           else coalesce(
             p_teor + (select avg(f.desvio)
                         from (select (e.resultado_calc ->> 'tl_delta_projeto')::numeric as desvio
                                 from public.ficha_en_saio e
                                where e.lote_usinagem_id = l.id and e.tenant_id = l.tenant_id and e.fe_code = 'FE20'
                                  and e.status in ('validado', 'reprovado') and e.excluido_em is null
                                  and jsonb_typeof(e.resultado_calc -> 'tl_delta_projeto') = 'number'
                                order by e.data_coleta desc, e.id
                                limit 10) f),
             l.teor_ligante_aferido)
         end
    from public.lote_usinagem l
   where l.id = p_lote
$$;

-- Todos os movimentos da conta desde a abertura (a primeira medição válida), sem agrupar. `t` positivo entra, negativo sai; a soma é o saldo.
create function public.fn_ligante_movimentos(p_conta uuid)
    returns table (quando timestamptz, ordem int, tipo text, t numeric, obra_id uuid, ref_id uuid, massa_t numeric, teor_pct numeric)
    language sql stable security definer
    set search_path to ''
    as $$
  with c as (
    select * from public.ligante_conta where id = p_conta
  ), abertura as (
    select m.id, m.medido_em, m.medido_t from public.ligante_medicao m
     where m.conta_id = p_conta and m.anulada_em is null
     order by m.medido_em, m.registrado_em, m.id limit 1
  ), teor as (
    -- Teor deste ligante em cada receita: a soma dos componentes; receita antiga sem componente de ligante usa o teor do cabeçalho.
    select p.dosagem_id, sum(p.percentual) as pct
      from c join public.projeto_dosagem_componente p on p.ligante_id = c.ligante_id and p.tenant_id = c.tenant_id and p.classe in ('CAP', 'EMULSAO')
     group by p.dosagem_id
    union all
    select d.id, d.teor_ligante_alvo
      from c join public.projeto_dosagem d on d.ligante_id = c.ligante_id and d.tenant_id = c.tenant_id
     where d.teor_ligante_alvo > 0
       and not exists (select 1 from public.projeto_dosagem_componente p where p.dosagem_id = d.id and p.classe in ('CAP', 'EMULSAO'))
  ), massa as (
    -- Lote aberto pela usina: uma linha por carga não cancelada. Carga retida e lote bloqueado contam: a massa foi feita.
    select s.data_hora as quando, s.peso_t as massa_t, s.obra_id, l.id as lote_id, l.dosagem_id
      from c join public.lote_usinagem l on l.usina_id = c.usina_id and l.tenant_id = c.tenant_id and l.obra_id is null
             join public.saida_carga s on s.lote_id = l.id and s.status <> 'cancelada'
    union all
    -- Lote antigo, com obra e só com o dia: vale no fim do dia. Rascunho não conta.
    select ((l.data_usinagem + 1)::timestamp at time zone 'America/Sao_Paulo') - interval '1 second', l.quantidade_usinada_t, l.obra_id, l.id, l.dosagem_id
      from c join public.lote_usinagem l on l.usina_id = c.usina_id and l.tenant_id = c.tenant_id and l.obra_id is not null and l.status <> 'rascunho'
  )
  select a.medido_em, 0, 'abertura', a.medido_t, null::uuid, a.id, null::numeric, null::numeric from abertura a
  union all
  select r.chegou_em, 1, 'chegada', r.peso_t, null, e.id, null, null
    from abertura a
    join public.ligante_entrega e on e.conta_id = p_conta and e.cancelada_em is null
    join lateral (select x.* from public.ligante_recebimento x where x.entrega_id = e.id order by x.numero desc limit 1) r on not r.anulado
   where r.chegou_em > a.medido_em
  union all
  select m.quando, 2, 'consumo', -m.massa_t * t.pct / 100, m.obra_id, m.lote_id, m.massa_t, t.pct
    from abertura a join massa m on m.quando > a.medido_em join teor t on t.dosagem_id = m.dosagem_id
  union all
  select s.saiu_em, 3, 'saida_direta', -s.t, s.obra_id, s.id, null, null
    from abertura a join public.ligante_saida_direta s on s.conta_id = p_conta and s.anulada_em is null and s.saiu_em > a.medido_em
  union all
  select m.medido_em, 4, 'medicao', m.ajuste_t, null, m.id, null, null
    from abertura a join public.ligante_medicao m on m.conta_id = p_conta and m.anulada_em is null and m.medido_em > a.medido_em
$$;

revoke all on function public.fn_teor_laboratorio(uuid, numeric), public.fn_ligante_movimentos(uuid) from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- 3. Leitura
-- ---------------------------------------------------------------------------

-- Uma linha por conta que a sessão lê. Conta ainda não aberta: saldo nulo.
--   ultima_medicao: pode ser a própria abertura; nesse caso não há teórico nem diferença.
--   diferenca_t: medido na última medição menos o teórico daquela hora, refeito com o que se sabe hoje (chegada corrigida depois muda a diferença).
--   massa_sem_desconto_t: massa produzida na usina, desde a abertura, por receita sem nenhum ligante: não há o que descontar.
create function public.ligante_contas()
    returns table (conta_id uuid, aberta_em timestamptz, saldo_t numeric, ultima_medicao_id uuid, ultima_medicao_em timestamptz, ultima_medicao_t numeric,
                   teorico_na_medicao_t numeric, diferenca_t numeric, decisao text, decidido_em timestamptz, massa_sem_desconto_t numeric)
    language sql stable security definer
    set search_path to ''
    as $$
  select c.id, ab.medido_em, round(mv.saldo, 3), ul.id, ul.medido_em, ul.medido_t, round(mv.ate_a_medicao, 3), round(ul.medido_t - mv.ate_a_medicao, 3),
         ul.decisao, ul.decidido_em, case when ab.id is not null then coalesce(sd.massa, 0) end
    from public.ligante_conta c
    left join lateral (select m.id, m.medido_em from public.ligante_medicao m where m.conta_id = c.id and m.anulada_em is null
                        order by m.medido_em, m.registrado_em, m.id limit 1) ab on true
    left join lateral (select m.* from public.ligante_medicao m where m.conta_id = c.id and m.anulada_em is null
                        order by m.medido_em desc, m.registrado_em desc, m.id desc limit 1) ul on true
    left join lateral (select sum(f.t) as saldo, sum(f.t) filter (where f.quando <= ul.medido_em and f.ref_id <> ul.id) as ate_a_medicao
                         from public.fn_ligante_movimentos(c.id) f) mv on true
    left join lateral (
      select sum(s.peso_t) as massa
        from public.lote_usinagem l
        join public.saida_carga s on s.lote_id = l.id and s.status <> 'cancelada' and s.data_hora > ab.medido_em
        join public.projeto_dosagem d on d.id = l.dosagem_id and coalesce(d.teor_ligante_alvo, 0) = 0
       where l.usina_id = c.usina_id and l.tenant_id = c.tenant_id and l.obra_id is null) sd on true
   where c.id in (select public.ligante_conta_ids())
$$;

-- Extrato, do mais novo para o mais antigo. As cargas do mesmo lote, obra e dia viram uma linha, sem nunca atravessar uma medição. O saldo corrido é calculado
-- antes do filtro de datas e da página. `laboratorio`: 'ok', 'sem_ensaio' ou 'restrito' (a sessão não vê os relatórios daquela obra; o fiscal nunca vê).
create function public.ligante_extrato(p_conta uuid, p_de date default null, p_ate date default null, p_limite int default 50, p_deslocamento int default 0)
    returns table (quando timestamptz, tipo text, ref_id uuid, t numeric, saldo_t numeric, obra_id uuid, obra_nome text, outra_concessao boolean, lote_codigo text,
                   massa_t numeric, teor_pct numeric, laboratorio text, laboratorio_t numeric, nota_numero text, pedido_numero int, tanque_codigo text,
                   medido_t numeric, teorico_t numeric, decisao text, detalhe text, total bigint)
    language plpgsql stable security definer
    set search_path to ''
    as $$
#variable_conflict use_column
begin
  if p_conta is null or not exists (select 1 from public.ligante_conta_ids() i where i = p_conta) then
    raise exception 'Conta não encontrada.' using errcode = 'P0002';
  end if;
  return query
  with mov as materialized (
    select * from public.fn_ligante_movimentos(p_conta)
  ), marcado as (
    select m.*, (m.quando at time zone 'America/Sao_Paulo')::date as dia,
           count(*) filter (where m.tipo = 'medicao') over (order by m.quando, m.ordem rows between unbounded preceding and 1 preceding) as trecho
      from mov m
  ), linha as (
    select max(m.quando) as quando, m.ordem, m.tipo, m.ref_id, m.obra_id, m.dia, sum(m.t) as t, sum(m.massa_t) as massa_t, max(m.teor_pct) as teor_pct
      from marcado m
     group by m.ordem, m.tipo, m.ref_id, m.obra_id, m.dia, m.trecho
  ), corrido as (
    select l.*, sum(l.t) over (order by l.quando, l.ordem, l.ref_id, l.obra_id rows unbounded preceding) as saldo from linha l
  ), pagina as (
    select c.*, count(*) over () as total from corrido c
     where (p_de is null or c.dia >= p_de) and (p_ate is null or c.dia <= p_ate)
     order by c.quando desc, c.ordem desc, c.ref_id desc, c.obra_id desc
     limit least(greatest(coalesce(p_limite, 50), 1), 1000) offset greatest(coalesce(p_deslocamento, 0), 0)
  )
  select p.quando, p.tipo, p.ref_id, round(p.t, 3), round(p.saldo, 3), p.obra_id, o.nome, p.obra_id is not null and not public.user_has_obra(p.obra_id),
         case when p.tipo = 'consumo' then coalesce(lu.codigo, lu.ticket) end,
         p.massa_t, p.teor_pct,
         case when p.tipo <> 'consumo' then null when not v.ve then 'restrito' when lab.pct is null then 'sem_ensaio' else 'ok' end,
         round(-p.massa_t * lab.pct / 100, 3),
         r.nota_numero, pe.numero, tq.codigo,
         me.medido_t,
         case when p.tipo = 'medicao' then round(p.saldo - p.t, 3) end,
         me.decisao, coalesce(me.decisao_motivo, sd.observacao), p.total
    from pagina p
    left join public.obra o on o.id = p.obra_id
    left join public.lote_usinagem lu on p.tipo = 'consumo' and lu.id = p.ref_id
    left join lateral (select p.obra_id in (select public.pode_ver_relatorios_obra_ids()) as ve) v on true
    left join lateral (select public.fn_teor_laboratorio(lu.id, p.teor_pct) as pct where p.tipo = 'consumo' and v.ve) lab on true
    left join public.ligante_entrega en on p.tipo = 'chegada' and en.id = p.ref_id
    left join public.ligante_pedido pe on pe.id = en.pedido_id
    left join lateral (select x.nota_numero, x.tanque_id from public.ligante_recebimento x where x.entrega_id = en.id order by x.numero desc limit 1) r on true
    left join public.tanque_ligante tq on tq.id = r.tanque_id
    left join public.ligante_medicao me on p.tipo in ('abertura', 'medicao') and me.id = p.ref_id
    left join public.ligante_saida_direta sd on p.tipo = 'saida_direta' and sd.id = p.ref_id
   order by p.quando desc, p.ordem desc, p.ref_id desc, p.obra_id desc;
end $$;

-- Quanto cada obra gastou no período: massa e saída direta. Positivo.
create function public.ligante_consumo_obra(p_conta uuid, p_de date default null, p_ate date default null)
    returns table (obra_id uuid, obra_nome text, outra_concessao boolean, t numeric)
    language plpgsql stable security definer
    set search_path to ''
    as $$
#variable_conflict use_column
begin
  if p_conta is null or not exists (select 1 from public.ligante_conta_ids() i where i = p_conta) then
    raise exception 'Conta não encontrada.' using errcode = 'P0002';
  end if;
  return query
  select g.obra_id, o.nome, not public.user_has_obra(g.obra_id), round(g.t, 3)
    from (select m.obra_id, -sum(m.t) as t
            from public.fn_ligante_movimentos(p_conta) m
           where m.tipo in ('consumo', 'saida_direta')
             and (p_de is null or (m.quando at time zone 'America/Sao_Paulo')::date >= p_de)
             and (p_ate is null or (m.quando at time zone 'America/Sao_Paulo')::date <= p_ate)
           group by m.obra_id) g
    join public.obra o on o.id = g.obra_id
   order by g.t desc, o.nome;
end $$;

-- ---------------------------------------------------------------------------
-- 4. Gravação
-- ---------------------------------------------------------------------------

-- Mede os tanques da conta. A primeira medição válida abre a conta e é só do gestor; as outras, também do operador e do fiscal da usina.
-- `p_tanques`: [{tanque_id, volume_m3, temperatura_c, t}], um item para cada tanque ativo daquele ligante na usina. Usina sem tanque cadastrado: só `p_total`.
-- As toneladas são digitadas: a tabela que corrige o volume pela temperatura vem da equipe técnica, em outra migration.
create function public.ligante_medir(p_conta uuid, p_medido_em timestamptz, p_tanques jsonb, p_total numeric, p_obs text) returns uuid
    language plpgsql security definer
    set search_path to ''
    as $$
declare
  c public.ligante_conta;
  v_ultima timestamptz;
  v_tanques jsonb;
  v_ativos int;
  v_enviados int;
  v_achados int;
  v_total numeric;
  v_teorico numeric;
  v_id uuid;
begin
  select c0.* into c from public.ligante_conta c0
   where c0.id = p_conta and c0.tenant_id = (select public.current_tenant_id()) and c0.id in (select public.ligante_conta_ids());
  if not found then
    raise exception 'Conta não encontrada.' using errcode = 'P0002';
  end if;
  if not coalesce(public.pode_receber_ligante(c.usina_id), false) then
    raise exception 'Seu papel nesta usina só consulta.' using errcode = '42501';
  end if;
  perform 1 from public.ligante_conta where id = c.id for update;

  select max(m.medido_em) into v_ultima from public.ligante_medicao m where m.conta_id = c.id and m.anulada_em is null;
  if v_ultima is null and not coalesce(public.pode_gerir_ligante(c.usina_id), false) then
    raise exception 'A primeira medição abre a conta: só o gestor ou o administrador registra.' using errcode = '42501';
  end if;
  if p_medido_em is null or p_medido_em > now() + interval '5 minutes' then
    raise exception 'Informe a hora da medição: ela não pode ser no futuro.' using errcode = '23514';
  end if;
  if p_medido_em <= v_ultima then
    raise exception 'Já existe medição nesta hora ou depois dela. Confira a data e a hora.' using errcode = '23514';
  end if;
  if char_length(p_obs) > 500 then
    raise exception 'A observação pode ter até 500 caracteres.' using errcode = '23514';
  end if;

  select count(*) into v_ativos from public.tanque_ligante t
   where t.tenant_id = c.tenant_id and t.usina_id = c.usina_id and t.ligante_id = c.ligante_id and t.ativo;
  if v_ativos = 0 then
    if p_total is null or p_total < 0 or p_total >= 10000000 then
      raise exception 'Informe o total medido, em toneladas.' using errcode = '23514';
    end if;
    v_total := p_total;
    v_tanques := '[]'::jsonb;
  else
    if jsonb_typeof(p_tanques) is distinct from 'array' then
      raise exception 'Informe a medição de todos os tanques deste ligante.' using errcode = '23514';
    end if;
    select count(*), count(distinct t.id),
           sum(x.t), jsonb_agg(jsonb_build_object('tanque_id', t.id, 'codigo', t.codigo, 'volume_m3', x.volume_m3, 'temperatura_c', x.temperatura_c, 't', x.t) order by t.codigo)
      into v_enviados, v_achados, v_total, v_tanques
      from jsonb_to_recordset(p_tanques) as x(tanque_id uuid, volume_m3 numeric, temperatura_c numeric, t numeric)
      left join public.tanque_ligante t on t.id = x.tanque_id and t.tenant_id = c.tenant_id and t.usina_id = c.usina_id and t.ligante_id = c.ligante_id and t.ativo;
    if v_enviados <> v_ativos or v_achados <> v_ativos then
      raise exception 'Informe a medição de todos os tanques deste ligante.' using errcode = '23514';
    end if;
    if exists (select 1 from jsonb_to_recordset(p_tanques) as x(volume_m3 numeric, temperatura_c numeric, t numeric)
                where x.volume_m3 is null or x.volume_m3 < 0 or x.volume_m3 >= 100000 or x.t is null or x.t < 0 or x.t >= 100000
                   or (x.volume_m3 > 0 and x.temperatura_c is null) or x.temperatura_c <= 0 or x.temperatura_c >= 300
                   or (x.volume_m3 = 0) <> (x.t = 0)) then
      raise exception 'Confira o volume, a temperatura e as toneladas de cada tanque.' using errcode = '23514';
    end if;
  end if;

  if v_ultima is not null then
    select sum(f.t) into v_teorico from public.fn_ligante_movimentos(c.id) f where f.quando <= p_medido_em;
  end if;
  insert into public.ligante_medicao (tenant_id, conta_id, medido_em, medido_t, tanques, teorico_t, observacao, registrado_por)
  values (c.tenant_id, c.id, p_medido_em, v_total, v_tanques, round(v_teorico, 3), nullif(btrim(p_obs), ''), (select auth.uid()))
  returning id into v_id;
  return v_id;
end $$;

create function public.ligante_saida_direta_registrar(p_conta uuid, p_obra uuid, p_t numeric, p_saiu_em timestamptz, p_obs text) returns uuid
    language plpgsql security definer
    set search_path to ''
    as $$
declare
  c public.ligante_conta;
  v_id uuid;
begin
  select c0.* into c from public.ligante_conta c0
   where c0.id = p_conta and c0.tenant_id = (select public.current_tenant_id()) and c0.id in (select public.ligante_conta_ids());
  if not found then
    raise exception 'Conta não encontrada.' using errcode = 'P0002';
  end if;
  if not coalesce(public.pode_receber_ligante(c.usina_id), false) then
    raise exception 'Seu papel nesta usina só consulta.' using errcode = '42501';
  end if;
  if not exists (select 1 from public.usina_obra uo join public.obra o on o.id = uo.obra_id and o.excluido_em is null
                  where uo.usina_id = c.usina_id and uo.obra_id = p_obra and uo.tenant_id = c.tenant_id) then
    raise exception 'A obra precisa ser atendida por esta usina.' using errcode = '23503';
  end if;
  if p_t is null or p_t <= 0 or p_t >= 10000000 then
    raise exception 'Informe as toneladas que saíram, maior que zero.' using errcode = '23514';
  end if;
  if p_saiu_em is null or p_saiu_em > now() + interval '5 minutes' then
    raise exception 'Informe a hora da saída: ela não pode ser no futuro.' using errcode = '23514';
  end if;
  if char_length(p_obs) > 500 then
    raise exception 'A observação pode ter até 500 caracteres.' using errcode = '23514';
  end if;
  perform 1 from public.ligante_conta where id = c.id for update;
  -- Conta fechada também cai aqui: sem abertura não há saldo de onde sair, e a linha não apareceria no extrato para o gestor anular.
  if not exists (select 1 from public.ligante_medicao m where m.conta_id = c.id and m.anulada_em is null having min(m.medido_em) < p_saiu_em) then
    raise exception 'A saída direta precisa ser depois da medição que abriu a conta: aquela medição já desconta o que saiu antes.' using errcode = '23514';
  end if;
  insert into public.ligante_saida_direta (tenant_id, conta_id, obra_id, t, saiu_em, observacao, registrado_por)
  values (c.tenant_id, c.id, p_obra, p_t, p_saiu_em, nullif(btrim(p_obs), ''), (select auth.uid()))
  returning id into v_id;
  return v_id;
end $$;

create function public.ligante_saida_direta_anular(p_saida uuid, p_motivo text) returns void
    language plpgsql security definer
    set search_path to ''
    as $$
declare
  c public.ligante_conta;
  v_anulada timestamptz;
begin
  select c0.* into c from public.ligante_saida_direta s join public.ligante_conta c0 on c0.id = s.conta_id
   where s.id = p_saida and c0.tenant_id = (select public.current_tenant_id()) and c0.id in (select public.ligante_conta_ids());
  if not found then
    raise exception 'Saída direta não encontrada.' using errcode = 'P0002';
  end if;
  if not coalesce(public.pode_gerir_ligante(c.usina_id), false) then
    raise exception 'Só o gestor ou o administrador anula a saída direta.' using errcode = '42501';
  end if;
  if coalesce(btrim(p_motivo), '') = '' or char_length(btrim(p_motivo)) > 500 then
    raise exception 'Escreva o motivo, com até 500 caracteres.' using errcode = '23514';
  end if;
  perform 1 from public.ligante_conta where id = c.id for update;
  select s.anulada_em into v_anulada from public.ligante_saida_direta s where s.id = p_saida;
  if v_anulada is not null then
    raise exception 'Esta saída direta já foi anulada.' using errcode = '23514';
  end if;
  update public.ligante_saida_direta set anulada_em = now(), anulada_por = (select auth.uid()), anulada_motivo = btrim(p_motivo) where id = p_saida;
end $$;

revoke all on function public.ligante_contas(), public.ligante_extrato(uuid, date, date, int, int), public.ligante_consumo_obra(uuid, date, date),
                       public.ligante_medir(uuid, timestamptz, jsonb, numeric, text),
                       public.ligante_saida_direta_registrar(uuid, uuid, numeric, timestamptz, text),
                       public.ligante_saida_direta_anular(uuid, text) from public, anon;
grant execute on function public.ligante_contas(), public.ligante_extrato(uuid, date, date, int, int), public.ligante_consumo_obra(uuid, date, date),
                          public.ligante_medir(uuid, timestamptz, jsonb, numeric, text),
                          public.ligante_saida_direta_registrar(uuid, uuid, numeric, timestamptz, text),
                          public.ligante_saida_direta_anular(uuid, text) to authenticated;

-- ---------------------------------------------------------------------------
-- 5. Depois do primeiro lote, o ligante e o teor da receita não mudam
-- ---------------------------------------------------------------------------

-- A receita já desconta ligante de algum lote? Só responde sobre receita do cliente da sessão. É `definer` porque quem edita a receita pode não ler o lote.
create function public.dosagem_teor_travado(p_dosagem uuid) returns boolean
    language sql stable security definer
    set search_path to ''
    as $$
  select exists (select 1 from public.projeto_dosagem d
                  where d.id = p_dosagem and d.tenant_id = (select public.current_tenant_id()) and d.teor_ligante_alvo > 0
                    and exists (select 1 from public.lote_usinagem l where l.dosagem_id = d.id))
$$;
revoke all on function public.dosagem_teor_travado(uuid) from public, anon;
grant execute on function public.dosagem_teor_travado(uuid) to authenticated;
comment on function public.dosagem_teor_travado(uuid) is 'Verdadeiro quando a receita tem ligante e já tem lote: ligante e teor não mudam mais. 0250.';

-- Como as outras travas da receita, vale para a sessão da pessoa; o recálculo do cabeçalho, que roda como dono do banco, passa.
create function public.fn_dosagem_teor_travado() returns trigger
    language plpgsql
    set search_path to ''
    as $$
declare
  v_receita uuid;
begin
  if public.fn_chamador_privilegiado(tg_relid) then
    return coalesce(new, old);
  end if;
  if tg_table_name = 'projeto_dosagem' then
    if new.ligante_id is distinct from old.ligante_id or new.teor_ligante_alvo is distinct from old.teor_ligante_alvo then
      v_receita := old.id;
    end if;
  elsif tg_op = 'UPDATE' then
    if (old.classe in ('CAP', 'EMULSAO') or new.classe in ('CAP', 'EMULSAO'))
       and (new.classe, new.ligante_id, new.percentual, new.dosagem_id) is distinct from (old.classe, old.ligante_id, old.percentual, old.dosagem_id) then
      v_receita := old.dosagem_id;
      if public.dosagem_teor_travado(new.dosagem_id) then
        v_receita := new.dosagem_id;
      end if;
    end if;
  elsif tg_op = 'INSERT' then
    if new.classe in ('CAP', 'EMULSAO') then
      v_receita := new.dosagem_id;
    end if;
  elsif old.classe in ('CAP', 'EMULSAO') then
    v_receita := old.dosagem_id;
  end if;
  if v_receita is not null and public.dosagem_teor_travado(v_receita) then
    raise exception 'Esta receita já tem lote: o ligante e o teor não mudam. Crie uma nova revisão.' using errcode = '23514';
  end if;
  return coalesce(new, old);
end $$;
revoke all on function public.fn_dosagem_teor_travado() from public, anon, authenticated;

create trigger trg_dosagem_teor_travado before update on public.projeto_dosagem
    for each row execute function public.fn_dosagem_teor_travado();
create trigger trg_dosagem_componente_teor_travado before insert or delete or update on public.projeto_dosagem_componente
    for each row execute function public.fn_dosagem_teor_travado();
