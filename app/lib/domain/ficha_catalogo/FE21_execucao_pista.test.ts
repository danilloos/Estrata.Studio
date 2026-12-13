/**
 * Testes da spec FE21 — Execução Pista (T-40.NN.5, Wave 2).
 *
 * Log repetitivo puro (0 fórmulas) — cobertura é sobretudo estrutural:
 * campo table_log_rows com 14 colunas de input, sem formula_expr em
 * nenhuma, e lookup via getSpec/FICHA_CATALOG/buildZodSchema.
 */
import { describe, it, expect } from "vitest";
import { FE21_EXECUCAO_PISTA } from "./FE21_execucao_pista";
import { calcularLinhasLog, getSpec, buildZodSchema } from "./_helpers";
import { FICHA_CATALOG } from "./index";

describe("FE21 — estrutura da spec", () => {
  it("fe_code = 'FE21', familia = 'misturas_asfalticas'", () => {
    expect(FE21_EXECUCAO_PISTA.fe_code).toBe("FE21");
    expect(FE21_EXECUCAO_PISTA.familia).toBe("misturas_asfalticas");
  });

  it("tem 8 atributos + 1 resultado_bruto (table_log_rows)", () => {
    expect(FE21_EXECUCAO_PISTA.atributos).toHaveLength(8);
    expect(FE21_EXECUCAO_PISTA.resultado_bruto).toHaveLength(1);
    expect(FE21_EXECUCAO_PISTA.resultado_bruto[0].tipo).toBe("table_log_rows");
  });

  it("formulas (nível ficha) vazio; 4 colunas de status por linha, o resto é input", () => {
    expect(FE21_EXECUCAO_PISTA.formulas).toHaveLength(0);
    const config = FE21_EXECUCAO_PISTA.resultado_bruto[0].logRowsConfig;
    expect(config?.colunas).toHaveLength(19);
    expect(
      config?.colunas.filter((c) => c.formula_expr).map((c) => c.name),
    ).toEqual([
      "temp_caminhao_status",
      "temp_acabadora_status",
      "temp_rolagem_inicial_status",
      "temp_superficie_status",
    ]);
  });
});

describe("FE21 — calcularLinhasLog (log puro — passthrough)", () => {
  const config = FE21_EXECUCAO_PISTA.resultado_bruto[0].logRowsConfig!;

  it("colunas de input passam inalteradas (status sem atributos fica null)", () => {
    const linhas = [
      {
        ordem_chegada: "1",
        caminhao_placa: "ABC1D23",
        temp_caminhao: 150,
        peso_toneladas: 22.5,
      },
    ];
    const resultado = calcularLinhasLog(config.colunas, {}, linhas);
    expect(resultado[0]).toMatchObject(linhas[0]);
  });

  it("array de linhas vazio não quebra", () => {
    expect(calcularLinhasLog(config.colunas, {}, [])).toEqual([]);
  });
});

// Os status leem `lim_*` (S3a.2): estes testes antigos rodam com o default de norma.
const LIM_NORMA = {
  lim_temp_mistura_tol_c: 5,
  lim_temp_mistura_min_c: 145,
  lim_temp_superficie_min_c: 10,
  lim_temp_superficie_min_fino_c: 15,
  lim_temp_superficie_espessura_fina_cm: 3,
};

