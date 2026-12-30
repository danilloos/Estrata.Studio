-- 0232 — testemunho: reabrir um testemunho marcado como extraído por engano.
--
-- Decisão do dono: só o gestor da concessão ou o administrador do cliente reabre, com motivo escrito; a reabertura é recusada se QUALQUER
-- peça do testemunho já está em `testemunho_remessa_item` (a pessoa retira a peça da remessa primeiro); ao reabrir, a extração e o
-- fechamento do furo voltam a nulo e os valores antigos, o motivo, quem e quando ficam num histórico que só acrescenta. As fotos ficam,
-- o código (CP-0001) e as letras das camadas (A, B...) não mudam, e os dados de produção não mudam.
--
-- O que muda:
--   1. `testemunho_reabertura`: histórico (um registro por reabertura: cliente, concessão, testemunho, valores antigos de extração e
--      fechamento, motivo, quem reabriu e quando). Leitura por membro da concessão (laboratório e outro cliente leem zero). Ninguém do
--      aplicativo grava direto (sem privilégio de escrita): só a função abaixo. Um gatilho de guarda recusa alterar ou apagar, até para o
--      dono do banco; só passa a cascata (apagar a sondagem, a concessão ou o cliente) e a chave estrangeira que zera a pessoa apagada
--      (`pg_trigger_depth() >= 2`, como a 0231). Trilha em `auditoria`, no padrão das tabelas vizinhas.
--   2. `pode_reabrir_testemunho(concessão)`: gestor, administrador ou dono do vínculo da concessão, ou administrador do cliente. Mesmos
--      papéis de `pode_anular_codigo_testemunho` (0231), em função própria para poderem divergir. Espelha `podeReabrirTestemunho`
--      (app/lib/auth.ts).
--   3. `testemunho_reabrir(testemunho, motivo)`: tudo numa transação. Lê só a concessão (sem trava), confere cliente e visibilidade
--      (testemunho inexistente, de outro cliente ou visto por laboratório dão a mesma resposta, P0002) e o papel (membro sem papel, 42501) e só
--      então trava a linha de `testemunho_dado` (`for update`) e relê: recusa se não está extraído, se qualquer peça está em remessa
--      (23514, frase "Este testemunho tem peça em remessa. Retire a peça da remessa antes de reabrir.") ou se o motivo é vazio ou passa de
--      500 caracteres. Grava o histórico e limpa `extraido_em`, `extraido_por`, `tapado_em`, `tapado_por` e `tapamento_material`.
--   4. Trava de extração em `testemunho_dado` (`trg_testemunho_dado_extracao_guarda`): com `extraido_em` preenchido, ele e `extraido_por`
--      não mudam nem viram nulos e a linha não se apaga, para nenhum usuário do aplicativo (comum ou administrador do cliente). A única
--      saída é a função acima (o dono do banco só passa ligando o sinal à mão: ver "Limites conhecidos"). O sinal que a libera é a junção de duas coisas que um usuário comum não consegue juntar: a variável de transação
--      `estrata.reabrindo = 'on'` (que a função liga e desliga; qualquer um pode ligá-la à mão) E `current_user` igual ao dono da tabela
--      (dentro da função definer, o papel efetivo é o do dono; para quem tem login pela API é `authenticated`, e ele não troca de papel).
--      Livres, como antes: dados de produção, fechamento do furo (`tapado_*`), a cascata da sondagem e a chave estrangeira que zera
--      `extraido_por` quando a pessoa é apagada.
--   5. Corrida inversa: `fn_testemunho_remessa_item_valida` (da 0225, trocada por `create or replace`, mesma assinatura) passa a ler a linha de
--      extração com `for share`. Inserir peça na remessa e reabrir ao mesmo tempo esperam um pelo outro: se a peça entra primeiro, a
--      reabertura (que trava com `for update`) espera, relê e recusa; se a reabertura vem primeiro, a inclusão espera, relê, vê o testemunho
--      sem extração e recusa ("Só entra na remessa a peça de um testemunho já extraído."). Duas reaberturas ao mesmo tempo: a segunda
--      espera, relê e recusa ("ainda não foi marcado como extraído").
--
-- Limites conhecidos:
--   * O dono do banco ainda pode ligar o sinal à mão e limpar a extração (é dono; a trava vale contra quem entra pela API e contra
--     engano de manutenção, não contra quem administra o banco). Sem o sinal, nem ele muda.
--   * Reabrir não desfaz uma remessa: a pessoa retira a peça da remessa antes (apagar item de remessa segue como antes).
--   * O histórico guarda a extração e o fechamento do furo que foram desfeitos; os dados de produção não mudam, então não entram nele.
-- Desfazer: voltar `fn_testemunho_remessa_item_valida` ao texto da 0225, apagar o gatilho `trg_testemunho_dado_extracao_guarda` e a função
--   `fn_testemunho_dado_extracao_guarda`, as funções `testemunho_reabrir` e `pode_reabrir_testemunho`, o gatilho de guarda e a tabela
--   `testemunho_reabertura` (o histórico já gravado se perde junto).
-- Teste: C1423 em diante de db/tests/rls_isolation_test.sql e db/tests/testemunho_reabertura_concorrencia_test.sh.

