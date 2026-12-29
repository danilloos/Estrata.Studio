-- 0245 — recebimento de testemunhos no laboratório: usuário ligado a um laboratório, conferência peça por peça e aviso ao gestor.
--
-- Decisão do dono: a pessoa do laboratório vê só os envios destinados ao laboratório dela (sem ligação, nenhum); a etiqueta com QR ilegível é
-- conferida à mão e isso fica registrado; a peça que não chegou não segura o resto e ainda pode ser recebida depois; a peça chega íntegra,
-- trincada, quebrada ou desagregada, com foto obrigatória quando não está íntegra; o gestor é avisado dentro do sistema; envio com peça recebida
-- não se cancela, e dele só sai a peça que não chegou; o laboratório corrige com motivo e o registro anterior fica.
--
-- "Peça" aqui é o testemunho inteiro: a etiqueta e o QR são um por testemunho, e as camadas viajam juntas (0244).
--
-- O que muda:
--   1. `projeto_membership.laboratorio_id`: o laboratório do vínculo de papel `laboratorio`. Só `definir_laboratorio_usuario` grava (administrador
--      do cliente, com evento na trilha). Mudou o papel, a ligação cai sozinha.
--   2. `laboratorio_remessa_ids()`: os envios da concessão destinados ao laboratório ligado. As políticas do laboratório em `testemunho_remessa`
--      e `testemunho_remessa_item` e as duas visões da 0226 passam a filtrar por ela (antes: qualquer envio da concessão).
--      `remessa_recebivel_ids()`: esses envios mais os das concessões em que a pessoa escreve (o escritório também pode registrar, como já dizia
--      `pode_receber_remessa`, 0226).
--   3. `testemunho_recebimento`: um registro por conferência. Só acrescenta: corrigir grava outro registro com motivo e o anterior fica. Vale o de
--      maior `numero` (`vw_testemunho_recebimento_atual`). A única alteração é a ciência do gestor (`visto_em`, `visto_por`), uma vez.
--   4. `testemunho_receber(...)`, `testemunho_recebimento_ciente(...)`.
--   5. `testemunho_remessa_cancelar` recusa envio com peça recebida; `testemunho_remessa_retirar`, nesse caso, só tira a peça que não chegou. Envio
--      em que nada chegou ainda se cancela: sem isso, o envio de um testemunho só, perdido no caminho, ficaria preso.
--
-- SQLSTATE das recusas, como na 0244: P0002 não encontrado · 42501 sem papel · 23503 laboratório inválido · 23505 peça já conferida (mudar é
-- corrigir, com motivo) · 23514 o resto.
--
-- Limite conhecido: o arquivo da foto é enviado pelo aplicativo antes do registro; aqui se confere só o caminho, não se o arquivo existe.
-- Desfazer: voltar as duas funções da 0244, as políticas e as visões ao texto da 0226, apagar as funções, a visão e a tabela novas e a coluna.
-- Teste: C1532 em diante de db/tests/rls_isolation_test.sql.

set local lock_timeout = '5s';

-- ---------------------------------------------------------------------------
-- 1. O laboratório do usuário
-- ---------------------------------------------------------------------------

alter table public.projeto_membership add column laboratorio_id uuid references public.laboratorio(id) on delete set null;
create index ix_projeto_membership_laboratorio on public.projeto_membership (laboratorio_id);
comment on column public.projeto_membership.laboratorio_id is 'Laboratório da pessoa nesta concessão. Só vale com o papel laboratorio; nulo = não vê envio nenhum. 0245.';

create function public.fn_membership_laboratorio_so_do_papel() returns trigger
    language plpgsql
    set search_path to ''
    as $$
begin
  if new.role::text <> 'laboratorio' then
    new.laboratorio_id := null;
  end if;
  return new;
end $$;
revoke all on function public.fn_membership_laboratorio_so_do_papel() from public, anon, authenticated;
create trigger trg_membership_laboratorio_so_do_papel before insert or update on public.projeto_membership
    for each row execute function public.fn_membership_laboratorio_so_do_papel();

