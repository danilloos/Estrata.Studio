-- Superfície topográfica inteira no banco, fatia 1: tabelas, travas, acesso e as funções de registro e de gravação dos blocos medidos.
--
-- O que entra. Quatro tabelas, quatro gatilhos de trava (um deles recusa o TRUNCATE do bloco) e dez funções:
--   `superficie`           uma linha por superfície (terreno primitivo, projeto ou executado); nasce com o fuso UTM de destino e o datum vertical, que não mudam depois.
--   `superficie_arquivo`   um arquivo carregado: hash, objeto no armazenamento, andamento da carga (retomada) e a prova da conversão de fuso (origem e destino).
--   `superficie_bloco`     os pontos medidos, em blocos de 100 m x 100 m (`bytea` SBL1, big-endian; 12 bytes por ponto). É o dado medido e fica travado.
--   `superficie_ladrilho`  relevo de 1 m derivado (raster 128 x 128). Só a tabela e o acesso entram aqui; as funções que gravam o ladrilho e refazem a grade são de outra fatia.
-- Funções: `fn_superficie_contexto`, `fn_superficie_i4` e `fn_superficie_validar_bloco` (internas); `superficie_registrar`, `superficie_publicar`, `superficie_anular`,
-- `superficie_arquivo_registrar`, `superficie_blocos_gravar`, `superficie_arquivo_concluir` e `superficie_resumo`.
--
-- Decisões que moldam este arquivo.
--   1. Medida repetida no mesmo lugar com cotas diferentes: todas ficam (nada é fundido). Quem lê mostra a do levantamento mais recente; por isso o arquivo guarda `dt_levantamento`
--      e a superfície guarda `dt_levantamento`, `criado_em` e `versao`. A leitura é de outra fatia.
--   2. Levantamento em dois fusos UTM: tudo é convertido para um fuso só e a superfície é uma só. A superfície guarda o `srid` de destino; cada arquivo guarda o `origem_srid` e o
--      `destino_srid` (cópia do da superfície), para a conversão poder ser conferida. Os blocos guardam sempre coordenadas no fuso da superfície. Fuso de origem diferente
--      NÃO recusa o arquivo; datum vertical diferente recusa (23514).
--   3. Só arquivo com carga completa e conferida (`fase = 'completo'`) é visível para quem lê: vale na política de acesso de arquivo, de bloco e de ladrilho e no `superficie_resumo`.
--      O administrador do cliente enxerga a lista de arquivos em carga (para retomar), mas também não lê os blocos deles.
--   4. Superfície não tem eixo nem km: troca de eixo não toca nestas tabelas.
--
-- Acesso. Leitura por RLS (cliente, concessão no escopo e superfície publicada e não anulada; o administrador também vê a superfície em carga). `dados` e `rast` não têm
-- privilégio de leitura para `authenticated`: só as funções de leitura (outra fatia) os devolvem. Nenhum papel escreve direto: as políticas restritivas negam e o privilégio de escrita nem existe.
-- Quem grava é o administrador do cliente, por função `security definer` (modelo: `cadastro_topografia_gravar`, 0213).
--
-- Raster. A coluna `rast` usa a extensão `postgis_raster` (PostGIS 3.5). Local e no CI ela vem no shim (`db/bootstrap/00_plataforma_shim.sql`); no Neon o `create extension` abaixo a cria.
-- Desfazer: as tabelas são novas; para voltar, apagar as quatro e as dez funções (não há dado de outra tabela ligado a elas). Nada aqui roda no Neon sem ordem do dono.

create extension if not exists postgis_raster with schema public;

-- ---------------------------------------------------------------------------
-- 1. Tabelas
-- ---------------------------------------------------------------------------

-- Uma linha por superfície. Terreno primitivo: uma só vigente por concessão (índice parcial), que continua aceitando arquivos. Projeto e executado: uma linha por versão.
-- `versao` = maior versão do mesmo (concessão, tipo, nome) mais 1, também no primitivo (a anulada fica guardada e o novo primitivo sobe a versão).
create table if not exists public.superficie (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenant(id) on delete cascade,
  projeto_id uuid not null references public.projeto(id) on delete cascade,
  tipo text not null,
  nome text not null,
  versao integer not null,
  srid integer not null,
  datum_vertical text not null,
  dt_levantamento date,
  estado text not null,
  criado_por uuid not null,
  criado_em timestamptz not null default now(),
  publicada_em timestamptz,
  anulada_em timestamptz,
  anulada_por uuid,
  anulada_motivo text,
  constraint superficie_uk unique (projeto_id, tipo, nome, versao),
  constraint superficie_tipo_check check (tipo in ('primitivo', 'projeto', 'executado')),
  constraint superficie_estado_check check (estado in ('em_carga', 'publicada')),
  constraint superficie_nome_check check (char_length(btrim(nome)) between 1 and 80),
  constraint superficie_versao_check check (versao >= 1),
  constraint superficie_srid_check check (srid between 31978 and 31985 or srid between 31972 and 31976),
  constraint superficie_datum_check check (char_length(btrim(datum_vertical)) between 1 and 60),
  constraint superficie_publicada_check check ((estado = 'publicada') = (publicada_em is not null)),
  constraint superficie_anulada_check check ((anulada_em is null) = (anulada_por is null) and (anulada_em is null) = (anulada_motivo is null))
);

create unique index if not exists superficie_primitivo_vigente_uk on public.superficie (projeto_id) where tipo = 'primitivo' and anulada_em is null;
create index if not exists ix_superficie_projeto on public.superficie (projeto_id);