-- ---------------------------------------------------------------------------
-- 1. Histórico
-- ---------------------------------------------------------------------------

create table public.testemunho_reabertura (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenant(id) on delete cascade,
  projeto_id uuid not null references public.projeto(id) on delete cascade,
  sondagem_id uuid not null,
  motivo text not null,
  extraido_em_antigo timestamptz not null,
  extraido_por_antigo uuid references public.app_user(id) on delete set null,
  tapado_em_antigo timestamptz,
  tapado_por_antigo uuid references public.app_user(id) on delete set null,
  tapamento_material_antigo text,
  reaberto_por uuid references public.app_user(id) on delete set null,
  reaberto_em timestamptz not null default now(),
  constraint testemunho_reabertura_sondagem_fk foreign key (sondagem_id, projeto_id) references public.sondagem(id, projeto_id) on delete cascade,
  constraint testemunho_reabertura_motivo_check check (btrim(motivo) <> '' and char_length(motivo) <= 500)
);
create index ix_testemunho_reabertura_sondagem on public.testemunho_reabertura (sondagem_id, reaberto_em);
create index ix_testemunho_reabertura_projeto on public.testemunho_reabertura (projeto_id);

comment on table public.testemunho_reabertura is
  'Reabertura de testemunho extraído por engano: valores antigos de extração e fechamento, motivo, quem e quando. Só acrescenta; só a função testemunho_reabrir grava. 0232.';

-- Guarda: nada se altera nem se apaga, nem para o dono do banco. Passam só a cascata e a chave estrangeira que zera a pessoa apagada.
create function public.fn_testemunho_reabertura_guarda() returns trigger
    language plpgsql security definer
    set search_path to ''
    as $$
begin
  if pg_trigger_depth() >= 2 then
    return coalesce(new, old);
  end if;
  raise exception 'O histórico de reaberturas só recebe registros novos: não se altera nem se apaga.' using errcode = '23514';
end $$;
revoke all on function public.fn_testemunho_reabertura_guarda() from public, anon, authenticated;

create trigger trg_testemunho_reabertura_guarda before update or delete on public.testemunho_reabertura
    for each row execute function public.fn_testemunho_reabertura_guarda();
create trigger trg_audit_testemunho_reabertura after insert or delete or update on public.testemunho_reabertura
    for each row execute function public.fn_auditoria();

-- Acesso: leitura por membro da concessão (o laboratório não é membro: user_project_ids o exclui desde a 0226); nenhuma escrita direta.
alter table public.testemunho_reabertura enable row level security;
revoke all on table public.testemunho_reabertura from public, anon, authenticated;
grant select on table public.testemunho_reabertura to authenticated;
grant all on table public.testemunho_reabertura to service_role;

