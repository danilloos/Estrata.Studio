-- ============================================================================
-- 0221_superficie_original_confirmado.sql — Superfície topográfica: o banco só conclui o arquivo depois de o comando de carga avisar que conferiu o original no armazenamento.
-- ============================================================================
-- O que entra: uma coluna nova, uma função nova e uma função trocada (`create or replace`, mesma assinatura).
--   `superficie_arquivo.objeto_conferido_em` (timestamptz, anulável): o instante em que o comando de carga avisou que conferiu o original comprimido guardado no armazenamento (tamanho e resumo sha256
--   do objeto iguais aos que o registro do arquivo guarda). Nulo = ninguém avisou. Só a função abaixo grava a coluna.
--   `superficie_arquivo_objeto_confirmar(arquivo, tamanho, sha256_comprimido)`: o aviso do comando. Confere tamanho e resumo contra o registro do arquivo e carimba a coluna.
--   `superficie_arquivo_concluir(arquivo, resumo)` (0215, troca): recusa (23514) quando `objeto_conferido_em` é nulo.
-- Decisões que moldam este arquivo.
--   1. O banco não alcança o armazenamento: a função é um AVISO do comando, não uma prova. O desenho da decisão do dono (2026-12-24) barra o esquecimento (concluir sem ter conferido o original)
--      e a chamada direta por engano; NÃO barra quem declara de propósito o tamanho e o resumo certos sem ter conferido nada. É sabido e aceito.
--   2. Quem pode confirmar: as mesmas regras do envio de lote (0216) — administrador do cliente dono da superfície, em concessão em que escreve (`fn_superficie_contexto(..., true)`), e SÓ quem abriu o
--      arquivo (`criado_por`). Arquivo que não existe, arquivo de outro cliente e arquivo aberto por outra pessoa dão o mesmo 42501 e o mesmo texto (quem não abriu não descobre que o arquivo existe).
--      Trava a superfície (`pg_advisory_xact_lock`) como as outras funções de escrita, antes da linha do arquivo.
--   3. O que se compara: o tamanho e o resumo sha256 do objeto comprimido que o comando mediu no armazenamento (HEAD) contra `tamanho_comprimido` e `sha256_comprimido` do registro (o mesmo texto hexadecimal
--      que `superficie_arquivo_registrar` recebe; maiúsculas e espaços nas pontas são aceitos). Diferente (ou registro sem esses campos) dá 23514 e nada é gravado.
--   4. Chamar de novo é permitido: só atualiza o carimbo. A auditoria (`superficie_arquivo_objeto_conferido`) é gravada só na PRIMEIRA confirmação do arquivo.
--   5. Arquivo já `completo`: a função confere tamanho e resumo (recusa igual) e, se bate, devolve a resposta SEM mudar nada (nem o carimbo, nem a auditoria): o arquivo concluído antes da 0221 não é
--      alterado e a rodada do comando "arquivo já completo" não depende da função. (Escolha: aceitar. Recusar quebraria quem confirma de novo por rotina.)
--   6. Onde `superficie_arquivo_concluir` exige o carimbo: nas DUAS etapas (fim da fase de blocos, para `ladrilhos`; e fim da fase de ladrilhos, para `completo`), depois das conferências próprias de
--      cada etapa (pontos gravados; ladrilhos esperados). Assim o relevo de 1 m, que vem em fatia posterior, só é gerado de um original já conferido, e nenhuma etapa fecha sem o aviso. Arquivo já
--      `completo` não é afetado (continua dando "já está completo").
--   7. Arquivo em andamento registrado antes da 0221 tem o carimbo nulo: precisa de nova rodada do comando de carga (a retomada confere o objeto, avisa o banco e conclui). Nada se perde.
--   8. A coluna nova entra no `select` que `authenticated` já tem na tabela; a trava de atualização do arquivo (0215/0219) não a lista entre as imutáveis, então a função (dono do banco) a grava, e quem
--      usa o aplicativo não atualiza nada na tabela (sem privilégio de escrita): atualização direta dá 42501.
-- Acesso: `security definer`, `search_path` fixo, `anon` não executa, `authenticated` executa.
-- Como desfazer: recolocar o corpo de `superficie_arquivo_concluir` pelo da 0215; `drop function public.superficie_arquivo_objeto_confirmar(uuid, bigint, text);` e, se quiser, `alter table
--   public.superficie_arquivo drop column objeto_conferido_em;`. Nada aqui roda no Neon sem ordem do dono.
-- ============================================================================

-- ---------------------------------------------------------------------------
-- 1. Coluna
-- ---------------------------------------------------------------------------

alter table public.superficie_arquivo add column if not exists objeto_conferido_em timestamptz;

-- ---------------------------------------------------------------------------
-- 2. Confirmar o original guardado no armazenamento
-- ---------------------------------------------------------------------------

