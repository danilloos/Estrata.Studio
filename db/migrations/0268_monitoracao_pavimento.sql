-- 0268: campanhas de monitoração do pavimento, cargas de leitura, leituras, limites e situação.
--
-- O que muda:
--   1. `campanha_pavimento`: a campanha pertence à concessão (`projeto_id`). Nome único por concessão. Não troca de concessão e
--      não se apaga se tiver carga.
--   2. `carga_pavimento`: um arquivo importado. Entra inteiro ou não entra. Carga errada é cancelada com motivo, nunca apagada.
--   3. `leitura_pavimento`: uma leitura por linha do arquivo, com o km escrito, o km SNV, o km PER e a coordenada, cada um como veio
--      ou como a conversão da 0267 calculou. Só `gravar_carga_pavimento` grava; ninguém de `authenticated` insere direto.
--   4. `limite_pavimento`: limite por parâmetro, pista e base (200 m ou 1000 m), com vigência, fonte e papel. Papel `contratual`
--      decide a situação; papel `alerta` só informa. Só o administrador do cliente grava.
--   5. `gravar_carga_pavimento` e `cancelar_carga_pavimento`.
--   6. `vw_leitura_pavimento` (situação e alerta de cada leitura de carga em vigor) e `vw_campanha_pavimento_resumo` (km por situação).
--   7. Auditoria com a concessão preenchida (`auditoria.project_id`) nas três tabelas de gravação comum.
--
-- Regras da situação. Limite máximo: acima do limite não atende; acima de 90 % do limite, até o limite, em risco; no resto atende.
-- Limite mínimo: abaixo do limite não atende; do limite até 110 % dele, inclusive, em risco; acima de 110 % atende. Sem arredondar
-- antes de comparar. Valor nulo é `sem_leitura`; sem limite contratual vigente é `sem_limite`. A extensão da leitura é
-- `abs(km_per_fim - km_per_ini)`: até 0,5 km vale a base de 200 m, acima disso a de 1000 m; leitura pontual (extensão zero) não tem base
-- e fica sem limite.
--
-- Aba: cada leitura traz o nome da aba da planilha (obrigatório, até 100 caracteres). A linha repetida só conta dentro da mesma aba.
--
-- Texto e km: rodovia e faixa são gravadas em maiúsculas, sem espaço nas pontas e com os espaços internos repetidos reduzidos a um
-- (" br-116 " e "BR-116" são a mesma rodovia; "f1" e "F1", a mesma faixa). A busca na referência de km compara a rodovia já normalizada com
-- a da referência, também normalizada. O km escrito vai de 0 a 9999,999; fora disso a linha é recusada com a aba e o número dela.
--
-- Autoria: `criado_por` e `criado_em` da campanha não mudam por UPDATE de quem escreve na concessão (42501); apagar o usuário continua
-- zerando `criado_por` pela chave estrangeira.
--
-- Sobreposição, sempre com o mesmo parâmetro, rodovia, UF, sentido, pista e faixa. Dentro da mesma carga vale o km ESCRITO: segmentos
-- que só se tocam na ponta não se sobrepõem, pontos no mesmo km são aceitos (o FWD repete o ponto) e ponto na ponta de um segmento
-- (início ou fim) entra, mas ponto estritamente dentro dele é recusado. Contra as outras cargas não
-- canceladas da campanha vale o km PER, com folga: dois segmentos só conflitam se o trecho comum passar do menor valor entre 0,05 km e
-- a metade da menor extensão; ponto colide com ponto no mesmo km e com segmento só se cair a mais de 0,05 km das pontas dele.
--
-- Desfazer: apagar as visões, as funções `gravar_carga_pavimento`, `cancelar_carga_pavimento`, `pavimento_intervalo`,
-- `fn_auditoria_pavimento` e `fn_campanha_pavimento_imutavel`, e as quatro tabelas, nesta ordem: leitura, carga, limite, campanha.

-- ---------------------------------------------------------------------------
-- 1. Campanha
-- ---------------------------------------------------------------------------
create table public.campanha_pavimento (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenant(id) on delete cascade,
  projeto_id uuid not null references public.projeto(id) on delete cascade,
  nome text not null,
  executora text,
  contrato_numero text,
  data_ini date,
  data_fim date,
  observacao text,
  criado_por uuid default auth.uid() references public.app_user(id) on delete set null,
  criado_em timestamptz not null default now(),
  constraint campanha_pavimento_nome_check check (btrim(nome) <> '' and char_length(nome) <= 200),
  constraint campanha_pavimento_periodo_check check (data_ini is null or data_fim is null or data_fim >= data_ini),
  constraint campanha_pavimento_nome_uk unique (projeto_id, nome)
);
create index ix_campanha_pavimento_tenant on public.campanha_pavimento (tenant_id);
comment on table public.campanha_pavimento is
  'Campanha de monitoração do pavimento de uma concessão. Não troca de concessão e não se apaga depois de ter carga. 0268.';

