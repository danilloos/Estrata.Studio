-- 0225 — testemunho: novo tipo de sondagem, código gerado pelo sistema, extração, tapamento e remessa ao laboratório.
--
-- Só o banco. Nenhuma tela usa isto ainda; a etiqueta com QR não entra (só o código estável e único).
--
-- Um cadastro de extração para os dois usos (pavimento existente e camada nova). O testemunho é uma `sondagem` de tipo
-- novo `testemunho` (não reaproveita `rotativa`); as camadas dele são as `sondagem_camada` (com os campos da 0224). O
-- resultado de ensaio NÃO é copiado: o vínculo continua em `ensaio` com ref_tipo = 'sondagem_camada'.
--
-- Código: UM contador por concessão (`projeto`), que não reutiliza número já gravado: CP-0001, CP-0002... (quatro dígitos;
-- acima de 9999 o número cresce sem zero à esquerda). O gatilho gera o código em todo INSERT de testemunho, ignora o que vier,
-- e recusa mudar o código depois. O contador é incrementado por `insert ... on conflict do update`, que trava a linha: duas
-- gravações ao mesmo tempo na mesma concessão nunca recebem o mesmo número; transação desfeita devolve o número. Se o número
-- sorteado já é o código ativo de outra sondagem da concessão (índice ux_sondagem_codigo_ativo), o gatilho avança até um número
-- livre e grava no contador o número que usou. Cada camada ganha uma letra
-- (CP-0001-A, -B...) gravada em `sondagem_camada.sufixo`, na ordem em que as camadas são inseridas; depois de gravada, a letra
-- não muda (gatilho). Limite conhecido: a letra de uma camada apagada pode ser dada de novo a uma camada nova (usa-se o maior
-- sufixo que sobrou); depois de a peça sair em remessa, a camada fica presa pela chave estrangeira e a letra não é reaproveitada.
--
-- Foto na pista: marcar `extraido_em` exige ao menos um anexo `foto_pista_testemunho` na sondagem. Rascunho sem foto pode
-- existir. Apagar a última foto de um testemunho já extraído é recusado (apagar a sondagem inteira continua valendo).
--
-- Remessa ao laboratório: `testemunho_remessa` (nota: código, data, quem levou) e `testemunho_remessa_item` (peça = camada
-- do testemunho, caixa). Cada peça sai em UMA remessa, e só depois de extraída.
--
-- NÃO ENTRA nesta migration: o recebimento no laboratório. Ele exige um papel de laboratório que o repositório não tem
-- (o enum `user_role` não traz laboratório; `laboratorio` é cadastro, não papel de usuário). Campos previstos para quando o
-- papel existir: data e quem recebeu, conferência das peças, estado de entrada (íntegro, trincado ou desagregado), diâmetro
-- da broca e altura prévia.
--
-- Teste: casos C1287 em diante de db/tests/rls_isolation_test.sql.

-- ---------------------------------------------------------------------------
-- Listas: tipo de sondagem e tipo de anexo
-- ---------------------------------------------------------------------------

alter table public.sondagem drop constraint sondagem_tipo_check;
alter table public.sondagem add constraint sondagem_tipo_check check (tipo in ('spt', 'trado', 'poco_inspecao', 'pavimento', 'rotativa', 'mista', 'dcp', 'testemunho'));

alter table public.sondagem_anexo drop constraint sondagem_anexo_tipo_check;
alter table public.sondagem_anexo add constraint sondagem_anexo_tipo_check check (tipo in ('boletim_pdf', 'foto', 'planilha', 'croqui', 'outro', 'foto_pista_testemunho', 'foto_tapamento'));

-- ---------------------------------------------------------------------------
-- Contador por concessão: tabela fechada à API (RLS ligada, sem policy, sem privilégio), só o gatilho mexe
-- ---------------------------------------------------------------------------

create table public.testemunho_contador (
  projeto_id uuid primary key references public.projeto(id) on delete cascade,
  ultimo integer not null check (ultimo > 0)
);
alter table public.testemunho_contador enable row level security;
revoke all on table public.testemunho_contador from public, anon, authenticated;
comment on table public.testemunho_contador is 'Último número de testemunho (CP-0001...) por concessão; não reutiliza número já gravado. Só o gatilho fn_sondagem_testemunho_codigo grava. 0225.';

