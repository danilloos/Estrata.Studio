/**
 * Parse de FormData → raw values do form de dosagem (T-98 item 5).
 *
 * Convenção de chaves do grid useFieldArray (espelha ensaio_campo `cp[N][...]`
 * e pavimento `camada[N][...]`):
 *   comp[0][classe], comp[0][ligante_id], comp[0][percentual], ...
 *
 * Retorna DosagemRaw tipado para `DOSAGEM_FORM_SCHEMA.safeParse`.
 */

import { parseFormNumber } from "@/lib/form/parse-form-value";
import { extractCurva, type CurvaProjeto } from "./curva";

export interface FormLike {
  get(name: string): FormDataEntryValue | null;
  keys(): Iterable<string>;
}

export interface ComponenteRaw {
  classe: string;
  ligante_id?: string;
  material_petreo_id?: string;
  percentual?: number;
  origem_id?: string;
}

/** Saída tipada de parseDosagemRaw — entrada de DOSAGEM_FORM_SCHEMA.safeParse. */
export interface DosagemRaw {
  numero: string;
  tipo_ligante: string;
  faixa: string | undefined;
  temperatura_alvo: number | undefined;
  mistura_tipo: string | undefined;
  ativo: boolean;
  componentes: ComponenteRaw[];
  curva: CurvaProjeto;
}

const COMP_KEY_RE = /^comp\[(\d+)\]\[(\w+)\]$/;

function idOrUndefined(v: FormDataEntryValue | null): string | undefined {
  const s = String(v ?? "").trim();
  return s === "" ? undefined : s;
}

/**
 * Extrai os componentes indexados no FormData, em ordem crescente de índice
 * (independente da ordem de inserção das chaves).
 */
export function extractComponentes(source: FormLike): ComponenteRaw[] {
  const byIndex = new Map<number, ComponenteRaw>();
  for (const key of source.keys()) {
    const m = COMP_KEY_RE.exec(key);
    if (!m) continue;
    const idx = Number(m[1]);
    const field = m[2];
    const comp = byIndex.get(idx) ?? { classe: "" };
    switch (field) {
      case "classe":
        comp.classe = String(source.get(key) ?? "");
        break;
      case "ligante_id":
        comp.ligante_id = idOrUndefined(source.get(key));
        break;
      case "material_petreo_id":
        comp.material_petreo_id = idOrUndefined(source.get(key));
        break;
      case "percentual":
        comp.percentual = parseFormNumber(source.get(key));
        break;
      case "origem_id":
        comp.origem_id = idOrUndefined(source.get(key));
        break;
    }
    byIndex.set(idx, comp);
  }
  return [...byIndex.entries()]
    .sort(([a], [b]) => a - b)
    .map(([, comp]) => comp);
}

/** Parse do FormData completo do form de dosagem (mestre + componentes). */
export function parseDosagemRaw(source: FormLike): DosagemRaw {
  return {
    numero: String(source.get("numero") ?? "").trim(),
    tipo_ligante: String(source.get("tipo_ligante") ?? "").trim(),
    faixa: String(source.get("faixa") ?? "").trim() || undefined,
    temperatura_alvo: parseFormNumber(source.get("temperatura_alvo")),
    mistura_tipo: idOrUndefined(source.get("mistura_tipo")),
    ativo: source.get("ativo") === "on" || source.get("ativo") === "true",
    componentes: extractComponentes(source),
    curva: extractCurva(source),
  };
}