-- ---------------------------------------------------------------------------
-- 2. Carga
-- ---------------------------------------------------------------------------
create table public.carga_pavimento (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenant(id) on delete cascade,
  projeto_id uuid not null references public.projeto(id) on delete cascade,
  campanha_id uuid not null references public.campanha_pavimento(id),
  arquivo_nome text not null,
  sha256 text not null,
  formato text not null,
  referencia_km text not null,
  criado_por uuid references public.app_user(id) on delete set null,
  criado_em timestamptz not null default now(),
  cancelado_em timestamptz,
  cancelado_por uuid references public.app_user(id) on delete set null,
  cancelamento_motivo text,
  constraint carga_pavimento_arquivo_check check (btrim(arquivo_nome) <> '' and char_length(arquivo_nome) <= 255),
  constraint carga_pavimento_sha256_check check (sha256 ~ '^[0-9a-f]{64}$'),
  constraint carga_pavimento_formato_check check (formato in ('iri', 'atr', 'fwd', 'padrao')),
  constraint carga_pavimento_referencia_check check (referencia_km in ('SNV', 'PER')),
  constraint carga_pavimento_cancelamento_check check (
    (cancelado_em is null and cancelado_por is null and cancelamento_motivo is null)
    or (cancelado_em is not null and cancelamento_motivo is not null and btrim(cancelamento_motivo) <> '' and char_length(cancelamento_motivo) <= 500))
);
create index ix_carga_pavimento_campanha on public.carga_pavimento (campanha_id);
create index ix_carga_pavimento_tenant on public.carga_pavimento (tenant_id);
create index ix_carga_pavimento_projeto on public.carga_pavimento (projeto_id);
-- O mesmo arquivo não entra duas vezes na campanha; depois de cancelado, pode entrar de novo.
create unique index uq_carga_pavimento_sha on public.carga_pavimento (campanha_id, sha256) where cancelado_em is null;
comment on table public.carga_pavimento is
  'Arquivo de leituras importado para uma campanha. Só `gravar_carga_pavimento` insere e só `cancelar_carga_pavimento` cancela. 0268.';

-- ---------------------------------------------------------------------------
-- 3. Leitura
-- ---------------------------------------------------------------------------
create table public.leitura_pavimento (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenant(id) on delete cascade,
  projeto_id uuid not null references public.projeto(id) on delete cascade,
  campanha_id uuid not null references public.campanha_pavimento(id),
  carga_id uuid not null references public.carga_pavimento(id),
  aba text not null,
  linha int not null,
  rodovia text not null,
  uf text not null,
  sentido text not null,
  pista text not null,
  faixa text not null,
  km_origem_ini numeric(10,3) not null,
  km_origem_fim numeric(10,3) not null,
  trecho_snv text not null,
  km_snv_ini numeric(10,3) not null,
  km_snv_fim numeric(10,3) not null,
  km_per_ini numeric(10,3) not null,
  km_per_fim numeric(10,3) not null,
  metodo_km text not null,
  afastamento_m numeric(10,1),
  geom public.geometry(Point, 4326),
  parametro text not null,
  valor numeric,
  detalhe jsonb,
  medido_em date not null,
  observacao text,
  constraint leitura_pavimento_linha_uk unique (carga_id, aba, linha),
  constraint leitura_pavimento_aba_check check (btrim(aba) <> '' and char_length(aba) <= 100),
  constraint leitura_pavimento_rodovia_check check (btrim(rodovia) <> ''),
  constraint leitura_pavimento_uf_check check (uf ~ '^[A-Z]{2}$'),
  constraint leitura_pavimento_sentido_check check (sentido in ('crescente', 'decrescente')),
  constraint leitura_pavimento_pista_check check (pista in ('principal', 'marginal')),
  constraint leitura_pavimento_faixa_check check (btrim(faixa) <> ''),
  constraint leitura_pavimento_metodo_check check (metodo_km in ('coordenada', 'km_escrito')),
  constraint leitura_pavimento_parametro_check check (parametro in ('IRI', 'ATR', 'D0', 'TRINCAS', 'BURACOS', 'IFI', 'ICP', 'DESNIVEL'))
);
create index ix_leitura_pavimento_tenant on public.leitura_pavimento (tenant_id);
create index ix_leitura_pavimento_projeto on public.leitura_pavimento (projeto_id);
create index ix_leitura_pavimento_campanha on public.leitura_pavimento (campanha_id);
create index ix_leitura_pavimento_geom on public.leitura_pavimento using gist (geom);

-- O trecho do km PER como intervalo: segmento é [início, fim); ponto (extensão zero) é [km, km]. Assim a sobreposição é o operador `&&`.
create function public.pavimento_intervalo(p_ini numeric, p_fim numeric) returns numrange
    language sql immutable parallel safe
    set search_path to ''
    as $$
  select pg_catalog.numrange(least(p_ini, p_fim), greatest(p_ini, p_fim), case when p_ini = p_fim then '[]' else '[)' end)
$$;
revoke all on function public.pavimento_intervalo(numeric, numeric) from public, anon, authenticated;
grant execute on function public.pavimento_intervalo(numeric, numeric) to service_role;

create index ix_leitura_pavimento_faixa on public.leitura_pavimento using gist (
  campanha_id, parametro, rodovia, uf, sentido, pista, faixa, (public.pavimento_intervalo(km_per_ini, km_per_fim)));

comment on table public.leitura_pavimento is
  'Uma leitura por linha de carga: km escrito, km SNV, km PER e coordenada, cada um como veio ou como a conversão calculou. Só `gravar_carga_pavimento` grava. 0268.';
comment on column public.leitura_pavimento.metodo_km is
  'coordenada: o km SNV e o km PER vêm da projeção do ponto no eixo (até 100 m). km_escrito: vêm do km escrito na referência da carga.';
comment on column public.leitura_pavimento.valor is 'Nulo quando o segmento não foi lido (obra de arte, perímetro urbano, obra); a observação diz a origem.';

