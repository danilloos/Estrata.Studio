-- 0275: nota fiscal de ligante ligada ao pedido, fornecedor homologado e CNPJ aceito como destinatário.
--
-- Decisão do dono: a nota fiscal de ligante só grava se o fornecedor for homologado pelo administrador do cliente, se estiver ligada a um pedido em aberto desse fornecedor
-- e, na nota por arquivo, se o CNPJ do destinatário for um CNPJ aceito do cliente. Ao gravar, a nota já cria a entrega "a caminho" do pedido.
--
-- O que muda:
--   1. `fornecedor.homologado_ligante` (padrão `true`: os fornecedores que já existem ficam homologados; vale para ligante e emulsão, porque `fornecedor` também guarda
--      proprietário de jazida). Gatilho `trg_fornecedor_homologacao_guarda`: só o administrador do cliente (`is_tenant_admin()`) muda a marca (42501 para os outros);
--      quem não é administrador cria fornecedor sempre desmarcado; o dono do banco passa (mesmo teste da 0232, por `pg_class.relowner`).
--   2. `tenant_cnpj_aceito`: CNPJ (14 dígitos) e razão social aceitos como destinatário, por cliente. Todos leem (menos o laboratório); só o administrador inclui e apaga
--      (sem `update`: mudar a razão social é apagar e incluir). A migration semeia com o CNPJ do cadastro do cliente (`tenant.cnpj`, só dígitos, se tiver 14) e o nome do cliente como
--      razão social; o gatilho `trg_tenant_cnpj_aceito_semente` faz o mesmo para cliente criado depois.
--   3. `nota_fiscal.destinatario_cnpj` e `nota_fiscal.destinatario_nome`. `nota_fiscal_gravar_arquivo` (0274) passa a gravá-los (e a completá-los); o resto do corpo é o da 0274.
--   4. `ligante_entrega_da_nota(p_pedido, p_nota)` (`security definer`): cria a entrega a caminho com a nota ligada. Refaz papel, pedido, fornecedor e nota.
--   5. `nota_fiscal_gravar_com_pedido(p jsonb)` (`security invoker`): confere pedido, fornecedor, emitente, tanque e destinatário, grava a nota por `nota_fiscal_gravar_arquivo` e
--      chama `ligante_entrega_da_nota`, tudo na mesma transação. Usina, ligante e fornecedor da nota vêm do pedido. Completar nota antiga não exige pedido e não cria entrega.
--   6. `ligante_pedido_criar` recusa fornecedor não homologado.
--   7. `fn_ligante_recebimento_grava`: a chegada de uma entrega que tem nota ligada MANTÉM a nota. Antes (0249), `p_nota_id` nulo desligava a nota da entrega; agora
--      `coalesce(p_nota_id, nota da entrega)`. Com nota, número ou série digitados diferentes dos da nota são recusados (23514). Sem nota ligada, nada muda.
--
-- Pedido em aberto = não encerrado e recebido confirmado (último registro não anulado de cada entrega não cancelada) menor que a quantidade pedida. Pedido com caminhão a caminho
-- continua em aberto. A nota e o pedido são da mesma obra. Quantidade da nota acima do que falta no pedido não é recusada aqui (só aviso na tela).
--
-- SQLSTATE das recusas: 22023 entrada inválida · P0002 não encontrado (ou fora do alcance) · 42501 sem papel · 23503 referência inválida · 23505 repetido · 23514 regra de negócio.
--
-- O aplicativo anterior continua funcionando com este banco: `nota_fiscal_gravar_arquivo` e as funções da chegada mantêm a assinatura; o aplicativo antigo só é recusado ao
-- fazer pedido a fornecedor desmarcado (no início todos estão homologados) e a chegada passa a manter a nota da entrega. Ordem de publicação: banco antes do aplicativo.
-- Desfazer: recriar `fn_ligante_recebimento_grava` como na 0255 e `ligante_pedido_criar` como na 0249; apagar `nota_fiscal_gravar_com_pedido`, `ligante_entrega_da_nota`, o gatilho e
-- a função da semente, a tabela `tenant_cnpj_aceito`, o gatilho e a função `fn_fornecedor_homologacao_guarda`; recriar `nota_fiscal_gravar_arquivo` como na 0274; apagar as colunas novas.
-- Teste: C1691 a C1700 de db/tests/rls_isolation_test.sql.

set local lock_timeout = '5s';

-- ---------------------------------------------------------------------------
-- 1. Homologação do fornecedor
-- ---------------------------------------------------------------------------
alter table public.fornecedor add column homologado_ligante boolean not null default true;
comment on column public.fornecedor.homologado_ligante is
  'Fornecedor homologado pelo administrador do cliente para fornecer ligante e emulsão (o cadastro também guarda proprietário de jazida). Só o administrador muda; quem não é administrador cria desmarcado. 0275.';

