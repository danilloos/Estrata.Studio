-- 0249 — conta de ligante da usina: pedido, entrega a caminho e chegada confirmada.
--
-- Decisão do dono: uma conta por usina e ligante, não por obra; o caminhão só entra no sistema com um pedido aberto; quem recebe confirma a chegada com o
-- peso da balança; corrigir é do gestor, com motivo, e o registro anterior fica. A nota fiscal nunca soma: só a chegada confirmada soma (o saldo e o
-- extrato vêm na 0250, sem tabela de saldo).
--
-- O que muda:
--   1. Cinco tabelas novas: `ligante_conta` (uma por usina e ligante; é também a linha de trava), `ligante_pedido`, `ligante_entrega` (pedido e previsão
--      obrigatórios), `ligante_recebimento` (só acrescenta; vale o maior `numero` da entrega) e `ligante_medicao` (as funções que a gravam vêm na 0250).
--   2. Ninguém grava nas tabelas: só `select` para `authenticated`. Toda escrita passa pelas funções abaixo, que travam a linha da conta (`for update`) e,
--      onde o número da nota pode repetir entre contas da mesma usina, também a linha da usina (`for no key update`).
--   3. Leitura: administrador do cliente, quem vê relatórios da obra (gestor, operador, leitor) e o fiscal da usina, só das usinas que atendem as obras
--      deles (`ligante_conta_ids()`). Apontador e laboratório leem zero linhas.
--   4. Funções de gravação: `ligante_pedido_criar`, `ligante_pedido_encerrar`, `ligante_entrega_despachar`, `ligante_entrega_cancelar`, `ligante_receber`,
--      `ligante_receber_do_pedido`, `ligante_recebimento_corrigir` e `ligante_conta_minimo`.
--   5. Índice de `saida_carga (usina_id, data_hora)` para o extrato da 0250.
--
-- SQLSTATE das recusas, como na 0244 e na 0245: P0002 não encontrado (ou fora do alcance) · 42501 sem papel · 23503 referência inválida (tanque, nota,
-- fornecedor, ligante, obra) · 23505 nota repetida ou entrega já confirmada · 23514 o resto (pedido encerrado, falta motivo, peso inválido).
--
-- Não há "chegada sem pedido": a pessoa que recebe sem pedido aberto fala com o gestor.
-- Desfazer: apagar as funções, as cinco tabelas (nesta ordem: recebimento, entrega, pedido, medição, conta) e o índice novo de `saida_carga`.
-- Teste: C1548 em diante de db/tests/rls_isolation_test.sql.

set local lock_timeout = '5s';

-- ---------------------------------------------------------------------------
-- 1. Tabelas
-- ---------------------------------------------------------------------------

create table public.ligante_conta (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenant(id) on delete cascade,
  usina_id uuid not null references public.usina(id) on delete cascade,
  ligante_id uuid not null references public.ligante(id),
  minimo_t numeric(10,3) check (minimo_t >= 0),
  criado_por uuid references public.app_user(id) on delete set null,
  criado_em timestamptz not null default now(),
  unique (usina_id, ligante_id)
);
create index ix_ligante_conta_tenant on public.ligante_conta (tenant_id);
create index ix_ligante_conta_ligante on public.ligante_conta (ligante_id);
create index ix_ligante_conta_criado_por on public.ligante_conta (criado_por);
comment on table public.ligante_conta is
  'Conta de ligante: uma por usina e ligante, não por obra. Nasce no primeiro pedido. É a linha que as funções travam. minimo_t nulo = sem aviso de saldo baixo. 0249.';

create table public.ligante_pedido (
  id uuid primary key default gen_random_uuid(),
  numero integer not null,  -- por cliente, sem salto: sai de ligante_pedido_criar
  tenant_id uuid not null references public.tenant(id) on delete cascade,
  conta_id uuid not null references public.ligante_conta(id) on delete cascade,
  obra_id uuid not null references public.obra(id),
  fornecedor_id uuid not null references public.fornecedor(id),
  quantidade_t numeric(10,3) not null check (quantidade_t > 0),
  previsto_para date,
  observacao text check (char_length(observacao) <= 500),
  criado_por uuid references public.app_user(id) on delete set null,
  criado_em timestamptz not null default now(),
  encerrado_em timestamptz,
  encerrado_por uuid,
  encerrado_motivo text check (btrim(encerrado_motivo) <> '' and char_length(encerrado_motivo) <= 500),
  constraint ligante_pedido_encerrado_check check ((encerrado_em is null) = (encerrado_motivo is null)),
  constraint ligante_pedido_numero_unico unique (tenant_id, numero)
);
create index ix_ligante_pedido_conta on public.ligante_pedido (conta_id, criado_em desc);
create index ix_ligante_pedido_obra on public.ligante_pedido (obra_id);
create index ix_ligante_pedido_fornecedor on public.ligante_pedido (fornecedor_id);
create index ix_ligante_pedido_criado_por on public.ligante_pedido (criado_por);
comment on table public.ligante_pedido is
  'Pedido de ligante ao fornecedor, feito pelo gestor para uma obra. A obra não divide o saldo: a conta é da usina. Encerra com motivo; a situação (pedido, a caminho, recebido em parte, recebido) é derivada. 0249.';

