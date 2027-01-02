"use server";

import { revalidatePath } from "next/cache";
import { requireUser, requireActiveObra, podeEscrever, podeReabrirPeriodo, podeVerValor, SO_CONSULTA } from "@/lib/auth";
import { z } from "@/lib/zod";
import {
  PRODUCAO_ETAPA_FORM_SCHEMA,
  VALOR_UNITARIO_NUMERO,
  buildProducaoInsert,
} from "@/lib/trecho/producao/schema";
import { PERIODO_STATUS_UPDATE_SCHEMA } from "@/lib/trecho/periodo/schema";
import { buildTrechoInsert } from "@/lib/trecho/schema";
import {
  JUSTIFICATIVA_MIN,
  type TrechoSentido,
  type TrechoPista,
  type TrechoFaixa,
  type EtapaServico,
  type PeriodoMedicaoStatus,
  type ProducaoUnidade,
} from "@/lib/trecho/status";
import { createProducaoEtapa, definirValorProducao } from "@/lib/trecho/producao/queries";
import { updatePeriodoStatus } from "@/lib/trecho/periodo/queries";
import { parseFormNumber } from "@/lib/form/parse-form-value";
import { getGateEfetivo } from "@/lib/gate/queries";
import { fieldErrorsFirstOf } from "@/lib/form/field-errors";

/**
 * Server Action — criar Produção por Etapa (T-29).
 *
 * Fluxo:
 *   1. requireUser + requireActiveObra → obraId
 *   2. Extrai valores do FormData; converte números pt-BR/EN
 *   3. zod valida (PRODUCAO_ETAPA_FORM_SCHEMA) — autoritativo client+server
 *   4. buildTrechoInsert + buildProducaoInsert (payloads)
 *   5. createProducaoEtapa (queries.ts) → 2 inserts (trecho → producao_etapa)
 *      + re-checa periodo_medicao.status === 'aberto' antes (gate crítico)
 *   6. revalidatePath("/producao/[periodoId]") — DataTable reflete insert
 *
 * Retorno (CreateProducaoState):
 *   { ok: true, producaoId, aviso? } | { ok: false, error?, fieldErrors? } | null
 *
 * `null` inicial corresponde ao estado "nunca submetido".
 */
export type CreateProducaoState =
  | { ok: true; producaoId: string; aviso?: string }
  | { ok: false; error?: string; fieldErrors?: Record<string, string> }
  | null;

export async function createProducaoEtapaAction(
  _prev: CreateProducaoState,
  formData: FormData
): Promise<CreateProducaoState> {
  // 1. Contexto server-side
  await requireUser();
  const obraId = await requireActiveObra();
  if (!(await podeEscrever())) return { ok: false, error: SO_CONSULTA };

  // Valor em reais (migration 0271): só administrador e gestor informam. Recusa antes de qualquer chamada ao banco.
  const valorEnviado = String(formData.get("valor_unitario") ?? "").trim() !== "";
  if (valorEnviado && !(await podeVerValor(obraId))) {
    return { ok: false, error: "Você não tem permissão para informar o valor em reais. Salve o lançamento sem valor." };
  }

  // 2. Extrai valores do FormData
  const raw = {
    rodovia: String(formData.get("rodovia") ?? "").trim(),
    km_inicial: parseFormNumber(formData.get("km_inicial")),
    km_final: parseFormNumber(formData.get("km_final")),
    sentido: String(formData.get("sentido") ?? "").trim(),
    pista: String(formData.get("pista") ?? "").trim(),
    faixa: String(formData.get("faixa") ?? "").trim(),
    latitude: parseFormNumber(formData.get("latitude")),
    longitude: parseFormNumber(formData.get("longitude")),
    periodo_medicao_id: String(
      formData.get("periodo_medicao_id") ?? ""
    ).trim(),
    empreiteira_id: String(formData.get("empreiteira_id") ?? "").trim(),
    etapa_servico: String(formData.get("etapa_servico") ?? "").trim(),
    etapa_outro_descricao: String(
      formData.get("etapa_outro_descricao") ?? ""
    ).trim(),
    quantidade: parseFormNumber(formData.get("quantidade")),
    unidade: String(formData.get("unidade") ?? "").trim(),
    valor_unitario: parseFormNumber(formData.get("valor_unitario")),
  };

  // 3. zod validation
  const parsed = PRODUCAO_ETAPA_FORM_SCHEMA.safeParse(raw);
  if (!parsed.success) {
    const fieldErrors = fieldErrorsFirstOf(parsed.error.issues);
    return { ok: false, fieldErrors, error: "Verifique os campos destacados." };
  }

  // 4. Constrói payloads (zod refine não narrow tipos — cast seguro pós-check)
  const d = parsed.data as unknown as {
    rodovia: string;
    km_inicial: number;
    km_final: number;
    sentido: TrechoSentido;
    pista: TrechoPista;
    faixa: TrechoFaixa;
    latitude: number;
    longitude: number;
    periodo_medicao_id: string;
    empreiteira_id: string;
    etapa_servico: EtapaServico;
    etapa_outro_descricao?: string;
    quantidade: number;
    unidade: ProducaoUnidade;
    valor_unitario?: number;
  };

  const trechoPayload = buildTrechoInsert(
    {
      rodovia: d.rodovia,
      km_inicial: d.km_inicial,
      km_final: d.km_final,
      sentido: d.sentido,
      pista: d.pista,
      faixa: d.faixa,
      latitude: d.latitude,
      longitude: d.longitude,
    },
    obraId
  );
  const producaoPayload = buildProducaoInsert(
    {
      ...d,
      etapa_outro_descricao: d.etapa_outro_descricao,
      valor_unitario: d.valor_unitario,
    },
    "",
    obraId
  );

  // 5. Inserts (com gate de status dentro de createProducaoEtapa)
  const result = await createProducaoEtapa(
    obraId,
    trechoPayload,
    producaoPayload
  );
  if (result.error || !result.id) {
    return {
      ok: false,
      error: result.error ?? "Falha ao salvar produção.",
    };
  }

  // 6. Revalidação para a listagem refletir o insert. `aviso` = salvo sem o valor (a RPC do valor falhou): segue como sucesso.
  revalidatePath(`/producao/${d.periodo_medicao_id}`);
  return { ok: true, producaoId: result.id, ...(result.aviso ? { aviso: result.aviso } : {}) };
}

