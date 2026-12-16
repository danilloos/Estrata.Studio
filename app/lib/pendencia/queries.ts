import "server-only";

import { listNfes } from "@/lib/nfe/queries";
import { listLotes } from "@/lib/lote/queries";
import { listPilhas } from "@/lib/pilha/queries";
import { listEnsaios } from "@/lib/ensaio/queries";
import {
  CONTAMINACAO_LABEL,
  PILHA_STATUS_TO_BADGE,
  type PilhaSummary,
} from "@/lib/pilha/schema";
import {
  toBadgeStatus as ensaioToBadgeStatus,
  type EnsaioListRow,
} from "@/lib/ensaio/schema";
import type { NfeListRow } from "@/lib/nfe/schema";
import type { LoteListRow } from "@/lib/lote/schema";
import type { EnsaioEtapa, EnsaioFamilia } from "@/lib/ensaio/status";
import {
  etapasComRegraPara,
  getEnsaiosObrigatorios,
  inferFamiliaFromTipoLigante,
} from "./catalogo_ensaio_obrigatorio";
import { computeAmostragemPendente } from "./amostragem_pct";
import { computeAplicacoesEsquecidas } from "./aplicacao_esquecida";
import { listAplicacoesAbertasDaObra } from "@/lib/descarga/queries";
import { listPlanoControleEfetivo } from "@/lib/plano_controle/queries";
import type { PendenciaCounts, PendenciaOrigemTipo, PendenciaRow } from "./schema";

/**
 * Queries server-only para a tela Pendências (T-24).
 *
 * Diferente das `queries.ts` das 4 entidades (NF-e/Lote/Pilha/Ensaio), **não
 * há tabela própria** — este módulo é pura composição server-side. A função
 * única `listPendencias(obraId)` chama as 4 `listXxx` existentes em paralelo
 * (via `Promise.all`), filtra as rows com status de NC e normaliza em
 * `PendenciaRow[]`.
 *
 * **Por que TS em vez de view SQL?** (decisão confirmada com usuário 2026-07-29)
 *   - Mantém 1 padrão de leitura (`lib/X/queries.ts`) — operador LLM não
 *     precisa aprender um segundo jeito de ler dados.
 *   - RLS já vem das queries subjacentes (policy `nota_fiscal_select`,
 *     `lote_select`, `pilha_select`, `ensaio_select`); view exigiria
 *     `SECURITY INVOKER` no Supabase (configuração extra, fácil de errar).
 *   - Testável via vitest sem subir Postgres — basta mockar as 4 listXxx.
 *
 * **Por que `Promise.all` (não queries separadas encadeadas)?**
 *   - As 4 fontes são independentes entre si (sem JOIN cruzado) — paralelizar
 *     reduz latência perceived de 4× para 1× no server.
 *   - Cada uma retorna `[]` em erro (never throw) — uma falha não derruba as
 *     demais. Se `listNfes` devolver `[]` por RLS/timeout, ainda mostramos
 *     pendências de Lote/Pilha/Ensaio.
 *
 * **Retrocompatibilidade:** `PilhaSummary` usa `atualizado_em` (não
 * `criado_em`) — é a data do último `levantamento_rap`, que é o que faz
 * sentido para "quando essa NC apareceu". Verificado em `lib/pilha/schema.ts`.
 */

/**
 * Lista todas as pendências da obra ativa, consolidando as 6 fontes.
 *
 * Passos:
 *   1. `Promise.all` das 4 `listXxx(obraId)` + `listPlanoControleEfetivo`
 *      (regras PCT resolvidas pela cascata tenant→obra) — RLS filtra por
 *      tenant+obra. As 5ª e 6ª fontes (amarração, amostragem PCT) são
 *      computadas em memória a partir dos dados já buscados, sem query extra.
 *   2. Para cada fonte derivada, filtra rows com status de NC (definido em
 *      cada helper) e mapeia para `PendenciaRow`.
 *   3. `computeAmarracoes(lotes, ensaios)` emite PendenciaRow[] para cada
 *      ensaio obrigatório faltante por lote (T-24.B). `computeAmostragemPendente`
 *      (Fase 3) emite PendenciaRow[] quando o acumulado (t) ou contagem de
 *      NF-e/lote desde o último ensaio cruza o threshold definido no PCT.
 *   4. Ordena tudo por `criado_em` DESC (mais recente primeiro).
 *   5. Computa `counts` por origem + total.
 *
 * Retorna `{ rows, counts }` — nunca lança (qualquer erro das fontes vira
 * `[]` silencioso, logado pelas queries subjacentes).
 *
 * `opts.page` (T-112): repassa para NF-e/Lote/Ensaio via `.range()` já
 * existente em cada `listXxx`, evitando full-table scan quando o chamador
 * só precisa dos mais recentes (ex.: `getHomeAlertas` corta em 8). Sem
 * `opts`, mantém o fetch completo — `/pendencias` precisa de todas as rows
 * para contagens e amarração corretas.
 */
