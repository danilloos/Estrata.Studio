-- 0234 — concreto moldado na obra: moldagem (CPC-0001) e cilindros (CPC-0001-1, CPC-0001-2), com ligação à ficha de rompimento.
--
-- Decisão do dono (DECISÃO-385): o corpo de prova de concreto moldado na obra tem código próprio, diferente da peça extraída da pista
-- (que muda para CPA em outra frente; esta migration não toca em `sondagem`). Um código por moldagem (`CPC-0001`) e um número por cilindro
-- (`CPC-0001-1`, `CPC-0001-2`). Esta migration entrega só o BANCO. A tela, a etiqueta e o uso na ficha vêm depois.
--
-- O que muda:
--   1. `concreto_contador`: último número de moldagem por concessão (modelo `testemunho_contador`, 0225). Fechado à API: RLS ligada, nenhuma
--      política de acesso, nenhum privilégio. Só o gatilho da moldagem grava, na instrução `insert ... on conflict do update`, que trava a
--      linha: duas moldagens ao mesmo tempo na mesma concessão esperam uma pela outra e nunca recebem o mesmo número. Transação desfeita
--      devolve o número. Tem as três travas de leitor (0112) para não mexer na lista de exceções.
--   2. `concreto_moldagem`: cliente, concessão, obra, código (gerado pelo banco, único na concessão, não muda), peça concretada (texto
--      obrigatório), data (e hora opcional), fck em MPa (maior que zero), nota fiscal ou caminhão (opcional), observação, quem criou,
--      datas e exclusão lógica (`excluido_em`). `ultimo_cilindro` guarda o último número de cilindro dado: número apagado não volta.
--   3. `concreto_cilindro`: moldagem, número (dado pelo banco, não muda), idade prevista em dias (maior que zero), data prevista de
--      rompimento = data da moldagem + idade (o gatilho refaz a conta em toda gravação: as duas nunca divergem) e a ligação opcional à
--      ficha de rompimento (`ficha_id` + `ficha_posicao`, `cp1` ou `cp2`, as duas posições que a FE07 e a FE08 têm em `table_replicates`).
--      Vários cilindros apontam para a mesma ficha, um por posição (única por ficha).
--   4. Regras da ligação (gatilho `fn_concreto_cilindro_antes`): ficha existe e o usuário pode preenchê-la (senão 42501, sem dizer se a ficha
--      existe); mesma obra da moldagem; FE07 ou FE08; não excluída; aberta (rascunho, em coleta, em ensaio); os cilindros da mesma ficha são
--      da mesma moldagem e da mesma idade. Ficha validada, reprovada ou repetida trava a ligação (não solta nem troca). Ficha descartada ou
--      excluída solta a ligação (senão o cilindro ficaria preso para sempre). Cilindro ligado não muda de idade nem se apaga; moldagem com
--      cilindro ligado não muda de data nem de obra, nem se exclui ou se apaga.
--   5. `concreto_criar_moldagem(...)`: cria a moldagem e de 1 a 50 cilindros em uma transação só. Função "invoker": vale a RLS de quem chama.
--   6. Acesso: membros da concessão leem e gravam (apagar de verdade só o administrador do cliente); leitor não grava (três travas 0112);
--      o laboratório LÊ moldagem e cilindros da concessão dele e LIGA o cilindro à ficha que ele pode preencher, mas não cria nem edita
--      moldagem nem cilindro (política de leitura própria e gatilho `fn_concreto_cilindro_so_ligacao`, no padrão da 0226). Anon sem
--      privilégio. Trilha de auditoria (`fn_auditoria`) nas duas tabelas.
--
-- Limites conhecidos:
--   * Ficha com cilindro ligado não se apaga de verdade (a chave estrangeira recusa); a ficha é excluída de forma lógica.
--   * "Estado terminal" da ficha foi lido como validado, reprovado ou repetido (`descartado` e excluída soltam a ligação).
--   * Limites de tamanho (peça 200, nota 100, observação 2000) e a idade máxima (36500 dias) são limites técnicos, não de norma.
--   * A idade prevista é digitada pelo usuário; nenhuma idade vem de norma.
-- Desfazer: apagar as funções `concreto_criar_moldagem` e `fn_concreto_*`, as tabelas `concreto_cilindro`, `concreto_moldagem` e
--   `concreto_contador` (os números gastos não voltam).
-- Teste: C1470 em diante de db/tests/rls_isolation_test.sql e db/tests/concreto_concorrencia_test.sh.

-- ---------------------------------------------------------------------------
-- 1. Contador por concessão
-- ---------------------------------------------------------------------------

