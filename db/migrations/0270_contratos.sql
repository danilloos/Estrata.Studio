-- 0270: contratos, serviços contratados, histórico de preço e vínculo pessoa-empresa.
--
-- O que muda:
--   1. `usuario_empresa`: liga uma pessoa a uma empreiteira ou a uma usina (exatamente uma por linha). A pessoa lê as próprias linhas;
--      o administrador do cliente lê e grava as do cliente.
--   2. `contrato`: pertence a uma concessão (`projeto_id`), com número único na concessão, vigência e exatamente uma empresa
--      (empreiteira ou usina). Aditivo de prazo muda `vig_fim`. Encerrar grava `encerrado_em` e o motivo.
--   3. `contrato_servico`: serviço do contrato (código, descrição, unidade, quantidade). O mesmo código pode repetir com aditivo
--      (aditivo de quantidade é linha nova). Não se apaga quando tem preço; sai por aditivo ou pelo encerramento do contrato.
--   4. `contrato_servico_preco`: histórico de preço por data-base. Só entra linha nova: ninguém altera nem apaga pela API.
--   5. `projetos_ve_preco()` e `contratos_da_empresa()`: quem lê e quem grava. Lê a pessoa administradora do cliente, a gestora
--      de alguma obra da concessão e a pessoa da empresa dona do contrato. Grava só a administradora do cliente e a gestora;
--      a empresa nunca grava.
--   6. `contrato_vigente(uuid)`: o contrato vale até o fim do dia do `vig_fim` em America/Bahia. A versão com o instante existe para
--      o teste poder fixar a hora.
--   7. `contrato_servico_vigente` (visão): uma linha por serviço com o preço da maior data-base.
--   8. `contrato_importar_servicos`: cria serviço novo e acrescenta preço numa data-base, tudo ou nada.
--   9. Auditoria com a concessão preenchida (`auditoria.project_id`) em contrato, serviço e preço, pela `fn_auditoria_pavimento` da 0268.
--
-- Unidades aceitas em todo lugar: m, m2, m3, t, tkm, vb. Preço: numeric(14,4) maior que zero. Quantidade: numeric(14,3) maior que zero.
--
-- O serviço e o preço repetem `tenant_id` e `projeto_id` do contrato (a política de leitura não precisa de junção). Chaves estrangeiras
-- compostas mantêm os três iguais. A chave do preço para o serviço não tem ação de cascata: apagar serviço com preço dá 23503.
--
-- Desfazer: apagar a função `contrato_importar_servicos`, a visão `contrato_servico_vigente`, as funções `contrato_vigente` (duas),
-- `contratos_da_empresa`, `projetos_ve_preco`, `fn_contrato_imutavel`, `fn_contrato_preco_imutavel`, `fn_contrato_servico_chave_imutavel`, `fn_contrato_mesmo_cliente` e
-- `usinas_da_pessoa`, a política `usina_select_empresa` em `usina`, e as quatro tabelas, nesta ordem: preço, serviço, contrato, usuario_empresa.
--
-- Além do acima: a pessoa ligada a uma usina lê a linha da própria usina (política `usina_select_empresa`, aditiva); o vínculo
-- pessoa-empresa é único e auditado; código, unidade e aditivo do serviço não mudam depois que ele tem preço; a importação recusa preço
-- com mais de 4 casas e quantidade com mais de 3, em vez de arredondar.

-- ---------------------------------------------------------------------------
-- 1. Vínculo pessoa-empresa
-- ---------------------------------------------------------------------------
create table public.usuario_empresa (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenant(id) on delete cascade,
  user_id uuid not null references public.app_user(id) on delete cascade,
  empreiteira_id uuid references public.empreiteira(id) on delete cascade,
  usina_id uuid references public.usina(id) on delete cascade,
  constraint usuario_empresa_uma_empresa_check check (num_nonnulls(empreiteira_id, usina_id) = 1),
  constraint usuario_empresa_uk unique nulls not distinct (user_id, empreiteira_id, usina_id)
);
create index ix_usuario_empresa_tenant on public.usuario_empresa (tenant_id);
create index ix_usuario_empresa_user on public.usuario_empresa (user_id);
create index ix_usuario_empresa_empreiteira on public.usuario_empresa (empreiteira_id);
create index ix_usuario_empresa_usina on public.usuario_empresa (usina_id);
comment on table public.usuario_empresa is
  'Liga uma pessoa a uma empreiteira ou a uma usina (exatamente uma). Quem tem vínculo lê os contratos da empresa, com preço, e não grava. Só o administrador do cliente grava. 0270.';