-- Um arquivo carregado (LandXML). O banco calcula a chave do objeto: `superficies/<cliente>/<superficie>/<sha256 do original>.xml.gz`.
-- `fase`: blocos -> ladrilhos -> completo. `lotes_*_ok` = próximo lote esperado (retomada).
create table if not exists public.superficie_arquivo (
  id uuid primary key default gen_random_uuid(),
  superficie_id uuid not null references public.superficie(id) on delete cascade,
  tenant_id uuid not null,
  projeto_id uuid not null,
  nome text not null,
  sha256_original bytea not null,
  sha256_comprimido bytea,
  tamanho_original bigint,
  tamanho_comprimido bigint,
  chave_s3 text not null,
  pontos_esperados bigint not null,
  origem_srid integer not null,
  destino_srid integer not null,
  dt_levantamento date,
  resumo jsonb not null default '{}'::jsonb,
  fase text not null default 'blocos',
  lotes_blocos_ok integer not null default 0,
  lotes_ladrilhos_ok integer not null default 0,
  blocos_gravados integer not null default 0,
  pontos_gravados bigint not null default 0,
  ladrilhos_gravados integer not null default 0,
  criado_por uuid not null,
  criado_em timestamptz not null default now(),
  concluido_em timestamptz,
  constraint superficie_arquivo_uk unique (superficie_id, sha256_original),
  constraint superficie_arquivo_fase_check check (fase in ('blocos', 'ladrilhos', 'completo')),
  constraint superficie_arquivo_nome_check check (char_length(btrim(nome)) between 1 and 200 and nome !~ '[/\\]'),
  constraint superficie_arquivo_sha_check check (octet_length(sha256_original) = 32 and (sha256_comprimido is null or octet_length(sha256_comprimido) = 32)),
  constraint superficie_arquivo_tamanho_check check ((tamanho_original is null or tamanho_original > 0) and (tamanho_comprimido is null or tamanho_comprimido > 0)),
  constraint superficie_arquivo_pontos_check check (pontos_esperados > 0),
  constraint superficie_arquivo_srid_check check ((origem_srid between 31978 and 31985 or origem_srid between 31972 and 31976)
                                                 and (destino_srid between 31978 and 31985 or destino_srid between 31972 and 31976)),
  constraint superficie_arquivo_contadores_check check (lotes_blocos_ok >= 0 and lotes_ladrilhos_ok >= 0 and blocos_gravados >= 0 and pontos_gravados >= 0 and ladrilhos_gravados >= 0),
  constraint superficie_arquivo_resumo_check check (jsonb_typeof(resumo) = 'object')
);

create index if not exists ix_superficie_arquivo_superficie on public.superficie_arquivo (superficie_id);

-- Os pontos medidos: uma linha = os pontos de um arquivo dentro de um quadrado de 100 m. `bn`/`be` = índice do bloco (floor(coordenada em 0,1 mm / 1 000 000)).
-- `dados` (formato SBL1 versão 1, big-endian): 440 bytes de cabeçalho (assinatura, versão, n, caixa, 101 inícios de célula de 10 m) e 12 bytes por ponto (norte, leste, cota; int32 em 0,1 mm).
-- A chave primária é o índice espacial: a leitura sempre filtra por superfície e por pares (bn, be) exatos.
create table if not exists public.superficie_bloco (
  superficie_id uuid not null references public.superficie(id) on delete cascade,
  bn integer not null,
  be integer not null,
  arquivo_id uuid not null references public.superficie_arquivo(id) on delete cascade,
  parte smallint not null default 0,
  tenant_id uuid not null,
  projeto_id uuid not null,
  n_pontos integer not null,
  n_min integer not null,
  n_max integer not null,
  e_min integer not null,
  e_max integer not null,
  z_min integer not null,
  z_max integer not null,
  sha256 bytea not null,
  dados bytea not null,
  criado_em timestamptz not null default now(),
  constraint superficie_bloco_pk primary key (superficie_id, bn, be, arquivo_id, parte),
  constraint superficie_bloco_indice_check check (bn between 0 and 200000 and be between 0 and 200000 and parte between 0 and 99),
  constraint superficie_bloco_n_check check (n_pontos between 1 and 250000),
  constraint superficie_bloco_tamanho_check check (octet_length(dados) = 440 + 12 * n_pontos),
  constraint superficie_bloco_caixa_check check (n_min between 0 and 999999 and n_max between 0 and 999999 and e_min between 0 and 999999 and e_max between 0 and 999999
                                                 and n_min <= n_max and e_min <= e_max and z_min <= z_max),
  constraint superficie_bloco_sha_check check (octet_length(sha256) = 32)
);

-- Sem compressão: a leitura extrai trechos de 4 bytes com `substr`, e com `external` o Postgres busca só a fatia pedida do TOAST.
alter table public.superficie_bloco alter column dados set storage external;
create index if not exists ix_superficie_bloco_arquivo on public.superficie_bloco (arquivo_id);

-- Relevo de 1 m derivado do TIN do arquivo (raster 128 x 128, célula de 1 m; banda 1 = cota 32BF, banda 2 = maior aresta da face 8BUI). Pode ser refeito; não é fonte de número lido.
-- A tabela e o acesso existem nesta fatia; as funções que gravam e apagam ladrilho vêm depois.
create table if not exists public.superficie_ladrilho (
  superficie_id uuid not null references public.superficie(id) on delete cascade,
  tn integer not null,
  te integer not null,
  tenant_id uuid not null,
  projeto_id uuid not null,
  rast raster not null,
  celulas_com_dado integer not null,
  geracao integer not null default 1,
  arquivo_id uuid references public.superficie_arquivo(id) on delete cascade,
  algoritmo text not null,
  gerado_por uuid,
  gerado_em timestamptz not null default now(),
  constraint superficie_ladrilho_pk primary key (superficie_id, tn, te),
  constraint superficie_ladrilho_indice_check check (tn >= 0 and te >= 0),
  constraint superficie_ladrilho_celulas_check check (celulas_com_dado between 1 and 16384),
  constraint superficie_ladrilho_geracao_check check (geracao >= 1),
  constraint superficie_ladrilho_algoritmo_check check (char_length(btrim(algoritmo)) between 1 and 40)
);

create index if not exists ix_superficie_ladrilho_arquivo on public.superficie_ladrilho (arquivo_id);

-- ---------------------------------------------------------------------------
-- 2. Trava
-- ---------------------------------------------------------------------------

-- Bloco medido: nunca muda e nunca se apaga, salvo quando a superfície pai já não existe (cascata da concessão ou do cliente). Modelo: `fn_eixo_perfil_trava_topografia` (0213).
-- O TRUNCATE (gatilho de comando, sem linha) é recusado sempre.
create or replace function public.fn_superficie_bloco_trava()
returns trigger
language plpgsql security definer
set search_path to 'public'
as $$
begin
  if tg_op = 'TRUNCATE' then
    raise exception 'A medida da superfície é travada: a tabela de blocos não pode ser esvaziada.' using errcode = '23514';
  end if;
  if tg_op = 'DELETE' then
    if exists (select 1 from public.superficie where id = old.superficie_id) then
      raise exception 'A medida da superfície é travada: o bloco % x % não pode ser apagado.', old.bn, old.be using errcode = '23514';
    end if;
    return old;
  end if;
  raise exception 'A medida da superfície é travada: o bloco % x % não pode ser alterado.', old.bn, old.be using errcode = '23514';
end;
$$;

