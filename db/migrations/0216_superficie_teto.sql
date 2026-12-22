-- Superfície topográfica inteira, fatia 1b: teto de pontos por arquivo e por cliente, e só quem abriu o arquivo envia os lotes dele.
--
-- O que entra. Uma tabela, duas funções novas e duas funções trocadas (`create or replace`, corpo inteiro da 0215 com o acréscimo pedido):
--   `superficie_limite`          uma linha por cliente com o teto de pontos por arquivo e por cliente. Sem linha, vale o padrão (5 000 000 por arquivo, 150 000 000 por cliente).
--   `fn_superficie_limite`       interna: devolve os dois números do cliente (a linha, ou o padrão). O padrão mora só aqui.
--   `superficie_limite_definir`  só o administrador da PLATAFORMA grava o teto de um cliente (administrador do cliente: 42501); cada mudança grava uma linha de auditoria (valores antigos e novos).
--   `superficie_arquivo_registrar`  (troca) recusa, com 23514, o arquivo acima do teto por arquivo e o que faria o cliente passar do teto por cliente.
--   `superficie_blocos_gravar`     (troca) só quem abriu o arquivo (`criado_por`) envia lote dele; outro administrador do mesmo cliente recebe a mesma recusa 42501 do arquivo que não existe.
--
-- Decisões que moldam este arquivo.
--   1. "Pontos que contam" = soma de `pontos_esperados` dos arquivos, em qualquer fase (também os que ainda estão em carga), de TODAS as superfícies do cliente, anuladas ou não. Superfície anulada
--      continua guardada (os blocos dela ficam travados contra apagar), por isso continua contando: anular e registrar de novo não libera espaço.
--   2. O arquivo já registrado volta como `retomada` ou `ja_completo` antes de qualquer conferência de teto: o mesmo arquivo nunca conta duas vezes, e baixar o teto depois não impede retomar a carga.
--   3. A soma cruza as superfícies do cliente, por isso a função de registro toma uma trava do CLIENTE antes da trava da superfície, sempre nesta ordem (cliente, depois superfície).
--      As outras funções de escrita só tomam a trava da superfície: não há ciclo.
--   4. Quem abriu o arquivo é a única conferência nova do envio de lote; sem coluna nova e sem linha de auditoria por lote. `superficie_arquivo_concluir` não muda.
--
-- Acesso. A tabela é lida por RLS (membros do cliente e administrador da plataforma), sem a coluna `atualizado_por` (privilégio por coluna, como a 0215 faz nas colunas pesadas). Ninguém do aplicativo escreve direto: as políticas restritivas negam e o privilégio de escrita nem existe.
-- Desfazer: apagar a tabela e as duas funções novas e recolocar o corpo das duas funções trocadas pelo da 0215. Nada aqui roda no Neon sem ordem do dono.

-- ---------------------------------------------------------------------------
-- 1. Tabela do teto
-- ---------------------------------------------------------------------------

create table if not exists public.superficie_limite (
  tenant_id uuid primary key references public.tenant(id) on delete cascade,
  max_pontos_arquivo bigint not null,
  max_pontos_cliente bigint not null,
  atualizado_por uuid not null,
  atualizado_em timestamptz not null default now(),
  constraint superficie_limite_arquivo_check check (max_pontos_arquivo > 0),
  constraint superficie_limite_cliente_check check (max_pontos_cliente > 0),
  constraint superficie_limite_ordem_check check (max_pontos_cliente >= max_pontos_arquivo)
);

alter table public.superficie_limite enable row level security;

-- Leitura: quem é do cliente (mesma regra de cliente da política de `superficie`) e o administrador da plataforma.
drop policy if exists superficie_limite_select on public.superficie_limite;
create policy superficie_limite_select on public.superficie_limite for select
  using (tenant_id = (select public.current_tenant_id()) or (select public.is_platform_admin()));

drop policy if exists leitor_sem_escrita_ins on public.superficie_limite;
create policy leitor_sem_escrita_ins on public.superficie_limite as restrictive for insert to authenticated with check (false);
drop policy if exists leitor_sem_escrita_upd on public.superficie_limite;
create policy leitor_sem_escrita_upd on public.superficie_limite as restrictive for update to authenticated using (false) with check (false);
drop policy if exists leitor_sem_escrita_del on public.superficie_limite;
create policy leitor_sem_escrita_del on public.superficie_limite as restrictive for delete to authenticated using (false);