create function public.fn_fornecedor_homologacao_guarda() returns trigger
    language plpgsql security invoker
    set search_path to ''
    as $$
begin
  -- o dono do banco (operações privilegiadas, restauração, sementes) passa
  if current_user::name = (select pg_catalog.pg_get_userbyid(c.relowner) from pg_catalog.pg_class c where c.oid = tg_relid) then
    return new;
  end if;
  if coalesce(public.is_tenant_admin(), false) then
    return new;
  end if;
  if tg_op = 'INSERT' then
    new.homologado_ligante := false;
    return new;
  end if;
  if new.homologado_ligante is distinct from old.homologado_ligante then
    raise exception 'Só o administrador da empresa muda a homologação do fornecedor de ligante.' using errcode = '42501';
  end if;
  -- Trocar o CNPJ (só os dígitos contam) ou reativar o cadastro não "homologa" outro emitente: a marca cai, sem recusar a edição.
  if old.homologado_ligante and (
       regexp_replace(coalesce(new.cnpj, ''), '[^0-9]', '', 'g') is distinct from regexp_replace(coalesce(old.cnpj, ''), '[^0-9]', '', 'g')
       or (new.ativo and not old.ativo)) then
    new.homologado_ligante := false;
  end if;
  return new;
end $$;
revoke all on function public.fn_fornecedor_homologacao_guarda() from public, anon, authenticated;

create trigger trg_fornecedor_homologacao_guarda before insert or update of homologado_ligante, cnpj, ativo on public.fornecedor
    for each row execute function public.fn_fornecedor_homologacao_guarda();

-- ---------------------------------------------------------------------------
-- 2. CNPJ aceitos como destinatário
-- ---------------------------------------------------------------------------
create table public.tenant_cnpj_aceito (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenant(id) on delete cascade,
  cnpj text not null constraint tenant_cnpj_aceito_cnpj_check check (cnpj ~ '^[0-9]{14}$'),
  razao_social text not null constraint tenant_cnpj_aceito_razao_check check (btrim(razao_social) <> '' and char_length(razao_social) <= 300),
  criado_por uuid default auth.uid() references public.app_user(id) on delete set null,
  criado_em timestamptz not null default now(),
  constraint tenant_cnpj_aceito_uk unique (tenant_id, cnpj)
);
create index ix_tenant_cnpj_aceito_tenant on public.tenant_cnpj_aceito (tenant_id);
create index ix_tenant_cnpj_aceito_criado_por on public.tenant_cnpj_aceito (criado_por);
comment on table public.tenant_cnpj_aceito is
  'CNPJ aceitos como destinatário da nota fiscal de ligante, por cliente. O administrador do cliente mantém a lista em Minha empresa; sem update (mudar a razão social é apagar e incluir). 0275.';

create trigger trg_audit_tenant_cnpj_aceito after insert or delete or update on public.tenant_cnpj_aceito
    for each row execute function public.fn_auditoria();

alter table public.tenant_cnpj_aceito enable row level security;
revoke all on table public.tenant_cnpj_aceito from public, anon, authenticated;
grant select, insert, delete on table public.tenant_cnpj_aceito to authenticated;
grant all on table public.tenant_cnpj_aceito to service_role;

create policy tca_select on public.tenant_cnpj_aceito for select
  using (tenant_id = (select public.current_tenant_id()));
create policy tca_insert on public.tenant_cnpj_aceito for insert
  with check (tenant_id = (select public.current_tenant_id()) and (select public.is_tenant_admin()) and (criado_por is null or criado_por = (select auth.uid())));
create policy tca_delete on public.tenant_cnpj_aceito for delete
  using (tenant_id = (select public.current_tenant_id()) and (select public.is_tenant_admin()));
-- Exigidas pela trava C260 (leitor não grava), como no cadastro de fornecedor; só o administrador grava de fato (tca_insert, tca_delete).
create policy leitor_sem_escrita_ins on public.tenant_cnpj_aceito as restrictive for insert to authenticated with check ((select public.pode_escrever_tenant()));
create policy leitor_sem_escrita_upd on public.tenant_cnpj_aceito as restrictive for update to authenticated
  using ((select public.pode_escrever_tenant())) with check ((select public.pode_escrever_tenant()));
create policy leitor_sem_escrita_del on public.tenant_cnpj_aceito as restrictive for delete to authenticated using ((select public.pode_escrever_tenant()));
-- Exigida pela trava C1339: o laboratório não lê esta tabela.
create policy laboratorio_sem_leitura on public.tenant_cnpj_aceito as restrictive for select to authenticated
  using (not (select public.eh_so_laboratorio()));