create table public.ligante_entrega (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenant(id) on delete cascade,
  conta_id uuid not null references public.ligante_conta(id) on delete cascade,
  pedido_id uuid not null references public.ligante_pedido(id),
  fornecedor_id uuid not null references public.fornecedor(id),
  prevista_t numeric(10,3) not null check (prevista_t > 0),
  nota_fiscal_id uuid references public.nota_fiscal(id) on delete set null,
  criado_por uuid references public.app_user(id) on delete set null,
  criado_em timestamptz not null default now(),
  cancelada_em timestamptz,
  cancelada_por uuid,
  cancelada_motivo text check (btrim(cancelada_motivo) <> '' and char_length(cancelada_motivo) <= 500),
  constraint ligante_entrega_cancelada_check check ((cancelada_em is null) = (cancelada_motivo is null))
);
create index ix_ligante_entrega_tenant on public.ligante_entrega (tenant_id);
create index ix_ligante_entrega_conta on public.ligante_entrega (conta_id);
create index ix_ligante_entrega_pedido on public.ligante_entrega (pedido_id);
create index ix_ligante_entrega_fornecedor on public.ligante_entrega (fornecedor_id);
create index ix_ligante_entrega_criado_por on public.ligante_entrega (criado_por);
create index ix_ligante_entrega_nota on public.ligante_entrega (nota_fiscal_id) where nota_fiscal_id is not null;
-- Uma nota só pode estar ligada a uma entrega viva.
create unique index ux_ligante_entrega_nota on public.ligante_entrega (nota_fiscal_id) where nota_fiscal_id is not null and cancelada_em is null;
comment on table public.ligante_entrega is
  'Caminhão de um pedido: marcado a caminho pelo gestor ou operador, confirmado na chegada. Sem pedido e sem previsão não existe. Cancelar só sem chegada válida. 0249.';

-- Só acrescenta. Vale o maior numero da entrega; corrigir ou anular é linha nova com motivo.
create table public.ligante_recebimento (
  id uuid primary key default gen_random_uuid(),
  numero bigint generated always as identity,
  tenant_id uuid not null references public.tenant(id) on delete cascade,
  entrega_id uuid not null references public.ligante_entrega(id) on delete cascade,
  peso_t numeric(10,3) not null check (peso_t >= 0),
  anulado boolean not null default false,
  nota_numero text check (btrim(nota_numero) <> '' and char_length(nota_numero) <= 60),
  tanque_id uuid references public.tanque_ligante(id),
  chegou_em timestamptz not null,
  motivo_correcao text check (btrim(motivo_correcao) <> '' and char_length(motivo_correcao) <= 500),
  registrado_por uuid references public.app_user(id) on delete set null,
  registrado_em timestamptz not null default now(),
  constraint ligante_recebimento_peso_check check (anulado = (peso_t = 0)),
  constraint ligante_recebimento_anulado_check check (not anulado or motivo_correcao is not null)
);
create index ix_ligante_recebimento_tenant on public.ligante_recebimento (tenant_id);
create index ix_ligante_recebimento_entrega on public.ligante_recebimento (entrega_id, numero desc);
create index ix_ligante_recebimento_tanque on public.ligante_recebimento (tanque_id);
create index ix_ligante_recebimento_registrado_por on public.ligante_recebimento (registrado_por);
comment on table public.ligante_recebimento is
  'Chegada confirmada de uma entrega: peso da balança, número da nota, tanque, hora. Só acrescenta; vale o de maior numero. Anular grava peso 0 com motivo. Só a chegada confirmada soma no saldo (0250). 0249.';

create table public.ligante_medicao (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenant(id) on delete cascade,
  conta_id uuid not null references public.ligante_conta(id) on delete cascade,
  medido_em timestamptz not null,
  medido_t numeric(10,3) not null check (medido_t >= 0),
  tanques jsonb not null default '[]',
  teorico_t numeric(12,3),
  observacao text check (char_length(observacao) <= 500),
  registrado_por uuid references public.app_user(id) on delete set null,
  registrado_em timestamptz not null default now(),
  decisao text check (decisao in ('ajustar', 'manter')),
  ajuste_t numeric(12,3) not null default 0,
  decisao_motivo text check (btrim(decisao_motivo) <> '' and char_length(decisao_motivo) <= 500),
  decidido_por uuid,
  decidido_em timestamptz,
  anulada_em timestamptz,
  anulada_por uuid,
  anulada_motivo text check (btrim(anulada_motivo) <> '' and char_length(anulada_motivo) <= 500),
  constraint ligante_medicao_decidido_check check ((decisao is null) = (decidido_em is null)),
  constraint ligante_medicao_anulada_check check ((anulada_em is null) = (anulada_motivo is null))
);
create index ix_ligante_medicao_tenant on public.ligante_medicao (tenant_id);
create index ix_ligante_medicao_conta on public.ligante_medicao (conta_id, medido_em desc);
create index ix_ligante_medicao_valida on public.ligante_medicao (conta_id, medido_em desc) where anulada_em is null;
create index ix_ligante_medicao_registrado_por on public.ligante_medicao (registrado_por);
comment on table public.ligante_medicao is
  'Medição física dos tanques da conta. A primeira válida é a abertura. A decisão do gestor (ajustar ou manter) e a anulação gravam-se uma vez. As funções vêm na 0250. 0249.';

-- Extrato da conta (0250): as cargas da usina por data, sem as canceladas.
create index ix_saida_carga_usina_data on public.saida_carga (usina_id, data_hora) where status <> 'cancelada';

-- ---------------------------------------------------------------------------
-- 2. Guardas: o que já foi gravado não muda, nem para o dono do banco
-- ---------------------------------------------------------------------------
-- Apagar em cascata (usina ou cliente removidos) e o `set null` das chaves passam: dentro de outro gatilho a guarda deixa seguir (como na 0245).

create function public.fn_ligante_conta_guarda() returns trigger
    language plpgsql security definer
    set search_path to ''
    as $$
begin
  if pg_trigger_depth() >= 2 then
    return coalesce(new, old);
  end if;
  if tg_op = 'UPDATE' and (to_jsonb(new) - 'minimo_t') = (to_jsonb(old) - 'minimo_t') then
    return new;
  end if;
  raise exception 'A conta de ligante só muda o mínimo.' using errcode = '23514';
end $$;

create function public.fn_ligante_pedido_guarda() returns trigger
    language plpgsql security definer
    set search_path to ''
    as $$
