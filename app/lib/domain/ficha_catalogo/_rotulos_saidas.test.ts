import { describe, it, expect } from "vitest";
import { getSpec } from "./_helpers";
import { listFeCodes } from "@/lib/domain/ficha_catalogo";
import { ehSimNao, ehStatusBinario, legivel, palavraDoStatus, rotuloDaSaida } from "./_rotulos";

/**
 * T-233 (follow-up): as saídas principais destas fichas têm rótulo legível (Excel e laudo PDF mostram o rótulo,
 * não o nome técnico do campo). Lista cresce quando outra ficha ganhar rótulos.
 */
const FICHAS_COM_ROTULO = ["FE07", "FE08", "FE09", "FE12", "FE14", "FE15"] as const;

describe("rótulos das saídas principais", () => {
  for (const fe of FICHAS_COM_ROTULO) {
    it(`${fe}: toda saída principal tem rótulo, sem underscore e sem repetir o nome técnico`, () => {
      const spec = getSpec(fe)!;
      for (const out of spec.outputs_principais ?? []) {
        const formula = spec.formulas.find((x) => x.output === out);
        expect(formula, `${fe}.${out} sem fórmula`).toBeDefined();
        const label = formula!.label;
        expect(label, `${fe}.${out} sem rótulo`).toBeTruthy();
        expect(label).not.toMatch(/_/);
        expect(label).not.toBe(out);
      }
    });
  }

  it("T-283 F8: toda saída de FE02, FE17, FE19, FE20, FE22, FE33 e FE34 (todas as variantes) tem rótulo legível", () => {
    for (const fe of ["FE02", "FE17", "FE19", "FE20", "FE22", "FE33", "FE34"]) {
      const base = getSpec(fe)!;
      const specs = [base, ...(base.variantes ?? []).map((v) => getSpec(fe, v.code)!)];
      for (const spec of specs) {
        const rotulos = spec.formulas.map((f) => rotuloDaSaida(spec, f.output));
        expect(new Set(rotulos).size, `${fe}: rótulo repetido`).toBe(rotulos.length);
        for (const f of spec.formulas) {
          const r = rotuloDaSaida(spec, f.output);
          expect(r, `${fe}.${f.output}`).not.toMatch(/_/);
          expect(r, `${fe}.${f.output}`).not.toBe(f.output.replace(/_/g, " "));
          expect(r, `${fe}.${f.output}`).toMatch(/^[A-ZÀ-Ú0-9]/);
        }
      }
    }
  });

  it("nenhuma ficha do catálogo mostra o nome técnico de uma saída", () => {
    const semRotulo = listFeCodes().flatMap((fe) => {
      const base = getSpec(fe)!;
      return [base, ...(base.variantes ?? []).map((v) => getSpec(fe, v.code)!)].flatMap((spec) =>
        spec.formulas.filter((f) => rotuloDaSaida(spec, f.output) === legivel(f.output)).map((f) => `${fe}.${f.output}`)
      );
    });
    expect(semRotulo).toEqual([]);
  });

  it("status: mesma palavra na grade e no Excel; status com leitura própria", () => {
    expect(palavraDoStatus("fe17_status", 1)).toBe("Aprovado");
    expect(palavraDoStatus("ms_status_estabilidade", 0)).toBe("Reprovado");
    expect(palavraDoStatus("isc_cbr_status_contrato", null)).toBe("—");
    expect(palavraDoStatus("isc_status_geral", 2)).toBe("Condicional");
    expect(palavraDoStatus("penetracao_media", 3)).toBeNull();
    expect(ehStatusBinario("isc_status_reprovado")).toBe(false);
    expect(ehSimNao("isc_status_reprovado")).toBe(true);
  });

  it("rótulos de saídas principais não se repetem dentro da mesma ficha", () => {
    for (const fe of FICHAS_COM_ROTULO) {
      const spec = getSpec(fe)!;
      const labels = (spec.outputs_principais ?? []).map((o) => spec.formulas.find((x) => x.output === o)?.label);
      expect(new Set(labels).size, fe).toBe(labels.length);
    }
  });

  it("FE07 e FE08: linhas das tabelas de CP têm rótulo legível (rowLabels)", () => {
    const fc = getSpec("FE07")!.resultado_bruto.find((c) => c.name === "fc_tabela")!.tableConfig!;
    expect(fc.rowLabels?.carga_kgf).toBe("Carga de ruptura (kgf)");
    expect(fc.rowLabels?.diametro_cm).toBe("Diâmetro (cm)");
    const tf = getSpec("FE08")!.resultado_bruto.find((c) => c.name === "tf_tabela")!.tableConfig!;
    expect(tf.rowLabels?.largura_mm).toBe("Largura (mm)");
    for (const t of [fc, tf]) for (const row of t.rows) expect(t.rowLabels?.[row], row).toBeTruthy();
  });

  it("FE09: peneiras e colunas da tabela têm rótulo legível (rowLabels e colLabels)", () => {
    const t = getSpec("FE09")!.resultado_bruto.find((c) => c.name === "pn_tabela")!.tableConfig!;
    expect(t.rowLabels?.["3_4"]).toMatch(/3\/4"/);
    expect(t.rowLabels?.["200"]).toMatch(/nº 200/);
    expect(t.colLabels?.retido_g).toBe("Retido acum. (g)");
    for (const row of t.rows) expect(t.rowLabels?.[row], row).toBeTruthy();
    for (const col of t.cols ?? []) expect(t.colLabels?.[col], col).toBeTruthy();
  });
});