-- Superfície: só muda `estado` (de em_carga para publicada, uma vez, com `publicada_em`) e `anulada_*` (de vazio para preenchido, uma vez). O resto é imutável.
-- Apagar só vale quando a concessão ou o cliente já não existe (cascata).
create or replace function public.fn_superficie_trava()
returns trigger
language plpgsql security definer
set search_path to 'public'
as $$
begin
  if tg_op = 'DELETE' then
    if exists (select 1 from public.projeto where id = old.projeto_id) and exists (select 1 from public.tenant where id = old.tenant_id) then
      raise exception 'A superfície "%" (versão %) é travada: não pode ser apagada. Use a anulação.', old.nome, old.versao using errcode = '23514';
    end if;
    return old;
  end if;
  if new.id is distinct from old.id or new.tenant_id is distinct from old.tenant_id or new.projeto_id is distinct from old.projeto_id or new.tipo is distinct from old.tipo
     or new.nome is distinct from old.nome or new.versao is distinct from old.versao or new.srid is distinct from old.srid
     or new.datum_vertical is distinct from old.datum_vertical or new.dt_levantamento is distinct from old.dt_levantamento
     or new.criado_por is distinct from old.criado_por or new.criado_em is distinct from old.criado_em then
    raise exception 'A superfície "%" (versão %) é travada: cliente, concessão, tipo, nome, versão, fuso, datum, data e autor não mudam.', old.nome, old.versao using errcode = '23514';
  end if;
  if old.estado is distinct from new.estado then
    if not (old.estado = 'em_carga' and new.estado = 'publicada' and old.publicada_em is null and new.publicada_em is not null) then
      raise exception 'A superfície "%" só passa de em carga para publicada, uma vez.', old.nome using errcode = '23514';
    end if;
  elsif old.publicada_em is distinct from new.publicada_em then
    raise exception 'A data de publicação da superfície "%" não muda.', old.nome using errcode = '23514';
  end if;
  if old.anulada_em is not null
     and (new.anulada_em is distinct from old.anulada_em or new.anulada_por is distinct from old.anulada_por or new.anulada_motivo is distinct from old.anulada_motivo) then
    raise exception 'A anulação da superfície "%" não muda.', old.nome using errcode = '23514';
  end if;
  return new;
end;
$$;

-- Arquivo: imutáveis a superfície, o nome, os hashes, os tamanhos, a chave, os pontos esperados, as zonas, a data e a autoria. Podem mudar `fase`, os contadores, `resumo` e `concluido_em`.
-- `lotes_blocos_ok`, `blocos_gravados` e `pontos_gravados` só sobem. A fase só avança (blocos, ladrilhos, completo); a única volta é de completo para ladrilhos (a grade é derivada e pode ser refeita).
-- Apagar só vale quando a superfície pai já não existe.
create or replace function public.fn_superficie_arquivo_trava()
returns trigger
language plpgsql security definer
set search_path to 'public'
as $$
declare
  v_ro integer;
  v_rn integer;
begin
  if tg_op = 'DELETE' then
    if exists (select 1 from public.superficie where id = old.superficie_id) then
      raise exception 'O arquivo "%" é travado: não pode ser apagado.', old.nome using errcode = '23514';
    end if;
    return old;
  end if;
  if new.id is distinct from old.id or new.superficie_id is distinct from old.superficie_id or new.tenant_id is distinct from old.tenant_id or new.projeto_id is distinct from old.projeto_id
     or new.nome is distinct from old.nome or new.sha256_original is distinct from old.sha256_original or new.sha256_comprimido is distinct from old.sha256_comprimido
     or new.tamanho_original is distinct from old.tamanho_original or new.tamanho_comprimido is distinct from old.tamanho_comprimido or new.chave_s3 is distinct from old.chave_s3
     or new.pontos_esperados is distinct from old.pontos_esperados or new.origem_srid is distinct from old.origem_srid or new.destino_srid is distinct from old.destino_srid
     or new.dt_levantamento is distinct from old.dt_levantamento or new.criado_por is distinct from old.criado_por or new.criado_em is distinct from old.criado_em then
    raise exception 'O arquivo "%" é travado: nome, hashes, tamanhos, chave, pontos esperados, fusos, data e autoria não mudam.', old.nome using errcode = '23514';
  end if;
  if new.lotes_blocos_ok < old.lotes_blocos_ok or new.blocos_gravados < old.blocos_gravados or new.pontos_gravados < old.pontos_gravados then
    raise exception 'O arquivo "%": o andamento da fase de blocos só sobe.', old.nome using errcode = '23514';
  end if;
  v_ro := case old.fase when 'blocos' then 1 when 'ladrilhos' then 2 else 3 end;
  v_rn := case new.fase when 'blocos' then 1 when 'ladrilhos' then 2 else 3 end;
  if v_rn < v_ro and not (old.fase = 'completo' and new.fase = 'ladrilhos') then
    raise exception 'O arquivo "%": a fase só avança (de % para % não vale).', old.nome, old.fase, new.fase using errcode = '23514';
  end if;
  return new;
end;
$$;

drop trigger if exists trg_superficie_bloco_trava on public.superficie_bloco;
create trigger trg_superficie_bloco_trava before update or delete on public.superficie_bloco
  for each row execute function public.fn_superficie_bloco_trava();
drop trigger if exists trg_superficie_bloco_trava_truncate on public.superficie_bloco;
create trigger trg_superficie_bloco_trava_truncate before truncate on public.superficie_bloco
  for each statement execute function public.fn_superficie_bloco_trava();
drop trigger if exists trg_superficie_trava on public.superficie;
create trigger trg_superficie_trava before update or delete on public.superficie
  for each row execute function public.fn_superficie_trava();
drop trigger if exists trg_superficie_arquivo_trava on public.superficie_arquivo;
create trigger trg_superficie_arquivo_trava before update or delete on public.superficie_arquivo
  for each row execute function public.fn_superficie_arquivo_trava();

revoke all on function public.fn_superficie_bloco_trava() from public, anon, authenticated;
revoke all on function public.fn_superficie_trava() from public, anon, authenticated;
revoke all on function public.fn_superficie_arquivo_trava() from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- 3. Acesso (RLS e privilégios)
-- ---------------------------------------------------------------------------

alter table public.superficie enable row level security;
alter table public.superficie_arquivo enable row level security;
alter table public.superficie_bloco enable row level security;
alter table public.superficie_ladrilho enable row level security;

-- Leitura. A superfície em carga e a anulada ficam fora para quem lê (o administrador do cliente vê a em carga, para retomar). Só o arquivo completo é visível
-- (o administrador vê a lista de arquivos em carga, mas nenhum bloco nem ladrilho dele). As subconsultas passam pela RLS da tabela de cima.
drop policy if exists superficie_select on public.superficie;
create policy superficie_select on public.superficie for select
  using (tenant_id = (select public.current_tenant_id()) and projeto_id in (select public.user_project_ids())
         and anulada_em is null and (estado = 'publicada' or (select public.is_tenant_admin())));

drop policy if exists superficie_arquivo_select on public.superficie_arquivo;
create policy superficie_arquivo_select on public.superficie_arquivo for select
  using (tenant_id = (select public.current_tenant_id()) and projeto_id in (select public.user_project_ids())
         and (fase = 'completo' or (select public.is_tenant_admin()))
         and superficie_id in (select s.id from public.superficie s));