create policy testemunho_reabertura_select on public.testemunho_reabertura for select
  using (tenant_id = (select public.current_tenant_id()) and projeto_id in (select public.user_project_ids()));
create policy laboratorio_sem_leitura on public.testemunho_reabertura as restrictive for select to authenticated
  using (not (select public.eh_so_laboratorio()));
-- Travas de papel que só lê (0112): sem privilégio de escrita nunca são exercidas; ficam para que um privilégio futuro não abra escrita ao leitor.
create policy leitor_sem_escrita_ins on public.testemunho_reabertura as restrictive for insert to authenticated
  with check (projeto_id in (select public.pode_escrever_projeto_ids()));
create policy leitor_sem_escrita_upd on public.testemunho_reabertura as restrictive for update to authenticated
  using (projeto_id in (select public.pode_escrever_projeto_ids())) with check (projeto_id in (select public.pode_escrever_projeto_ids()));
create policy leitor_sem_escrita_del on public.testemunho_reabertura as restrictive for delete to authenticated
  using (projeto_id in (select public.pode_escrever_projeto_ids()));

-- ---------------------------------------------------------------------------
-- 2. Quem reabre
-- ---------------------------------------------------------------------------

-- Gestor ou administrador da concessão, ou administrador do cliente. Espelha `podeReabrirTestemunho` (app/lib/auth.ts).
create function public.pode_reabrir_testemunho(p_projeto uuid) returns boolean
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
revoke all on function public.pode_reabrir_testemunho(uuid) from public, anon;
grant execute on function public.pode_reabrir_testemunho(uuid) to authenticated;

-- ---------------------------------------------------------------------------
-- 3. Trava da extração já gravada
-- ---------------------------------------------------------------------------

-- Invoker de propósito: `current_user` precisa ser o papel de QUEM executa (dentro da função definer `testemunho_reabrir` é o dono da tabela).
create function public.fn_testemunho_dado_extracao_guarda() returns trigger
    language plpgsql
    set search_path to ''
    as $$
begin
  if tg_op = 'DELETE' then
    if old.extraido_em is null or pg_trigger_depth() >= 2 then
      return old;
    end if;
    raise exception 'Testemunho já extraído não se apaga: reabra o testemunho primeiro.' using errcode = '23514';
  end if;

  if old.extraido_em is null then
    return new;
  end if;
  if new.extraido_em is not distinct from old.extraido_em then
    if new.extraido_por is not distinct from old.extraido_por then
      return new;
    end if;
    -- chave estrangeira zerando a pessoa apagada
    if new.extraido_por is null and pg_trigger_depth() >= 2 then
      return new;
    end if;
  end if;
  -- a função de reabrir: sinal ligado por ela E papel efetivo igual ao dono da tabela; a extração só pode ser limpa por inteiro
  if new.extraido_em is null and new.extraido_por is null
     and coalesce(current_setting('estrata.reabrindo', true), '') = 'on'
     and current_user::name = (select pg_catalog.pg_get_userbyid(c.relowner) from pg_catalog.pg_class c where c.oid = tg_relid) then
    return new;
  end if;
  raise exception 'Testemunho já extraído: a extração não muda por aqui. Use "Reabrir testemunho".' using errcode = '23514';
end $$;
revoke all on function public.fn_testemunho_dado_extracao_guarda() from public, anon, authenticated;

create trigger trg_testemunho_dado_extracao_guarda before update or delete on public.testemunho_dado
    for each row execute function public.fn_testemunho_dado_extracao_guarda();

-- ---------------------------------------------------------------------------
-- 4. Corrida inversa: a inclusão de peça trava a linha de extração
-- ---------------------------------------------------------------------------