describe("FE21 — status de temperatura (T-187, SPECS §Qualidade-Formulas-R3 §7)", () => {
  const config = FE21_EXECUCAO_PISTA.resultado_bruto[0].logRowsConfig!;
  const calc = (
    linha: Record<string, unknown>,
    atributos: Record<string, unknown> = { temp_projeto_c: 150 },
  ) => calcularLinhasLog(config.colunas, atributos, [linha], LIM_NORMA)[0];

  it("atributos novos: temp_projeto_c obrigatório 100–200; espessura opcional 0–30", () => {
    const projeto = FE21_EXECUCAO_PISTA.atributos.find(
      (a) => a.name === "temp_projeto_c",
    );
    expect(projeto?.required).toBe(true);
    expect([projeto?.min, projeto?.max]).toEqual([100, 200]);
    const esp = FE21_EXECUCAO_PISTA.atributos.find(
      (a) => a.name === "espessura_camada_cm",
    );
    expect(esp?.required).toBe(false);
    expect([esp?.min, esp?.max, esp?.decimals]).toEqual([0, 30, 1]);
  });

  it("superfície 12 °C: espessura 2,5 cm exige > 15 -> 0; 16 °C -> 1", () => {
    const at = { temp_projeto_c: 150, espessura_camada_cm: 2.5 };
    expect(calc({ temp_superficie_pista: 12 }, at).temp_superficie_status).toBe(0);
    expect(calc({ temp_superficie_pista: 16 }, at).temp_superficie_status).toBe(1);
  });

  it("sem espessura informada o limite é > 10 °C: 12 -> 1; 9 -> 0", () => {
    expect(calc({ temp_superficie_pista: 12 }).temp_superficie_status).toBe(1);
    expect(calc({ temp_superficie_pista: 9 }).temp_superficie_status).toBe(0);
  });

  it("espessura >= 3 cm usa o limite de 10 °C", () => {
    const at = { temp_projeto_c: 150, espessura_camada_cm: 4 };
    expect(calc({ temp_superficie_pista: 12 }, at).temp_superficie_status).toBe(1);
  });

  it("superfície vazia -> status null", () => {
    expect(calc({}).temp_superficie_status).toBeNull();
  });

  it("caminhão 148 com projeto 150 -> 1; 156 -> 0", () => {
    expect(calc({ temp_caminhao: 148 }).temp_caminhao_status).toBe(1);
    expect(calc({ temp_caminhao: 156 }).temp_caminhao_status).toBe(0);
  });

  it("acabadora e rolagem inicial seguem ±5 °C do projeto", () => {
    const r = calc({ temp_acabadora: 145, temp_rolagem_inicial: 156 });
    expect(r.temp_acabadora_status).toBe(1);
    expect(r.temp_rolagem_inicial_status).toBe(0);
  });

  it("sem temperatura de projeto os status ±5 °C saem null, nunca 1", () => {
    const r = calc({ temp_caminhao: 150 }, {});
    expect(r.temp_caminhao_status).toBeNull();
  });
});

describe("FE21 — lookup e schema", () => {
  it("FICHA_CATALOG e getSpec retornam a spec", () => {
    expect(FICHA_CATALOG.FE21).toBe(FE21_EXECUCAO_PISTA);
    expect(getSpec("FE21")).toBe(FE21_EXECUCAO_PISTA);
  });

  it("buildZodSchema aceita array de registros", () => {
    const schema = buildZodSchema(FE21_EXECUCAO_PISTA);
    const parsed = schema.safeParse({
      registros: [{ ordem_chegada: "1", caminhao_placa: "ABC1D23" }],
    });
    expect(parsed.success).toBe(true);
  });
});

describe("FE21 — tooltip normativo nas colunas", () => {
  it("colunas com texto normativo têm tooltip não vazio", () => {
    const colunas = FE21_EXECUCAO_PISTA.resultado_bruto[0].logRowsConfig!.colunas;
    for (const name of [
      "temp_caminhao",
      "temp_acabadora",
      "temp_rolagem_inicial",
      "temp_ambiente",
    ]) {
      const col = colunas.find((c) => c.name === name);
      expect(col?.tooltip, name).toBeTruthy();
    }
  });
});