declare
  v_encerra text[] := array['encerrado_em', 'encerrado_por', 'encerrado_motivo'];
begin
  if pg_trigger_depth() >= 2 then
    return coalesce(new, old);
  end if;
  if tg_op = 'UPDATE' and old.encerrado_em is null and (to_jsonb(new) - v_encerra) = (to_jsonb(old) - v_encerra) then
    return new;
  end if;
  raise exception 'O pedido de ligante só muda ao ser encerrado, uma vez, e não se apaga.' using errcode = '23514';
end $$;

create function public.fn_ligante_entrega_guarda() returns trigger
    language plpgsql security definer
    set search_path to ''
    as $$
declare
  v_muda text[] := array['nota_fiscal_id', 'cancelada_em', 'cancelada_por', 'cancelada_motivo'];
begin
  if pg_trigger_depth() >= 2 then
    return coalesce(new, old);
  end if;
  if tg_op = 'UPDATE' and old.cancelada_em is null and (to_jsonb(new) - v_muda) = (to_jsonb(old) - v_muda) then
    return new;
  end if;
  raise exception 'A entrega de ligante só muda a nota ligada ou ao ser cancelada, uma vez, e não se apaga.' using errcode = '23514';
end $$;

create function public.fn_ligante_recebimento_guarda() returns trigger
    language plpgsql security definer
    set search_path to ''
    as $$
begin
  if pg_trigger_depth() >= 2 then
    return coalesce(new, old);
  end if;
  raise exception 'O registro de recebimento não se altera nem se apaga: corrija com um registro novo.' using errcode = '23514';
end $$;

create function public.fn_ligante_medicao_guarda() returns trigger
    language plpgsql security definer
    set search_path to ''
    as $$
declare
  v_decide text[] := array['decisao', 'ajuste_t', 'decisao_motivo', 'decidido_por', 'decidido_em'];
  v_anula text[] := array['anulada_em', 'anulada_por', 'anulada_motivo'];
begin
  if pg_trigger_depth() >= 2 then
    return coalesce(new, old);
  end if;
  if tg_op = 'UPDATE'
     and (to_jsonb(new) - v_decide - v_anula) = (to_jsonb(old) - v_decide - v_anula)
     and (old.decisao is null or (to_jsonb(new) - v_anula) = (to_jsonb(old) - v_anula))
     and (old.anulada_em is null or (to_jsonb(new) - v_decide) = (to_jsonb(old) - v_decide)) then
    return new;
  end if;
  raise exception 'A medição só recebe a decisão do gestor e a anulação, cada uma uma vez, e não se apaga.' using errcode = '23514';
end $$;

revoke all on function public.fn_ligante_conta_guarda(), public.fn_ligante_pedido_guarda(), public.fn_ligante_entrega_guarda(),
                       public.fn_ligante_recebimento_guarda(), public.fn_ligante_medicao_guarda() from public, anon, authenticated;

create trigger trg_ligante_conta_guarda before update or delete on public.ligante_conta
    for each row execute function public.fn_ligante_conta_guarda();
create trigger trg_ligante_pedido_guarda before update or delete on public.ligante_pedido
    for each row execute function public.fn_ligante_pedido_guarda();
create trigger trg_ligante_entrega_guarda before update or delete on public.ligante_entrega
    for each row execute function public.fn_ligante_entrega_guarda();
create trigger trg_ligante_recebimento_guarda before update or delete on public.ligante_recebimento
    for each row execute function public.fn_ligante_recebimento_guarda();
create trigger trg_ligante_medicao_guarda before update or delete on public.ligante_medicao
    for each row execute function public.fn_ligante_medicao_guarda();

create trigger trg_audit_ligante_conta after insert or delete or update on public.ligante_conta
    for each row execute function public.fn_auditoria();
create trigger trg_audit_ligante_pedido after insert or delete or update on public.ligante_pedido
    for each row execute function public.fn_auditoria();
create trigger trg_audit_ligante_entrega after insert or delete or update on public.ligante_entrega
    for each row execute function public.fn_auditoria();
create trigger trg_audit_ligante_recebimento after insert or delete or update on public.ligante_recebimento
    for each row execute function public.fn_auditoria();
create trigger trg_audit_ligante_medicao after insert or delete or update on public.ligante_medicao
    for each row execute function public.fn_auditoria();

-- ---------------------------------------------------------------------------
-- 3. Quem pode e quem lê
-- ---------------------------------------------------------------------------

-- Confirma chegada: administrador do cliente e, nas obras ligadas à usina, gestor, operador e fiscal da usina.
create function public.pode_receber_ligante(p_usina uuid) returns boolean
    language sql stable security definer
    set search_path to ''
    as $$
  select exists (select 1 from public.usina u
                  where u.id = p_usina and u.tenant_id = (select public.current_tenant_id()) and u.excluido_em is null)
     and ((select public.is_tenant_admin()) or exists (
       select 1 from public.usina_obra uo
        where uo.usina_id = p_usina and uo.tenant_id = (select public.current_tenant_id())
          and (public.pode_escrever_obra(uo.obra_id) or public.pode_fiscalizar_usina(uo.obra_id))))
$$;

-- Gere a conta: a mesma regra de `pode_reabrir_lote` (administrador do cliente ou gestor de obra ligada à usina), com nome próprio.
create function public.pode_gerir_ligante(p_usina uuid) returns boolean
    language sql stable security definer
    set search_path to ''
    as $$ select public.pode_reabrir_lote(p_usina) $$;