-- ---------------------------------------------------------------------------
-- 2. Contrato
-- ---------------------------------------------------------------------------
create table public.contrato (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenant(id) on delete cascade,
  projeto_id uuid not null references public.projeto(id) on delete cascade,
  numero text not null,
  objeto text,
  empreiteira_id uuid references public.empreiteira(id),
  usina_id uuid references public.usina(id),
  vig_ini date not null,
  vig_fim date not null,
  data_base date,
  encerrado_em timestamptz,
  encerrado_motivo text,
  criado_por uuid default auth.uid() references public.app_user(id) on delete set null,
  criado_em timestamptz not null default now(),
  constraint contrato_numero_check check (btrim(numero) <> '' and char_length(numero) <= 60),
  constraint contrato_objeto_check check (objeto is null or (btrim(objeto) <> '' and char_length(objeto) <= 500)),
  constraint contrato_uma_empresa_check check (num_nonnulls(empreiteira_id, usina_id) = 1),
  constraint contrato_vigencia_check check (vig_fim >= vig_ini),
  constraint contrato_encerramento_check check (
    (encerrado_em is null and encerrado_motivo is null)
    or (encerrado_em is not null and encerrado_motivo is not null and btrim(encerrado_motivo) <> '' and char_length(encerrado_motivo) <= 500)),
  constraint contrato_numero_uk unique (projeto_id, numero),
  constraint contrato_chave_uk unique (id, tenant_id, projeto_id)
);
create index ix_contrato_tenant on public.contrato (tenant_id);
create index ix_contrato_empreiteira on public.contrato (empreiteira_id);
create index ix_contrato_usina on public.contrato (usina_id);
create index ix_contrato_criado_por on public.contrato (criado_por);
comment on table public.contrato is
  'Contrato de uma concessão com uma empreiteira ou usina. Número único na concessão; vale até o fim do dia do vig_fim em America/Bahia. Aditivo de prazo muda vig_fim. 0270.';

-- ---------------------------------------------------------------------------
-- 3. Serviço do contrato
-- ---------------------------------------------------------------------------
create table public.contrato_servico (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenant(id) on delete cascade,
  projeto_id uuid not null references public.projeto(id) on delete cascade,
  contrato_id uuid not null,
  codigo text not null,
  descricao text not null,
  unidade text not null,
  quantidade numeric(14,3) not null,
  aditivo text,
  criado_por uuid default auth.uid() references public.app_user(id) on delete set null,
  criado_em timestamptz not null default now(),
  constraint contrato_servico_contrato_fk foreign key (contrato_id, tenant_id, projeto_id)
    references public.contrato (id, tenant_id, projeto_id),
  constraint contrato_servico_codigo_check check (btrim(codigo) <> '' and char_length(codigo) <= 60),
  constraint contrato_servico_descricao_check check (btrim(descricao) <> '' and char_length(descricao) <= 500),
  constraint contrato_servico_unidade_check check (unidade in ('m', 'm2', 'm3', 't', 'tkm', 'vb')),
  constraint contrato_servico_quantidade_check check (quantidade > 0),
  constraint contrato_servico_aditivo_check check (aditivo is null or (btrim(aditivo) <> '' and char_length(aditivo) <= 60)),
  constraint contrato_servico_codigo_uk unique nulls not distinct (contrato_id, codigo, aditivo),
  constraint contrato_servico_chave_uk unique (id, contrato_id, tenant_id, projeto_id)
);
create index ix_contrato_servico_tenant on public.contrato_servico (tenant_id);
create index ix_contrato_servico_projeto on public.contrato_servico (projeto_id);
create index ix_contrato_servico_contrato on public.contrato_servico (contrato_id, tenant_id, projeto_id);
create index ix_contrato_servico_criado_por on public.contrato_servico (criado_por);
comment on table public.contrato_servico is
  'Serviço contratado. O mesmo código repete com aditivo (aditivo de quantidade é linha nova). Não se apaga quando tem preço. 0270.';