-- Semente: o CNPJ do cadastro do cliente (só dígitos, se tiver 14) com o nome do cliente como razão social.
insert into public.tenant_cnpj_aceito (tenant_id, cnpj, razao_social)
select t.id, regexp_replace(t.cnpj, '\D', '', 'g'), left(btrim(t.nome), 300)
  from public.tenant t
 where regexp_replace(coalesce(t.cnpj, ''), '\D', '', 'g') ~ '^[0-9]{14}$' and btrim(t.nome) <> ''
on conflict do nothing;

create function public.fn_tenant_cnpj_aceito_semente() returns trigger
    language plpgsql security definer
    set search_path to ''
    as $$
begin
  if regexp_replace(coalesce(new.cnpj, ''), '\D', '', 'g') ~ '^[0-9]{14}$' and btrim(new.nome) <> '' then
    insert into public.tenant_cnpj_aceito (tenant_id, cnpj, razao_social)
    values (new.id, regexp_replace(new.cnpj, '\D', '', 'g'), left(btrim(new.nome), 300))
    on conflict do nothing;
  end if;
  return new;
end $$;
revoke all on function public.fn_tenant_cnpj_aceito_semente() from public, anon, authenticated;

create trigger trg_tenant_cnpj_aceito_semente after insert on public.tenant
    for each row execute function public.fn_tenant_cnpj_aceito_semente();

-- ---------------------------------------------------------------------------
-- 3. Destinatário na nota
-- ---------------------------------------------------------------------------
alter table public.nota_fiscal
  add column destinatario_cnpj text,
  add column destinatario_nome text,
  add constraint nota_fiscal_destinatario_cnpj_check check (destinatario_cnpj ~ '^[0-9]{14}$'),
  add constraint nota_fiscal_destinatario_nome_check check (destinatario_nome is null or (btrim(destinatario_nome) <> '' and char_length(destinatario_nome) <= 300));
comment on column public.nota_fiscal.destinatario_cnpj is 'CNPJ do destinatário lido do arquivo da nota (só dígitos). 0275.';
comment on column public.nota_fiscal.destinatario_nome is 'Razão social do destinatário lida do arquivo da nota. 0275.';

-- Corpo da 0274; muda só o destinatário (criar e completar).
create or replace function public.nota_fiscal_gravar_arquivo(p jsonb) returns uuid
    language plpgsql security invoker
    set search_path to ''
    as $$
declare
  v_acao   text;
  v_tenant uuid := public.current_tenant_id();
  v_itens  jsonb;
  r        public.nota_fiscal;
  n        public.nota_fiscal;
  v_obra   uuid;
  v_id     uuid;
  v_const  text;
