/**
 * Testes da spec FE18 — Temperatura Usina (T-40.NN.5, prova de arquitetura
 * `table_log_rows`).
 *
 * Cobertura:
 *   - Estrutura da spec (fe_code, familia, 1 campo log_rows com 12 colunas)
 *   - `calcularLinhasLog` aplicado à config real de FE18 (média por linha,
 *     N linhas independentes, campo faltante propaga null)
 *   - `getSpec`/`FICHA_CATALOG` lookup
 *   - `buildZodSchema` aceita array de registros
 */
import { describe, it, expect } from "vitest";
import { FE18_TEMPERATURA_USINA, FE18_TIPOS_AGREGADO } from "./FE18_temperatura_usina";
import { calcularLinhasLog, getSpec, buildZodSchema, camposObrigatoriosVazios } from "./_helpers";
import { FICHA_CATALOG } from "./index";

describe("FE18 — estrutura da spec", () => {
  it("fe_code = 'FE18', familia = 'misturas_asfalticas'", () => {
    expect(FE18_TEMPERATURA_USINA.fe_code).toBe("FE18");
    expect(FE18_TEMPERATURA_USINA.familia).toBe("misturas_asfalticas");
  });

  it("tem 6 atributos + 1 resultado_bruto (campo table_log_rows)", () => {
    expect(FE18_TEMPERATURA_USINA.atributos).toHaveLength(6); // +tipo_agregado (S5.1)
    expect(FE18_TEMPERATURA_USINA.resultado_bruto).toHaveLength(1);
    expect(FE18_TEMPERATURA_USINA.resultado_bruto[0].tipo).toBe("table_log_rows");
  });

  it("formulas (nível ficha) está vazio — cálculo é por linha", () => {
    expect(FE18_TEMPERATURA_USINA.formulas).toHaveLength(0);
  });

  it("logRowsConfig declara 15 colunas, 3 com formula_expr", () => {
    const campo = FE18_TEMPERATURA_USINA.resultado_bruto[0];
    const config = campo.logRowsConfig;
    expect(config).toBeDefined();
    expect(config?.colunas).toHaveLength(15);
    const comFormula = config?.colunas.filter((c) => c.formula_expr);
    expect(comFormula?.map((c) => c.name)).toEqual([
      "temp_mistura_media",
      "temp_mistura_status",
      "umidade_status",
    ]);
  });
});

describe("FE18 — calcularLinhasLog (config real)", () => {
  const config = FE18_TEMPERATURA_USINA.resultado_bruto[0].logRowsConfig!;

  it("calcula temp_mistura_media por linha, linhas independentes", () => {
    const linhas = [
      {
        registro: "001",
        hora: "08:00",
        temp_mistura_1: 155,
        temp_mistura_2: 157,
        temp_mistura_3: 156,
      },
      {
        registro: "002",
        hora: "09:15",
        temp_mistura_1: 160,
        temp_mistura_2: 160,
        temp_mistura_3: 160,
      },
    ];
    const resultado = calcularLinhasLog(config.colunas, {}, linhas);
    expect(resultado[0].temp_mistura_media).toBeCloseTo(156, 5);
    expect(resultado[1].temp_mistura_media).toBe(160);
  });

  it("colunas de input (registro, placa) preservadas inalteradas", () => {
    const linhas = [
      { registro: "001", placa_caminhao: "ABC1D23", temp_mistura_1: 155 },
    ];
    const resultado = calcularLinhasLog(config.colunas, {}, linhas);
    expect(resultado[0].registro).toBe("001");
    expect(resultado[0].placa_caminhao).toBe("ABC1D23");
  });

  it("leitura faltante propaga null na média (não quebra as outras linhas)", () => {
    const linhas = [
      { temp_mistura_1: 155, temp_mistura_2: 157 }, // falta temp_mistura_3
      { temp_mistura_1: 160, temp_mistura_2: 160, temp_mistura_3: 160 },
    ];
    const resultado = calcularLinhasLog(config.colunas, {}, linhas);
    expect(resultado[0].temp_mistura_media).toBeNull();
    expect(resultado[1].temp_mistura_media).toBe(160);
  });

  it("ficha sem nenhum registro ainda (array vazio) não quebra", () => {
    expect(calcularLinhasLog(config.colunas, {}, [])).toEqual([]);
  });
});

