-- 0224 — janela de pavimento: localização na via, tamanho, defeitos de superfície e material/estado por camada.
--
-- Só o banco (colunas, restrições, uma trava de conferência). Nenhuma tela usa isto ainda.
--
-- Localização (vale para a janela, sondagem tipo `pavimento`, e para o testemunho da 0225): rodovia, km, lado e a
-- coordenada UTM (`utm_e`, `utm_n`, `utm_fuso`, `datum`) JÁ existiam em `sondagem` e são reaproveitados. O que entra:
--   pav_pista       via: principal, marginal ou alça de acesso. Mesma lista de `trecho.pista` (app/lib/trecho/status.ts).
--   pav_tipo_pista  pista simples ou dupla. Mesma lista de `segmento.tipo_pista`.
--   pav_faixa       faixa_1, faixa_2, faixa_3 ou acostamento (a faixa 1 é a mais perto do eixo; sem "central").
--                   Lado do acostamento (direito/esquerdo) = a coluna `lado` que já existe (LD/LE).
--   pav_sentido     crescente ou decrescente. Sempre informado na conferência, nunca deduzido do lado.
-- Só da janela:
--   janela_comprimento_cm, janela_largura_cm   tamanho da janela, em cm inteiros.
--   janela_defeitos                            defeitos de superfície e patologia: UMA lista, 21 códigos da DNIT 005/2003-TER
--                                              mais `sem_defeito` (exclusivo). A lista de códigos está a conferir contra o PDF.
-- Por camada (`sondagem_camada`):
--   material_pavimento_cod   material de uma lista fixa; `outro` guarda o texto livre em `material_pavimento` (que já existia)
--                            e o técnico escolhe também o tipo da camada (`tipo_camada_outro`).
--   estados_pavimento        estados da camada (vários); `sem_alteracao_visivel` é exclusivo; `outro` pede `estado_outro_texto`.
--   estados_visuais          os estados que o técnico marcou a olho ("visual, a confirmar"): contaminada_por_finos,
--                            mal_compactada, desagregada. "Confirmado" é calculado na leitura (há ensaio da camada), não gravado.
--   sufixo                   letra da peça do testemunho (CP-0001-A). Preenchida pela 0225.
-- Que estado vale para qual camada (asfáltica, granular...) fica no TypeScript (lib/domain/sondagem/janela_pavimento.ts);
-- o banco confere a lista inteira, não a combinação.
--
-- Janela antiga NÃO é tocada nem bloqueada: toda coluna nova é anulável e nenhuma restrição reprova linha antiga. A trava de
-- conferência abaixo dispara só ao CONFERIR (ou ao inserir já conferida), nunca ao editar uma janela que já está conferida.
-- `sondagem_camada.descricao` continua obrigatória.
--
-- Cada CHECK de lista cabe numa linha só: o teste de paridade (lib/__tests__/janela_pavimento_paridade_sql.test.ts) lê a linha.

-- ---------------------------------------------------------------------------
-- sondagem: localização e janela
-- ---------------------------------------------------------------------------

alter table public.sondagem add column pav_pista text;
alter table public.sondagem add column pav_tipo_pista text;
alter table public.sondagem add column pav_faixa text;
alter table public.sondagem add column pav_sentido text;
alter table public.sondagem add column janela_comprimento_cm integer;
alter table public.sondagem add column janela_largura_cm integer;
alter table public.sondagem add column janela_defeitos text[];

