-- 0255 — conta de ligante da usina: série da nota fiscal na chegada e conta aberta sem pedido.
--
-- Decisão do dono: (a) duas notas do mesmo fornecedor podem ter o mesmo número em séries diferentes, então a chegada passa a guardar a série; (b) a usina que já tem
-- ligante no tanque não precisa de um pedido para começar a conta: o gestor cria a conta e registra a primeira medição.
--
-- O que muda:
--   1. Coluna `ligante_recebimento.nota_serie`. Registro antigo fica nulo: a tela mostra "série não informada".
--   2. Função interna `fn_ligante_serie_chave`: "001", "1" e " 1 " são a mesma série.
--   3. As três funções da chegada ganham `p_serie`, opcional no banco e obrigatória na tela. Nota repetida: mesmo fornecedor, número e série; sem série em uma das duas,
--      vale só o número, como antes.
--   4. `ligante_extrato` escreve a série junto do número da nota.
--   5. `ligante_conta_abrir`: cria a conta sem pedido. Só o gestor da usina ou o administrador. Conta que já existe volta como está.
--
-- SQLSTATE das recusas, como na 0249. O aplicativo anterior continua funcionando com este banco: chama as funções sem `p_serie`.
-- Desfazer: recriar as quatro funções da chegada como na 0253 e o extrato como na 0250, e apagar as duas novas. A coluna pode ficar.
-- Teste: C1591 em diante de db/tests/rls_isolation_test.sql.

set local lock_timeout = '5s';

-- ---------------------------------------------------------------------------
-- 1. A série
-- ---------------------------------------------------------------------------

alter table public.ligante_recebimento add column nota_serie text
  constraint ligante_recebimento_serie_check check (btrim(nota_serie) <> '' and char_length(nota_serie) <= 10);
comment on column public.ligante_recebimento.nota_serie is 'Série da nota fiscal. Nula: não informada (registro anterior à 0255). 0255.';

-- Compara séries sem diferença de maiúscula, espaço, ponto e zero à esquerda.
create function public.fn_ligante_serie_chave(p text) returns text
    language sql immutable
    set search_path to ''
    as $$
  select regexp_replace(lower(regexp_replace(p, '[[:space:].]', '', 'g')), '^0+(?=.)', '')
$$;
revoke all on function public.fn_ligante_serie_chave(text) from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- 2. A chegada recebe a série
-- ---------------------------------------------------------------------------
-- Os corpos são os da 0253; muda a série. Apagar e criar, porque mais um parâmetro opcional com o mesmo nome deixaria duas funções ambíguas.

drop function public.ligante_receber(uuid, numeric, text, uuid, uuid, timestamptz, numeric);
drop function public.ligante_receber_do_pedido(uuid, numeric, text, uuid, uuid, timestamptz, numeric);
drop function public.ligante_recebimento_corrigir(uuid, numeric, text, uuid, uuid, timestamptz, boolean, text, numeric);
drop function public.fn_ligante_recebimento_grava(uuid, numeric, text, uuid, uuid, timestamptz, boolean, text, numeric);

create function public.fn_ligante_recebimento_grava(p_entrega uuid, p_peso numeric, p_nota_numero text, p_nota_id uuid, p_tanque uuid, p_chegou_em timestamptz,
                                                    p_anular boolean, p_motivo text, p_densidade numeric, p_serie text) returns uuid
    language plpgsql security definer
    set search_path to ''
    as $$
declare
  e public.ligante_entrega;
  c public.ligante_conta;
  ult public.ligante_recebimento;
  n public.nota_fiscal;
  t public.tanque_ligante;
  v_num text := nullif(btrim(p_nota_numero), '');
  v_peso numeric := p_peso;
  v_chegou timestamptz := p_chegou_em;
  v_tanque uuid := p_tanque;
  v_nota uuid := p_nota_id;
  v_densidade numeric := p_densidade;
  v_serie text := nullif(btrim(p_serie), '');
  v_id uuid;