drop policy if exists superficie_bloco_select on public.superficie_bloco;
create policy superficie_bloco_select on public.superficie_bloco for select
  using (tenant_id = (select public.current_tenant_id()) and projeto_id in (select public.user_project_ids())
         and arquivo_id in (select a.id from public.superficie_arquivo a where a.fase = 'completo'));

-- Atenção para as fatias seguintes: `arquivo_id` nulo deixa o ladrilho visível para quem lê (a condição abaixo só filtra quando há arquivo). Nunca grave ladrilho com `arquivo_id` nulo
-- antes de o arquivo estar completo: o ladrilho de um arquivo ainda em carga vazaria para o leitor.
drop policy if exists superficie_ladrilho_select on public.superficie_ladrilho;
create policy superficie_ladrilho_select on public.superficie_ladrilho for select
  using (tenant_id = (select public.current_tenant_id()) and projeto_id in (select public.user_project_ids())
         and superficie_id in (select s.id from public.superficie s)
         and (arquivo_id is null or arquivo_id in (select a.id from public.superficie_arquivo a where a.fase = 'completo')));

-- Nenhuma política permissiva de escrita; as três restritivas negam de qualquer jeito.
drop policy if exists leitor_sem_escrita_ins on public.superficie;
create policy leitor_sem_escrita_ins on public.superficie as restrictive for insert to authenticated with check (false);
drop policy if exists leitor_sem_escrita_upd on public.superficie;
create policy leitor_sem_escrita_upd on public.superficie as restrictive for update to authenticated using (false) with check (false);
drop policy if exists leitor_sem_escrita_del on public.superficie;
create policy leitor_sem_escrita_del on public.superficie as restrictive for delete to authenticated using (false);

drop policy if exists leitor_sem_escrita_ins on public.superficie_arquivo;
create policy leitor_sem_escrita_ins on public.superficie_arquivo as restrictive for insert to authenticated with check (false);
drop policy if exists leitor_sem_escrita_upd on public.superficie_arquivo;
create policy leitor_sem_escrita_upd on public.superficie_arquivo as restrictive for update to authenticated using (false) with check (false);
drop policy if exists leitor_sem_escrita_del on public.superficie_arquivo;
create policy leitor_sem_escrita_del on public.superficie_arquivo as restrictive for delete to authenticated using (false);

drop policy if exists leitor_sem_escrita_ins on public.superficie_bloco;
create policy leitor_sem_escrita_ins on public.superficie_bloco as restrictive for insert to authenticated with check (false);
drop policy if exists leitor_sem_escrita_upd on public.superficie_bloco;
create policy leitor_sem_escrita_upd on public.superficie_bloco as restrictive for update to authenticated using (false) with check (false);
drop policy if exists leitor_sem_escrita_del on public.superficie_bloco;
create policy leitor_sem_escrita_del on public.superficie_bloco as restrictive for delete to authenticated using (false);

drop policy if exists leitor_sem_escrita_ins on public.superficie_ladrilho;
create policy leitor_sem_escrita_ins on public.superficie_ladrilho as restrictive for insert to authenticated with check (false);
drop policy if exists leitor_sem_escrita_upd on public.superficie_ladrilho;
create policy leitor_sem_escrita_upd on public.superficie_ladrilho as restrictive for update to authenticated using (false) with check (false);
drop policy if exists leitor_sem_escrita_del on public.superficie_ladrilho;
create policy leitor_sem_escrita_del on public.superficie_ladrilho as restrictive for delete to authenticated using (false);

-- Privilégios: só leitura, e nas tabelas de bloco e de ladrilho sem as colunas pesadas (`dados` e `rast` só saem pelas funções de leitura).
revoke all on public.superficie, public.superficie_arquivo, public.superficie_bloco, public.superficie_ladrilho from public, anon, authenticated;
grant select on public.superficie to authenticated;
grant select on public.superficie_arquivo to authenticated;
grant select (superficie_id, bn, be, arquivo_id, parte, tenant_id, projeto_id, n_pontos, n_min, n_max, e_min, e_max, z_min, z_max, sha256, criado_em)
  on public.superficie_bloco to authenticated;
grant select (superficie_id, tn, te, tenant_id, projeto_id, celulas_com_dado, geracao, arquivo_id, algoritmo, gerado_por, gerado_em)
  on public.superficie_ladrilho to authenticated;

-- ---------------------------------------------------------------------------
-- 4. Funções internas
-- ---------------------------------------------------------------------------

-- Quem chama, e a superfície. Leitura (`p_escrita` falso): superfície do cliente, na concessão do usuário, publicada (ou o administrador) e não anulada.
-- Escrita: só o administrador do cliente, em concessão em que pode escrever; a superfície anulada ou em carga é devolvida (quem chama decide). 42501 nos dois.
create or replace function public.fn_superficie_contexto(p_superficie uuid, p_escrita boolean)
returns table (tenant_id uuid, projeto_id uuid, tipo text, estado text, srid integer, datum_vertical text, anulada boolean)
language plpgsql stable security definer
set search_path to 'public'
as $$
#variable_conflict use_column
declare
  v record;
  v_escrita boolean := coalesce(p_escrita, false);
begin
  if v_escrita and not (select public.is_tenant_admin()) then
    raise exception 'Sem permissão para a superfície.' using errcode = '42501';
  end if;
  select s.* into v
    from public.superficie s
   where s.id = p_superficie
     and s.tenant_id = (select public.current_tenant_id())
     and s.projeto_id in (select public.user_project_ids())
     and (not v_escrita or s.projeto_id in (select public.pode_escrever_projeto_ids()))
     and (v_escrita or (s.anulada_em is null and (s.estado = 'publicada' or (select public.is_tenant_admin()))));
  if not found then
    raise exception 'Superfície fora do seu cliente ou da sua concessão.' using errcode = '42501';
  end if;
  return query select v.tenant_id, v.projeto_id, v.tipo, v.estado, v.srid, v.datum_vertical, (v.anulada_em is not null);
end;
$$;

-- Lê 4 bytes em ordem de rede (big-endian), com sinal, a partir da posição `p_pos` (base 0, como na tabela do formato).
create or replace function public.fn_superficie_i4(p_dados bytea, p_pos integer)
returns integer
language sql immutable parallel safe
set search_path to 'public'
as $$
  select (('x' || encode(substr(p_dados, p_pos + 1, 4), 'hex'))::bit(32))::integer
$$;