export async function listPendencias(
  obraId: string,
  opts?: { page?: number; agora?: Date }
): Promise<{ rows: PendenciaRow[]; counts: PendenciaCounts }> {
  const page = opts?.page;
  const [{ rows: nfes }, { rows: lotes }, pilhas, { rows: ensaios }, planos, abertas] = await Promise.all([
    page === undefined ? listNfes(obraId) : listNfes(obraId, { page }),
    page === undefined ? listLotes(obraId) : listLotes(obraId, { page }),
    listPilhas(obraId),
    page === undefined ? listEnsaios(obraId) : listEnsaios(obraId, { page }),
    listPlanoControleEfetivo(obraId),
    listAplicacoesAbertasDaObra(obraId),
  ]);

  const rows: PendenciaRow[] = [
    ...nfes
      .filter((n) => n.status === "pendente" || n.status === "bloqueado")
      .map(toPendenciaNfe),
    ...lotes
      .filter((l) => l.status === "rascunho" || l.status === "bloqueado")
      .map(toPendenciaLote),
    ...pilhas.filter((p) => p.status === "atencao").map(toPendenciaPilha),
    ...ensaios
      .filter((e) => e.parecer === "reprovado" || e.parecer === "repetir")
      .map(toPendenciaEnsaio),
    // T-24.B — 5ª fonte: amarração sistêmica Lote→Ensaio (computed, sem DB).
    ...computeAmarracoes(lotes, ensaios),
    // Fase 3 — 6ª fonte: amostragem devida por PCT (gatilho de frequência/quantidade fixa).
    ...computeAmostragemPendente(planos, nfes, lotes, ensaios),
    // Fatia 4 (DECISÃO-223) — 7ª fonte: aplicação por descarga esquecida aberta (só aviso; o gestor vê no dia seguinte).
    ...computeAplicacoesEsquecidas(abertas, opts?.agora ?? new Date()),
  ];

  // Mais recente primeiro. `localeCompare` é estável para ISO timestamps.
  rows.sort((a, b) => b.criado_em.localeCompare(a.criado_em));

  const counts = computeCounts(rows);

  return { rows, counts };
}

// ----------------------------------------------------------------------------
// Helpers privados — normalização por origem
// ----------------------------------------------------------------------------

/**
 * Contagem por origem + total. Extraído em função separada para clareza e
 * para os testes poderem chamar via `listPendencias` indiretamente.
 */
function computeCounts(rows: PendenciaRow[]): PendenciaCounts {
  const counts: PendenciaCounts = {
    nfe: 0,
    lote: 0,
    pilha: 0,
    ensaio: 0,
    amarracao: 0,
    amostragem: 0,
    aplicacao: 0,
    total: rows.length,
  };
  for (const r of rows) {
    counts[r.origem_tipo] += 1;
  }
  return counts;
}

/**
 * NF-e pendente: aguardando vínculo (chegada física, lote, anexo PDF).
 * NF-e bloqueada: NC detectada (divergência de quantidade, teor fora).
 *
 * `fornecedor_nome` pode ser null (NF sem fornecedor vinculado) — fallback "—".
 */
function toPendenciaNfe(n: NfeListRow): PendenciaRow {
  const fornecedor = n.fornecedor_nome ?? "—";
  const motivo =
    n.status === "pendente"
      ? `Sem lote vinculado — ${fornecedor}`
      : `NF-e bloqueada — ${fornecedor}`;
  return {
    id: n.id,
    origem_tipo: "nfe" as PendenciaOrigemTipo,
    titulo: n.numero,
    motivo,
    status_origem: n.status,
    // NFeStatus é union literal compatível 1:1 com StatusBadgeStatus.
    badge_status: n.status,
    criado_em: n.criado_em,
    href: `/nfe/${n.id}`,
  };
}

/**
 * Lote rascunho: cadastro não finalizado (ainda sem teor aferido).
 * Lote bloqueado: motor T-14 detectou teor fora da tolerância.
 *
 * **Limitação:** `LoteListRow` não carrega `justificativa` (esse campo só
 * aparece em `LoteDetalhe` — T-16). O motivo aqui é estático; a justificativa
 * real fica visível ao clicar e abrir o detalhe. Documentado para evitar
 * regressão (alguém achar que `justificativa` foi esquecido).
 */