begin
  select * into e from public.ligante_entrega where id = p_entrega;
  select * into c from public.ligante_conta where id = e.conta_id;
  select * into ult from public.ligante_recebimento where entrega_id = e.id order by numero desc limit 1;

  if p_anular then
    v_peso := 0; v_num := ult.nota_numero; v_chegou := ult.chegou_em; v_tanque := ult.tanque_id; v_nota := e.nota_fiscal_id; v_densidade := ult.densidade_20_kgm3; v_serie := ult.nota_serie;
  else
    if v_peso is null or v_peso <= 0 then
      raise exception 'O peso recebido deve ser maior que zero.' using errcode = '23514';
    end if;
    if v_peso >= 10000000 then
      raise exception 'Peso fora do limite.' using errcode = '23514';
    end if;
    if v_densidade < 900 or v_densidade > 1100 then
      raise exception 'A densidade a 20 °C deve ficar entre 900 e 1.100 kg/m³.' using errcode = '23514';
    end if;
    -- Cinco minutos de folga para o relógio adiantado do celular.
    if v_chegou is null or v_chegou > now() + interval '5 minutes' then
      raise exception 'Informe a hora da chegada: ela não pode ser no futuro.' using errcode = '23514';
    end if;
    if v_nota is not null then
      select * into n from public.nota_fiscal where id = v_nota and tenant_id = c.tenant_id;
      if not found or n.usina_id is distinct from c.usina_id or n.ligante_id <> c.ligante_id
         or (n.fornecedor_id is not null and n.fornecedor_id <> e.fornecedor_id) then
        raise exception 'A nota precisa ser da mesma usina, do mesmo ligante e do mesmo fornecedor da entrega.' using errcode = '23503';
      end if;
      if v_num is not null and public.fn_ligante_nota_chave(v_num) <> public.fn_ligante_nota_chave(n.numero) then
        raise exception 'O número digitado não é o da nota escolhida.' using errcode = '23514';
      end if;
      v_num := btrim(n.numero);
      if exists (select 1 from public.ligante_entrega x where x.nota_fiscal_id = v_nota and x.id <> e.id and x.cancelada_em is null) then
        raise exception 'Esta nota já está ligada a outra entrega.' using errcode = '23505';
      end if;
    end if;
    if v_num is null then
      raise exception 'Informe o número da nota fiscal.' using errcode = '23514';
    end if;
    if char_length(v_num) > 60 then
      raise exception 'O número da nota pode ter até 60 caracteres.' using errcode = '23514';
    end if;
    if char_length(v_serie) > 10 then
      raise exception 'A série da nota pode ter até 10 caracteres.' using errcode = '23514';
    end if;
    -- Mesmo fornecedor, número e série na mesma usina (de qualquer ligante): só uma chegada confirmada. Série não informada em uma das duas conta como a mesma nota.
    if exists (
      select 1
        from public.ligante_entrega x
        join public.ligante_conta cx on cx.id = x.conta_id
        join lateral (select r.* from public.ligante_recebimento r where r.entrega_id = x.id order by r.numero desc limit 1) u on true
       where cx.usina_id = c.usina_id and x.fornecedor_id = e.fornecedor_id and x.id <> e.id and x.cancelada_em is null
         and not u.anulado and public.fn_ligante_nota_chave(u.nota_numero) = public.fn_ligante_nota_chave(v_num)
         and (u.nota_serie is null or v_serie is null or public.fn_ligante_serie_chave(u.nota_serie) = public.fn_ligante_serie_chave(v_serie))) then
      raise exception 'Esta nota já foi recebida nesta usina.' using errcode = '23505';
    end if;
    -- O tanque já gravado nesta chegada fica, mesmo desativado depois: corrigir o peso não pode apagar o tanque.
    if v_tanque is not null then
      select * into t from public.tanque_ligante where id = v_tanque and tenant_id = c.tenant_id;
      if not found or t.usina_id <> c.usina_id or t.ligante_id <> c.ligante_id or (not t.ativo and v_tanque is distinct from ult.tanque_id) then
        raise exception 'O tanque precisa ser ativo, da mesma usina e do mesmo ligante da conta.' using errcode = '23503';
      end if;
    end if;
  end if;

  insert into public.ligante_recebimento (tenant_id, entrega_id, peso_t, anulado, nota_numero, tanque_id, chegou_em, motivo_correcao, registrado_por, densidade_20_kgm3, nota_serie)
  values (c.tenant_id, e.id, v_peso, coalesce(p_anular, false), v_num, v_tanque, v_chegou, nullif(btrim(p_motivo), ''), auth.uid(), v_densidade, v_serie)
  returning id into v_id;
  if e.nota_fiscal_id is distinct from v_nota then
    update public.ligante_entrega set nota_fiscal_id = v_nota where id = e.id;
  end if;
  return v_id;
