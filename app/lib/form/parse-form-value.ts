/**
 * Parsers compartilhados de `FormData` para Server Actions (T-47 —
 * achado `/code-audit` 2026-08-11: mesma lógica reimplementada com nomes
 * diferentes em 6 `actions.ts` de módulos distintos, já com drift entre si).
 */

/** Com vírgula: ponto só como milhar em grupos de 3 (`1.234,5`). */
const COM_VIRGULA = /^[+-]?(\d*|\d{1,3}(\.\d{3})+)(,\d*)$/;
/** Sem vírgula: ponto decimal (`12.5`, teclado numérico) ou 2+ pontos de milhar (`1.234.567`). */
const SEM_VIRGULA = /^[+-]?(\d{1,3}(\.\d{3}){2,}|\d*(\.\d*)?)$/;

/**
 * Número digitado por um usuário pt-BR (T-197) — regra única de todo o app.
 *
 *   - vazio → `null`;
 *   - `"3,5"` / `"3.5"` → 3.5 (o ponto do teclado numérico vale como decimal);
 *   - `"1.234,5"` → 1234.5; `"1.234.567"` → 1234567;
 *   - qualquer outra coisa → `NaN`. Nunca devolve um número "aproximado":
 *     antes `"1.234,5"` virava 1.2345.
 *
 * `"1.234"` (um ponto só, sem vírgula) é lido como 1,234 — quem usa esta
 * função em tela reexibe o valor com vírgula, deixando a leitura visível.
 */
export function parseNumeroPtBr(raw: string): number | null {
  const s = raw.trim();
  if (s === "") return null;
  if (!/\d/.test(s)) return NaN;
  if (s.includes(",")) {
    if (!COM_VIRGULA.test(s)) return NaN;
    return Number(s.replace(/\./g, "").replace(",", "."));
  }
  if (!SEM_VIRGULA.test(s)) return NaN;
  const pontos = s.split(".").length - 1;
  return Number(pontos >= 2 ? s.replace(/\./g, "") : s);
}

/** Como o número volta para um campo de texto: vírgula decimal, sem milhar. */
export function formatNumeroPtBr(n: number): string {
  return String(n).replace(".", ",");
}

/**
 * Número decimal a partir de um campo de FormData (regra de
 * `parseNumeroPtBr`). `null`/vazio/valor não numérico → `undefined`.
 */
export function parseFormNumber(
  value: FormDataEntryValue | null
): number | undefined {
  if (value === null) return undefined;
  const n = parseNumeroPtBr(String(value));
  return n === null || Number.isNaN(n) ? undefined : n;
}

/**
 * Objeto JSON a partir de um campo de FormData (ex.: `atributos`/
 * `resultado_bruto` serializados via `JSON.stringify` pelo form panel).
 * `null`/vazio/JSON inválido/não-objeto → `{}` (zod decide via `.default({})`).
 */
export function parseFormJsonField(
  value: FormDataEntryValue | null
): Record<string, unknown> {
  if (value === null) return {};
  const s = String(value).trim();
  if (s === "") return {};
  try {
    const parsed = JSON.parse(s);
    if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
      return parsed as Record<string, unknown>;
    }
  } catch {
    // ignore — devolve {}
  }
  return {};
}

/**
 * Geo de captura (lat/lng) — hidden fields `capturado_lat`/`capturado_lng`
 * anexados pelo form no submit via `useGeoCaptura` (T-97: extraído de
 * `lib/fresagem/parse.ts::parseGeoCapturaRaw`, 2ª ocorrência da mesma
 * lógica em `transferencia_rap` — mesmo racional de dedup do T-47).
 */
export function parseGeoCapturaFromForm(
  formData: FormData
): { lat: number | null; lng: number | null } {
  const lat = parseFormNumber(formData.get("capturado_lat"));
  const lng = parseFormNumber(formData.get("capturado_lng"));
  return { lat: lat ?? null, lng: lng ?? null };
}