-- Contas que a sessão lê: administrador do cliente, quem vê relatórios de obra ligada à usina e o fiscal da usina. Apontador e laboratório ficam de fora.
create function public.ligante_conta_ids() returns setof uuid
    language sql stable security definer
    set search_path to ''
    as $$
  select c.id
    from public.ligante_conta c
   where c.tenant_id = (select public.current_tenant_id())
     and ((select public.is_tenant_admin()) or exists (
       select 1 from public.usina_obra uo
        where uo.usina_id = c.usina_id and uo.tenant_id = c.tenant_id
          and (uo.obra_id in (select public.pode_ver_relatorios_obra_ids()) or public.pode_fiscalizar_usina(uo.obra_id))))
$$;

revoke all on function public.pode_receber_ligante(uuid), public.pode_gerir_ligante(uuid), public.ligante_conta_ids() from public, anon;
grant execute on function public.pode_receber_ligante(uuid), public.pode_gerir_ligante(uuid), public.ligante_conta_ids() to authenticated;

comment on function public.pode_receber_ligante(uuid) is 'Confirma chegada de ligante na usina: administrador do cliente, gestor, operador e fiscal da usina de obra ligada a ela. 0249.';
comment on function public.pode_gerir_ligante(uuid) is 'Gere pedido, correção e mínimo da conta da usina: a regra de pode_reabrir_lote. 0249.';
comment on function public.ligante_conta_ids() is 'Contas de ligante que a sessão lê. Apontador e laboratório: nenhuma. 0249.';

alter table public.ligante_conta enable row level security;
alter table public.ligante_pedido enable row level security;
alter table public.ligante_entrega enable row level security;
alter table public.ligante_recebimento enable row level security;
alter table public.ligante_medicao enable row level security;

revoke all on table public.ligante_conta, public.ligante_pedido, public.ligante_entrega, public.ligante_recebimento, public.ligante_medicao from public, anon, authenticated;
grant select on table public.ligante_conta, public.ligante_pedido, public.ligante_entrega, public.ligante_recebimento, public.ligante_medicao to authenticated;
grant all on table public.ligante_conta, public.ligante_pedido, public.ligante_entrega, public.ligante_recebimento, public.ligante_medicao to service_role;

create policy ligante_conta_select on public.ligante_conta for select to authenticated
  using (tenant_id = (select public.current_tenant_id()) and id in (select public.ligante_conta_ids()));
create policy ligante_pedido_select on public.ligante_pedido for select to authenticated
  using (tenant_id = (select public.current_tenant_id()) and conta_id in (select public.ligante_conta_ids()));
create policy ligante_entrega_select on public.ligante_entrega for select to authenticated
  using (tenant_id = (select public.current_tenant_id()) and conta_id in (select public.ligante_conta_ids()));
create policy ligante_recebimento_select on public.ligante_recebimento for select to authenticated
  using (tenant_id = (select public.current_tenant_id())
         and entrega_id in (select e.id from public.ligante_entrega e where e.conta_id in (select public.ligante_conta_ids())));
create policy ligante_medicao_select on public.ligante_medicao for select to authenticated
  using (tenant_id = (select public.current_tenant_id()) and conta_id in (select public.ligante_conta_ids()));

-- Escrita fechada a todos: as funções abaixo gravam como dono do banco.
create policy leitor_sem_escrita_ins on public.ligante_conta as restrictive for insert to authenticated with check (false);
create policy leitor_sem_escrita_upd on public.ligante_conta as restrictive for update to authenticated using (false) with check (false);
create policy leitor_sem_escrita_del on public.ligante_conta as restrictive for delete to authenticated using (false);
create policy leitor_sem_escrita_ins on public.ligante_pedido as restrictive for insert to authenticated with check (false);
create policy leitor_sem_escrita_upd on public.ligante_pedido as restrictive for update to authenticated using (false) with check (false);
create policy leitor_sem_escrita_del on public.ligante_pedido as restrictive for delete to authenticated using (false);
create policy leitor_sem_escrita_ins on public.ligante_entrega as restrictive for insert to authenticated with check (false);
create policy leitor_sem_escrita_upd on public.ligante_entrega as restrictive for update to authenticated using (false) with check (false);
create policy leitor_sem_escrita_del on public.ligante_entrega as restrictive for delete to authenticated using (false);
create policy leitor_sem_escrita_ins on public.ligante_recebimento as restrictive for insert to authenticated with check (false);
create policy leitor_sem_escrita_upd on public.ligante_recebimento as restrictive for update to authenticated using (false) with check (false);
create policy leitor_sem_escrita_del on public.ligante_recebimento as restrictive for delete to authenticated using (false);
create policy leitor_sem_escrita_ins on public.ligante_medicao as restrictive for insert to authenticated with check (false);
create policy leitor_sem_escrita_upd on public.ligante_medicao as restrictive for update to authenticated using (false) with check (false);
create policy leitor_sem_escrita_del on public.ligante_medicao as restrictive for delete to authenticated using (false);

-- Exigida pela trava C1339: o laboratório não lê estas tabelas.
create policy laboratorio_sem_leitura on public.ligante_conta as restrictive for select to authenticated using (not (select public.eh_so_laboratorio()));
create policy laboratorio_sem_leitura on public.ligante_pedido as restrictive for select to authenticated using (not (select public.eh_so_laboratorio()));
create policy laboratorio_sem_leitura on public.ligante_entrega as restrictive for select to authenticated using (not (select public.eh_so_laboratorio()));
create policy laboratorio_sem_leitura on public.ligante_recebimento as restrictive for select to authenticated using (not (select public.eh_so_laboratorio()));
create policy laboratorio_sem_leitura on public.ligante_medicao as restrictive for select to authenticated using (not (select public.eh_so_laboratorio()));

-- ---------------------------------------------------------------------------
-- 4. Gravar a chegada (peça interna das funções de receber e corrigir)
-- ---------------------------------------------------------------------------
-- Quem chama já achou a entrega, conferiu o papel, travou a usina e a conta e conferiu o estado. Aqui só se confere o dado e se grava.
-- Anular: o peso vira 0 e o resto repete o último registro; os parâmetros de dado são ignorados.