-- Confere um bloco SBL1 (versão 1) inteiro e devolve o que a linha da tabela guarda. Recusa com 22P03 (detalhe: bn, be e parte): menos de 440 bytes, assinatura ou versão erradas,
-- bytes reservados 5 a 7 do cabeçalho diferentes de zero, n fora de 1..250000, tamanho diferente de 440 + 12 n, hash que não bate, ponto fora de 0..999 999, caixa do cabeçalho diferente da dos pontos, início das células
-- que não começa em 0, não cresce ou não termina em n, e ponto fora da célula de 10 m declarada.
create or replace function public.fn_superficie_validar_bloco(p_dados bytea, p_bn integer, p_be integer, p_parte integer, p_sha256 text)
returns table (n integer, n_min integer, n_max integer, e_min integer, e_max integer, z_min integer, z_max integer)
language plpgsql stable
set search_path to 'public'
as $$
declare
  v_det text := format('bn=%s, be=%s, parte=%s', p_bn, p_be, p_parte);
  v_n integer;
  v_nmin integer; v_nmax integer; v_emin integer; v_emax integer; v_zmin integer; v_zmax integer;
begin
  if p_dados is null or octet_length(p_dados) < 440 then
    raise exception 'Bloco malformado: menos de 440 bytes.' using errcode = '22P03', detail = v_det;
  end if;
  if substr(p_dados, 1, 4) <> decode('53424c31', 'hex') or get_byte(p_dados, 4) <> 1 then
    raise exception 'Bloco malformado: assinatura ou versão do formato errada.' using errcode = '22P03', detail = v_det;
  end if;
  -- Cabeçalho: bytes 0 a 3 assinatura, 4 versão, 5 a 7 reservados (devem ser zero), 8 a 11 n. Em base 1 (substr), os reservados começam na posição 6 e têm 3 bytes.
  if substr(p_dados, 6, 3) <> decode('000000', 'hex') then
    raise exception 'Bloco malformado: os bytes reservados do cabeçalho (5 a 7) não são zero.' using errcode = '22P03', detail = v_det;
  end if;
  v_n := public.fn_superficie_i4(p_dados, 8);
  if v_n < 1 or v_n > 250000 then
    raise exception 'Bloco malformado: o número de pontos fica fora de 1 a 250000.' using errcode = '22P03', detail = v_det;
  end if;
  if octet_length(p_dados) <> 440 + 12 * v_n then
    raise exception 'Bloco malformado: o tamanho não é 440 + 12 x pontos.' using errcode = '22P03', detail = v_det;
  end if;
  if encode(sha256(p_dados), 'hex') <> lower(coalesce(p_sha256, '')) then
    raise exception 'Bloco malformado: o hash informado não bate com o conteúdo.' using errcode = '22P03', detail = v_det;
  end if;

  select min(t.dn), max(t.dn), min(t.de), max(t.de), min(t.dz), max(t.dz)
    into v_nmin, v_nmax, v_emin, v_emax, v_zmin, v_zmax
    from (select public.fn_superficie_i4(p_dados, 440 + 4 * i) as dn,
                 public.fn_superficie_i4(p_dados, 440 + 4 * v_n + 4 * i) as de,
                 public.fn_superficie_i4(p_dados, 440 + 8 * v_n + 4 * i) as dz
            from generate_series(0, v_n - 1) i) t;
  if v_nmin < 0 or v_nmax > 999999 or v_emin < 0 or v_emax > 999999 then
    raise exception 'Bloco malformado: há ponto fora de 0 a 999999.' using errcode = '22P03', detail = v_det;
  end if;
  if public.fn_superficie_i4(p_dados, 12) <> v_nmin or public.fn_superficie_i4(p_dados, 16) <> v_nmax
     or public.fn_superficie_i4(p_dados, 20) <> v_emin or public.fn_superficie_i4(p_dados, 24) <> v_emax
     or public.fn_superficie_i4(p_dados, 28) <> v_zmin or public.fn_superficie_i4(p_dados, 32) <> v_zmax then
    raise exception 'Bloco malformado: a caixa do cabeçalho não bate com a dos pontos.' using errcode = '22P03', detail = v_det;
  end if;

  if public.fn_superficie_i4(p_dados, 36) <> 0 or public.fn_superficie_i4(p_dados, 36 + 400) <> v_n
     or exists (select 1 from generate_series(0, 99) c
                 where public.fn_superficie_i4(p_dados, 36 + 4 * c) > public.fn_superficie_i4(p_dados, 36 + 4 * (c + 1))
                    or public.fn_superficie_i4(p_dados, 36 + 4 * (c + 1)) > v_n) then
    raise exception 'Bloco malformado: o índice das células de 10 m não começa em 0, não cresce ou não termina em n.' using errcode = '22P03', detail = v_det;
  end if;
  if exists (select 1
               from generate_series(0, 99) c
              cross join lateral generate_series(public.fn_superficie_i4(p_dados, 36 + 4 * c), public.fn_superficie_i4(p_dados, 36 + 4 * (c + 1)) - 1) i
              where (public.fn_superficie_i4(p_dados, 440 + 4 * i) / 100000) * 10 + public.fn_superficie_i4(p_dados, 440 + 4 * v_n + 4 * i) / 100000 <> c) then
    raise exception 'Bloco malformado: há ponto fora da célula de 10 m declarada.' using errcode = '22P03', detail = v_det;
  end if;

  return query select v_n, v_nmin, v_nmax, v_emin, v_emax, v_zmin, v_zmax;
end;
$$;

revoke all on function public.fn_superficie_contexto(uuid, boolean) from public, anon, authenticated;
revoke all on function public.fn_superficie_i4(bytea, integer) from public, anon, authenticated;
revoke all on function public.fn_superficie_validar_bloco(bytea, integer, integer, integer, text) from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- 5. Registrar, publicar e anular a superfície
-- ---------------------------------------------------------------------------

-- Cria a superfície no fuso UTM SIRGAS 2000 de destino (hemisfério S: fusos 18 a 25; N: 18 a 22) e devolve `{superficie_id, versao, estado, srid}`. Só o administrador do cliente,
-- em concessão em que escreve (42501). Recusas (22023 salvo o dito): tipo; nome de 1 a 80; hemisfério e fuso; datum vertical vazio ou com mais de 60 caracteres; data no futuro; justificativa de 5 a 500
-- (22001 acima de 500); segundo primitivo vigente na concessão (23505). O primitivo nasce publicada e continua recebendo arquivos; projeto e executado nascem em carga e só publicam por `superficie_publicar`.
create or replace function public.superficie_registrar(
  p_projeto uuid, p_tipo text, p_nome text, p_fuso integer, p_hemisferio text, p_datum_vertical text, p_dt_levantamento date, p_justificativa text)
