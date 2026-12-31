-- 0259_ficha_assinatura: assinatura eletrônica do laudo de ensaio pelo laboratorista responsável, antes da validação.
--
-- Decisão do dono: só o laboratorista responsável assina, por um botão, com o nome, a função, a data e a hora do login; o administrador marca o
-- responsável no cadastro do laboratório (um ou mais); a ficha só se valida ou reprova assinada; corrigir a ficha anula a assinatura; obra sem
-- laboratório ligado, ou sem responsável marcado, não valida ficha até alguém cadastrar, e a tela diz o que falta e quem resolve; a ficha
-- decidida antes desta regra fica como está.
--
-- A ficha não guarda laboratório. O elo é a obra: vale o laboratório com ligação ativa em `obra_laboratorio`.
--
-- O que muda:
--   1. `laboratorio_responsavel`: quem assina por cada laboratório. Só as funções daqui leem e gravam (administrador do cliente). A marca não se
--      apaga quando a pessoa perde o papel; ela só deixa de valer, porque `fn_responsavel_vale` confere o vínculo a cada uso.
--   2. `ficha_assinatura`: uma linha por assinatura, com cópia do nome, da função e do laboratório daquele momento. Só acrescenta: anular
--      preenche `anulada_em`, e a linha fica.
--   3. `assinar_ficha(p_ficha, p_versao)`: quem chama não informa nome, função nem laboratório.
--   4. Gatilho `trg_ficha_assinatura` (antes): validar ou reprovar exige assinatura em vigor sobre o MESMO conteúdo. Trocar uma decisão pela outra
--      não pede assinatura nova. Devolver, repetir e descartar também não.
--   5. Gatilho `trg_ficha_assinatura_anula` (depois): mudou o conteúdo, ou a ficha voltou a ser preenchida, a assinatura cai.
--   6. `ficha_assinatura_situacao` e `assinatura_pendencias`: o que falta e quem resolve.
--
-- Conteúdo = todas as colunas da ficha menos as de andamento (`fn_ficha_conteudo`). Coluna nova entra sozinha na conta.
-- Ficha decidida antes desta migração não tem linha em `ficha_assinatura`: é assim que o laudo a reconhece.
--
-- SQLSTATE das recusas: P0002 não encontrado · 42501 sem papel · 23503 pessoa que não pode ser marcada · 23505 já assinada · 40001 a ficha mudou
-- depois de aberta · 23514 o resto. A frase do gatilho 4 começa com "Assinatura:", para a tela separar das outras recusas da ficha.
--
-- Desfazer: apagar os dois gatilhos, as funções e as duas tabelas. Nenhuma coluna existente muda.
-- Teste: C1606 em diante de db/tests/rls_isolation_test.sql.

set local lock_timeout = '5s';

-- ---------------------------------------------------------------------------
-- 1. Quem assina por cada laboratório
-- ---------------------------------------------------------------------------

create table public.laboratorio_responsavel (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenant(id) on delete cascade,
  laboratorio_id uuid not null references public.laboratorio(id) on delete cascade,
  user_id uuid not null references public.app_user(id) on delete cascade,
  funcao text not null default 'Laboratorista responsável',
  marcado_por uuid references public.app_user(id) on delete set null,
  marcado_em timestamptz not null default now(),
  constraint laboratorio_responsavel_unico unique (laboratorio_id, user_id),
  constraint laboratorio_responsavel_funcao_check check (char_length(btrim(funcao)) between 2 and 80)
);
create index ix_laboratorio_responsavel_user on public.laboratorio_responsavel (user_id);
create index ix_laboratorio_responsavel_tenant on public.laboratorio_responsavel (tenant_id);
comment on table public.laboratorio_responsavel is
  'Quem assina o laudo por cada laboratório. Só as funções da 0259 leem e gravam; a marca vale enquanto fn_responsavel_vale for verdadeira.';
create trigger trg_audit_laboratorio_responsavel after insert or delete or update on public.laboratorio_responsavel
  for each row execute function public.fn_auditoria();