comment on column public.contrato_servico.unidade is
  'm, m2, m3, t, tkm ou vb: a mesma lista da futura composição de custo.';

-- ---------------------------------------------------------------------------
-- 4. Histórico de preço
-- ---------------------------------------------------------------------------
create table public.contrato_servico_preco (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenant(id) on delete cascade,
  projeto_id uuid not null references public.projeto(id) on delete cascade,
  contrato_id uuid not null,
  servico_id uuid not null,
  data_base date not null,
  preco numeric(14,4) not null,
  criado_por uuid default auth.uid() references public.app_user(id) on delete set null,
  criado_em timestamptz not null default now(),
  constraint contrato_servico_preco_servico_fk foreign key (servico_id, contrato_id, tenant_id, projeto_id)
    references public.contrato_servico (id, contrato_id, tenant_id, projeto_id),
  constraint contrato_servico_preco_preco_check check (preco > 0),
  constraint contrato_servico_preco_base_uk unique (servico_id, data_base)
);
create index ix_contrato_servico_preco_tenant on public.contrato_servico_preco (tenant_id);
create index ix_contrato_servico_preco_projeto on public.contrato_servico_preco (projeto_id);
create index ix_contrato_servico_preco_contrato on public.contrato_servico_preco (contrato_id);
create index ix_contrato_servico_preco_criado_por on public.contrato_servico_preco (criado_por);
comment on table public.contrato_servico_preco is
  'Histórico de preço do serviço por data-base. Só entra linha nova: ninguém altera nem apaga pela API. 0270.';

-- ---------------------------------------------------------------------------
-- 5. Quem lê e quem grava
-- ---------------------------------------------------------------------------
-- Concessões em que a pessoa é administradora do cliente ou gestora de alguma obra (mesmos papéis de `gestor_obra_ids`).
create function public.projetos_ve_preco() returns setof uuid
    language sql stable security definer
    set search_path to 'public'
    as $$
  select p.id
    from public.projeto p
   where p.tenant_id = (select public.current_tenant_id())
     and ((select public.is_tenant_admin())
          or exists (select 1 from public.projeto_membership pm
                      where pm.projeto_id = p.id and pm.user_id = (select auth.uid()) and pm.role in ('gestor', 'admin', 'owner')))
$$;
revoke all on function public.projetos_ve_preco() from public, anon;
grant execute on function public.projetos_ve_preco() to authenticated, service_role;

-- Contratos das empresas ligadas à pessoa em `usuario_empresa`. Definer: a política de `contrato` chama esta função.
create function public.contratos_da_empresa() returns setof uuid
    language sql stable security definer
    set search_path to 'public'
    as $$
  select c.id
    from public.contrato c
    join public.usuario_empresa ue on ue.tenant_id = c.tenant_id and ue.user_id = (select auth.uid())
                                  and (ue.empreiteira_id = c.empreiteira_id or ue.usina_id = c.usina_id)
   where c.tenant_id = (select public.current_tenant_id())
$$;
revoke all on function public.contratos_da_empresa() from public, anon;
grant execute on function public.contratos_da_empresa() to authenticated, service_role;

-- Usinas às quais a pessoa está ligada em `usuario_empresa`. Definer: a política de `usina` chama esta função.
create function public.usinas_da_pessoa() returns setof uuid
    language sql stable security definer
    set search_path to 'public'
    as $$
  select ue.usina_id
    from public.usuario_empresa ue
   where ue.user_id = (select auth.uid()) and ue.usina_id is not null
     and ue.tenant_id = (select public.current_tenant_id())
