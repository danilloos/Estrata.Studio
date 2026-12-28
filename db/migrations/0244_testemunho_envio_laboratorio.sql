-- 0244 — envio de testemunhos ao laboratório: destino, guia numerada, retirada de peça e cancelamento com motivo.
--
-- Decisão do dono: o laboratório de destino é obrigatório; o número da guia é automático por concessão (G-0001); o testemunho vai inteiro,
-- com todas as camadas; depois de despachado, só o gestor da concessão ou o administrador do cliente retira peça ou cancela o envio, com
-- motivo escrito, e a peça volta a ficar disponível. O recebimento no laboratório é outra etapa.
--
-- O que muda:
--   1. `testemunho_remessa` ganha `laboratorio_id` (destino) e `cancelada_em`, `cancelada_por`, `cancelamento_motivo`. O destino é nulo só em
--      remessa gravada antes desta migration: a função de despacho o exige.
--   2. `testemunho_remessa_retirada`: histórico (um registro por testemunho retirado: envio, testemunho e o código dele, letras, caixa, motivo,
--      quem, quando e se saiu por cancelamento). Só acrescenta, com a mesma guarda da `testemunho_reabertura` (0232). Laboratório e outro cliente leem zero.
--   3. `pode_cancelar_remessa(concessão)`: os papéis de `pode_reabrir_testemunho` (0232). Espelha `podeCancelarRemessa` (app/lib/auth.ts).
--   4. `testemunho_remessa_despachar(...)`: cria a guia e as peças numa transação só. Trava a linha da concessão (número da guia sem repetição) e
--      as linhas de extração dos testemunhos (a reabertura e outro despacho esperam). O número é o maior já usado mais um; como guia não se
--      apaga, número de envio cancelado não volta.
--   5. `testemunho_remessa_retirar(...)` e `testemunho_remessa_cancelar(...)`. A última peça não se retira: cancela-se o envio.
--   6. Escrita direta fechada: ninguém do aplicativo insere nem apaga em `testemunho_remessa` e `testemunho_remessa_item`; alterar segue
--      permitido só nas colunas do recebimento, agora também para o escritório (`fn_testemunho_so_recebimento`, da 0226).
--   7. Testemunho em envio não se exclui: a guia ficaria com peça sem código. Retira-se a peça ou cancela-se o envio antes.
--
-- SQLSTATE das recusas (a tela escolhe a frase por ele): P0002 não encontrado · 42501 sem papel · 23503 laboratório inválido ·
-- 23505 testemunho que já está em um envio · 23514 o resto (dado inválido, testemunho sem extração ou sem camada, envio já cancelado, exclusão
-- de testemunho em envio).
--
-- Limites conhecidos: camada acrescentada ao testemunho depois do despacho não entra na guia já emitida.
-- Desfazer: devolver os privilégios de inserir e apagar, voltar `fn_testemunho_so_recebimento` ao texto da 0226, apagar as funções e o gatilho da sondagem, a tabela
--   `testemunho_remessa_retirada` e as quatro colunas (o histórico e os destinos gravados se perdem junto).
-- Teste: C1524 em diante de db/tests/rls_isolation_test.sql.

-- ---------------------------------------------------------------------------
-- 1. Destino e cancelamento
-- ---------------------------------------------------------------------------

alter table public.testemunho_remessa
  add column laboratorio_id uuid references public.laboratorio(id),
  add column cancelada_em timestamptz,
  add column cancelada_por uuid references public.app_user(id) on delete set null,
  add column cancelamento_motivo text,
  add constraint testemunho_remessa_cancelamento_check check (
    (cancelada_em is null and cancelada_por is null and cancelamento_motivo is null)
    or (cancelada_em is not null and btrim(cancelamento_motivo) <> '' and char_length(cancelamento_motivo) <= 500));
create index ix_testemunho_remessa_laboratorio on public.testemunho_remessa (laboratorio_id);

comment on column public.testemunho_remessa.laboratorio_id is 'Laboratório de destino. Obrigatório no despacho; nulo só em remessa anterior à 0244.';