begin
  if p is null or jsonb_typeof(p) <> 'object' then
    raise exception 'Corpo inválido: esperado um objeto.' using errcode = '22023';
  end if;
  v_acao := p ->> 'acao';
  if v_acao is null or v_acao not in ('criar', 'completar') then
    raise exception 'Ação inválida: use criar ou completar.' using errcode = '22023';
  end if;
  if jsonb_typeof(p -> 'nota') is distinct from 'object' then
    raise exception 'Faltam os dados da nota.' using errcode = '22023';
  end if;
  v_itens := coalesce(p -> 'itens', '[]'::jsonb);
  if jsonb_typeof(v_itens) <> 'array' then
    raise exception 'Os itens devem ser uma lista.' using errcode = '22023';
  end if;
  if v_tenant is null then
    raise exception 'Sem permissão.' using errcode = '42501';
  end if;
  r := jsonb_populate_record(null::public.nota_fiscal, p -> 'nota');

  begin
    if v_acao = 'criar' then
      v_obra := nullif(p ->> 'obra_id', '')::uuid;
      if v_obra is null then
        raise exception 'Falta a obra.' using errcode = '22023';
      end if;
      insert into public.nota_fiscal (
        tenant_id, obra_id, ligante_id, fornecedor_id, usina_id, tanque_id, local_entrega_id, numero, data_nf, data_chegada, quantidade_t, valor_unitario, observacao, status, criado_por,
        chave_acesso, serie, modelo, emitente_cnpj, emitente_nome, data_emissao, natureza_operacao,
        valor_produtos, valor_frete, valor_seguro, valor_desconto, valor_outros, valor_icms, valor_icms_st, valor_ipi, valor_pis, valor_cofins, valor_total,
        frete_modalidade, transportador_nome, transportador_documento, veiculo_placa, veiculo_uf, peso_liquido_kg, peso_bruto_kg, volumes, origem, arquivo_sha256,
        destinatario_cnpj, destinatario_nome, ensaios)
      values (
        v_tenant, v_obra, r.ligante_id, r.fornecedor_id, r.usina_id, r.tanque_id, r.local_entrega_id, r.numero, r.data_nf, r.data_chegada, r.quantidade_t, r.valor_unitario, r.observacao,
        coalesce(r.status, 'rascunho'), auth.uid(),
        r.chave_acesso, r.serie, r.modelo, r.emitente_cnpj, r.emitente_nome, r.data_emissao, r.natureza_operacao,
        r.valor_produtos, r.valor_frete, r.valor_seguro, r.valor_desconto, r.valor_outros, r.valor_icms, r.valor_icms_st, r.valor_ipi, r.valor_pis, r.valor_cofins, r.valor_total,
        r.frete_modalidade, r.transportador_nome, r.transportador_documento, r.veiculo_placa, r.veiculo_uf, r.peso_liquido_kg, r.peso_bruto_kg, r.volumes,
        coalesce(r.origem, 'manual'), r.arquivo_sha256,
        r.destinatario_cnpj, r.destinatario_nome, r.ensaios)
      returning id into v_id;
    else
      v_id := nullif(p ->> 'nota_id', '')::uuid;
      if v_id is null then
        raise exception 'Falta a nota a completar.' using errcode = '22023';
      end if;
      select * into n from public.nota_fiscal where id = v_id and tenant_id = v_tenant for update;
      if not found then
        raise exception 'Nota não encontrada.' using errcode = 'P0002';
      end if;
      v_obra := n.obra_id;
      -- Só o campo vazio recebe valor. Número, data, quantidade, ligante, status e origem ficam como estão.
      update public.nota_fiscal x set
        fornecedor_id = coalesce(x.fornecedor_id, r.fornecedor_id), usina_id = coalesce(x.usina_id, r.usina_id), tanque_id = coalesce(x.tanque_id, r.tanque_id),
        local_entrega_id = coalesce(x.local_entrega_id, r.local_entrega_id), valor_unitario = coalesce(x.valor_unitario, r.valor_unitario),
        chave_acesso = coalesce(x.chave_acesso, r.chave_acesso), serie = coalesce(x.serie, r.serie), modelo = coalesce(x.modelo, r.modelo),
        emitente_cnpj = coalesce(x.emitente_cnpj, r.emitente_cnpj), emitente_nome = coalesce(x.emitente_nome, r.emitente_nome),
        data_emissao = coalesce(x.data_emissao, r.data_emissao), natureza_operacao = coalesce(x.natureza_operacao, r.natureza_operacao),
        valor_produtos = coalesce(x.valor_produtos, r.valor_produtos), valor_frete = coalesce(x.valor_frete, r.valor_frete), valor_seguro = coalesce(x.valor_seguro, r.valor_seguro),
        valor_desconto = coalesce(x.valor_desconto, r.valor_desconto), valor_outros = coalesce(x.valor_outros, r.valor_outros), valor_icms = coalesce(x.valor_icms, r.valor_icms),
        valor_icms_st = coalesce(x.valor_icms_st, r.valor_icms_st), valor_ipi = coalesce(x.valor_ipi, r.valor_ipi), valor_pis = coalesce(x.valor_pis, r.valor_pis),
        valor_cofins = coalesce(x.valor_cofins, r.valor_cofins), valor_total = coalesce(x.valor_total, r.valor_total),
        frete_modalidade = coalesce(x.frete_modalidade, r.frete_modalidade), transportador_nome = coalesce(x.transportador_nome, r.transportador_nome),
        transportador_documento = coalesce(x.transportador_documento, r.transportador_documento), veiculo_placa = coalesce(x.veiculo_placa, r.veiculo_placa),
        veiculo_uf = coalesce(x.veiculo_uf, r.veiculo_uf), peso_liquido_kg = coalesce(x.peso_liquido_kg, r.peso_liquido_kg), peso_bruto_kg = coalesce(x.peso_bruto_kg, r.peso_bruto_kg),
        volumes = coalesce(x.volumes, r.volumes), arquivo_sha256 = coalesce(x.arquivo_sha256, r.arquivo_sha256),
        destinatario_cnpj = coalesce(x.destinatario_cnpj, r.destinatario_cnpj), destinatario_nome = coalesce(x.destinatario_nome, r.destinatario_nome),
        ensaios = coalesce(x.ensaios, r.ensaios)
       where x.id = v_id;
    end if;

    insert into public.nota_fiscal_item (tenant_id, obra_id, nota_fiscal_id, numero_item, codigo, descricao, ncm, cfop, unidade, quantidade, valor_unitario, valor_total, valor_icms, valor_ipi, valor_pis, valor_cofins)
    select v_tenant, v_obra, v_id, i.numero_item, i.codigo, i.descricao, i.ncm, i.cfop, i.unidade, i.quantidade, i.valor_unitario, i.valor_total, i.valor_icms, i.valor_ipi, i.valor_pis, i.valor_cofins
      from jsonb_populate_recordset(null::public.nota_fiscal_item, v_itens) i;
  exception when unique_violation then
    get stacked diagnostics v_const = constraint_name;
    if v_const like 'nota_fiscal_item%' then
      raise exception 'Item repetido na nota.' using errcode = '23505';
    end if;
    raise exception 'Nota repetida: a chave de acesso, ou o número com o CNPJ do emitente, já existe.' using errcode = '23505';
  end;
  return v_id;
