/**
 * Helpers canônicos de enum do Trecho compartilhado (T-28 + T-29 foundation).
 *
 * Autoridade: schema SQL em
 *   supabase/migrations/0016_trecho_aplicacao_producao.sql
 *     - tabela `trecho` (sentido, pista, faixa)
 *     - tabela `aplicacao_cbuq` (motivo_aplicacao)
 *     - tabela `producao_etapa` (etapa_servico, unidade)
 *
 * Decisão T-28+T-29 agrupados: atributos do trecho (sentido, pista, faixa)
 * são compartilhados entre T-28 (aplicação CBUQ) e T-29 (produção por etapa).
 * Os enums específicos (motivo_aplicacao só p/ T-28; etapa_servico só p/ T-29)
 * ficam aqui também por coesão — todos os enums do módulo em um único arquivo.
 *
 * Espelha o padrão de lib/ensaio/status.ts: enums como union literal +
 * array canônico + mapa pt-BR + typeguard.
 */

// ----------------------------------------------------------------------------
// Tipo de trecho (funil Control, 2026-08-24) — linear vs pontual
// ----------------------------------------------------------------------------

import { isOneOf } from "@/lib/domain/lista";

export type TrechoTipo = "linear" | "pontual";

/**
 * `linear` → rodovia com extensão (km_inicial/km_final/sentido/pista/faixa
 * completos, o caso de T-28/T-29/fresagem — sempre este tipo).
 * `pontual` → obra sem extensão (bueiro, ponte): só km_inicial (referência)
 * e lat/lng; os 4 campos lineares ficam null (CHECK `trecho_linear_completo`
 * na migration 0046 exige completos só quando `linear`).
 */
export const TRECHO_TIPOS: readonly TrechoTipo[] = ["linear", "pontual"] as const;

export const TRECHO_TIPO_LABEL: Readonly<Record<TrechoTipo, string>> = Object.freeze({
  linear: "Linear (rodovia)",
  pontual: "Pontual (bueiro, ponte, obra de arte)",
});

export function isTrechoTipo(value: string): value is TrechoTipo {
  return isOneOf(TRECHO_TIPOS, value);
}

// ----------------------------------------------------------------------------
// Sentido (compartilhado T-28 + T-29)
// ----------------------------------------------------------------------------

export type TrechoSentido =
  | "norte"
  | "sul"
  | "leste"
  | "oeste"
  | "crescente"
  | "decrescente";

/**
 * Lista canônica — 6 valores cobrindo convenções brasileiras.
 *
 * Especificação T-28 verbal do usuário menciona "Norte/Sul"; adicionamos os 4
 * extras porque rodovias brasileiras usam ambas as convenções (sentido
 * cardeal para rodovias radiais, crescente/decrescente para longitudinais).
 */
export const TRECHO_SENTIDOS: readonly TrechoSentido[] = [
  "norte",
  "sul",
  "leste",
  "oeste",
  "crescente",
  "decrescente",
] as const;

export const TRECHO_SENTIDO_LABEL: Readonly<Record<TrechoSentido, string>> =
  Object.freeze({
    norte: "Norte",
    sul: "Sul",
    leste: "Leste",
    oeste: "Oeste",
    crescente: "Crescente",
    decrescente: "Decrescente",
  });

export function isTrechoSentido(value: string): value is TrechoSentido {
  return isOneOf(TRECHO_SENTIDOS, value);
}

// ----------------------------------------------------------------------------
// Pista (compartilhado T-28 + T-29)
// ----------------------------------------------------------------------------

export type TrechoPista = "principal" | "marginal" | "alca_acesso";

/**
 * Lista canônica — 3 valores (spec T-28 verbal user).
 *
 *   principal   → pista principal da rodovia
 *   marginal    → via marginal (paralela à principal)
 *   alca_acesso → alça de acesso (trecho de enlace/rótula)
 */
export const TRECHO_PISTAS: readonly TrechoPista[] = [
  "principal",
  "marginal",
  "alca_acesso",
] as const;

export const TRECHO_PISTA_LABEL: Readonly<Record<TrechoPista, string>> =
  Object.freeze({
    principal: "Pista principal",
    marginal: "Via marginal",
    alca_acesso: "Alça de acesso",
  });

export function isTrechoPista(value: string): value is TrechoPista {
  return isOneOf(TRECHO_PISTAS, value);
}

/** Nome da pista. A ficha aceita texto livre: o que não é código sai como veio. */
export function rotuloPista(value: string | null | undefined): string {
  if (!value) return "—";
  return isTrechoPista(value) ? TRECHO_PISTA_LABEL[value] : value;
}

// ----------------------------------------------------------------------------
// Faixa de rolamento (compartilhado T-28 + T-29)
// ----------------------------------------------------------------------------