-- ---------------------------------------------------------------------------
-- 2. Histórico de retirada
-- ---------------------------------------------------------------------------

create table public.testemunho_remessa_retirada (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenant(id) on delete cascade,
  projeto_id uuid not null references public.projeto(id) on delete cascade,
  remessa_id uuid not null,
  sondagem_id uuid not null,
  codigo text not null,
  sufixos text[] not null,
  caixa text not null,
  motivo text not null,
  por_cancelamento boolean not null default false,
  retirado_por uuid references public.app_user(id) on delete set null,
  retirado_em timestamptz not null default now(),
  constraint testemunho_remessa_retirada_remessa_fk foreign key (remessa_id, projeto_id) references public.testemunho_remessa(id, projeto_id) on delete cascade,
  constraint testemunho_remessa_retirada_sondagem_fk foreign key (sondagem_id, projeto_id) references public.sondagem(id, projeto_id) on delete cascade,
  constraint testemunho_remessa_retirada_motivo_check check (btrim(motivo) <> '' and char_length(motivo) <= 500)
);
create index ix_testemunho_remessa_retirada_remessa on public.testemunho_remessa_retirada (remessa_id, retirado_em);
create index ix_testemunho_remessa_retirada_sondagem on public.testemunho_remessa_retirada (sondagem_id);
create index ix_testemunho_remessa_retirada_projeto on public.testemunho_remessa_retirada (projeto_id);

comment on table public.testemunho_remessa_retirada is
  'Testemunho retirado de um envio ao laboratório: código, letras, caixa, motivo, quem e quando. Só acrescenta; só as funções de retirar e cancelar gravam. 0244.';

create function public.fn_testemunho_remessa_retirada_guarda() returns trigger
    language plpgsql security definer
    set search_path to ''
    as $$
begin
  if pg_trigger_depth() >= 2 then
    return coalesce(new, old);
  end if;
  raise exception 'O histórico de retiradas só recebe registros novos: não se altera nem se apaga.' using errcode = '23514';
end $$;
revoke all on function public.fn_testemunho_remessa_retirada_guarda() from public, anon, authenticated;

create trigger trg_testemunho_remessa_retirada_guarda before update or delete on public.testemunho_remessa_retirada
    for each row execute function public.fn_testemunho_remessa_retirada_guarda();
create trigger trg_audit_testemunho_remessa_retirada after insert or delete or update on public.testemunho_remessa_retirada
    for each row execute function public.fn_auditoria();

alter table public.testemunho_remessa_retirada enable row level security;
revoke all on table public.testemunho_remessa_retirada from public, anon, authenticated;
grant select on table public.testemunho_remessa_retirada to authenticated;
grant all on table public.testemunho_remessa_retirada to service_role;

create policy testemunho_remessa_retirada_select on public.testemunho_remessa_retirada for select
  using (tenant_id = (select public.current_tenant_id()) and projeto_id in (select public.user_project_ids()));
create policy laboratorio_sem_leitura on public.testemunho_remessa_retirada as restrictive for select to authenticated
  using (not (select public.eh_so_laboratorio()));
create policy leitor_sem_escrita_ins on public.testemunho_remessa_retirada as restrictive for insert to authenticated
  with check (projeto_id in (select public.pode_escrever_projeto_ids()));
create policy leitor_sem_escrita_upd on public.testemunho_remessa_retirada as restrictive for update to authenticated
  using (projeto_id in (select public.pode_escrever_projeto_ids())) with check (projeto_id in (select public.pode_escrever_projeto_ids()));
create policy leitor_sem_escrita_del on public.testemunho_remessa_retirada as restrictive for delete to authenticated
  using (projeto_id in (select public.pode_escrever_projeto_ids()));

-- ---------------------------------------------------------------------------
-- 3. Quem retira e cancela
-- ---------------------------------------------------------------------------

create function public.pode_cancelar_remessa(p_projeto uuid) returns boolean
    language sql stable security definer
    set search_path to ''
    as $$ select public.pode_reabrir_testemunho(p_projeto) $$;