end $$;

comment on function public.nota_fiscal_gravar_arquivo(jsonb) is
  'Grava a nota de ligante lida de arquivo, com itens, ou completa a existente (só campo vazio), inclusive o destinatário. Tudo ou nada; valem as políticas de quem chama. 0274, 0275.';
revoke all on function public.nota_fiscal_gravar_arquivo(jsonb) from public, anon;
grant execute on function public.nota_fiscal_gravar_arquivo(jsonb) to authenticated, service_role;

-- ---------------------------------------------------------------------------
-- 4. Entrega a caminho criada pela nota
-- ---------------------------------------------------------------------------
-- Papel igual ao de `ligante_entrega_despachar`: gestor da usina ou quem escreve em obra ligada à usina. Refaz pedido, fornecedor e nota: quem chama não precisa ler a conta.
create function public.ligante_entrega_da_nota(p_pedido uuid, p_nota uuid) returns uuid
    language plpgsql security definer
    set search_path to ''
    as $$
declare
  v_tenant uuid := (select public.current_tenant_id());
  p public.ligante_pedido;
  c public.ligante_conta;
  n public.nota_fiscal;
  f public.fornecedor;
  v_recebido numeric;
  v_id uuid;
begin
  select p0.* into p from public.ligante_pedido p0
   where p0.id = p_pedido and p0.tenant_id = v_tenant and p0.conta_id in (select public.ligante_conta_ids());
  if not found then
    raise exception 'Pedido não encontrado.' using errcode = 'P0002';
  end if;
  select * into c from public.ligante_conta where id = p.conta_id;
  if not (coalesce(public.pode_gerir_ligante(c.usina_id), false) or exists (
            select 1 from public.usina_obra uo where uo.usina_id = c.usina_id and uo.tenant_id = c.tenant_id and public.pode_escrever_obra(uo.obra_id))) then
    raise exception 'Só o gestor ou o operador liga a nota ao pedido.' using errcode = '42501';
  end if;
  perform 1 from public.ligante_conta where id = c.id for update;
  select * into p from public.ligante_pedido where id = p.id;
  if p.encerrado_em is not null then
    raise exception 'Este pedido está encerrado. Escolha outro pedido ou fale com o gestor.' using errcode = '23514';
  end if;
  select coalesce(sum(r.peso_t), 0) into v_recebido
    from public.ligante_entrega e
    join lateral (select x.peso_t, x.anulado from public.ligante_recebimento x where x.entrega_id = e.id order by x.numero desc limit 1) r on not r.anulado
   where e.pedido_id = p.id and e.cancelada_em is null;
  if v_recebido >= p.quantidade_t then
    raise exception 'Este pedido já foi recebido por completo. Escolha outro pedido ou peça ao gestor um pedido novo.' using errcode = '23514';
  end if;
  select * into f from public.fornecedor where id = p.fornecedor_id and tenant_id = v_tenant;
  if not found or not f.ativo or not f.homologado_ligante then
    raise exception 'O fornecedor deste pedido não está homologado para ligante. Fale com o administrador da empresa.' using errcode = '23514';
  end if;
  -- A nota tem de ter nascido nesta transação (criado_em = now()): só nota_fiscal_gravar_com_pedido passa por aqui, depois de conferir emitente e destinatário.
  select * into n from public.nota_fiscal where id = p_nota and tenant_id = v_tenant and public.pode_escrever_obra(obra_id) and criado_em = now();
  if not found then
    raise exception 'Nota não encontrada.' using errcode = 'P0002';
  end if;
  if n.obra_id <> p.obra_id or n.usina_id is distinct from c.usina_id or n.ligante_id <> c.ligante_id or n.fornecedor_id is distinct from p.fornecedor_id then
    raise exception 'A nota precisa ser da mesma obra, usina, ligante e fornecedor do pedido.' using errcode = '23503';
  end if;
  if exists (select 1 from public.ligante_entrega x where x.nota_fiscal_id = n.id and x.cancelada_em is null) then
    raise exception 'Esta nota já está ligada a outra entrega.' using errcode = '23505';
  end if;
  insert into public.ligante_entrega (tenant_id, conta_id, pedido_id, fornecedor_id, prevista_t, nota_fiscal_id, criado_por)
  values (c.tenant_id, c.id, p.id, p.fornecedor_id, n.quantidade_t, n.id, auth.uid())
  returning id into v_id;
  return v_id;