// ============================================================================
// "Informar valor" — valor em reais de um lançamento que já existe (migration 0271)
// ============================================================================

export type DefinirValorProducaoState = { ok: true } | { ok: false; error: string } | null;

const DEFINIR_VALOR_SCHEMA = z.object({
  producaoId: z.string().trim().guid("Lançamento inválido."),
  periodoId: z.string().trim().guid("Período inválido."),
  valor: VALOR_UNITARIO_NUMERO,
});

/**
 * Server Action — informa ou troca o valor unitário de uma produção. Só quem vê valor (`podeVerValor`, a mesma função
 * que mostra o botão na lista); o banco confere de novo (`producao_definir_valor`: permissão, período aberto, 2 casas).
 */
export async function definirValorProducaoAction(
  _prev: DefinirValorProducaoState,
  formData: FormData
): Promise<DefinirValorProducaoState> {
  await requireUser();
  const obraId = await requireActiveObra();
  if (!(await podeEscrever())) return { ok: false, error: SO_CONSULTA };
  if (!(await podeVerValor(obraId))) {
    return { ok: false, error: "Você não tem permissão para informar o valor em reais." };
  }

  const parsed = DEFINIR_VALOR_SCHEMA.safeParse({
    producaoId: String(formData.get("producaoId") ?? ""),
    periodoId: String(formData.get("periodoId") ?? ""),
    valor: parseFormNumber(formData.get("valor_unitario")),
  });
  if (!parsed.success) {
    const valorInvalido = parsed.error.issues.find((i) => i.path[0] === "valor");
    return { ok: false, error: valorInvalido ? valorInvalido.message : "Lançamento ou período inválido." };
  }

  const { producaoId, periodoId, valor } = parsed.data;
  const result = await definirValorProducao(producaoId, valor);
  if (result.error) return { ok: false, error: result.error };

  revalidatePath(`/producao/${periodoId}`);
  return { ok: true };
}

// ============================================================================
// T-29.B — Transição de status do período (aberto → em_fechamento → fechado)
// ============================================================================

/**
 * Server Action — transição de status do período de medição (T-29.B).
 *
 * Fluxo:
 *   1. requireUser + requireActiveObra → obraId
 *   2. Extrai valores do FormData (periodoId, novoStatus, justificativa)
 *   3. zod valida (PERIODO_STATUS_UPDATE_SCHEMA) — UUID + enum válidos
 *   4. Checa justificativa quando `exigeJustificativaPeriodo` retorna true
 *      (cancelar de qualquer origem, ou reabrir de em_fechamento).
 *   5. updatePeriodoStatus (queries.ts) — re-checa transição permitida +
 *      trigger DB `trg_pm_immutable` (defense in depth).
 *   6. revalidatePath("/producao/[periodoId]") — UI reflete novo status.
 *
 * Retorna (UpdatePeriodoStatusState):
 *   { ok: true } | { ok: false; error? } | null
 *
 * `null` inicial corresponde ao estado "nunca submetido".
 */
