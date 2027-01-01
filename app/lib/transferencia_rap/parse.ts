import { parseFormNumber } from "@/lib/form/parse-form-value";

/** Parse do form de Transferência de RAP (T-98). */
export function parseTransferenciaRapRaw(formData: FormData): Record<string, unknown> {
  return {
    pilha_origem_id: String(formData.get("pilha_origem_id") ?? "").trim(),
    usina_destino_id: String(formData.get("usina_destino_id") ?? "").trim(),
    data: String(formData.get("data") ?? "").trim(),
    hora: String(formData.get("hora") ?? "").trim(),
    medida: String(formData.get("medida") ?? "").trim(),
    quantidade: parseFormNumber(formData.get("quantidade")),
    placa_caminhao: String(formData.get("placa_caminhao") ?? "").trim(),
    observacao: String(formData.get("observacao") ?? "").trim() || undefined,
  };
}