end $$;
revoke all on function public.fn_ligante_recebimento_grava(uuid, numeric, text, uuid, uuid, timestamptz, boolean, text, numeric, text) from public, anon, authenticated;

-- Primeira confirmação da chegada de uma entrega a caminho: operador, fiscal da usina ou gestor. Devolve o registro gravado.
create function public.ligante_receber(p_entrega uuid, p_peso numeric, p_nota_numero text, p_nota_id uuid, p_tanque uuid, p_chegou_em timestamptz,
                                       p_densidade numeric default null, p_serie text default null) returns uuid
    language plpgsql security definer
    set search_path to ''
    as $$
declare
  e public.ligante_entrega;
  c public.ligante_conta;
begin
  select e0.* into e from public.ligante_entrega e0
   where e0.id = p_entrega and e0.tenant_id = (select public.current_tenant_id()) and e0.conta_id in (select public.ligante_conta_ids());
  if not found then
    raise exception 'Entrega não encontrada.' using errcode = 'P0002';
  end if;
  select * into c from public.ligante_conta where id = e.conta_id;
  if not coalesce(public.pode_receber_ligante(c.usina_id), false) then
    raise exception 'Seu papel nesta usina só consulta.' using errcode = '42501';
  end if;
  perform 1 from public.usina where id = c.usina_id for no key update;
  perform 1 from public.ligante_conta where id = c.id for update;
  select * into e from public.ligante_entrega where id = e.id;
  if e.cancelada_em is not null then
    raise exception 'Esta entrega foi cancelada.' using errcode = '23514';
  end if;
  if exists (select 1 from public.ligante_recebimento r where r.entrega_id = e.id) then
    raise exception 'A chegada desta entrega já foi confirmada. Para mudar, o gestor corrige com o motivo.' using errcode = '23505';
  end if;
  return public.fn_ligante_recebimento_grava(e.id, p_peso, p_nota_numero, p_nota_id, p_tanque, p_chegou_em, false, null, p_densidade, p_serie);
end $$;

-- Pedido aberto e nenhum caminhão marcado a caminho: cria a entrega e confirma a chegada na mesma transação. Devolve a entrega criada.
create function public.ligante_receber_do_pedido(p_pedido uuid, p_peso numeric, p_nota_numero text, p_nota_id uuid, p_tanque uuid, p_chegou_em timestamptz,
                                                 p_densidade numeric default null, p_serie text default null) returns uuid
    language plpgsql security definer
    set search_path to ''
    as $$
declare
  p public.ligante_pedido;
  c public.ligante_conta;
  v_id uuid;