revoke all on public.superficie_limite from public, anon, authenticated;
grant select (tenant_id, max_pontos_arquivo, max_pontos_cliente, atualizado_em) on public.superficie_limite to authenticated;

-- Índice da soma de pontos do cliente: `superficie_arquivo_registrar` soma por `tenant_id` com a trava do cliente tomada; sem ele a soma varre a tabela inteira.
create index if not exists superficie_arquivo_tenant_idx on public.superficie_arquivo (tenant_id);

-- ---------------------------------------------------------------------------
-- 2. Funções do teto
-- ---------------------------------------------------------------------------

-- Interna. Os dois números do cliente: a linha de `superficie_limite`, ou o padrão (5 000 000 pontos por arquivo e 150 000 000 por cliente) quando não há linha. Só aqui existe o padrão.
create or replace function public.fn_superficie_limite(p_tenant uuid)
returns table (max_pontos_arquivo bigint, max_pontos_cliente bigint)
language plpgsql stable security definer
set search_path to 'public'
as $$
#variable_conflict use_column
begin
  return query
    select l.max_pontos_arquivo, l.max_pontos_cliente from public.superficie_limite l where l.tenant_id = p_tenant
    union all
    select 5000000::bigint, 150000000::bigint where not exists (select 1 from public.superficie_limite l where l.tenant_id = p_tenant);
end;
$$;

-- Define (ou troca) o teto de um cliente. Só o administrador da plataforma (42501 para o administrador do cliente e para os demais). Números fora de regra dão 22023: nulo, zero ou negativo,
-- teto por cliente menor que o por arquivo, e cliente que não existe. Cria a linha ou atualiza a que existe; guarda quem e quando
-- e grava uma linha de auditoria (`superficie_limite_definido`) com os valores antigos (nulo quando não havia linha) e os novos.
create or replace function public.superficie_limite_definir(p_tenant uuid, p_max_pontos_arquivo bigint, p_max_pontos_cliente bigint)
returns void
language plpgsql security definer
set search_path to 'public'
as $$
declare
  v_antes jsonb;
begin
  if not (select public.is_platform_admin()) then
    raise exception 'Só o administrador da plataforma define o teto de pontos.' using errcode = '42501';
  end if;
  if p_tenant is null or not exists (select 1 from public.tenant t where t.id = p_tenant) then
    raise exception 'Cliente não encontrado.' using errcode = '22023';
  end if;
  if p_max_pontos_arquivo is null or p_max_pontos_arquivo <= 0 or p_max_pontos_cliente is null or p_max_pontos_cliente <= 0 then
    raise exception 'Os tetos de pontos devem ser maiores que zero.' using errcode = '22023';
  end if;
  if p_max_pontos_cliente < p_max_pontos_arquivo then
    raise exception 'O teto por cliente não pode ser menor que o teto por arquivo.' using errcode = '22023';
  end if;

  select jsonb_build_object('max_pontos_arquivo', l.max_pontos_arquivo, 'max_pontos_cliente', l.max_pontos_cliente) into v_antes
    from public.superficie_limite l where l.tenant_id = p_tenant;

  insert into public.superficie_limite (tenant_id, max_pontos_arquivo, max_pontos_cliente, atualizado_por, atualizado_em)
  values (p_tenant, p_max_pontos_arquivo, p_max_pontos_cliente, auth.uid(), now())
  on conflict (tenant_id) do update
    set max_pontos_arquivo = excluded.max_pontos_arquivo, max_pontos_cliente = excluded.max_pontos_cliente,
        atualizado_por = excluded.atualizado_por, atualizado_em = excluded.atualizado_em;

  insert into public.auditoria (tenant_id, project_id, user_id, acao, entidade_tipo, entidade_id, antes, depois)
  values (p_tenant, null, auth.uid(), 'EVENTO', 'superficie_limite', p_tenant, v_antes,
          jsonb_build_object('evento', 'superficie_limite_definido', 'max_pontos_arquivo', p_max_pontos_arquivo, 'max_pontos_cliente', p_max_pontos_cliente));
end;
$$;

revoke all on function public.fn_superficie_limite(uuid) from public, anon, authenticated;
revoke all on function public.superficie_limite_definir(uuid, bigint, bigint) from public, anon;
grant execute on function public.superficie_limite_definir(uuid, bigint, bigint) to authenticated;