// T-227 S3a.2: os literais de aceitação viraram `lim_*` (DECISÃO-51).
describe("FE21 — limites configuráveis (lim_*)", () => {
  const config = FE21_EXECUCAO_PISTA.resultado_bruto[0].logRowsConfig!;
  const DEFAULT = {
    lim_temp_mistura_tol_c: 5,
    lim_temp_mistura_min_c: 145,
    lim_temp_superficie_min_c: 10,
    lim_temp_superficie_min_fino_c: 15,
    lim_temp_superficie_espessura_fina_cm: 3,
  };
  const calc = (
    linha: Record<string, unknown>,
    lim: Record<string, number | null> = DEFAULT,
    atributos: Record<string, unknown> = { temp_projeto_c: 150 },
  ) => calcularLinhasLog(config.colunas, atributos, [linha], lim)[0];

  it("tolerância ±°C vale para caminhão, acabadora e rolagem inicial", () => {
    const linha = { temp_caminhao: 157, temp_acabadora: 157, temp_rolagem_inicial: 157 };
    const r = calc(linha);
    expect([r.temp_caminhao_status, r.temp_acabadora_status, r.temp_rolagem_inicial_status]).toEqual([0, 0, 0]);
    const r8 = calc(linha, { ...DEFAULT, lim_temp_mistura_tol_c: 8 });
    expect([r8.temp_caminhao_status, r8.temp_acabadora_status, r8.temp_rolagem_inicial_status]).toEqual([1, 1, 1]);
  });

  it("piso de compactação: rolagem 144 com projeto 145 está na tolerância mas abaixo do piso 145 -> 0; piso 140 -> 1", () => {
    const linha = { temp_rolagem_inicial: 144 };
    const at = { temp_projeto_c: 145 };
    expect(calc(linha, DEFAULT, at).temp_rolagem_inicial_status).toBe(0);
    expect(
      calc(linha, { ...DEFAULT, lim_temp_mistura_min_c: 140 }, at).temp_rolagem_inicial_status,
    ).toBe(1);
  });

  it("piso de compactação sem valor (null) -> status da rolagem null, nunca 1", () => {
    expect(
      calc({ temp_rolagem_inicial: 150 }, { ...DEFAULT, lim_temp_mistura_min_c: null })
        .temp_rolagem_inicial_status,
    ).toBeNull();
  });

  it("superfície sem espessura: piso 10 -> 12 aprova; piso 13 -> reprova", () => {
    expect(calc({ temp_superficie_pista: 12 }).temp_superficie_status).toBe(1);
    expect(
      calc({ temp_superficie_pista: 12 }, { ...DEFAULT, lim_temp_superficie_min_c: 13 })
        .temp_superficie_status,
    ).toBe(0);
    expect(calc({ temp_superficie_pista: 10 }).temp_superficie_status).toBe(0);
  });

  it("camada fina: piso 15 muda para 12 -> 13 aprova com espessura 2,5", () => {
    const at = { temp_projeto_c: 150, espessura_camada_cm: 2.5 };
    expect(calc({ temp_superficie_pista: 13 }, DEFAULT, at).temp_superficie_status).toBe(0);
    expect(
      calc({ temp_superficie_pista: 13 }, { ...DEFAULT, lim_temp_superficie_min_fino_c: 12 }, at)
        .temp_superficie_status,
    ).toBe(1);
  });

  it("espessura de corte: 3,5 cm é fina com corte 4 (piso 15) e normal com corte 3 (piso 10)", () => {
    const at = { temp_projeto_c: 150, espessura_camada_cm: 3.5 };
    const l = { temp_superficie_pista: 12 };
    expect(calc(l, DEFAULT, at).temp_superficie_status).toBe(1);
    expect(
      calc(l, { ...DEFAULT, lim_temp_superficie_espessura_fina_cm: 4 }, at).temp_superficie_status,
    ).toBe(0);
  });
});

describe("FE21 — DECISÃO-53 e: rótulos das colunas configuráveis não fixam o número", () => {
  it("coluna com formula_expr que lê lim_* não traz '±5 °C', '< 0,3 %' nem '> 10/15' em label/nota/tooltip", () => {
    const colunas = FE21_EXECUCAO_PISTA.resultado_bruto.flatMap((c) => c.logRowsConfig?.colunas ?? []);
    const configuraveis = colunas.filter((c) => /lim_/.test(c.formula_expr ?? ""));
    expect(configuraveis.length).toBeGreaterThan(0);
    for (const c of configuraveis) {
      const texto = [c.label, c.nota, c.tooltip].filter(Boolean).join(" | ");
      expect(texto, c.name).not.toMatch(/±\s?5 °C|< 0,3 %|> 10\/15/);
    }
  });
});