returns jsonb
language plpgsql security definer
set search_path to 'public', 'extensions'
as $$
declare
  v_tenant uuid;
  v_nome text := btrim(coalesce(p_nome, ''), E' \t\r\n');
  v_hem text := upper(btrim(coalesce(p_hemisferio, '')));
  v_datum text := nullif(btrim(coalesce(p_datum_vertical, ''), E' \t\r\n'), '');
  v_just text := nullif(btrim(coalesce(p_justificativa, ''), E' \t\r\n'), '');
  v_srid integer;
  v_versao integer;
  v_estado text;
  v_id uuid;
begin
  if not (select public.is_tenant_admin()) then
    raise exception 'Sem permissão para a superfície.' using errcode = '42501';
  end if;
  select p.tenant_id into v_tenant
    from public.projeto p
   where p.id = p_projeto
     and p.tenant_id = (select public.current_tenant_id())
     and p.id in (select public.user_project_ids())
     and p.id in (select public.pode_escrever_projeto_ids());
  if not found then
    raise exception 'Concessão fora do seu cliente ou da sua permissão de escrita.' using errcode = '42501';
  end if;
  if p_tipo is null or p_tipo not in ('primitivo', 'projeto', 'executado') then
    raise exception 'Tipo de superfície inválido (use primitivo, projeto ou executado).' using errcode = '22023';
  end if;
  if char_length(v_nome) < 1 or char_length(v_nome) > 80 then
    raise exception 'O nome da superfície deve ter de 1 a 80 caracteres.' using errcode = '22023';
  end if;
  if v_hem not in ('S', 'N') then
    raise exception 'Hemisfério inválido (use S ou N).' using errcode = '22023';
  end if;
  if p_fuso is null or (v_hem = 'S' and p_fuso not between 18 and 25) or (v_hem = 'N' and p_fuso not between 18 and 22) then
    raise exception 'Fuso UTM inválido para o hemisfério %.', v_hem using errcode = '22023';
  end if;
  if v_datum is null then
    raise exception 'Informe o datum vertical da superfície.' using errcode = '22023';
  end if;
  if char_length(v_datum) > 60 then
    raise exception 'O datum vertical passa de 60 caracteres.' using errcode = '22023';
  end if;
  if p_dt_levantamento is not null and p_dt_levantamento > current_date then
    raise exception 'A data do levantamento está no futuro.' using errcode = '22023';
  end if;
  if v_just is null or char_length(v_just) < 5 then
    raise exception 'A justificativa é obrigatória (mínimo de 5 caracteres).' using errcode = '22023';
  end if;
  if char_length(v_just) > 500 then
    raise exception 'A justificativa passa de 500 caracteres.' using errcode = '22001';
  end if;
  v_srid := case v_hem when 'S' then 31960 + p_fuso else 31954 + p_fuso end;

  perform pg_advisory_xact_lock(hashtextextended('superficie:' || p_projeto::text || p_tipo || v_nome, 0));
  if p_tipo = 'primitivo' and exists (select 1 from public.superficie where projeto_id = p_projeto and tipo = 'primitivo' and anulada_em is null) then
    raise exception 'Esta concessão já tem terreno primitivo. Envie arquivos novos a ele.' using errcode = '23505';
  end if;
  select coalesce(max(s.versao), 0) + 1 into v_versao
    from public.superficie s where s.projeto_id = p_projeto and s.tipo = p_tipo and s.nome = v_nome;
  v_estado := case when p_tipo = 'primitivo' then 'publicada' else 'em_carga' end;

  insert into public.superficie (tenant_id, projeto_id, tipo, nome, versao, srid, datum_vertical, dt_levantamento, estado, criado_por, publicada_em)
  values (v_tenant, p_projeto, p_tipo, v_nome, v_versao, v_srid, v_datum, p_dt_levantamento, v_estado, auth.uid(),
          case when v_estado = 'publicada' then now() end)
  returning id into v_id;

  insert into public.auditoria (tenant_id, project_id, user_id, acao, entidade_tipo, entidade_id, antes, depois)
  values (v_tenant, p_projeto, auth.uid(), 'EVENTO', 'superficie', v_id, null,
          jsonb_build_object('evento', 'superficie_registrada', 'justificativa', v_just, 'tipo', p_tipo, 'nome', v_nome, 'versao', v_versao,
                             'srid', v_srid, 'fuso', p_fuso, 'hemisferio', v_hem, 'datum_vertical', v_datum, 'dt_levantamento', p_dt_levantamento));

  return jsonb_build_object('superficie_id', v_id, 'versao', v_versao, 'estado', v_estado, 'srid', v_srid);
end;
$$;

-- Publica a versão de uma superfície de projeto ou executado. Recusa (23514): superfície anulada ou já publicada (o primitivo nasce publicado); sem nenhum arquivo; algum arquivo que não está completo.
-- Justificativa de 5 a 500 (22023; 22001 acima de 500). Depois de publicada a versão não recebe arquivo.
create or replace function public.superficie_publicar(p_superficie uuid, p_justificativa text)
returns jsonb
language plpgsql security definer
set search_path to 'public', 'extensions'
as $$
declare
  v_c record;
  v_just text := nullif(btrim(coalesce(p_justificativa, ''), E' \t\r\n'), '');
  v_total integer;
  v_abertos integer;
  v_em timestamptz := now();
begin
  select * into v_c from public.fn_superficie_contexto(p_superficie, true);
  perform pg_advisory_xact_lock(hashtextextended('superficie:' || p_superficie::text, 0));
  select * into v_c from public.fn_superficie_contexto(p_superficie, true);
  if v_just is null or char_length(v_just) < 5 then
    raise exception 'A justificativa é obrigatória (mínimo de 5 caracteres).' using errcode = '22023';
  end if;
  if char_length(v_just) > 500 then
    raise exception 'A justificativa passa de 500 caracteres.' using errcode = '22001';
  end if;
  if v_c.anulada then
    raise exception 'A superfície está anulada.' using errcode = '23514';
  end if;
  if v_c.estado = 'publicada' then
    raise exception 'A superfície já está publicada.' using errcode = '23514';
  end if;
  select count(*), count(*) filter (where a.fase <> 'completo') into v_total, v_abertos
    from public.superficie_arquivo a where a.superficie_id = p_superficie;
  if v_total = 0 then
    raise exception 'A superfície não tem arquivo carregado.' using errcode = '23514';
  end if;
  if v_abertos > 0 then
    raise exception 'Há % arquivo(s) com a carga incompleta.', v_abertos using errcode = '23514';
  end if;

  update public.superficie set estado = 'publicada', publicada_em = v_em where id = p_superficie;

  insert into public.auditoria (tenant_id, project_id, user_id, acao, entidade_tipo, entidade_id, antes, depois)
  values (v_c.tenant_id, v_c.projeto_id, auth.uid(), 'EVENTO', 'superficie', p_superficie, jsonb_build_object('estado', 'em_carga'),
          jsonb_build_object('evento', 'superficie_publicada', 'justificativa', v_just, 'arquivos', v_total));

  return jsonb_build_object('superficie_id', p_superficie, 'estado', 'publicada', 'publicada_em', v_em, 'arquivos', v_total);