-- ---------------------------------------------------------------------------
-- 3. Funções trocadas (corpo da 0215 mais o acréscimo)
-- ---------------------------------------------------------------------------

-- Registra o arquivo da carga e devolve `{arquivo_id, situacao, fase, lotes_blocos_ok, lotes_ladrilhos_ok, origem_srid, destino_srid, convertido}`; `situacao` = novo, retomada ou ja_completo
-- (mesmo hash do original já na superfície; nada é alterado). Só o administrador do cliente. Confere nesta ordem: superfície anulada ou publicada de projeto/executado (23514); hashes de 64 hexadecimais,
-- tamanhos e pontos esperados maiores que zero, nome sem caminho de até 200, data, hemisfério e fuso de origem (22023; 22001 no nome longo); a chave do objeto, que o banco calcula e compara (22023);
-- o datum vertical igual ao da superfície, sem diferença de caixa nem de espaços (23514). Fuso de origem diferente do da superfície NÃO recusa: `origem_srid` e `destino_srid` guardam a conversão.
-- Novo na 0216: arquivo novo com mais pontos que o teto por arquivo, ou que levaria a soma do cliente acima do teto por cliente, dá 23514 (a soma conta todos os arquivos do cliente, de superfície anulada ou não: ver o cabeçalho; a mensagem não traz o total guardado). O arquivo já registrado
-- volta antes dessa conferência e não conta duas vezes.
create or replace function public.superficie_arquivo_registrar(
  p_superficie uuid, p_nome text, p_sha256_original text, p_tamanho_original bigint, p_sha256_comprimido text, p_tamanho_comprimido bigint,
  p_chave_s3 text, p_pontos_esperados bigint, p_fuso_origem integer, p_hemisferio_origem text, p_datum_vertical text, p_dt_levantamento date, p_resumo jsonb)
returns jsonb
language plpgsql security definer
set search_path to 'public', 'extensions'
as $$
declare
  v_c record;
  v_nome text := btrim(coalesce(p_nome, ''), E' \t\r\n');
  v_so text := lower(btrim(coalesce(p_sha256_original, '')));
  v_sc text := lower(btrim(coalesce(p_sha256_comprimido, '')));
  v_hem text := upper(btrim(coalesce(p_hemisferio_origem, '')));
  v_origem integer;
  v_chave text;
  v_datum text := lower(regexp_replace(btrim(coalesce(p_datum_vertical, ''), E' \t\r\n'), '\s+', ' ', 'g'));
  v_resumo jsonb := coalesce(p_resumo, '{}'::jsonb);
  v_ex record;
  v_id uuid;
  v_lim record;
  v_soma bigint;
