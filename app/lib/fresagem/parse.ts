import { parseFormNumber } from "@/lib/form/parse-form-value";

/** Parse do form de Fresagem (Fase 2) — mesma convenção de `pavimento/parse.ts`. */
export function parseFresagemRaw(formData: FormData): Record<string, unknown> {
  return {
    rodovia: String(formData.get("rodovia") ?? "").trim(),
    km_inicial: parseFormNumber(formData.get("km_inicial")),
    km_final: parseFormNumber(formData.get("km_final")),
    sentido: String(formData.get("sentido") ?? "").trim(),
    pista: String(formData.get("pista") ?? "").trim(),
    faixa: String(formData.get("faixa") ?? "").trim(),
    latitude: parseFormNumber(formData.get("latitude")),
    longitude: parseFormNumber(formData.get("longitude")),
    empreiteira_id: String(formData.get("empreiteira_id") ?? "").trim(),
    equipamento_id: String(formData.get("equipamento_id") ?? "").trim(),
    destino_tipo: String(formData.get("destino_tipo") ?? "").trim(),
    patio_id: String(formData.get("patio_id") ?? "").trim(),
    usina_id: String(formData.get("usina_id") ?? "").trim(),
    data: String(formData.get("data") ?? "").trim(),
    hora: String(formData.get("hora") ?? "").trim(),
    medida: String(formData.get("medida") ?? "").trim(),
    quantidade: parseFormNumber(formData.get("quantidade")),
    largura_m: parseFormNumber(formData.get("largura_m")),
    placa_caminhao: String(formData.get("placa_caminhao") ?? "").trim(),
    observacao: String(formData.get("observacao") ?? "").trim() || undefined,
  };
}