end;
$$;

-- Tira a superfície de uso sem apagar nada (datum errado, versão lançada por engano). Libera o índice do primitivo vigente. Motivo de 5 a 500 caracteres (22023); já anulada (23514).
create or replace function public.superficie_anular(p_superficie uuid, p_motivo text)
returns void
language plpgsql security definer
set search_path to 'public', 'extensions'
as $$
declare
  v_c record;
  v_mot text := nullif(btrim(coalesce(p_motivo, ''), E' \t\r\n'), '');
begin
  select * into v_c from public.fn_superficie_contexto(p_superficie, true);
  perform pg_advisory_xact_lock(hashtextextended('superficie:' || p_superficie::text, 0));
  select * into v_c from public.fn_superficie_contexto(p_superficie, true);
  if v_mot is null or char_length(v_mot) < 5 or char_length(v_mot) > 500 then
    raise exception 'O motivo da anulação deve ter de 5 a 500 caracteres.' using errcode = '22023';
  end if;
  if v_c.anulada then
    raise exception 'A superfície já está anulada.' using errcode = '23514';
  end if;

  update public.superficie set anulada_em = now(), anulada_por = auth.uid(), anulada_motivo = v_mot where id = p_superficie;

  insert into public.auditoria (tenant_id, project_id, user_id, acao, entidade_tipo, entidade_id, antes, depois)
  values (v_c.tenant_id, v_c.projeto_id, auth.uid(), 'EVENTO', 'superficie', p_superficie, jsonb_build_object('estado', v_c.estado),
          jsonb_build_object('evento', 'superficie_anulada', 'motivo', v_mot));
end;
$$;

-- ---------------------------------------------------------------------------
-- 6. Arquivo: registrar, gravar os blocos e concluir
-- ---------------------------------------------------------------------------

-- Registra o arquivo da carga e devolve `{arquivo_id, situacao, fase, lotes_blocos_ok, lotes_ladrilhos_ok, origem_srid, destino_srid, convertido}`; `situacao` = novo, retomada ou ja_completo
-- (mesmo hash do original já na superfície; nada é alterado). Só o administrador do cliente. Confere nesta ordem: superfície anulada ou publicada de projeto/executado (23514); hashes de 64 hexadecimais,
-- tamanhos e pontos esperados maiores que zero, nome sem caminho de até 200, data, hemisfério e fuso de origem (22023; 22001 no nome longo); a chave do objeto, que o banco calcula e compara (22023);
-- o datum vertical igual ao da superfície, sem diferença de caixa nem de espaços (23514). Fuso de origem diferente do da superfície NÃO recusa: `origem_srid` e `destino_srid` guardam a conversão.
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
begin
  select * into v_c from public.fn_superficie_contexto(p_superficie, true);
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

-- Grava um lote de blocos (1 a 64 itens e até 8 MiB decodificados) do arquivo, na fase `blocos`. Cada item: `{"bn", "be", "parte", "sha256", "dados"(base64)}`. Só o administrador do cliente.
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

-- Passa a fase do arquivo adiante e devolve as contagens. De `blocos` para `ladrilhos`: exige `pontos_gravados` = `pontos_esperados` (23514). De `ladrilhos` para `completo`:
-- exige `p_resumo.ladrilhos_esperados` (inteiro) igual a `ladrilhos_gravados` (22023 se faltar; 23514 se diferir) e carimba `concluido_em`. Arquivo já completo: 23514. O resumo é somado ao do arquivo.
-- Grava o evento `superficie_arquivo_concluido` em `auditoria` a cada mudança de fase, com as contagens e o hash do original.
create or replace function public.superficie_arquivo_concluir(p_arquivo uuid, p_resumo jsonb)
returns jsonb
language plpgsql security definer
set search_path to 'public', 'extensions'
as $$
declare
  v_a record;
  v_c record;
  v_nova text;
  v_esp bigint;
  v_resumo jsonb := coalesce(p_resumo, '{}'::jsonb);
  v_bytes bigint;
  v_sid uuid;
begin
  -- Mesma ordem de `superficie_blocos_gravar`: autoriza pela superfície, trava a superfície, só então trava a linha do arquivo (recusa igual para arquivo inexistente e alheio).
  select a.superficie_id into v_sid from public.superficie_arquivo a where a.id = p_arquivo;
  select * into v_c from public.fn_superficie_contexto(v_sid, true);
  perform pg_advisory_xact_lock(hashtextextended('superficie:' || v_sid::text, 0));
  select * into v_c from public.fn_superficie_contexto(v_sid, true);
  select a.* into v_a from public.superficie_arquivo a where a.id = p_arquivo for update;
  if not found then
    raise exception 'Superfície fora do seu cliente ou da sua concessão.' using errcode = '42501';
  end if;
  if jsonb_typeof(v_resumo) <> 'object' then
    raise exception 'O resumo deve ser um objeto JSON.' using errcode = '22023';
  end if;
  if octet_length(v_resumo::text) > 16384 then
    raise exception 'O resumo passa de 16 kB.' using errcode = '22001';
  end if;
  if v_c.anulada then
    raise exception 'A superfície está anulada.' using errcode = '23514';
  end if;
  if v_c.tipo <> 'primitivo' and v_c.estado = 'publicada' then
    raise exception 'A versão já está publicada e não recebe arquivo.' using errcode = '23514';
  end if;

  if v_a.fase = 'blocos' then
    if v_a.pontos_gravados <> v_a.pontos_esperados then
      raise exception 'Faltam pontos: gravados %, esperados %.', v_a.pontos_gravados, v_a.pontos_esperados using errcode = '23514';
    end if;
    v_nova := 'ladrilhos';
  elsif v_a.fase = 'ladrilhos' then
    if (v_resumo ->> 'ladrilhos_esperados') is null or (v_resumo ->> 'ladrilhos_esperados') !~ '^[0-9]{1,9}$' then
      raise exception 'Informe ladrilhos_esperados (inteiro) no resumo.' using errcode = '22023';
    end if;
    v_esp := (v_resumo ->> 'ladrilhos_esperados')::bigint;
    if v_esp <> v_a.ladrilhos_gravados then
      raise exception 'Ladrilhos gravados (%) diferentes dos esperados (%).', v_a.ladrilhos_gravados, v_esp using errcode = '23514';
    end if;
    v_nova := 'completo';
  else
    raise exception 'O arquivo já está completo.' using errcode = '23514';
  end if;

  update public.superficie_arquivo
     set fase = v_nova, resumo = resumo || v_resumo, concluido_em = case when v_nova = 'completo' then now() else concluido_em end
   where id = p_arquivo;

  select coalesce(sum(pg_column_size(b.dados)), 0) into v_bytes from public.superficie_bloco b where b.arquivo_id = p_arquivo;

  insert into public.auditoria (tenant_id, project_id, user_id, acao, entidade_tipo, entidade_id, antes, depois)
  values (v_c.tenant_id, v_c.projeto_id, auth.uid(), 'EVENTO', 'superficie', v_a.superficie_id, jsonb_build_object('fase', v_a.fase),
          jsonb_build_object('evento', 'superficie_arquivo_concluido', 'arquivo_id', p_arquivo, 'fase', v_nova, 'sha256_original', encode(v_a.sha256_original, 'hex'),
                             'blocos_gravados', v_a.blocos_gravados, 'pontos_gravados', v_a.pontos_gravados, 'ladrilhos_gravados', v_a.ladrilhos_gravados,
                             'bytes_blocos', v_bytes, 'resumo', v_resumo));

  return jsonb_build_object('arquivo_id', p_arquivo, 'fase', v_nova, 'blocos_gravados', v_a.blocos_gravados, 'pontos_gravados', v_a.pontos_gravados,
                            'ladrilhos_gravados', v_a.ladrilhos_gravados, 'bytes_blocos', v_bytes);
