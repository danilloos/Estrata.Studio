-- 0253 — conta de ligante da usina: o sistema calcula as toneladas do tanque, com o volume corrigido para 20 °C.
--
-- Decisão do dono: o ligante quente ocupa mais espaço, e as toneladas digitadas erravam por isso. O sistema passa a calcular toneladas = volume medido × fator de
-- correção × densidade a 20 °C, e a tela não deixa digitar. Medição antiga não muda.
--
-- Fatores (endereço, data da coleta e resumo digital de cada fonte em docs/tecnica/08-fontes-dos-calculos.md):
--   · CAP: Tabela II da Resolução ANP 894/2022 (densidade a 20 °C na linha, temperatura observada na coluna). A migration guarda 8 densidades e 9 temperaturas da
--     tabela e interpola entre elas; a diferença para os valores impressos fica em 0,0001 (C1573). Densidade abaixo de 1.000 kg/m³ para em 150 °C, como na tabela.
--   · Emulsão: a ANP não tem tabela própria. Vale a do Office of State Aid Road Construction do Mississippi (SOP SA II-3-11): 1 − 0,00025 × (°F − 60), de 50 a
--     175 °F. A base dela é 60 °F; dividir por 0,998 (o fator dela a 68 °F) leva a base para 20 °C.
--   · Asfalto diluído: sem tabela decidida. As toneladas continuam digitadas.
--
-- Densidade a 20 °C: a do certificado da última carga que chegou antes da medição, naquele tanque ou sem tanque informado; se ela veio sem densidade, a do cadastro
-- do tanque. Sem nenhuma das duas, ou fora da tabela, a medição fica registrada sem toneladas (`medido_t` nulo): não muda o saldo e não recebe decisão.
-- A medição que abre a conta precisa das toneladas; sem elas é recusada, e por isso a regra do saldo (0250) não muda.
--
-- O que muda:
--   1. Coluna `ligante_recebimento.densidade_20_kgm3`; `ligante_medicao.medido_t` aceita nulo.
--   2. Funções internas: `fn_ligante_fator_anp`, `fn_ligante_fator_emulsao` e `fn_ligante_calcular_tanques`.
--   3. `ligante_medicao_calcular`: a mesma conta, só leitura, para a tela mostrar antes de gravar.
--   4. As três funções da chegada ganham `p_densidade`, opcional. `ligante_medir` ignora a tonelada digitada. `ligante_medicao_decidir` recusa medição sem toneladas.
--
-- SQLSTATE das recusas, como na 0249. O aplicativo anterior continua funcionando com este banco: chama as funções sem `p_densidade` e a tonelada que ele manda é ignorada.
-- Desfazer: recriar as cinco funções como na 0249, na 0250 e na 0251, e apagar as quatro novas. A coluna pode ficar; `medido_t` só volta a ser obrigatório se
-- nenhuma medição ficou sem toneladas.
-- Teste: C1573 em diante de db/tests/rls_isolation_test.sql.

set local lock_timeout = '5s';

-- ---------------------------------------------------------------------------
-- 1. Colunas
-- ---------------------------------------------------------------------------

alter table public.ligante_recebimento add column densidade_20_kgm3 numeric(6,1)
  constraint ligante_recebimento_densidade_check check (densidade_20_kgm3 between 900 and 1100);
comment on column public.ligante_recebimento.densidade_20_kgm3 is 'Densidade a 20 °C do certificado da carga, em kg/m³. Nula: o certificado não informou. 0253.';

alter table public.ligante_medicao alter column medido_t drop not null;
comment on column public.ligante_medicao.medido_t is
  'Toneladas medidas. Desde a 0253, calculadas: volume × fator × densidade a 20 °C. Nula: faltou densidade em algum tanque ou a medida ficou fora da tabela.';
comment on column public.ligante_medicao.tanques is
  'Um item por tanque: tanque_id, codigo, volume_m3, temperatura_c, t. Desde a 0253, também fator, volume_20_m3, densidade_20, densidade_origem (certificado ou tanque), recebimento_id, tabela (anp ou mississippi) e motivo_sem_t (sem_densidade ou fora_da_tabela). Item com volume e sem tabela: toneladas digitadas.';
comment on column public.tanque_ligante.densidade_estoque_kgm3 is
  'Densidade a 20 °C do ligante do tanque, em kg/m³. Vale quando a última carga veio sem a densidade do certificado. 0253.';