function toPendenciaLote(l: LoteListRow): PendenciaRow {
  const motivo =
    l.status === "rascunho"
      ? "Cadastro não finalizado"
      : "Teor fora da tolerância";
  return {
    id: l.id,
    origem_tipo: "lote" as PendenciaOrigemTipo,
    titulo: l.ticket,
    motivo,
    status_origem: l.status,
    // LoteStatus é union literal compatível 1:1 com StatusBadgeStatus.
    badge_status: l.status,
    criado_em: l.criado_em,
    href: `/lotes/${l.id}`,
  };
}

/**
 * Pilha em atenção: o cadastro da pilha registra contaminação (`organica` ou
 * `inorganica`). O status `atencao` já é derivado em
 * `lib/pilha/queries.ts::deriveStatus` — só chega aqui quem tem contaminação.
 *
 * T-106 é o que fez esta pendência existir de fato: a fonte anterior era
 * `levantamento_rap`, tabela sem caminho de escrita, então nenhuma pilha
 * jamais chegava aqui.
 *
 * `contaminacao` é string categórica (3 valores possíveis: organica |
 * inorganica | limpo); `CONTAMINACAO_LABEL` traduz para pt-BR. O fallback
 * "Contaminação detectada" cobre null/valor fora do enum (defesa).
 */
function toPendenciaPilha(p: PilhaSummary): PendenciaRow {
  const contaminacaoLabel =
    CONTAMINACAO_LABEL[p.contaminacao ?? ""] ?? "Contaminação detectada";
  return {
    id: p.id,
    origem_tipo: "pilha" as PendenciaOrigemTipo,
    titulo: p.nome,
    motivo: `${contaminacaoLabel} — material estranho na pilha`,
    status_origem: p.status,
    badge_status: PILHA_STATUS_TO_BADGE[p.status],
    // PilhaSummary não tem `criado_em`; usa `atualizado_em` do cadastro.
    criado_em: p.atualizado_em,
    href: `/rap/${p.id}`,
  };
}

/**
 * Ensaio reprovado: resultado fora dos critérios normativos.
 * Ensaio para repetir: ensaio precisa ser refeito (execução duvidosa,
 * amostra comprometida, etc.).
 *
 * `parecer` pode ser null (ensaio sem parecer ainda) — mas o filtro em
 * `listPendencias` garante que só chegue aqui `reprovado`/`repetir`.
 */
function toPendenciaEnsaio(e: EnsaioListRow): PendenciaRow {
  const motivo =
    e.parecer === "reprovado"
      ? "Ensaio reprovado"
      : "Ensaio precisa ser refeito";
  return {
    id: e.id,
    origem_tipo: "ensaio" as PendenciaOrigemTipo,
    titulo: e.tipo,
    motivo,
    status_origem: e.parecer ?? "",
    // `toBadgeStatus(null)` retorna `rascunho`, mas o filtro em listPendencias
    // garante que `parecer` é non-null aqui. Still defensive.
    badge_status: ensaioToBadgeStatus(e.parecer),
    criado_em: e.criado_em,
    // T-27 entregue: detalhe do ensaio agora existe em `/ensaios/[id]`.
    href: `/ensaios/${e.id}`,
  };
}

// ----------------------------------------------------------------------------
// T-24.B — 5ª fonte: amarração sistêmica Lote→Ensaio (computed on-the-fly)
// ----------------------------------------------------------------------------
//
// Diferente das 4 origens derivadas acima (filtros sobre status NC), a
// amarração é COMPUTADA em memória via diff entre lotes da obra e ensaios
// vinculados (ref_tipo='lote', ref_id=lote.id). O catálogo
// `catalogo_ensaio_obrigatorio.ts` define quais ensaios são obrigatórios
// por (familia, etapa); a familia é inferida de `lote.tipo_ligante` (que
// vem do JOIN projeto_dosagem).
//
// **Sem persistência.** A pendência desaparece automaticamente quando o
// usuário insere ensaio com `ref_tipo='lote', ref_id=<loteId>, tipo=<required>`.
// Não há trigger, não há sync bug, não há zombie rows. O catálogo TS é a
// "persistência" — versionado com o código.