alter table public.laboratorio_responsavel enable row level security;
revoke all on table public.laboratorio_responsavel from public, anon, authenticated;
grant all on table public.laboratorio_responsavel to service_role;
-- Travas do leitor (guarda C260): sem GRANT elas nunca são exercidas; ficam para que um GRANT futuro não abra escrita.
create policy leitor_sem_escrita_ins on public.laboratorio_responsavel as restrictive for insert to authenticated
  with check ((select public.pode_escrever_tenant()));
create policy leitor_sem_escrita_upd on public.laboratorio_responsavel as restrictive for update to authenticated
  using ((select public.pode_escrever_tenant())) with check ((select public.pode_escrever_tenant()));
create policy leitor_sem_escrita_del on public.laboratorio_responsavel as restrictive for delete to authenticated
  using ((select public.pode_escrever_tenant()));

-- Laboratórios que valem para a obra: ligação ativa e laboratório ativo.
create function public.fn_obra_laboratorios(p_obra uuid) returns table (id uuid, nome text)
    language sql stable security definer
    set search_path to ''
    as $$
  select distinct l.id, l.nome
    from public.obra_laboratorio ol
    join public.laboratorio l on l.id = ol.laboratorio_id and l.tenant_id = ol.tenant_id and l.ativo and l.excluido_em is null
   where ol.obra_id = p_obra and ol.ativa and ol.excluido_em is null
$$;

-- A pessoa pode assinar por este laboratório? Perfil Laboratório ligado a ele, ou Operador de concessão com obra ligada a ele. Administrador fica
-- de fora mesmo com outro papel. `p_projeto` nulo = em qualquer concessão do cliente.
create function public.fn_responsavel_vale(p_laboratorio uuid, p_user uuid, p_projeto uuid) returns boolean
    language sql stable security definer
    set search_path to ''
    as $$
  select exists (
    select 1
      from public.laboratorio l
      join public.app_user u on u.id = p_user and u.tenant_id = l.tenant_id and u.cancelada_em is null and not u.is_tenant_admin
      join public.projeto_membership m on m.user_id = u.id
      join public.projeto p on p.id = m.projeto_id and p.tenant_id = l.tenant_id
     where l.id = p_laboratorio
       and (p_projeto is null or p.id = p_projeto)
       and (
         (m.role::text = 'laboratorio' and m.laboratorio_id = l.id)
         or (m.role::text = 'operador' and exists (
              select 1 from public.obra_laboratorio ol
                join public.obra o on o.id = ol.obra_id and o.excluido_em is null
               where ol.laboratorio_id = l.id and ol.ativa and ol.excluido_em is null and o.projeto_id = p.id))
       )
  )
$$;
revoke all on function public.fn_obra_laboratorios(uuid), public.fn_responsavel_vale(uuid, uuid, uuid) from public, anon, authenticated;

create function public.marcar_responsavel_laboratorio(p_laboratorio uuid, p_usuario uuid, p_funcao text) returns uuid
    language plpgsql security definer
    set search_path to ''
    as $$
declare
  v_tenant uuid := (select public.current_tenant_id());
  v_id uuid;
begin
  if v_tenant is null or not coalesce(public.is_tenant_admin(), false) then
    raise exception 'Só o administrador marca o laboratorista responsável.' using errcode = '42501';
  end if;
  if not exists (select 1 from public.laboratorio l where l.id = p_laboratorio and l.tenant_id = v_tenant and l.excluido_em is null) then
    raise exception 'Laboratório não encontrado.' using errcode = 'P0002';
  end if;
  if not public.fn_responsavel_vale(p_laboratorio, p_usuario, null) then
    raise exception 'Escolha uma pessoa com o papel Laboratório ligada a este laboratório, ou um operador de obra ligada a ele.' using errcode = '23503';
  end if;
  insert into public.laboratorio_responsavel as r (tenant_id, laboratorio_id, user_id, funcao, marcado_por)
  values (v_tenant, p_laboratorio, p_usuario, coalesce(nullif(btrim(p_funcao), ''), 'Laboratorista responsável'), auth.uid())
  on conflict (laboratorio_id, user_id) do update set funcao = excluded.funcao, marcado_por = excluded.marcado_por, marcado_em = now()
  returning r.id into v_id;
  return v_id;