-- Número da nota para comparar: sem maiúscula, espaço, ponto, letras na frente ("NF", "NF-e nº") nem zero à esquerda. O texto digitado é o que fica gravado.
create function public.fn_ligante_nota_chave(p_numero text) returns text
    language sql immutable
    set search_path to ''
    as $$
  select coalesce(nullif(regexp_replace(k, '^[^0-9]*0*', ''), ''), k) from (select regexp_replace(lower(p_numero), '[[:space:].]', '', 'g')) x(k)
$$;
revoke all on function public.fn_ligante_nota_chave(text) from public, anon, authenticated;

create function public.fn_ligante_recebimento_grava(p_entrega uuid, p_peso numeric, p_nota_numero text, p_nota_id uuid, p_tanque uuid, p_chegou_em timestamptz,
                                                    p_anular boolean, p_motivo text) returns uuid
    language plpgsql security definer
    set search_path to ''
    as $$
declare
  e public.ligante_entrega;
  c public.ligante_conta;
  ult public.ligante_recebimento;
  n public.nota_fiscal;
  t public.tanque_ligante;
  v_num text := nullif(btrim(p_nota_numero), '');
  v_peso numeric := p_peso;
  v_chegou timestamptz := p_chegou_em;
  v_tanque uuid := p_tanque;
  v_nota uuid := p_nota_id;
  v_id uuid;
begin
  select * into e from public.ligante_entrega where id = p_entrega;
  select * into c from public.ligante_conta where id = e.conta_id;
  select * into ult from public.ligante_recebimento where entrega_id = e.id order by numero desc limit 1;

  if p_anular then
    v_peso := 0; v_num := ult.nota_numero; v_chegou := ult.chegou_em; v_tanque := ult.tanque_id; v_nota := e.nota_fiscal_id;
  else
    if v_peso is null or v_peso <= 0 then
      raise exception 'O peso recebido deve ser maior que zero.' using errcode = '23514';
    end if;
    if v_peso >= 10000000 then
      raise exception 'Peso fora do limite.' using errcode = '23514';
    end if;
    -- Cinco minutos de folga para o relógio adiantado do celular.
    if v_chegou is null or v_chegou > now() + interval '5 minutes' then
      raise exception 'Informe a hora da chegada: ela não pode ser no futuro.' using errcode = '23514';
    end if;
    if v_nota is not null then
      select * into n from public.nota_fiscal where id = v_nota and tenant_id = c.tenant_id;
      if not found or n.usina_id is distinct from c.usina_id or n.ligante_id <> c.ligante_id
         or (n.fornecedor_id is not null and n.fornecedor_id <> e.fornecedor_id) then
        raise exception 'A nota precisa ser da mesma usina, do mesmo ligante e do mesmo fornecedor da entrega.' using errcode = '23503';
      end if;
      if v_num is not null and public.fn_ligante_nota_chave(v_num) <> public.fn_ligante_nota_chave(n.numero) then
        raise exception 'O número digitado não é o da nota escolhida.' using errcode = '23514';
      end if;
      v_num := btrim(n.numero);
      if exists (select 1 from public.ligante_entrega x where x.nota_fiscal_id = v_nota and x.id <> e.id and x.cancelada_em is null) then
        raise exception 'Esta nota já está ligada a outra entrega.' using errcode = '23505';
      end if;
    end if;
    if v_num is null then
      raise exception 'Informe o número da nota fiscal.' using errcode = '23514';
    end if;
    if char_length(v_num) > 60 then
      raise exception 'O número da nota pode ter até 60 caracteres.' using errcode = '23514';
    end if;
    -- Mesmo fornecedor e mesmo número na mesma usina (de qualquer ligante): só uma chegada confirmada.
    if exists (
      select 1
        from public.ligante_entrega x
        join public.ligante_conta cx on cx.id = x.conta_id
        join lateral (select r.* from public.ligante_recebimento r where r.entrega_id = x.id order by r.numero desc limit 1) u on true
       where cx.usina_id = c.usina_id and x.fornecedor_id = e.fornecedor_id and x.id <> e.id and x.cancelada_em is null
         and not u.anulado and public.fn_ligante_nota_chave(u.nota_numero) = public.fn_ligante_nota_chave(v_num)) then
      raise exception 'Esta nota já foi recebida nesta usina.' using errcode = '23505';
    end if;
    -- O tanque já gravado nesta chegada fica, mesmo desativado depois: corrigir o peso não pode apagar o tanque.
    if v_tanque is not null then
      select * into t from public.tanque_ligante where id = v_tanque and tenant_id = c.tenant_id;
      if not found or t.usina_id <> c.usina_id or t.ligante_id <> c.ligante_id or (not t.ativo and v_tanque is distinct from ult.tanque_id) then
        raise exception 'O tanque precisa ser ativo, da mesma usina e do mesmo ligante da conta.' using errcode = '23503';
      end if;
    end if;
  end if;

  insert into public.ligante_recebimento (tenant_id, entrega_id, peso_t, anulado, nota_numero, tanque_id, chegou_em, motivo_correcao, registrado_por)
  values (c.tenant_id, e.id, v_peso, coalesce(p_anular, false), v_num, v_tanque, v_chegou, nullif(btrim(p_motivo), ''), auth.uid())
  returning id into v_id;
  if e.nota_fiscal_id is distinct from v_nota then
    update public.ligante_entrega set nota_fiscal_id = v_nota where id = e.id;
  end if;
  return v_id;
end $$;
revoke all on function public.fn_ligante_recebimento_grava(uuid, numeric, text, uuid, uuid, timestamptz, boolean, text) from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- 5. Funções de gravação
-- ---------------------------------------------------------------------------

