import { describe, it, expect } from "vitest";
import { montarTabelaLogPdf } from "../tabela_log";
import type { Campo } from "@/lib/domain/ficha_catalogo/_types";

/** Campo de log mínimo: 2 entradas, 1 calculada, 1 status 1/0 por limite, 1 data e 1 hora. */
const CAMPO = {
  name: "furos",
  label: "Furos",
  tipo: "table_log_rows",
  required: false,
  logRowsConfig: {
    maxLinhas: 10,
    colunas: [
      { name: "furo", label: "Furo", tipo: "text" },
      { name: "dia", label: "Data", tipo: "date" },
      { name: "hora", label: "Hora", tipo: "time" },
      { name: "massa", label: "Massa (g)", tipo: "number", decimals: 1 },
      { name: "dobro", label: "Dobro (g)", tipo: "number", decimals: 2, formula_expr: "massa * 2" },
      { name: "furo_status", label: "Status", tipo: "number", formula_expr: "massa <= lim_massa_max ? 1 : 0" },
    ],
  },
} as unknown as Campo;

describe("laudo PDF: tabela das linhas de registro (T-247)", () => {
  it("uma coluna por coluna da ficha, com o rótulo", () => {
    const t = montarTabelaLogPdf(CAMPO, [], {}, {});
    expect(t.colunas).toEqual(["Furo", "Data", "Hora", "Massa (g)", "Dobro (g)", "Status"]);
  });

  it("calcula as colunas de fórmula e escreve o status em palavras, nunca JSON cru", () => {
    const linhas = [
      { furo: "F1", dia: "2026-12-02", hora: "08:30", massa: 10 },
      { furo: "F2", dia: "2026-12-02", hora: "09:10", massa: 20 },
    ];
    const t = montarTabelaLogPdf(CAMPO, linhas, {}, { lim_massa_max: 15 });
    expect(t.linhas).toEqual([
      ["F1", "02/12/2026", "08:30", "10,0", "20,00", "Aprovado"],
      ["F2", "02/12/2026", "09:10", "20,0", "40,00", "Reprovado"],
    ]);
    expect(t.linhas.flat().some((c) => c.includes("{") || c.includes("["))).toBe(false);
  });

  it("status sem dado (limite ausente) fica '—', não 'Reprovado'", () => {
    const t = montarTabelaLogPdf(CAMPO, [{ furo: "F1", massa: 10 }], {}, {});
    expect(t.linhas[0][5]).toBe("—");
  });

  it("linha totalmente vazia não entra; célula vazia vira '—'", () => {
    const t = montarTabelaLogPdf(CAMPO, [{}, { furo: "F2" }, { furo: "", massa: null }], {}, {});
    expect(t.linhas).toHaveLength(1);
    expect(t.linhas[0][0]).toBe("F2");
    expect(t.linhas[0][3]).toBe("—");
  });

  it("valor que não é lista vira tabela vazia", () => {
    expect(montarTabelaLogPdf(CAMPO, undefined, {}, {}).linhas).toEqual([]);
    expect(montarTabelaLogPdf(CAMPO, "texto", {}, {}).linhas).toEqual([]);
  });

  it("a fórmula enxerga os atributos da ficha (contexto)", () => {
    const campo = {
      ...CAMPO,
      logRowsConfig: {
        colunas: [
          { name: "x", label: "X", tipo: "number" },
          { name: "y", label: "Y", tipo: "number", decimals: 1, formula_expr: "x * fator" },
        ],
      },
    } as unknown as Campo;
    const t = montarTabelaLogPdf(campo, [{ x: 4 }], { fator: 2.5 }, {});
    expect(t.linhas[0][1]).toBe("10,0");
  });
});