-- `p_laboratorio` nulo = desligar. Devolve falso quando nada mudou.
create function public.definir_laboratorio_usuario(p_alvo uuid, p_projeto uuid, p_laboratorio uuid) returns boolean
    language plpgsql security definer
    set search_path to ''
    as $$
declare
  v_tenant uuid := (select public.current_tenant_id());
  v_atual uuid;
  v_nome text;
  v_alvo text;
  v_projeto text;
begin
  if not coalesce(public.is_tenant_admin(), false) then
    raise exception 'Só o administrador liga um usuário a um laboratório.' using errcode = '42501';
  end if;
  select m.laboratorio_id, u.nome, p.nome into v_atual, v_alvo, v_projeto
    from public.projeto_membership m
    join public.app_user u on u.id = m.user_id and u.tenant_id = v_tenant and u.cancelada_em is null
    join public.projeto p on p.id = m.projeto_id and p.tenant_id = v_tenant
   where m.user_id = p_alvo and m.projeto_id = p_projeto and m.role::text = 'laboratorio'
     for update of m;
  if not found then
    raise exception 'Este usuário não tem o papel Laboratório nesta concessão.' using errcode = 'P0002';
  end if;
  if p_laboratorio is not null then
    select l.nome into v_nome from public.laboratorio l where l.id = p_laboratorio and l.tenant_id = v_tenant and l.ativo and l.excluido_em is null;
    if not found then
      raise exception 'Escolha um laboratório ativo do cadastro.' using errcode = '23503';
    end if;
  end if;
  if v_atual is not distinct from p_laboratorio then
    return false;
  end if;
  update public.projeto_membership set laboratorio_id = p_laboratorio where user_id = p_alvo and projeto_id = p_projeto;
  insert into public.auditoria (tenant_id, user_id, acao, entidade_tipo, entidade_id, depois)
  values (v_tenant, auth.uid(), 'EVENTO', 'app_user', p_alvo,
          jsonb_build_object('evento', 'laboratorio_do_usuario_alterado', 'alvo_nome', v_alvo, 'projeto_id', p_projeto, 'projeto_nome', v_projeto,
                             'laboratorio', v_nome, 'laboratorio_antes', (select l.nome from public.laboratorio l where l.id = v_atual)));
  return true;
end $$;
revoke all on function public.definir_laboratorio_usuario(uuid, uuid, uuid) from public, anon;
grant execute on function public.definir_laboratorio_usuario(uuid, uuid, uuid) to authenticated;

-- ---------------------------------------------------------------------------
-- 2. Os envios do laboratório da pessoa
-- ---------------------------------------------------------------------------

create function public.laboratorio_remessa_ids() returns setof uuid
    language sql stable security definer
    set search_path to ''
    as $$
  select r.id
    from public.testemunho_remessa r
    join public.projeto_membership m on m.projeto_id = r.projeto_id and m.laboratorio_id = r.laboratorio_id
   where m.user_id = (select auth.uid()) and m.role::text = 'laboratorio' and r.tenant_id = (select public.current_tenant_id())
$$;
create function public.remessa_recebivel_ids() returns setof uuid
    language sql stable security definer
    set search_path to ''
    as $$
  select public.laboratorio_remessa_ids()
  union
  select r.id from public.testemunho_remessa r
   where r.tenant_id = (select public.current_tenant_id()) and r.projeto_id in (select public.pode_escrever_projeto_ids())
$$;
revoke all on function public.laboratorio_remessa_ids(), public.remessa_recebivel_ids() from public, anon;
grant execute on function public.laboratorio_remessa_ids(), public.remessa_recebivel_ids() to authenticated;

drop policy testemunho_remessa_laboratorio_select on public.testemunho_remessa;
create policy testemunho_remessa_laboratorio_select on public.testemunho_remessa for select to authenticated
  using (id in (select public.laboratorio_remessa_ids()));
drop policy testemunho_remessa_item_laboratorio_select on public.testemunho_remessa_item;
create policy testemunho_remessa_item_laboratorio_select on public.testemunho_remessa_item for select to authenticated
  using (remessa_id in (select public.laboratorio_remessa_ids()));
