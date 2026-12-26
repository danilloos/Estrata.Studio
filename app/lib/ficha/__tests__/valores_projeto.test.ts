import { describe, it, expect, vi, beforeEach } from "vitest";

vi.mock("server-only", () => ({}));
const warn = vi.fn();
vi.mock("@/lib/logger", () => ({ logger: { warn: (...a: unknown[]) => warn(...a), error: vi.fn(), info: vi.fn() } }));
vi.mock("@/lib/auth", () => ({ ehSoLaboratorio: async () => false }));
const erros: Record<string, unknown> = {};
const listas: Record<string, unknown[]> = {};

const tabelas: Record<string, Record<string, unknown> | null> = {};
const consultas: { tabela: string; eq: Record<string, unknown>; is: Record<string, unknown> }[] = [];
vi.mock("@/lib/supabase-server", () => ({
  createServerClient: async () => ({
    from: (tabela: string) => {
      const q = { tabela, eq: {} as Record<string, unknown>, is: {} as Record<string, unknown> };
      consultas.push(q);
      const b: Record<string, unknown> = {
        select: () => b,
        eq: (c: string, v: unknown) => ((q.eq[c] = v), b),
        is: (c: string, v: unknown) => ((q.is[c] = v), b),
        order: () => b,
        maybeSingle: () => Promise.resolve({ data: tabelas[tabela] ?? null, error: erros[tabela] ?? null }),
        then: (res: (v: unknown) => unknown) =>
          Promise.resolve({ data: listas[tabela] ?? null, error: erros[tabela] ?? null }).then(res),
      };
      return b;
    },
  }),
}));

import {
  valoresDoTraco,
  valoresDeProjeto,
  valoresDeProjetoDaFicha,
  ATRIBUTOS_DE_PROJETO,
  temperaturaAlvoDoTraco,
  resolverFe02Ref,
  listarFe02Validadas,
  FE02_SEM_CODIGO,
  brutoDoTraco,
  brutoDeProjeto,
  brutoDeProjetoDaFicha,
  CURVA_DE_PROJETO,
} from "../valores_projeto";

const valoresDaFe02Ref = async (...a: Parameters<typeof resolverFe02Ref>) =>
  (await resolverFe02Ref(...a)).valores;

describe("valoresDoTraco (puro)", () => {
  it("FE18 e FE21 mapeiam a temperatura do traço para o atributo da ficha", () => {
    expect(valoresDoTraco("FE18", { temperatura_alvo: 160 })).toEqual({ temp_mistura_projeto_c: 160 });
    expect(valoresDoTraco("FE21", { temperatura_alvo: "155.50" })).toEqual({ temp_projeto_c: 155.5 });
  });
  it("traço sem temperatura, ficha sem mapa ou sem traço → nada a travar", () => {
    expect(valoresDoTraco("FE18", { temperatura_alvo: null })).toEqual({});
    expect(valoresDoTraco("FE18", null)).toEqual({});
    expect(valoresDoTraco("FE20", { temperatura_alvo: 160 })).toEqual({});
  });
  it("mapa só aponta para colunas do traço que existem", () => {
    const colunas = new Set(Object.values(ATRIBUTOS_DE_PROJETO).flatMap((m) => Object.values(m)));
    expect([...colunas]).toEqual(["temperatura_alvo"]);
  });
});

describe("valoresDeProjeto (lê o traço pela conexão do usuário)", () => {
  beforeEach(() => {
    for (const k of Object.keys(tabelas)) delete tabelas[k];
    for (const k of Object.keys(erros)) delete erros[k];
    warn.mockClear();
    consultas.length = 0;
  });
  it("sem traço ligado não consulta o banco", async () => {
    expect(await valoresDeProjeto("FE18", null)).toEqual({});
    expect(consultas).toHaveLength(0);
  });
  it("com traço devolve o atributo da ficha", async () => {
    tabelas.projeto_dosagem = { temperatura_alvo: 162 };
    expect(await valoresDeProjeto("FE18", "d1")).toEqual({ temp_mistura_projeto_c: 162 });
    expect(consultas[0]).toMatchObject({ tabela: "projeto_dosagem", eq: { id: "d1" } });
  });
  it("valoresDeProjetoDaFicha lê o traço ligado à ficha", async () => {
    tabelas.ficha_en_saio = { projeto_dosagem_id: "d2" };
    tabelas.projeto_dosagem = { temperatura_alvo: 150 };
    expect(await valoresDeProjetoDaFicha("f1", "FE21")).toEqual({ temp_projeto_c: 150 });
  });
  it("ficha sem traço → {}", async () => {
    tabelas.ficha_en_saio = { projeto_dosagem_id: null };
    expect(await valoresDeProjetoDaFicha("f1", "FE21")).toEqual({});
  });
});

