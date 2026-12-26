-- 0233 — testemunho: o código gerado passa a ser CPA-0001 (antes CP-0001).
--
-- Motivo: o corpo de prova de concreto moldado na obra terá código próprio, CPC-0001. O código da peça extraída da pista
-- (sondagem do tipo `testemunho`) passa a ser CPA-0001, para os dois não se confundirem na etiqueta, na ficha e na remessa.
--
-- O que muda (só o prefixo gerado; nada além):
--   1. `fn_sondagem_testemunho_codigo` (gatilho de `sondagem`, versão vigente da 0231): o código sorteado pelo contador sai `CPA-` + número
--      (quatro dígitos, ou o número inteiro acima de 9999). Contador, travas, pulo de código já usado, consumo da reserva, dono
--      (SECURITY DEFINER), `search_path` vazio e privilégios iguais aos da 0231 (`create or replace` mantém dono e privilégios).
--   2. `testemunho_reservar_codigos` (versão vigente da 0231): a reserva nova sai `CPA-` + número. Mesma assinatura, mesmas travas de
--      papel, mesmo limite de 1 a 50, mesmo contador (o número segue de onde parou; não recomeça).
--   3. Comentários de objeto que citavam `CP-0001` passam a citar `CPA-0001` (tabelas `testemunho_contador`, `testemunho_codigo_reserva`,
--      `testemunho_remessa_item` e coluna `sondagem_camada.sufixo`).
--
-- O que NÃO muda:
--   * Código `CP-NNNN` já gravado em testemunho, ou já reservado (livre, usado ou anulado), não é renomeado. Reserva antiga e livre
--     continua válida e usável: o cadastro compara o código recebido com o da reserva, sem olhar o prefixo (a trava de reserva da 0231
--     é por `projeto_id` + `codigo`). A letra da camada (`CP-0001-A`) segue como foi gravada.
--   * Não existe restrição, visão, índice ou outra função que dependa do texto `CP-`: o índice `ux_sondagem_codigo_ativo` e as chaves
--     únicas da reserva (`projeto_id, codigo` e `projeto_id, numero`) comparam o texto inteiro, e o número do contador é único por
--     concessão, então `CP-0007` e `CPA-0007` nunca nascem na mesma concessão.
--   * A regra para investigação de outro tipo continua a da 0231: ela não toma o código de uma reserva da concessão (exato). Nenhuma
--     regra nova de prefixo reservado.
--
-- Falta (fora desta migration): o código `CPC-` do corpo de prova de concreto (outra frente).
-- Desfazer: `create or replace` das duas funções com `'CP-'` no lugar de `'CPA-'` (texto da 0231) e os comentários antigos. Códigos
--   `CPA-` já gerados ficam como estão.
-- Teste: C1287 a C1290 e C1403 em diante de db/tests/rls_isolation_test.sql, db/tests/testemunho_contador_concorrencia_test.sh
--   e db/tests/testemunho_reserva_concorrencia_test.sh.

-- ---------------------------------------------------------------------------
-- 1. Gatilho do código do testemunho (corpo da 0231, só o prefixo muda)
-- ---------------------------------------------------------------------------

create or replace function public.fn_sondagem_testemunho_codigo() returns trigger
    language plpgsql security definer
    set search_path to ''
    as $$
declare
  v_n integer;
  v_sessao uuid;
  v_tentativas integer := 0;
  v_reserva public.testemunho_codigo_reserva;
begin
  if new.tipo is distinct from 'testemunho' then
    -- 0231: investigação de outro tipo (código em texto livre) não toma um código reservado da concessão, livre, usado ou anulado,
    -- que não seja o dela própria. No UPDATE só confere quando código, tipo ou concessão mudaram, para não travar a edição de registro antigo.
    if new.codigo is not null
       and (tg_op = 'INSERT' or new.codigo is distinct from old.codigo or new.tipo is distinct from old.tipo
            or new.projeto_id is distinct from old.projeto_id)
       and exists (select 1 from public.testemunho_codigo_reserva r
                    where r.projeto_id = new.projeto_id and r.codigo = new.codigo and r.sondagem_id is distinct from new.id) then
      raise exception 'Este código de testemunho está reservado para uma etiqueta. Use outro código.' using errcode = '23514';
    end if;
    return new;
  end if;
  if tg_op = 'UPDATE' and old.tipo = 'testemunho' then
    if new.codigo is distinct from old.codigo then
      raise exception 'O código do testemunho é gerado pelo sistema e não muda.' using errcode = '23514';
    end if;
    return new;
  end if;

  v_sessao := (select public.current_tenant_id());
  if not exists (select 1 from public.projeto p where p.id = new.projeto_id and p.tenant_id = new.tenant_id)
     or (v_sessao is not null and v_sessao is distinct from new.tenant_id) then
    raise exception 'Concessão não pertence ao cliente.' using errcode = '42501';
  end if;

  -- 0231: código de reserva da MESMA concessão (qualquer prefixo: CP- antigo ou CPA-). Trava a linha: dois cadastros com o mesmo código
  -- esperam um pelo outro e o segundo já enxerga a reserva usada. Livre: mantém o código e não mexe no contador. Usada ou anulada: recusa.
  select r.* into v_reserva from public.testemunho_codigo_reserva r
   where r.projeto_id = new.projeto_id and r.codigo = new.codigo for update;
  if found then
    if v_reserva.anulado_em is not null then
      raise exception 'Este código de testemunho foi anulado e não pode ser usado.' using errcode = '23514';
    end if;
    if v_reserva.sondagem_id is not null and v_reserva.sondagem_id is distinct from new.id then
      raise exception 'Este código de testemunho já foi usado por outro testemunho.' using errcode = '23514';
    end if;
    return new;
  end if;

  insert into public.testemunho_contador as c (projeto_id, ultimo) values (new.projeto_id, 1)
  on conflict (projeto_id) do update set ultimo = c.ultimo + 1
  returning c.ultimo into v_n;

  -- Outra investigação da concessão pode já usar este código (índice único de código ativo): avança até um livre.
  loop
    new.codigo := 'CPA-' || case when v_n > 9999 then v_n::text else lpad(v_n::text, 4, '0') end;
    exit when not exists (
      select 1 from public.sondagem s
       where s.projeto_id = new.projeto_id and s.codigo = new.codigo and s.excluido_em is null and s.id is distinct from new.id);
    v_tentativas := v_tentativas + 1;
    if v_tentativas > 10000 then
      raise exception 'Não há código de testemunho livre nesta concessão.' using errcode = '23514';
    end if;
    v_n := v_n + 1;
  end loop;
  if v_tentativas > 0 then
    update public.testemunho_contador set ultimo = v_n where projeto_id = new.projeto_id;
  end if;
  return new;
