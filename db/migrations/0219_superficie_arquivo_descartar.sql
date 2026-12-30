-- ============================================================================
-- 0219_superficie_arquivo_descartar.sql — Superfície topográfica: descarte de arquivo com carga parada.
-- ============================================================================
-- O que entra: uma função nova (`superficie_arquivo_descartar`) e duas funções de trava trocadas (`create or replace`, corpo inteiro da 0215 mais uma exceção estreita).
--   `superficie_arquivo_descartar(arquivo, justificativa)`: o administrador do cliente dono da superfície descarta um arquivo cuja carga parou e NUNCA foi concluída. Os blocos de
--   pontos do arquivo e a linha do arquivo saem do banco; o descarte fica na trilha de auditoria (`superficie_arquivo_descartado`).
--   `fn_superficie_bloco_trava` e `fn_superficie_arquivo_trava` (troca): o DELETE de bloco e o de arquivo passam a valer só quando a transação traz a marca `estrata.superficie_descarte` igual ao
--   id do arquivo E o arquivo não está completo e não tem `concluido_em`. Sem a marca, tudo continua travado como na 0215.
-- Decisões que moldam este arquivo.
--   1. Forma: APAGAR os blocos e a linha do arquivo (e não marcar o arquivo como descartado). Só assim os pontos saem do banco, a soma do teto (0216) deixa de contar o arquivo e o MESMO arquivo
--      original (mesmo hash, chave única da superfície) pode ser registrado de novo. Marcar como descartado exigiria coluna nova, trocar a chave única, mexer em cada leitura, no teto e na RLS, e ainda
--      deixaria os pontos no banco. A prova do que existiu fica na auditoria (nome, hashes, chave do objeto, contagens, justificativa, quem e quando).
--   2. Quem pode: o administrador do cliente dono da superfície, em concessão em que escreve (`fn_superficie_contexto(..., true)`, a mesma checagem das outras funções de escrita). NÃO precisa ser quem abriu
--      o arquivo. Administrador de outro cliente, usuário sem papel de administrador e arquivo que não existe dão 42501; o administrador de outro cliente recebe o mesmo texto do arquivo que não existe.
--   3. Quando: só arquivo que nunca chegou ao fim da carga. Recusa (23514) o arquivo com `fase = 'completo'` e, na dúvida, também o que tem `concluido_em` preenchido (o esquema não guarda "já foi completo
--      alguma vez", e a 0215 permite a volta de completo para ladrilhos), o que tem `ladrilhos_gravados` maior que zero ou qualquer linha em `superficie_ladrilho` ligada ao arquivo.
--      Arquivo em `blocos`, ou em `ladrilhos` sem nenhum ladrilho, é descartável. Superfície anulada não impede: o descarte é o único jeito de liberar o teto do cliente.
--   4. Como passa pelas travas: sem `session_replication_role` e sem `disable trigger`. A função liga a marca `estrata.superficie_descarte` (id do arquivo, só na transação) antes de apagar e a desliga
--      depois; as duas travas só deixam apagar quando a marca é igual ao id do arquivo e o arquivo ainda não está completo e não tem `concluido_em`. Atualizar bloco, esvaziar a tabela e apagar bloco ou arquivo
--      sem a marca (ou com a marca de outro arquivo) seguem recusados. Nenhuma função da superfície dá o DELETE a quem usa o aplicativo: não há privilégio de escrita nas tabelas.
--   5. Trava de concorrência: a mesma ordem do registro de arquivo da 0216 — primeiro a trava do CLIENTE (`superficie-teto:`), depois a da superfície —, para a soma do teto não correr com um registro
--      simultâneo do mesmo cliente.
--   6. Limite: o objeto do arquivo (`chave_s3`) NÃO é apagado: o banco não alcança o armazenamento. A chave fica na auditoria; quem opera apaga o objeto no armazenamento depois (ver docs/cadastro-rodoviario.md).
-- Acesso: `security definer`, `search_path` fixo, `anon` não executa, `authenticated` executa.
-- Como desfazer: `drop function public.superficie_arquivo_descartar(uuid, text);` e recolocar o corpo das duas funções de trava pelo da 0215 (sem a exceção). Nada aqui roda no Neon sem ordem do dono.
-- ============================================================================

-- ---------------------------------------------------------------------------
-- 1. Travas trocadas (corpo da 0215 mais a exceção do descarte)
-- ---------------------------------------------------------------------------

-- Bloco medido: nunca muda e nunca se apaga, salvo quando a superfície pai já não existe (cascata da concessão ou do cliente) e, novo na 0219, no descarte de arquivo parado:
-- a marca `estrata.superficie_descarte` da transação igual ao `arquivo_id` do bloco e o arquivo ainda sem fase `completo` e sem `concluido_em`. O TRUNCATE é recusado sempre.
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
      if coalesce(current_setting('estrata.superficie_descarte', true), '') = old.arquivo_id::text
         and exists (select 1 from public.superficie_arquivo a where a.id = old.arquivo_id and a.fase <> 'completo' and a.concluido_em is null) then
        return old;
      end if;
      raise exception 'A medida da superfície é travada: o bloco % x % não pode ser apagado.', old.bn, old.be using errcode = '23514';
    end if;
    return old;
  end if;
  raise exception 'A medida da superfície é travada: o bloco % x % não pode ser alterado.', old.bn, old.be using errcode = '23514';
end;
$$;

-- Arquivo: imutáveis a superfície, o nome, os hashes, os tamanhos, a chave, os pontos esperados, as zonas, a data e a autoria. Podem mudar `fase`, os contadores, `resumo` e `concluido_em`.
-- `lotes_blocos_ok`, `blocos_gravados` e `pontos_gravados` só sobem. A fase só avança (blocos, ladrilhos, completo); a única volta é de completo para ladrilhos (a grade é derivada e pode ser refeita).
-- Apagar só vale quando a superfície pai já não existe e, novo na 0219, no descarte de arquivo parado: a marca `estrata.superficie_descarte` da transação igual ao id do arquivo e o arquivo sem fase
-- `completo` e sem `concluido_em`.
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
      if coalesce(current_setting('estrata.superficie_descarte', true), '') = old.id::text and old.fase <> 'completo' and old.concluido_em is null then
        return old;
      end if;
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

revoke all on function public.fn_superficie_bloco_trava() from public, anon, authenticated;
revoke all on function public.fn_superficie_arquivo_trava() from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- 2. Descartar o arquivo com carga parada
-- ---------------------------------------------------------------------------

-- Descarta um arquivo cuja carga parou e nunca foi concluída, e devolve `{arquivo_id, superficie_id, fase, pontos_esperados, blocos_removidos, pontos_removidos}`. Só o administrador do cliente dono da
-- superfície (não precisa ser quem abriu o arquivo). Confere nesta ordem: quem chama e a superfície do arquivo (42501; arquivo que não existe e arquivo de outro cliente dão o mesmo texto); justificativa de
-- 5 a 500 caracteres (22023; 22001 acima de 500); arquivo `completo` (23514); arquivo com `concluido_em`, `ladrilhos_gravados` ou algum ladrilho (23514). Apaga os blocos e o arquivo (a marca de transação abre as
-- travas só para este arquivo), grava `superficie_arquivo_descartado` em `auditoria` (quem descartou e quando pela linha da auditoria; no `depois`: justificativa, nome, `sha256_original` e `sha256_comprimido`, `chave_s3`, fase, `aberto_por` e `aberto_em`
-- = `criado_por` e `criado_em` do arquivo, `pontos_esperados`, `pontos_gravados`, `blocos_gravados` e as contagens removidas; no `antes`, a fase) e desliga a marca. O objeto do armazenamento NÃO é apagado.
create or replace function public.superficie_arquivo_descartar(p_arquivo uuid, p_justificativa text)
returns jsonb
language plpgsql security definer
set search_path to 'public', 'extensions'
as $$
declare
  v_sid uuid;
  v_c record;
  v_a record;
  v_just text := nullif(btrim(coalesce(p_justificativa, ''), E' \t\r\n'), '');
  v_blocos bigint;
  v_pontos bigint;
begin
  -- Autoriza pela superfície do arquivo, antes de qualquer trava. Arquivo que não existe e arquivo de outro cliente caem na mesma recusa (mesmo texto).
  select a.superficie_id into v_sid from public.superficie_arquivo a where a.id = p_arquivo;
  select * into v_c from public.fn_superficie_contexto(v_sid, true);
  -- Mesma ordem de `superficie_arquivo_registrar` (0216): trava do CLIENTE, depois a da superfície; a soma do teto não corre com um registro do mesmo cliente.
  perform pg_advisory_xact_lock(hashtextextended('superficie-teto:' || v_c.tenant_id::text, 0));
  perform pg_advisory_xact_lock(hashtextextended('superficie:' || v_sid::text, 0));
  select * into v_c from public.fn_superficie_contexto(v_sid, true);
  select a.* into v_a from public.superficie_arquivo a where a.id = p_arquivo for update;
  if not found then
    raise exception 'Superfície fora do seu cliente ou da sua concessão.' using errcode = '42501';
  end if;
  if v_just is null or char_length(v_just) < 5 then
    raise exception 'A justificativa é obrigatória (mínimo de 5 caracteres).' using errcode = '22023';
  end if;
  if char_length(v_just) > 500 then
    raise exception 'A justificativa passa de 500 caracteres.' using errcode = '22001';
  end if;
  if v_a.fase = 'completo' then
    raise exception 'O arquivo "%" está completo e não pode ser descartado: só arquivo com a carga parada, que nunca foi concluída.', v_a.nome using errcode = '23514';
  end if;
  if v_a.concluido_em is not null or v_a.ladrilhos_gravados > 0 or exists (select 1 from public.superficie_ladrilho l where l.arquivo_id = p_arquivo) then
    raise exception 'O arquivo "%" tem sinal de conclusão ou ladrilho gravado e não pode ser descartado.', v_a.nome using errcode = '23514';
  end if;

  perform set_config('estrata.superficie_descarte', p_arquivo::text, true);
  with d as (delete from public.superficie_bloco b where b.arquivo_id = p_arquivo returning b.n_pontos)
  select count(*), coalesce(sum(d.n_pontos), 0) into v_blocos, v_pontos from d;
  delete from public.superficie_arquivo where id = p_arquivo;
  perform set_config('estrata.superficie_descarte', '', true);

  insert into public.auditoria (tenant_id, project_id, user_id, acao, entidade_tipo, entidade_id, antes, depois)
  values (v_c.tenant_id, v_c.projeto_id, auth.uid(), 'EVENTO', 'superficie', v_sid, jsonb_build_object('fase', v_a.fase),
          jsonb_build_object('evento', 'superficie_arquivo_descartado', 'justificativa', v_just, 'arquivo_id', p_arquivo, 'nome', v_a.nome,
                             'sha256_original', encode(v_a.sha256_original, 'hex'), 'sha256_comprimido', encode(v_a.sha256_comprimido, 'hex'), 'chave_s3', v_a.chave_s3,
                             'fase', v_a.fase, 'aberto_por', v_a.criado_por, 'aberto_em', v_a.criado_em, 'pontos_esperados', v_a.pontos_esperados,
                             'pontos_gravados', v_a.pontos_gravados, 'blocos_gravados', v_a.blocos_gravados, 'blocos_removidos', v_blocos, 'pontos_removidos', v_pontos));

  return jsonb_build_object('arquivo_id', p_arquivo, 'superficie_id', v_sid, 'fase', v_a.fase, 'pontos_esperados', v_a.pontos_esperados,
                            'blocos_removidos', v_blocos, 'pontos_removidos', v_pontos);
end;
$$;

revoke all on function public.superficie_arquivo_descartar(uuid, text) from public, anon;
grant execute on function public.superficie_arquivo_descartar(uuid, text) to authenticated;