-- ---------------------------------------------------------------------------
-- 4. Limite
-- ---------------------------------------------------------------------------
create table public.limite_pavimento (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenant(id) on delete cascade,
  projeto_id uuid not null references public.projeto(id) on delete cascade,
  parametro text not null,
  pista text not null,
  base_m int not null,
  valor numeric not null,
  sentido_limite text not null,
  extensao_minima_pct numeric,
  papel text not null,
  vig_ini date not null,
  vig_fim date,
  fonte text,
  constraint limite_pavimento_parametro_check check (parametro in ('IRI', 'ATR', 'D0', 'TRINCAS', 'BURACOS', 'IFI', 'ICP', 'DESNIVEL')),
  constraint limite_pavimento_pista_check check (pista in ('principal', 'marginal')),
  constraint limite_pavimento_base_check check (base_m in (200, 1000)),
  constraint limite_pavimento_sentido_check check (sentido_limite in ('maximo', 'minimo')),
  constraint limite_pavimento_papel_check check (papel in ('contratual', 'alerta')),
  constraint limite_pavimento_vigencia_check check (vig_fim is null or vig_fim >= vig_ini),
  constraint limite_pavimento_extensao_check check (extensao_minima_pct is null or (extensao_minima_pct > 0 and extensao_minima_pct <= 100)),
  constraint limite_pavimento_fonte_check check (fonte is null or btrim(fonte) <> ''),
  constraint limite_pavimento_sem_sobreposicao exclude using gist (
    projeto_id with =, parametro with =, pista with =, base_m with =, papel with =,
    daterange(vig_ini, vig_fim, '[]') with &&
  )
);
create index ix_limite_pavimento_busca on public.limite_pavimento (projeto_id, parametro, pista, papel, base_m);
create index ix_limite_pavimento_tenant on public.limite_pavimento (tenant_id);
comment on table public.limite_pavimento is
  'Limite de um parâmetro por pista e base (200 m ou 1000 m), com vigência. Papel contratual decide a situação; alerta só informa. Só o administrador do cliente grava. 0268.';

-- ---------------------------------------------------------------------------
-- 5. Acesso
-- ---------------------------------------------------------------------------
alter table public.campanha_pavimento enable row level security;
alter table public.carga_pavimento enable row level security;
alter table public.leitura_pavimento enable row level security;
alter table public.limite_pavimento enable row level security;

revoke all on table public.campanha_pavimento, public.carga_pavimento, public.leitura_pavimento, public.limite_pavimento from public, anon, authenticated;
grant select, insert, update, delete on table public.campanha_pavimento to authenticated;
grant select, insert, update, delete on table public.limite_pavimento to authenticated;
grant select on table public.carga_pavimento, public.leitura_pavimento to authenticated;
grant all on table public.campanha_pavimento, public.carga_pavimento, public.leitura_pavimento, public.limite_pavimento to service_role;

-- Campanha: lê quem vê a concessão; grava quem escreve nela (as políticas restritivas) e assina como autor.
create policy campanha_pavimento_select on public.campanha_pavimento for select to authenticated
  using (tenant_id = (select public.current_tenant_id()) and projeto_id in (select public.user_project_ids()));
create policy campanha_pavimento_insert on public.campanha_pavimento for insert to authenticated
  with check (tenant_id = (select public.current_tenant_id()) and projeto_id in (select public.user_project_ids())
    and criado_por = (select auth.uid()));
create policy campanha_pavimento_update on public.campanha_pavimento for update to authenticated
  using (tenant_id = (select public.current_tenant_id()) and projeto_id in (select public.user_project_ids()))
  with check (tenant_id = (select public.current_tenant_id()) and projeto_id in (select public.user_project_ids()));
create policy campanha_pavimento_delete on public.campanha_pavimento for delete to authenticated
  using (tenant_id = (select public.current_tenant_id()) and projeto_id in (select public.user_project_ids()));
create policy laboratorio_sem_leitura on public.campanha_pavimento as restrictive for select to authenticated
  using (not (select public.eh_so_laboratorio()));
create policy leitor_sem_escrita_ins on public.campanha_pavimento as restrictive for insert to authenticated
  with check (projeto_id in (select public.pode_escrever_projeto_ids()));
create policy leitor_sem_escrita_upd on public.campanha_pavimento as restrictive for update to authenticated
  using (projeto_id in (select public.pode_escrever_projeto_ids())) with check (projeto_id in (select public.pode_escrever_projeto_ids()));
create policy leitor_sem_escrita_del on public.campanha_pavimento as restrictive for delete to authenticated
  using (projeto_id in (select public.pode_escrever_projeto_ids()));

-- Carga e leitura: só se leem; quem grava é a função.
create policy carga_pavimento_select on public.carga_pavimento for select to authenticated
  using (tenant_id = (select public.current_tenant_id()) and projeto_id in (select public.user_project_ids()));
create policy laboratorio_sem_leitura on public.carga_pavimento as restrictive for select to authenticated
  using (not (select public.eh_so_laboratorio()));
create policy leitor_sem_escrita_ins on public.carga_pavimento as restrictive for insert to authenticated with check (false);
create policy leitor_sem_escrita_upd on public.carga_pavimento as restrictive for update to authenticated using (false) with check (false);
create policy leitor_sem_escrita_del on public.carga_pavimento as restrictive for delete to authenticated using (false);

create policy leitura_pavimento_select on public.leitura_pavimento for select to authenticated
  using (tenant_id = (select public.current_tenant_id()) and projeto_id in (select public.user_project_ids()));
create policy laboratorio_sem_leitura on public.leitura_pavimento as restrictive for select to authenticated
  using (not (select public.eh_so_laboratorio()));
create policy leitor_sem_escrita_ins on public.leitura_pavimento as restrictive for insert to authenticated with check (false);
create policy leitor_sem_escrita_upd on public.leitura_pavimento as restrictive for update to authenticated using (false) with check (false);
create policy leitor_sem_escrita_del on public.leitura_pavimento as restrictive for delete to authenticated using (false);