-- Mesma função da 0225 (mesma assinatura, definer, `search_path` vazio, mesma frase e mesmo código de erro); muda só a leitura, que passa a
-- travar a linha de `testemunho_dado` (`for share`) até o fim da transação: a reabertura (`for update`) e a inclusão esperam uma pela outra.
create or replace function public.fn_testemunho_remessa_item_valida() returns trigger
    language plpgsql security definer
    set search_path to ''
    as $$
begin
  perform 1
    from public.sondagem s
    join public.testemunho_dado d on d.sondagem_id = s.id
   where s.id = new.sondagem_id and s.tenant_id = new.tenant_id and s.tipo = 'testemunho' and d.extraido_em is not null
     for share of d;
  if not found then
    raise exception 'Só entra na remessa a peça de um testemunho já extraído.' using errcode = '23514';
  end if;
  return new;
end $$;

-- ---------------------------------------------------------------------------
-- 5. Reabrir
-- ---------------------------------------------------------------------------

create function public.testemunho_reabrir(p_sondagem uuid, p_motivo text) returns void
    language plpgsql security definer
    set search_path to ''
    as $$
declare
  v_projeto uuid;
  v_tenant uuid;
  v_tipo text;
  d public.testemunho_dado;
begin
  -- Antes de travar qualquer linha: lê só a concessão (sem trava), confere quem pergunta e só então trava e relê. Testemunho que não existe,
  -- de outro cliente ou visto por laboratório dão a mesma resposta (P0002); quem é membro da concessão sem papel leva 42501.
  select s.projeto_id, s.tenant_id, s.tipo into v_projeto, v_tenant, v_tipo
    from public.sondagem s where s.id = p_sondagem and s.excluido_em is null;
  if not found
     or v_tipo is distinct from 'testemunho'
     or v_tenant is distinct from (select public.current_tenant_id())
     or v_projeto not in (select public.user_project_ids())
     or (select public.eh_so_laboratorio()) then
    raise exception 'Testemunho não encontrado.' using errcode = 'P0002';
  end if;
  if not coalesce(public.pode_reabrir_testemunho(v_projeto), false) then
    raise exception 'Só o gestor ou o administrador reabre um testemunho.' using errcode = '42501';
  end if;
  if p_motivo is null or btrim(p_motivo) = '' or char_length(p_motivo) > 500 then
    raise exception 'Informe o motivo da reabertura (até 500 caracteres).' using errcode = '23514';
  end if;

  -- Trava a linha de extração até o fim da transação e relê: inclusão de peça em remessa e outra reabertura esperam aqui.
  select * into d from public.testemunho_dado where sondagem_id = p_sondagem for update;
  if not found or d.extraido_em is null then
    raise exception 'Este testemunho ainda não foi marcado como extraído.' using errcode = '23514';
  end if;
  if exists (select 1 from public.testemunho_remessa_item i where i.sondagem_id = p_sondagem) then
    raise exception 'Este testemunho tem peça em remessa. Retire a peça da remessa antes de reabrir.' using errcode = '23514';
  end if;

  insert into public.testemunho_reabertura (tenant_id, projeto_id, sondagem_id, motivo, extraido_em_antigo, extraido_por_antigo,
                                            tapado_em_antigo, tapado_por_antigo, tapamento_material_antigo, reaberto_por)
  values (v_tenant, v_projeto, p_sondagem, btrim(p_motivo), d.extraido_em, d.extraido_por,
          d.tapado_em, d.tapado_por, d.tapamento_material, auth.uid());

  perform set_config('estrata.reabrindo', 'on', true);
  update public.testemunho_dado
     set extraido_em = null, extraido_por = null, tapado_em = null, tapado_por = null, tapamento_material = null
   where sondagem_id = p_sondagem;
  perform set_config('estrata.reabrindo', 'off', true);
end $$;
revoke all on function public.testemunho_reabrir(uuid, text) from public, anon;
grant execute on function public.testemunho_reabrir(uuid, text) to authenticated;
