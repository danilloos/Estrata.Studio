/**
 * Testes de `calcularLinhasLog` + `table_log_rows` (T-40.NN.5).
 *
 * Cobertura:
 *   - Fórmula por linha usando só campos da própria linha (caso FE18: K=AVG(H,I,J)).
 *   - Fórmula por linha misturando campo de linha + atributo de ficha (caso
 *     FE24: M=(H+K+L)*5*fator_correcao, onde fator_correcao é constante da
 *     ficha inteira, não repetido por linha).
 *   - Colunas sem `formula_expr` (inputs) passam adiante inalteradas.
 *   - Linha com campo faltante propaga null na fórmula (mesmo contrato de
 *     `_safe_eval` usado por `calcular()`).
 *   - `buildFieldSchema` para `table_log_rows` aceita array de records.
 */
import { describe, it, expect } from "vitest";
import { calcularLinhasLog, buildFieldSchema } from "./_helpers";
import type { LogRowColuna } from "./_types";

describe("calcularLinhasLog — fórmula local à linha (caso FE18)", () => {
  const colunas: readonly LogRowColuna[] = [
    { name: "temp_1", label: "1ª leitura", tipo: "number" },
    { name: "temp_2", label: "2ª leitura", tipo: "number" },
    { name: "temp_3", label: "3ª leitura", tipo: "number" },
    {
      name: "temp_media",
      label: "Média",
      tipo: "number",
      formula_expr: "(temp_1 + temp_2 + temp_3) / 3",
    },
  ];

  it("calcula a média de cada linha independentemente", () => {
    const linhas = [
      { temp_1: 150, temp_2: 152, temp_3: 148 },
      { temp_1: 160, temp_2: 160, temp_3: 160 },
    ];
    const resultado = calcularLinhasLog(colunas, {}, linhas);
    expect(resultado[0].temp_media).toBe(150);
    expect(resultado[1].temp_media).toBe(160);
  });

  it("preserva colunas de input inalteradas", () => {
    const linhas = [{ temp_1: 150, temp_2: 152, temp_3: 148 }];
    const resultado = calcularLinhasLog(colunas, {}, linhas);
    expect(resultado[0].temp_1).toBe(150);
    expect(resultado[0].temp_2).toBe(152);
    expect(resultado[0].temp_3).toBe(148);
  });

  it("campo faltante na linha propaga null na fórmula", () => {
    const linhas = [{ temp_1: 150, temp_2: 152 }]; // temp_3 ausente
    const resultado = calcularLinhasLog(colunas, {}, linhas);
    expect(resultado[0].temp_media).toBeNull();
  });

  it("array de linhas vazio retorna array vazio", () => {
    expect(calcularLinhasLog(colunas, {}, [])).toEqual([]);
  });
});

describe("calcularLinhasLog — fórmula linha + atributo de ficha (caso FE24)", () => {
  // Espelha FE24: M = (H+K+L)*5*fator_correcao ; fator_correcao é atributo
  // único da ficha (não repetido por linha).
  const colunas: readonly LogRowColuna[] = [
    { name: "h_centro", label: "H centro", tipo: "number" },
    { name: "k_cauda_esq", label: "K cauda esq.", tipo: "number" },
    { name: "l_cauda_dir", label: "L cauda dir.", tipo: "number" },
    {
      name: "d_mm",
      label: "D (mm)",
      tipo: "number",
      formula_expr: "(h_centro + k_cauda_esq + l_cauda_dir) * 5 * fator_correcao",
    },
  ];

  it("usa o atributo de ficha (fator_correcao) em todas as linhas", () => {
    const atributos = { fator_correcao: 2 };
    const linhas = [
      { h_centro: 1, k_cauda_esq: 1, l_cauda_dir: 1 },
      { h_centro: 2, k_cauda_esq: 2, l_cauda_dir: 2 },
    ];
    const resultado = calcularLinhasLog(colunas, atributos, linhas);
    // linha 1: (1+1+1)*5*2 = 30
    expect(resultado[0].d_mm).toBe(30);
    // linha 2: (2+2+2)*5*2 = 60
    expect(resultado[1].d_mm).toBe(60);
  });

  it("atributo de ficha ausente propaga null", () => {
    const linhas = [{ h_centro: 1, k_cauda_esq: 1, l_cauda_dir: 1 }];
    const resultado = calcularLinhasLog(colunas, {}, linhas);
    expect(resultado[0].d_mm).toBeNull();
  });
});

describe("table_log_rows — buildFieldSchema", () => {
  it("aceita array de records (linhas de tamanho dinâmico)", () => {
    const schema = buildFieldSchema({
      name: "registros",
      label: "Registros",
      tipo: "table_log_rows",
    });
    const parsed = schema.safeParse([
      { temp_1: 150, temp_2: 152, temp_3: 148 },
      { temp_1: 160, temp_2: 160, temp_3: 160 },
    ]);
    expect(parsed.success).toBe(true);
  });

  it("campo table_log_rows é opcional (ficha pode começar sem linhas)", () => {
    const schema = buildFieldSchema({
      name: "registros",
      label: "Registros",
      tipo: "table_log_rows",
    });
    expect(schema.safeParse(undefined).success).toBe(true);
  });

  it("rejeita valor não-array", () => {
    const schema = buildFieldSchema({
      name: "registros",
      label: "Registros",
      tipo: "table_log_rows",
    });
    expect(schema.safeParse("não é array").success).toBe(false);
  });
});

describe("calcularLinhasLog — limites lim_* (T-227 S3a.2)", () => {
  const colunas = [
    { name: "t", label: "t", tipo: "number" as const },
    {
      name: "ok",
      label: "ok",
      tipo: "number" as const,
      formula_expr: "t <= lim_x ? 1 : 0",
    },
  ];

  it("recebe os limites e os usa na fórmula da linha", () => {
    expect(calcularLinhasLog(colunas, {}, [{ t: 6 }], { lim_x: 5 })[0].ok).toBe(0);
    expect(calcularLinhasLog(colunas, {}, [{ t: 6 }], { lim_x: 8 })[0].ok).toBe(1);
  });

  it("sem limites a coluna fica null (nunca 1)", () => {
    expect(calcularLinhasLog(colunas, {}, [{ t: 6 }])[0].ok).toBeNull();
  });

  it("limite vence atributo ou linha com o mesmo nome (chega por último)", () => {
    const r = calcularLinhasLog(colunas, { lim_x: 99 }, [{ t: 6, lim_x: 99 }], { lim_x: 5 });
    expect(r[0].ok).toBe(0);
  });
});