end $$;
revoke all on function public.ligante_entrega_da_nota(uuid, uuid) from public, anon;
grant execute on function public.ligante_entrega_da_nota(uuid, uuid) to authenticated, service_role;
comment on function public.ligante_entrega_da_nota(uuid, uuid) is
  'Cria a entrega a caminho de um pedido em aberto com a nota ligada (previsão = quantidade da nota). Gestor da usina ou quem escreve em obra ligada a ela. 0275.';

-- ---------------------------------------------------------------------------
-- 5. Gravar a nota com o pedido
-- ---------------------------------------------------------------------------
-- Formato de `p`: o da 0274 mais `pedido_id` (só no criar) e, em `nota`, `destinatario_cnpj` e `destinatario_nome`. Usina, ligante e fornecedor da nota vêm do pedido.
create function public.nota_fiscal_gravar_com_pedido(p jsonb) returns uuid
    language plpgsql security invoker
    set search_path to ''
    as $$
declare
  v_acao    text;
  v_tenant  uuid := public.current_tenant_id();
  v_nota    jsonb;
  v_itens   jsonb;
  v_corpo   jsonb;
  v_pedido  uuid;
  v_obra    uuid;
  v_id      uuid;
  v_emit    text := null;
  v_dest    text;
  v_tanque  uuid;
  v_recebido numeric;
  ped       public.ligante_pedido;
  c         public.ligante_conta;
  f         public.fornecedor;
  t         public.tanque_ligante;
  e         public.ligante_entrega;