alter table public.sondagem add constraint sondagem_pav_pista_check check (pav_pista in ('principal', 'marginal', 'alca_acesso'));
alter table public.sondagem add constraint sondagem_pav_tipo_pista_check check (pav_tipo_pista in ('simples', 'dupla'));
alter table public.sondagem add constraint sondagem_pav_faixa_check check (pav_faixa in ('faixa_1', 'faixa_2', 'faixa_3', 'acostamento'));
alter table public.sondagem add constraint sondagem_pav_sentido_check check (pav_sentido in ('crescente', 'decrescente'));
alter table public.sondagem add constraint sondagem_janela_defeitos_check check (janela_defeitos <@ array['FI'::text, 'TTC'::text, 'TTL'::text, 'TLC'::text, 'TLL'::text, 'J'::text, 'JE'::text, 'TRR'::text, 'TB'::text, 'TBE'::text, 'ALP'::text, 'ATP'::text, 'ALC'::text, 'ATC'::text, 'O'::text, 'E'::text, 'EX'::text, 'D'::text, 'P'::text, 'RS'::text, 'RP'::text, 'sem_defeito'::text] and public.faixas_sem_repeticao(janela_defeitos));
alter table public.sondagem add constraint sondagem_janela_sem_defeito_exclusivo check (janela_defeitos is null or not ('sem_defeito' = any (janela_defeitos)) or cardinality(janela_defeitos) = 1);
alter table public.sondagem add constraint sondagem_janela_dimensoes_check check ((janela_comprimento_cm is null or janela_comprimento_cm > 0) and (janela_largura_cm is null or janela_largura_cm > 0));
-- Os dados da janela só existem em sondagem de pavimento; a localização, também no testemunho. Linha antiga está toda nula.
alter table public.sondagem add constraint sondagem_janela_so_pavimento check (tipo = 'pavimento' or (janela_comprimento_cm is null and janela_largura_cm is null and janela_defeitos is null));
alter table public.sondagem add constraint sondagem_pav_so_pavimento_testemunho check (tipo in ('pavimento', 'testemunho') or (pav_pista is null and pav_tipo_pista is null and pav_faixa is null and pav_sentido is null));

comment on column public.sondagem.pav_pista is 'Via da janela/testemunho: principal, marginal ou alca_acesso (mesma lista de trecho.pista). 0224.';
comment on column public.sondagem.pav_tipo_pista is 'Pista simples ou dupla, informada em cada registro (mesma lista de segmento.tipo_pista). 0224.';
comment on column public.sondagem.pav_faixa is 'Faixa da janela/testemunho: faixa_1 (a mais perto do eixo), faixa_2, faixa_3 ou acostamento; o lado do acostamento vem de `lado` (LD/LE). 0224.';
comment on column public.sondagem.pav_sentido is 'Sentido da via, sempre informado ao conferir: crescente ou decrescente. 0224.';
comment on column public.sondagem.janela_defeitos is 'Defeitos de superfície e patologia da janela: códigos da DNIT 005/2003-TER (a conferir contra o PDF) ou sem_defeito, exclusivo. 0224.';

-- ---------------------------------------------------------------------------
-- sondagem_camada: material, estado e peça
-- ---------------------------------------------------------------------------

alter table public.sondagem_camada add column material_pavimento_cod text;
alter table public.sondagem_camada add column tipo_camada_outro text;
alter table public.sondagem_camada add column estados_pavimento text[];
alter table public.sondagem_camada add column estado_outro_texto text;
alter table public.sondagem_camada add column estados_visuais text[];
alter table public.sondagem_camada add column sufixo text;

alter table public.sondagem_camada add constraint sondagem_camada_material_cod_check check (material_pavimento_cod in ('concreto_asfaltico', 'tratamento_superficial', 'brita_graduada', 'solo_cimento', 'macadame', 'solo_estabilizado', 'paralelepipedo', 'concreto_cimento', 'outro'));
alter table public.sondagem_camada add constraint sondagem_camada_tipo_outro_check check (tipo_camada_outro in ('asfaltica', 'granular', 'cimentada', 'solo'));
-- Material Outro: o técnico escolhe o tipo da camada e escreve o material; qualquer outro material não leva tipo escolhido.
alter table public.sondagem_camada add constraint sondagem_camada_outro_pede_tipo check ((material_pavimento_cod is not distinct from 'outro') = (tipo_camada_outro is not null));
alter table public.sondagem_camada add constraint sondagem_camada_outro_pede_texto check (material_pavimento_cod is distinct from 'outro' or length(btrim(coalesce(material_pavimento, ''))) > 0);
alter table public.sondagem_camada add constraint sondagem_camada_estados_check check (estados_pavimento <@ array['sem_alteracao_visivel'::text, 'umida_ou_saturada'::text, 'deformada'::text, 'trincada_toda_espessura'::text, 'desagregada'::text, 'descolada_camada_inferior'::text, 'contaminada_por_finos'::text, 'com_bombeamento'::text, 'mal_compactada'::text, 'trincada_por_retracao'::text, 'expansiva'::text, 'outro'::text] and public.faixas_sem_repeticao(estados_pavimento));
alter table public.sondagem_camada add constraint sondagem_camada_sem_alteracao_exclusivo check (estados_pavimento is null or not ('sem_alteracao_visivel' = any (estados_pavimento)) or cardinality(estados_pavimento) = 1);
alter table public.sondagem_camada add constraint sondagem_camada_estado_outro_texto check (('outro' = any (coalesce(estados_pavimento, '{}'::text[]))) = (btrim(coalesce(estado_outro_texto, '')) <> ''));
alter table public.sondagem_camada add constraint sondagem_camada_estados_visuais_check check (estados_visuais <@ array['contaminada_por_finos'::text, 'mal_compactada'::text, 'desagregada'::text] and public.faixas_sem_repeticao(estados_visuais));
alter table public.sondagem_camada add constraint sondagem_camada_visuais_nos_estados check (coalesce(estados_visuais, '{}'::text[]) <@ coalesce(estados_pavimento, '{}'::text[]));
alter table public.sondagem_camada add constraint sondagem_camada_sufixo_check check (sufixo ~ '^[A-Z]$');
-- Constraint única (não índice parcial): a remessa do testemunho (0225) aponta para (sondagem_id, sufixo).
alter table public.sondagem_camada add constraint sondagem_camada_sufixo_uk unique (sondagem_id, sufixo);