-- Limite: lê quem vê a concessão; grava só o administrador do cliente.
create policy limite_pavimento_select on public.limite_pavimento for select to authenticated
  using (tenant_id = (select public.current_tenant_id()) and projeto_id in (select public.user_project_ids()));
create policy limite_pavimento_insert on public.limite_pavimento for insert to authenticated
  with check (tenant_id = (select public.current_tenant_id()) and projeto_id in (select public.user_project_ids()) and (select public.is_tenant_admin()));
create policy limite_pavimento_update on public.limite_pavimento for update to authenticated
  using (tenant_id = (select public.current_tenant_id()) and projeto_id in (select public.user_project_ids()) and (select public.is_tenant_admin()))
  with check (tenant_id = (select public.current_tenant_id()) and projeto_id in (select public.user_project_ids()) and (select public.is_tenant_admin()));
create policy limite_pavimento_delete on public.limite_pavimento for delete to authenticated
  using (tenant_id = (select public.current_tenant_id()) and projeto_id in (select public.user_project_ids()) and (select public.is_tenant_admin()));
create policy laboratorio_sem_leitura on public.limite_pavimento as restrictive for select to authenticated
  using (not (select public.eh_so_laboratorio()));
create policy leitor_sem_escrita_ins on public.limite_pavimento as restrictive for insert to authenticated
  with check (projeto_id in (select public.pode_escrever_projeto_ids()));
create policy leitor_sem_escrita_upd on public.limite_pavimento as restrictive for update to authenticated
  using (projeto_id in (select public.pode_escrever_projeto_ids())) with check (projeto_id in (select public.pode_escrever_projeto_ids()));
create policy leitor_sem_escrita_del on public.limite_pavimento as restrictive for delete to authenticated
  using (projeto_id in (select public.pode_escrever_projeto_ids()));

-- ---------------------------------------------------------------------------
-- 6. Gatilhos
-- ---------------------------------------------------------------------------
-- A campanha não muda de cliente, de concessão, de autor nem de data de criação por quem é `authenticated`. Invoker de propósito:
-- `fn_chamador_privilegiado` precisa ver quem chama. A chave estrangeira `criado_por ... on delete set null` roda como dono da tabela,
-- que é privilegiado: apagar o usuário continua zerando o autor sem esbarrar aqui.
create function public.fn_campanha_pavimento_imutavel() returns trigger
    language plpgsql
    set search_path to ''
    as $$
begin
  if (new.tenant_id is distinct from old.tenant_id or new.projeto_id is distinct from old.projeto_id
      or new.criado_por is distinct from old.criado_por or new.criado_em is distinct from old.criado_em)
     and not public.fn_chamador_privilegiado(tg_relid) then
    raise exception 'A campanha não muda de cliente, de concessão, de autor nem de data de criação.' using errcode = '42501';
  end if;
  return new;
end $$;
revoke all on function public.fn_campanha_pavimento_imutavel() from public, anon, authenticated;
create trigger trg_campanha_pavimento_imutavel before update on public.campanha_pavimento
  for each row execute function public.fn_campanha_pavimento_imutavel();

-- Carga cancelada não muda nem se apaga, e só a função cancela (a mesma regra dos registros cancelados da 0265).
create trigger trg_registro_cancelado before insert or update or delete on public.carga_pavimento
  for each row execute function public.fn_registro_cancelado();

-- Auditoria: a `fn_auditoria` lê `project_id` da linha, e estas tabelas usam `projeto_id`. Mesma trilha, com a concessão tirada da coluna certa.
-- A leitura não é auditada: são milhares de linhas por carga, e a carga (com o arquivo, o hash e o autor) já está na trilha.
create function public.fn_auditoria_pavimento() returns trigger
    language plpgsql security definer
    set search_path to 'public'
    as $$
declare
  v_new jsonb := case when tg_op <> 'DELETE' then to_jsonb(new) end;
  v_old jsonb := case when tg_op <> 'INSERT' then to_jsonb(old) end;
begin
  insert into public.auditoria (tenant_id, project_id, user_id, acao, entidade_tipo, entidade_id, antes, depois)
  values (coalesce((v_new ->> 'tenant_id')::uuid, (v_old ->> 'tenant_id')::uuid),
          coalesce((v_new ->> 'projeto_id')::uuid, (v_old ->> 'projeto_id')::uuid),
          auth.uid(), tg_op, tg_table_name,
          coalesce((v_new ->> 'id')::uuid, (v_old ->> 'id')::uuid), v_old, v_new);
  return coalesce(new, old);
end $$;
revoke all on function public.fn_auditoria_pavimento() from public, anon, authenticated;
create trigger trg_audit_campanha_pavimento after insert or delete or update on public.campanha_pavimento
  for each row execute function public.fn_auditoria_pavimento();
create trigger trg_audit_carga_pavimento after insert or delete or update on public.carga_pavimento
  for each row execute function public.fn_auditoria_pavimento();
create trigger trg_audit_limite_pavimento after insert or delete or update on public.limite_pavimento
  for each row execute function public.fn_auditoria_pavimento();

