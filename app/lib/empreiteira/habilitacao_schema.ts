/**
 * Habilitação de empreiteira em obra (T-250.2e, DECISÃO-75): colunas reais de
 * `obra_empreiteira` (migration 0012): contrato_numero, data_inicio, data_fim, ativa.
 */

import { z } from "@/lib/zod";
import { optionalString } from "@/lib/form/optional-string";

const dataIso = (msg: string) =>
  z.string().refine((v) => {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(v)) return false;
    const d = new Date(`${v}T00:00:00Z`);
    return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === v;
  }, msg);

export const HABILITACAO_FORM_SCHEMA = z
  .object({
    obra_id: z.string().trim().guid("Selecione a obra"),
    data_inicio: dataIso("Informe o início da vigência (AAAA-MM-DD)"),
    data_fim: z.preprocess((v) => (typeof v === "string" && v.trim() === "" ? undefined : v), dataIso("Fim inválido (AAAA-MM-DD)").optional()),
    contrato_numero: optionalString(100),
  })
  .refine((v) => !v.data_fim || v.data_fim >= v.data_inicio, {
    message: "O fim da vigência não pode ser antes do início",
    path: ["data_fim"],
  });

export type HabilitacaoFormValues = z.infer<typeof HABILITACAO_FORM_SCHEMA>;

/** Linha da seção "Obras habilitadas". */
export interface HabilitacaoRow {
  id: string;
  obra_id: string;
  obra_nome: string;
  contrato_numero: string | null;
  data_inicio: string | null;
  data_fim: string | null;
  ativa: boolean;
  excluido_em: string | null;
}