-- O recebimento é gravado pela função abaixo: o laboratório não altera mais linha de envio nem de peça.
drop policy testemunho_remessa_laboratorio_update on public.testemunho_remessa;
drop policy testemunho_remessa_item_laboratorio_update on public.testemunho_remessa_item;

create or replace view public.vw_laboratorio_peca with (security_barrier = true) as
select i.id as item_id,
       i.remessa_id,
       r.codigo as remessa_codigo,
       i.projeto_id,
       i.caixa,
       s.codigo || '-' || i.sufixo as codigo_peca,
       s.codigo as codigo_testemunho,
       i.sufixo,
       s.km,
       s.pav_sentido as sentido,
       s.pav_faixa as faixa,
       c.prof_de_m,
       c.prof_ate_m,
       c.funcao_pavimento,
       c.material_pavimento,
       c.material_pavimento_cod,
       i.sondagem_id
  from public.testemunho_remessa_item i
  join public.testemunho_remessa r on r.id = i.remessa_id and r.projeto_id = i.projeto_id
  join public.sondagem s on s.id = i.sondagem_id and s.excluido_em is null
  join public.sondagem_camada c on c.sondagem_id = i.sondagem_id and c.sufixo = i.sufixo
 where i.remessa_id in (select public.remessa_recebivel_ids());

create or replace view public.vw_laboratorio_peca_foto with (security_barrier = true) as
select a.id,
       a.sondagem_id,
       a.projeto_id,
       s.codigo as codigo_testemunho,
       a.tipo,
       a.storage_key,
       a.nome_arquivo,
       a.mime
  from public.sondagem_anexo a
  join public.sondagem s on s.id = a.sondagem_id and s.excluido_em is null
 where a.tipo in ('foto_pista_testemunho', 'foto')
   and exists (
     select 1 from public.testemunho_remessa_item i
      where i.sondagem_id = a.sondagem_id and i.projeto_id = a.projeto_id and i.remessa_id in (select public.laboratorio_remessa_ids()));

comment on view public.vw_laboratorio_peca is 'Peças dos envios que a pessoa pode receber, só com o que o recebimento precisa. Filtra por remessa_recebivel_ids(); sem security_invoker de propósito. 0226/0245.';
comment on view public.vw_laboratorio_peca_foto is 'Fotos dos testemunhos enviados ao laboratório da pessoa. Filtra por laboratorio_remessa_ids(). 0226/0245.';

-- ---------------------------------------------------------------------------
-- 3. Registro do recebimento
-- ---------------------------------------------------------------------------

create table public.testemunho_recebimento (
  id uuid primary key default gen_random_uuid(),
  numero bigint generated always as identity,
  tenant_id uuid not null references public.tenant(id) on delete cascade,
  projeto_id uuid not null references public.projeto(id) on delete cascade,
  remessa_id uuid not null,
  sondagem_id uuid not null,
  codigo text not null,
  situacao text not null,
  por_qr boolean,
  observacao text,
  foto_key text,
  motivo_correcao text,
  registrado_por uuid references public.app_user(id) on delete set null,
  registrado_em timestamptz not null default now(),
  visto_por uuid references public.app_user(id) on delete set null,
  visto_em timestamptz,
  constraint testemunho_recebimento_remessa_fk foreign key (remessa_id, projeto_id) references public.testemunho_remessa(id, projeto_id) on delete cascade,
  constraint testemunho_recebimento_sondagem_fk foreign key (sondagem_id, projeto_id) references public.sondagem(id, projeto_id) on delete cascade,
  constraint testemunho_recebimento_situacao_check check (situacao in ('integra', 'trincada', 'quebrada', 'desagregada', 'nao_chegou')),
  constraint testemunho_recebimento_qr_check check ((situacao = 'nao_chegou') = (por_qr is null)),
  constraint testemunho_recebimento_foto_check check (case situacao when 'integra' then true when 'nao_chegou' then foto_key is null else foto_key is not null end),
  constraint testemunho_recebimento_observacao_check check (char_length(observacao) <= 500),
  constraint testemunho_recebimento_motivo_check check (btrim(motivo_correcao) <> '' and char_length(motivo_correcao) <= 500)
);
create index ix_testemunho_recebimento_peca on public.testemunho_recebimento (remessa_id, sondagem_id, numero desc);
create index ix_testemunho_recebimento_sondagem on public.testemunho_recebimento (sondagem_id);
create index ix_testemunho_recebimento_projeto on public.testemunho_recebimento (projeto_id);
comment on table public.testemunho_recebimento is
  'Conferência do testemunho no laboratório: situação, se foi pelo QR, observação, foto, motivo da correção, quem e quando. Só acrescenta; vale o maior numero. 0245.';

