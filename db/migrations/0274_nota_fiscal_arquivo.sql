-- 0274: nota fiscal de ligante gravada a partir do arquivo (XML ou PDF): campos do documento, itens e função de gravação tudo-ou-nada.
--
-- O que muda:
--   1. `nota_fiscal` ganha colunas opcionais do documento: chave de acesso, série, modelo, emitente (CNPJ e nome), data de emissão com hora,
--      natureza da operação, valores (produtos, frete, seguro, desconto, outros, ICMS, ICMS ST, IPI, PIS, COFINS, total), transporte
--      (modalidade do frete, transportador, placa, UF, pesos, volumes), `origem` (`manual`, `xml` ou `pdf`; padrão `manual`) e o resumo
--      `sha256` do arquivo. Os `check` conferem só o formato (chave com 44 dígitos, CNPJ com 14, resumo com 64 hexadecimais); o banco não
--      calcula dígito verificador nem confere regra do leiaute da nota: isso é do aplicativo.
--   2. `nota_fiscal_item`: itens da nota. Mesmas políticas da nota (quem vê e quem grava), mesma auditoria e mesma trava de obra parada.
--      Apaga junto com a nota. Cliente e obra do item são os da nota (chave estrangeira composta).
--   3. Repetição: a chave de acesso é única no cliente quando existe. A regra `uq_nf_obra_numero` passa de `(obra_id, numero)` para
--      `(obra_id, numero, CNPJ do emitente ou vazio)`: duas empresas com o mesmo número de nota não se bloqueiam mais; a nota digitada sem
--      CNPJ se comporta como antes.
--   4. `nota_fiscal_gravar_arquivo(p jsonb) returns uuid` (`security invoker`: valem as políticas de quem chama): `p.acao = 'criar'` grava a
--      nota e os itens; `p.acao = 'completar'` preenche só o campo que a nota existente tem vazio e acrescenta os itens. Tudo ou nada. Erros:
--      22023 (entrada inválida), 23505 (nota ou item repetido), 23514 (formato, vindo dos `check`), P0002 (nota não encontrada para
--      quem chama), 42501 (sem permissão) e OB001 (obra pausada ou encerrada, do gatilho da 0263).
--
-- Formato de `p`: `{"acao": "criar"|"completar", "obra_id": uuid (só criar), "nota_id": uuid (só completar), "nota": {colunas da nota}, "itens": [{colunas do item}]}`.
-- Nas colunas da nota entram as do documento e `ligante_id`, `fornecedor_id`, `usina_id`, `tanque_id`, `local_entrega_id`, `numero`, `data_nf`,
-- `data_chegada`, `quantidade_t`, `valor_unitario`, `observacao`, `status`. Cliente, obra, autor e identificador nunca vêm do corpo.
--
-- `vw_nota_fiscal_usina` não muda: o fiscal da usina não vê coluna nova, item nem arquivo.
--
-- Desfazer: apagar a função `nota_fiscal_gravar_arquivo`, a tabela `nota_fiscal_item`, o índice `uq_nf_tenant_chave`, recriar `uq_nf_obra_numero` como
-- `(obra_id, numero)` (só se não houver número repetido na obra), apagar a restrição `nota_fiscal_chave_uk` e as colunas novas de `nota_fiscal`.