describe("FE18 — atributo temp_mistura_projeto_c e status (T-187, SPECS §Qualidade-Formulas-R3 §7)", () => {
  const config = FE18_TEMPERATURA_USINA.resultado_bruto[0].logRowsConfig!;
  // Os status leem `lim_*` (S3a.2): estes testes antigos rodam com o default de norma.
  const LIM_NORMA = { lim_temp_mistura_tol_c: 5, lim_umid_mistura_max_pct: 0.3 };
  const calc = (linha: Record<string, unknown>, projeto: number | null = 150) =>
    calcularLinhasLog(
      config.colunas,
      projeto === null ? {} : { temp_mistura_projeto_c: projeto },
      [linha],
      LIM_NORMA,
    )[0];

  it("atributo obrigatório, 100–200 °C, com tooltip normativo", () => {
    const a = FE18_TEMPERATURA_USINA.atributos.find(
      (x) => x.name === "temp_mistura_projeto_c",
    );
    expect(a?.required).toBe(true);
    expect(a?.min).toBe(100);
    expect(a?.max).toBe(200);
    expect(a?.tooltip).toContain("Anexo E");
  });

  it("média 152 com projeto 150 -> status 1; média 156 -> 0", () => {
    expect(
      calc({ temp_mistura_1: 152, temp_mistura_2: 152, temp_mistura_3: 152 })
        .temp_mistura_status,
    ).toBe(1);
    expect(
      calc({ temp_mistura_1: 156, temp_mistura_2: 156, temp_mistura_3: 156 })
        .temp_mistura_status,
    ).toBe(0);
  });

  // A1 (auditoria fase 0, 2026-11-23): DNIT 031/2024 §7.2.1 c) avalia o
  // caminhão a ±5 °C do projeto. Média dentro não basta: 148/160/172 tem
  // média 160 mas duas leituras fora.
  it("média no alvo mas uma leitura fora de ±5 °C -> status 0", () => {
    expect(
      calc(
        { temp_mistura_1: 143, temp_mistura_2: 150, temp_mistura_3: 157 },
        150,
      ).temp_mistura_status,
    ).toBe(0);
    expect(
      calc(
        { temp_mistura_1: 148, temp_mistura_2: 160, temp_mistura_3: 172 },
        160,
      ).temp_mistura_status,
    ).toBe(0);
  });

  it("três leituras todas dentro de ±5 °C (limite incluso) -> status 1", () => {
    expect(
      calc(
        { temp_mistura_1: 145, temp_mistura_2: 150, temp_mistura_3: 155 },
        150,
      ).temp_mistura_status,
    ).toBe(1);
  });

  it("falta uma das 3 leituras -> status null, nunca 1", () => {
    expect(
      calc({ temp_mistura_1: 150, temp_mistura_2: 150 }, 150)
        .temp_mistura_status,
    ).toBeNull();
  });

  it("sem temperatura de projeto o status sai null, nunca 1", () => {
    expect(
      calc(
        { temp_mistura_1: 150, temp_mistura_2: 150, temp_mistura_3: 150 },
        null,
      ).temp_mistura_status,
    ).toBeNull();
  });

  it("umidade 0,2 -> 1; 0,4 -> 0; vazia -> null", () => {
    expect(calc({ umidade_mistura_pct: 0.2 }).umidade_status).toBe(1);
    expect(calc({ umidade_mistura_pct: 0.4 }).umidade_status).toBe(0);
    expect(calc({}).umidade_status).toBeNull();
  });
});

describe("FE18 — lookup e schema", () => {
  it("FICHA_CATALOG e getSpec retornam a spec", () => {
    expect(FICHA_CATALOG.FE18).toBe(FE18_TEMPERATURA_USINA);
    expect(getSpec("FE18")).toBe(FE18_TEMPERATURA_USINA);
    expect(getSpec("fe18")).toBe(FE18_TEMPERATURA_USINA);
  });

  it("buildZodSchema aceita array de registros em 'registros'", () => {
    const schema = buildZodSchema(FE18_TEMPERATURA_USINA);
    const parsed = schema.safeParse({
      registros: [
        { registro: "001", hora: "08:00", temp_mistura_1: 155 },
      ],
    });
    expect(parsed.success).toBe(true);
  });

  it("buildZodSchema aceita ficha sem registros ainda (campo opcional)", () => {
    const schema = buildZodSchema(FE18_TEMPERATURA_USINA);
    expect(schema.safeParse({}).success).toBe(true);
  });
});