create function public.fn_testemunho_recebimento_guarda() returns trigger
    language plpgsql security definer
    set search_path to ''
    as $$
declare
  v_ciencia text[] := array['visto_por', 'visto_em'];
begin
  if pg_trigger_depth() >= 2 then
    return coalesce(new, old);
  end if;
  if tg_op = 'UPDATE' and old.visto_em is null and (to_jsonb(new) - v_ciencia) = (to_jsonb(old) - v_ciencia) then
    return new;
  end if;
  raise exception 'O registro de recebimento não se altera nem se apaga: corrija com um registro novo.' using errcode = '23514';
end $$;
revoke all on function public.fn_testemunho_recebimento_guarda() from public, anon, authenticated;

create trigger trg_testemunho_recebimento_guarda before update or delete on public.testemunho_recebimento
    for each row execute function public.fn_testemunho_recebimento_guarda();
create trigger trg_audit_testemunho_recebimento after insert or delete or update on public.testemunho_recebimento
    for each row execute function public.fn_auditoria();

alter table public.testemunho_recebimento enable row level security;
revoke all on table public.testemunho_recebimento from public, anon, authenticated;
grant select on table public.testemunho_recebimento to authenticated;
grant all on table public.testemunho_recebimento to service_role;

create policy testemunho_recebimento_select on public.testemunho_recebimento for select to authenticated
  using ((tenant_id = (select public.current_tenant_id()) and projeto_id in (select public.user_project_ids()))
         or remessa_id in (select public.laboratorio_remessa_ids()));
create policy leitor_sem_escrita_ins on public.testemunho_recebimento as restrictive for insert to authenticated
  with check (projeto_id in (select public.pode_escrever_projeto_ids()));
create policy leitor_sem_escrita_upd on public.testemunho_recebimento as restrictive for update to authenticated
  using (projeto_id in (select public.pode_escrever_projeto_ids())) with check (projeto_id in (select public.pode_escrever_projeto_ids()));
create policy leitor_sem_escrita_del on public.testemunho_recebimento as restrictive for delete to authenticated
  using (projeto_id in (select public.pode_escrever_projeto_ids()));

create or replace function public.laboratorio_leitura_excecoes() returns text[]
    language sql immutable
    as $$
  select array[
    'testemunho_remessa', 'testemunho_remessa_item', 'testemunho_recebimento', 'ficha_en_saio',
    'tenant', 'aceite_termos', 'tenant_politica_privacidade',
    'ligante', 'limite_campo_regra', 'material_petreo_padrao', 'spatial_ref_sys'
  ]::text[]
$$;

-- O registro que vale, só do testemunho que continua no envio (o retirado sai daqui; o registro dele fica na tabela).
create view public.vw_testemunho_recebimento_atual with (security_invoker = true) as
select t.*
  from public.testemunho_recebimento t
 where not exists (select 1 from public.testemunho_recebimento n where n.remessa_id = t.remessa_id and n.sondagem_id = t.sondagem_id and n.numero > t.numero)
   and exists (select 1 from public.testemunho_remessa_item i where i.remessa_id = t.remessa_id and i.sondagem_id = t.sondagem_id);
revoke all on public.vw_testemunho_recebimento_atual from public, anon, authenticated;
grant select on public.vw_testemunho_recebimento_atual to authenticated, service_role;