begin
  if p is null or jsonb_typeof(p) <> 'object' then
    raise exception 'Corpo inválido: esperado um objeto.' using errcode = '22023';
  end if;
  v_acao := p ->> 'acao';
  if v_acao is null or v_acao not in ('criar', 'completar') then
    raise exception 'Ação inválida: use criar ou completar.' using errcode = '22023';
  end if;
  if jsonb_typeof(p -> 'nota') is distinct from 'object' then
    raise exception 'Faltam os dados da nota.' using errcode = '22023';
  end if;
  v_itens := coalesce(p -> 'itens', '[]'::jsonb);
  if jsonb_typeof(v_itens) <> 'array' then
    raise exception 'Os itens devem ser uma lista.' using errcode = '22023';
  end if;
  if v_tenant is null then
    raise exception 'Sem permissão.' using errcode = '42501';
  end if;
  v_nota := p -> 'nota';
  v_emit := nullif(v_nota ->> 'emitente_cnpj', '');
  v_dest := nullif(v_nota ->> 'destinatario_cnpj', '');

  if v_acao = 'criar' then
    v_pedido := nullif(p ->> 'pedido_id', '')::uuid;
    if v_pedido is null then
      raise exception 'Escolha o pedido de ligante desta nota.' using errcode = '22023';
    end if;
    v_obra := nullif(p ->> 'obra_id', '')::uuid;
    if v_obra is null then
      raise exception 'Falta a obra.' using errcode = '22023';
    end if;
    select * into ped from public.ligante_pedido where id = v_pedido;
    if not found then
      raise exception 'Pedido não encontrado.' using errcode = 'P0002';
    end if;
    if v_obra <> ped.obra_id then
      raise exception 'O pedido escolhido é de outra obra.' using errcode = '22023';
    end if;
    select * into c from public.ligante_conta where id = ped.conta_id;
    if ped.encerrado_em is not null then
      raise exception 'Este pedido está encerrado. Escolha outro pedido ou fale com o gestor.' using errcode = '23514';
    end if;
    select coalesce(sum(r.peso_t), 0) into v_recebido
      from public.ligante_entrega x
      join lateral (select y.peso_t, y.anulado from public.ligante_recebimento y where y.entrega_id = x.id order by y.numero desc limit 1) r on not r.anulado
     where x.pedido_id = ped.id and x.cancelada_em is null;
    if v_recebido >= ped.quantidade_t then
      raise exception 'Este pedido já foi recebido por completo. Escolha outro pedido ou peça ao gestor um pedido novo.' using errcode = '23514';
    end if;
    select * into f from public.fornecedor where id = ped.fornecedor_id;
    if not found or not f.ativo or not f.homologado_ligante then
      raise exception 'O fornecedor deste pedido não está homologado para ligante. Fale com o administrador da empresa.' using errcode = '23514';
    end if;
    if v_emit is not null and nullif(regexp_replace(coalesce(f.cnpj, ''), '\D', '', 'g'), '') is not null
       and regexp_replace(f.cnpj, '\D', '', 'g') <> v_emit then
      raise exception 'O CNPJ do emitente não é o do fornecedor do pedido.' using errcode = '23514';
    end if;
    v_tanque := nullif(v_nota ->> 'tanque_id', '')::uuid;
    if v_tanque is not null then
      select * into t from public.tanque_ligante where id = v_tanque;
      if not found or t.usina_id <> c.usina_id or t.ligante_id <> c.ligante_id then
        raise exception 'O tanque precisa ser da usina e do ligante do pedido.' using errcode = '23503';
      end if;
    end if;
  else
    v_id := nullif(p ->> 'nota_id', '')::uuid;
    -- Nota já ligada a uma entrega: o emitente do arquivo tem de ser o fornecedor dessa entrega.
    if v_id is not null and v_emit is not null then
      select * into e from public.ligante_entrega where nota_fiscal_id = v_id and cancelada_em is null;
      if found then
        select * into f from public.fornecedor where id = e.fornecedor_id;
        if found and nullif(regexp_replace(coalesce(f.cnpj, ''), '\D', '', 'g'), '') is not null and regexp_replace(f.cnpj, '\D', '', 'g') <> v_emit then
          raise exception 'O CNPJ do emitente não é o do fornecedor do pedido.' using errcode = '23514';
        end if;
      end if;
    end if;
  end if;

  -- Destinatário (criar e completar): o XML traz sempre; o que vier tem de estar na lista do cliente.
  if coalesce(v_nota ->> 'origem', '') = 'xml' and v_dest is null then
    raise exception 'Falta o CNPJ do destinatário da nota.' using errcode = '22023';
  end if;
  if v_dest is not null then
    if not exists (select 1 from public.tenant_cnpj_aceito a where a.tenant_id = v_tenant) then
      raise exception 'A empresa ainda não tem CNPJ aceito como destinatário. Peça ao administrador para cadastrar em Minha empresa.' using errcode = '23514';
    end if;
    if not exists (select 1 from public.tenant_cnpj_aceito a where a.tenant_id = v_tenant and a.cnpj = v_dest) then
      raise exception 'O CNPJ do destinatário não está na lista de CNPJ aceitos da empresa.' using errcode = '23514';
    end if;
  end if;

  if v_acao = 'criar' then
    v_corpo := jsonb_build_object('acao', 'criar', 'obra_id', v_obra,
      'nota', v_nota || jsonb_build_object('fornecedor_id', ped.fornecedor_id, 'usina_id', c.usina_id, 'ligante_id', c.ligante_id), 'itens', v_itens);
    v_id := public.nota_fiscal_gravar_arquivo(v_corpo);
    perform public.ligante_entrega_da_nota(ped.id, v_id);
  else
    v_corpo := jsonb_build_object('acao', 'completar', 'nota_id', p ->> 'nota_id', 'nota', v_nota, 'itens', v_itens);
    v_id := public.nota_fiscal_gravar_arquivo(v_corpo);
  end if;
  return v_id;
end $$;
revoke all on function public.nota_fiscal_gravar_com_pedido(jsonb) from public, anon;
grant execute on function public.nota_fiscal_gravar_com_pedido(jsonb) to authenticated, service_role;
comment on function public.nota_fiscal_gravar_com_pedido(jsonb) is
  'Grava a nota de ligante ligada a um pedido em aberto do fornecedor homologado, confere emitente e destinatário e cria a entrega a caminho, tudo numa transação. Completar não exige pedido. Valem as políticas de quem chama. 0275.';

-- ---------------------------------------------------------------------------
-- 6. Pedido só a fornecedor homologado
-- ---------------------------------------------------------------------------
-- Corpo da 0249; muda só a conferência de homologação, logo depois da do fornecedor ativo.
create or replace function public.ligante_pedido_criar(p_usina uuid, p_ligante uuid, p_obra uuid, p_fornecedor uuid, p_t numeric, p_previsto date, p_obs text) returns uuid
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
  if not exists (select 1 from public.fornecedor f where f.id = p_fornecedor and f.tenant_id = v_tenant and f.homologado_ligante) then
    raise exception 'Este fornecedor não está homologado para ligante. Só o administrador da empresa homologa fornecedor.' using errcode = '23514';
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
revoke all on function public.ligante_pedido_criar(uuid, uuid, uuid, uuid, numeric, date, text) from public, anon;
grant execute on function public.ligante_pedido_criar(uuid, uuid, uuid, uuid, numeric, date, text) to authenticated;