begin
  select * into v_c from public.fn_superficie_contexto(p_superficie, true);
  -- Ordem das travas, sempre a mesma: primeiro a do CLIENTE (a soma de pontos cruza as superfícies dele), depois a da superfície.
  -- As outras funções de escrita tomam só a trava da superfície: uma transação nunca deve tomar a trava de uma superfície e depois chamar esta função (a ordem se inverteria e poderia travar).
  perform pg_advisory_xact_lock(hashtextextended('superficie-teto:' || v_c.tenant_id::text, 0));
  perform pg_advisory_xact_lock(hashtextextended('superficie:' || p_superficie::text, 0));
  select * into v_c from public.fn_superficie_contexto(p_superficie, true);
  if v_c.anulada then
    raise exception 'A superfície está anulada.' using errcode = '23514';
  end if;
  if v_c.tipo <> 'primitivo' and v_c.estado = 'publicada' then
    raise exception 'A versão já está publicada e não recebe arquivo.' using errcode = '23514';
  end if;
  if v_so !~ '^[0-9a-f]{64}$' or v_sc !~ '^[0-9a-f]{64}$' then
    raise exception 'Os hashes devem ter 64 caracteres hexadecimais.' using errcode = '22023';
  end if;
  if p_tamanho_original is null or p_tamanho_original <= 0 or p_tamanho_comprimido is null or p_tamanho_comprimido <= 0 then
    raise exception 'Os tamanhos do arquivo devem ser maiores que zero.' using errcode = '22023';
  end if;
  if p_pontos_esperados is null or p_pontos_esperados <= 0 then
    raise exception 'A contagem de pontos esperados deve ser maior que zero.' using errcode = '22023';
  end if;
  if char_length(v_nome) > 200 then
    raise exception 'O nome do arquivo passa de 200 caracteres.' using errcode = '22001';
  end if;
  if char_length(v_nome) < 1 or v_nome ~ '[/\\]' then
    raise exception 'Informe só o nome do arquivo, sem caminho.' using errcode = '22023';
  end if;
  if p_dt_levantamento is not null and p_dt_levantamento > current_date then
    raise exception 'A data do levantamento está no futuro.' using errcode = '22023';
  end if;
  if v_hem not in ('S', 'N') then
    raise exception 'Hemisfério de origem inválido (use S ou N).' using errcode = '22023';
  end if;
  if p_fuso_origem is null or (v_hem = 'S' and p_fuso_origem not between 18 and 25) or (v_hem = 'N' and p_fuso_origem not between 18 and 22) then
    raise exception 'Fuso UTM de origem inválido para o hemisfério %.', v_hem using errcode = '22023';
  end if;
  if jsonb_typeof(v_resumo) <> 'object' then
    raise exception 'O resumo deve ser um objeto JSON.' using errcode = '22023';
  end if;
  if octet_length(v_resumo::text) > 16384 then
    raise exception 'O resumo passa de 16 kB.' using errcode = '22001';
  end if;
  v_origem := case v_hem when 'S' then 31960 + p_fuso_origem else 31954 + p_fuso_origem end;
  v_chave := format('superficies/%s/%s/%s.xml.gz', v_c.tenant_id, p_superficie, v_so);
  if p_chave_s3 is distinct from v_chave then
    raise exception 'A chave do objeto deve ser exatamente %.', v_chave using errcode = '22023';
  end if;
  if v_datum = '' then
    raise exception 'Informe o datum vertical do arquivo.' using errcode = '22023';
  end if;
  if v_datum <> lower(regexp_replace(btrim(v_c.datum_vertical), '\s+', ' ', 'g')) then
    raise exception 'O datum vertical do arquivo é diferente do da superfície.' using errcode = '23514';
  end if;

  select a.id, a.fase, a.lotes_blocos_ok, a.lotes_ladrilhos_ok, a.origem_srid, a.destino_srid into v_ex
    from public.superficie_arquivo a where a.superficie_id = p_superficie and a.sha256_original = decode(v_so, 'hex');
  if found then
    return jsonb_build_object('arquivo_id', v_ex.id, 'situacao', case when v_ex.fase = 'completo' then 'ja_completo' else 'retomada' end, 'fase', v_ex.fase,
                              'lotes_blocos_ok', v_ex.lotes_blocos_ok, 'lotes_ladrilhos_ok', v_ex.lotes_ladrilhos_ok,
                              'origem_srid', v_ex.origem_srid, 'destino_srid', v_ex.destino_srid, 'convertido', v_ex.origem_srid <> v_ex.destino_srid);
  end if;

  -- Teto de pontos (só para arquivo novo). A soma vale com a trava do cliente já tomada: dois registros do mesmo cliente não passam juntos.
  select * into v_lim from public.fn_superficie_limite(v_c.tenant_id);
  if p_pontos_esperados > v_lim.max_pontos_arquivo then
    raise exception 'O arquivo tem % pontos e passa do limite de % pontos por arquivo.', p_pontos_esperados, v_lim.max_pontos_arquivo using errcode = '23514';
  end if;
  select coalesce(sum(a.pontos_esperados), 0) into v_soma
    from public.superficie_arquivo a where a.tenant_id = v_c.tenant_id;
  if v_soma + p_pontos_esperados > v_lim.max_pontos_cliente then
    -- Sem o total guardado: ele cobre projetos que quem chama talvez não administre.
    raise exception 'Este arquivo (% pontos) passaria do limite de % pontos por cliente.', p_pontos_esperados, v_lim.max_pontos_cliente using errcode = '23514';
  end if;

  insert into public.superficie_arquivo (superficie_id, tenant_id, projeto_id, nome, sha256_original, sha256_comprimido, tamanho_original, tamanho_comprimido,
                                         chave_s3, pontos_esperados, origem_srid, destino_srid, dt_levantamento, resumo, criado_por)
  values (p_superficie, v_c.tenant_id, v_c.projeto_id, v_nome, decode(v_so, 'hex'), decode(v_sc, 'hex'), p_tamanho_original, p_tamanho_comprimido,
          v_chave, p_pontos_esperados, v_origem, v_c.srid, p_dt_levantamento, v_resumo, auth.uid())
  returning id into v_id;

  insert into public.auditoria (tenant_id, project_id, user_id, acao, entidade_tipo, entidade_id, antes, depois)
  values (v_c.tenant_id, v_c.projeto_id, auth.uid(), 'EVENTO', 'superficie', p_superficie, null,
          jsonb_build_object('evento', 'superficie_arquivo_registrado', 'arquivo_id', v_id, 'nome', v_nome, 'sha256_original', v_so, 'tamanho_original', p_tamanho_original,
                             'sha256_comprimido', v_sc, 'tamanho_comprimido', p_tamanho_comprimido, 'pontos_esperados', p_pontos_esperados,
                             'origem_srid', v_origem, 'destino_srid', v_c.srid, 'dt_levantamento', p_dt_levantamento));

  return jsonb_build_object('arquivo_id', v_id, 'situacao', 'novo', 'fase', 'blocos', 'lotes_blocos_ok', 0, 'lotes_ladrilhos_ok', 0,
                            'origem_srid', v_origem, 'destino_srid', v_c.srid, 'convertido', v_origem <> v_c.srid);
