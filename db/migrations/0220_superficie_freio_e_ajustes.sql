-- ============================================================================
-- 0220_superficie_freio_e_ajustes.sql — Superfície topográfica: freio de 15 minutos no descarte e teto de trabalho na cota no ponto.
-- ============================================================================
-- O que entra: duas funções trocadas (`create or replace`, mesma assinatura, corpo inteiro da versão anterior mais o ajuste). Nenhuma tabela, coluna ou índice novo.
--   `superficie_arquivo_descartar(arquivo, justificativa)` (0219): freio de 15 minutos. Quem NÃO abriu o arquivo (`criado_por` diferente de quem chama) só o descarta 15 minutos depois do
--   último lote enviado; quem abriu descarta quando quiser. Recusa com 23514 e mensagem em português que diz que há envio recente e a partir de quando o descarte vale.
--   `superficie_cota_no_ponto(superficie, norte, leste, raio_m)` (0218): teto de 400 000 pontos de TRABALHO, como o da seção (54000), contado pelo índice do bloco antes de ler ponto.
-- Decisões que moldam este arquivo.
--   1. O instante do último lote vem do próprio banco, sem coluna nova: o arquivo (`superficie_arquivo`) não guarda carimbo de andamento (só `criado_em` e `concluido_em`), mas cada lote
--      gravado cria linhas em `superficie_bloco`, que têm `criado_em` (`now()` da transação do lote), e blocos nunca mudam depois de gravados. O último envio é, portanto,
--      `greatest(arquivo.criado_em, max(bloco.criado_em do arquivo))`. Arquivo sem nenhum bloco conta a partir do registro do arquivo. Reenvio de lote que só repete blocos já gravados não
--      cria linha e não conta como envio novo. A busca usa o índice `ix_superficie_bloco_arquivo` (blocos por `arquivo_id`).
--   2. O freio usa `now()` (início da transação da chamada) e `auth.uid()`. Quem abriu o arquivo é quem aparece em `criado_por`; o administrador da plataforma que não abriu o arquivo também espera.
--      A conferência vem DEPOIS das recusas de arquivo completo e de sinal de conclusão (essas valem para todos) e ANTES de a marca do descarte ser ligada: recusa não deixa marca nem apaga nada.
--   3. Teto da cota: o teto de 400 000 da seção limita o que se lê, não só o que se devolve; a cota devolve uma linha, mas decodifica todos os pontos das células que tocam o raio.
--      A soma é a das células candidatas (as que a consulta já escolhe), contada só pelo índice de células (404 bytes por bloco), antes de decodificar ponto. Mesmo SQLSTATE (54000)
--      e mesmo estilo de mensagem da seção. O resultado para qualquer consulta abaixo do teto é o mesmo da 0218 (mesma ordenação: o mais próximo; data só no empate exato).
--      Terreno muito denso (acima de 400 000 pontos nas células vizinhas do ponto) passa a ser recusado: nada na carga atual chega perto (um bloco tem no máximo 250 000 pontos em 100 m x 100 m).
--   4. `set jit to off`, `security definer`, `search_path` fixo e os mesmos grants das versões anteriores (`anon` não executa, `authenticated` executa), repetidos aqui.
-- O que NÃO entra: conferência do original no armazenamento ao concluir (achado M1). O banco não alcança o armazenamento e a linha do arquivo já registra, desde o registro, o hash, o tamanho
--   e a chave do comprimido (a função de registro os exige); não há campo que diga "o objeto foi conferido". Resolver pede coluna e função novas e mudança no comando: decisão do dono.
-- Como desfazer: recolocar o corpo de `superficie_arquivo_descartar` pelo da 0219 e o de `superficie_cota_no_ponto` pelo da 0218. Nada aqui roda no Neon sem ordem do dono.
-- ============================================================================

-- ---------------------------------------------------------------------------
-- 1. Descarte com freio de 15 minutos para quem não abriu o arquivo
-- ---------------------------------------------------------------------------

-- Igual à da 0219, mais o freio: quem não abriu o arquivo só o descarta 15 minutos depois do último lote enviado (ou do registro, se não há lote). Ordem das conferências: quem chama e a
-- superfície do arquivo (42501); justificativa (22023; 22001); arquivo `completo` (23514); sinal de conclusão ou ladrilho (23514); NOVO: envio recente de quem não abriu o arquivo (23514).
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
  v_freio constant interval := interval '15 minutes';
  v_ultimo timestamptz;
  v_livre timestamptz;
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
  -- Freio: quem não abriu o arquivo espera 15 minutos depois do último lote (o carimbo dos blocos; sem bloco, o do registro do arquivo).
  if auth.uid() is distinct from v_a.criado_por then
    select greatest(v_a.criado_em, coalesce(max(b.criado_em), v_a.criado_em)) into v_ultimo from public.superficie_bloco b where b.arquivo_id = p_arquivo;
    v_livre := v_ultimo + v_freio;
    if now() < v_livre then
      raise exception 'O arquivo "%" tem envio recente (último lote em %): só quem o abriu o descarta antes de 15 minutos de parada. Outro administrador pode descartá-lo a partir de %.',
        v_a.nome, to_char(v_ultimo at time zone 'America/Sao_Paulo', 'DD/MM/YYYY HH24:MI'), to_char(v_livre at time zone 'America/Sao_Paulo', 'DD/MM/YYYY HH24:MI') using errcode = '23514';
    end if;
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