-- ---------------------------------------------------------------------------
-- 7. Gravar e cancelar a carga
-- ---------------------------------------------------------------------------
-- p_carga: {arquivo_nome, sha256, formato, referencia_km}. p_leituras: lista de {aba, linha, rodovia, uf, sentido, pista, faixa, km_ini, km_fim,
-- lat, lon, parametro, valor, detalhe, medido_em, observacao}. A conversão de km roda aqui, uma vez por rodovia e UF; o km convertido que
-- venha no pedido é ignorado. Qualquer erro desfaz a carga inteira. A mensagem traz a aba e o número da linha do arquivo.
create function public.gravar_carga_pavimento(p_campanha uuid, p_carga jsonb, p_leituras jsonb) returns uuid
    language plpgsql security definer
    set search_path to 'public', 'extensions'
    as $$
declare
  v_camp public.campanha_pavimento%rowtype;
  v_arquivo text;
  v_sha text;
  v_formato text;
  v_ref text;
  v_id uuid;
  v_n int;
  v_linha text;
  v_msg text;
  v_rod_ref text;
  g record;
  c_int constant text := '^[0-9]{1,9}$';
  c_num constant text := '^-?[0-9]+(\.[0-9]+)?$';
begin
  select c.* into v_camp from public.campanha_pavimento c
   where c.id = p_campanha and c.tenant_id = (select public.current_tenant_id())
     and c.projeto_id in (select public.user_project_ids())
     for update;
  if not found then
    raise exception 'Campanha não encontrada.' using errcode = 'P0002';
  end if;
  if not public.pode_escrever_projeto(v_camp.projeto_id) then
    raise exception 'Seu papel nesta concessão não grava carga de pavimento.' using errcode = '42501';
  end if;

  if p_carga is null or jsonb_typeof(p_carga) <> 'object' then
    raise exception 'Informe os dados da carga (arquivo, hash, formato e referência do km).' using errcode = '22023';
  end if;
  v_arquivo := btrim(p_carga ->> 'arquivo_nome');
  v_sha := lower(btrim(p_carga ->> 'sha256'));
  v_formato := lower(btrim(p_carga ->> 'formato'));
  v_ref := upper(btrim(p_carga ->> 'referencia_km'));
  if v_arquivo is null or v_arquivo = '' or char_length(v_arquivo) > 255 then
    raise exception 'Informe o nome do arquivo (até 255 caracteres).' using errcode = '22023';
  end if;
  if v_sha is null or v_sha !~ '^[0-9a-f]{64}$' then
    raise exception 'O hash do arquivo (sha256) deve ter 64 caracteres hexadecimais.' using errcode = '22023';
  end if;
  if v_formato is null or v_formato not in ('iri', 'atr', 'fwd', 'padrao') then
    raise exception 'Formato de arquivo inválido: use iri, atr, fwd ou padrao.' using errcode = '22023';
  end if;
  if v_ref is null or v_ref not in ('SNV', 'PER') then
    raise exception 'Referência de km inválida: use SNV ou PER.' using errcode = '22023';
  end if;
  if p_leituras is null or jsonb_typeof(p_leituras) <> 'array' or jsonb_array_length(p_leituras) = 0 then
    raise exception 'A carga não tem leituras.' using errcode = '22023';
  end if;
  if exists (select 1 from jsonb_array_elements(p_leituras) e where jsonb_typeof(e) <> 'object') then
    raise exception 'Cada leitura deve ser um objeto.' using errcode = '22023';
  end if;
  if exists (select 1 from public.carga_pavimento k where k.campanha_id = p_campanha and k.sha256 = v_sha and k.cancelado_em is null) then
    raise exception 'Este arquivo já foi carregado nesta campanha.' using errcode = '23505';
  end if;

  if to_regclass('pg_temp.pav_carga_tmp') is not null then
    drop table pg_temp.pav_carga_tmp;
  end if;
  create temp table pav_carga_tmp (
    n int primary key, aba text, linha int, rodovia text, uf text, sentido text, pista text, faixa text,
    km_ini numeric, km_fim numeric, lat float8, lon float8, parametro text, valor numeric, detalhe jsonb,
    medido_em date, observacao text, erro text,
    trecho_snv text, km_snv_ini numeric, km_snv_fim numeric, km_per_ini numeric, km_per_fim numeric,
    afastamento_m numeric, metodo text
  ) on commit drop;

  begin
    insert into pav_carga_tmp (n, aba, linha, rodovia, uf, sentido, pista, faixa, km_ini, km_fim, lat, lon, parametro, valor, detalhe, medido_em, observacao, erro)
    select e.n::int,
           btrim(x.aba),
           case when x.linha ~ c_int then x.linha::int end,
           upper(btrim(regexp_replace(x.rodovia, '\s+', ' ', 'g'))), upper(btrim(x.uf)), lower(btrim(x.sentido)), lower(btrim(x.pista)),
           upper(btrim(regexp_replace(x.faixa, '\s+', ' ', 'g'))),
           case when x.km_ini ~ c_num then x.km_ini::numeric end,
           case when x.km_fim ~ c_num then x.km_fim::numeric end,
           case when x.lat ~ c_num then x.lat::float8 end,
           case when x.lon ~ c_num then x.lon::float8 end,
           upper(btrim(x.parametro)),
           case when x.valor ~ c_num then x.valor::numeric end,
           nullif(x.detalhe, 'null'::jsonb),
           case when x.medido_em ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$' then x.medido_em::date end,
           nullif(btrim(x.observacao), ''),
           nullif(concat_ws('; ',
             case when coalesce(btrim(x.aba), '') = '' or char_length(btrim(x.aba)) > 100 then 'aba ausente ou com mais de 100 caracteres' end,
             case when x.linha is null or x.linha !~ c_int then 'número da linha ausente ou inválido' end,
             case when coalesce(btrim(x.rodovia), '') = '' then 'rodovia ausente' end,
             case when x.uf is null or upper(btrim(x.uf)) !~ '^[A-Z]{2}$' then 'UF inválida' end,
             case when x.sentido is null or lower(btrim(x.sentido)) not in ('crescente', 'decrescente') then 'sentido inválido (use crescente ou decrescente)' end,
             case when x.pista is null or lower(btrim(x.pista)) not in ('principal', 'marginal') then 'pista inválida (use principal ou marginal)' end,
             case when coalesce(btrim(x.faixa), '') = '' then 'faixa ausente' end,
             case when x.km_ini is null or x.km_ini !~ c_num then 'km inicial ausente ou inválido'
                  when x.km_ini::numeric not between 0 and 9999.999 then 'km inicial fora da faixa (0 a 9999,999)' end,
             case when x.km_fim is null or x.km_fim !~ c_num then 'km final ausente ou inválido'
                  when x.km_fim::numeric not between 0 and 9999.999 then 'km final fora da faixa (0 a 9999,999)' end,
             case when x.lat is not null and x.lat !~ c_num then 'latitude inválida' end,
             case when x.lon is not null and x.lon !~ c_num then 'longitude inválida' end,
             case when x.parametro is null or upper(btrim(x.parametro)) not in ('IRI', 'ATR', 'D0', 'TRINCAS', 'BURACOS', 'IFI', 'ICP', 'DESNIVEL')
                  then 'parâmetro inválido' end,
             case when x.valor is not null and x.valor !~ c_num then 'valor inválido' end,
             case when x.medido_em is null or x.medido_em !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$' then 'data da medição ausente ou inválida (use AAAA-MM-DD)' end
           ), '')
      from jsonb_array_elements(p_leituras) with ordinality as e(v, n)
     cross join lateral jsonb_to_record(e.v) as x(aba text, linha text, rodovia text, uf text, sentido text, pista text, faixa text, km_ini text, km_fim text,
                                                  lat text, lon text, parametro text, valor text, detalhe jsonb, medido_em text, observacao text);
  exception when invalid_datetime_format or datetime_field_overflow or invalid_text_representation or numeric_value_out_of_range then
    raise exception 'Alguma linha tem data ou número fora do formato.' using errcode = '22023';
  end;

  update pav_carga_tmp t set erro = concat_ws('; ', t.erro, 'número de linha repetido na mesma aba')
   where t.linha is not null and t.aba is not null
     and exists (select 1 from pav_carga_tmp u where u.aba = t.aba and u.linha = t.linha and u.n <> t.n);
  select t.n, 'Aba ' || coalesce(t.aba, '?') || ', ' || coalesce('linha ' || t.linha, 'item ' || t.n), t.erro into v_n, v_linha, v_msg
    from pav_carga_tmp t where t.erro is not null order by t.n limit 1;
  if found then
    raise exception '%: %.', v_linha, v_msg using errcode = '22023';
  end if;

  -- Conversão do km, uma vez por rodovia e UF. A rodovia da carga já vem normalizada (maiúsculas, espaços acertados); a referência guarda o
  -- nome como foi cadastrado (só sem espaço nas pontas), então a busca compara os dois normalizados e passa à conversão o nome da referência.
  for g in select distinct t.rodovia, t.uf from pav_carga_tmp t loop
    v_rod_ref := coalesce((select r.rodovia from public.km_referencia r
                            where r.projeto_id = v_camp.projeto_id and r.uf = g.uf
                              and upper(btrim(regexp_replace(r.rodovia, '\s+', ' ', 'g'))) = g.rodovia
                            order by (r.rodovia = g.rodovia) desc, r.rodovia limit 1), g.rodovia);
    update pav_carga_tmp t
       set trecho_snv = c.trecho_snv, km_snv_ini = c.km_snv_ini, km_snv_fim = c.km_snv_fim,
           km_per_ini = c.km_per_ini, km_per_fim = c.km_per_fim, afastamento_m = c.afastamento_m, metodo = c.metodo
      from public.pavimento_converter(v_camp.projeto_id, v_rod_ref, g.uf, v_ref, (
             select jsonb_agg(jsonb_build_object('n', q.n, 'km_ini', q.km_ini, 'km_fim', q.km_fim, 'lat', q.lat, 'lon', q.lon))
               from pav_carga_tmp q where q.rodovia = g.rodovia and q.uf = g.uf)) c
     where t.n = c.n;
  end loop;
  select t.n, 'Aba ' || t.aba || ', linha ' || t.linha, format('rodovia %s, UF %s, km %s', t.rodovia, t.uf, t.km_ini) into v_n, v_linha, v_msg
    from pav_carga_tmp t where t.metodo is distinct from 'coordenada' and t.metodo is distinct from 'km_escrito' order by t.n limit 1;
  if found then
    raise exception '%: sem correspondência na referência de km da concessão (%).', v_linha, v_msg using errcode = '22023';
  end if;

  -- Sobreposição dentro da carga, pelo km ESCRITO: o começo do segmento vem do GPS, então vizinhos se sobrepõem por alguns metros no km PER,
  -- mas no arquivo eles se encostam. Em cada grupo, ordenado pelo começo, uma leitura que começa antes do maior fim já visto se sobrepõe.
  -- Segmento que começa onde outro termina não se sobrepõe; pontos no mesmo km não contam entre si. Ponto na ponta de um segmento (início ou
  -- fim) entra: no empate do começo o ponto vem antes do segmento, então só o ponto estritamente dentro encontra um fim maior que o seu km.
  select x.n, 'Aba ' || x.aba || ', linha ' || x.linha into v_n, v_linha
    from (select t.n, t.aba, t.linha, least(t.km_ini, t.km_fim) as ini,
                 max(greatest(t.km_ini, t.km_fim)) over (
                   partition by t.parametro, t.rodovia, t.uf, t.sentido, t.pista, t.faixa
                   order by least(t.km_ini, t.km_fim), (t.km_ini = t.km_fim) desc, greatest(t.km_ini, t.km_fim) desc, t.n
                   rows between unbounded preceding and 1 preceding) as maior_fim
            from pav_carga_tmp t) x
   where x.maior_fim > x.ini
   order by x.n limit 1;
  if found then
    raise exception '%: sobrepõe outra linha da mesma carga (mesmo parâmetro, rodovia, sentido, pista e faixa).', v_linha using errcode = '22023';
  end if;

  -- Sobreposição com as outras cargas não canceladas da campanha, no km PER. O `&&` (índice GiST) escolhe os candidatos; a folga refina:
  -- dois segmentos só conflitam se o trecho comum passa do menor entre 0,05 km e a metade da menor extensão; um ponto conflita com outro ponto
  -- no mesmo km e com um segmento só se cair a mais de 0,05 km das pontas dele.
  select t.n, 'Aba ' || t.aba || ', linha ' || t.linha, format('arquivo %s, linha %s', o.arquivo_nome, o.linha) into v_n, v_linha, v_msg
    from pav_carga_tmp t
   cross join lateral (select least(t.km_per_ini, t.km_per_fim) as lo, greatest(t.km_per_ini, t.km_per_fim) as hi) nv
   cross join lateral (
     select k.arquivo_nome, l.linha
       from public.leitura_pavimento l
       join public.carga_pavimento k on k.id = l.carga_id and k.cancelado_em is null
      where l.campanha_id = p_campanha and l.parametro = t.parametro and l.rodovia = t.rodovia and l.uf = t.uf
        and l.sentido = t.sentido and l.pista = t.pista and l.faixa = t.faixa
        and public.pavimento_intervalo(l.km_per_ini, l.km_per_fim) && public.pavimento_intervalo(t.km_per_ini, t.km_per_fim)
        and case
              when nv.lo = nv.hi and l.km_per_ini = l.km_per_fim then true
              when nv.lo = nv.hi then nv.lo > least(l.km_per_ini, l.km_per_fim) + 0.05 and nv.lo < greatest(l.km_per_ini, l.km_per_fim) - 0.05
              when l.km_per_ini = l.km_per_fim then l.km_per_ini > nv.lo + 0.05 and l.km_per_ini < nv.hi - 0.05
              else least(nv.hi, greatest(l.km_per_ini, l.km_per_fim)) - greatest(nv.lo, least(l.km_per_ini, l.km_per_fim))
                   > least(0.05, least(nv.hi - nv.lo, abs(l.km_per_fim - l.km_per_ini)) / 2)
            end
      limit 1) o
   order by t.n limit 1;
  if found then
    raise exception '%: já existe leitura sobre o mesmo trecho em outra carga da campanha (%).', v_linha, v_msg using errcode = '23505';
  end if;

  insert into public.carga_pavimento (tenant_id, projeto_id, campanha_id, arquivo_nome, sha256, formato, referencia_km, criado_por)
  values (v_camp.tenant_id, v_camp.projeto_id, p_campanha, v_arquivo, v_sha, v_formato, v_ref, auth.uid())
  returning id into v_id;

  insert into public.leitura_pavimento (tenant_id, projeto_id, campanha_id, carga_id, aba, linha, rodovia, uf, sentido, pista, faixa,
    km_origem_ini, km_origem_fim, trecho_snv, km_snv_ini, km_snv_fim, km_per_ini, km_per_fim, metodo_km, afastamento_m, geom,
    parametro, valor, detalhe, medido_em, observacao)
  select v_camp.tenant_id, v_camp.projeto_id, p_campanha, v_id, t.aba, t.linha, t.rodovia, t.uf, t.sentido, t.pista, t.faixa,
         t.km_ini, t.km_fim, t.trecho_snv, t.km_snv_ini, t.km_snv_fim, t.km_per_ini, t.km_per_fim, t.metodo, t.afastamento_m,
         case when t.lat between -90 and 90 and t.lon between -180 and 180 then ST_SetSRID(ST_MakePoint(t.lon, t.lat), 4326) end,
         t.parametro, t.valor, t.detalhe, t.medido_em, t.observacao
    from pav_carga_tmp t
   order by t.n;

  drop table pg_temp.pav_carga_tmp;
  return v_id;