end;
$$;

-- Grava um lote de blocos (1 a 64 itens e até 8 MiB decodificados) do arquivo, na fase `blocos`. Cada item: `{"bn", "be", "parte", "sha256", "dados"(base64)}`. Só o administrador do cliente
-- que abriu o arquivo (`criado_por`); outro administrador do mesmo cliente recebe 42501 com o mesmo texto do arquivo que não existe (0216).
-- Item sem `dados`, `sha256`, `bn`, `be` ou `parte` (ou de tipo errado), `dados` acima de 11 200 000 caracteres e lote acima de 8 MiB dão 22023, antes de qualquer outra conferência.
-- Ordem do lote: `p_lote` = `lotes_blocos_ok` grava; menor é reenvio (depois de queda): cada item já precisa estar gravado no arquivo com os mesmos bn, be, parte e bytes (senão 23505) e a resposta
-- é `reenvio` sem gravar; maior dá 23514. Lote que levaria `pontos_gravados` acima de `pontos_esperados` dá 23514. Cada item passa por `fn_superficie_validar_bloco` (22P03);
-- `bn`/`be` de 0 a 200000 e `parte` de 0 a 99 (22023). Arquivo que não existe e arquivo de outro cliente dão a mesma recusa 42501. Trava a superfície (`pg_advisory_xact_lock`) como as outras funções de escrita. Chave já gravada (superfície, bn, be, arquivo, parte): conteúdo igual conta como `ja_existente`; diferente dá 23505 e nada do lote fica.
-- O contador de lotes e os totais sobem na mesma transação. Sem linha de auditoria por lote: o resumo sai em `superficie_arquivo_concluir`.
create or replace function public.superficie_blocos_gravar(p_arquivo uuid, p_lote integer, p_blocos jsonb)
returns jsonb
language plpgsql security definer
set search_path to 'public', 'extensions'
as $$
declare
  v_a record;
  v_c record;
  v_it jsonb;
  v_dados bytea;
  v_decod bytea[] := '{}';
  v_bytes_lote bigint := 0;
  v_bn integer;
  v_be integer;
  v_parte integer;
  v_sha text;
  v_v record;
  v_linhas integer;
  v_recebidos integer := 0;
  v_gravados integer := 0;
  v_ja integer := 0;
  v_pontos bigint := 0;
  v_bytes bigint := 0;
  v_sid uuid;
  v_bns integer[] := '{}';
  v_bes integer[] := '{}';
  v_partes integer[] := '{}';
  v_shas text[] := '{}';
  i integer;