-- ---------------------------------------------------------------------------
-- 2. Cota no ponto com teto de trabalho
-- ---------------------------------------------------------------------------

-- Igual à da 0218, mais o teto de 400 000 pontos de trabalho (54000): a soma, pelo índice do bloco, dos pontos das células que tocam o raio (mais 1 cm), contada antes de decodificar ponto.
create or replace function public.superficie_cota_no_ponto(p_superficie uuid, p_norte numeric, p_leste numeric, p_raio_m numeric default 5)
returns table (achou boolean, cota_m numeric, norte_m numeric, leste_m numeric, distancia_m numeric, n_no_lugar integer, cota_min_m numeric, cota_max_m numeric,
               arquivo_id uuid, datum_vertical text, dt_levantamento date, versao integer)
language plpgsql stable security definer
set search_path to 'public', 'extensions'
set jit to off
as $$
#variable_conflict use_column
declare
  v_c record;
  v_cn bigint;
  v_ce bigint;
  v_raio bigint;
  v_folga bigint;
  v_versao integer;
  v_cand bigint;
  -- Teto do TRABALHO da cota: pontos das células candidatas, contados pelo índice do bloco antes de decodificar qualquer ponto (o mesmo teto e o mesmo erro da seção).
  v_teto_trabalho constant bigint := 400000;