end $$;

create function public.desmarcar_responsavel_laboratorio(p_laboratorio uuid, p_usuario uuid) returns boolean
    language plpgsql security definer
    set search_path to ''
    as $$
begin
  if not coalesce(public.is_tenant_admin(), false) then
    raise exception 'Só o administrador desmarca o laboratorista responsável.' using errcode = '42501';
  end if;
  delete from public.laboratorio_responsavel
   where laboratorio_id = p_laboratorio and user_id = p_usuario and tenant_id = (select public.current_tenant_id());
  return found;
end $$;

-- Marcados e, só para o administrador, quem mais pode ser marcado. `vale` falso = marcado que perdeu o papel ou a ligação.
create function public.laboratorio_responsaveis(p_laboratorio uuid)
    returns table (user_id uuid, nome text, marcado boolean, funcao text, vale boolean)
    language sql stable security definer
    set search_path to ''
    as $$
  select u.id, coalesce(nullif(btrim(u.nome), ''), u.email), r.id is not null, r.funcao, v.vale
    from public.laboratorio l
    join public.app_user u on u.tenant_id = l.tenant_id
    left join public.laboratorio_responsavel r on r.laboratorio_id = l.id and r.user_id = u.id
    cross join lateral (select public.fn_responsavel_vale(l.id, u.id, null) as vale) v
   where l.id = p_laboratorio
     and l.tenant_id = (select public.current_tenant_id())
     and not (select public.eh_so_laboratorio())
     and (r.id is not null or (v.vale and (select public.is_tenant_admin())))
   order by r.id is null, 2
$$;
revoke all on function public.marcar_responsavel_laboratorio(uuid, uuid, text), public.desmarcar_responsavel_laboratorio(uuid, uuid),
  public.laboratorio_responsaveis(uuid) from public, anon;
grant execute on function public.marcar_responsavel_laboratorio(uuid, uuid, text), public.desmarcar_responsavel_laboratorio(uuid, uuid),
  public.laboratorio_responsaveis(uuid) to authenticated;

-- ---------------------------------------------------------------------------
-- 2. A assinatura
-- ---------------------------------------------------------------------------

-- Sem chave estrangeira para a ficha, o laboratório e a pessoa (molde da 0228): a trilha não se apaga nem trava a exclusão deles.
create table public.ficha_assinatura (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenant(id) on delete cascade,
  obra_id uuid not null references public.obra(id) on delete cascade,
  ficha_id uuid not null,
  ficha_codigo text not null,
  ficha_fe_code text not null,
  ficha_versao integer not null,
  laboratorio_id uuid not null,
  laboratorio_nome text not null,
  assinado_por uuid not null,
  assinado_nome text not null,
  funcao text not null,
  assinado_em timestamptz not null default clock_timestamp(),
  anulada_em timestamptz,
  anulada_por uuid
);
create unique index ficha_assinatura_em_vigor on public.ficha_assinatura (ficha_id) where anulada_em is null;
create index ix_ficha_assinatura_ficha on public.ficha_assinatura (ficha_id, assinado_em);
create index ix_ficha_assinatura_obra on public.ficha_assinatura (obra_id);
create index ix_ficha_assinatura_tenant on public.ficha_assinatura (tenant_id);
comment on table public.ficha_assinatura is
  'Assinatura eletrônica do laudo pelo laboratorista responsável. Só assinar_ficha acrescenta; mudar a ficha preenche anulada_em. 0259.';

alter table public.ficha_assinatura enable row level security;
revoke all on table public.ficha_assinatura from public, anon, authenticated;
grant select on table public.ficha_assinatura to authenticated;
grant all on table public.ficha_assinatura to service_role;

create policy ficha_assinatura_select on public.ficha_assinatura for select to authenticated
  using (tenant_id = (select public.current_tenant_id())
         and ((select public.is_tenant_admin()) or ficha_id in (select f.id from public.ficha_en_saio f)));