export type TrechoFaixa =
  | "faixa_1"
  | "faixa_2"
  | "faixa_3"
  | "acostamento"
  | "central";

/**
 * Lista canônica — 5 valores. As restrições `trecho_faixa_check`, `saida_carga_faixa_check` e
 * `descarga_carga_faixa_check` do banco têm a mesma lista (teste de paridade).
 */
export const TRECHO_FAIXAS: readonly TrechoFaixa[] = [
  "faixa_1",
  "faixa_2",
  "faixa_3",
  "acostamento",
  "central",
] as const;

export const TRECHO_FAIXA_LABEL: Readonly<Record<TrechoFaixa, string>> =
  Object.freeze({
    faixa_1: "Faixa 1",
    faixa_2: "Faixa 2",
    faixa_3: "Faixa 3",
    acostamento: "Acostamento",
    central: "Canteiro central",
  });

export function isTrechoFaixa(value: string): value is TrechoFaixa {
  return isOneOf(TRECHO_FAIXAS, value);
}

/**
 * Códigos que a lista usava antes de a faixa ser numerada. O banco já não os aceita; a fila offline e a
 * página antiga em cache ainda podem mandá-los, e o ticket guardado no celular ainda os traz.
 */
const FAIXA_CODIGO_ANTIGO: Readonly<Record<string, TrechoFaixa>> = Object.freeze({
  faixa_a: "faixa_1",
  faixa_b: "faixa_2",
  faixa_c: "faixa_3",
});

/**
 * Converte o código antigo (`faixa_a/b/c`) no novo (`faixa_1/2/3`) na entrada dos schemas (`z.preprocess`).
 * O resto segue como veio: o valor desconhecido é recusado pela validação, não aqui.
 */
export function normalizarFaixa(value: unknown): unknown {
  if (typeof value !== "string") return value;
  return FAIXA_CODIGO_ANTIGO[value.trim()] ?? value;
}

/** A faixa válida (já convertida do código antigo), ou `null` quando não há faixa (trecho pontual) ou o valor é estranho. */
export function faixaOuNula(value: unknown): TrechoFaixa | null {
  const v = normalizarFaixa(value);
  return typeof v === "string" && isTrechoFaixa(v) ? v : null;
}

/** Rótulo para a tela, o ticket e a estampa; aceita o código antigo. Vazio vira "—"; desconhecido aparece como veio. */
export function rotuloFaixa(value: string | null | undefined): string {
  if (!value) return "—";
  const f = faixaOuNula(value);
  return f ? TRECHO_FAIXA_LABEL[f] : value;
}

// ----------------------------------------------------------------------------
// Motivo da aplicação (T-28 apenas — não compartilhado com T-29)
// ----------------------------------------------------------------------------

export type MotivoAplicacao =
  | "manutencao_corretiva"
  | "conservacao_especial_programada"
  | "ampliacao_capacidade";

/**
 * Lista canônica — 3 valores (spec T-28 verbal user).
 *
 *   1. manutencao_corretiva           — reparo de falha localizada
 *   2. conservacao_especial_programada — intervenção preventiva agendada
 *   3. ampliacao_capacidade           — aumento da capacidade da rodovia
 */
export const MOTIVOS_APLICACAO: readonly MotivoAplicacao[] = [
  "manutencao_corretiva",
  "conservacao_especial_programada",
  "ampliacao_capacidade",
] as const;

export const MOTIVO_APLICACAO_LABEL: Readonly<Record<MotivoAplicacao, string>> =
  Object.freeze({
    manutencao_corretiva: "Manutenção corretiva",
    conservacao_especial_programada: "Conservação especial programada",
    ampliacao_capacidade: "Ampliação de capacidade",
  });

export function isMotivoAplicacao(value: string): value is MotivoAplicacao {
  return isOneOf(MOTIVOS_APLICACAO, value);
}

// ----------------------------------------------------------------------------
// Etapa de serviço (T-29 apenas — não compartilhado com T-28)
// ----------------------------------------------------------------------------

export type EtapaServico =
  | "base_pavimentacao"
  | "sub_base_pavimentacao"
  | "regularizacao_subleito"
  | "capa_asfaltica"
  | "concreto_asfaltico"
  | "corpo_aterro"
  | "pavimento_fresado"
  | "outro";

/**
 * Lista canônica — 8 valores (spec T-29 verbal user).
 *
 * Diferenciação `capa_asfaltica` vs `concreto_asfaltico`:
 *   - capa_asfaltica     → papel da camada (superficial/desgaste)
 *   - concreto_asfaltico → material (CBUQ) — base também pode ser CBUQ
 *
 * `pavimento_fresado` conecta ao módulo RAP (T-20+).
 * `outro` exige `etapa_outro_descricao` (CHECK constraint no DB).
 */