$$;
revoke all on function public.usinas_da_pessoa() from public, anon;
grant execute on function public.usinas_da_pessoa() to authenticated, service_role;

-- A pessoa ligada a uma usina lê a linha dela (o nome no contrato). Política aditiva: não tira nem dá leitura de outras usinas.
create policy usina_select_empresa on public.usina for select to authenticated
  using (tenant_id = (select public.current_tenant_id()) and excluido_em is null and id in (select public.usinas_da_pessoa()));

alter table public.usuario_empresa enable row level security;
alter table public.contrato enable row level security;
alter table public.contrato_servico enable row level security;
alter table public.contrato_servico_preco enable row level security;

revoke all on table public.usuario_empresa, public.contrato, public.contrato_servico, public.contrato_servico_preco from public, anon, authenticated;
grant select, insert, update, delete on table public.usuario_empresa, public.contrato, public.contrato_servico to authenticated;
grant select, insert on table public.contrato_servico_preco to authenticated;
grant all on table public.usuario_empresa, public.contrato, public.contrato_servico, public.contrato_servico_preco to service_role;

-- Vínculo: a pessoa lê as próprias linhas; o administrador do cliente lê e grava as do cliente.
create policy usuario_empresa_select on public.usuario_empresa for select to authenticated
  using (tenant_id = (select public.current_tenant_id())
    and (user_id = (select auth.uid()) or (select public.is_tenant_admin())));
create policy usuario_empresa_insert on public.usuario_empresa for insert to authenticated
  with check (tenant_id = (select public.current_tenant_id()) and (select public.is_tenant_admin()));
create policy usuario_empresa_update on public.usuario_empresa for update to authenticated
  using (tenant_id = (select public.current_tenant_id()) and (select public.is_tenant_admin()))
  with check (tenant_id = (select public.current_tenant_id()) and (select public.is_tenant_admin()));
create policy usuario_empresa_delete on public.usuario_empresa for delete to authenticated
  using (tenant_id = (select public.current_tenant_id()) and (select public.is_tenant_admin()));

-- Contrato, serviço e preço: lê quem vê o preço na concessão ou a empresa dona do contrato; grava só quem vê o preço na concessão.
create policy contrato_select on public.contrato for select to authenticated
  using (tenant_id = (select public.current_tenant_id())
    and (projeto_id in (select public.projetos_ve_preco()) or id in (select public.contratos_da_empresa())));
create policy contrato_insert on public.contrato for insert to authenticated
  with check (tenant_id = (select public.current_tenant_id()) and projeto_id in (select public.projetos_ve_preco())
    and criado_por = (select auth.uid()));
create policy contrato_update on public.contrato for update to authenticated
  using (tenant_id = (select public.current_tenant_id()) and projeto_id in (select public.projetos_ve_preco()))
  with check (tenant_id = (select public.current_tenant_id()) and projeto_id in (select public.projetos_ve_preco()));
create policy contrato_delete on public.contrato for delete to authenticated
  using (tenant_id = (select public.current_tenant_id()) and projeto_id in (select public.projetos_ve_preco()));

create policy contrato_servico_select on public.contrato_servico for select to authenticated
  using (tenant_id = (select public.current_tenant_id())
    and (projeto_id in (select public.projetos_ve_preco()) or contrato_id in (select public.contratos_da_empresa())));
create policy contrato_servico_insert on public.contrato_servico for insert to authenticated
  with check (tenant_id = (select public.current_tenant_id()) and projeto_id in (select public.projetos_ve_preco())
    and criado_por = (select auth.uid()));
create policy contrato_servico_update on public.contrato_servico for update to authenticated
  using (tenant_id = (select public.current_tenant_id()) and projeto_id in (select public.projetos_ve_preco()))
  with check (tenant_id = (select public.current_tenant_id()) and projeto_id in (select public.projetos_ve_preco()));