-- Cria a conta se faltar e o pedido. Só o gestor da usina, e a obra tem de ser de uma obra ligada a ela em que a pessoa seja gestor.
create function public.ligante_pedido_criar(p_usina uuid, p_ligante uuid, p_obra uuid, p_fornecedor uuid, p_t numeric, p_previsto date, p_obs text) returns uuid
    language plpgsql security definer
    set search_path to ''
    as $$
declare
  v_tenant uuid := (select public.current_tenant_id());
  c public.ligante_conta;
  v_id uuid;
begin
  if not exists (select 1 from public.usina u where u.id = p_usina and u.tenant_id = v_tenant and u.excluido_em is null) then
    raise exception 'Usina não encontrada.' using errcode = 'P0002';
  end if;
  if not coalesce(public.pode_gerir_ligante(p_usina), false) then
    raise exception 'Só o gestor ou o administrador faz pedido de ligante desta usina.' using errcode = '42501';
  end if;
  if not exists (select 1 from public.ligante l where l.id = p_ligante and l.ativo) then
    raise exception 'Escolha um ligante ativo do cadastro.' using errcode = '23503';
  end if;
  if not exists (select 1 from public.fornecedor f where f.id = p_fornecedor and f.tenant_id = v_tenant and f.ativo) then
    raise exception 'Escolha um fornecedor ativo do cadastro.' using errcode = '23503';
  end if;
  if not exists (select 1 from public.usina_obra uo where uo.usina_id = p_usina and uo.obra_id = p_obra and uo.tenant_id = v_tenant) then
    raise exception 'A obra precisa ser atendida por esta usina.' using errcode = '23503';
  end if;
  if not (coalesce(public.is_tenant_admin(), false) or coalesce(public.user_is_gestor_for_obra(p_obra), false)) then
    raise exception 'Só o gestor da obra pede ligante para ela.' using errcode = '42501';
  end if;
  if p_t is null or p_t <= 0 or p_t >= 10000000 then
    raise exception 'A quantidade pedida deve ser maior que zero.' using errcode = '23514';
  end if;
  if char_length(p_obs) > 500 then
    raise exception 'A observação pode ter até 500 caracteres.' using errcode = '23514';
  end if;

  -- Um pedido por vez no cliente: o número sai daqui, sem repetir e sem mostrar o movimento de outro cliente.
  perform 1 from public.tenant where id = v_tenant for no key update;
  insert into public.ligante_conta (tenant_id, usina_id, ligante_id, criado_por) values (v_tenant, p_usina, p_ligante, auth.uid())
  on conflict (usina_id, ligante_id) do nothing;
  select * into c from public.ligante_conta where usina_id = p_usina and ligante_id = p_ligante for update;
  insert into public.ligante_pedido (tenant_id, numero, conta_id, obra_id, fornecedor_id, quantidade_t, previsto_para, observacao, criado_por)
  values (v_tenant, (select coalesce(max(x.numero), 0) + 1 from public.ligante_pedido x where x.tenant_id = v_tenant), c.id, p_obra, p_fornecedor, p_t, p_previsto, nullif(btrim(p_obs), ''), auth.uid())
  returning id into v_id;
  return v_id;
end $$;

-- Fecha o que falta do pedido. Recusa se há caminhão a caminho: confirme a chegada ou cancele a entrega antes.
create function public.ligante_pedido_encerrar(p_pedido uuid, p_motivo text) returns void
    language plpgsql security definer
    set search_path to ''
    as $$
declare
  p public.ligante_pedido;
  c public.ligante_conta;
  v_motivo text := nullif(btrim(p_motivo), '');
begin
  select p0.* into p from public.ligante_pedido p0
   where p0.id = p_pedido and p0.tenant_id = (select public.current_tenant_id()) and p0.conta_id in (select public.ligante_conta_ids());
  if not found then
    raise exception 'Pedido não encontrado.' using errcode = 'P0002';
  end if;
  select * into c from public.ligante_conta where id = p.conta_id;
  if not coalesce(public.pode_gerir_ligante(c.usina_id), false) then
    raise exception 'Só o gestor ou o administrador encerra o pedido.' using errcode = '42501';
  end if;
  if v_motivo is null or char_length(v_motivo) > 500 then
    raise exception 'Escreva o motivo, com até 500 caracteres.' using errcode = '23514';
  end if;
  perform 1 from public.ligante_conta where id = c.id for update;
  select * into p from public.ligante_pedido where id = p.id;
  if p.encerrado_em is not null then
    raise exception 'Este pedido já foi encerrado.' using errcode = '23514';
  end if;
  if exists (select 1 from public.ligante_entrega e where e.pedido_id = p.id and e.cancelada_em is null
               and not coalesce((select not r.anulado from public.ligante_recebimento r where r.entrega_id = e.id order by r.numero desc limit 1), false)) then
    raise exception 'Há caminhão a caminho neste pedido: confirme a chegada ou cancele a entrega antes de encerrar.' using errcode = '23514';
  end if;
  update public.ligante_pedido set encerrado_em = now(), encerrado_por = auth.uid(), encerrado_motivo = v_motivo where id = p.id;
end $$;

-- Marca "a caminho": gestor ou operador, num pedido aberto.
create function public.ligante_entrega_despachar(p_pedido uuid, p_t numeric) returns uuid
    language plpgsql security definer
    set search_path to ''
    as $$
declare
  p public.ligante_pedido;
  c public.ligante_conta;
  v_id uuid;
