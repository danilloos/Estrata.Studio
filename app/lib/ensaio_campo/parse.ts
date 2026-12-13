import { parseFormNumber } from "@/lib/form/parse-form-value";

/**
 * Parse compartilhado do form de ensaio de campo (T-60).
 *
 * Usado POR:
 *   - `createEnsaioCampoAction` (Server Action, FormData real)
 *   - `/api/sync` (fila offline — entries JSON adaptadas em FormLike)
 *
 * Mesma saída `raw` para os dois caminhos → o zod
 * (ENSAIO_CAMPO_FORM_SCHEMA) valida de forma idêntica online e no replay
 * offline (ADR-002 D2: fast-path e fila compartilham validação).
 */

/**
 * Mínimo que o parse precisa da fonte de campos.
 * `FormData` satisfaz nativamente (get + keys).
 */
export interface FormLike {
  get(name: string): FormDataEntryValue | null;
  keys(): IterableIterator<string>;
}

/**
 * Adapter: Record<string,string> (payload JSON da fila offline) → FormLike.
 * O client enfileira as entries do FormData — chaves únicas pois a
 * convenção `cp[N][campo]` não repete chave.
 */
export function formLikeFromEntries(
  entries: Record<string, string>
): FormLike {
  const keys = Object.keys(entries);
  return {
    get: (name) => (name in entries ? entries[name] : null),
    keys: () => keys[Symbol.iterator](),
  };
}

/**
 * Extrai o array de corpos de prova (convenção `cp[N][campo]`).
 *
 * O índice é sequencial a partir de 0; campos numéricos vazios viram
 * undefined (zod trata como optional). A ordem (índices ordenados) é estável
 * e igual à usada pelo client ao gerar `cpIds` — requisito para casar cada
 * CP com seu UUID no sync offline.
 */
export function extractCorposProva(source: FormLike) {
  const indices = new Set<number>();
  for (const key of source.keys()) {
    const match = /^cp\[(\d+)\]/.exec(key);
    if (match) {
      indices.add(Number(match[1]));
    }
  }

  return [...indices]
    .sort((a, b) => a - b)
    .map((i) => ({
      cp_numero: String(source.get(`cp[${i}][cp_numero]`) ?? "").trim(),
      data_extracao: String(
        source.get(`cp[${i}][data_extracao]`) ?? ""
      ).trim(),
      densidade_cp_extraido: parseFormNumber(
        source.get(`cp[${i}][densidade_cp_extraido]`)
      ),
      densidade_dosagem_laboratorio: parseFormNumber(
        source.get(`cp[${i}][densidade_dosagem_laboratorio]`)
      ),
      teor_aferido: parseFormNumber(
        source.get(`cp[${i}][teor_aferido]`)
      ),
      observacao:
        String(source.get(`cp[${i}][observacao]`) ?? "").trim() ||
        undefined,
    }));
}

/**
 * Monta o objeto `raw` (cabeçalho + corpos_prova) para o zod.
 *
 * `raw` é tipado como Record<string, unknown> — os literais union (sentido,
 * pista, faixa, tipo_ensaio) são validados pelo zod, não aqui.
 */
export function parseEnsaioCampoRaw(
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
    tipo_ensaio: String(source.get("tipo_ensaio") ?? "").trim(),
    data_ensaio: String(source.get("data_ensaio") ?? "").trim(),
    aplicacao_id:
      String(source.get("aplicacao_id") ?? "").trim() || undefined,
    responsavel:
      String(source.get("responsavel") ?? "").trim() || undefined,
    laboratorio:
      String(source.get("laboratorio") ?? "").trim() || undefined,
    observacao:
      String(source.get("observacao") ?? "").trim() || undefined,
    corpos_prova: extractCorposProva(source),
  };
}