export const ETAPAS_SERVICO: readonly EtapaServico[] = [
  "base_pavimentacao",
  "sub_base_pavimentacao",
  "regularizacao_subleito",
  "capa_asfaltica",
  "concreto_asfaltico",
  "corpo_aterro",
  "pavimento_fresado",
  "outro",
] as const;

export const ETAPA_SERVICO_LABEL: Readonly<Record<EtapaServico, string>> =
  Object.freeze({
    base_pavimentacao: "Base de pavimentação",
    sub_base_pavimentacao: "Sub-base de pavimentação",
    regularizacao_subleito: "Regularização do subleito",
    capa_asfaltica: "Capa asfáltica",
    concreto_asfaltico: "Concreto asfáltico",
    corpo_aterro: "Corpo de aterro",
    pavimento_fresado: "Pavimento fresado",
    outro: "Outro",
  });

export function isEtapaServico(value: string): value is EtapaServico {
  return isOneOf(ETAPAS_SERVICO, value);
}

// ----------------------------------------------------------------------------
// Unidade de produção (T-29)
// ----------------------------------------------------------------------------

export type ProducaoUnidade = "m3" | "m2" | "t" | "ml";

/**
 * Lista canônica — 4 valores.
 *
 *   m3 → volume (camadas espessas: base, sub-base, corpo de aterro)
 *   m2 → área (camadas delgadas: capa asfáltica, pavimento fresado)
 *   t  → massa (concreto asfáltico por peso)
 *   ml → metros lineares (regularização, serviços alongados)
 */
export const PRODUCAO_UNIDADES: readonly ProducaoUnidade[] = [
  "m3",
  "m2",
  "t",
  "ml",
] as const;

export const PRODUCAO_UNIDADE_LABEL: Readonly<
  Record<ProducaoUnidade, string>
> = Object.freeze({
  m3: "m³",
  m2: "m²",
  t: "t",
  ml: "ml",
});

export function isProducaoUnidade(value: string): value is ProducaoUnidade {
  return isOneOf(PRODUCAO_UNIDADES, value);
}

// ----------------------------------------------------------------------------
// Status do período de medição (T-29 — importado aqui para coesão da UI)
// ----------------------------------------------------------------------------

export type PeriodoMedicaoStatus =
  | "aberto"
  | "em_fechamento"
  | "fechado"
  | "cancelado";

export const PERIODO_MEDICAO_STATUSES: readonly PeriodoMedicaoStatus[] = [
  "aberto",
  "em_fechamento",
  "fechado",
  "cancelado",
] as const;

export const PERIODO_MEDICAO_STATUS_LABEL: Readonly<
  Record<PeriodoMedicaoStatus, string>
> = Object.freeze({
  aberto: "Aberto",
  em_fechamento: "Em fechamento",
  fechado: "Fechado",
  cancelado: "Cancelado",
});

export function isPeriodoMedicaoStatus(
  value: string
): value is PeriodoMedicaoStatus {
  return isOneOf(PERIODO_MEDICAO_STATUSES, value);
}

/**
 * `periodo_medicao.status` é mutável (qualquer membro da obra pode inserir
 * produção) apenas quando `aberto`. Os demais status bloqueiam mutations em
 * `producao_etapa` (defense in depth — app checa antes do insert).
 *
 * Espelha o padrão de `ensaioToBadgeStatus` (lib/ensaio/schema.ts).
 */
export function periodoMedicaoToBadgeStatus(
  status: PeriodoMedicaoStatus
): import("@/lib/domain/types").StatusBadgeStatus {
  switch (status) {
    case "aberto":
      return "aprovado";
    case "em_fechamento":
      return "em-execucao";
    case "fechado":
      return "liberado";
    case "cancelado":
      return "bloqueado";
    default:
      return "rascunho";
  }
}

// ----------------------------------------------------------------------------
// T-29.B — Máquina de transições do período de medição
// ----------------------------------------------------------------------------

/**
 * Transições permitidas no `periodo_medicao.status`.
 *
 * Autoridade: trigger `trg_pm_immutable` (mig 0013; 0163) restringe UPDATEs em rows
 * `fechado` para `→ cancelado` e `→ aberto` (reabrir). A UI reflete essa regra.
 *
 *   aberto         → [em_fechamento, fechado, cancelado]
 *   em_fechamento  → [aberto, fechado, cancelado]
 *   fechado        → [aberto, cancelado]  (aberto = reabrir, T-272 F7: só admin/gestor com justificativa;
 *                                          trigger DB 0163)
 *   cancelado      → []             (terminal)
 *
 * Espelha o padrão de `LOTE_TRANSICOES` (lib/lote/status.ts T-16.x):
 * mapa imutável + helpers `podeTransitar` + `exigeJustificativa`.
 */
export const PERIODO_TRANSICOES: Readonly<
  Record<PeriodoMedicaoStatus, readonly PeriodoMedicaoStatus[]>