-- ---------------------------------------------------------------------------
-- 1. Colunas novas da nota
-- ---------------------------------------------------------------------------
alter table public.nota_fiscal
  add column chave_acesso text,
  add column serie text,
  add column modelo text,
  add column emitente_cnpj text,
  add column emitente_nome text,
  add column data_emissao timestamptz,
  add column natureza_operacao text,
  add column valor_produtos numeric(14,2),
  add column valor_frete numeric(14,2),
  add column valor_seguro numeric(14,2),
  add column valor_desconto numeric(14,2),
  add column valor_outros numeric(14,2),
  add column valor_icms numeric(14,2),
  add column valor_icms_st numeric(14,2),
  add column valor_ipi numeric(14,2),
  add column valor_pis numeric(14,2),
  add column valor_cofins numeric(14,2),
  add column valor_total numeric(14,2),
  add column frete_modalidade text,
  add column transportador_nome text,
  add column transportador_documento text,
  add column veiculo_placa text,
  add column veiculo_uf text,
  add column peso_liquido_kg numeric(14,3),
  add column peso_bruto_kg numeric(14,3),
  add column volumes numeric(14,3),
  add column origem text not null default 'manual',
  add column arquivo_sha256 text,
  add constraint nota_fiscal_chave_acesso_check check (chave_acesso ~ '^[0-9]{44}$'),
  add constraint nota_fiscal_serie_check check (serie is null or (btrim(serie) <> '' and char_length(serie) <= 20)),
  add constraint nota_fiscal_modelo_check check (modelo is null or (btrim(modelo) <> '' and char_length(modelo) <= 20)),
  add constraint nota_fiscal_emitente_cnpj_check check (emitente_cnpj ~ '^[0-9]{14}$'),
  add constraint nota_fiscal_emitente_nome_check check (emitente_nome is null or (btrim(emitente_nome) <> '' and char_length(emitente_nome) <= 300)),
  add constraint nota_fiscal_natureza_operacao_check check (natureza_operacao is null or (btrim(natureza_operacao) <> '' and char_length(natureza_operacao) <= 300)),
  add constraint nota_fiscal_valores_check check (
    coalesce(valor_produtos, 0) >= 0 and coalesce(valor_frete, 0) >= 0 and coalesce(valor_seguro, 0) >= 0 and coalesce(valor_desconto, 0) >= 0
    and coalesce(valor_outros, 0) >= 0 and coalesce(valor_icms, 0) >= 0 and coalesce(valor_icms_st, 0) >= 0 and coalesce(valor_ipi, 0) >= 0
    and coalesce(valor_pis, 0) >= 0 and coalesce(valor_cofins, 0) >= 0 and coalesce(valor_total, 0) >= 0),
  add constraint nota_fiscal_frete_modalidade_check check (frete_modalidade is null or (btrim(frete_modalidade) <> '' and char_length(frete_modalidade) <= 60)),
  add constraint nota_fiscal_transportador_nome_check check (transportador_nome is null or (btrim(transportador_nome) <> '' and char_length(transportador_nome) <= 300)),
  add constraint nota_fiscal_transportador_documento_check check (transportador_documento ~ '^([0-9]{11}|[0-9]{14})$'),
  add constraint nota_fiscal_veiculo_placa_check check (veiculo_placa is null or (btrim(veiculo_placa) <> '' and char_length(veiculo_placa) <= 10)),
  add constraint nota_fiscal_veiculo_uf_check check (veiculo_uf ~ '^[A-Z]{2}$'),
  add constraint nota_fiscal_pesos_check check (coalesce(peso_liquido_kg, 0) >= 0 and coalesce(peso_bruto_kg, 0) >= 0 and coalesce(volumes, 0) >= 0),
  add constraint nota_fiscal_origem_check check (origem in ('manual', 'xml', 'pdf')),
  add constraint nota_fiscal_arquivo_sha256_check check (arquivo_sha256 ~ '^[0-9a-f]{64}$'),
  add constraint nota_fiscal_chave_uk unique (id, tenant_id, obra_id);

comment on column public.nota_fiscal.chave_acesso is 'Chave de acesso do documento (44 dígitos), quando a nota veio de arquivo. Única no cliente. 0274.';
comment on column public.nota_fiscal.origem is 'Como a nota nasceu: manual (digitada), xml ou pdf (lida de arquivo). 0274.';
comment on column public.nota_fiscal.arquivo_sha256 is 'Resumo sha256 (hexadecimal) do arquivo original guardado como anexo da nota. 0274.';

-- ---------------------------------------------------------------------------
-- 2. Repetição
-- ---------------------------------------------------------------------------
create unique index uq_nf_tenant_chave on public.nota_fiscal (tenant_id, chave_acesso) where chave_acesso is not null;

drop index public.uq_nf_obra_numero;
create unique index uq_nf_obra_numero on public.nota_fiscal (obra_id, numero, (coalesce(emitente_cnpj, '')));

-- ---------------------------------------------------------------------------
-- 3. Itens
-- ---------------------------------------------------------------------------
create table public.nota_fiscal_item (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenant(id) on delete cascade,
  obra_id uuid not null,
  nota_fiscal_id uuid not null,
  numero_item integer not null,
  codigo text,
  descricao text,
  ncm text,
  cfop text,
  unidade text,
  quantidade numeric(20,10),
  valor_unitario numeric(20,10),
  valor_total numeric(14,2),
  valor_icms numeric(14,2),
  valor_ipi numeric(14,2),
  valor_pis numeric(14,2),
  valor_cofins numeric(14,2),
  constraint nota_fiscal_item_nota_fk foreign key (nota_fiscal_id, tenant_id, obra_id)
    references public.nota_fiscal (id, tenant_id, obra_id) on delete cascade,
  constraint nota_fiscal_item_numero_uk unique (nota_fiscal_id, numero_item),
  constraint nota_fiscal_item_numero_check check (numero_item > 0),
  constraint nota_fiscal_item_codigo_check check (codigo is null or (btrim(codigo) <> '' and char_length(codigo) <= 60)),
  constraint nota_fiscal_item_descricao_check check (descricao is null or (btrim(descricao) <> '' and char_length(descricao) <= 500)),
  constraint nota_fiscal_item_ncm_check check (ncm is null or (btrim(ncm) <> '' and char_length(ncm) <= 20)),
  constraint nota_fiscal_item_cfop_check check (cfop is null or (btrim(cfop) <> '' and char_length(cfop) <= 20)),
  constraint nota_fiscal_item_unidade_check check (unidade is null or (btrim(unidade) <> '' and char_length(unidade) <= 20)),
  constraint nota_fiscal_item_valores_check check (
    coalesce(quantidade, 0) >= 0 and coalesce(valor_unitario, 0) >= 0 and coalesce(valor_total, 0) >= 0
    and coalesce(valor_icms, 0) >= 0 and coalesce(valor_ipi, 0) >= 0 and coalesce(valor_pis, 0) >= 0 and coalesce(valor_cofins, 0) >= 0)
);
create index ix_nota_fiscal_item_tenant on public.nota_fiscal_item (tenant_id);
create index ix_nota_fiscal_item_obra on public.nota_fiscal_item (obra_id);
comment on table public.nota_fiscal_item is
  'Itens da nota fiscal de ligante lida de arquivo. Mesmas regras de acesso da nota; apaga junto com ela. 0274.';