-- Confirma que o original comprimido do arquivo foi conferido no armazenamento e devolve `{arquivo_id, fase, conferido_em, primeira}`. Só quem abriu o arquivo (administrador do cliente). Confere nesta
-- ordem: quem chama, a superfície e a autoria (42501, mesmo texto para arquivo inexistente, alheio e aberto por outra pessoa); tamanho e resumo contra o registro (23514, nada gravado). Arquivo
-- `completo`: devolve sem mudar nada (`primeira` falso). Senão carimba `objeto_conferido_em` (de novo, se já havia) e grava `superficie_arquivo_objeto_conferido` em `auditoria` só na primeira vez.
create or replace function public.superficie_arquivo_objeto_confirmar(p_arquivo uuid, p_tamanho bigint, p_sha256_comprimido text)
returns jsonb
language plpgsql security definer
set search_path to 'public', 'extensions'
as $$
declare
  v_a record;
  v_c record;
  v_sid uuid;
  v_sha text := lower(btrim(coalesce(p_sha256_comprimido, ''), E' \t\r\n'));
  v_primeira boolean;
  v_em timestamptz;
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
  -- Só quem abriu o arquivo confirma o original dele; mesma recusa e mesmo texto do arquivo que não existe.
  if v_a.criado_por is distinct from auth.uid() then
    raise exception 'Superfície fora do seu cliente ou da sua concessão.' using errcode = '42501';
  end if;
  if p_tamanho is distinct from v_a.tamanho_comprimido then
    raise exception 'O original no armazenamento não confere com o registro do arquivo "%": o tamanho informado é %, o registrado é %. Nada foi gravado.',
      v_a.nome, coalesce(p_tamanho::text, 'nulo'), coalesce(v_a.tamanho_comprimido::text, 'nulo') using errcode = '23514';
  end if;
  if v_sha is distinct from encode(v_a.sha256_comprimido, 'hex') then
    raise exception 'O original no armazenamento não confere com o registro do arquivo "%": o resumo sha256 informado é diferente do registrado. Nada foi gravado.', v_a.nome using errcode = '23514';
  end if;

  if v_a.fase = 'completo' then
    return jsonb_build_object('arquivo_id', p_arquivo, 'fase', v_a.fase, 'conferido_em', v_a.objeto_conferido_em, 'primeira', false);
  end if;

  v_primeira := v_a.objeto_conferido_em is null;
  v_em := now();
  update public.superficie_arquivo set objeto_conferido_em = v_em where id = p_arquivo;

  if v_primeira then
    insert into public.auditoria (tenant_id, project_id, user_id, acao, entidade_tipo, entidade_id, antes, depois)
    values (v_c.tenant_id, v_c.projeto_id, auth.uid(), 'EVENTO', 'superficie', v_a.superficie_id, jsonb_build_object('objeto_conferido_em', null),
            jsonb_build_object('evento', 'superficie_arquivo_objeto_conferido', 'arquivo_id', p_arquivo, 'fase', v_a.fase, 'sha256_original', encode(v_a.sha256_original, 'hex'),
                               'sha256_comprimido', v_sha, 'tamanho_comprimido', p_tamanho, 'chave_s3', v_a.chave_s3));
  end if;

  return jsonb_build_object('arquivo_id', p_arquivo, 'fase', v_a.fase, 'conferido_em', v_em, 'primeira', v_primeira);
end;
$$;

-- ---------------------------------------------------------------------------
-- 3. Concluir exige o original conferido
-- ---------------------------------------------------------------------------

-- Passa a fase do arquivo adiante e devolve as contagens. De `blocos` para `ladrilhos`: exige `pontos_gravados` = `pontos_esperados` (23514). De `ladrilhos` para `completo`:
-- exige `p_resumo.ladrilhos_esperados` (inteiro) igual a `ladrilhos_gravados` (22023 se faltar; 23514 se diferir) e carimba `concluido_em`. Arquivo já completo: 23514. O resumo é somado ao do arquivo.
-- NOVO (0221): em cada uma das duas etapas, depois das conferências dela, recusa com 23514 o arquivo cujo `objeto_conferido_em` é nulo (o comando de carga ainda não avisou que conferiu o original).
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
    if v_a.objeto_conferido_em is null then
      raise exception 'O original do arquivo "%" ainda não foi conferido no armazenamento: rode o comando de carga de novo para conferir o original e concluir.', v_a.nome using errcode = '23514';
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
    if v_a.objeto_conferido_em is null then
      raise exception 'O original do arquivo "%" ainda não foi conferido no armazenamento: rode o comando de carga de novo para conferir o original e concluir.', v_a.nome using errcode = '23514';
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
-- 4. Acesso às funções
-- ---------------------------------------------------------------------------

revoke all on function public.superficie_arquivo_objeto_confirmar(uuid, bigint, text) from public, anon;
revoke all on function public.superficie_arquivo_concluir(uuid, jsonb) from public, anon;
grant execute on function public.superficie_arquivo_objeto_confirmar(uuid, bigint, text) to authenticated;
grant execute on function public.superficie_arquivo_concluir(uuid, jsonb) to authenticated;