create policy contrato_servico_delete on public.contrato_servico for delete to authenticated
  using (tenant_id = (select public.current_tenant_id()) and projeto_id in (select public.projetos_ve_preco()));

create policy contrato_servico_preco_select on public.contrato_servico_preco for select to authenticated
  using (tenant_id = (select public.current_tenant_id())
    and (projeto_id in (select public.projetos_ve_preco()) or contrato_id in (select public.contratos_da_empresa())));
create policy contrato_servico_preco_insert on public.contrato_servico_preco for insert to authenticated
  with check (tenant_id = (select public.current_tenant_id()) and projeto_id in (select public.projetos_ve_preco())
    and criado_por = (select auth.uid()));

-- Travas de toda tabela nova: laboratório não lê (não é quem vê preço, mas a trava é regra do banco); leitor não escreve.
create policy laboratorio_sem_leitura on public.usuario_empresa as restrictive for select to authenticated
  using (not (select public.eh_so_laboratorio()));
create policy leitor_sem_escrita_ins on public.usuario_empresa as restrictive for insert to authenticated
  with check ((select public.is_tenant_admin()));
create policy leitor_sem_escrita_upd on public.usuario_empresa as restrictive for update to authenticated
  using ((select public.is_tenant_admin())) with check ((select public.is_tenant_admin()));
create policy leitor_sem_escrita_del on public.usuario_empresa as restrictive for delete to authenticated
  using ((select public.is_tenant_admin()));

create policy laboratorio_sem_leitura on public.contrato as restrictive for select to authenticated
  using (not (select public.eh_so_laboratorio()));
create policy leitor_sem_escrita_ins on public.contrato as restrictive for insert to authenticated
  with check (projeto_id in (select public.pode_escrever_projeto_ids()));
create policy leitor_sem_escrita_upd on public.contrato as restrictive for update to authenticated
  using (projeto_id in (select public.pode_escrever_projeto_ids())) with check (projeto_id in (select public.pode_escrever_projeto_ids()));
create policy leitor_sem_escrita_del on public.contrato as restrictive for delete to authenticated
  using (projeto_id in (select public.pode_escrever_projeto_ids()));

create policy laboratorio_sem_leitura on public.contrato_servico as restrictive for select to authenticated
  using (not (select public.eh_so_laboratorio()));
create policy leitor_sem_escrita_ins on public.contrato_servico as restrictive for insert to authenticated
  with check (projeto_id in (select public.pode_escrever_projeto_ids()));
create policy leitor_sem_escrita_upd on public.contrato_servico as restrictive for update to authenticated
  using (projeto_id in (select public.pode_escrever_projeto_ids())) with check (projeto_id in (select public.pode_escrever_projeto_ids()));
create policy leitor_sem_escrita_del on public.contrato_servico as restrictive for delete to authenticated
  using (projeto_id in (select public.pode_escrever_projeto_ids()));

-- O preço só se insere: as políticas de alteração e de exclusão recusam todos.
create policy laboratorio_sem_leitura on public.contrato_servico_preco as restrictive for select to authenticated
  using (not (select public.eh_so_laboratorio()));
create policy leitor_sem_escrita_ins on public.contrato_servico_preco as restrictive for insert to authenticated
  with check (projeto_id in (select public.pode_escrever_projeto_ids()));
create policy leitor_sem_escrita_upd on public.contrato_servico_preco as restrictive for update to authenticated
  using (false) with check (false);
create policy leitor_sem_escrita_del on public.contrato_servico_preco as restrictive for delete to authenticated
  using (false);

-- ---------------------------------------------------------------------------
-- 6. Gatilhos
-- ---------------------------------------------------------------------------
-- Contrato e serviço não trocam de cliente, de concessão, de autor nem de data de criação por quem é `authenticated`. Invoker de
-- propósito: `fn_chamador_privilegiado` precisa ver quem chama (a chave estrangeira `criado_por ... set null` roda como dono).
create function public.fn_contrato_imutavel() returns trigger
    language plpgsql
    set search_path to ''
    as $$