-- ---------------------------------------------------------------------------
-- 7. A chegada mantém a nota da entrega
-- ---------------------------------------------------------------------------
-- Corpo da 0255; mudam duas coisas: fora da anulação, a nota vale `coalesce(p_nota_id, nota da entrega)` (a 0249 dizia "nota_id nulo desliga a nota"; isso acabou),
-- e, com nota, a série digitada tem de ser a da nota (o número já era conferido).
create or replace function public.fn_ligante_recebimento_grava(p_entrega uuid, p_peso numeric, p_nota_numero text, p_nota_id uuid, p_tanque uuid, p_chegou_em timestamptz,
                                                               p_anular boolean, p_motivo text, p_densidade numeric, p_serie text) returns uuid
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
  v_densidade numeric := p_densidade;
  v_serie text := nullif(btrim(p_serie), '');
  v_id uuid;
begin
  select * into e from public.ligante_entrega where id = p_entrega;
  select * into c from public.ligante_conta where id = e.conta_id;
  select * into ult from public.ligante_recebimento where entrega_id = e.id order by numero desc limit 1;

  if p_anular then
    v_peso := 0; v_num := ult.nota_numero; v_chegou := ult.chegou_em; v_tanque := ult.tanque_id; v_nota := e.nota_fiscal_id; v_densidade := ult.densidade_20_kgm3; v_serie := ult.nota_serie;
  else
    v_nota := coalesce(p_nota_id, e.nota_fiscal_id);
    -- Entrega que já tem nota não troca de nota na chegada (a nota ligada passou pelas conferências de emitente e destinatário). Entrega sem nota segue aceitando p_nota_id (0255).
    if e.nota_fiscal_id is not null and v_nota <> e.nota_fiscal_id then
      raise exception 'A nota precisa ser da mesma usina, do mesmo ligante e do mesmo fornecedor da entrega.' using errcode = '23503';
    end if;
    if v_peso is null or v_peso <= 0 then
      raise exception 'O peso recebido deve ser maior que zero.' using errcode = '23514';
    end if;
    if v_peso >= 10000000 then
      raise exception 'Peso fora do limite.' using errcode = '23514';
    end if;
    if v_densidade < 900 or v_densidade > 1100 then
      raise exception 'A densidade a 20 °C deve ficar entre 900 e 1.100 kg/m³.' using errcode = '23514';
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
      if v_serie is not null and n.serie is not null and public.fn_ligante_serie_chave(v_serie) <> public.fn_ligante_serie_chave(n.serie) then
        raise exception 'A série digitada não é a da nota ligada a esta entrega.' using errcode = '23514';
      end if;
      v_num := btrim(n.numero);
      v_serie := coalesce(v_serie, n.serie);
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
    if char_length(v_serie) > 10 then
      raise exception 'A série da nota pode ter até 10 caracteres.' using errcode = '23514';
    end if;
    -- Mesmo fornecedor, número e série na mesma usina (de qualquer ligante): só uma chegada confirmada. Série não informada em uma das duas conta como a mesma nota.
    if exists (
      select 1
        from public.ligante_entrega x
        join public.ligante_conta cx on cx.id = x.conta_id
        join lateral (select r.* from public.ligante_recebimento r where r.entrega_id = x.id order by r.numero desc limit 1) u on true
       where cx.usina_id = c.usina_id and x.fornecedor_id = e.fornecedor_id and x.id <> e.id and x.cancelada_em is null
         and not u.anulado and public.fn_ligante_nota_chave(u.nota_numero) = public.fn_ligante_nota_chave(v_num)
         and (u.nota_serie is null or v_serie is null or public.fn_ligante_serie_chave(u.nota_serie) = public.fn_ligante_serie_chave(v_serie))) then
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

  insert into public.ligante_recebimento (tenant_id, entrega_id, peso_t, anulado, nota_numero, tanque_id, chegou_em, motivo_correcao, registrado_por, densidade_20_kgm3, nota_serie)
  values (c.tenant_id, e.id, v_peso, coalesce(p_anular, false), v_num, v_tanque, v_chegou, nullif(btrim(p_motivo), ''), auth.uid(), v_densidade, v_serie)
  returning id into v_id;
  if e.nota_fiscal_id is distinct from v_nota then
    update public.ligante_entrega set nota_fiscal_id = v_nota where id = e.id;
  end if;
  return v_id;
end $$;
revoke all on function public.fn_ligante_recebimento_grava(uuid, numeric, text, uuid, uuid, timestamptz, boolean, text, numeric, text) from public, anon, authenticated;
