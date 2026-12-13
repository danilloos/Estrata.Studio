import { parseFormNumber } from "@/lib/form/parse-form-value";
import type { FormLike } from "@/lib/ensaio_campo/parse";

/**
 * Parse compartilhado do form de aplicação CBUQ (T-60).
 *
 * Usado POR:
 *   - `createAplicacaoAction` (Server Action, FormData real)
 *   - `/api/sync` (fila offline — entries JSON adaptadas em FormLike)
 *
 * Mesma saída `raw` para os dois caminhos → APLICACAO_FORM_SCHEMA valida
 * de forma idêntica online e no replay offline (ADR-002 D2).
 */
export function parseAplicacaoRaw(
  source: FormLike
): Record<string, unknown> {
  return {
    rodovia: String(source.get("rodovia") ?? "").trim(),
    km_inicial: parseFormNumber(source.get("km_inicial")),
    km_final: parseFormNumber(source.get("km_final")),
    sentido: String(source.get("sentido") ?? "").trim(),
    pista: String(source.get("pista") ?? "").trim(),
    faixa: String(source.get("faixa") ?? "").trim(),
    latitude: parseFormNumber(source.get("latitude")),
    longitude: parseFormNumber(source.get("longitude")),
    lote_id: String(source.get("lote_id") ?? "").trim(),
    usina_id: String(source.get("usina_id") ?? "").trim(),
    periodo_medicao_id: String(source.get("periodo_medicao_id") ?? "").trim(),
    data_aplicacao: String(source.get("data_aplicacao") ?? "").trim(),
    motivo_aplicacao: String(source.get("motivo_aplicacao") ?? "").trim(),
    espessura_mm: parseFormNumber(source.get("espessura_mm")),
    area_m2: parseFormNumber(source.get("area_m2")),
    quantidade_t: parseFormNumber(source.get("quantidade_t")),
    temperatura_c: parseFormNumber(source.get("temperatura_c")),
    observacao: String(source.get("observacao") ?? "").trim(),
  };
}
