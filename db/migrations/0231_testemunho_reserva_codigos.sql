-- 0231 — testemunho: reserva de códigos antes da ida a campo (etiqueta impressa pelo escritório).
--
-- Decisão do dono (DECISÃO-365): até o aplicativo de campo sair, o escritório reserva um bloco de códigos de testemunho e imprime as
-- etiquetas antes da ida a campo; a equipe cola a etiqueta na peça e anota os dados no papel; depois o escritório cadastra o testemunho
-- escolhendo o código reservado. Esta migration entrega a RESERVA, a LISTA DOS NÃO USADOS, a ANULAÇÃO e o CONSUMO do código reservado
-- pelo cadastro do testemunho (gatilhos da seção 5). A tela de cadastro do testemunho ainda não existe: ver "Falta" no fim do cabeçalho.
--
-- O contador é o mesmo da 0225 (`testemunho_contador`, um por concessão, que nunca volta atrás): reservar N códigos avança o
-- contador N números de uma vez, na mesma instrução `insert ... on conflict do update` que trava a linha. Duas reservas ao mesmo tempo
-- (ou uma reserva e um cadastro) na mesma concessão esperam uma pela outra: nunca recebem o mesmo número, e a ordem fecha sem buraco.
-- Transação desfeita devolve os números (como na 0225). Número que outra sondagem da concessão já usa como código ativo é pulado e o
-- contador acompanha, como faz o gatilho da 0225.
--
-- O que muda:
--   1. `testemunho_codigo_reserva`: um registro por código reservado (número, código `CP-0001`, lote da chamada, quem e quando reservou,
--      e a anulação: quem, quando e o motivo) e `sondagem_id`/`usado_em`, que o gatilho da seção 5 grava ao cadastrar o testemunho.
--      Ninguém do aplicativo escreve na tabela (sem privilégio de escrita): só as funções abaixo e o gatilho de uso. Um gatilho de guarda
--      deixa passar só três mudanças — anular, marcar como usado (reserva livre) e a chave estrangeira zerar a pessoa apagada — e recusa apagar.
--      Leitura: quem é membro da concessão (como `testemunho_remessa`); o laboratório e outro cliente leem zero linha.
--   2. `testemunho_reservar_codigos(concessão, quantidade)`: de 1 a 50 códigos por vez; quem escreve na concessão (operador, gestor,
--      administrador; mesma regra de `pode_escrever_projeto`). Devolve as linhas reservadas.
--   3. `pode_anular_codigo_testemunho(concessão)` e `testemunho_anular_codigo(reserva, motivo)`: só gestor ou administrador (dono do
--      vínculo, administrador do vínculo ou administrador do cliente). Motivo obrigatório (até 500 caracteres). Reserva já usada ou
--      já anulada não se anula. Anulado não volta a ser usado e o contador não anda para trás.
--   4. Trilha de auditoria (`fn_auditoria`) na tabela, no padrão das vizinhas da 0225.
--   5. Consumo: `fn_sondagem_testemunho_codigo` (da 0225, trocada por `create or replace`, mesma assinatura) passa a olhar, depois da
--      conferência de cliente que já fazia, se o código recebido é o de uma reserva DA MESMA concessão. Trava a reserva (`for update`):
--      livre mantém o código e NÃO mexe no contador; usada ou anulada recusa com 23514 ("Este código de testemunho ..."). Sem reserva com
--      esse código, tudo segue como na 0225 (o código recebido é ignorado e o contador gera o próximo). Um gatilho DEPOIS de gravar
--      (`fn_sondagem_testemunho_reserva_usar`, a chave estrangeira precisa da linha pronta) marca `sondagem_id`/`usado_em` na mesma transação:
--      cadastro desfeito deixa a reserva livre. Vale para inserir testemunho e para mudar o tipo para testemunho.
--      A mesma função recusa (23514) investigação de OUTRO tipo cujo código seja de uma reserva da concessão (livre, usada ou anulada)
--      que não seja da própria sondagem; no UPDATE só confere quando código, tipo ou concessão mudaram.
--   6. `testemunho_anular_codigo` lê a concessão sem trava, confere o papel e só então trava a linha e relê (sem revelar, por tempo de
--      espera ou resposta diferente, se um uuid alheio existe): inexistente e de outro cliente dão P0002; membro sem papel, 42501.
--
-- Lista dos "não usados em 30 dias" para o gestor anular: não tem objeto próprio no banco; é consulta (`sondagem_id is null`,
-- `anulado_em is null`, `reservado_em` mais velho que 30 dias), feita pelo aplicativo. O prazo de 30 dias é número proposto pelo
-- coordenador (DECISÃO-365), sem norma por trás.
--
-- Limites conhecidos:
--   * Apagar a concessão ou o cliente apaga as reservas em cascata (único apagamento aceito); fora disso nada se apaga.
--   * Reserva usada por uma sondagem que depois é apagada de verdade fica presa pela chave estrangeira (a sondagem é lógica: `excluido_em`).
--   * Quem reserva e desiste não "devolve" números: anula (com motivo), e o número fica gasto de propósito.
--   * Reserva usada por um testemunho que depois é excluído (exclusão lógica) segue usada: o código não volta a ficar livre.
--   * A guarda aceita marcar uma reserva livre como usada por qualquer sondagem da concessão (é o que o gatilho faz); ela não confere
--     tipo nem código da sondagem, e quem escreve direto na tabela é só o dono do banco.
-- Falta (relatado ao dono): a tela de cadastro do testemunho (escolher o código reservado). O banco já consome o código reservado.
-- Desfazer: voltar `fn_sondagem_testemunho_codigo` ao texto da 0225, apagar o gatilho `trg_sondagem_testemunho_reserva_usar` e a função
--   `fn_sondagem_testemunho_reserva_usar`, as funções `testemunho_reservar_codigos`, `testemunho_anular_codigo`,
--   `pode_anular_codigo_testemunho`, o gatilho de guarda e a tabela `testemunho_codigo_reserva` (os números já gastos no contador não voltam).
-- Teste: C1403 em diante de db/tests/rls_isolation_test.sql e db/tests/testemunho_reserva_concorrencia_test.sh.