begin
  if (new.tenant_id is distinct from old.tenant_id or new.projeto_id is distinct from old.projeto_id
      or new.criado_por is distinct from old.criado_por or new.criado_em is distinct from old.criado_em)
     and not public.fn_chamador_privilegiado(tg_relid) then
    raise exception 'O registro não muda de cliente, de concessão, de autor nem de data de criação.' using errcode = '42501';
  end if;
  return new;
end $$;
revoke all on function public.fn_contrato_imutavel() from public, anon, authenticated;
create trigger trg_contrato_imutavel before update on public.contrato
  for each row execute function public.fn_contrato_imutavel();
create trigger trg_contrato_servico_imutavel before update on public.contrato_servico
  for each row execute function public.fn_contrato_imutavel();

-- Depois que o serviço tem preço, código, unidade e aditivo não mudam (a descrição e a quantidade seguem editáveis). Quem precisa de
-- outro código ou unidade cria o serviço de novo, por aditivo. O chamador privilegiado passa (migração, cascata).
-- Invoker de propósito, como `fn_contrato_imutavel`: `fn_chamador_privilegiado` precisa ver quem chama. Quem altera o serviço já lê os preços dele.
create function public.fn_contrato_servico_chave_imutavel() returns trigger
    language plpgsql
    set search_path to ''
    as $$
begin
  if (new.codigo is distinct from old.codigo or new.unidade is distinct from old.unidade or new.aditivo is distinct from old.aditivo)
     and exists (select 1 from public.contrato_servico_preco p where p.servico_id = old.id)
     and not public.fn_chamador_privilegiado(tg_relid) then
    raise exception 'Código, unidade e aditivo do serviço não mudam depois que ele tem preço.' using errcode = '23514';
  end if;
  return new;
end $$;
revoke all on function public.fn_contrato_servico_chave_imutavel() from public, anon, authenticated;
create trigger trg_contrato_servico_chave_imutavel before update on public.contrato_servico
  for each row execute function public.fn_contrato_servico_chave_imutavel();

-- A empresa (empreiteira ou usina) e a pessoa do vínculo são do mesmo cliente da linha. As chaves estrangeiras simples não olham o
-- cliente e rodam sem RLS, então a checagem é aqui. Definer: lê as tabelas sem depender do acesso de quem grava.
create function public.fn_contrato_mesmo_cliente() returns trigger
    language plpgsql security definer
    set search_path to 'public'
    as $$
declare
  v_user uuid := (to_jsonb(new) ->> 'user_id')::uuid;
begin
  if (new.empreiteira_id is not null and not exists (select 1 from public.empreiteira e where e.id = new.empreiteira_id and e.tenant_id = new.tenant_id))
     or (new.usina_id is not null and not exists (select 1 from public.usina u where u.id = new.usina_id and u.tenant_id = new.tenant_id))
     or (v_user is not null and not exists (select 1 from public.app_user a where a.id = v_user and a.tenant_id = new.tenant_id)) then
    raise exception 'A empresa e a pessoa precisam ser do mesmo cliente do registro.' using errcode = '23503';
  end if;
  return new;
end $$;
revoke all on function public.fn_contrato_mesmo_cliente() from public, anon, authenticated;
create trigger trg_contrato_mesmo_cliente before insert or update on public.contrato
  for each row execute function public.fn_contrato_mesmo_cliente();
create trigger trg_usuario_empresa_mesmo_cliente before insert or update on public.usuario_empresa
  for each row execute function public.fn_contrato_mesmo_cliente();

-- O preço é histórico: alterar ou apagar dá 42501. A cascata de quem apaga a concessão ou o cliente roda como dono da tabela e passa.
create function public.fn_contrato_preco_imutavel() returns trigger
    language plpgsql
    set search_path to ''
    as $$
begin
  if not public.fn_chamador_privilegiado(tg_relid) then
    raise exception 'O preço de um serviço não se altera nem se apaga; acrescente um preço com nova data-base.' using errcode = '42501';
  end if;
  return coalesce(new, old);