end $$;
revoke all on function public.gravar_carga_pavimento(uuid, jsonb, jsonb) from public, anon;
grant execute on function public.gravar_carga_pavimento(uuid, jsonb, jsonb) to authenticated, service_role;

create function public.cancelar_carga_pavimento(p_carga uuid, p_motivo text) returns void
    language plpgsql security definer
    set search_path to 'public'
    as $$
declare
  v_carga public.carga_pavimento%rowtype;
begin
  select k.* into v_carga from public.carga_pavimento k
   where k.id = p_carga and k.tenant_id = (select public.current_tenant_id())
     and k.projeto_id in (select public.user_project_ids())
     for update;
  if not found then
    raise exception 'Carga não encontrada.' using errcode = 'P0002';
  end if;
  if not public.pode_escrever_projeto(v_carga.projeto_id) then
    raise exception 'Seu papel nesta concessão não cancela carga de pavimento.' using errcode = '42501';
  end if;
  if p_motivo is null or btrim(p_motivo) = '' or char_length(p_motivo) > 500 then
    raise exception 'Informe o motivo do cancelamento (até 500 caracteres).' using errcode = '22023';
  end if;
  if v_carga.cancelado_em is not null then
    raise exception 'Esta carga já foi cancelada.' using errcode = '23505';
  end if;
  update public.carga_pavimento
     set cancelado_em = now(), cancelado_por = auth.uid(), cancelamento_motivo = btrim(p_motivo)
   where id = p_carga;