revoke all on function public.pode_cancelar_remessa(uuid) from public, anon;
grant execute on function public.pode_cancelar_remessa(uuid) to authenticated;

-- ---------------------------------------------------------------------------
-- 4. Despachar
-- ---------------------------------------------------------------------------

-- `p_pecas`: [{"sondagem_id": "...", "caixa": 1}, ...], um item por testemunho. Cada camada vira uma linha de `testemunho_remessa_item`.
create function public.testemunho_remessa_despachar(p_projeto uuid, p_laboratorio uuid, p_data date, p_transportado_por text, p_observacao text, p_pecas jsonb)
    returns uuid
    language plpgsql security definer
    set search_path to ''
    as $$
declare
  v_tenant uuid := (select public.current_tenant_id());
  v_ids uuid[];
  v_total integer;
  v_numero integer;
  v_remessa uuid;
begin
  -- Concessão que não existe, de outro cliente ou vista só por laboratório: a mesma resposta.
  if p_projeto is null
     or not exists (select 1 from public.projeto p where p.id = p_projeto and p.tenant_id = v_tenant)
     or p_projeto not in (select public.user_project_ids()) then
    raise exception 'Concessão não encontrada.' using errcode = 'P0002';
  end if;
  if not coalesce(public.pode_escrever_projeto(p_projeto), false) then
    raise exception 'Seu papel nesta concessão só consulta.' using errcode = '42501';
  end if;
  if not exists (select 1 from public.laboratorio l where l.id = p_laboratorio and l.tenant_id = v_tenant and l.ativo and l.excluido_em is null) then
    raise exception 'Escolha um laboratório ativo do cadastro.' using errcode = '23503';
  end if;
  if p_transportado_por is null or btrim(p_transportado_por) = '' or char_length(p_transportado_por) > 120 then
    raise exception 'Informe quem leva as peças (até 120 caracteres).' using errcode = '23514';
  end if;
  if char_length(p_observacao) > 500 then
    raise exception 'A observação pode ter até 500 caracteres.' using errcode = '23514';
  end if;
  if p_data is null or p_data > (now() at time zone 'America/Sao_Paulo')::date then
    raise exception 'A data do envio não pode ser futura.' using errcode = '23514';
  end if;
  if jsonb_typeof(p_pecas) is distinct from 'array' then
    raise exception 'Escolha ao menos um testemunho.' using errcode = '23514';
  end if;
  select array_agg(distinct x.sondagem_id), count(*) into v_ids, v_total from jsonb_to_recordset(p_pecas) x(sondagem_id uuid, caixa integer);
  if v_total not between 1 and 200 or cardinality(v_ids) <> v_total
     or exists (select 1 from jsonb_to_recordset(p_pecas) x(sondagem_id uuid, caixa integer) where x.sondagem_id is null or x.caixa is null or x.caixa not between 1 and 50) then
    raise exception 'Escolha de 1 a 200 testemunhos, sem repetir, cada um em uma caixa de 1 a 50.' using errcode = '23514';
  end if;

  -- Um despacho por vez na concessão: o número da guia sai daqui, sem repetir.
  perform 1 from public.projeto where id = p_projeto for no key update;
  -- Trava a extração dos testemunhos, sempre na mesma ordem: a reabertura e outro despacho esperam.
  perform 1 from public.testemunho_dado d where d.sondagem_id = any (v_ids) order by d.sondagem_id for update;
  if (select count(*) from public.sondagem s join public.testemunho_dado d on d.sondagem_id = s.id
       where s.id = any (v_ids) and s.projeto_id = p_projeto and s.tenant_id = v_tenant and s.tipo = 'testemunho' and s.excluido_em is null
         and d.extraido_em is not null
         and exists (select 1 from public.sondagem_camada c where c.sondagem_id = s.id and c.sufixo is not null)) <> v_total then
    raise exception 'Só vai ao laboratório o testemunho desta concessão, já extraído e com camadas cadastradas.' using errcode = '23514';
  end if;
  if exists (select 1 from public.testemunho_remessa_item i where i.sondagem_id = any (v_ids)) then
    raise exception 'Um dos testemunhos já está em outro envio.' using errcode = '23505';
  end if;

  select coalesce(max(substring(r.codigo from '^G-([0-9]{1,9})$')::integer), 0) + 1 into v_numero
    from public.testemunho_remessa r where r.projeto_id = p_projeto;
  insert into public.testemunho_remessa (tenant_id, projeto_id, codigo, data_envio, transportado_por, observacao, laboratorio_id, criado_por)
  values (v_tenant, p_projeto, 'G-' || lpad(v_numero::text, greatest(4, length(v_numero::text)), '0'), p_data, btrim(p_transportado_por),
          nullif(btrim(p_observacao), ''), p_laboratorio, auth.uid())
  returning id into v_remessa;
  insert into public.testemunho_remessa_item (tenant_id, projeto_id, remessa_id, sondagem_id, sufixo, caixa)
  select v_tenant, p_projeto, v_remessa, c.sondagem_id, c.sufixo, 'Caixa ' || x.caixa
    from jsonb_to_recordset(p_pecas) x(sondagem_id uuid, caixa integer)
    join public.sondagem_camada c on c.sondagem_id = x.sondagem_id and c.sufixo is not null
   order by c.sondagem_id, c.sufixo;
  return v_remessa;