create table public.concreto_contador (
  projeto_id uuid primary key references public.projeto(id) on delete cascade,
  ultimo integer not null check (ultimo > 0)
);
alter table public.concreto_contador enable row level security;
revoke all on table public.concreto_contador from public, anon, authenticated;
comment on table public.concreto_contador is 'Último número de moldagem de concreto (CPC-0001...) por concessão; não reutiliza número. Só o gatilho fn_concreto_moldagem_antes grava. 0234.';

create policy leitor_sem_escrita_ins on public.concreto_contador as restrictive for insert to authenticated
  with check (projeto_id in (select public.pode_escrever_projeto_ids()));
create policy leitor_sem_escrita_upd on public.concreto_contador as restrictive for update to authenticated
  using (projeto_id in (select public.pode_escrever_projeto_ids())) with check (projeto_id in (select public.pode_escrever_projeto_ids()));
create policy leitor_sem_escrita_del on public.concreto_contador as restrictive for delete to authenticated
  using (projeto_id in (select public.pode_escrever_projeto_ids()));

-- ---------------------------------------------------------------------------
-- 2. Moldagem
-- ---------------------------------------------------------------------------

create table public.concreto_moldagem (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenant(id) on delete cascade,
  projeto_id uuid not null references public.projeto(id) on delete cascade,
  obra_id uuid not null references public.obra(id) on delete cascade,
  codigo text not null default '',
  peca_concretada text not null,
  data_moldagem date not null,
  hora_moldagem time,
  fck_mpa numeric not null,
  nota_fiscal text,
  observacao text,
  ultimo_cilindro smallint not null default 0,
  criado_por uuid references public.app_user(id) on delete set null,
  criado_em timestamptz not null default now(),
  atualizado_em timestamptz not null default now(),
  excluido_em timestamptz,
  constraint concreto_moldagem_codigo_uk unique (projeto_id, codigo),
  constraint concreto_moldagem_id_uk unique (id, projeto_id, tenant_id),
  constraint concreto_moldagem_peca_check check (btrim(peca_concretada) <> '' and char_length(peca_concretada) <= 200),
  constraint concreto_moldagem_fck_check check (fck_mpa > 0),
  constraint concreto_moldagem_nota_check check (nota_fiscal is null or (btrim(nota_fiscal) <> '' and char_length(nota_fiscal) <= 100)),
  constraint concreto_moldagem_observacao_check check (observacao is null or char_length(observacao) <= 2000),
  constraint concreto_moldagem_ultimo_check check (ultimo_cilindro between 0 and 50)
);
create index ix_concreto_moldagem_projeto on public.concreto_moldagem (projeto_id, data_moldagem desc) where excluido_em is null;
create index ix_concreto_moldagem_obra on public.concreto_moldagem (obra_id);

comment on table public.concreto_moldagem is 'Moldagem de concreto na obra: um código CPC-0001 por moldagem, dado pelo banco. Os cilindros ficam em concreto_cilindro. 0234.';

-- ---------------------------------------------------------------------------
-- 3. Cilindro
-- ---------------------------------------------------------------------------

create table public.concreto_cilindro (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenant(id) on delete cascade,
  projeto_id uuid not null references public.projeto(id) on delete cascade,
  moldagem_id uuid not null,
  numero smallint not null default 0,
  idade_prevista_dias integer not null,
  data_prevista_rompimento date,
  ficha_id uuid references public.ficha_en_saio(id),
  ficha_posicao text,
  criado_em timestamptz not null default now(),
  atualizado_em timestamptz not null default now(),
  constraint concreto_cilindro_moldagem_fk foreign key (moldagem_id, projeto_id, tenant_id)
    references public.concreto_moldagem(id, projeto_id, tenant_id) on delete cascade,
  constraint concreto_cilindro_numero_uk unique (moldagem_id, numero),
  constraint concreto_cilindro_idade_check check (idade_prevista_dias > 0 and idade_prevista_dias <= 36500),
  constraint concreto_cilindro_numero_check check (numero between 0 and 50),
  constraint concreto_cilindro_posicao_check check (ficha_posicao in ('cp1', 'cp2')),
  constraint concreto_cilindro_ligacao_check check ((ficha_id is null) = (ficha_posicao is null)),
  constraint concreto_cilindro_ficha_posicao_uk unique (ficha_id, ficha_posicao)
);
create index ix_concreto_cilindro_ficha on public.concreto_cilindro (ficha_id) where ficha_id is not null;
create index ix_concreto_cilindro_prevista on public.concreto_cilindro (projeto_id, data_prevista_rompimento) where ficha_id is null;