end $$;
revoke all on function public.cancelar_carga_pavimento(uuid, text) from public, anon;
grant execute on function public.cancelar_carga_pavimento(uuid, text) to authenticated, service_role;

-- ---------------------------------------------------------------------------
-- 8. Situação
-- ---------------------------------------------------------------------------
-- Leituras das cargas não canceladas. O limite contratual vigente na data da medição, da mesma pista e da base da extensão decide a situação;
-- o limite de alerta só marca `alerta`. `extensao_km` e `limite_extensao_minima_pct` alimentam o resumo.
create view public.vw_leitura_pavimento with (security_invoker = true) as
select l.id, l.tenant_id, l.projeto_id, l.campanha_id, l.carga_id, l.aba, l.linha, l.rodovia, l.uf, l.sentido, l.pista, l.faixa,
       l.km_origem_ini, l.km_origem_fim, l.trecho_snv, l.km_snv_ini, l.km_snv_fim, l.km_per_ini, l.km_per_fim, l.metodo_km, l.afastamento_m,
       l.geom, l.parametro, l.valor, l.detalhe, l.medido_em, l.observacao,
       e.km as extensao_km,
       lim.valor as limite,
       lim.fonte as limite_fonte,
       lim.extensao_minima_pct as limite_extensao_minima_pct,
       case when l.valor is null then 'sem_leitura'
            when lim.valor is null then 'sem_limite'
            when lim.sentido_limite = 'maximo' then
              case when l.valor > lim.valor then 'nao_atende' when l.valor > lim.valor * 0.9 then 'em_risco' else 'atende' end
            else
              case when l.valor < lim.valor then 'nao_atende' when l.valor <= lim.valor * 1.1 then 'em_risco' else 'atende' end
       end as situacao,
       coalesce(al.alerta, false) as alerta
  from public.leitura_pavimento l
  join public.carga_pavimento c on c.id = l.carga_id and c.cancelado_em is null
  cross join lateral (select abs(l.km_per_fim - l.km_per_ini) as km,
                             case when abs(l.km_per_fim - l.km_per_ini) = 0 then null
                                  when abs(l.km_per_fim - l.km_per_ini) <= 0.5 then 200 else 1000 end as base_m) e
  left join lateral (
    select x.valor, x.fonte, x.sentido_limite, x.extensao_minima_pct
      from public.limite_pavimento x
     where x.projeto_id = l.projeto_id and x.parametro = l.parametro and x.pista = l.pista and x.papel = 'contratual'
       and x.base_m = e.base_m and l.medido_em between x.vig_ini and coalesce(x.vig_fim, 'infinity'::date)
     limit 1) lim on true
  left join lateral (
    select (case when x.sentido_limite = 'maximo' then l.valor > x.valor else l.valor < x.valor end) as alerta
      from public.limite_pavimento x
     where x.projeto_id = l.projeto_id and x.parametro = l.parametro and x.pista = l.pista and x.papel = 'alerta'
       and x.base_m = e.base_m and l.medido_em between x.vig_ini and coalesce(x.vig_fim, 'infinity'::date)
     limit 1) al on true;