begin
  select * into v_c from public.fn_superficie_contexto(p_superficie, false);
  if p_raio_m is null or p_raio_m < 0 or p_raio_m > 5 then
    raise exception 'O raio vai de 0 a 5 m.' using errcode = '22023';
  end if;
  if p_norte is null or p_leste is null then
    raise exception 'Informe o norte e o leste.' using errcode = '22023';
  end if;
  -- Faixa UTM do fuso (SIRGAS 2000 sul: 31978 a 31985): a mesma que a gravação do bloco aceita.
  if p_leste < 100000 or p_leste > 900000
     or (v_c.srid between 31978 and 31985 and (p_norte < 6000000 or p_norte > 10000000))
     or (not (v_c.srid between 31978 and 31985) and (p_norte < 0 or p_norte > 1200000)) then
    raise exception 'Coordenada fora da faixa do fuso da superfície.' using errcode = '22023';
  end if;
  v_cn := round(p_norte * 10000);
  v_ce := round(p_leste * 10000);
  v_raio := round(p_raio_m * 10000);
  v_folga := v_raio + 100; -- 1 cm além do raio: para contar as medidas no mesmo lugar do ponto escolhido

  -- Trabalho da cota: soma dos pontos das células candidatas, só pelo índice (nenhum ponto é decodificado). Mesma escolha de blocos e de células da consulta abaixo.
  select coalesce(sum(public.fn_superficie_i4(q.ci, 4 * (rr.r * 10 + cc.c + 1)) - public.fn_superficie_i4(q.ci, 4 * (rr.r * 10 + cc.c))), 0) into v_cand
    from (select b.bn, b.be, substr(b.dados, 37, 404) as ci
            from public.superficie_bloco b
            join public.superficie_arquivo a on a.id = b.arquivo_id and a.superficie_id = b.superficie_id and a.fase = 'completo'
           where b.superficie_id = p_superficie
             and b.bn between floor((v_cn - v_folga) / 1000000.0)::int and floor((v_cn + v_folga) / 1000000.0)::int
             and b.be between floor((v_ce - v_folga) / 1000000.0)::int and floor((v_ce + v_folga) / 1000000.0)::int
             and b.bn::bigint * 1000000 + b.n_max >= v_cn - v_folga and b.bn::bigint * 1000000 + b.n_min <= v_cn + v_folga
             and b.be::bigint * 1000000 + b.e_max >= v_ce - v_folga and b.be::bigint * 1000000 + b.e_min <= v_ce + v_folga) q
   cross join lateral generate_series(greatest(0, floor((v_cn - q.bn::bigint * 1000000 - v_folga) / 100000.0)::int),
                                      least(9, floor((v_cn - q.bn::bigint * 1000000 + v_folga) / 100000.0)::int)) as rr(r)
   cross join lateral generate_series(greatest(0, floor((v_ce - q.be::bigint * 1000000 - v_folga) / 100000.0)::int),
                                      least(9, floor((v_ce - q.be::bigint * 1000000 + v_folga) / 100000.0)::int)) as cc(c);
  if v_cand > v_teto_trabalho then
    raise exception 'A cota no ponto passa de 400000 pontos de trabalho. Reduza o raio.' using errcode = '54000';
  end if;

  return query
  with blk as materialized (
    select b.bn, b.be, b.parte, b.dados, b.arquivo_id as arq, a.dt_levantamento as dt, a.criado_em as cri, substr(b.dados, 37, 404) as ci
      from public.superficie_bloco b
      join public.superficie_arquivo a on a.id = b.arquivo_id and a.superficie_id = b.superficie_id and a.fase = 'completo'
     where b.superficie_id = p_superficie
       and b.bn between floor((v_cn - v_folga) / 1000000.0)::int and floor((v_cn + v_folga) / 1000000.0)::int
       and b.be between floor((v_ce - v_folga) / 1000000.0)::int and floor((v_ce + v_folga) / 1000000.0)::int
       and b.bn::bigint * 1000000 + b.n_max >= v_cn - v_folga and b.bn::bigint * 1000000 + b.n_min <= v_cn + v_folga
       and b.be::bigint * 1000000 + b.e_max >= v_ce - v_folga and b.be::bigint * 1000000 + b.e_min <= v_ce + v_folga),
  cel as materialized (
    select blk.*, public.fn_superficie_i4(blk.ci, 400) as n,
           public.fn_superficie_i4(blk.ci, 4 * (rr.r * 10 + cc.c)) as ini,
           public.fn_superficie_i4(blk.ci, 4 * (rr.r * 10 + cc.c + 1)) as fim
      from blk
     cross join lateral generate_series(greatest(0, floor((v_cn - blk.bn::bigint * 1000000 - v_folga) / 100000.0)::int),
                                        least(9, floor((v_cn - blk.bn::bigint * 1000000 + v_folga) / 100000.0)::int)) as rr(r)
     cross join lateral generate_series(greatest(0, floor((v_ce - blk.be::bigint * 1000000 - v_folga) / 100000.0)::int),
                                        least(9, floor((v_ce - blk.be::bigint * 1000000 + v_folga) / 100000.0)::int)) as cc(c)),
  vet as materialized (
    select cel.bn, cel.be, cel.parte, cel.arq, cel.dt, cel.cri, cel.ini, cel.fim,
           substr(cel.dados, 441 + 4 * cel.ini, 4 * (cel.fim - cel.ini)) as vn,
           substr(cel.dados, 441 + 4 * cel.n + 4 * cel.ini, 4 * (cel.fim - cel.ini)) as ve,
           substr(cel.dados, 441 + 8 * cel.n + 4 * cel.ini, 4 * (cel.fim - cel.ini)) as vz
      from cel where cel.fim > cel.ini),
  pts as materialized (
    select vet.bn, vet.be, vet.parte, vet.arq, vet.dt, vet.cri, vet.ini + k.k as i,
           vet.bn::bigint * 1000000 + public.fn_superficie_i4(vet.vn, 4 * k.k) as pn,
           vet.be::bigint * 1000000 + public.fn_superficie_i4(vet.ve, 4 * k.k) as pe,
           public.fn_superficie_i4(vet.vz, 4 * k.k)::bigint as dz
      from vet cross join lateral generate_series(0, vet.fim - vet.ini - 1) as k(k)),
  cand as (
    select pts.*, (pts.pn - v_cn) * (pts.pn - v_cn) + (pts.pe - v_ce) * (pts.pe - v_ce) as d2 from pts),
  perto as (select cand.* from cand where cand.d2 <= v_folga * v_folga),
  esc as (
    select perto.* from perto where perto.d2 <= v_raio * v_raio
     order by perto.d2, perto.dt desc nulls last, perto.cri desc, perto.bn, perto.be, perto.arq, perto.parte, perto.i
     limit 1)
  select true, (esc.dz / 10000.0)::numeric, (esc.pn / 10000.0)::numeric, (esc.pe / 10000.0)::numeric, round(sqrt(esc.d2::numeric) / 10000.0, 4),
         viz.n::integer, (viz.zmin / 10000.0)::numeric, (viz.zmax / 10000.0)::numeric, esc.arq, v_c.datum_vertical, esc.dt, (select s.versao from public.superficie s where s.id = p_superficie)
    from esc
   cross join lateral (select count(*) as n, min(p.dz) as zmin, max(p.dz) as zmax from perto p
                        where (p.pn - esc.pn) * (p.pn - esc.pn) + (p.pe - esc.pe) * (p.pe - esc.pe) <= 10000) viz;
  if not found then
    select s.versao into v_versao from public.superficie s where s.id = p_superficie;
    return query select false, null::numeric, null::numeric, null::numeric, null::numeric, null::integer, null::numeric, null::numeric, null::uuid, v_c.datum_vertical, null::date, v_versao;
  end if;
end;
$$;

revoke all on function public.superficie_cota_no_ponto(uuid, numeric, numeric, numeric) from public, anon;
grant execute on function public.superficie_cota_no_ponto(uuid, numeric, numeric, numeric) to authenticated;