-- ---------------------------------------------------------------------------
-- 2. O cálculo (interno)
-- ---------------------------------------------------------------------------

-- Fator que leva o volume do CAP para 20 °C. Densidade a 20 °C em kg/m³, temperatura em °C. Fora da tabela: nulo.
create function public.fn_ligante_fator_anp(p_densidade numeric, p_temperatura numeric) returns numeric
    language plpgsql immutable
    set search_path to ''
    as $$
declare
  -- Linhas: densidade. Colunas: 0, 25, 50, 75, 100, 125, 150, 175 e 200 °C. A linha 996 existe porque a tabela deixa de variar entre 996 e 1.000.
  -- O valor de 1.020 a 25 °C é a média dos vizinhos: a página 143 do PDF oficial repete outra tabela no lugar dele.
  d constant numeric[] := array[980, 996, 1000, 1020, 1040, 1060, 1080, 1098];
  f constant numeric[] := array[
    [1.0135, 0.9967, 0.9803, 0.9643, 0.9487, 0.9336, 0.9188, null,   null],
    [1.0133, 0.9967, 0.9807, 0.9650, 0.9498, 0.9351, 0.9208, null,   null],
    [1.0132, 0.9967, 0.9807, 0.9651, 0.9500, 0.9352, 0.9208, 0.9069, 0.8933],
    [1.0128, 0.9968, 0.9811, 0.9657, 0.9504, 0.9354, 0.9207, 0.9061, 0.8918],
    [1.0124, 0.9969, 0.9815, 0.9662, 0.9509, 0.9357, 0.9205, 0.9054, 0.8903],
    [1.0120, 0.9970, 0.9819, 0.9667, 0.9514, 0.9359, 0.9204, 0.9047, 0.8889],
    [1.0116, 0.9971, 0.9823, 0.9672, 0.9518, 0.9362, 0.9202, 0.9040, 0.8875],
    [1.0113, 0.9971, 0.9826, 0.9676, 0.9522, 0.9364, 0.9201, 0.9035, 0.8864]];
  i int := 1;
  j int;
  pd numeric;
  pt numeric;
  v numeric := 0;
begin
  if p_densidade is null or p_temperatura is null or p_densidade < 980 or p_densidade > 1098 or p_temperatura < 0 or p_temperatura > 200 then
    return null;
  end if;
  while i < 7 and d[i + 1] <= p_densidade loop
    i := i + 1;
  end loop;
  j := least(floor(p_temperatura / 25)::int, 7) + 1;
  pd := (p_densidade - d[i]) / (d[i + 1] - d[i]);
  pt := (p_temperatura - (j - 1) * 25) / 25;
  -- Peso zero não lê o canto: em 150 °C cravados, a coluna de 175 °C pode não existir.
  if pd < 1 and pt < 1 then v := v + f[i][j] * (1 - pd) * (1 - pt); end if;
  if pd > 0 and pt < 1 then v := v + f[i + 1][j] * pd * (1 - pt); end if;
  if pd < 1 and pt > 0 then v := v + f[i][j + 1] * (1 - pd) * pt; end if;
  if pd > 0 and pt > 0 then v := v + f[i + 1][j + 1] * pd * pt; end if;
  return round(v, 4);
end $$;

-- Fator que leva o volume da emulsão para 20 °C. Fora de 50 a 175 °F (10 a 79,4 °C): nulo.
create function public.fn_ligante_fator_emulsao(p_temperatura numeric) returns numeric
    language sql immutable
    set search_path to ''
    as $$
  select case when p_temperatura * 1.8 + 32 between 50 and 175 then round((1 - 0.00025 * (p_temperatura * 1.8 + 32 - 60)) / 0.998, 4) end
$$;

-- Calcula cada tanque de uma medição. `p_tanques`: [{tanque_id, volume_m3, temperatura_c, t}]; `t` só vale para asfalto diluído. Devolve os itens como ficam gravados.
-- Quem chama confere antes a conta, o alcance e o papel.
create function public.fn_ligante_calcular_tanques(p_conta uuid, p_medido_em timestamptz, p_tanques jsonb) returns jsonb
    language plpgsql stable security definer
    set search_path to ''
    as $$
declare
  c public.ligante_conta;
  tq public.tanque_ligante;
  v_categoria text;
  x record;
  r record;
  v_densidade numeric;
  v_origem text;
  v_recebimento uuid;
  v_fator numeric;
  v_item jsonb;
  v_itens jsonb := '[]'::jsonb;