describe("FE18 — tooltip normativo nas colunas", () => {
  it("colunas com texto normativo têm tooltip não vazio", () => {
    const colunas = FE18_TEMPERATURA_USINA.resultado_bruto[0].logRowsConfig!.colunas;
    const esperadas = [
      "temp_ligante_tanque",
      "temp_ligante_bomba",
      "temp_agregado_saida_secador",
      "temp_mistura_1",
      "temp_mistura_2",
      "temp_mistura_3",
      "temp_mistura_media",
      "umidade_mistura_pct",
    ];
    for (const name of esperadas) {
      const col = colunas.find((c) => c.name === name);
      expect(col?.tooltip, name).toBeTruthy();
    }
  });
});

// T-227 S3a.2: os literais de aceitação viraram `lim_*` (DECISÃO-51).
describe("FE18 — limites configuráveis (lim_*)", () => {
  const config = FE18_TEMPERATURA_USINA.resultado_bruto[0].logRowsConfig!;
  const DEFAULT = { lim_temp_mistura_tol_c: 5, lim_umid_mistura_max_pct: 0.3 };
  const calc = (linha: Record<string, unknown>, lim: Record<string, number | null>) =>
    calcularLinhasLog(config.colunas, { temp_mistura_projeto_c: 150 }, [linha], lim)[0];
  const leituras = (t: number) => ({
    temp_mistura_1: t,
    temp_mistura_2: t,
    temp_mistura_3: t,
  });

  it("tolerância ±°C: 157 °C reprova com ±5 e aprova com ±8", () => {
    expect(calc(leituras(157), DEFAULT).temp_mistura_status).toBe(0);
    expect(
      calc(leituras(157), { ...DEFAULT, lim_temp_mistura_tol_c: 8 }).temp_mistura_status,
    ).toBe(1);
  });

  it("tolerância apertada: 153 °C aprova com ±5 e reprova com ±2", () => {
    expect(calc(leituras(153), DEFAULT).temp_mistura_status).toBe(1);
    expect(
      calc(leituras(153), { ...DEFAULT, lim_temp_mistura_tol_c: 2 }).temp_mistura_status,
    ).toBe(0);
  });

  it("umidade 0,4 % reprova no 0,3 e aprova com limite 0,5; 0,3 exato reprova (estrito)", () => {
    expect(calc({ umidade_mistura_pct: 0.4 }, DEFAULT).umidade_status).toBe(0);
    expect(
      calc({ umidade_mistura_pct: 0.4 }, { ...DEFAULT, lim_umid_mistura_max_pct: 0.5 })
        .umidade_status,
    ).toBe(1);
    expect(calc({ umidade_mistura_pct: 0.3 }, DEFAULT).umidade_status).toBe(0);
  });

  it("limite ausente (null) -> status null, nunca 1", () => {
    expect(
      calc(leituras(150), { ...DEFAULT, lim_temp_mistura_tol_c: null }).temp_mistura_status,
    ).toBeNull();
    expect(
      calc({ umidade_mistura_pct: 0.1 }, { lim_umid_mistura_max_pct: null }).umidade_status,
    ).toBeNull();
  });
});

describe("FE18 — DECISÃO-53 e: rótulos das colunas configuráveis não fixam o número", () => {
  it("coluna com formula_expr que lê lim_* não traz '±5 °C', '< 0,3 %' nem '> 10/15' em label/nota/tooltip", () => {
    const colunas = FE18_TEMPERATURA_USINA.resultado_bruto.flatMap((c) => c.logRowsConfig?.colunas ?? []);
    const configuraveis = colunas.filter((c) => /lim_/.test(c.formula_expr ?? ""));
    expect(configuraveis.length).toBeGreaterThan(0);
    for (const c of configuraveis) {
      const texto = [c.label, c.nota, c.tooltip].filter(Boolean).join(" | ");
      expect(texto, c.name).not.toMatch(/±\s?5 °C|< 0,3 %|> 10\/15/);
    }
  });
});