comment on table public.concreto_cilindro is 'Cilindro (corpo de prova) de uma moldagem de concreto: CPC-0001-1. Idade e data prevista de rompimento; liga à ficha FE07 ou FE08 por ficha_id e ficha_posicao (cp1, cp2). 0234.';

-- ---------------------------------------------------------------------------
-- 4. Gatilhos da moldagem
-- ---------------------------------------------------------------------------

-- Antes de gravar: dá o código no cadastro (o código informado é ignorado) e guarda o que não muda.
create function public.fn_concreto_moldagem_antes() returns trigger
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
    new.criado_por := coalesce(auth.uid(), new.criado_por);
    return new;
  end if;

  if (new.id, new.tenant_id, new.projeto_id, new.codigo, new.criado_em)
     is distinct from (old.id, old.tenant_id, old.projeto_id, old.codigo, old.criado_em) then
    raise exception 'Código, concessão e cliente da moldagem não mudam.' using errcode = '23514';
  end if;
  if new.ultimo_cilindro is distinct from old.ultimo_cilindro and pg_trigger_depth() < 2 then
    raise exception 'O número do último cilindro é do sistema.' using errcode = '23514';
  end if;
  if new.obra_id is distinct from old.obra_id
     and not exists (select 1 from public.obra o where o.id = new.obra_id and o.projeto_id = new.projeto_id and o.tenant_id = new.tenant_id) then
    raise exception 'A obra não é desta concessão.' using errcode = '23514';
  end if;
  if (new.data_moldagem is distinct from old.data_moldagem or new.obra_id is distinct from old.obra_id
      or (new.excluido_em is not null and old.excluido_em is null))
     and exists (select 1 from public.concreto_cilindro c where c.moldagem_id = old.id and c.ficha_id is not null) then
    raise exception 'Moldagem com cilindro ligado a uma ficha não muda de data nem de obra e não se exclui. Solte o cilindro da ficha antes.' using errcode = '23514';
  end if;
  return new;
end $$;
revoke all on function public.fn_concreto_moldagem_antes() from public, anon, authenticated;

create trigger trg_concreto_moldagem_antes before insert or update on public.concreto_moldagem
    for each row execute function public.fn_concreto_moldagem_antes();

-- Mudou a data da moldagem: refaz a data prevista dos cilindros.
create function public.fn_concreto_moldagem_depois() returns trigger
    language plpgsql security definer
    set search_path to ''
    as $$
begin
  if new.data_moldagem is distinct from old.data_moldagem then
    update public.concreto_cilindro c
       set data_prevista_rompimento = new.data_moldagem + c.idade_prevista_dias
     where c.moldagem_id = new.id;
  end if;
  return null;
end $$;
revoke all on function public.fn_concreto_moldagem_depois() from public, anon, authenticated;

create trigger trg_concreto_moldagem_depois after update on public.concreto_moldagem
    for each row execute function public.fn_concreto_moldagem_depois();

-- Apagar de verdade: não com cilindro ligado a uma ficha. Cascata do cliente ou da concessão (profundidade 2 ou mais) passa.
create function public.fn_concreto_moldagem_apagar() returns trigger
    language plpgsql security definer
    set search_path to ''
    as $$
begin
  if pg_trigger_depth() < 2
     and exists (select 1 from public.concreto_cilindro c where c.moldagem_id = old.id and c.ficha_id is not null) then
    raise exception 'Moldagem com cilindro ligado a uma ficha não se apaga.' using errcode = '23514';
  end if;
  return old;
end $$;
revoke all on function public.fn_concreto_moldagem_apagar() from public, anon, authenticated;

create trigger trg_concreto_moldagem_apagar before delete on public.concreto_moldagem
    for each row execute function public.fn_concreto_moldagem_apagar();

-- ---------------------------------------------------------------------------
-- 5. Gatilhos do cilindro
-- ---------------------------------------------------------------------------

create function public.fn_concreto_cilindro_antes() returns trigger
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
  if old.ficha_id is not null and new.idade_prevista_dias is distinct from old.idade_prevista_dias then
    raise exception 'Cilindro ligado a uma ficha não muda de idade. Solte-o antes.' using errcode = '23514';
  end if;
  select * into v_m from public.concreto_moldagem m where m.id = new.moldagem_id for share;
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
revoke all on function public.fn_concreto_cilindro_antes() from public, anon, authenticated;

create trigger trg_concreto_cilindro_antes before insert or update on public.concreto_cilindro
    for each row execute function public.fn_concreto_cilindro_antes();

