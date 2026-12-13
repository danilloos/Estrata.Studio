import { parseFormNumber } from "@/lib/form/parse-form-value";

/**
 * Parse do form de Dimensionamento de Pavimento (T-68) — mesma convenção de
 * índice `camada[N][campo]` usada em `ensaio_campo/parse.ts` (`cp[N][campo]`).
 */

function extractCamadas(formData: FormData) {
  const indices = new Set<number>();
  for (const key of formData.keys()) {
    const match = /^camada\[(\d+)\]/.exec(key);
    if (match) indices.add(Number(match[1]));
  }

  return [...indices]
    .sort((a, b) => a - b)
    .map((i) => ({
      tipo_id: String(formData.get(`camada[${i}][tipo_id]`) ?? "").trim(),
      espessura_cm: parseFormNumber(formData.get(`camada[${i}][espessura_cm]`)),
    }));
}

export function parsePavimentoDimensionamentoRaw(
  formData: FormData
): Record<string, unknown> {
  return {
    rodovia: String(formData.get("rodovia") ?? "").trim(),
    km_inicial: parseFormNumber(formData.get("km_inicial")),
    km_final: parseFormNumber(formData.get("km_final")),
    sentido: String(formData.get("sentido") ?? "").trim(),
    pista: String(formData.get("pista") ?? "").trim(),
    faixa: String(formData.get("faixa") ?? "").trim(),
    latitude: parseFormNumber(formData.get("latitude")),
    longitude: parseFormNumber(formData.get("longitude")),
    numero_n: parseFormNumber(formData.get("numero_n")),
    numero_referencia: String(formData.get("numero_referencia") ?? "").trim(),
    projetista_nome: String(formData.get("projetista_nome") ?? "").trim(),
    observacao: String(formData.get("observacao") ?? "").trim() || undefined,
    ativo: formData.get("ativo") === "on" || formData.get("ativo") === "true",
    camadas: extractCamadas(formData),
  };
}
