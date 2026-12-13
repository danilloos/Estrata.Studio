import { describe, it, expect } from "vitest";
import ExcelJS from "exceljs";
import { buildExcel } from "../index";
import { FES_EXCEL_GENERICO } from "../generico";
import type { FichaDetalheRow } from "@/lib/ficha/schema";
import type { Campo, FichaSpec } from "@/lib/domain/ficha_catalogo/_types";
import { getSpec } from "@/lib/domain/ficha_catalogo/_helpers";

/**
 * T-283 F8 (D-A, D-D): em TODA ficha do gerador genérico (resultados, entradas e cabeçalhos de tabela),
 * nenhuma célula de texto parece nome interno: minúsculo com espaço ou "_", "A_sss", peneira "3 4".
 */
function corpo(spec: FichaSpec) {
  let n = 0;
  const proximo = () => Math.round((1.1 + n++ * 0.37) * 1000) / 1000;
  const preencher = (campos: readonly Campo[]) => {
    const out: Record<string, unknown> = {};
    for (const c of campos) {
      if (c.tipo === "number") out[c.name] = proximo();
      else if (c.tipo === "select" && c.options?.length) out[c.name] = c.options[0].value;
      else if (c.tipo === "text") out[c.name] = "Texto livre";
      else if (c.tipo === "table_9peneiras" && c.tableConfig) {
        out[c.name] = { retida_acumulada: Object.fromEntries(c.tableConfig.rows.map((r) => [r, proximo()])) };
      } else if (c.tipo === "table_replicates" && c.tableConfig) {
        const tc = c.tableConfig;
        out[c.name] = { values: Object.fromEntries((tc.cols ?? []).map((col) => [col, Object.fromEntries(tc.rows.map((r) => [r, proximo()]))])) };
      }
    }
    return out;
  };
  return { atributos: preencher(spec.atributos), bruto: preencher(spec.resultado_bruto) };
}

function ficha(fe: string, spec: FichaSpec, variante: string | null): FichaDetalheRow {
  const { atributos, bruto } = corpo(spec);
  return {
    id: "f1", unique_id: `${fe}-2026-000001`, codigo_exibicao: "PCS-000042", fe_code: fe, familia: spec.familia,
    variante, unidade: "Unidade A", obra: "Obra Teste", rodovia: "BR-116", pista: null, registro_num: "R-1",
    estaca_km: "km 10+200", faixa: null, posicao: null, hora_ensaio: null, contrato: "C-1",
    data_coleta: "2026-12-01", data_ensaio: "2026-12-02", atributos, resultado_bruto: bruto, resultado_calc: null,
    inconsistencias: null, status: "rascunho", parecer: null, versao: 1, motivo_reprovacao: null, coletado_por: null,
  } as unknown as FichaDetalheRow;
}

/**
 * Exceção conhecida, fora da linha desta fatia: o título do campo da FE34 ("A_sss") vem de FE34_rice.ts e a grade
 * mostra o mesmo texto. Sai desta lista quando o dono da FE34 trocar o rótulo.
 */
const EXCECOES = new Set(["Determinações — A, B, C e A_sss (g)"]);

const PARECE_INTERNO = (t: string) => !EXCECOES.has(t) && !/^\d+(,\d+)? mm$/.test(t) && (/^[a-z0-9_ ]+$/.test(t) || /[A-Za-z0-9]_[A-Za-z0-9]/.test(t) || /^\d+( \d+)+$/.test(t));

const CASOS = FES_EXCEL_GENERICO.flatMap((fe) => {
  const spec = getSpec(fe)!;
  return spec.variantes?.length ? spec.variantes.map((v) => ({ fe, variante: v.code as string | null })) : [{ fe, variante: null as string | null }];
});

describe("Excel genérico: nenhum texto de célula parece nome interno", () => {
  it.each(CASOS)("$fe $variante", async ({ fe, variante }) => {
    const spec = getSpec(fe, variante ?? undefined)!;
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load((await buildExcel(fe, ficha(fe, spec, variante))) as unknown as ArrayBuffer);
    const ruins: string[] = [];
    wb.eachSheet((ws) =>
      ws.eachRow((r) =>
        r.eachCell((c) => {
          if (typeof c.value === "string" && PARECE_INTERNO(c.value)) ruins.push(`${ws.name}: ${c.value}`);
        })
      )
    );
    expect(ruins.join("\n")).toBe("");
  });
});