end $$;

-- ---------------------------------------------------------------------------
-- 2. Reserva de códigos (corpo da 0231, só o prefixo muda)
-- ---------------------------------------------------------------------------

create or replace function public.testemunho_reservar_codigos(p_projeto uuid, p_quantidade integer) returns setof public.testemunho_codigo_reserva
    language plpgsql security definer
    set search_path to ''
    as $$
declare
  v_tenant uuid;
  v_lote uuid := gen_random_uuid();
  v_n integer;
  v_cod text;
  v_ids uuid[] := '{}';
  v_id uuid;
  v_i integer;
  v_tentativas integer;
begin
  if p_projeto is null or not coalesce(public.pode_escrever_projeto(p_projeto), false) then
    raise exception 'Seu papel nesta concessão não reserva códigos de testemunho.' using errcode = '42501';
  end if;
  if p_quantidade is null or p_quantidade < 1 or p_quantidade > 50 then
    raise exception 'Reserve de 1 a 50 códigos por vez.' using errcode = '23514';
  end if;
  select tenant_id into v_tenant from public.projeto where id = p_projeto;

  for v_i in 1..p_quantidade loop
    -- Trava a linha do contador até o fim da transação: reservas e cadastros simultâneos da concessão esperam aqui.
    insert into public.testemunho_contador as c (projeto_id, ultimo) values (p_projeto, 1)
    on conflict (projeto_id) do update set ultimo = c.ultimo + 1
    returning c.ultimo into v_n;

    v_tentativas := 0;
    loop
      v_cod := 'CPA-' || case when v_n > 9999 then v_n::text else lpad(v_n::text, 4, '0') end;
      exit when not exists (
        select 1 from public.sondagem s where s.projeto_id = p_projeto and s.codigo = v_cod and s.excluido_em is null);
      v_tentativas := v_tentativas + 1;
      if v_tentativas > 10000 then
        raise exception 'Não há código de testemunho livre nesta concessão.' using errcode = '23514';
      end if;
      v_n := v_n + 1;
    end loop;
    if v_tentativas > 0 then
      update public.testemunho_contador set ultimo = v_n where projeto_id = p_projeto;
    end if;

    insert into public.testemunho_codigo_reserva (tenant_id, projeto_id, numero, codigo, lote_id, reservado_por)
    values (v_tenant, p_projeto, v_n, v_cod, v_lote, auth.uid())
    returning id into v_id;
    v_ids := v_ids || v_id;
  end loop;

  return query select r.* from public.testemunho_codigo_reserva r where r.id = any (v_ids) order by r.numero;
end $$;

-- ---------------------------------------------------------------------------
-- 3. Comentários de objeto
-- ---------------------------------------------------------------------------

comment on table public.testemunho_contador is 'Último número de testemunho (CPA-0001...) por concessão; não reutiliza número já gravado. Só o gatilho fn_sondagem_testemunho_codigo grava. 0225, 0233.';
comment on table public.testemunho_codigo_reserva is
  'Código de testemunho (CPA-0001; reservas anteriores à 0233 são CP-0001) reservado pelo escritório antes da ida a campo, para imprimir a etiqueta. Só as funções testemunho_reservar_codigos e testemunho_anular_codigo escrevem; usado/anulado nunca voltam. Mesmo contador da 0225. 0231, 0233.';
comment on table public.testemunho_remessa_item is 'Peça (camada CPA-0001-A) de uma remessa, e a caixa em que foi. Cada peça sai em uma remessa só. 0225, 0233.';
comment on column public.sondagem_camada.sufixo is 'Letra da peça do testemunho (CPA-0001-A); dada pelo gatilho da 0225, imutável depois de gravada pela aplicação. 0224, 0233.';