-- ---------------------------------------------------------------------------
-- 4. Receber e dar ciência
-- ---------------------------------------------------------------------------

-- Primeira conferência, chegada tardia da peça que faltou e correção (com motivo) passam todas por aqui.
create function public.testemunho_receber(p_remessa uuid, p_sondagem uuid, p_situacao text, p_por_qr boolean, p_observacao text, p_foto text, p_motivo text)
    returns uuid
    language plpgsql security definer
    set search_path to ''
    as $$
declare
  r public.testemunho_remessa;
  v_ultimo public.testemunho_recebimento;
  v_chegou boolean := p_situacao is distinct from 'nao_chegou';
  v_motivo text := nullif(btrim(p_motivo), '');
  v_foto text := nullif(p_foto, '');
  v_id uuid;
begin
  select * into r from public.testemunho_remessa where id = p_remessa;
  if not found or r.tenant_id is distinct from (select public.current_tenant_id())
     or (r.id not in (select public.laboratorio_remessa_ids()) and r.projeto_id not in (select public.user_project_ids())) then
    raise exception 'Envio não encontrado.' using errcode = 'P0002';
  end if;
  if r.id not in (select public.remessa_recebivel_ids()) then
    raise exception 'Seu papel nesta concessão só consulta.' using errcode = '42501';
  end if;
  -- Retirar e cancelar travam a mesma linha: quem chega depois enxerga o que o outro gravou.
  select * into r from public.testemunho_remessa where id = p_remessa for update;
  if r.cancelada_em is not null then
    raise exception 'Este envio foi cancelado.' using errcode = '23514';
  end if;
  if not exists (select 1 from public.testemunho_remessa_item i where i.remessa_id = r.id and i.sondagem_id = p_sondagem) then
    raise exception 'Este testemunho não está neste envio.' using errcode = 'P0002';
  end if;
  if p_situacao is null or p_situacao not in ('integra', 'trincada', 'quebrada', 'desagregada', 'nao_chegou') then
    raise exception 'Escolha como a peça chegou.' using errcode = '23514';
  end if;
  if char_length(p_observacao) > 500 or char_length(v_motivo) > 500 then
    raise exception 'A observação e o motivo podem ter até 500 caracteres.' using errcode = '23514';
  end if;

  select * into v_ultimo from public.testemunho_recebimento t where t.remessa_id = r.id and t.sondagem_id = p_sondagem order by t.numero desc limit 1;
  -- Conferida: mudar é corrigir. Chegada tardia de peça que faltou é recebimento normal, sem motivo.
  if v_ultimo.id is null or (v_ultimo.situacao = 'nao_chegou' and v_chegou) then
    v_motivo := null;
  elsif v_motivo is null then
    raise exception 'Este testemunho já foi conferido. Para mudar, corrija com o motivo.' using errcode = '23505';
  end if;

  if not v_chegou then
    v_foto := null;
  elsif v_foto is null and p_situacao <> 'integra' then
    v_foto := v_ultimo.foto_key;
    if v_foto is null then
      raise exception 'Tire a foto da peça: ela é obrigatória quando a peça não chega íntegra.' using errcode = '23514';
    end if;
  elsif v_foto is not null and (v_foto not like r.tenant_id || '/' || p_sondagem || '/recebimento-%' or v_foto like '%..%') then
    raise exception 'Foto inválida para este testemunho.' using errcode = '23514';
  end if;

  insert into public.testemunho_recebimento (tenant_id, projeto_id, remessa_id, sondagem_id, codigo, situacao, por_qr, observacao, foto_key, motivo_correcao, registrado_por)
  select r.tenant_id, r.projeto_id, r.id, s.id, s.codigo, p_situacao, case when v_chegou then coalesce(p_por_qr, false) end, nullif(btrim(p_observacao), ''), v_foto, v_motivo, auth.uid()
    from public.sondagem s where s.id = p_sondagem
  returning id into v_id;
  return v_id;