begin
  select * into c from public.ligante_conta where id = p_conta;
  select l.categoria into v_categoria from public.ligante l where l.id = c.ligante_id;

  if exists (select 1 from jsonb_to_recordset(p_tanques) as y(volume_m3 numeric, temperatura_c numeric, t numeric)
              where y.volume_m3 is null or y.volume_m3 < 0 or y.volume_m3 >= 100000
                 or (y.volume_m3 > 0 and y.temperatura_c is null) or y.temperatura_c <= 0 or y.temperatura_c >= 300
                 or (v_categoria = 'asfalto_diluido' and (y.t is null or y.t < 0 or y.t >= 100000 or (y.volume_m3 = 0) <> (y.t = 0)))) then
    raise exception 'Confira o volume, a temperatura e as toneladas de cada tanque.' using errcode = '23514';
  end if;

  for x in select y.* from jsonb_to_recordset(p_tanques) as y(tanque_id uuid, volume_m3 numeric, temperatura_c numeric, t numeric)
            left join public.tanque_ligante k on k.id = y.tanque_id order by k.codigo, y.tanque_id
  loop
    select * into tq from public.tanque_ligante k
     where k.id = x.tanque_id and k.tenant_id = c.tenant_id and k.usina_id = c.usina_id and k.ligante_id = c.ligante_id and k.ativo;
    if not found then
      raise exception 'Informe a medição de todos os tanques deste ligante.' using errcode = '23514';
    end if;
    v_item := jsonb_build_object('tanque_id', tq.id, 'codigo', tq.codigo, 'volume_m3', x.volume_m3, 'temperatura_c', x.temperatura_c);

    if v_categoria = 'asfalto_diluido' then
      v_item := v_item || jsonb_build_object('t', x.t);
    elsif x.volume_m3 = 0 then
      v_item := v_item || jsonb_build_object('t', 0);
    else
      -- A última carga até a hora da medição, neste tanque ou sem tanque informado. A chegada que vale é a de maior número.
      v_densidade := null; v_origem := null; v_recebimento := null;
      select u.id, u.densidade_20_kgm3 into r
        from public.ligante_entrega e
        join lateral (select z.* from public.ligante_recebimento z where z.entrega_id = e.id order by z.numero desc limit 1) u on not u.anulado
       where e.conta_id = c.id and e.cancelada_em is null and u.chegou_em <= p_medido_em and (u.tanque_id = tq.id or u.tanque_id is null)
       order by u.chegou_em desc, u.numero desc limit 1;
      if r.densidade_20_kgm3 is not null then
        v_densidade := r.densidade_20_kgm3; v_origem := 'certificado'; v_recebimento := r.id;
      elsif tq.densidade_estoque_kgm3 is not null then
        v_densidade := tq.densidade_estoque_kgm3; v_origem := 'tanque';
      end if;
      -- Densidade antiga do cadastro, de antes da faixa 900 a 1.100, conta como fora da tabela.
      v_fator := case when v_categoria like 'cap%' then public.fn_ligante_fator_anp(v_densidade, x.temperatura_c)
                      when v_densidade between 900 and 1100 then public.fn_ligante_fator_emulsao(x.temperatura_c) end;
      v_item := v_item || jsonb_build_object(
        't', round(x.volume_m3 * v_fator * v_densidade / 1000, 3), 'fator', v_fator, 'volume_20_m3', round(x.volume_m3 * v_fator, 3),
        'densidade_20', v_densidade, 'densidade_origem', v_origem, 'recebimento_id', v_recebimento,
        'tabela', case when v_categoria like 'cap%' then 'anp' else 'mississippi' end,
        'motivo_sem_t', case when v_densidade is null then 'sem_densidade' when v_fator is null then 'fora_da_tabela' end);
    end if;
    v_itens := v_itens || jsonb_build_array(v_item);
  end loop;
  return v_itens;
end $$;

revoke all on function public.fn_ligante_fator_anp(numeric, numeric), public.fn_ligante_fator_emulsao(numeric),
                       public.fn_ligante_calcular_tanques(uuid, timestamptz, jsonb) from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- 3. A conta antes de gravar, para a tela
-- ---------------------------------------------------------------------------

-- Aceita só parte dos tanques: a pessoa preenche um de cada vez. Quem pode medir pode calcular.
create function public.ligante_medicao_calcular(p_conta uuid, p_medido_em timestamptz, p_tanques jsonb) returns jsonb
    language plpgsql stable security definer
    set search_path to ''
    as $$