begin
  select p0.* into p from public.ligante_pedido p0
   where p0.id = p_pedido and p0.tenant_id = (select public.current_tenant_id()) and p0.conta_id in (select public.ligante_conta_ids());
  if not found then
    raise exception 'Pedido não encontrado.' using errcode = 'P0002';
  end if;
  select * into c from public.ligante_conta where id = p.conta_id;
  if not (coalesce(public.pode_gerir_ligante(c.usina_id), false) or exists (
            select 1 from public.usina_obra uo where uo.usina_id = c.usina_id and uo.tenant_id = c.tenant_id and public.pode_escrever_obra(uo.obra_id))) then
    raise exception 'Só o gestor ou o operador marca o caminhão a caminho.' using errcode = '42501';
  end if;
  if p_t is null or p_t <= 0 or p_t >= 10000000 then
    raise exception 'A quantidade que vem no caminhão deve ser maior que zero.' using errcode = '23514';
  end if;
  perform 1 from public.ligante_conta where id = c.id for update;
  select * into p from public.ligante_pedido where id = p.id;
  if p.encerrado_em is not null then
    raise exception 'Este pedido está encerrado.' using errcode = '23514';
  end if;
  insert into public.ligante_entrega (tenant_id, conta_id, pedido_id, fornecedor_id, prevista_t, criado_por)
  values (c.tenant_id, c.id, p.id, p.fornecedor_id, p_t, auth.uid())
  returning id into v_id;
  return v_id;
end $$;

-- Cancela a entrega que não chegou. Com chegada válida não se cancela: anule a chegada antes.
create function public.ligante_entrega_cancelar(p_entrega uuid, p_motivo text) returns void
    language plpgsql security definer
    set search_path to ''
    as $$
declare
  e public.ligante_entrega;
  c public.ligante_conta;
  v_motivo text := nullif(btrim(p_motivo), '');
begin
  select e0.* into e from public.ligante_entrega e0
   where e0.id = p_entrega and e0.tenant_id = (select public.current_tenant_id()) and e0.conta_id in (select public.ligante_conta_ids());
  if not found then
    raise exception 'Entrega não encontrada.' using errcode = 'P0002';
  end if;
  select * into c from public.ligante_conta where id = e.conta_id;
  if not coalesce(public.pode_gerir_ligante(c.usina_id), false) then
    raise exception 'Só o gestor ou o administrador cancela a entrega.' using errcode = '42501';
  end if;
  if v_motivo is null or char_length(v_motivo) > 500 then
    raise exception 'Escreva o motivo, com até 500 caracteres.' using errcode = '23514';
  end if;
  perform 1 from public.ligante_conta where id = c.id for update;
  select * into e from public.ligante_entrega where id = e.id;
  if e.cancelada_em is not null then
    raise exception 'Esta entrega já foi cancelada.' using errcode = '23514';
  end if;
  if coalesce((select not r.anulado from public.ligante_recebimento r where r.entrega_id = e.id order by r.numero desc limit 1), false) then
    raise exception 'A chegada desta entrega já foi confirmada: ela não pode ser cancelada.' using errcode = '23514';
  end if;
  update public.ligante_entrega set cancelada_em = now(), cancelada_por = auth.uid(), cancelada_motivo = v_motivo where id = e.id;
end $$;

-- Primeira confirmação da chegada de uma entrega a caminho: operador, fiscal da usina ou gestor. Devolve o registro gravado.
create function public.ligante_receber(p_entrega uuid, p_peso numeric, p_nota_numero text, p_nota_id uuid, p_tanque uuid, p_chegou_em timestamptz) returns uuid
    language plpgsql security definer
    set search_path to ''
    as $$
declare
  e public.ligante_entrega;
  c public.ligante_conta;
begin
  select e0.* into e from public.ligante_entrega e0
   where e0.id = p_entrega and e0.tenant_id = (select public.current_tenant_id()) and e0.conta_id in (select public.ligante_conta_ids());
  if not found then
    raise exception 'Entrega não encontrada.' using errcode = 'P0002';
  end if;
  select * into c from public.ligante_conta where id = e.conta_id;
  if not coalesce(public.pode_receber_ligante(c.usina_id), false) then
    raise exception 'Seu papel nesta usina só consulta.' using errcode = '42501';
  end if;
  perform 1 from public.usina where id = c.usina_id for no key update;
  perform 1 from public.ligante_conta where id = c.id for update;
  select * into e from public.ligante_entrega where id = e.id;
  if e.cancelada_em is not null then
    raise exception 'Esta entrega foi cancelada.' using errcode = '23514';
  end if;
  if exists (select 1 from public.ligante_recebimento r where r.entrega_id = e.id) then
    raise exception 'A chegada desta entrega já foi confirmada. Para mudar, o gestor corrige com o motivo.' using errcode = '23505';
  end if;
  return public.fn_ligante_recebimento_grava(e.id, p_peso, p_nota_numero, p_nota_id, p_tanque, p_chegou_em, false, null);
end $$;

-- Pedido aberto e nenhum caminhão marcado a caminho: cria a entrega e confirma a chegada na mesma transação. Devolve a entrega criada.
create function public.ligante_receber_do_pedido(p_pedido uuid, p_peso numeric, p_nota_numero text, p_nota_id uuid, p_tanque uuid, p_chegou_em timestamptz) returns uuid
    language plpgsql security definer
    set search_path to ''
    as $$
declare
  p public.ligante_pedido;
  c public.ligante_conta;
  v_id uuid;