end $$;
revoke all on function public.fn_contrato_preco_imutavel() from public, anon, authenticated;
create trigger trg_contrato_servico_preco_imutavel before update or delete on public.contrato_servico_preco
  for each row execute function public.fn_contrato_preco_imutavel();

-- Auditoria: a `fn_auditoria_pavimento` (0268) lê a concessão de `projeto_id` e guarda o valor anterior.
-- O vínculo dá acesso a preço: quem ligou quem fica na trilha. A função comum (`fn_auditoria`) serve: a tabela não tem concessão.
create trigger trg_audit_usuario_empresa after insert or delete or update on public.usuario_empresa
  for each row execute function public.fn_auditoria();
create trigger trg_audit_contrato after insert or delete or update on public.contrato
  for each row execute function public.fn_auditoria_pavimento();
create trigger trg_audit_contrato_servico after insert or delete or update on public.contrato_servico
  for each row execute function public.fn_auditoria_pavimento();
create trigger trg_audit_contrato_servico_preco after insert or delete or update on public.contrato_servico_preco
  for each row execute function public.fn_auditoria_pavimento();

-- ---------------------------------------------------------------------------
-- 7. Vigência e preço vigente
-- ---------------------------------------------------------------------------
-- Vale quem não foi encerrado e está, no dia de America/Bahia do instante dado, entre `vig_ini` e `vig_fim` (fim do dia incluído).
-- Quem não enxerga o contrato recebe falso.
create function public.contrato_vigente(p_contrato uuid, p_agora timestamptz) returns boolean
    language sql stable
    set search_path to ''
    as $$
  select coalesce((select (c.encerrado_em is null or c.encerrado_em > p_agora)
                          and (p_agora at time zone 'America/Bahia')::date between c.vig_ini and c.vig_fim
                     from public.contrato c where c.id = p_contrato), false)
$$;
create function public.contrato_vigente(p_contrato uuid) returns boolean
    language sql stable
    set search_path to ''
    as $$
  select public.contrato_vigente(p_contrato, now())
$$;
revoke all on function public.contrato_vigente(uuid, timestamptz), public.contrato_vigente(uuid) from public, anon;
grant execute on function public.contrato_vigente(uuid, timestamptz), public.contrato_vigente(uuid) to authenticated, service_role;

create view public.contrato_servico_vigente with (security_invoker = true) as
select s.id, s.tenant_id, s.projeto_id, s.contrato_id, s.codigo, s.descricao, s.unidade, s.quantidade, s.aditivo,
       p.preco, p.data_base
  from public.contrato_servico s
  left join lateral (select x.preco, x.data_base from public.contrato_servico_preco x
                      where x.servico_id = s.id order by x.data_base desc limit 1) p on true;
comment on view public.contrato_servico_vigente is
  'Um serviço por linha com o preço da maior data-base (nulos quando não tem preço). Respeita o acesso de quem consulta. 0270.';
revoke all on public.contrato_servico_vigente from public, anon, authenticated;
grant select on public.contrato_servico_vigente to authenticated;
grant all on public.contrato_servico_vigente to service_role;

-- ---------------------------------------------------------------------------
-- 8. Importar serviços
-- ---------------------------------------------------------------------------
-- p_linhas: lista de {codigo, descricao, unidade, quantidade, preco, aditivo}. Tudo ou nada. Serviço que não existe (código e aditivo)
-- é criado; o que existe só recebe o preço da data-base, sem mudar descrição, unidade nem quantidade. Invoker: a política de cada
-- tabela decide quem grava. Quem não enxerga o contrato recebe 42501, como quem enxerga e não grava.
create function public.contrato_importar_servicos(p_contrato uuid, p_data_base date, p_linhas jsonb) returns jsonb
    language plpgsql
    set search_path to ''
    as $$
