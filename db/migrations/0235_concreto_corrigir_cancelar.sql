-- 0235 — concreto moldado: corrigir o cadastro da moldagem e cancelar a moldagem feita por engano.
--
-- Decisões do dono: (1) a moldagem cadastrada errada pode ter qualquer campo corrigido, com motivo escrito no histórico, mesmo com cilindro
-- ligado a uma ficha; (2) se a ficha ligada já foi validada, a correção muda o cadastro e NÃO muda a ficha (as duas telas avisam da divergência);
-- (3) cadastro por engano se cancela com motivo, nunca se apaga: sai da lista normal, fica no histórico e o código não volta a ser usado;
-- (4) quem pode cadastrar corrige; só o gestor da obra ou o administrador cancela.
--
-- O que muda:
--   1. `concreto_moldagem_historico`: um registro por correção ou cancelamento (cliente, concessão, moldagem, tipo `correcao` ou
--      `cancelamento`, motivo de 1 a 500 caracteres, `antes` e `depois` em jsonb só com o que mudou, quem e quando). Os campos da moldagem
--      entram pelo nome da coluna; a idade de cada cilindro entra em `idades`, por número do cilindro. Leitura: a mesma da moldagem
--      (membros da concessão, o laboratório da concessão e o administrador do cliente). Ninguém do aplicativo grava direto; só as duas funções
--      abaixo. Um gatilho de guarda recusa alterar ou apagar, até para o dono do banco; passa só a cascata (apagar a concessão, o cliente ou a
--      moldagem) e a chave estrangeira que zera a pessoa apagada (`pg_trigger_depth() >= 2`, como a 0232). Trilha em `auditoria`.
--   2. `concreto_moldagem.cancelada_em` e `cancelada_por`. Não reaproveita `excluido_em`. A moldagem cancelada não muda, não recebe cilindro
--      nem ligação, não se apaga e não volta (nem o dono do banco desfaz sem desligar o gatilho). O contador de códigos não anda para trás:
--      o código cancelado não é usado de novo.
--   3. `concreto_corrigir_moldagem(...)`: corrige peça, data, hora, fck, nota, observação e a idade de cada cilindro, tudo numa transação,
--      com motivo. Trava os cilindros e a moldagem (nesta ordem: é a ordem do gatilho da ligação, sem espera cruzada). Recusa: moldagem
--      que o usuário não vê ou de outro cliente (P0002, a mesma resposta para o laboratório), papel que não escreve na concessão (42501, a
--      mesma regra do cadastro: leitor e laboratório não corrigem), sem motivo ou com mais de 500 caracteres, nada mudou, moldagem cancelada,
--      idade fora do conjunto de cilindros ou inválida, e idades diferentes entre cilindros da mesma ficha ("corrija a idade dos dois
--      juntos"). Com cilindro ligado, inclusive a ficha decidida, passa. A data prevista de rompimento acompanha (gatilhos da 0234).
--   4. `concreto_cancelar_moldagem(moldagem, motivo)`: só o gestor da obra da moldagem ou o administrador do cliente (as funções
--      `user_is_gestor_for_obra` e `is_tenant_admin`, as mesmas da validação de ficha). Recusa cilindro ligado a ficha que não está
--      descartada nem excluída ("solte o cilindro antes") e moldagem já cancelada.
--   5. Acesso: `authenticated` perde o UPDATE direto de `concreto_moldagem` e, em `concreto_cilindro`, só atualiza `ficha_id` e
--      `ficha_posicao` (ligar e soltar). Assim o motivo é obrigatório também para quem fala direto com a API. As funções são `security
--      definer` com `search_path` vazio e fazem as próprias checagens de cliente, concessão e papel; sem execução para `public` e `anon`.
--   6. Gatilhos da 0234 trocados por `create or replace` só no que a regra nova exige: moldagem com cilindro ligado agora muda de data e o
--      cilindro ligado muda de idade (a correção decide); obra, código, concessão, cliente e exclusão com cilindro ligado seguem travados;
--      moldagem cancelada não muda, não recebe cilindro nem ligação e não se apaga.
--
-- Limites conhecidos:
--   * Obra errada não se corrige: cancela-se a moldagem e cadastra-se de novo (a obra não é campo do formulário).
--   * Cilindro solto de uma ficha descartada ou excluída pode continuar ligado a ela quando a moldagem é cancelada (a ligação não é desfeita).
--   * A correção NÃO atualiza a ficha. A divergência é mostrada pelo aplicativo, comparando o cadastro com os valores gravados na ficha.
--   * Correção e ligação do mesmo cilindro ao mesmo tempo esperam uma pela outra (linha do cilindro e da moldagem); só o cadastro direto de
--     um cilindro novo na mesma hora pode, em caso raro, dar `deadlock detected` (40P01): o banco desfaz uma das duas e a pessoa tenta de novo.
--   * Uma moldagem excluída de forma lógica (`excluido_em`) deixou de ter caminho pela API (o UPDATE direto saiu); o campo segue valendo.
-- Desfazer: devolver o UPDATE direto a `authenticated` em `concreto_moldagem` e `concreto_cilindro`; voltar `fn_concreto_moldagem_antes`,
--   `fn_concreto_cilindro_antes`, `fn_concreto_moldagem_apagar` e `fn_concreto_cilindro_apagar` ao texto da 0234; apagar as duas funções
--   `concreto_corrigir_moldagem` e `concreto_cancelar_moldagem`, o gatilho e a função de guarda do histórico, a tabela
--   `concreto_moldagem_historico` (o histórico gravado se perde junto) e as colunas `cancelada_em` e `cancelada_por`.
-- Teste: C1485 em diante de db/tests/rls_isolation_test.sql e db/tests/concreto_concorrencia_test.sh.

-- ---------------------------------------------------------------------------
-- 1. Moldagem cancelada
-- ---------------------------------------------------------------------------

alter table public.concreto_moldagem
  add column cancelada_em timestamptz,
  add column cancelada_por uuid references public.app_user(id) on delete set null;
comment on column public.concreto_moldagem.cancelada_em is 'Moldagem cadastrada por engano e cancelada com motivo (histórico em concreto_moldagem_historico). Não se desfaz. 0235.';

-- ---------------------------------------------------------------------------
-- 2. Histórico de correções e cancelamentos
-- ---------------------------------------------------------------------------

create table public.concreto_moldagem_historico (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenant(id) on delete cascade,
  projeto_id uuid not null references public.projeto(id) on delete cascade,
  moldagem_id uuid not null,
  tipo text not null,
  motivo text not null,
  antes jsonb not null default '{}'::jsonb,
  depois jsonb not null default '{}'::jsonb,
  feito_por uuid references public.app_user(id) on delete set null,
  feito_em timestamptz not null default now(),
  constraint concreto_moldagem_historico_moldagem_fk foreign key (moldagem_id, projeto_id, tenant_id)
    references public.concreto_moldagem(id, projeto_id, tenant_id) on delete cascade,
  constraint concreto_moldagem_historico_tipo_check check (tipo in ('correcao', 'cancelamento')),
  constraint concreto_moldagem_historico_motivo_check check (btrim(motivo) <> '' and char_length(motivo) <= 500)
);
create index ix_concreto_moldagem_historico_moldagem on public.concreto_moldagem_historico (moldagem_id, feito_em);

comment on table public.concreto_moldagem_historico is
  'Correção ou cancelamento de moldagem de concreto: motivo, o que mudou (antes e depois), quem e quando. Só acrescenta; só as funções concreto_corrigir_moldagem e concreto_cancelar_moldagem gravam. 0235.';

-- Guarda: nada se altera nem se apaga, nem para o dono do banco. Passam só a cascata e a chave estrangeira que zera a pessoa apagada.
create function public.fn_concreto_moldagem_historico_guarda() returns trigger
    language plpgsql security definer
    set search_path to ''
    as $$
begin
  if pg_trigger_depth() >= 2 then
    return coalesce(new, old);
  end if;
  raise exception 'O histórico da moldagem só recebe registros novos: não se altera nem se apaga.' using errcode = '23514';
end $$;
revoke all on function public.fn_concreto_moldagem_historico_guarda() from public, anon, authenticated;

create trigger trg_concreto_moldagem_historico_guarda before update or delete on public.concreto_moldagem_historico
    for each row execute function public.fn_concreto_moldagem_historico_guarda();
create trigger trg_audit_concreto_moldagem_historico after insert or delete or update on public.concreto_moldagem_historico
    for each row execute function public.fn_auditoria();

-- Acesso: a leitura da moldagem (membros, laboratório da concessão); nenhuma escrita direta.
alter table public.concreto_moldagem_historico enable row level security;
revoke all on table public.concreto_moldagem_historico from public, anon, authenticated;
grant select on table public.concreto_moldagem_historico to authenticated;
grant all on table public.concreto_moldagem_historico to service_role;

create policy concreto_moldagem_historico_select on public.concreto_moldagem_historico for select
  using (tenant_id = (select public.current_tenant_id()) and projeto_id in (select public.user_project_ids()));
create policy concreto_moldagem_historico_laboratorio_select on public.concreto_moldagem_historico for select to authenticated
  using (tenant_id = (select public.current_tenant_id()) and projeto_id in (select public.laboratorio_projeto_ids())
         and moldagem_id in (select m.id from public.concreto_moldagem m));
create policy laboratorio_sem_leitura on public.concreto_moldagem_historico as restrictive for select to authenticated
  using (not (select public.eh_so_laboratorio()) or projeto_id in (select public.laboratorio_projeto_ids()));
-- Travas de papel que só lê (0112): sem privilégio de escrita nunca são exercidas; ficam para que um privilégio futuro não abra escrita ao leitor.
create policy leitor_sem_escrita_ins on public.concreto_moldagem_historico as restrictive for insert to authenticated
  with check (projeto_id in (select public.pode_escrever_projeto_ids()));
create policy leitor_sem_escrita_upd on public.concreto_moldagem_historico as restrictive for update to authenticated
  using (projeto_id in (select public.pode_escrever_projeto_ids())) with check (projeto_id in (select public.pode_escrever_projeto_ids()));
create policy leitor_sem_escrita_del on public.concreto_moldagem_historico as restrictive for delete to authenticated
  using (projeto_id in (select public.pode_escrever_projeto_ids()));

-- ---------------------------------------------------------------------------
-- 3. Gatilhos da 0234 ajustados
-- ---------------------------------------------------------------------------

-- Mesma função da 0234 (mesma assinatura, definer, `search_path` vazio). Muda só a atualização: data da moldagem com cilindro ligado
-- passa (a correção decide); obra e exclusão com cilindro ligado seguem travadas; moldagem cancelada não muda (a cascata passa).
create or replace function public.fn_concreto_moldagem_antes() returns trigger
    language plpgsql security definer
    set search_path to ''
    as $$
declare
  v_n integer;
  v_sessao uuid;
begin
  if tg_op = 'INSERT' then
    v_sessao := (select public.current_tenant_id());
    if not exists (select 1 from public.projeto p where p.id = new.projeto_id and p.tenant_id = new.tenant_id)
       or (v_sessao is not null and v_sessao is distinct from new.tenant_id) then
      raise exception 'Concessão não pertence ao cliente.' using errcode = '42501';
    end if;
    if not exists (select 1 from public.obra o where o.id = new.obra_id and o.projeto_id = new.projeto_id and o.tenant_id = new.tenant_id) then
      raise exception 'A obra não é desta concessão.' using errcode = '23514';
    end if;
    insert into public.concreto_contador as c (projeto_id, ultimo) values (new.projeto_id, 1)
    on conflict (projeto_id) do update set ultimo = c.ultimo + 1
    returning c.ultimo into v_n;
    new.codigo := 'CPC-' || case when v_n > 9999 then v_n::text else lpad(v_n::text, 4, '0') end;
    new.ultimo_cilindro := 0;
    new.cancelada_em := null;
    new.cancelada_por := null;
    new.criado_por := coalesce(auth.uid(), new.criado_por);
    return new;
  end if;

  if (new.id, new.tenant_id, new.projeto_id, new.codigo, new.criado_em)
     is distinct from (old.id, old.tenant_id, old.projeto_id, old.codigo, old.criado_em) then
    raise exception 'Código, concessão e cliente da moldagem não mudam.' using errcode = '23514';
  end if;
  if old.cancelada_em is not null and pg_trigger_depth() < 2 then
    raise exception 'Moldagem cancelada não muda.' using errcode = '23514';
  end if;
  if new.ultimo_cilindro is distinct from old.ultimo_cilindro and pg_trigger_depth() < 2 then
    raise exception 'O número do último cilindro é do sistema.' using errcode = '23514';
  end if;
  if new.obra_id is distinct from old.obra_id
     and not exists (select 1 from public.obra o where o.id = new.obra_id and o.projeto_id = new.projeto_id and o.tenant_id = new.tenant_id) then
    raise exception 'A obra não é desta concessão.' using errcode = '23514';
  end if;
  if (new.obra_id is distinct from old.obra_id or (new.excluido_em is not null and old.excluido_em is null))
     and exists (select 1 from public.concreto_cilindro c where c.moldagem_id = old.id and c.ficha_id is not null) then
    raise exception 'Moldagem com cilindro ligado a uma ficha não muda de obra e não se exclui. Solte o cilindro da ficha antes.' using errcode = '23514';
  end if;
  return new;
end $$;

-- Apagar de verdade: não com cilindro ligado a uma ficha e nunca a cancelada. Cascata do cliente ou da concessão (profundidade 2 ou mais) passa.
create or replace function public.fn_concreto_moldagem_apagar() returns trigger
    language plpgsql security definer
    set search_path to ''
    as $$
begin
  if pg_trigger_depth() < 2 and old.cancelada_em is not null then
    raise exception 'Moldagem cancelada não se apaga: fica no histórico.' using errcode = '23514';
  end if;
  if pg_trigger_depth() < 2
     and exists (select 1 from public.concreto_cilindro c where c.moldagem_id = old.id and c.ficha_id is not null) then
    raise exception 'Moldagem com cilindro ligado a uma ficha não se apaga.' using errcode = '23514';
  end if;
  return old;
end $$;

-- Mesma função da 0234. Muda só: cilindro ligado agora muda de idade (a correção decide); moldagem cancelada não recebe cilindro nem
-- ligação nem idade nova (soltar da ficha segue possível).
create or replace function public.fn_concreto_cilindro_antes() returns trigger
    language plpgsql security definer
    set search_path to ''
    as $$
declare
  v_m public.concreto_moldagem;
  v_f public.ficha_en_saio;
  v_sessao uuid;
begin
  if tg_op = 'INSERT' then
    select * into v_m from public.concreto_moldagem m
     where m.id = new.moldagem_id and m.projeto_id = new.projeto_id and m.tenant_id = new.tenant_id
       for update;
    if not found then
      raise exception 'Moldagem não encontrada.' using errcode = '23514';
    end if;
    if v_m.excluido_em is not null then
      raise exception 'A moldagem está excluída: não recebe cilindro.' using errcode = '23514';
    end if;
    if v_m.cancelada_em is not null then
      raise exception 'A moldagem está cancelada: não recebe cilindro.' using errcode = '23514';
    end if;
    if v_m.ultimo_cilindro >= 50 then
      raise exception 'Uma moldagem tem no máximo 50 cilindros.' using errcode = '23514';
    end if;
    if new.ficha_id is not null or new.ficha_posicao is not null then
      raise exception 'O cilindro nasce sem ficha: ligue depois.' using errcode = '23514';
    end if;
    new.numero := v_m.ultimo_cilindro + 1;
    update public.concreto_moldagem set ultimo_cilindro = new.numero where id = v_m.id;
    new.data_prevista_rompimento := v_m.data_moldagem + new.idade_prevista_dias;
    return new;
  end if;

  if (new.id, new.tenant_id, new.projeto_id, new.moldagem_id, new.numero, new.criado_em)
     is distinct from (old.id, old.tenant_id, old.projeto_id, old.moldagem_id, old.numero, old.criado_em) then
    raise exception 'Moldagem e número do cilindro não mudam.' using errcode = '23514';
  end if;
  select * into v_m from public.concreto_moldagem m where m.id = new.moldagem_id for share;
  if v_m.cancelada_em is not null and pg_trigger_depth() < 2
     and ((new.ficha_id is not null and new.ficha_id is distinct from old.ficha_id)
          or new.idade_prevista_dias is distinct from old.idade_prevista_dias) then
    raise exception 'A moldagem está cancelada: o cilindro não recebe ligação nem idade nova.' using errcode = '23514';
  end if;
  new.data_prevista_rompimento := v_m.data_moldagem + new.idade_prevista_dias;

  if new.ficha_id is distinct from old.ficha_id or new.ficha_posicao is distinct from old.ficha_posicao then
    -- Sai da ficha antiga: ficha validada, reprovada ou repetida trava a ligação (descartada ou excluída solta).
    if old.ficha_id is not null then
      -- "for share": validar a ficha e mexer na ligação esperam uma pela outra.
      select * into v_f from public.ficha_en_saio f where f.id = old.ficha_id for share;
      if found and v_f.excluido_em is null and v_f.status in ('validado', 'reprovado', 'repetido') then
        raise exception 'A ficha já foi decidida: a ligação do cilindro não muda.' using errcode = '23514';
      end if;
    end if;
    -- Entra em ficha nova.
    if new.ficha_id is not null and new.ficha_id is distinct from old.ficha_id then
      if v_m.excluido_em is not null then
        raise exception 'A moldagem está excluída.' using errcode = '23514';
      end if;
      select * into v_f from public.ficha_en_saio f where f.id = new.ficha_id for share;
      -- Ficha que não existe e ficha que o usuário não pode preencher dão a mesma resposta.
      if not found or (auth.uid() is not null and not coalesce(public.pode_preencher_ficha(v_f.obra_id), false)) then
        raise exception 'Sem permissão para ligar a esta ficha.' using errcode = '42501';
      end if;
      v_sessao := (select public.current_tenant_id());
      if v_f.tenant_id is distinct from new.tenant_id or (v_sessao is not null and v_sessao is distinct from new.tenant_id) then
        raise exception 'Sem permissão para ligar a esta ficha.' using errcode = '42501';
      end if;
      if v_f.obra_id is distinct from v_m.obra_id then
        raise exception 'A ficha é de outra obra.' using errcode = '23514';
      end if;
      if not (v_f.fe_code in ('FE07', 'FE08')) then
        raise exception 'Só as fichas de rompimento de concreto (FE07 e FE08) recebem cilindro.' using errcode = '23514';
      end if;
      if v_f.excluido_em is not null or not (v_f.status in ('rascunho', 'em_coleta', 'em_ensaio')) then
        raise exception 'A ficha não está aberta para receber cilindro.' using errcode = '23514';
      end if;
      perform pg_advisory_xact_lock(hashtextextended(new.ficha_id::text, 234));
      if exists (select 1 from public.concreto_cilindro o
                  where o.ficha_id = new.ficha_id and o.id <> new.id
                    and (o.moldagem_id <> new.moldagem_id or o.idade_prevista_dias <> new.idade_prevista_dias)) then
        raise exception 'Os cilindros de uma ficha são da mesma moldagem e da mesma idade.' using errcode = '23514';
      end if;
    end if;
  end if;
  return new;
end $$;

-- Cilindro ligado não se apaga e o da moldagem cancelada também não. Cascata da moldagem, da concessão ou do cliente (profundidade 2 ou mais) passa.
create or replace function public.fn_concreto_cilindro_apagar() returns trigger
    language plpgsql security definer
    set search_path to ''
    as $$
begin
  if pg_trigger_depth() < 2 and old.ficha_id is not null then
    raise exception 'Cilindro ligado a uma ficha não se apaga. Solte-o antes.' using errcode = '23514';
  end if;
  if pg_trigger_depth() < 2
     and exists (select 1 from public.concreto_moldagem m where m.id = old.moldagem_id and m.cancelada_em is not null) then
    raise exception 'A moldagem está cancelada: o cilindro não se apaga.' using errcode = '23514';
  end if;
  return old;
end $$;

-- ---------------------------------------------------------------------------
-- 4. Corrigir
-- ---------------------------------------------------------------------------

-- `p_idades`: objeto jsonb {"1": 7, "2": 28} com a idade em dias de CADA cilindro da moldagem, pelo número. Devolve nada.
create function public.concreto_corrigir_moldagem(
  p_moldagem uuid, p_peca text, p_data_moldagem date, p_hora_moldagem time,
  p_fck_mpa numeric, p_nota_fiscal text, p_observacao text, p_idades jsonb, p_motivo text
) returns void
    language plpgsql security definer
    set search_path to ''
    as $$
declare
  v_projeto uuid;
  v_tenant uuid;
  v_m public.concreto_moldagem;
  v_c public.concreto_cilindro;
  v_antes jsonb := '{}'::jsonb;
  v_depois jsonb := '{}'::jsonb;
  v_idades_antes jsonb := '{}'::jsonb;
  v_idades_depois jsonb := '{}'::jsonb;
  v_nova integer;
  v_campos boolean;
  v_total integer;
begin
  -- Antes de travar: lê só a concessão (sem trava), confere quem pergunta e só então trava e relê. Moldagem que não existe, de outro cliente
  -- ou vista pelo laboratório dão a mesma resposta (P0002); membro sem papel de escrita leva 42501.
  select m.projeto_id, m.tenant_id into v_projeto, v_tenant from public.concreto_moldagem m where m.id = p_moldagem and m.excluido_em is null;
  if not found
     or v_tenant is distinct from (select public.current_tenant_id())
     or v_projeto not in (select public.user_project_ids())
     or (select public.eh_so_laboratorio()) then
    raise exception 'Moldagem não encontrada.' using errcode = 'P0002';
  end if;
  if not coalesce(public.pode_escrever_projeto(v_projeto), false) then
    raise exception 'Seu papel nesta concessão não corrige moldagem.' using errcode = '42501';
  end if;
  if p_motivo is null or btrim(p_motivo) = '' or char_length(p_motivo) > 500 then
    raise exception 'Informe o motivo da correção (até 500 caracteres).' using errcode = '23514';
  end if;
  if p_peca is null or p_data_moldagem is null or p_fck_mpa is null then
    raise exception 'Peça, data e fck são obrigatórios.' using errcode = '23514';
  end if;
  if p_idades is null or jsonb_typeof(p_idades) <> 'object' then
    raise exception 'Informe a idade de cada cilindro.' using errcode = '23514';
  end if;

  -- Trava os cilindros e depois a moldagem: a ligação de um cilindro trava a linha dele e depois a moldagem (mesma ordem, sem espera cruzada).
  perform 1 from public.concreto_cilindro c where c.moldagem_id = p_moldagem order by c.numero for update;
  select * into v_m from public.concreto_moldagem m where m.id = p_moldagem for update;
  if not found or v_m.excluido_em is not null then
    raise exception 'Moldagem não encontrada.' using errcode = 'P0002';
  end if;
  if v_m.cancelada_em is not null then
    raise exception 'Moldagem cancelada não se corrige.' using errcode = '23514';
  end if;

  -- Idades: uma por cilindro existente, número inteiro de dias.
  select count(*) into v_total from public.concreto_cilindro c where c.moldagem_id = p_moldagem;
  if (select count(*) from jsonb_object_keys(p_idades)) <> v_total
     or exists (select 1 from public.concreto_cilindro c where c.moldagem_id = p_moldagem and not (p_idades ? c.numero::text)) then
    raise exception 'Informe a idade de cada cilindro da moldagem.' using errcode = '23514';
  end if;
  if exists (select 1 from jsonb_each(p_idades) e
              where jsonb_typeof(e.value) <> 'number' or e.value::text !~ '^[0-9]{1,6}$') then
    raise exception 'A idade de cada cilindro é um número inteiro de dias.' using errcode = '23514';
  end if;
  if exists (select 1 from public.concreto_cilindro c
              where c.moldagem_id = p_moldagem and c.ficha_id is not null
              group by c.ficha_id having count(distinct (p_idades ->> c.numero::text)::integer) > 1) then
    raise exception 'Os cilindros ligados à mesma ficha têm a mesma idade: corrija a idade dos dois juntos.' using errcode = '23514';
  end if;

  -- O que mudou.
  if v_m.peca_concretada is distinct from p_peca then
    v_antes := v_antes || jsonb_build_object('peca_concretada', v_m.peca_concretada);
    v_depois := v_depois || jsonb_build_object('peca_concretada', p_peca);
  end if;
  if v_m.data_moldagem is distinct from p_data_moldagem then
    v_antes := v_antes || jsonb_build_object('data_moldagem', v_m.data_moldagem);
    v_depois := v_depois || jsonb_build_object('data_moldagem', p_data_moldagem);
  end if;
  if v_m.hora_moldagem is distinct from p_hora_moldagem then
    v_antes := v_antes || jsonb_build_object('hora_moldagem', v_m.hora_moldagem);
    v_depois := v_depois || jsonb_build_object('hora_moldagem', p_hora_moldagem);
  end if;
  if v_m.fck_mpa is distinct from p_fck_mpa then
    v_antes := v_antes || jsonb_build_object('fck_mpa', v_m.fck_mpa);
    v_depois := v_depois || jsonb_build_object('fck_mpa', p_fck_mpa);
  end if;
  if v_m.nota_fiscal is distinct from p_nota_fiscal then
    v_antes := v_antes || jsonb_build_object('nota_fiscal', v_m.nota_fiscal);
    v_depois := v_depois || jsonb_build_object('nota_fiscal', p_nota_fiscal);
  end if;
  if v_m.observacao is distinct from p_observacao then
    v_antes := v_antes || jsonb_build_object('observacao', v_m.observacao);
    v_depois := v_depois || jsonb_build_object('observacao', p_observacao);
  end if;
  v_campos := v_antes <> '{}'::jsonb;

  for v_c in select * from public.concreto_cilindro c where c.moldagem_id = p_moldagem order by c.numero loop
    v_nova := (p_idades ->> v_c.numero::text)::integer;
    if v_nova is distinct from v_c.idade_prevista_dias then
      v_idades_antes := v_idades_antes || jsonb_build_object(v_c.numero::text, v_c.idade_prevista_dias);
      v_idades_depois := v_idades_depois || jsonb_build_object(v_c.numero::text, v_nova);
    end if;
  end loop;
  if v_idades_antes <> '{}'::jsonb then
    v_antes := v_antes || jsonb_build_object('idades', v_idades_antes);
    v_depois := v_depois || jsonb_build_object('idades', v_idades_depois);
  end if;
  if v_antes = '{}'::jsonb then
    raise exception 'Nada mudou: altere pelo menos um campo.' using errcode = '23514';
  end if;

  -- Grava. A data prevista dos cilindros acompanha pelos gatilhos da 0234.
  if v_campos then
    update public.concreto_moldagem
       set peca_concretada = p_peca, data_moldagem = p_data_moldagem, hora_moldagem = p_hora_moldagem,
           fck_mpa = p_fck_mpa, nota_fiscal = p_nota_fiscal, observacao = p_observacao
     where id = p_moldagem;
  end if;
  for v_c in select * from public.concreto_cilindro c where c.moldagem_id = p_moldagem order by c.numero loop
    v_nova := (p_idades ->> v_c.numero::text)::integer;
    if v_nova is distinct from v_c.idade_prevista_dias then
      update public.concreto_cilindro set idade_prevista_dias = v_nova where id = v_c.id;
    end if;
  end loop;

  insert into public.concreto_moldagem_historico (tenant_id, projeto_id, moldagem_id, tipo, motivo, antes, depois, feito_por)
  values (v_tenant, v_projeto, p_moldagem, 'correcao', btrim(p_motivo), v_antes, v_depois, auth.uid());
end $$;
revoke all on function public.concreto_corrigir_moldagem(uuid, text, date, time, numeric, text, text, jsonb, text) from public, anon;
grant execute on function public.concreto_corrigir_moldagem(uuid, text, date, time, numeric, text, text, jsonb, text) to authenticated, service_role;

-- ---------------------------------------------------------------------------
-- 5. Cancelar
-- ---------------------------------------------------------------------------

create function public.concreto_cancelar_moldagem(p_moldagem uuid, p_motivo text) returns void
    language plpgsql security definer
    set search_path to ''
    as $$
declare
  v_projeto uuid;
  v_tenant uuid;
  v_obra uuid;
  v_m public.concreto_moldagem;
begin
  select m.projeto_id, m.tenant_id, m.obra_id into v_projeto, v_tenant, v_obra
    from public.concreto_moldagem m where m.id = p_moldagem and m.excluido_em is null;
  if not found
     or v_tenant is distinct from (select public.current_tenant_id())
     or v_projeto not in (select public.user_project_ids())
     or (select public.eh_so_laboratorio()) then
    raise exception 'Moldagem não encontrada.' using errcode = 'P0002';
  end if;
  if not (coalesce(public.is_tenant_admin(), false) or coalesce(public.user_is_gestor_for_obra(v_obra), false)) then
    raise exception 'Só o gestor da obra ou o administrador cancela uma moldagem.' using errcode = '42501';
  end if;
  if p_motivo is null or btrim(p_motivo) = '' or char_length(p_motivo) > 500 then
    raise exception 'Informe o motivo do cancelamento (até 500 caracteres).' using errcode = '23514';
  end if;

  perform 1 from public.concreto_cilindro c where c.moldagem_id = p_moldagem order by c.numero for update;
  select * into v_m from public.concreto_moldagem m where m.id = p_moldagem for update;
  if not found or v_m.excluido_em is not null then
    raise exception 'Moldagem não encontrada.' using errcode = 'P0002';
  end if;
  if v_m.cancelada_em is not null then
    raise exception 'Esta moldagem já está cancelada.' using errcode = '23514';
  end if;
  if exists (select 1 from public.concreto_cilindro c join public.ficha_en_saio f on f.id = c.ficha_id
              where c.moldagem_id = p_moldagem and f.excluido_em is null and f.status <> 'descartado') then
    raise exception 'Há cilindro ligado a uma ficha: solte o cilindro antes de cancelar a moldagem.' using errcode = '23514';
  end if;

  update public.concreto_moldagem set cancelada_em = now(), cancelada_por = auth.uid() where id = p_moldagem;
  insert into public.concreto_moldagem_historico (tenant_id, projeto_id, moldagem_id, tipo, motivo, antes, depois, feito_por)
  values (v_tenant, v_projeto, p_moldagem, 'cancelamento', btrim(p_motivo), '{"cancelada": false}'::jsonb, '{"cancelada": true}'::jsonb, auth.uid());
end $$;
revoke all on function public.concreto_cancelar_moldagem(uuid, text) from public, anon;
grant execute on function public.concreto_cancelar_moldagem(uuid, text) to authenticated, service_role;

-- ---------------------------------------------------------------------------
-- 6. Acesso: sem UPDATE direto
-- ---------------------------------------------------------------------------

-- Moldagem muda só pelas duas funções. Cilindro muda de idade só pela correção; pelo aplicativo só liga e solta.
revoke update on public.concreto_moldagem from authenticated;
revoke update on public.concreto_cilindro from authenticated;
grant update (ficha_id, ficha_posicao) on public.concreto_cilindro to authenticated;
