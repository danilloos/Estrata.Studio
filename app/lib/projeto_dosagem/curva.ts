/**
 * Curva granulométrica de projeto do traço (T-245, SPECS §Curva-Projeto).
 *
 * Puro: sem banco, sem Next. A curva é guardada em % PASSANTE por peneira da série da
 * DNIT 031/2024-ES (`SERIE_031`); a FE20 usa % RETIDA acumulada (`gr_projeto`), por isso a conversão.
 */
import { z } from "@/lib/zod";
import { SERIE_031, type Peneira031 } from "@/lib/domain/ficha_catalogo/FE20_teor_granul_marshall";
import { parseFormNumber } from "@/lib/form/parse-form-value";

export type CurvaProjeto = Partial<Record<Peneira031, number>>;

const CURVA_KEY_RE = /^curva\[(\w+)\]$/;

/** % retida acumulada = 100 − % passante. */
export function passanteParaRetida(passante: number): number {
  return Math.round((100 - passante) * 1e6) / 1e6;
}

/** Só curva com as 12 peneiras é herdada pela ficha (curva parcial fica no rascunho do traço). */
export function curvaCompleta(curva: CurvaProjeto): boolean {
  return SERIE_031.every((p) => typeof curva[p] === "number");
}

/** Curva coerente: passante entre 0 e 100, peneira só da série, sem crescer da maior para a menor. */
export const CURVA_SCHEMA = z
  .record(z.string(), z.number().min(0, "Passante mínimo 0 %").max(100, "Passante máximo 100 %"))
  .superRefine((curva, ctx) => {
    for (const k of Object.keys(curva)) {
      if (!(SERIE_031 as readonly string[]).includes(k)) {
        ctx.addIssue({ code: "custom", path: [k], message: "Peneira fora da série da DNIT 031/2024-ES" });
      }
    }
    let anterior: { peneira: string; valor: number } | null = null;
    for (const p of SERIE_031) {
      const v = curva[p];
      if (typeof v !== "number") continue;
      if (anterior && v > anterior.valor) {
        ctx.addIssue({ code: "custom", path: [p], message: "O passante não pode crescer da peneira maior para a menor" });
      }
      anterior = { peneira: p, valor: v };
    }
  });

interface FormLike {
  get(name: string): FormDataEntryValue | null;
  keys(): Iterable<string>;
}

/** Lê `curva[<peneira>]` do FormData; vazio é ignorado; devolve na ordem da série. */
export function extractCurva(source: FormLike): CurvaProjeto {
  const lidas: Record<string, number> = {};
  for (const key of source.keys()) {
    const m = CURVA_KEY_RE.exec(key);
    if (!m) continue;
    const n = parseFormNumber(source.get(key));
    if (typeof n === "number" && Number.isFinite(n)) lidas[m[1]] = n;
  }
  const out: CurvaProjeto = {};
  for (const p of SERIE_031) if (p in lidas) out[p] = lidas[p];
  // peneira fora da série passa adiante para o schema recusar
  for (const k of Object.keys(lidas)) if (!(k in out)) (out as Record<string, number>)[k] = lidas[k];
  return out;
}

/** Valor de `resultado_bruto.gr_projeto` da FE20 a partir da curva do traço; null se incompleta. */
export function curvaParaBrutoFe20(curva: CurvaProjeto): { retida_acumulada: Record<string, number> } | null {
  if (!curvaCompleta(curva)) return null;
  const retida: Record<string, number> = {};
  for (const p of SERIE_031) retida[p] = passanteParaRetida(curva[p] as number);
  return { retida_acumulada: retida };
}

export interface CurvaInsertPayload {
  tenant_id: string;
  dosagem_id: string;
  peneira: string;
  passante_pct: number;
}

/** Linhas de insert da curva, na ordem da série (peneira maior primeiro). */
export function buildCurvaInsert(curva: CurvaProjeto, dosagemId: string, tenantId: string): CurvaInsertPayload[] {
  return SERIE_031.filter((p) => typeof curva[p] === "number").map((p) => ({
    tenant_id: tenantId,
    dosagem_id: dosagemId,
    peneira: p,
    passante_pct: curva[p] as number,
  }));
}

/** Linhas lidas do banco → curva (numeric chega como texto do PostgREST). */
export function linhasParaCurva(linhas: ReadonlyArray<{ peneira: string; passante_pct: number | string }>): CurvaProjeto {
  const out: CurvaProjeto = {};
  for (const p of SERIE_031) {
    const l = linhas.find((x) => x.peneira === p);
    if (l) out[p] = Number(l.passante_pct);
  }
  return out;
}
