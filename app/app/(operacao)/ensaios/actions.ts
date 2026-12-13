"use server";

import { revalidatePath } from "next/cache";
import { logger } from "@/lib/logger";
import { requireUser, requireActiveObra, podeEscrever, SO_CONSULTA } from "@/lib/auth";
import { ENSAIO_FORM_SCHEMA, buildInsertPayload } from "@/lib/ensaio/schema";
import { createEnsaio } from "@/lib/ensaio/queries";
import { resolverRefCamada } from "@/lib/sondagem/ensaios";
import { linkEquipamentosToEnsaio } from "@/lib/equipamento/queries";
import { recalcularFpLote } from "@/lib/lote/calcula_fp";
import { fieldErrorsFirstOf } from "@/lib/form/field-errors";

/**
 * Server Action — criar Ensaio (T-23 / T-22 lib foundation / T-O0).
 *
 * Fluxo:
 *   1. requireUser + requireActiveObra → obraId (cookie `pavicycle_obra_id`)
 *   2. Extrai valores do FormData — `resultado_valor` é polimórfico
 *      (number|string): tentamos parse numérico pt-BR (aceita vírgula);
 *      se falhar, mantém como string (ensaios categóricos: "conforme").
 *   3. zod valida (ENSAIO_FORM_SCHEMA) — autoritativo client+server
 *   4. buildInsertPayload → monta jsonb `resultado` + normaliza opcionais
 *   5. createEnsaio (queries.ts) → injeta tenant_id (JWT) + criado_por
 *      (auth.uid()) + data; RLS valida tenant+obra
 *   6. revalidatePath("/ensaios") — DataTable reflete o insert
 *
 * `ref_id` é FK lógica (não física) — não validamos existência do lado da
 * action. Como `ref_label` é preenchido pelo form (lote/projeto_dosagem mandam
 * codigo+nome; rodovia_km/ficha são texto livre), a DataTable consegue exibir
 * mesmo sem JOIN. Validar `ref_id` aponta para entidade acessível é possível
 * mas cara (3 tabelas polimórficas); fica para T-29+ quando o detalhe entrar.
 *
 * Retorno (CreateEnsaioState):
 *   { ok: true, ensaioId } | { ok: false, error?, fieldErrors? } | null
 *
 * O `null` inicial corresponde ao estado "nunca submetido" — o FormPanel
 * mostra nenhum banner de sucesso/erro nesse caso.
 */
export type CreateEnsaioState =
  | { ok: true; ensaioId: string }
  | { ok: false; error?: string; fieldErrors?: Record<string, string> }
  | null;