end $$;
revoke all on function public.testemunho_remessa_despachar(uuid, uuid, date, text, text, jsonb) from public, anon;
grant execute on function public.testemunho_remessa_despachar(uuid, uuid, date, text, text, jsonb) to authenticated;

-- ---------------------------------------------------------------------------
-- 5. Retirar peça e cancelar
-- ---------------------------------------------------------------------------

-- Comum às duas: confere quem pergunta, o motivo e trava o envio. Interna: ninguém a chama pela API.
create function public.fn_testemunho_remessa_abre(p_remessa uuid, p_motivo text) returns public.testemunho_remessa
    language plpgsql security definer
    set search_path to ''
    as $$
declare
  r public.testemunho_remessa;
begin
  select * into r from public.testemunho_remessa where id = p_remessa;
  if not found or r.tenant_id is distinct from (select public.current_tenant_id()) or r.projeto_id not in (select public.user_project_ids()) then
    raise exception 'Envio não encontrado.' using errcode = 'P0002';
  end if;
  if not coalesce(public.pode_cancelar_remessa(r.projeto_id), false) then
    raise exception 'Só o gestor ou o administrador muda um envio já despachado.' using errcode = '42501';
  end if;
  if p_motivo is null or btrim(p_motivo) = '' or char_length(p_motivo) > 500 then
    raise exception 'Informe o motivo (até 500 caracteres).' using errcode = '23514';
  end if;
  select * into r from public.testemunho_remessa where id = p_remessa for update;
  if r.cancelada_em is not null then
    raise exception 'Este envio já foi cancelado.' using errcode = '23514';
  end if;
  return r;
end $$;
revoke all on function public.fn_testemunho_remessa_abre(uuid, text) from public, anon, authenticated;

create function public.testemunho_remessa_retirar(p_remessa uuid, p_sondagem uuid, p_motivo text) returns void
    language plpgsql security definer
    set search_path to ''
    as $$
declare
  r public.testemunho_remessa := public.fn_testemunho_remessa_abre(p_remessa, p_motivo);
begin
  if not exists (select 1 from public.testemunho_remessa_item i where i.remessa_id = r.id and i.sondagem_id = p_sondagem) then
    raise exception 'Este testemunho não está neste envio.' using errcode = 'P0002';
  end if;
  if not exists (select 1 from public.testemunho_remessa_item i where i.remessa_id = r.id and i.sondagem_id <> p_sondagem) then
    raise exception 'É o último testemunho do envio: cancele o envio.' using errcode = '23514';
  end if;
  insert into public.testemunho_remessa_retirada (tenant_id, projeto_id, remessa_id, sondagem_id, codigo, sufixos, caixa, motivo, retirado_por)
  select r.tenant_id, r.projeto_id, r.id, i.sondagem_id, s.codigo, array_agg(i.sufixo order by i.sufixo), min(i.caixa), btrim(p_motivo), auth.uid()
    from public.testemunho_remessa_item i join public.sondagem s on s.id = i.sondagem_id
   where i.remessa_id = r.id and i.sondagem_id = p_sondagem group by i.sondagem_id, s.codigo;
  delete from public.testemunho_remessa_item where remessa_id = r.id and sondagem_id = p_sondagem;