describe("DECISÃO-53 d: erro de leitura do traço é logado", () => {
  beforeEach(() => {
    for (const k of Object.keys(tabelas)) delete tabelas[k];
    for (const k of Object.keys(erros)) delete erros[k];
    warn.mockClear();
  });
  it("valoresDeProjeto loga o erro e devolve {}", async () => {
    erros.projeto_dosagem = { message: "boom", code: "XX000" };
    expect(await valoresDeProjeto("FE18", "d1")).toEqual({});
    expect(warn).toHaveBeenCalledTimes(1);
  });
  it("valoresDeProjetoDaFicha loga o erro de leitura da ficha", async () => {
    erros.ficha_en_saio = { message: "boom", code: "XX000" };
    expect(await valoresDeProjetoDaFicha("f1", "FE21")).toEqual({});
    expect(warn).toHaveBeenCalledTimes(1);
  });
  it("temperaturaAlvoDoTraco loga o erro e devolve null", async () => {
    erros.projeto_dosagem = { message: "boom", code: "XX000" };
    expect(await temperaturaAlvoDoTraco("d1")).toBeNull();
    expect(warn).toHaveBeenCalledTimes(1);
  });
  it("sem erro não loga", async () => {
    tabelas.projeto_dosagem = { temperatura_alvo: 160 };
    await valoresDeProjeto("FE18", "d1");
    expect(warn).not.toHaveBeenCalled();
  });
});

describe("S3b.3: FE04 hidrata a referência da FE02 validada da mesma obra (DECISÃO-57)", () => {
  const fe02 = (o: Record<string, unknown> = {}) => ({
    id: "r1",
    fe_code: "FE02",
    status: "validado",
    obra_id: "o1",
    codigo_exibicao: "FE02-0007",
    resultado_calc: { comp_densidade_seca_max: 1.95, comp_umidade_otima: 11.2 },
    ...o,
  });
  beforeEach(() => {
    for (const k of Object.keys(tabelas)) delete tabelas[k];
    for (const k of Object.keys(erros)) delete erros[k];
    for (const k of Object.keys(listas)) delete listas[k];
    warn.mockClear();
    consultas.length = 0;
  });
  it("devolve dens_seca_max_ref e umidade_otima_ref dos outputs da FE02", async () => {
    tabelas.ficha_en_saio = fe02();
    expect(await valoresDaFe02Ref("FE04", "r1", "o1")).toEqual({ dens_seca_max_ref: 1.95, umidade_otima_ref: 11.2 });
  });
  it("sem fe02_ref_id ou FE diferente de FE04 não consulta", async () => {
    expect(await valoresDaFe02Ref("FE04", null, "o1")).toEqual({});
    expect(await valoresDaFe02Ref("FE20", "r1", "o1")).toEqual({});
    expect(consultas).toHaveLength(0);
  });
  it("FE02 de outra obra, não validada ou de outra FE é recusada com aviso", async () => {
    for (const o of [{ obra_id: "o2" }, { status: "em_ensaio" }, { fe_code: "FE20" }]) {
      warn.mockClear();
      tabelas.ficha_en_saio = fe02(o);
      expect(await valoresDaFe02Ref("FE04", "r1", "o1")).toEqual({});
      expect(warn).toHaveBeenCalledTimes(1);
    }
  });
  it("FE02 sem um dos dois outputs é inválida (não trava só metade) — S3b.4b", async () => {
    for (const calc of [{ comp_densidade_seca_max: 1.9 }, { comp_umidade_otima: 11 }, {}]) {
      tabelas.ficha_en_saio = fe02({ resultado_calc: calc });
      expect(await resolverFe02Ref("FE04", "r1", "o1")).toEqual({ valores: {}, invalida: true });
      expect(await valoresDaFe02Ref("FE04", "r1", "o1")).toEqual({});
    }
  });
  it("erro de leitura é logado", async () => {
    erros.ficha_en_saio = { message: "boom", code: "XX000" };
    expect(await valoresDaFe02Ref("FE04", "r1", "o1")).toEqual({});
    expect(warn).toHaveBeenCalledTimes(1);
  });
  it("a leitura da FE02 de referência ignora FE02 excluída", async () => {
    tabelas.ficha_en_saio = fe02();
    await valoresDaFe02Ref("FE04", "r1", "o1");
    expect(consultas[0].is).toMatchObject({ excluido_em: null });
  });
  it("resolverFe02Ref: FE02 que não vale mais (excluída/inexistente, não validada, outra obra) vem como invalida", async () => {
    for (const o of [null, fe02({ obra_id: "o2" }), fe02({ status: "em_ensaio" }), fe02({ fe_code: "FE20" })]) {
      tabelas.ficha_en_saio = o;
      expect(await resolverFe02Ref("FE04", "r1", "o1")).toEqual({ valores: {}, invalida: true });
    }
  });
  it("resolverFe02Ref: sem codigo_exibicao devolve o rótulo neutro (nunca o UUID)", async () => {
    tabelas.ficha_en_saio = fe02({ codigo_exibicao: null });
    const r = await resolverFe02Ref("FE04", "r1", "o1");
    expect(r.invalida).toBe(false);
    expect(r.codigo).toBe(FE02_SEM_CODIGO);
  });
  it("resolverFe02Ref: FE02 válida, sem referência, outra FE e erro de leitura não são invalida", async () => {
    tabelas.ficha_en_saio = fe02();
    expect(await resolverFe02Ref("FE04", "r1", "o1")).toEqual({
      valores: { dens_seca_max_ref: 1.95, umidade_otima_ref: 11.2 },
      invalida: false,
      codigo: "FE02-0007",
    });
    expect(await resolverFe02Ref("FE04", null, "o1")).toEqual({ valores: {}, invalida: false });
    expect(await resolverFe02Ref("FE20", "r1", "o1")).toEqual({ valores: {}, invalida: false });
    erros.ficha_en_saio = { message: "boom", code: "XX000" };
    expect(await resolverFe02Ref("FE04", "r1", "o1")).toEqual({ valores: {}, invalida: false });
  });
  it("seletor lista só FE02 validadas da obra, com código e valores", async () => {
    listas.ficha_en_saio = [
      fe02(),
      fe02({ id: "r2", codigo_exibicao: null, resultado_calc: {} }),
      fe02({ id: "r3", resultado_calc: { comp_densidade_seca_max: 1.9 } }),
    ];
    const ops = await listarFe02Validadas("o1");
    expect(consultas[0].eq).toMatchObject({ obra_id: "o1", fe_code: "FE02", status: "validado" });
    // S3b.4b: FE02 sem os dois outputs não aparece no seletor.
    expect(ops).toEqual([{ id: "r1", codigo: "FE02-0007", densSecaMax: 1.95, umidadeOtima: 11.2 }]);
  });
  it("erro ao listar é logado e devolve []", async () => {
    erros.ficha_en_saio = { message: "boom" };
    expect(await listarFe02Validadas("o1")).toEqual([]);
    expect(warn).toHaveBeenCalledTimes(1);
  });
});