export async function createEnsaioAction(
  _prev: CreateEnsaioState,
  formData: FormData
): Promise<CreateEnsaioState> {
  // 1. Contexto server-side
  await requireUser();
  const obraId = await requireActiveObra();
  if (!(await podeEscrever())) return { ok: false, error: SO_CONSULTA };

  // 2. Extrai valores do FormData
  const raw = {
    familia: String(formData.get("familia") ?? "").trim(),
    etapa: String(formData.get("etapa") ?? "").trim(),
    ref_tipo: String(formData.get("ref_tipo") ?? "").trim(),
    ref_id: String(formData.get("ref_id") ?? "").trim(),
    ref_label: String(formData.get("ref_label") ?? "").trim(),
    tipo: String(formData.get("tipo") ?? "").trim(),
    norma: String(formData.get("norma") ?? "").trim(),
    resultado_valor: parseResultadoValor(formData.get("resultado_valor")),
    resultado_unidade: String(formData.get("resultado_unidade") ?? "").trim(),
    parecer: String(formData.get("parecer") ?? "").trim(),
    responsavel: String(formData.get("responsavel") ?? "").trim(),
    laboratorio: String(formData.get("laboratorio") ?? "").trim(),
    data: String(formData.get("data") ?? "").trim(),
  };

  // 3. Validação zod
  const parsed = ENSAIO_FORM_SCHEMA.safeParse(raw);
  if (!parsed.success) {
    const fieldErrors = fieldErrorsFirstOf(parsed.error.issues);
    return { ok: false, fieldErrors, error: "Verifique os campos destacados." };
  }

  // 3b. T-193 — a referência a camada de sondagem NÃO é confiada ao cliente (o "lock"
  // do deep-link são hidden inputs): ref_id obrigatório, resolvido pelo client RLS
  // (camada inexistente, furo excluído ou fora do acesso => recusa) e o rótulo vem do
  // servidor. Não há action de edição de ensaio: a referência só nasce aqui.
  let refLabelServidor: string | undefined;
  if (parsed.data.ref_tipo === "sondagem_camada") {
    if (!parsed.data.ref_id) {
      return {
        ok: false,
        fieldErrors: { ref_id: "Camada de sondagem obrigatória" },
        error: "Camada de sondagem obrigatória.",
      };
    }
    const camada = await resolverRefCamada(parsed.data.ref_id);
    if (!camada) {
      return { ok: false, error: "Camada de sondagem não encontrada ou sem acesso." };
    }
    refLabelServidor = camada.rotulo;
  }

  // 4. Monta payload (jsonb resultado + opcionais normalizados)
  const payload = buildInsertPayload(
    refLabelServidor ? { ...parsed.data, ref_label: refLabelServidor } : parsed.data,
    obraId
  );

  // 5. Insert — createEnsaio injeta tenant_id + criado_por + data
  const created = await createEnsaio(payload);
  if (created.error || !created.id) {
    return { ok: false, error: created.error ?? "Falha ao salvar ensaio." };
  }

  // 5b. T-69: vincula equipamento(s) usados — snapshot sem retroatividade
  // (vencimento posterior do certificado não invalida este ensaio).
  const equipamentoIds = formData.getAll("equipamento_id").map((v) => String(v));
  if (equipamentoIds.length > 0) {
    await linkEquipamentosToEnsaio(created.id, equipamentoIds);
  }

  // 6. Recálculo automático do FP quando o ensaio é vinculado a um lote.
  // O FP é um campo derivado de `lote_usinagem` — sempre que ensaios que o
  // alimentam mudam (create agora; edit/delete quando existirem), ele deve ser
  // refeito para que a view `vw_kpi_fp_medio` e o card no /qualidade reflitam
  // o estado real. Falha do FP NÃO desfaz o ensaio (já persistido): logamos e
  // seguimos — o FP pode ser recalculado depois. A liberação do lote
  // permanece manual (gate separado).
  if (parsed.data.ref_tipo === "lote" && parsed.data.ref_id) {
    try {
      await recalcularFpLote(obraId, parsed.data.ref_id);
    } catch (err) {
      logger.warn(
        { err },
        "[ensaio.createEnsaioAction] recálculo FP falhou (não bloqueante)",
      );
    }
  }

  // 7. Revalidação — listagem de ensaios + detalhe do lote (card FP) +
  // dashboard de qualidade (card FP médio).
  revalidatePath("/ensaios");
  if (parsed.data.ref_tipo === "lote" && parsed.data.ref_id) {
    revalidatePath("/lotes");
    revalidatePath(`/lotes/${parsed.data.ref_id}`);
    revalidatePath("/qualidade");
  }
  return { ok: true, ensaioId: created.id };
}

// ---- helpers ----

/**
 * Converte o valor do FormData (sempre string) para number|string.
 *
 * Inputs do tipo text mandam tudo como string; o schema zod quer number para
 * ensaios quantitativos. Tentamos parse pt-BR (aceita vírgula decimal); se
 * falhar ou for claramente textual ("conforme", "Faixa IV"), devolvemos como
 * string para o zod decidir (categóricos são válidos como string).
 *
 * Retorna `undefined` quando input vazio — zod dispara "obrigatório".
 */
function parseResultadoValor(
  value: FormDataEntryValue | null
): number | string | undefined {
  if (value === null) return undefined;
  const s = String(value).trim();
  if (s === "") return undefined;
  // Aceita "5.2", "5,2", "-1,5", "1500" — mas não "5.2.3" ou "Faixa IV".
  // Regex: optional sign, digits, optional (comma or dot) digits.
  if (/^-?\d+([.,]\d+)?$/.test(s)) {
    const n = Number(s.replace(",", "."));
    if (Number.isFinite(n)) return n;
  }
  return s;
}