export type UpdatePeriodoStatusState =
  | { ok: true }
  | { ok: false; error?: string; fieldErrors?: Record<string, string> }
  | null;

export async function updatePeriodoStatusAction(
  _prev: UpdatePeriodoStatusState,
  formData: FormData
): Promise<UpdatePeriodoStatusState> {
  // 1. Contexto server-side
  await requireUser();
  const obraId = await requireActiveObra();
  if (!(await podeEscrever())) return { ok: false, error: SO_CONSULTA };

  // 2. Extrai valores do FormData
  const raw = {
    periodoId: String(formData.get("periodoId") ?? "").trim(),
    novoStatus: String(formData.get("novoStatus") ?? "").trim(),
    justificativa: String(formData.get("justificativa") ?? "").trim(),
  };

  // 3. zod validation (forma)
  const parsed = PERIODO_STATUS_UPDATE_SCHEMA.safeParse(raw);
  if (!parsed.success) {
    const fieldErrors = fieldErrorsFirstOf(parsed.error.issues);
    return { ok: false, fieldErrors, error: "Verifique os campos destacados." };
  }

  const { periodoId, novoStatus, justificativa } = parsed.data;

  // T-272 F7 (DECISÃO-109): reabrir (destino aberto) é de admin/gestor — mesma função que mostra o botão.
  if (novoStatus === "aberto" && !(await podeReabrirPeriodo(obraId))) {
    return { ok: false, error: "Só o admin do cliente ou o gestor da obra reabre o período." };
  }

  // 4. Checa exigência de justificativa (regra de negócio no status.ts)
  //
  //    `exigeJustificativaPeriodo` precisa do status ATUAL do período. Em vez
  //    de buscá-lo aqui (query extra), simplificamos: cancelar e fechar
  //    SEMPRE exigem justificativa (de qualquer origem), e destino='aberto'
  //    SEMPRE exige (único caminho é reabrir de `em_fechamento`). Só
  //    'em_fechamento' (iniciar fechamento) é opcional. `fechado` entrou em
  //    2026-08-29 (DS §6.3 já listava "fechar período" como ação
  //    irreversível — gap fechado alinhando com cancelar/reabrir).
  //
  //    O component `PeriodoStatusActions` só renderiza textarea quando a
  //    transição a exige; se alguém burlar omitindo o textarea, este check
  //    pega a tempo.
  //
  //    P4: só `fechado` consulta gate_regra (gate `fechar_periodo`,
  //    cascata tenant→obra) — `cancelado`/`aberto` continuam hardcoded
  //    (gestor já é exigido pela RLS pm_write pra QUALQUER escrita nesta
  //    tabela, então só a dimensão justificativa é configurável aqui).
  const gateFecharPeriodo =
    novoStatus === "fechado" ? await getGateEfetivo(obraId, "fechar_periodo") : undefined;
  const exigeJust =
    novoStatus === "cancelado" ||
    novoStatus === "aberto" ||
    (novoStatus === "fechado" && (gateFecharPeriodo?.exigeJustificativa ?? true));

  if (exigeJust && (!justificativa || justificativa.length < JUSTIFICATIVA_MIN)) {
    return {
      ok: false,
      error:
        novoStatus === "cancelado"
          ? "Justifique o cancelamento (mínimo 10 caracteres)."
          : novoStatus === "fechado"
          ? "Justifique o fechamento do período (mínimo 10 caracteres)."
          : "Justifique a reabertura do período (mínimo 10 caracteres).",
      fieldErrors: { justificativa: "Obrigatório para esta transição." },
    };
  }

  // 5. Update (com re-check server-side em updatePeriodoStatus)
  const result = await updatePeriodoStatus(
    periodoId,
    obraId,
    novoStatus as PeriodoMedicaoStatus,
    justificativa
  );
  if (result.error || !result.id) {
    return {
      ok: false,
      error: result.error ?? "Falha ao atualizar status do período.",
    };
  }

  // 6. Revalidação para refletir novo status (o valor acumulado vem da view, só para quem vê valor)
  revalidatePath(`/producao/${periodoId}`);
  return { ok: true };
}