begin
  select p0.* into p from public.ligante_pedido p0
   where p0.id = p_pedido and p0.tenant_id = (select public.current_tenant_id()) and p0.conta_id in (select public.ligante_conta_ids());
  if not found then
    raise exception 'Pedido não encontrado.' using errcode = 'P0002';
  end if;
  select * into c from public.ligante_conta where id = p.conta_id;
  if not coalesce(public.pode_receber_ligante(c.usina_id), false) then
    raise exception 'Seu papel nesta usina só consulta.' using errcode = '42501';
  end if;
  if p_peso is null or p_peso <= 0 or p_peso >= 10000000 then
    raise exception 'O peso recebido deve ser maior que zero.' using errcode = '23514';
  end if;
  perform 1 from public.usina where id = c.usina_id for no key update;
  perform 1 from public.ligante_conta where id = c.id for update;
  select * into p from public.ligante_pedido where id = p.id;
  if p.encerrado_em is not null then
    raise exception 'Este pedido está encerrado. Fale com o gestor.' using errcode = '23514';
  end if;
  if exists (select 1 from public.ligante_entrega e where e.pedido_id = p.id and e.cancelada_em is null
               and not coalesce((select not r.anulado from public.ligante_recebimento r where r.entrega_id = e.id order by r.numero desc limit 1), false)) then
    raise exception 'Este pedido já tem caminhão a caminho: confirme a chegada dele.' using errcode = '23514';
  end if;
  insert into public.ligante_entrega (tenant_id, conta_id, pedido_id, fornecedor_id, prevista_t, criado_por)
  values (c.tenant_id, c.id, p.id, p.fornecedor_id, p_peso, auth.uid())
  returning id into v_id;
  perform public.fn_ligante_recebimento_grava(v_id, p_peso, p_nota_numero, p_nota_id, p_tanque, p_chegou_em, false, null);
  return v_id;
end $$;

-- Corrige ou anula a chegada: só o gestor, com motivo. Grava um registro novo; o anterior fica. Os dados informados formam o registro inteiro
-- (nota_id nulo desliga a nota do cadastro). Com p_anular, o peso vira 0 e o resto repete o último registro. Devolve o registro gravado.
create function public.ligante_recebimento_corrigir(p_entrega uuid, p_peso numeric, p_nota_numero text, p_nota_id uuid, p_tanque uuid, p_chegou_em timestamptz,
                                                    p_anular boolean, p_motivo text) returns uuid
    language plpgsql security definer
    set search_path to ''
    as $$
declare
  e public.ligante_entrega;
  c public.ligante_conta;
  ult public.ligante_recebimento;
  v_motivo text := nullif(btrim(p_motivo), '');
begin
  select e0.* into e from public.ligante_entrega e0
   where e0.id = p_entrega and e0.tenant_id = (select public.current_tenant_id()) and e0.conta_id in (select public.ligante_conta_ids());
  if not found then
    raise exception 'Entrega não encontrada.' using errcode = 'P0002';
  end if;
  select * into c from public.ligante_conta where id = e.conta_id;
  if not coalesce(public.pode_gerir_ligante(c.usina_id), false) then
    raise exception 'Só o gestor ou o administrador corrige a chegada.' using errcode = '42501';
  end if;
  if v_motivo is null or char_length(v_motivo) > 500 then
    raise exception 'Escreva o motivo da correção, com até 500 caracteres.' using errcode = '23514';
  end if;
  perform 1 from public.usina where id = c.usina_id for no key update;
  perform 1 from public.ligante_conta where id = c.id for update;
  select * into e from public.ligante_entrega where id = e.id;
  if e.cancelada_em is not null then
    raise exception 'Esta entrega foi cancelada.' using errcode = '23514';
  end if;
  select * into ult from public.ligante_recebimento r where r.entrega_id = e.id order by r.numero desc limit 1;
  if not found then
    raise exception 'A chegada desta entrega ainda não foi confirmada: use a confirmação de chegada.' using errcode = '23514';
  end if;
  if coalesce(p_anular, false) and ult.anulado then
    raise exception 'A chegada desta entrega já está anulada.' using errcode = '23514';
  end if;
  return public.fn_ligante_recebimento_grava(e.id, p_peso, p_nota_numero, p_nota_id, p_tanque, p_chegou_em, coalesce(p_anular, false), v_motivo);
end $$;

-- Mínimo da conta, em toneladas; nulo desliga o aviso de saldo baixo.
create function public.ligante_conta_minimo(p_conta uuid, p_t numeric) returns void
    language plpgsql security definer
    set search_path to ''
    as $$
declare
  c public.ligante_conta;
begin
  select c0.* into c from public.ligante_conta c0
   where c0.id = p_conta and c0.tenant_id = (select public.current_tenant_id()) and c0.id in (select public.ligante_conta_ids());
  if not found then
    raise exception 'Conta não encontrada.' using errcode = 'P0002';
  end if;
  if not coalesce(public.pode_gerir_ligante(c.usina_id), false) then
    raise exception 'Só o gestor ou o administrador muda o mínimo.' using errcode = '42501';
  end if;
  if p_t is not null and (p_t < 0 or p_t >= 10000000) then
    raise exception 'O mínimo não pode ser negativo.' using errcode = '23514';
  end if;
  perform 1 from public.ligante_conta where id = c.id for update;
  update public.ligante_conta set minimo_t = p_t where id = c.id;
end $$;

revoke all on function public.ligante_pedido_criar(uuid, uuid, uuid, uuid, numeric, date, text),
                       public.ligante_pedido_encerrar(uuid, text),
                       public.ligante_entrega_despachar(uuid, numeric),
                       public.ligante_entrega_cancelar(uuid, text),
                       public.ligante_receber(uuid, numeric, text, uuid, uuid, timestamptz),
                       public.ligante_receber_do_pedido(uuid, numeric, text, uuid, uuid, timestamptz),
                       public.ligante_recebimento_corrigir(uuid, numeric, text, uuid, uuid, timestamptz, boolean, text),
                       public.ligante_conta_minimo(uuid, numeric) from public, anon;
grant execute on function public.ligante_pedido_criar(uuid, uuid, uuid, uuid, numeric, date, text),
                          public.ligante_pedido_encerrar(uuid, text),
                          public.ligante_entrega_despachar(uuid, numeric),
                          public.ligante_entrega_cancelar(uuid, text),
                          public.ligante_receber(uuid, numeric, text, uuid, uuid, timestamptz),
                          public.ligante_receber_do_pedido(uuid, numeric, text, uuid, uuid, timestamptz),
                          public.ligante_recebimento_corrigir(uuid, numeric, text, uuid, uuid, timestamptz, boolean, text),
                          public.ligante_conta_minimo(uuid, numeric) to authenticated;