end;
$$;

-- ---------------------------------------------------------------------------
-- 7. Leitura: resumo
-- ---------------------------------------------------------------------------

-- Resumo da superfície para a tela e para o freio de tamanho do script. Quem lê (cliente e concessão no escopo, superfície publicada e não anulada; 42501 fora disso) só conta
-- arquivo completo: `arquivos`, `arquivos_completos`, `blocos`, `pontos`, `bytes_blocos` (soma de `pg_column_size`), `ladrilhos`, `bytes_ladrilhos`, a caixa dos blocos em metros
-- (`caixa_norte_m` e `caixa_leste_m`, [mínimo, máximo] ou nulo sem bloco) e `datum_vertical`, `srid`, `versao`, `estado`. O administrador do cliente vê `arquivos` com os que estão em carga e,
-- a mais, `arquivos_em_carga` e `bytes_blocos_em_carga`; os blocos em carga nunca entram nas outras contas.
create or replace function public.superficie_resumo(p_superficie uuid)
returns jsonb
language plpgsql stable security definer
set search_path to 'public', 'extensions'
as $$
declare
  v_c record;
  v_s record;
  v_admin boolean := (select public.is_tenant_admin());
  v_arq bigint;
  v_comp bigint;
  v_carga bigint;
  v_b record;
  v_l record;
  v_bytes_carga bigint;
  v_r jsonb;
begin
  select * into v_c from public.fn_superficie_contexto(p_superficie, false);
  select s.versao, s.estado, s.datum_vertical, s.srid, s.dt_levantamento into v_s from public.superficie s where s.id = p_superficie;
  select count(*), count(*) filter (where a.fase = 'completo'), count(*) filter (where a.fase <> 'completo')
    into v_arq, v_comp, v_carga from public.superficie_arquivo a where a.superficie_id = p_superficie;
  select count(*) as blocos, coalesce(sum(b.n_pontos), 0) as pontos, coalesce(sum(pg_column_size(b.dados)), 0) as bytes,
         min(b.bn * 100 + b.n_min / 10000.0) as nmin, max(b.bn * 100 + b.n_max / 10000.0) as nmax,
         min(b.be * 100 + b.e_min / 10000.0) as emin, max(b.be * 100 + b.e_max / 10000.0) as emax
    into v_b
    from public.superficie_bloco b
    join public.superficie_arquivo a on a.id = b.arquivo_id and a.fase = 'completo'
   where b.superficie_id = p_superficie;
  select count(*) as ladrilhos, coalesce(sum(pg_column_size(l.rast)), 0) as bytes
    into v_l
    from public.superficie_ladrilho l
    left join public.superficie_arquivo a on a.id = l.arquivo_id
   where l.superficie_id = p_superficie and (l.arquivo_id is null or a.fase = 'completo');

  v_r := jsonb_build_object(
    'arquivos', case when v_admin then v_arq else v_comp end,
    'arquivos_completos', v_comp,
    'blocos', v_b.blocos, 'pontos', v_b.pontos, 'bytes_blocos', v_b.bytes,
    'ladrilhos', v_l.ladrilhos, 'bytes_ladrilhos', v_l.bytes,
    'caixa_norte_m', case when v_b.blocos = 0 then null else jsonb_build_array(v_b.nmin, v_b.nmax) end,
    'caixa_leste_m', case when v_b.blocos = 0 then null else jsonb_build_array(v_b.emin, v_b.emax) end,
    'datum_vertical', v_s.datum_vertical, 'srid', v_s.srid, 'versao', v_s.versao, 'estado', v_s.estado);
  if v_admin then
    select coalesce(sum(pg_column_size(b.dados)), 0) into v_bytes_carga
      from public.superficie_bloco b join public.superficie_arquivo a on a.id = b.arquivo_id and a.fase <> 'completo'
     where b.superficie_id = p_superficie;
    v_r := v_r || jsonb_build_object('arquivos_em_carga', v_carga, 'bytes_blocos_em_carga', v_bytes_carga);
  end if;
  return v_r;
end;
$$;

-- ---------------------------------------------------------------------------
-- 8. Acesso às funções
-- ---------------------------------------------------------------------------

revoke all on function public.superficie_registrar(uuid, text, text, integer, text, text, date, text) from public, anon;
revoke all on function public.superficie_publicar(uuid, text) from public, anon;
revoke all on function public.superficie_anular(uuid, text) from public, anon;
revoke all on function public.superficie_arquivo_registrar(uuid, text, text, bigint, text, bigint, text, bigint, integer, text, text, date, jsonb) from public, anon;
revoke all on function public.superficie_blocos_gravar(uuid, integer, jsonb) from public, anon;
revoke all on function public.superficie_arquivo_concluir(uuid, jsonb) from public, anon;
revoke all on function public.superficie_resumo(uuid) from public, anon;
grant execute on function public.superficie_registrar(uuid, text, text, integer, text, text, date, text) to authenticated;
grant execute on function public.superficie_publicar(uuid, text) to authenticated;
grant execute on function public.superficie_anular(uuid, text) to authenticated;
grant execute on function public.superficie_arquivo_registrar(uuid, text, text, bigint, text, bigint, text, bigint, integer, text, text, date, jsonb) to authenticated;
grant execute on function public.superficie_blocos_gravar(uuid, integer, jsonb) to authenticated;
grant execute on function public.superficie_arquivo_concluir(uuid, jsonb) to authenticated;
grant execute on function public.superficie_resumo(uuid) to authenticated;