declare
  c public.ligante_conta;
begin
  select c0.* into c from public.ligante_conta c0
   where c0.id = p_conta and c0.tenant_id = (select public.current_tenant_id()) and c0.id in (select public.ligante_conta_ids());
  if not found then
    raise exception 'Conta não encontrada.' using errcode = 'P0002';
  end if;
  if not coalesce(public.pode_receber_ligante(c.usina_id), false) then
    raise exception 'Seu papel nesta usina só consulta.' using errcode = '42501';
  end if;
  if p_medido_em is null then
    raise exception 'Informe a hora da medição: ela não pode ser no futuro.' using errcode = '23514';
  end if;
  if jsonb_typeof(p_tanques) is distinct from 'array' or jsonb_array_length(p_tanques) > 100 then
    raise exception 'Confira o volume, a temperatura e as toneladas de cada tanque.' using errcode = '23514';
  end if;
  return public.fn_ligante_calcular_tanques(c.id, p_medido_em, p_tanques);
end $$;
revoke all on function public.ligante_medicao_calcular(uuid, timestamptz, jsonb) from public, anon;
grant execute on function public.ligante_medicao_calcular(uuid, timestamptz, jsonb) to authenticated;
comment on function public.ligante_medicao_calcular(uuid, timestamptz, jsonb) is
  'Toneladas de cada tanque como a medição vai gravar: fator, volume a 20 °C, densidade usada e de onde ela veio. Não grava nada. 0253.';

-- ---------------------------------------------------------------------------
-- 4. A chegada recebe a densidade do certificado
-- ---------------------------------------------------------------------------
-- Os corpos são os da 0249; muda a densidade. Apagar e criar, porque mais um parâmetro opcional com o mesmo nome deixaria duas funções ambíguas.

drop function public.ligante_receber(uuid, numeric, text, uuid, uuid, timestamptz);
drop function public.ligante_receber_do_pedido(uuid, numeric, text, uuid, uuid, timestamptz);
drop function public.ligante_recebimento_corrigir(uuid, numeric, text, uuid, uuid, timestamptz, boolean, text);
drop function public.fn_ligante_recebimento_grava(uuid, numeric, text, uuid, uuid, timestamptz, boolean, text);

create function public.fn_ligante_recebimento_grava(p_entrega uuid, p_peso numeric, p_nota_numero text, p_nota_id uuid, p_tanque uuid, p_chegou_em timestamptz,
                                                    p_anular boolean, p_motivo text, p_densidade numeric) returns uuid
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
  v_id uuid;
begin
  select * into e from public.ligante_entrega where id = p_entrega;
  select * into c from public.ligante_conta where id = e.conta_id;
  select * into ult from public.ligante_recebimento where entrega_id = e.id order by numero desc limit 1;

  if p_anular then
    v_peso := 0; v_num := ult.nota_numero; v_chegou := ult.chegou_em; v_tanque := ult.tanque_id; v_nota := e.nota_fiscal_id; v_densidade := ult.densidade_20_kgm3;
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
    -- Mesmo fornecedor e mesmo número na mesma usina (de qualquer ligante): só uma chegada confirmada.
    if exists (
      select 1
        from public.ligante_entrega x
        join public.ligante_conta cx on cx.id = x.conta_id
        join lateral (select r.* from public.ligante_recebimento r where r.entrega_id = x.id order by r.numero desc limit 1) u on true
       where cx.usina_id = c.usina_id and x.fornecedor_id = e.fornecedor_id and x.id <> e.id and x.cancelada_em is null
         and not u.anulado and public.fn_ligante_nota_chave(u.nota_numero) = public.fn_ligante_nota_chave(v_num)) then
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

  insert into public.ligante_recebimento (tenant_id, entrega_id, peso_t, anulado, nota_numero, tanque_id, chegou_em, motivo_correcao, registrado_por, densidade_20_kgm3)
  values (c.tenant_id, e.id, v_peso, coalesce(p_anular, false), v_num, v_tanque, v_chegou, nullif(btrim(p_motivo), ''), auth.uid(), v_densidade)
  returning id into v_id;
  if e.nota_fiscal_id is distinct from v_nota then
    update public.ligante_entrega set nota_fiscal_id = v_nota where id = e.id;
  end if;
  return v_id;