create policy so_quem_ve_fichas on public.ficha_assinatura as restrictive for select to authenticated
  using (public.pode_ver_fichas(obra_id));
create policy laboratorio_sem_leitura on public.ficha_assinatura as restrictive for select to authenticated
  using (not (select public.eh_so_laboratorio()) or ficha_id in (select f.id from public.ficha_en_saio f));
create policy leitor_sem_escrita_ins on public.ficha_assinatura as restrictive for insert to authenticated
  with check (obra_id in (select public.pode_escrever_obra_ids()));
create policy leitor_sem_escrita_upd on public.ficha_assinatura as restrictive for update to authenticated
  using (obra_id in (select public.pode_escrever_obra_ids())) with check (obra_id in (select public.pode_escrever_obra_ids()));
create policy leitor_sem_escrita_del on public.ficha_assinatura as restrictive for delete to authenticated
  using (obra_id in (select public.pode_escrever_obra_ids()));

-- O laboratório da obra pelo qual a pessoa da sessão assina; nulo = ela não assina nesta obra.
create function public.fn_laboratorio_que_assino(p_obra uuid) returns uuid
    language sql stable security definer
    set search_path to ''
    as $$
  select l.id
    from public.obra o
    cross join lateral public.fn_obra_laboratorios(o.id) l
    join public.laboratorio_responsavel r on r.laboratorio_id = l.id and r.user_id = auth.uid()
   where o.id = p_obra and o.tenant_id = (select public.current_tenant_id()) and public.fn_responsavel_vale(l.id, auth.uid(), o.projeto_id)
   order by l.nome, l.id
   limit 1
$$;
revoke all on function public.fn_laboratorio_que_assino(uuid) from public, anon, authenticated;

create function public.assinar_ficha(p_ficha uuid, p_versao integer) returns uuid
    language plpgsql security definer
    set search_path to ''
    as $$
declare
  v_uid uuid := auth.uid();
  f public.ficha_en_saio;
  v_lab uuid;
  v_id uuid;
begin
  -- A trava da linha põe em fila quem assina e quem grava a ficha ao mesmo tempo.
  select * into f from public.ficha_en_saio x
   where x.id = p_ficha and x.tenant_id = (select public.current_tenant_id()) and x.excluido_em is null
     for update;
  if v_uid is null or not found or not coalesce(public.pode_ver_fichas(f.obra_id), false) then
    raise exception 'Ficha não encontrada.' using errcode = 'P0002';
  end if;
  v_lab := public.fn_laboratorio_que_assino(f.obra_id);
  if v_lab is null then
    raise exception 'Só o laboratorista responsável assina o laudo.' using errcode = '42501';
  end if;
  if f.status is distinct from 'em_ensaio' then
    raise exception 'A ficha só se assina quando está Em ensaio.' using errcode = '23514';
  end if;
  if f.versao is distinct from p_versao then
    raise exception 'A ficha mudou depois que você a abriu.' using errcode = '40001';
  end if;
  if f.exige_amostra and f.amostra_campo_id is null then
    raise exception 'Ligue a ficha à amostra ensaiada antes de assinar.' using errcode = '23514';
  end if;
  insert into public.ficha_assinatura (tenant_id, obra_id, ficha_id, ficha_codigo, ficha_fe_code, ficha_versao,
                                       laboratorio_id, laboratorio_nome, assinado_por, assinado_nome, funcao)
  select f.tenant_id, f.obra_id, f.id, coalesce(f.codigo_exibicao, f.unique_id, f.id::text), f.fe_code, f.versao,
         l.id, l.nome, u.id, coalesce(nullif(btrim(u.nome), ''), u.email), r.funcao
    from public.laboratorio l
    join public.laboratorio_responsavel r on r.laboratorio_id = l.id and r.user_id = v_uid
    join public.app_user u on u.id = v_uid
   where l.id = v_lab
  returning id into v_id;
  return v_id;