// T-227 S5.1 (DECISÃO-72): umidade com limite próprio para agregado basáltico.
describe("FE18 — tipo de agregado e umidade basáltica (S5.1)", () => {
  const config = FE18_TEMPERATURA_USINA.resultado_bruto[0].logRowsConfig!;
  const LIM = { lim_umid_mistura_max_pct: 0.3, lim_umid_mistura_max_pct_basaltico: 0.5 };
  const calc = (
    linha: Record<string, unknown>,
    attrs: Record<string, unknown>,
    lim: Record<string, number | null> = LIM,
  ) => calcularLinhasLog(config.colunas, attrs, [linha], lim)[0];

  it("atributo tipo_agregado: select opcional com a lista exportada", () => {
    const a = FE18_TEMPERATURA_USINA.atributos.find((x) => x.name === "tipo_agregado");
    expect(a?.tipo).toBe("select");
    expect(a?.required).toBeFalsy();
    expect(a?.options?.map((o) => o.value)).toEqual([...FE18_TIPOS_AGREGADO]);
    expect(FE18_TIPOS_AGREGADO).toEqual(["basaltico", "outro"]);
  });

  it("basáltico: política do cliente, asfalto 09 'máximo 0,5 %' → 0,5 exato aprova (<=); 0,51 reprova; o comum segue estrito", () => {
    expect(calc({ umidade_mistura_pct: 0.4 }, { tipo_agregado: "basaltico" }).umidade_status).toBe(1);
    expect(calc({ umidade_mistura_pct: 0.5 }, { tipo_agregado: "basaltico" }).umidade_status).toBe(1);
    expect(calc({ umidade_mistura_pct: 0.51 }, { tipo_agregado: "basaltico" }).umidade_status).toBe(0);
    expect(calc({ umidade_mistura_pct: 0.3 }, { tipo_agregado: "outro" }).umidade_status).toBe(0);
  });

  it("rótulos e tooltips: atributo montado da constante; umidade fala em limite configurado e basáltico", () => {
    const a = FE18_TEMPERATURA_USINA.atributos.find((x) => x.name === "tipo_agregado");
    expect(a?.options?.map((o) => o.label)).toEqual(["Basáltico", "Outro"]);
    const col = config.colunas.find((c) => c.name === "umidade_mistura_pct")!;
    expect(col.tooltip).toMatch(/limite configurado/);
    expect(col.tooltip).toMatch(/basáltico/i);
    expect(col.tooltip).not.toMatch(/< 0,3 %/);
    const st = config.colunas.find((c) => c.name === "umidade_status")!;
    for (const t of [st.nota ?? "", st.tooltip ?? ""]) {
      expect(t).toMatch(/abaixo d/);
      expect(t).toMatch(/até o limite/);
    }
  });

  it("outro agregado ou sem tipo: vale o limite comum (0,4 % reprova)", () => {
    expect(calc({ umidade_mistura_pct: 0.4 }, { tipo_agregado: "outro" }).umidade_status).toBe(0);
    expect(calc({ umidade_mistura_pct: 0.4 }, {}).umidade_status).toBe(0);
    expect(calc({ umidade_mistura_pct: 0.2 }, {}).umidade_status).toBe(1);
  });

  it("sem tipo e sem o limite basáltico no contexto: o comum continua valendo", () => {
    expect(
      calc({ umidade_mistura_pct: 0.2 }, {}, { lim_umid_mistura_max_pct: 0.3 }).umidade_status,
    ).toBe(1);
  });

  it("basáltico sem o limite basáltico -> null, nunca 1; sem umidade -> null", () => {
    expect(
      calc({ umidade_mistura_pct: 0.2 }, { tipo_agregado: "basaltico" }, { lim_umid_mistura_max_pct: 0.3 })
        .umidade_status,
    ).toBeNull();
    expect(calc({}, { tipo_agregado: "basaltico" }).umidade_status).toBeNull();
  });
});

describe("FE18 — validar exige ao menos 1 registro (rascunho continua livre)", () => {
  const spec = FICHA_CATALOG.FE18;
  const faltando = (bruto: Record<string, unknown>) =>
    camposObrigatoriosVazios(spec, bruto).map((c) => c.name);

  it("sem registro (ausente, lista vazia ou só linha em branco) não valida", () => {
    expect(faltando({})).toEqual(["registros"]);
    expect(faltando({ registros: [] })).toEqual(["registros"]);
    expect(faltando({ registros: [{}, { hora: "", temp_mistura_1: null }] })).toEqual(["registros"]);
  });

  it("com 1 registro preenchido valida", () => {
    expect(faltando({ registros: [{ temp_mistura_1: 160 }] })).toEqual([]);
    expect(faltando({ registros: [{}, { temp_ligante_tanque: 0 }] })).toEqual([]);
  });

  it("o rascunho continua salvando sem registro (esquema parcial aceita)", () => {
    expect(buildZodSchema(spec).partial().safeParse({}).success).toBe(true);
    expect(buildZodSchema(spec).partial().safeParse({ registros: [] }).success).toBe(true);
  });

  it("as demais fichas só de registros têm o mesmo furo fechado", () => {
    for (const fe of ["FE04", "FE06", "FE21", "FE24", "FE36", "FE38"]) {
      const s = FICHA_CATALOG[fe];
      expect(camposObrigatoriosVazios(s, {}).length, fe).toBe(1);
    }
  });
});