-- Km por situação em cada campanha, parâmetro, rodovia, UF, sentido, pista e faixa. `km_lidos` soma as leituras com valor (inclui as sem limite);
-- `km_sem_leitura` soma os segmentos sem valor. Leitura pontual conta zero km. `extensao_minima_pct` é a maior entre os limites contratuais usados.
create view public.vw_campanha_pavimento_resumo with (security_invoker = true) as
select v.campanha_id, v.parametro, v.rodovia, v.uf, v.sentido, v.pista, v.faixa,
       coalesce(sum(v.extensao_km) filter (where v.valor is not null), 0) as km_lidos,
       coalesce(sum(v.extensao_km) filter (where v.situacao = 'atende'), 0) as km_atende,
       coalesce(sum(v.extensao_km) filter (where v.situacao = 'em_risco'), 0) as km_em_risco,
       coalesce(sum(v.extensao_km) filter (where v.situacao = 'nao_atende'), 0) as km_nao_atende,
       coalesce(sum(v.extensao_km) filter (where v.situacao = 'sem_leitura'), 0) as km_sem_leitura,
       coalesce(sum(v.extensao_km) filter (where v.situacao = 'sem_limite'), 0) as km_sem_limite,
       max(v.limite_extensao_minima_pct) as extensao_minima_pct
  from public.vw_leitura_pavimento v
 group by v.campanha_id, v.parametro, v.rodovia, v.uf, v.sentido, v.pista, v.faixa;

revoke all on public.vw_leitura_pavimento, public.vw_campanha_pavimento_resumo from public, anon, authenticated;
grant select on public.vw_leitura_pavimento, public.vw_campanha_pavimento_resumo to authenticated;
grant all on public.vw_leitura_pavimento, public.vw_campanha_pavimento_resumo to service_role;
comment on view public.vw_leitura_pavimento is
  'Leituras das cargas não canceladas, com o limite contratual vigente, a situação (atende, em_risco, nao_atende, sem_leitura, sem_limite) e o alerta. 0268.';
comment on view public.vw_campanha_pavimento_resumo is
  'Km por situação em cada campanha, parâmetro, sentido e faixa, das cargas não canceladas. 0268.';