create trigger trg_audit_nota_fiscal_item after insert or delete or update on public.nota_fiscal_item
    for each row execute function public.fn_auditoria();
-- O nome começa por "0" para responder antes das outras regras da tabela (igual à 0263).
create trigger trg_0_obra_parada before insert on public.nota_fiscal_item
    for each row execute function public.fn_obra_parada_recusa();

alter table public.nota_fiscal_item enable row level security;
revoke all on table public.nota_fiscal_item from public, anon, authenticated;
grant select, insert, update, delete on table public.nota_fiscal_item to authenticated;
grant all on table public.nota_fiscal_item to service_role;

-- Mesmas políticas da nota: ver exige a obra e, restritiva, o papel que vê relatórios (0248); gravar exige a obra e, restritiva, o papel que escreve (leitor não grava).
create policy nfi_select on public.nota_fiscal_item for select
  using (tenant_id = (select public.current_tenant_id()) and obra_id in (select public.user_obra_ids()));
create policy nfi_write on public.nota_fiscal_item
  using (tenant_id = (select public.current_tenant_id()) and obra_id in (select public.user_obra_ids()))
  with check (tenant_id = (select public.current_tenant_id()) and obra_id in (select public.user_obra_ids()));
create policy so_quem_ve_relatorios on public.nota_fiscal_item as restrictive for select to authenticated
  using (obra_id in (select public.pode_ver_relatorios_obra_ids()));
create policy laboratorio_sem_leitura on public.nota_fiscal_item as restrictive for select to authenticated
  using (not (select public.eh_so_laboratorio()));
create policy leitor_sem_escrita_ins on public.nota_fiscal_item as restrictive for insert to authenticated
  with check (obra_id in (select public.pode_escrever_obra_ids()));
create policy leitor_sem_escrita_upd on public.nota_fiscal_item as restrictive for update to authenticated
  using (obra_id in (select public.pode_escrever_obra_ids())) with check (obra_id in (select public.pode_escrever_obra_ids()));
create policy leitor_sem_escrita_del on public.nota_fiscal_item as restrictive for delete to authenticated
  using (obra_id in (select public.pode_escrever_obra_ids()));

-- ---------------------------------------------------------------------------
-- 4. Gravação tudo-ou-nada
-- ---------------------------------------------------------------------------
create function public.nota_fiscal_gravar_arquivo(p jsonb) returns uuid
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
        frete_modalidade, transportador_nome, transportador_documento, veiculo_placa, veiculo_uf, peso_liquido_kg, peso_bruto_kg, volumes, origem, arquivo_sha256)
      values (
        v_tenant, v_obra, r.ligante_id, r.fornecedor_id, r.usina_id, r.tanque_id, r.local_entrega_id, r.numero, r.data_nf, r.data_chegada, r.quantidade_t, r.valor_unitario, r.observacao,
        coalesce(r.status, 'rascunho'), auth.uid(),
        r.chave_acesso, r.serie, r.modelo, r.emitente_cnpj, r.emitente_nome, r.data_emissao, r.natureza_operacao,
        r.valor_produtos, r.valor_frete, r.valor_seguro, r.valor_desconto, r.valor_outros, r.valor_icms, r.valor_icms_st, r.valor_ipi, r.valor_pis, r.valor_cofins, r.valor_total,
        r.frete_modalidade, r.transportador_nome, r.transportador_documento, r.veiculo_placa, r.veiculo_uf, r.peso_liquido_kg, r.peso_bruto_kg, r.volumes,
        coalesce(r.origem, 'manual'), r.arquivo_sha256)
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
        volumes = coalesce(x.volumes, r.volumes), arquivo_sha256 = coalesce(x.arquivo_sha256, r.arquivo_sha256)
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
  'Grava a nota de ligante lida de arquivo, com itens, ou completa a existente (só campo vazio). Tudo ou nada; valem as políticas de quem chama. 0274.';
revoke all on function public.nota_fiscal_gravar_arquivo(jsonb) from public, anon;
grant execute on function public.nota_fiscal_gravar_arquivo(jsonb) to authenticated, service_role;