/**
 * Computa pendências de amarração (T-24.B).
 *
 * Estratégia:
 *   1. Indexa ensaios vinculados a lote por chave `(ref_id, tipo_lower)` —
 *      lookup O(1) por ensaio obrigatório.
 *   2. Para cada lote onde `status !== 'rascunho'`:
 *      a. `familia = inferFamiliaFromTipoLigante(lote.tipo_ligante)`
 *      b. Se `familia === null`, skip (sem regra → sem pendência).
 *      c. Para cada `etapa` com regra para essa familia:
 *         - `regra = getEnsaiosObrigatorios(familia, etapa)`
 *         - Para cada `tipo` em `regra.tipos`: se não está no índice,
 *           emitir PendenciaRow via `toPendenciaAmarracao`.
 *
 * Não lança — qualquer edge case (lote sem tipo_ligante, ensaio ref null,
 * familia desconhecida) é tolerado e produz `[]` para aquele lote.
 *
 * @param lotes    Resultado de `listLotes(obraId)` (já filtrado por RLS).
 * @param ensaios  Resultado de `listEnsaios(obraId)` (já filtrado por RLS).
 */
export function computeAmarracoes(
  lotes: readonly LoteListRow[],
  ensaios: readonly EnsaioListRow[]
): PendenciaRow[] {
  // Índice: `${ref_id}|${tipo_lower}` → true. Só ensaios vinculados a lote
  // contam para resolução de amarração (rodovia_km/projeto_dosagem/ficha não
  // são "controle do lote").
  const ensaiosPorLote = new Set<string>();
  for (const e of ensaios) {
    if (e.ref_tipo === "lote" && e.ref_id) {
      ensaiosPorLote.add(`${e.ref_id}|${e.tipo.trim().toLowerCase()}`);
    }
  }

  const rows: PendenciaRow[] = [];
  for (const lote of lotes) {
    // Lote rascunho não é produção comprometida — não cobra ensaio ainda.
    if (lote.status === "rascunho") continue;

    const familia = inferFamiliaFromTipoLigante(lote.tipo_ligante);
    if (!familia) continue; // sem familia inferida → sem regra → skip

    const etapas = etapasComRegraPara(familia);
    for (const etapa of etapas) {
      const regra = getEnsaiosObrigatorios(familia, etapa);
      if (!regra) continue; // defesa — etapasComRegraPara garante, mas seguro

      for (const tipo of regra.tipos) {
        const presente = ensaiosPorLote.has(
          `${lote.id}|${tipo.toLowerCase()}`
        );
        if (!presente) {
          rows.push(
            toPendenciaAmarracao(
              lote,
              familia,
              etapa,
              tipo,
              regra.fe_codes as readonly string[]
            )
          );
        }
      }
    }
  }

  return rows;
}

/**
 * Constrói PendenciaRow para ensaio obrigatório faltante em lote.
 *
 * `id` é composto (`${lote.id}__${etapa}__${tipo}`) para ser estável entre
 * reruns — React keys confiáveis + testes deterministic.
 *
 * `motivo` inclui o código FE de rastreabilidade (FE20, FE22+FE33, etc.)
 * para o usuário saber qual ficha contratual está por trás da exigência.
 *
 * `status_origem = "ensaio_ausente"` é literal novo (não é union) — só faz
 * sentido para amarração; debug/auditoria.
 *
 * `badge_status = "atencao"` é amarelo preventivo — diferente de "reprovado"
 * (vermelho NC aguda). A amarração é "trabalho a fazer", não "NC detectada".
 */
function toPendenciaAmarracao(
  lote: LoteListRow,
  familia: EnsaioFamilia,
  etapa: EnsaioEtapa,
  tipo: string,
  fe_codes: readonly string[]
): PendenciaRow {
  return {
    id: `${lote.id}__${etapa}__${tipo}`,
    origem_tipo: "amarracao" as PendenciaOrigemTipo,
    titulo: lote.ticket,
    motivo: `Ensaio obrigatório faltante: ${tipo} (${familia}/${etapa}) — FE ${fe_codes.join("+")}`,
    status_origem: "ensaio_ausente",
    badge_status: "atencao",
    criado_em: lote.criado_em,
    // Deep-link para o lote com query params pré-preenchidos.
    // T-24.B só emite a URL — `EnsaioFormPanel` consumir `?action=addEnsaio`
    // é T-23+/T-27. Enquanto isso, o usuário cai no detalhe do lote.
    href: `/lotes/${lote.id}?action=addEnsaio&familia=${familia}&etapa=${etapa}&tipo=${encodeURIComponent(tipo)}`,
  };
}