exception when unique_violation then
  raise exception 'Esta ficha já está assinada.' using errcode = '23505';
end $$;
revoke all on function public.assinar_ficha(uuid, integer) from public, anon;
grant execute on function public.assinar_ficha(uuid, integer) to authenticated;

-- ---------------------------------------------------------------------------
-- 3. Validar exige assinatura; mudar a ficha derruba a assinatura
-- ---------------------------------------------------------------------------

create function public.fn_ficha_conteudo(p_ficha public.ficha_en_saio) returns jsonb
    language sql immutable
    set search_path to ''
    as $$
  select to_jsonb(p_ficha) - array['status', 'versao', 'parecer', 'motivo_reprovacao', 'validado_por', 'validado_em', 'atualizado_por', 'atualizado_em',
                                   'excluido_em', 'repete_nc_id', 'repete_ficha_id', 'nfe_id', 'ensaio_id', 'etapa_obra_id', 'comentario_etapa']
$$;
revoke all on function public.fn_ficha_conteudo(public.ficha_en_saio) from public, anon;
grant execute on function public.fn_ficha_conteudo(public.ficha_en_saio) to authenticated;

-- Roda com o papel de quem chama: a leitura da assinatura passa pela RLS, e quem não vê a assinatura não valida.
create function public.fn_ficha_exige_assinatura() returns trigger
    language plpgsql
    set search_path to ''
    as $$
begin
  if coalesce(new.status, '') not in ('validado', 'reprovado') or public.fn_chamador_privilegiado(tg_relid) then
    return new;
  end if;
  if new.obra_id not in (select public.pode_escrever_obra_ids()) then
    raise exception 'Seu papel não valida nem reprova a ficha.' using errcode = '42501';
  end if;
  if tg_op = 'UPDATE' then
    if old.status in ('validado', 'reprovado') then
      return new;
    end if;
    if exists (select 1 from public.ficha_assinatura a where a.ficha_id = new.id and a.anulada_em is null) then
      if public.fn_ficha_conteudo(new) = public.fn_ficha_conteudo(old) then
        return new;
      end if;
      raise exception 'Assinatura: a ficha mudou depois de assinada.' using errcode = '23514';
    end if;
  end if;
  raise exception 'Assinatura: a ficha precisa da assinatura do laboratorista responsável antes da decisão.' using errcode = '23514';
end $$;
revoke all on function public.fn_ficha_exige_assinatura() from public, anon, authenticated;
create trigger trg_ficha_assinatura before insert or update of status on public.ficha_en_saio
  for each row execute function public.fn_ficha_exige_assinatura();

-- Ficha já decidida: o recálculo do resultado, sem mudança nos dados digitados, não derruba a assinatura.
create function public.fn_ficha_assinatura_anula() returns trigger
    language plpgsql security definer
    set search_path to ''
    as $$
declare
  v_calculo text[] := case when old.status in ('validado', 'reprovado') then array['resultado_calc', 'inconsistencias', 'limites_aplicados'] else '{}'::text[] end;
begin
  if (new.status is distinct from old.status and new.status in ('rascunho', 'em_coleta', 'em_ensaio'))
     or (public.fn_ficha_conteudo(new) - v_calculo) is distinct from (public.fn_ficha_conteudo(old) - v_calculo) then
    update public.ficha_assinatura set anulada_em = clock_timestamp(), anulada_por = auth.uid() where ficha_id = new.id and anulada_em is null;
  end if;
  return null;
end $$;
revoke all on function public.fn_ficha_assinatura_anula() from public, anon, authenticated;
create trigger trg_ficha_assinatura_anula after update on public.ficha_en_saio
  for each row execute function public.fn_ficha_assinatura_anula();

-- ---------------------------------------------------------------------------
-- 4. O que falta e quem resolve
-- ---------------------------------------------------------------------------

-- Nulo = a pessoa não vê a ficha. `falta`: sem_laboratorio (resolve o gestor da obra ou o administrador) ou sem_responsavel (só o administrador).
create function public.ficha_assinatura_situacao(p_ficha uuid) returns jsonb
    language plpgsql stable security definer
    set search_path to ''
    as $$