-- ---------------------------------------------------------------------------
-- 1. Tabela
-- ---------------------------------------------------------------------------

create table public.testemunho_codigo_reserva (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenant(id) on delete cascade,
  projeto_id uuid not null references public.projeto(id) on delete cascade,
  numero integer not null,
  codigo text not null,
  lote_id uuid not null,
  reservado_por uuid references public.app_user(id) on delete set null,
  reservado_em timestamptz not null default now(),
  sondagem_id uuid,
  usado_em timestamptz,
  anulado_por uuid references public.app_user(id) on delete set null,
  anulado_em timestamptz,
  anulado_motivo text,
  constraint testemunho_reserva_numero_uk unique (projeto_id, numero),
  constraint testemunho_reserva_codigo_uk unique (projeto_id, codigo),
  constraint testemunho_reserva_sondagem_fk foreign key (sondagem_id, projeto_id) references public.sondagem(id, projeto_id),
  constraint testemunho_reserva_numero_check check (numero > 0),
  constraint testemunho_reserva_uso_check check ((sondagem_id is null) = (usado_em is null)),
  constraint testemunho_reserva_anulacao_check check ((anulado_em is null) = (anulado_motivo is null)),
  constraint testemunho_reserva_motivo_check check (anulado_motivo is null or (btrim(anulado_motivo) <> '' and char_length(anulado_motivo) <= 500)),
  constraint testemunho_reserva_uso_ou_anulacao_check check (sondagem_id is null or anulado_em is null)
);
create index ix_testemunho_reserva_lote on public.testemunho_codigo_reserva (projeto_id, lote_id);
create index ix_testemunho_reserva_livres on public.testemunho_codigo_reserva (projeto_id, reservado_em) where sondagem_id is null and anulado_em is null;

comment on table public.testemunho_codigo_reserva is
  'Código de testemunho (CP-0001) reservado pelo escritório antes da ida a campo, para imprimir a etiqueta. Só as funções testemunho_reservar_codigos e testemunho_anular_codigo escrevem; usado/anulado nunca voltam. Mesmo contador da 0225. 0231.';

-- Guarda: vale também para a conexão do dono. Muda só (a) a anulação, (b) o uso por um testemunho e (c) a chave estrangeira zerando a
-- pessoa apagada (profundidade >= 2). Apagar só vem em cascata da concessão ou do cliente.
create function public.fn_testemunho_reserva_guarda() returns trigger
    language plpgsql security definer
    set search_path to ''
    as $$