-- Tabela interna sem tenant_id: entra na lista de exceções da trava de leitor (a lista da 0192 mais ela).
create or replace function public.leitor_sem_escrita_excecoes() returns text[]
    language sql immutable
    as $$
  select array[
    'app_user', 'auditoria', 'ficha_en_saio_versao', 'conta_cancelada',
    'platform_admin', 'obra_nome_backup_t210', 'obra_nome_backup_t211', 'obra_nome_backup_t282',
    'spatial_ref_sys',
    'limite_tentativa', 'espera_login', 'espera_login_conta', 'espera_login_lugar', 'espera_login_balde',
    'limpeza_controle',
    'testemunho_contador'
  ]::text[]
$$;

-- Definer: o contador é fechado à API. Confere que a concessão é do cliente da linha (e, com sessão, do cliente da sessão)
-- ANTES de mexer no contador, para ninguém gastar nem travar o número de outra concessão.
create function public.fn_sondagem_testemunho_codigo() returns trigger
    language plpgsql security definer
    set search_path to ''
    as $$
declare
  v_n integer;
  v_sessao uuid;
  v_tentativas integer := 0;
begin
  if new.tipo is distinct from 'testemunho' then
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

create trigger trg_sondagem_testemunho_codigo before insert or update of tipo, codigo on public.sondagem
    for each row execute function public.fn_sondagem_testemunho_codigo();

-- Letra da peça: A, B, C... em ordem de inserção, por testemunho. Camada que já traz sufixo (regravada pela aplicação,
-- que preserva a letra) não é alterada.
create function public.fn_sondagem_camada_sufixo() returns trigger
    language plpgsql
    set search_path to ''
    as $$
declare
  v_tipo text;
  v_max text;
begin
  if new.sufixo is not null then
    return new;
  end if;
  select s.tipo into v_tipo from public.sondagem s where s.id = new.sondagem_id;
  if v_tipo is distinct from 'testemunho' then
    return new;
  end if;
  perform pg_advisory_xact_lock(hashtextextended('sufixo:' || new.sondagem_id::text, 0));
  select max(c.sufixo) into v_max from public.sondagem_camada c where c.sondagem_id = new.sondagem_id and c.sufixo is not null;
  if v_max is null then
    new.sufixo := 'A';
  elsif v_max = 'Z' then
    raise exception 'O testemunho já usa todas as letras de A a Z.' using errcode = '23514';
  else
    new.sufixo := chr(ascii(v_max) + 1);
  end if;
  return new;
end $$;

create trigger trg_sondagem_camada_sufixo before insert on public.sondagem_camada
    for each row execute function public.fn_sondagem_camada_sufixo();

-- A letra, uma vez gravada, não muda nem some: a remessa aponta para (sondagem_id, sufixo).
create function public.fn_sondagem_camada_sufixo_imutavel() returns trigger
    language plpgsql
    set search_path to ''
    as $$
begin
  if old.sufixo is not null and new.sufixo is distinct from old.sufixo then
    raise exception 'A letra da peça do testemunho não muda depois de gravada.' using errcode = '23514';
  end if;
  return new;
end $$;

create trigger trg_sondagem_camada_sufixo_imutavel before update of sufixo on public.sondagem_camada
    for each row execute function public.fn_sondagem_camada_sufixo_imutavel();

-- ---------------------------------------------------------------------------
-- Extração e tapamento (um registro por testemunho)
-- ---------------------------------------------------------------------------

create table public.testemunho_dado (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenant(id) on delete cascade,
  projeto_id uuid not null references public.projeto(id) on delete cascade,
  sondagem_id uuid not null,
  data_camada date,
  carga_nota_fiscal text,
  traco_dosagem text,
  extraido_em timestamptz,
  extraido_por uuid references public.app_user(id) on delete set null,
  tapado_em timestamptz,
  tapado_por uuid references public.app_user(id) on delete set null,
  tapamento_material text,
  criado_em timestamptz not null default now(),
  atualizado_em timestamptz not null default now(),
  constraint testemunho_dado_sondagem_uk unique (sondagem_id),
  constraint testemunho_dado_sondagem_fk foreign key (sondagem_id, projeto_id) references public.sondagem(id, projeto_id) on delete cascade,
  constraint testemunho_dado_tapado_apos_extraido check (tapado_em is null or (extraido_em is not null and tapado_em >= extraido_em)),
  constraint testemunho_dado_tapamento_completo check ((tapado_em is null) = (tapamento_material is null)),
  constraint testemunho_dado_tapamento_texto check (tapamento_material is null or btrim(tapamento_material) <> '')
);

comment on table public.testemunho_dado is 'Extração do testemunho: dados de produção opcionais (data da camada, carga/nota fiscal, traço), quando e quem extraiu, tapamento do furo. Extrair exige foto na pista. 0225.';

create function public.fn_testemunho_dado_valida() returns trigger
    language plpgsql security definer
    set search_path to ''
    as $$