declare
  v_tenant uuid;
  v_projeto uuid;
  l jsonb;
  v_cod text;
  v_adt text;
  v_un text;
  v_qtd numeric;
  v_preco numeric;
  v_serv uuid;
  v_un_atual text;
  v_criados int := 0;
  v_precos int := 0;
begin
  select c.tenant_id, c.projeto_id into v_tenant, v_projeto from public.contrato c where c.id = p_contrato;
  if not found then
    raise exception 'Contrato não encontrado ou sem permissão para gravar nele.' using errcode = '42501';
  end if;
  if p_data_base is null then
    raise exception 'Informe a data-base.' using errcode = '22023';
  end if;
  if p_linhas is null or jsonb_typeof(p_linhas) <> 'array' or jsonb_array_length(p_linhas) = 0 then
    raise exception 'A lista de serviços está vazia.' using errcode = '22023';
  end if;
  for l in select value from jsonb_array_elements(p_linhas) loop
    v_cod := btrim(l ->> 'codigo');
    v_adt := nullif(btrim(l ->> 'aditivo'), '');
    v_un := l ->> 'unidade';
    v_qtd := (l ->> 'quantidade')::numeric;
    v_preco := (l ->> 'preco')::numeric;
    if v_cod is null or v_cod = '' then
      raise exception 'Serviço sem código.' using errcode = '22023';
    end if;
    -- Casas a mais não se arredondam em silêncio: a coluna aceita 4 casas no preço e 3 na quantidade.
    if v_preco is not null and v_preco <> round(v_preco, 4) then
      raise exception 'Preço com casas demais para o serviço %: no máximo 4 casas decimais.', v_cod using errcode = '22023';
    end if;
    if v_qtd is not null and v_qtd <> round(v_qtd, 3) then
      raise exception 'Quantidade com casas demais para o serviço %: no máximo 3 casas decimais.', v_cod using errcode = '22023';
    end if;
    if v_un is null or v_un not in ('m', 'm2', 'm3', 't', 'tkm', 'vb') then
      raise exception 'Unidade inválida para o serviço %: use m, m2, m3, t, tkm ou vb.', v_cod using errcode = '22023';
    end if;
    if v_preco is null or v_preco <= 0 then
      raise exception 'Preço inválido para o serviço %: informe um valor maior que zero.', v_cod using errcode = '22023';
    end if;
    select s.id, s.unidade into v_serv, v_un_atual from public.contrato_servico s
     where s.contrato_id = p_contrato and s.codigo = v_cod and s.aditivo is not distinct from v_adt;
    if v_serv is null then
      if v_qtd is null or v_qtd <= 0 then
        raise exception 'Quantidade inválida para o serviço %: informe um valor maior que zero.', v_cod using errcode = '22023';
      end if;
      insert into public.contrato_servico (tenant_id, projeto_id, contrato_id, codigo, descricao, unidade, quantidade, aditivo)
      values (v_tenant, v_projeto, p_contrato, v_cod, btrim(l ->> 'descricao'), v_un, v_qtd, v_adt)
      returning id into v_serv;
      v_criados := v_criados + 1;
    elsif v_un_atual <> v_un then
      raise exception 'A unidade do serviço % (%) é diferente da cadastrada (%).', v_cod, v_un, v_un_atual using errcode = '22023';
    end if;
    if exists (select 1 from public.contrato_servico_preco x where x.servico_id = v_serv and x.data_base = p_data_base) then
      raise exception 'Já existe preço com esta data-base para o serviço %.', v_cod using errcode = '23505';
    end if;
    insert into public.contrato_servico_preco (tenant_id, projeto_id, contrato_id, servico_id, data_base, preco)
    values (v_tenant, v_projeto, p_contrato, v_serv, p_data_base, v_preco);
    v_precos := v_precos + 1;
  end loop;
  return jsonb_build_object('criados', v_criados, 'precos', v_precos);
end $$;
revoke all on function public.contrato_importar_servicos(uuid, date, jsonb) from public, anon;
grant execute on function public.contrato_importar_servicos(uuid, date, jsonb) to authenticated, service_role;