begin
  if tg_op = 'DELETE' then
    if pg_trigger_depth() >= 2 then
      return old;
    end if;
    raise exception 'Código reservado não se apaga: anule, com o motivo.' using errcode = '23514';
  end if;
  if (new.id, new.tenant_id, new.projeto_id, new.numero, new.codigo, new.lote_id, new.reservado_em)
     is distinct from (old.id, old.tenant_id, old.projeto_id, old.numero, old.codigo, old.lote_id, old.reservado_em) then
    raise exception 'Número, código, concessão e data da reserva não mudam.' using errcode = '23514';
  end if;
  if new.reservado_por is distinct from old.reservado_por and not (new.reservado_por is null and pg_trigger_depth() >= 2) then
    raise exception 'Quem reservou não muda.' using errcode = '23514';
  end if;
  if old.anulado_em is not null
     and (new.anulado_em is distinct from old.anulado_em or new.anulado_motivo is distinct from old.anulado_motivo
          or new.sondagem_id is distinct from old.sondagem_id or new.usado_em is distinct from old.usado_em
          or (new.anulado_por is distinct from old.anulado_por and not (new.anulado_por is null and pg_trigger_depth() >= 2))) then
    raise exception 'Reserva anulada não se altera nem volta a ser usada.' using errcode = '23514';
  end if;
  if old.sondagem_id is not null and (new.sondagem_id is distinct from old.sondagem_id or new.usado_em is distinct from old.usado_em
                                      or new.anulado_em is distinct from old.anulado_em or new.anulado_motivo is distinct from old.anulado_motivo) then
    raise exception 'Reserva já usada não se altera nem se anula.' using errcode = '23514';
  end if;
  return new;
end $$;
revoke all on function public.fn_testemunho_reserva_guarda() from public, anon, authenticated;

create trigger trg_testemunho_reserva_guarda before update or delete on public.testemunho_codigo_reserva
    for each row execute function public.fn_testemunho_reserva_guarda();
create trigger trg_audit_testemunho_codigo_reserva after insert or delete or update on public.testemunho_codigo_reserva
    for each row execute function public.fn_auditoria();

-- Acesso: leitura por membro da concessão (o laboratório não é membro: user_project_ids o exclui desde a 0226); nenhuma escrita direta.
alter table public.testemunho_codigo_reserva enable row level security;
revoke all on table public.testemunho_codigo_reserva from public, anon, authenticated;
grant select on table public.testemunho_codigo_reserva to authenticated;
grant all on table public.testemunho_codigo_reserva to service_role;

create policy testemunho_codigo_reserva_select on public.testemunho_codigo_reserva for select
  using (tenant_id = (select public.current_tenant_id()) and projeto_id in (select public.user_project_ids()));
create policy laboratorio_sem_leitura on public.testemunho_codigo_reserva as restrictive for select to authenticated
  using (not (select public.eh_so_laboratorio()));
-- Travas de papel que só lê (0112): sem privilégio de escrita nunca são exercidas; ficam para que um privilégio futuro não abra escrita ao leitor.
create policy leitor_sem_escrita_ins on public.testemunho_codigo_reserva as restrictive for insert to authenticated
  with check (projeto_id in (select public.pode_escrever_projeto_ids()));
create policy leitor_sem_escrita_upd on public.testemunho_codigo_reserva as restrictive for update to authenticated
  using (projeto_id in (select public.pode_escrever_projeto_ids())) with check (projeto_id in (select public.pode_escrever_projeto_ids()));
create policy leitor_sem_escrita_del on public.testemunho_codigo_reserva as restrictive for delete to authenticated
  using (projeto_id in (select public.pode_escrever_projeto_ids()));

-- ---------------------------------------------------------------------------
-- 2. Quem anula
-- ---------------------------------------------------------------------------

-- Gestor ou administrador da concessão, ou administrador do cliente. Espelha `podeAnularCodigoTestemunho` (app/lib/auth.ts).
create function public.pode_anular_codigo_testemunho(p_projeto uuid) returns boolean
    language sql stable security definer
    set search_path to 'public'
    as $$
  select exists (
    select 1
      from public.projeto p
     where p.id = p_projeto
       and p.tenant_id = public.current_tenant_id()
       and (public.is_tenant_admin()
            or exists (select 1 from public.projeto_membership pm
                        where pm.projeto_id = p.id and pm.user_id = auth.uid() and pm.role in ('owner', 'admin', 'gestor'))))
$$;
revoke all on function public.pode_anular_codigo_testemunho(uuid) from public, anon;
grant execute on function public.pode_anular_codigo_testemunho(uuid) to authenticated;

-- ---------------------------------------------------------------------------
-- 3. Reservar
-- ---------------------------------------------------------------------------