// --- T-245: curva de projeto do traço → resultado_bruto da ficha ------------------

const LINHAS_12 = [
  ["1", 100], ["3_4", 98], ["1_2", 90], ["3_8", 80], ["1_4", 70], ["4", 60],
  ["8", 45], ["16", 33], ["30", 25], ["50", 17], ["100", 11], ["200", 6],
].map(([peneira, passante_pct]) => ({ peneira: String(peneira), passante_pct: String(passante_pct) }));

describe("T-245 — brutoDoTraco (puro)", () => {
  it("FE20 recebe gr_projeto com a retida acumulada (100 − passante) quando a curva está completa", () => {
    const b = brutoDoTraco("FE20", LINHAS_12) as { gr_projeto: { retida_acumulada: Record<string, number> } };
    expect(b.gr_projeto.retida_acumulada["4"]).toBe(40);
    expect(b.gr_projeto.retida_acumulada["200"]).toBe(94);
  });
  it("curva parcial, vazia ou FE sem mapa → nada a travar", () => {
    expect(brutoDoTraco("FE20", LINHAS_12.slice(0, 5))).toEqual({});
    expect(brutoDoTraco("FE20", [])).toEqual({});
    expect(brutoDoTraco("FE18", LINHAS_12)).toEqual({});
  });
  it("o mapa só aponta para campo table_9peneiras que existe no catálogo", () => {
    expect(CURVA_DE_PROJETO).toEqual({ FE20: "gr_projeto" });
  });
});

describe("T-245 — brutoDeProjeto (lê a curva pela conexão do usuário)", () => {
  beforeEach(() => { consultas.length = 0; for (const k of Object.keys(listas)) delete listas[k]; for (const k of Object.keys(erros)) delete erros[k]; warn.mockReset(); });

  it("FE20 com traço e curva completa", async () => {
    listas.projeto_dosagem_curva = LINHAS_12;
    const b = (await brutoDeProjeto("FE20", "d1")) as { gr_projeto?: unknown };
    expect(b.gr_projeto).toBeDefined();
    expect(consultas[0]).toMatchObject({ tabela: "projeto_dosagem_curva", eq: { dosagem_id: "d1" } });
  });
  it("sem traço ou FE sem mapa: não consulta", async () => {
    expect(await brutoDeProjeto("FE20", null)).toEqual({});
    expect(await brutoDeProjeto("FE18", "d1")).toEqual({});
    expect(consultas).toHaveLength(0);
  });
  it("erro de leitura não vira curva vazia em silêncio (loga)", async () => {
    erros.projeto_dosagem_curva = { message: "boom" };
    expect(await brutoDeProjeto("FE20", "d1")).toEqual({});
    expect(warn).toHaveBeenCalled();
  });
  it("da ficha: lê o traço da ficha e depois a curva", async () => {
    tabelas.ficha_en_saio = { projeto_dosagem_id: "d9" };
    listas.projeto_dosagem_curva = LINHAS_12;
    const b = await brutoDeProjetoDaFicha("f1", "FE20");
    expect(Object.keys(b)).toEqual(["gr_projeto"]);
    expect(consultas.at(-1)).toMatchObject({ tabela: "projeto_dosagem_curva", eq: { dosagem_id: "d9" } });
  });
});