begin
  select p0.* into p from public.ligante_pedido p0
   where p0.id = p_pedido and p0.tenant_id = (select public.current_tenant_id()) and p0.conta_id in (select public.ligante_conta_ids());
  if not found then
    raise exception 'Pedido não encontrado.' using errcode = 'P0002';
  end if;
  select * into c from public.ligante_conta where id = p.conta_id;
  if not coalesce(public.pode_receber_ligante(c.usina_id), false) then
    raise exception 'Seu papel nesta usina só consulta.' using errcode = '42501';
  end if;
  if p_peso is null or p_peso <= 0 or p_peso >= 10000000 then
    raise exception 'O peso recebido deve ser maior que zero.' using errcode = '23514';
  end if;
  perform 1 from public.usina where id = c.usina_id for no key update;
  perform 1 from public.ligante_conta where id = c.id for update;
  select * into p from public.ligante_pedido where id = p.id;
  if p.encerrado_em is not null then
    raise exception 'Este pedido está encerrado. Fale com o gestor.' using errcode = '23514';
  end if;
  if exists (select 1 from public.ligante_entrega e where e.pedido_id = p.id and e.cancelada_em is null
               and not coalesce((select not r.anulado from public.ligante_recebimento r where r.entrega_id = e.id order by r.numero desc limit 1), false)) then
    raise exception 'Este pedido já tem caminhão a caminho: confirme a chegada dele.' using errcode = '23514';
  end if;
  insert into public.ligante_entrega (tenant_id, conta_id, pedido_id, fornecedor_id, prevista_t, criado_por)
  values (c.tenant_id, c.id, p.id, p.fornecedor_id, p_peso, auth.uid())
  returning id into v_id;
  perform public.fn_ligante_recebimento_grava(v_id, p_peso, p_nota_numero, p_nota_id, p_tanque, p_chegou_em, false, null, p_densidade, p_serie);
  return v_id;
end $$;

-- Corrige ou anula a chegada: só o gestor, com motivo. Os dados informados formam o registro inteiro (densidade ou série nula apaga a que havia). Anular repete as duas.
create function public.ligante_recebimento_corrigir(p_entrega uuid, p_peso numeric, p_nota_numero text, p_nota_id uuid, p_tanque uuid, p_chegou_em timestamptz,
                                                    p_anular boolean, p_motivo text, p_densidade numeric default null, p_serie text default null) returns uuid
    language plpgsql security definer
    set search_path to ''
    as $$
declare
  e public.ligante_entrega;
  c public.ligante_conta;
  ult public.ligante_recebimento;
  v_motivo text := nullif(btrim(p_motivo), '');
begin
  select e0.* into e from public.ligante_entrega e0
   where e0.id = p_entrega and e0.tenant_id = (select public.current_tenant_id()) and e0.conta_id in (select public.ligante_conta_ids());
  if not found then
    raise exception 'Entrega não encontrada.' using errcode = 'P0002';
  end if;
  select * into c from public.ligante_conta where id = e.conta_id;
  if not coalesce(public.pode_gerir_ligante(c.usina_id), false) then
    raise exception 'Só o gestor ou o administrador corrige a chegada.' using errcode = '42501';
  end if;
  if v_motivo is null or char_length(v_motivo) > 500 then
    raise exception 'Escreva o motivo da correção, com até 500 caracteres.' using errcode = '23514';
  end if;
  perform 1 from public.usina where id = c.usina_id for no key update;
  perform 1 from public.ligante_conta where id = c.id for update;
  select * into e from public.ligante_entrega where id = e.id;
  if e.cancelada_em is not null then
    raise exception 'Esta entrega foi cancelada.' using errcode = '23514';
  end if;
  select * into ult from public.ligante_recebimento r where r.entrega_id = e.id order by r.numero desc limit 1;
  if not found then
    raise exception 'A chegada desta entrega ainda não foi confirmada: use a confirmação de chegada.' using errcode = '23514';
  end if;
  if coalesce(p_anular, false) and ult.anulado then
    raise exception 'A chegada desta entrega já está anulada.' using errcode = '23514';
  end if;
  return public.fn_ligante_recebimento_grava(e.id, p_peso, p_nota_numero, p_nota_id, p_tanque, p_chegou_em, coalesce(p_anular, false), v_motivo, p_densidade, p_serie);
end $$;