> = Object.freeze({
  aberto: ["em_fechamento", "fechado", "cancelado"],
  em_fechamento: ["aberto", "fechado", "cancelado"],
  fechado: ["aberto", "cancelado"],
  cancelado: [],
});

/**
 * Mínimo de caracteres de toda justificativa de transição (lote, dosagem, período). Espelhado na
 * trigger `fn_periodo_medicao_immutable` (mig 0163), onde a justificativa da reabertura é gravada
 * (`periodo_medicao.justificativa_reabertura`); teste de paridade lê a migration.
 */
export const JUSTIFICATIVA_MIN = 10;

/**
 * Rótulo pt-BR para cada destino de transição.
 *
 * Cada chave refere-se à **ação** de mover para aquele status (não ao status
 * em si). Por exemplo, `em_fechamento → "Iniciar fechamento"`.
 */
export const PERIODO_ACAO_LABEL: Readonly<Record<PeriodoMedicaoStatus, string>> =
  Object.freeze({
    aberto: "Reabrir período",
    em_fechamento: "Iniciar fechamento",
    fechado: "Fechar período",
    cancelado: "Cancelar período",
  });

/**
 * Verifica se a transição `atual → destino` é permitida pela máquina.
 */
export function podeTransitarPeriodo(
  atual: PeriodoMedicaoStatus,
  destino: PeriodoMedicaoStatus
): boolean {
  return PERIODO_TRANSICOES[atual].includes(destino);
}

/**
 * Cancelar, reabrir ou fechar período exige justificativa técnica (via
 * `ConfirmDialog`, T-87a). Outras transições (abrir → iniciar fechamento)
 * são diretas — botão simples sem textarea.
 *
 *   → cancelado                      (de qualquer origem): exige
 *   → aberto quando atual=em_fechamento ou fechado  (reabrir): exige
 *   → fechado                        (de qualquer origem): exige
 *
 * Razão: cancelamento e reabertura revertem decisão de gestão. `fechado`
 * entrou em 2026-08-29 (decisão do usuário): DS §6.3 já listava "fechar
 * período" como ação irreversível que precisa de `ConfirmDialog`
 * (`SPECS-Pavicycle.studio.md §DS-Studio §6.3`) — o cálculo de
 * `valor_acumulado` ser feito server-side não muda o fato de ser uma
 * decisão de gestão irreversível; gap fechado alinhando com bloquear
 * lote/reprovar ficha/cancelar período (todas já exigiam).
 *
 * P4: `destino === "fechado"` é a única configurável via `gate_regra`
 * (gate `fechar_periodo`) — `gate` é passado pelo caller quando
 * resolvido; sem ele, cai no hardcoded abaixo. `cancelado`/reabertura não
 * são gate configurável.
 */
export function exigeJustificativaPeriodo(
  atual: PeriodoMedicaoStatus,
  destino: PeriodoMedicaoStatus,
  gate?: { exigeJustificativa: boolean }
): boolean {
  if (destino === "fechado" && gate) return gate.exigeJustificativa;
  if (destino === "cancelado") return true;
  if (destino === "aberto" && (atual === "em_fechamento" || atual === "fechado")) return true;
  if (destino === "fechado") return true;
  return false;
}

// ----------------------------------------------------------------------------
// Status da Aplicação CBUQ (T-32 — 3ª fase executiva do ciclo de vida)
// ----------------------------------------------------------------------------

/**
 * Status da aplicação de massa asfáltica em pista (fase Aplicação).
 *
 * A lista espelha o CHECK de `aplicacao_cbuq.status` (paridade em
 * `lib/__tests__/status_paridade_sql.test.ts`). A máquina de transição do T-32
 * nunca ganhou tela nem action e saiu no T-217 (2026-11-21).
 */
export type AplicacaoStatus =
  | "rascunho"
  | "em_execucao"
  | "liberada"
  | "rejeitada";

export const APLICACAO_STATUS: readonly AplicacaoStatus[] = [
  "rascunho",
  "em_execucao",
  "liberada",
  "rejeitada",
] as const;

/**
 * Mapa `MotivoAplicacao` → `StatusBadgeStatus` para a listagem T-28.
 *
 *   manutencao_corretiva            → reprovado (atenção — NC/falha)
 *   conservacao_especial_programada → em-execucao (ação preventiva)
 *   ampliacao_capacidade            → liberado (ação construtiva)
 */
export function motivoAplicacaoToBadgeStatus(
  motivo: MotivoAplicacao
): import("@/lib/domain/types").StatusBadgeStatus {
  switch (motivo) {
    case "manutencao_corretiva":
      return "reprovado";
    case "conservacao_especial_programada":
      return "em-execucao";
    case "ampliacao_capacidade":
      return "liberado";
    default:
      return "rascunho";
  }
}