declare
  v_tipo text;
begin
  select s.tipo into v_tipo from public.sondagem s where s.id = new.sondagem_id and s.tenant_id = new.tenant_id;
  if v_tipo is distinct from 'testemunho' then
    raise exception 'Os dados de extração só valem para sondagem do tipo testemunho.' using errcode = '23514';
  end if;
  if new.extraido_em is not null
     and (tg_op = 'INSERT' or old.extraido_em is distinct from new.extraido_em or old.sondagem_id is distinct from new.sondagem_id) then
    if not exists (select 1 from public.sondagem_anexo a where a.sondagem_id = new.sondagem_id and a.tipo = 'foto_pista_testemunho') then
      raise exception 'Para marcar como extraído, anexe a foto do testemunho na pista.' using errcode = '23514';
    end if;
  end if;
  return new;
end $$;

create trigger trg_testemunho_dado_valida before insert or update of extraido_em, sondagem_id on public.testemunho_dado
    for each row execute function public.fn_testemunho_dado_valida();

-- Não deixa o testemunho extraído ficar sem a foto da pista. `pg_trigger_depth() > 1` = apagamento em cascata da
-- sondagem inteira (a chave estrangeira dispara o apagamento): esse continua valendo.
create function public.fn_anexo_foto_pista_obrigatoria() returns trigger
    language plpgsql security definer
    set search_path to ''
    as $$
begin
  if old.tipo is distinct from 'foto_pista_testemunho' or pg_trigger_depth() > 1 then
    return coalesce(new, old);
  end if;
  if tg_op = 'UPDATE' and new.tipo = 'foto_pista_testemunho' and new.sondagem_id = old.sondagem_id then
    return new;
  end if;
  if exists (select 1 from public.testemunho_dado d where d.sondagem_id = old.sondagem_id and d.extraido_em is not null)
     and not exists (select 1 from public.sondagem_anexo a where a.sondagem_id = old.sondagem_id and a.tipo = 'foto_pista_testemunho' and a.id <> old.id) then
    raise exception 'Este testemunho já foi extraído: a foto da pista não pode ser apagada.' using errcode = '23514';
  end if;
  return coalesce(new, old);
end $$;

create trigger trg_sondagem_anexo_foto_pista before delete or update of tipo, sondagem_id on public.sondagem_anexo
    for each row execute function public.fn_anexo_foto_pista_obrigatoria();

-- ---------------------------------------------------------------------------
-- Remessa ao laboratório
-- ---------------------------------------------------------------------------

create table public.testemunho_remessa (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenant(id) on delete cascade,
  projeto_id uuid not null references public.projeto(id) on delete cascade,
  codigo text not null,
  data_envio date not null,
  transportado_por text not null,
  observacao text,
  criado_por uuid references public.app_user(id) on delete set null,
  criado_em timestamptz not null default now(),
  atualizado_em timestamptz not null default now(),
  constraint testemunho_remessa_codigo_uk unique (projeto_id, codigo),
  constraint testemunho_remessa_id_projeto_uk unique (id, projeto_id),
  constraint testemunho_remessa_codigo_check check (btrim(codigo) <> ''),
  constraint testemunho_remessa_transportador_check check (btrim(transportado_por) <> '')
);

create table public.testemunho_remessa_item (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenant(id) on delete cascade,
  projeto_id uuid not null references public.projeto(id) on delete cascade,
  remessa_id uuid not null,
  sondagem_id uuid not null,
  sufixo text not null,
  caixa text not null,
  criado_em timestamptz not null default now(),
  atualizado_em timestamptz not null default now(),
  constraint testemunho_remessa_item_remessa_fk foreign key (remessa_id, projeto_id) references public.testemunho_remessa(id, projeto_id) on delete cascade,
  constraint testemunho_remessa_item_sondagem_fk foreign key (sondagem_id, projeto_id) references public.sondagem(id, projeto_id) on delete cascade,
  constraint testemunho_remessa_item_peca_fk foreign key (sondagem_id, sufixo) references public.sondagem_camada(sondagem_id, sufixo),
  constraint testemunho_remessa_item_peca_uk unique (sondagem_id, sufixo),
  constraint testemunho_remessa_item_caixa_check check (btrim(caixa) <> '')
);

create index ix_testemunho_remessa_projeto on public.testemunho_remessa (projeto_id);
create index ix_testemunho_remessa_item_remessa on public.testemunho_remessa_item (remessa_id);
create index ix_testemunho_remessa_item_projeto on public.testemunho_remessa_item (projeto_id);