-- Quem não escreve na concessão (laboratório) só muda a ligação à ficha. "Invoker" de propósito, para `fn_chamador_privilegiado` ver quem chamou.
create function public.fn_concreto_cilindro_so_ligacao() returns trigger
    language plpgsql
    set search_path to 'public'
    as $$
declare
  v_livres text[] := array['ficha_id', 'ficha_posicao', 'atualizado_em'];
begin
  if public.fn_chamador_privilegiado(tg_relid) then
    return new;
  end if;
  if new.projeto_id in (select public.pode_escrever_projeto_ids()) then
    return new;
  end if;
  if (to_jsonb(new) - v_livres) is distinct from (to_jsonb(old) - v_livres) then
    raise exception 'O laboratório só liga o cilindro à ficha: idade e data do cilindro não mudam aqui.' using errcode = '42501';
  end if;
  return new;
end $$;
revoke all on function public.fn_concreto_cilindro_so_ligacao() from public, anon, authenticated;

create trigger trg_concreto_cilindro_so_ligacao before update on public.concreto_cilindro
    for each row execute function public.fn_concreto_cilindro_so_ligacao();

-- Cilindro ligado não se apaga. Cascata da moldagem, da concessão ou do cliente (profundidade 2 ou mais) passa.
create function public.fn_concreto_cilindro_apagar() returns trigger
    language plpgsql security definer
    set search_path to ''
    as $$
begin
  if pg_trigger_depth() < 2 and old.ficha_id is not null then
    raise exception 'Cilindro ligado a uma ficha não se apaga. Solte-o antes.' using errcode = '23514';
  end if;
  return old;
end $$;
revoke all on function public.fn_concreto_cilindro_apagar() from public, anon, authenticated;

create trigger trg_concreto_cilindro_apagar before delete on public.concreto_cilindro
    for each row execute function public.fn_concreto_cilindro_apagar();

-- ---------------------------------------------------------------------------
-- 6. Criar a moldagem e os cilindros numa transação
-- ---------------------------------------------------------------------------

-- Invoker: vale a RLS de quem chama (leitor e laboratório não criam). Devolve a moldagem criada (id e código).
create function public.concreto_criar_moldagem(
  p_projeto uuid, p_obra uuid, p_peca text, p_data_moldagem date, p_hora_moldagem time,
  p_fck_mpa numeric, p_nota_fiscal text, p_observacao text, p_idades integer[]
) returns public.concreto_moldagem
    language plpgsql
    set search_path to ''
    as $$
declare
  v_tenant uuid;
  v_m public.concreto_moldagem;
  v_idade integer;
begin
  if p_idades is null or cardinality(p_idades) < 1 or cardinality(p_idades) > 50 then
    raise exception 'Informe de 1 a 50 cilindros.' using errcode = '23514';
  end if;
  if exists (select 1 from unnest(p_idades) i where i is null) then
    raise exception 'Toda idade precisa de um valor.' using errcode = '23514';
  end if;
  select tenant_id into v_tenant from public.projeto where id = p_projeto;
  if v_tenant is null then
    raise exception 'Sem permissão nesta concessão.' using errcode = '42501';
  end if;
  insert into public.concreto_moldagem (tenant_id, projeto_id, obra_id, peca_concretada, data_moldagem, hora_moldagem, fck_mpa, nota_fiscal, observacao)
  values (v_tenant, p_projeto, p_obra, p_peca, p_data_moldagem, p_hora_moldagem, p_fck_mpa, p_nota_fiscal, p_observacao)
  returning * into v_m;
  foreach v_idade in array p_idades loop
    insert into public.concreto_cilindro (tenant_id, projeto_id, moldagem_id, idade_prevista_dias)
    values (v_tenant, p_projeto, v_m.id, v_idade);
  end loop;
  return v_m;
end $$;
revoke all on function public.concreto_criar_moldagem(uuid, uuid, text, date, time, numeric, text, text, integer[]) from public, anon;
grant execute on function public.concreto_criar_moldagem(uuid, uuid, text, date, time, numeric, text, text, integer[]) to authenticated, service_role;

-- ---------------------------------------------------------------------------
-- 7. Toque, auditoria, acesso
-- ---------------------------------------------------------------------------

create trigger trg_concreto_moldagem_touch before update on public.concreto_moldagem for each row execute function public.touch_updated_at();
create trigger trg_concreto_cilindro_touch before update on public.concreto_cilindro for each row execute function public.touch_updated_at();