declare
  v_tenant uuid := (select public.current_tenant_id());
  v_obra uuid;
  v_projeto uuid;
  v_labs jsonb;
  v_resp jsonb;
  v_falta text;
  v_resolvem jsonb;
begin
  select x.obra_id, o.projeto_id into v_obra, v_projeto
    from public.ficha_en_saio x join public.obra o on o.id = x.obra_id
   where x.id = p_ficha and x.tenant_id = v_tenant and x.excluido_em is null;
  if not found or not coalesce(public.pode_ver_fichas(v_obra), false) then
    return null;
  end if;
  select coalesce(jsonb_agg(jsonb_build_object('id', l.id, 'nome', l.nome) order by l.nome), '[]') into v_labs from public.fn_obra_laboratorios(v_obra) l;
  select coalesce(jsonb_agg(distinct coalesce(nullif(btrim(u.nome), ''), u.email)), '[]') into v_resp
    from public.fn_obra_laboratorios(v_obra) l
    join public.laboratorio_responsavel r on r.laboratorio_id = l.id
    join public.app_user u on u.id = r.user_id
   where public.fn_responsavel_vale(l.id, u.id, v_projeto);
  v_falta := case when v_labs = '[]' then 'sem_laboratorio' when v_resp = '[]' then 'sem_responsavel' end;
  if v_falta is not null then
    select coalesce(jsonb_agg(distinct coalesce(nullif(btrim(u.nome), ''), u.email)), '[]') into v_resolvem
      from public.app_user u
     where u.tenant_id = v_tenant and u.cancelada_em is null
       and (u.is_tenant_admin
            or (v_falta = 'sem_laboratorio' and exists (
                  select 1 from public.projeto_membership m
                   where m.user_id = u.id and m.projeto_id = v_projeto and m.role::text in ('gestor', 'admin', 'owner'))));
  end if;
  return jsonb_build_object(
    'assinatura', (select jsonb_build_object('nome', a.assinado_nome, 'funcao', a.funcao, 'laboratorio', a.laboratorio_nome, 'em', a.assinado_em)
                     from public.ficha_assinatura a where a.ficha_id = p_ficha and a.anulada_em is null),
    'anulada', exists (select 1 from public.ficha_assinatura a where a.ficha_id = p_ficha and a.anulada_em is not null),
    'pode_assinar', public.fn_laboratorio_que_assino(v_obra) is not null,
    'falta', v_falta, 'laboratorios', v_labs, 'responsaveis', v_resp, 'resolvem', coalesce(v_resolvem, '[]'));
end $$;

-- Painel do administrador: por concessão, quantas obras ativas não têm laboratório e quais laboratórios em uso não têm responsável.
create function public.assinatura_pendencias() returns table (projeto_id uuid, obras_sem_laboratorio integer, laboratorios_sem_responsavel jsonb)
    language sql stable security definer
    set search_path to ''
    as $$
  select p.id,
         (select count(*)::integer from public.obra o
           where o.projeto_id = p.id and o.excluido_em is null and o.status = 'ativo' and not exists (select 1 from public.fn_obra_laboratorios(o.id))),
         (select coalesce(jsonb_agg(jsonb_build_object('id', x.id, 'nome', x.nome) order by x.nome), '[]')
            from (select distinct l.id, l.nome
                    from public.obra o cross join lateral public.fn_obra_laboratorios(o.id) l
                   where o.projeto_id = p.id and o.excluido_em is null and o.status = 'ativo') x
           where not exists (select 1 from public.laboratorio_responsavel r where r.laboratorio_id = x.id and public.fn_responsavel_vale(x.id, r.user_id, p.id)))
    from public.projeto p
   where p.tenant_id = (select public.current_tenant_id()) and (select public.is_tenant_admin())
$$;
revoke all on function public.ficha_assinatura_situacao(uuid), public.assinatura_pendencias() from public, anon;
grant execute on function public.ficha_assinatura_situacao(uuid), public.assinatura_pendencias() to authenticated;