comment on table public.testemunho_remessa is 'Nota de remessa de peças de testemunho ao laboratório: código, data e quem levou. 0225.';
comment on table public.testemunho_remessa_item is 'Peça (camada CP-0001-A) de uma remessa, e a caixa em que foi. Cada peça sai em uma remessa só. 0225.';

create function public.fn_testemunho_remessa_item_valida() returns trigger
    language plpgsql security definer
    set search_path to ''
    as $$
begin
  if not exists (
    select 1
      from public.sondagem s
      join public.testemunho_dado d on d.sondagem_id = s.id
     where s.id = new.sondagem_id and s.tenant_id = new.tenant_id and s.tipo = 'testemunho' and d.extraido_em is not null) then
    raise exception 'Só entra na remessa a peça de um testemunho já extraído.' using errcode = '23514';
  end if;
  return new;
end $$;

create trigger trg_testemunho_remessa_item_valida before insert or update of sondagem_id on public.testemunho_remessa_item
    for each row execute function public.fn_testemunho_remessa_item_valida();

-- ---------------------------------------------------------------------------
-- Toque, auditoria, acesso
-- ---------------------------------------------------------------------------

create trigger trg_testemunho_dado_touch before update on public.testemunho_dado for each row execute function public.touch_updated_at();
create trigger trg_testemunho_remessa_touch before update on public.testemunho_remessa for each row execute function public.touch_updated_at();
create trigger trg_testemunho_remessa_item_touch before update on public.testemunho_remessa_item for each row execute function public.touch_updated_at();

create trigger trg_audit_testemunho_dado after insert or delete or update on public.testemunho_dado for each row execute function public.fn_auditoria();
create trigger trg_audit_testemunho_remessa after insert or delete or update on public.testemunho_remessa for each row execute function public.fn_auditoria();
create trigger trg_audit_testemunho_remessa_item after insert or delete or update on public.testemunho_remessa_item for each row execute function public.fn_auditoria();

alter table public.testemunho_dado enable row level security;
alter table public.testemunho_remessa enable row level security;
alter table public.testemunho_remessa_item enable row level security;

revoke all on public.testemunho_dado, public.testemunho_remessa, public.testemunho_remessa_item from anon;
grant select, insert, update, delete on public.testemunho_dado, public.testemunho_remessa, public.testemunho_remessa_item to authenticated, service_role;

-- Padrão dos filhos de sondagem: ler, gravar e alterar por membro da concessão; apagar só administrador do cliente.
do $$
declare
  t text;
begin
  foreach t in array array['testemunho_dado', 'testemunho_remessa', 'testemunho_remessa_item'] loop
    execute format('drop policy if exists %1$s_select on public.%1$s', t);
    execute format('create policy %1$s_select on public.%1$s for select using (tenant_id = (select public.current_tenant_id()) and projeto_id in (select public.user_project_ids()))', t);
    execute format('drop policy if exists %1$s_insert on public.%1$s', t);
    execute format('create policy %1$s_insert on public.%1$s for insert with check (tenant_id = (select public.current_tenant_id()) and projeto_id in (select public.user_project_ids()))', t);
    execute format('drop policy if exists %1$s_update on public.%1$s', t);
    execute format('create policy %1$s_update on public.%1$s for update using (tenant_id = (select public.current_tenant_id()) and projeto_id in (select public.user_project_ids())) with check (tenant_id = (select public.current_tenant_id()) and projeto_id in (select public.user_project_ids()))', t);
    execute format('drop policy if exists %1$s_delete on public.%1$s', t);
    execute format('create policy %1$s_delete on public.%1$s for delete using (tenant_id = (select public.current_tenant_id()) and projeto_id in (select public.user_project_ids()) and (select public.is_tenant_admin()))', t);

    execute format('drop policy if exists leitor_sem_escrita_ins on public.%I', t);
    execute format('create policy leitor_sem_escrita_ins on public.%I as restrictive for insert to authenticated with check (projeto_id in (select public.pode_escrever_projeto_ids()))', t);
    execute format('drop policy if exists leitor_sem_escrita_upd on public.%I', t);
    execute format('create policy leitor_sem_escrita_upd on public.%I as restrictive for update to authenticated using (projeto_id in (select public.pode_escrever_projeto_ids())) with check (projeto_id in (select public.pode_escrever_projeto_ids()))', t);
    execute format('drop policy if exists leitor_sem_escrita_del on public.%I', t);
    execute format('create policy leitor_sem_escrita_del on public.%I as restrictive for delete to authenticated using (projeto_id in (select public.pode_escrever_projeto_ids()))', t);
  end loop;
end $$;