begin
  -- Quem chama é autorizado pela superfície do arquivo, antes de qualquer trava de linha. Arquivo que não existe e arquivo de outro cliente caem na mesma recusa (mesmo texto).
  select a.superficie_id into v_sid from public.superficie_arquivo a where a.id = p_arquivo;
  select * into v_c from public.fn_superficie_contexto(v_sid, true);
  perform pg_advisory_xact_lock(hashtextextended('superficie:' || v_sid::text, 0));
  select * into v_c from public.fn_superficie_contexto(v_sid, true);
  select a.* into v_a from public.superficie_arquivo a where a.id = p_arquivo for update;
  if not found then
    raise exception 'Superfície fora do seu cliente ou da sua concessão.' using errcode = '42501';
  end if;
  -- Só quem abriu o arquivo envia lote dele. Mesma recusa e mesmo texto do arquivo que não existe: quem não abriu não descobre que o arquivo existe.
  if v_a.criado_por is distinct from auth.uid() then
    raise exception 'Superfície fora do seu cliente ou da sua concessão.' using errcode = '42501';
  end if;
  if v_c.anulada then
    raise exception 'A superfície está anulada.' using errcode = '23514';
  end if;
  if v_c.tipo <> 'primitivo' and v_c.estado = 'publicada' then
    raise exception 'A versão já está publicada e não recebe bloco.' using errcode = '23514';
  end if;
  if v_a.fase <> 'blocos' then
    raise exception 'O arquivo não está na fase de blocos (fase %).', v_a.fase using errcode = '23514';
  end if;
  if p_lote is null or p_lote < 0 then
    raise exception 'Número de lote inválido.' using errcode = '22023';
  end if;
  if p_blocos is null or jsonb_typeof(p_blocos) <> 'array' or jsonb_array_length(p_blocos) < 1 or jsonb_array_length(p_blocos) > 64 then
    raise exception 'O lote deve ter de 1 a 64 blocos.' using errcode = '22023';
  end if;

  -- confere o formato de cada item (chave que falta é recusada aqui, antes de qualquer trabalho), decodifica uma vez e confere o limite de bytes do lote à medida que soma
  for i in 0 .. jsonb_array_length(p_blocos) - 1 loop
    v_it := p_blocos -> i;
    if coalesce(jsonb_typeof(v_it), '') <> 'object'
       or coalesce(jsonb_typeof(v_it -> 'dados'), '') <> 'string' or coalesce(jsonb_typeof(v_it -> 'sha256'), '') <> 'string'
       or coalesce(jsonb_typeof(v_it -> 'bn'), '') <> 'number' or coalesce(jsonb_typeof(v_it -> 'be'), '') <> 'number' or coalesce(jsonb_typeof(v_it -> 'parte'), '') <> 'number' then
      raise exception 'O bloco % do lote não tem o formato esperado (bn, be, parte, sha256 e dados).', i + 1 using errcode = '22023';
    end if;
    if length(v_it ->> 'dados') > 11200000 then
      raise exception 'O bloco % do lote passa do tamanho máximo.', i + 1 using errcode = '22023';
    end if;
    if (v_it ->> 'bn') !~ '^-?[0-9]{1,9}$' or (v_it ->> 'be') !~ '^-?[0-9]{1,9}$' or (v_it ->> 'parte') !~ '^-?[0-9]{1,9}$' then
      raise exception 'O bloco % do lote precisa de bn, be e parte inteiros.', i + 1 using errcode = '22023';
    end if;
    v_bn := (v_it ->> 'bn')::integer;
    v_be := (v_it ->> 'be')::integer;
    v_parte := (v_it ->> 'parte')::integer;
    if v_bn not between 0 and 200000 or v_be not between 0 and 200000 or v_parte not between 0 and 99 then
      raise exception 'O bloco % do lote tem bn ou be fora de 0 a 200000 ou parte fora de 0 a 99.', i + 1 using errcode = '22023';
    end if;
    v_sha := lower(v_it ->> 'sha256');
    if v_sha !~ '^[0-9a-f]{64}$' then
      raise exception 'O bloco % do lote precisa de um sha256 de 64 hexadecimais.', i + 1 using errcode = '22023';
    end if;
    begin
      v_dados := decode(v_it ->> 'dados', 'base64');
    exception when others then
      raise exception 'O bloco % do lote não é base64 válido.', i + 1 using errcode = '22P03';
    end;
    v_bytes_lote := v_bytes_lote + octet_length(v_dados);
    if v_bytes_lote > 8388608 then
      raise exception 'O lote passa de 8 MiB.' using errcode = '22023';
    end if;
    v_decod := v_decod || v_dados;
    v_bns := v_bns || v_bn;
    v_bes := v_bes || v_be;
    v_partes := v_partes || v_parte;
    v_shas := v_shas || v_sha;
  end loop;

  -- Reenvio (lote já contado): cada item precisa já estar gravado neste arquivo, com o mesmo bn, be, parte e os mesmos bytes (hash dos bytes recebidos, não o informado).
  if p_lote < v_a.lotes_blocos_ok then
    for i in 1 .. array_length(v_bns, 1) loop
      if not exists (select 1 from public.superficie_bloco b
                      where b.superficie_id = v_a.superficie_id and b.arquivo_id = p_arquivo and b.bn = v_bns[i] and b.be = v_bes[i] and b.parte = v_partes[i]
                        and b.sha256 = sha256(v_decod[i])) then
        raise exception 'Reenvio com conteúdo diferente do gravado.' using errcode = '23505', detail = format('bn=%s, be=%s, parte=%s', v_bns[i], v_bes[i], v_partes[i]);
      end if;
    end loop;
    return jsonb_build_object('recebidos', jsonb_array_length(p_blocos), 'gravados', 0, 'ja_existentes', 0, 'pontos_gravados', 0, 'bytes_gravados', 0,
                              'lotes_blocos_ok', v_a.lotes_blocos_ok, 'reenvio', true);
  end if;
  if p_lote > v_a.lotes_blocos_ok then
    raise exception 'Lote fora de ordem: esperado %, recebido %.', v_a.lotes_blocos_ok, p_lote using errcode = '23514';
  end if;

  for i in 0 .. jsonb_array_length(p_blocos) - 1 loop
    v_it := p_blocos -> i;
    v_dados := v_decod[i + 1];
    v_recebidos := v_recebidos + 1;
    v_bn := v_bns[i + 1];
    v_be := v_bes[i + 1];
    v_parte := v_partes[i + 1];
    v_sha := v_shas[i + 1];

    select * into v_v from public.fn_superficie_validar_bloco(v_dados, v_bn, v_be, v_parte, v_sha);

    insert into public.superficie_bloco (superficie_id, bn, be, arquivo_id, parte, tenant_id, projeto_id, n_pontos, n_min, n_max, e_min, e_max, z_min, z_max, sha256, dados)
    values (v_a.superficie_id, v_bn, v_be, p_arquivo, v_parte, v_c.tenant_id, v_c.projeto_id, v_v.n, v_v.n_min, v_v.n_max, v_v.e_min, v_v.e_max, v_v.z_min, v_v.z_max,
            decode(v_sha, 'hex'), v_dados)
    on conflict (superficie_id, bn, be, arquivo_id, parte) do nothing;
    get diagnostics v_linhas = row_count;
    if v_linhas = 1 then
      v_gravados := v_gravados + 1;
      v_pontos := v_pontos + v_v.n;
      v_bytes := v_bytes + octet_length(v_dados);
      if v_a.pontos_gravados + v_pontos > v_a.pontos_esperados then
        raise exception 'O lote passa dos pontos esperados do arquivo (gravados %, neste lote %, esperados %).', v_a.pontos_gravados, v_pontos, v_a.pontos_esperados using errcode = '23514';
      end if;
    elsif exists (select 1 from public.superficie_bloco b
                   where b.superficie_id = v_a.superficie_id and b.bn = v_bn and b.be = v_be and b.arquivo_id = p_arquivo and b.parte = v_parte
                     and b.sha256 = decode(v_sha, 'hex')) then
      v_ja := v_ja + 1;
    else
      raise exception 'Bloco já gravado com conteúdo diferente.' using errcode = '23505', detail = format('bn=%s, be=%s, parte=%s', v_bn, v_be, v_parte);
    end if;
  end loop;

  update public.superficie_arquivo
     set lotes_blocos_ok = lotes_blocos_ok + 1, blocos_gravados = blocos_gravados + v_gravados, pontos_gravados = pontos_gravados + v_pontos
   where id = p_arquivo;

  return jsonb_build_object('recebidos', v_recebidos, 'gravados', v_gravados, 'ja_existentes', v_ja, 'pontos_gravados', v_pontos, 'bytes_gravados', v_bytes,
                            'lotes_blocos_ok', v_a.lotes_blocos_ok + 1, 'reenvio', false);
end;
$$;

-- Mesmos privilégios da 0215 para as duas funções trocadas.
revoke all on function public.superficie_arquivo_registrar(uuid, text, text, bigint, text, bigint, text, bigint, integer, text, text, date, jsonb) from public, anon;
revoke all on function public.superficie_blocos_gravar(uuid, integer, jsonb) from public, anon;
grant execute on function public.superficie_arquivo_registrar(uuid, text, text, bigint, text, bigint, text, bigint, integer, text, text, date, jsonb) to authenticated;
grant execute on function public.superficie_blocos_gravar(uuid, integer, jsonb) to authenticated;