end $$;
revoke all on function public.fn_ligante_recebimento_grava(uuid, numeric, text, uuid, uuid, timestamptz, boolean, text, numeric) from public, anon, authenticated;

-- Primeira confirmação da chegada de uma entrega a caminho: operador, fiscal da usina ou gestor. Devolve o registro gravado.
create function public.ligante_receber(p_entrega uuid, p_peso numeric, p_nota_numero text, p_nota_id uuid, p_tanque uuid, p_chegou_em timestamptz,
                                       p_densidade numeric default null) returns uuid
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
  return public.fn_ligante_recebimento_grava(e.id, p_peso, p_nota_numero, p_nota_id, p_tanque, p_chegou_em, false, null, p_densidade);
end $$;

-- Pedido aberto e nenhum caminhão marcado a caminho: cria a entrega e confirma a chegada na mesma transação. Devolve a entrega criada.
create function public.ligante_receber_do_pedido(p_pedido uuid, p_peso numeric, p_nota_numero text, p_nota_id uuid, p_tanque uuid, p_chegou_em timestamptz,
                                                 p_densidade numeric default null) returns uuid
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
  perform public.fn_ligante_recebimento_grava(v_id, p_peso, p_nota_numero, p_nota_id, p_tanque, p_chegou_em, false, null, p_densidade);
  return v_id;
end $$;

-- Corrige ou anula a chegada: só o gestor, com motivo. Os dados informados formam o registro inteiro (densidade nula apaga a que havia). Anular repete a densidade.
create function public.ligante_recebimento_corrigir(p_entrega uuid, p_peso numeric, p_nota_numero text, p_nota_id uuid, p_tanque uuid, p_chegou_em timestamptz,
                                                    p_anular boolean, p_motivo text, p_densidade numeric default null) returns uuid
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
  return public.fn_ligante_recebimento_grava(e.id, p_peso, p_nota_numero, p_nota_id, p_tanque, p_chegou_em, coalesce(p_anular, false), v_motivo, p_densidade);
end $$;

revoke all on function public.ligante_receber(uuid, numeric, text, uuid, uuid, timestamptz, numeric),
                       public.ligante_receber_do_pedido(uuid, numeric, text, uuid, uuid, timestamptz, numeric),
                       public.ligante_recebimento_corrigir(uuid, numeric, text, uuid, uuid, timestamptz, boolean, text, numeric) from public, anon;
grant execute on function public.ligante_receber(uuid, numeric, text, uuid, uuid, timestamptz, numeric),
                          public.ligante_receber_do_pedido(uuid, numeric, text, uuid, uuid, timestamptz, numeric),
                          public.ligante_recebimento_corrigir(uuid, numeric, text, uuid, uuid, timestamptz, boolean, text, numeric) to authenticated;

-- ---------------------------------------------------------------------------
-- 5. A medição grava a conta do sistema
-- ---------------------------------------------------------------------------

-- Mede os tanques da conta. A primeira medição válida abre a conta e é só do gestor; as outras, também do operador e do fiscal da usina.
-- `p_tanques`: um item para cada tanque ativo daquele ligante na usina. As toneladas saem de `fn_ligante_calcular_tanques`; as digitadas só valem para asfalto diluído.
-- Usina sem tanque cadastrado: só o total zero (ou o total digitado, no asfalto diluído).
create or replace function public.ligante_medir(p_conta uuid, p_medido_em timestamptz, p_tanques jsonb, p_total numeric, p_obs text) returns uuid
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
  v_digitada boolean;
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

  select l.categoria = 'asfalto_diluido' into v_digitada from public.ligante l where l.id = c.ligante_id;
  select count(*) into v_ativos from public.tanque_ligante t
   where t.tenant_id = c.tenant_id and t.usina_id = c.usina_id and t.ligante_id = c.ligante_id and t.ativo;
  if v_ativos = 0 then
    if p_total is null or p_total < 0 or p_total >= 10000000 then
      raise exception 'Informe o total medido, em toneladas.' using errcode = '23514';
    end if;
    -- Sem tanque não há volume nem temperatura: só a conta que começa vazia passa.
    if p_total > 0 and not v_digitada then
      raise exception 'Cadastre o tanque deste ligante na usina: o sistema calcula as toneladas pelo volume e pela temperatura.' using errcode = '23514';
    end if;
    v_total := p_total;
    v_tanques := '[]'::jsonb;
  else
    if jsonb_typeof(p_tanques) is distinct from 'array' then
      raise exception 'Informe a medição de todos os tanques deste ligante.' using errcode = '23514';
    end if;
    v_tanques := public.fn_ligante_calcular_tanques(c.id, p_medido_em, p_tanques);
    select count(*), count(distinct x ->> 'tanque_id'), case when count(x ->> 't') = count(*) then sum((x ->> 't')::numeric) end
      into v_enviados, v_achados, v_total
      from jsonb_array_elements(v_tanques) x;
    if v_enviados <> v_ativos or v_achados <> v_ativos then
      raise exception 'Informe a medição de todos os tanques deste ligante.' using errcode = '23514';
    end if;
  end if;
  if v_total is null and v_ultima is null then
    raise exception 'A medição que abre a conta precisa das toneladas. Confira a densidade a 20 °C e a temperatura do tanque.' using errcode = '23514';
  end if;

  if v_ultima is not null then
    select sum(f.t) into v_teorico from public.fn_ligante_movimentos(c.id) f where f.quando <= p_medido_em;
  end if;
  insert into public.ligante_medicao (tenant_id, conta_id, medido_em, medido_t, tanques, teorico_t, observacao, registrado_por)
  values (c.tenant_id, c.id, p_medido_em, v_total, v_tanques, round(v_teorico, 3), nullif(btrim(p_obs), ''), (select auth.uid()))
  returning id into v_id;
  return v_id;