revoke all on function public.ligante_receber(uuid, numeric, text, uuid, uuid, timestamptz, numeric, text),
                       public.ligante_receber_do_pedido(uuid, numeric, text, uuid, uuid, timestamptz, numeric, text),
                       public.ligante_recebimento_corrigir(uuid, numeric, text, uuid, uuid, timestamptz, boolean, text, numeric, text) from public, anon;
grant execute on function public.ligante_receber(uuid, numeric, text, uuid, uuid, timestamptz, numeric, text),
                          public.ligante_receber_do_pedido(uuid, numeric, text, uuid, uuid, timestamptz, numeric, text),
                          public.ligante_recebimento_corrigir(uuid, numeric, text, uuid, uuid, timestamptz, boolean, text, numeric, text) to authenticated;

-- ---------------------------------------------------------------------------
-- 3. O extrato escreve a série
-- ---------------------------------------------------------------------------

-- Corpo da 0250; muda só o texto da nota.
create or replace function public.ligante_extrato(p_conta uuid, p_de date default null, p_ate date default null, p_limite int default 50, p_deslocamento int default 0)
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
         r.nota_numero || coalesce(', série ' || r.nota_serie, ''), pe.numero, tq.codigo,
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
    left join lateral (select x.nota_numero, x.nota_serie, x.tanque_id from public.ligante_recebimento x where x.entrega_id = en.id order by x.numero desc limit 1) r on true
    left join public.tanque_ligante tq on tq.id = r.tanque_id
    left join public.ligante_medicao me on p.tipo in ('abertura', 'medicao') and me.id = p.ref_id
    left join public.ligante_saida_direta sd on p.tipo = 'saida_direta' and sd.id = p.ref_id
   order by p.quando desc, p.ordem desc, p.ref_id desc, p.obra_id desc;
end $$;

-- ---------------------------------------------------------------------------
-- 4. Conta sem pedido
-- ---------------------------------------------------------------------------

-- Cria a conta da usina e do ligante sem pedido. O saldo só começa na primeira medição (`ligante_medir`). Devolve a conta, nova ou já existente.
create function public.ligante_conta_abrir(p_usina uuid, p_ligante uuid) returns uuid
    language plpgsql security definer
    set search_path to ''
    as $$
declare
  v_tenant uuid := (select public.current_tenant_id());
  v_id uuid;
begin
  if not exists (select 1 from public.usina u where u.id = p_usina and u.tenant_id = v_tenant and u.excluido_em is null) then
    raise exception 'Usina não encontrada.' using errcode = 'P0002';
  end if;
  if not coalesce(public.pode_gerir_ligante(p_usina), false) then
    raise exception 'Só o gestor ou o administrador abre a conta de ligante desta usina.' using errcode = '42501';
  end if;
  if not exists (select 1 from public.ligante l where l.id = p_ligante and l.ativo) then
    raise exception 'Escolha um ligante ativo do cadastro.' using errcode = '23503';
  end if;
  insert into public.ligante_conta (tenant_id, usina_id, ligante_id, criado_por) values (v_tenant, p_usina, p_ligante, auth.uid())
  on conflict (usina_id, ligante_id) do nothing;
  select c.id into v_id from public.ligante_conta c where c.usina_id = p_usina and c.ligante_id = p_ligante;
  return v_id;
end $$;
revoke all on function public.ligante_conta_abrir(uuid, uuid) from public, anon;
grant execute on function public.ligante_conta_abrir(uuid, uuid) to authenticated;
comment on function public.ligante_conta_abrir(uuid, uuid) is
  'Cria a conta de ligante da usina sem pedido; o saldo começa na primeira medição. Só o gestor da usina ou o administrador. 0255.';
comment on table public.ligante_conta is
  'Conta de ligante: uma por usina e ligante, não por obra. Nasce no primeiro pedido ou quando o gestor a abre sem pedido (0255). É a linha que as funções travam. minimo_t nulo = sem aviso de saldo baixo. 0249.';