comment on column public.sondagem_camada.material_pavimento_cod is 'Material da camada de pavimento, lista fixa; `outro` usa material_pavimento como texto e tipo_camada_outro. 0224.';
comment on column public.sondagem_camada.estados_visuais is 'Estados marcados a olho no campo ("visual, a confirmar"), subconjunto de estados_pavimento. Confirmado = calculado na leitura. 0224.';
comment on column public.sondagem_camada.sufixo is 'Letra da peça do testemunho (CP-0001-A); dada pelo gatilho da 0225, imutável depois de gravada pela aplicação. 0224.';

-- ---------------------------------------------------------------------------
-- Conferência: a janela e o testemunho só ficam conferidos com a localização completa
-- ---------------------------------------------------------------------------
--
-- Dispara ao inserir já conferida ou ao passar para `conferida` (ou ao mudar o tipo de uma conferida para
-- pavimento/testemunho). Editar uma sondagem que já está conferida NÃO dispara: janela antiga segue editável.
-- Obrigatórios: rodovia, km, via, tipo de pista, faixa, sentido; lado (LD/LE) no acostamento; na janela, ainda o
-- comprimento, a largura e a lista de defeitos (`sem_defeito` conta como informada).

create function public.fn_sondagem_pav_conferida() returns trigger
    language plpgsql
    as $$
declare
  v_falta text[] := '{}';
begin
  if new.status is distinct from 'conferida' or new.tipo not in ('pavimento', 'testemunho') then
    return new;
  end if;
  if tg_op = 'UPDATE' and old.status is not distinct from 'conferida' and old.tipo is not distinct from new.tipo then
    return new;
  end if;

  if new.rodovia is null or btrim(new.rodovia) = '' then v_falta := array_append(v_falta, 'rodovia'); end if;
  if new.km is null then v_falta := array_append(v_falta, 'km'); end if;
  if new.pav_pista is null then v_falta := array_append(v_falta, 'via (principal, marginal ou alça)'); end if;
  if new.pav_tipo_pista is null then v_falta := array_append(v_falta, 'pista simples ou dupla'); end if;
  if new.pav_faixa is null then v_falta := array_append(v_falta, 'faixa'); end if;
  if new.pav_sentido is null then v_falta := array_append(v_falta, 'sentido'); end if;
  if new.pav_faixa = 'acostamento' and new.lado is distinct from 'LD' and new.lado is distinct from 'LE' then
    v_falta := array_append(v_falta, 'lado do acostamento (direito ou esquerdo)');
  end if;
  if new.tipo = 'pavimento' then
    if new.janela_comprimento_cm is null then v_falta := array_append(v_falta, 'comprimento da janela'); end if;
    if new.janela_largura_cm is null then v_falta := array_append(v_falta, 'largura da janela'); end if;
    if new.janela_defeitos is null or cardinality(new.janela_defeitos) = 0 then v_falta := array_append(v_falta, 'defeitos de superfície (ou "sem defeito")'); end if;
  end if;

  if cardinality(v_falta) > 0 then
    raise exception 'Para conferir faltam: %.', array_to_string(v_falta, ', ') using errcode = '23514';
  end if;
  return new;
end $$;

create trigger trg_sondagem_pav_conferida before insert or update of status, tipo on public.sondagem
    for each row execute function public.fn_sondagem_pav_conferida();