end $$;

-- Corpo da 0251, mais a recusa da medição sem toneladas.
create or replace function public.ligante_medicao_decidir(p_medicao uuid, p_decisao text, p_diferenca numeric, p_motivo text) returns void
    language plpgsql security definer
    set search_path to ''
    as $$
declare
  c public.ligante_conta;
  m public.ligante_medicao;
  v_diferenca numeric;
begin
  select c0.* into c from public.ligante_medicao x join public.ligante_conta c0 on c0.id = x.conta_id
   where x.id = p_medicao and c0.tenant_id = (select public.current_tenant_id()) and c0.id in (select public.ligante_conta_ids());
  if not found then
    raise exception 'Medição não encontrada.' using errcode = 'P0002';
  end if;
  if not coalesce(public.pode_gerir_ligante(c.usina_id), false) then
    raise exception 'Só o gestor ou o administrador decide a diferença da medição.' using errcode = '42501';
  end if;
  if p_decisao is null or p_decisao not in ('ajustar', 'manter') then
    raise exception 'Escolha ajustar ou manter o saldo.' using errcode = '23514';
  end if;
  if coalesce(btrim(p_motivo), '') = '' or char_length(btrim(p_motivo)) > 500 then
    raise exception 'Escreva o motivo, com até 500 caracteres.' using errcode = '23514';
  end if;

  perform 1 from public.ligante_conta where id = c.id for update;
  select x.* into m from public.ligante_medicao x where x.id = p_medicao;
  if m.anulada_em is not null then
    raise exception 'Esta medição já foi anulada.' using errcode = '23514';
  end if;
  if m.medido_t is null then
    raise exception 'Esta medição ficou sem toneladas: não há diferença a decidir.' using errcode = '23514';
  end if;
  if m.decisao is not null then
    raise exception 'A diferença desta medição já foi decidida. Para refazer, anule a medição e registre outra.' using errcode = '23514';
  end if;
  if exists (select 1 from public.ligante_medicao x where x.conta_id = c.id and x.anulada_em is null and x.medido_em > m.medido_em) then
    raise exception 'Esta medição já não é a última. Atualize a página.' using errcode = '23514';
  end if;
  if not exists (select 1 from public.ligante_medicao x where x.conta_id = c.id and x.anulada_em is null and x.medido_em < m.medido_em) then
    raise exception 'Esta medição abriu a conta: não há diferença a decidir.' using errcode = '23514';
  end if;

  select round(m.medido_t - sum(f.t), 3) into v_diferenca from public.fn_ligante_movimentos(c.id) f where f.quando <= m.medido_em and f.ref_id <> m.id;
  if v_diferenca is distinct from round(p_diferenca, 3) then
    raise exception 'A diferença mudou desde que a tela abriu. Atualize a página e confira.' using errcode = '23514';
  end if;
  update public.ligante_medicao
     set decisao = p_decisao, ajuste_t = case p_decisao when 'ajustar' then v_diferenca else 0 end, decisao_motivo = btrim(p_motivo), decidido_por = (select auth.uid()), decidido_em = now()
   where id = m.id;
end $$;