create function public.testemunho_reservar_codigos(p_projeto uuid, p_quantidade integer) returns setof public.testemunho_codigo_reserva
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
      v_cod := 'CP-' || case when v_n > 9999 then v_n::text else lpad(v_n::text, 4, '0') end;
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
revoke all on function public.testemunho_reservar_codigos(uuid, integer) from public, anon;
grant execute on function public.testemunho_reservar_codigos(uuid, integer) to authenticated;

-- ---------------------------------------------------------------------------
-- 4. Anular
-- ---------------------------------------------------------------------------

create function public.testemunho_anular_codigo(p_reserva uuid, p_motivo text) returns void
    language plpgsql security definer
    set search_path to ''
    as $$
declare
  r public.testemunho_codigo_reserva;
  v_projeto uuid;
  v_tenant uuid;
begin
  -- Antes de travar qualquer linha: lê só a concessão (sem trava), confere quem pergunta e só então trava e relê. Reserva que não existe
  -- e reserva que o usuário não enxerga (outro cliente, laboratório) dão a mesma resposta (P0002); quem é membro sem papel leva 42501.
  select projeto_id, tenant_id into v_projeto, v_tenant from public.testemunho_codigo_reserva where id = p_reserva;
  if not found
     or v_tenant is distinct from (select public.current_tenant_id())
     or v_projeto not in (select public.user_project_ids())
     or (select public.eh_so_laboratorio()) then
    raise exception 'Código reservado não encontrado.' using errcode = 'P0002';
  end if;
  if not coalesce(public.pode_anular_codigo_testemunho(v_projeto), false) then
    raise exception 'Só o gestor ou o administrador anula código reservado.' using errcode = '42501';
  end if;
  select * into r from public.testemunho_codigo_reserva where id = p_reserva for update;
  if not found then
    raise exception 'Código reservado não encontrado.' using errcode = 'P0002';
  end if;
  if p_motivo is null or btrim(p_motivo) = '' or char_length(p_motivo) > 500 then
    raise exception 'Informe o motivo da anulação (até 500 caracteres).' using errcode = '23514';
  end if;
  if r.sondagem_id is not null then
    raise exception 'Este código já foi usado por um testemunho: não se anula.' using errcode = '23514';
  end if;
  if r.anulado_em is not null then
    raise exception 'Este código já foi anulado.' using errcode = '23514';
  end if;
  update public.testemunho_codigo_reserva
     set anulado_em = now(), anulado_por = auth.uid(), anulado_motivo = btrim(p_motivo)
   where id = p_reserva;
end $$;
revoke all on function public.testemunho_anular_codigo(uuid, text) from public, anon;
grant execute on function public.testemunho_anular_codigo(uuid, text) to authenticated;

-- ---------------------------------------------------------------------------
-- 5. Consumo: o cadastro do testemunho usa o código da reserva livre
-- ---------------------------------------------------------------------------

-- Mesma função da 0225 (mesma assinatura, definer, `search_path` vazio); muda só o trecho marcado. Fora do caso novo (código recebido
-- igual ao de uma reserva da mesma concessão) o comportamento é exatamente o da 0225.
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

  -- 0231: código de reserva da MESMA concessão. Trava a linha: dois cadastros com o mesmo código esperam um pelo outro e o segundo
  -- já enxerga a reserva usada. Livre: mantém o código e não mexe no contador. Usada ou anulada: recusa.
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
    new.codigo := 'CP-' || case when v_n > 9999 then v_n::text else lpad(v_n::text, 4, '0') end;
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

-- Marca a reserva como usada DEPOIS de gravar a sondagem (a chave estrangeira precisa da linha pronta), na mesma transação: cadastro
-- desfeito deixa a reserva livre. Só mexe em reserva livre da mesma concessão com o mesmo código (a guarda cobre o resto).
create function public.fn_sondagem_testemunho_reserva_usar() returns trigger
    language plpgsql security definer
    set search_path to ''
    as $$
begin
  if new.tipo = 'testemunho' then
    update public.testemunho_codigo_reserva
       set sondagem_id = new.id, usado_em = now()
     where projeto_id = new.projeto_id and codigo = new.codigo and sondagem_id is null and anulado_em is null;
  end if;
  return null;
end $$;
revoke all on function public.fn_sondagem_testemunho_reserva_usar() from public, anon, authenticated;

create trigger trg_sondagem_testemunho_reserva_usar after insert or update of tipo on public.sondagem
    for each row execute function public.fn_sondagem_testemunho_reserva_usar();