end $$;
revoke all on function public.testemunho_remessa_retirar(uuid, uuid, text) from public, anon;
grant execute on function public.testemunho_remessa_retirar(uuid, uuid, text) to authenticated;

create function public.testemunho_remessa_cancelar(p_remessa uuid, p_motivo text) returns void
    language plpgsql security definer
    set search_path to ''
    as $$
declare
  r public.testemunho_remessa := public.fn_testemunho_remessa_abre(p_remessa, p_motivo);
begin
  insert into public.testemunho_remessa_retirada (tenant_id, projeto_id, remessa_id, sondagem_id, codigo, sufixos, caixa, motivo, por_cancelamento, retirado_por)
  select r.tenant_id, r.projeto_id, r.id, i.sondagem_id, s.codigo, array_agg(i.sufixo order by i.sufixo), min(i.caixa), btrim(p_motivo), true, auth.uid()
    from public.testemunho_remessa_item i join public.sondagem s on s.id = i.sondagem_id
   where i.remessa_id = r.id group by i.sondagem_id, s.codigo;
  delete from public.testemunho_remessa_item where remessa_id = r.id;
  update public.testemunho_remessa set cancelada_em = now(), cancelada_por = auth.uid(), cancelamento_motivo = btrim(p_motivo) where id = r.id;
end $$;
revoke all on function public.testemunho_remessa_cancelar(uuid, text) from public, anon;
grant execute on function public.testemunho_remessa_cancelar(uuid, text) to authenticated;

-- ---------------------------------------------------------------------------
-- 6. Escrita direta fechada
-- ---------------------------------------------------------------------------

revoke insert, delete on public.testemunho_remessa, public.testemunho_remessa_item from authenticated;

-- Mesma função da 0226, sem a passagem livre de quem escreve na concessão: o que foi despachado só muda pelas funções acima.
create or replace function public.fn_testemunho_so_recebimento() returns trigger
    language plpgsql
    set search_path to 'public'
    as $$
declare
  v_livres text[] := array['atualizado_em'];
begin
  if public.fn_chamador_privilegiado(tg_relid) then
    return new;
  end if;
  if (to_jsonb(new) - v_livres) is distinct from (to_jsonb(old) - v_livres) then
    raise exception 'O que foi despachado (guia, destino, caixa, observação) não muda por aqui: retire a peça ou cancele o envio.'
      using errcode = '42501';
  end if;
  return new;
end $$;

-- ---------------------------------------------------------------------------
-- 7. Testemunho em envio não se exclui
-- ---------------------------------------------------------------------------

-- Vale para todos, inclusive a conexão do dono do banco, por onde o aplicativo exclui sondagem. Trava a linha de extração, como o despacho:
-- quem chega depois espera e enxerga o que o outro gravou.
create function public.fn_sondagem_em_envio_nao_exclui() returns trigger
    language plpgsql security definer
    set search_path to ''
    as $$
begin
  perform 1 from public.testemunho_dado where sondagem_id = new.id for update;
  if exists (select 1 from public.testemunho_remessa_item where sondagem_id = new.id) then
    raise exception 'Este testemunho está em um envio ao laboratório: retire-o ou cancele o envio antes de excluir.' using errcode = '23514';
  end if;
  return new;
end $$;
revoke all on function public.fn_sondagem_em_envio_nao_exclui() from public, anon, authenticated;

create trigger trg_sondagem_em_envio_nao_exclui before update of excluido_em on public.sondagem
    for each row when (new.tipo = 'testemunho' and old.excluido_em is null and new.excluido_em is not null)
    execute function public.fn_sondagem_em_envio_nao_exclui();