create trigger trg_audit_concreto_moldagem after insert or delete or update on public.concreto_moldagem for each row execute function public.fn_auditoria();
create trigger trg_audit_concreto_cilindro after insert or delete or update on public.concreto_cilindro for each row execute function public.fn_auditoria();

alter table public.concreto_moldagem enable row level security;
alter table public.concreto_cilindro enable row level security;

revoke all on public.concreto_moldagem, public.concreto_cilindro from public, anon;
grant select, insert, update, delete on public.concreto_moldagem, public.concreto_cilindro to authenticated, service_role;

do $$
declare
  t text;
begin
  foreach t in array array['concreto_moldagem', 'concreto_cilindro'] loop
    -- Membros da concessão: ler, criar e alterar; apagar de verdade só o administrador do cliente.
    execute format('create policy %1$s_select on public.%1$s for select using (tenant_id = (select public.current_tenant_id()) and projeto_id in (select public.user_project_ids()))', t);
    execute format('create policy %1$s_insert on public.%1$s for insert with check (tenant_id = (select public.current_tenant_id()) and projeto_id in (select public.user_project_ids()))', t);
    execute format('create policy %1$s_update on public.%1$s for update using (tenant_id = (select public.current_tenant_id()) and projeto_id in (select public.user_project_ids())) with check (tenant_id = (select public.current_tenant_id()) and projeto_id in (select public.user_project_ids()))', t);
    execute format('create policy %1$s_delete on public.%1$s for delete using (tenant_id = (select public.current_tenant_id()) and projeto_id in (select public.user_project_ids()) and (select public.is_tenant_admin()))', t);
    -- Laboratório: lê o que não está excluído, só da concessão dele.
    execute format('create policy %1$s_laboratorio_select on public.%1$s for select to authenticated using (tenant_id = (select public.current_tenant_id()) and projeto_id in (select public.laboratorio_projeto_ids()))', t);
    -- Trava de leitura do laboratório (guarda C1339): quem só tem vínculo de laboratório não lê fora da concessão dele.
    execute format('create policy laboratorio_sem_leitura on public.%I as restrictive for select to authenticated using (not (select public.eh_so_laboratorio()) or projeto_id in (select public.laboratorio_projeto_ids()))', t);
    execute format('create policy leitor_sem_escrita_ins on public.%I as restrictive for insert to authenticated with check (projeto_id in (select public.pode_escrever_projeto_ids()))', t);
    execute format('create policy leitor_sem_escrita_del on public.%I as restrictive for delete to authenticated using (projeto_id in (select public.pode_escrever_projeto_ids()))', t);
  end loop;
end $$;

-- Moldagem: o laboratório não vê a excluída e não altera nada.
drop policy concreto_moldagem_laboratorio_select on public.concreto_moldagem;
create policy concreto_moldagem_laboratorio_select on public.concreto_moldagem for select to authenticated
  using (tenant_id = (select public.current_tenant_id()) and projeto_id in (select public.laboratorio_projeto_ids()) and excluido_em is null);
create policy leitor_sem_escrita_upd on public.concreto_moldagem as restrictive for update to authenticated
  using (projeto_id in (select public.pode_escrever_projeto_ids())) with check (projeto_id in (select public.pode_escrever_projeto_ids()));

-- Cilindro: o laboratório não vê o cilindro de moldagem excluída (a leitura da moldagem já a esconde).
drop policy concreto_cilindro_laboratorio_select on public.concreto_cilindro;
create policy concreto_cilindro_laboratorio_select on public.concreto_cilindro for select to authenticated
  using (tenant_id = (select public.current_tenant_id()) and projeto_id in (select public.laboratorio_projeto_ids())
         and moldagem_id in (select m.id from public.concreto_moldagem m));
-- O laboratório também liga à ficha (muda só ficha_id e ficha_posicao: gatilho fn_concreto_cilindro_so_ligacao).
create policy concreto_cilindro_laboratorio_update on public.concreto_cilindro for update to authenticated
  using (tenant_id = (select public.current_tenant_id()) and projeto_id in (select public.laboratorio_projeto_ids()))
  with check (tenant_id = (select public.current_tenant_id()) and projeto_id in (select public.laboratorio_projeto_ids()));
create policy leitor_sem_escrita_upd on public.concreto_cilindro as restrictive for update to authenticated
  using (projeto_id in (select public.pode_escrever_projeto_ids()) or projeto_id in (select public.laboratorio_projeto_ids()))
  with check (projeto_id in (select public.pode_escrever_projeto_ids()) or projeto_id in (select public.laboratorio_projeto_ids()));