end $$;
revoke all on function public.testemunho_receber(uuid, uuid, text, boolean, text, text, text) from public, anon;
grant execute on function public.testemunho_receber(uuid, uuid, text, boolean, text, text, text) to authenticated;

-- O gestor viu o aviso de peça danificada ou que não chegou. Repetir não muda nada.
create function public.testemunho_recebimento_ciente(p_recebimento uuid) returns void
    language plpgsql security definer
    set search_path to ''
    as $$
declare
  t public.testemunho_recebimento;
begin
  select * into t from public.testemunho_recebimento where id = p_recebimento;
  if not found or t.tenant_id is distinct from (select public.current_tenant_id()) or t.projeto_id not in (select public.user_project_ids()) then
    raise exception 'Registro não encontrado.' using errcode = 'P0002';
  end if;
  if not coalesce(public.pode_cancelar_remessa(t.projeto_id), false) then
    raise exception 'Só o gestor ou o administrador dá ciência deste aviso.' using errcode = '42501';
  end if;
  update public.testemunho_recebimento set visto_em = now(), visto_por = auth.uid() where id = t.id and visto_em is null;
end $$;
revoke all on function public.testemunho_recebimento_ciente(uuid) from public, anon;
grant execute on function public.testemunho_recebimento_ciente(uuid) to authenticated;

-- ---------------------------------------------------------------------------
-- 5. Retirar e cancelar depois que o laboratório começou
-- ---------------------------------------------------------------------------

create or replace function public.testemunho_remessa_retirar(p_remessa uuid, p_sondagem uuid, p_motivo text) returns void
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
  if exists (select 1 from public.vw_testemunho_recebimento_atual a where a.remessa_id = r.id and a.situacao <> 'nao_chegou')
     and not exists (select 1 from public.vw_testemunho_recebimento_atual a where a.remessa_id = r.id and a.sondagem_id = p_sondagem and a.situacao = 'nao_chegou') then
    raise exception 'O laboratório já começou a receber este envio: só sai a peça que não chegou.' using errcode = '23514';
  end if;
  insert into public.testemunho_remessa_retirada (tenant_id, projeto_id, remessa_id, sondagem_id, codigo, sufixos, caixa, motivo, retirado_por)
  select r.tenant_id, r.projeto_id, r.id, i.sondagem_id, s.codigo, array_agg(i.sufixo order by i.sufixo), min(i.caixa), btrim(p_motivo), auth.uid()
    from public.testemunho_remessa_item i join public.sondagem s on s.id = i.sondagem_id
   where i.remessa_id = r.id and i.sondagem_id = p_sondagem group by i.sondagem_id, s.codigo;
  delete from public.testemunho_remessa_item where remessa_id = r.id and sondagem_id = p_sondagem;
end $$;

create or replace function public.testemunho_remessa_cancelar(p_remessa uuid, p_motivo text) returns void
    language plpgsql security definer
    set search_path to ''
    as $$
declare
  r public.testemunho_remessa := public.fn_testemunho_remessa_abre(p_remessa, p_motivo);
begin
  if exists (select 1 from public.vw_testemunho_recebimento_atual a where a.remessa_id = r.id and a.situacao <> 'nao_chegou') then
    raise exception 'O laboratório já começou a receber este envio: ele não pode mais ser cancelado.' using errcode = '23514';
  end if;
  insert into public.testemunho_remessa_retirada (tenant_id, projeto_id, remessa_id, sondagem_id, codigo, sufixos, caixa, motivo, por_cancelamento, retirado_por)
  select r.tenant_id, r.projeto_id, r.id, i.sondagem_id, s.codigo, array_agg(i.sufixo order by i.sufixo), min(i.caixa), btrim(p_motivo), true, auth.uid()
    from public.testemunho_remessa_item i join public.sondagem s on s.id = i.sondagem_id
   where i.remessa_id = r.id group by i.sondagem_id, s.codigo;
  delete from public.testemunho_remessa_item where remessa_id = r.id;
  update public.testemunho_remessa set cancelada_em = now(), cancelada_por = auth.uid(), cancelamento_motivo = btrim(p_motivo) where id = r.id;
end $$;
