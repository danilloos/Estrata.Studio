import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";

const h = vi.hoisted(() => ({
  tabelas: {} as Record<string, Record<string, unknown>[]>,
  /** Erro devolvido pela tabela (todas as consultas a ela falham). */
  erros: {} as Record<string, unknown>,
  /** Erro só nas requisições da tabela cujo `range` começa em ou depois deste índice. */
  errosDesde: {} as Record<string, number>,
  /** Teto de linhas por requisição imposto pelo "servidor" (menor que o pedido no `range`). */
  teto: {} as Record<string, number>,
  /** Tabelas que ignoram o `range` e devolvem sempre uma linha (nunca uma página vazia). */
  semFim: {} as Record<string, boolean>,
  chamadas: [] as { tabela: string; op: string; args: unknown[]; cadeia: number }[],
  cadeias: 0,
}));

vi.mock("server-only", () => ({}));
vi.mock("@/lib/logger", () => ({ logger: { warn: vi.fn(), error: vi.fn(), info: vi.fn() } }));
vi.mock("@/lib/auth", () => ({ requireUser: async () => ({ id: "u1" }), autorizar: vi.fn(), podeAdministrar: vi.fn() }));
vi.mock("@/lib/supabase-admin", () => ({ createAdminClient: vi.fn(), adminSql: vi.fn() }));

function cadeia(tabela: string) {
  const n = ++h.cadeias;
  const c: Record<string, unknown> = {};
  let faixa: [number, number] | null = null;
  let inIds: { col: string; vals: unknown[] } | null = null;
  for (const op of ["select", "eq", "in", "not", "gte", "lte", "order", "is", "limit", "range"]) {
    c[op] = (...args: unknown[]) => {
      h.chamadas.push({ tabela, op, args, cadeia: n });
      if (op === "range") faixa = [args[0] as number, args[1] as number];
      if (op === "in") inIds = { col: args[0] as string, vals: args[1] as unknown[] };
      return c;
    };
  }
  c.then = (ok: (v: unknown) => unknown) => {
    if (h.erros[tabela]) return Promise.resolve({ data: null, error: h.erros[tabela] }).then(ok);
    if (faixa && h.errosDesde[tabela] !== undefined && faixa[0] >= h.errosDesde[tabela])
      return Promise.resolve({ data: null, error: { message: "boom" } }).then(ok);
    let linhas = h.tabelas[tabela] ?? [];
    if (inIds && inIds.col === "id") linhas = linhas.filter((r) => inIds!.vals.includes(r.id));
    if (faixa) linhas = linhas.slice(faixa[0], Math.min(faixa[1] + 1, faixa[0] + (h.teto[tabela] ?? Infinity)));
    if (faixa && h.semFim[tabela]) linhas = (h.tabelas[tabela] ?? []).slice(0, 1);
    return Promise.resolve({ data: linhas, error: null }).then(ok);
  };
  return c;
}

/** Cadeias de leitura de `sondagem` (cada uma = uma requisição). */
const leiturasSondagem = () =>
  Array.from(new Set(h.chamadas.filter((c) => c.tabela === "sondagem").map((c) => c.cadeia))).map((n) =>
    h.chamadas.filter((c) => c.cadeia === n)
  );

vi.mock("@/lib/supabase-server", () => ({
  createServerClient: async () => ({ from: (t: string) => cadeia(t) }),
}));

import { carregarFurosPerfil, LIMITE_FUROS_PERFIL } from "../perfil_queries";

const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;

function sondagem(n: number, over: Record<string, unknown> = {}) {
  return {
    id: id(n),
    projeto_id: "p1",
    codigo: `SP-${String(n).padStart(2, "0")}`,
    tipo: "spt",
    status: "rascunho",
    executora: null,
    data_fim: null,
    rodovia: "BR-116/BA",
    km: 50 + n / 10,
    lado: "LD",
    prof_final_m: 10,
    cota_boca_m: 250,
    cota_origem: "levantamento_rn",
    distancia_eixo_m: 10,
    coord_origem: "utm",
    ...over,
  };
}

const TRECHO = { rodovia: "BR-116/BA", kmDe: 50, kmAte: 60, corredorM: 50 };

beforeEach(() => {
  h.tabelas = {
    sondagem_unidade: [
      { id: "u-at", codigo: "aterro", nome: "Aterro", ordem: 4, grupo: "aterro", cor_hex: "#b45309", hachura: "cruzado" },
    ],
  };
  h.chamadas = [];
  h.erros = {};
  h.errosDesde = {};
  h.teto = {};
  h.semFim = {};
  h.cadeias = 0;
});

afterEach(() => {
  // Isolamento por concessão (5d): toda leitura de sondagem leva o filtro do projeto.
  for (const leitura of leiturasSondagem()) {
    expect(leitura).toContainEqual(expect.objectContaining({ op: "eq", args: ["projeto_id", "p1"] }));
  }
});

describe("carregarFurosPerfil — trecho", () => {
  it("corredor de 50 m deixa de fora o furo a 80 m do eixo (e o de -80 m)", async () => {
    h.tabelas.sondagem = [
      sondagem(1, { distancia_eixo_m: 30 }),
      sondagem(2, { distancia_eixo_m: 80 }),
      sondagem(3, { distancia_eixo_m: "-80" }),
    ];
    const r = await carregarFurosPerfil("p1", TRECHO);
    expect(r.furos.map((f) => f.codigo)).toEqual(["SP-01"]);
    // filtros do trecho foram pedidos ao banco
    expect(h.chamadas).toContainEqual(expect.objectContaining({ tabela: "sondagem", op: "eq", args: ["rodovia", "BR-116/BA"] }));
    expect(h.chamadas).toContainEqual(expect.objectContaining({ tabela: "sondagem", op: "gte", args: ["km", 50] }));
    expect(h.chamadas).toContainEqual(expect.objectContaining({ tabela: "sondagem", op: "lte", args: ["km", 60] }));
  });

  it("distância nula conta como 0 só quando o furo foi posicionado pelo km", async () => {
    h.tabelas.sondagem = [
      sondagem(1, { distancia_eixo_m: null, coord_origem: "malha" }),
      sondagem(2, { distancia_eixo_m: null, coord_origem: "utm" }),
    ];
    const r = await carregarFurosPerfil("p1", TRECHO);
    expect(r.furos.map((f) => f.codigo)).toEqual(["SP-01"]);
  });

  it("furo sem km nunca entra, mesmo que o banco o devolva", async () => {
    h.tabelas.sondagem = [sondagem(1), sondagem(2, { km: null })];
    const r = await carregarFurosPerfil("p1", TRECHO);
    expect(r.furos.map((f) => f.codigo)).toEqual(["SP-01"]);
  });

  it("acima do limite corta pelos primeiros km e avisa", async () => {
    h.tabelas.sondagem = Array.from({ length: LIMITE_FUROS_PERFIL + 3 }, (_, i) =>
      sondagem(i + 1, { km: 50 + (i + 1) / 1000 })
    );
    const r = await carregarFurosPerfil("p1", TRECHO);
    expect(r.furos).toHaveLength(LIMITE_FUROS_PERFIL);
    expect(r.avisos.join(" ")).toMatch(new RegExp(`${LIMITE_FUROS_PERFIL + 3} furos`));
  });
});

describe("carregarFurosPerfil — camadas, NA e cota", () => {
  beforeEach(() => {
    h.tabelas.sondagem = [
      sondagem(1, { cota_origem: "mdt", cota_boca_m: "251.5" }),
      sondagem(2, { cota_boca_m: null, cota_origem: null }),
    ];
    h.tabelas.sondagem_camada = [
      { id: "c1", sondagem_id: id(1), prof_de_m: "0", prof_ate_m: "2.5", descricao: "Aterro", unidade_id: "u-at", lente: false },
      { id: "c2", sondagem_id: id(1), prof_de_m: 2.5, prof_ate_m: 10, descricao: "Argila", unidade_id: null, lente: true },
    ];
    h.tabelas.sondagem_na = [
      { id: "n1", sondagem_id: id(1), tipo: "inicial", nao_encontrado: false, prof_na_m: 3.2 },
      { id: "n2", sondagem_id: id(1), tipo: "24h", nao_encontrado: false, prof_na_m: "2.8" },
      { id: "n3", sondagem_id: id(2), tipo: "inicial", nao_encontrado: false, prof_na_m: 4 },
      { id: "n4", sondagem_id: id(2), tipo: "24h", nao_encontrado: true, prof_na_m: null },
    ];
  });

  it("NA de 24 h prevalece sobre o inicial; 24 h 'não encontrado' vira null", async () => {
    const r = await carregarFurosPerfil("p1", TRECHO);
    const [f1, f2] = r.furos;
    expect(f1.naProf).toBe(2.8);
    expect(f2.naProf).toBeNull();
  });

  it("só o inicial: vale o inicial", async () => {
    h.tabelas.sondagem_na = [{ id: "n1", sondagem_id: id(1), tipo: "inicial", nao_encontrado: false, prof_na_m: 3.2 }];
    const r = await carregarFurosPerfil("p1", TRECHO);
    expect(r.furos[0].naProf).toBe(3.2);
  });

  it("camada leva a ordem da unidade; sem unidade → unidadeId e ordem null; numéricos normalizados", async () => {
    const r = await carregarFurosPerfil("p1", TRECHO);
    expect(r.furos[0].camadas).toEqual([
      { id: "c1", unidadeId: "u-at", ordem: 4, profDe: 0, profAte: 2.5, lente: false },
      { id: "c2", unidadeId: null, ordem: null, profDe: 2.5, profAte: 10, lente: true },
    ]);
    expect(r.furos[1].camadas).toEqual([]);
  });

  it("cota estimada = origem MDT/topografia de projeto; sem cota → null", async () => {
    const r = await carregarFurosPerfil("p1", TRECHO);
    expect(r.furos[0]).toMatchObject({ cotaBoca: 251.5, cotaEstimada: true, profFinal: 10 });
    expect(r.furos[1]).toMatchObject({ cotaBoca: null, cotaEstimada: false });
  });

  it("devolve o detalhe de cada furo para o mini perfil do tooltip, sem consulta extra por furo", async () => {
    const r = await carregarFurosPerfil("p1", TRECHO);
    expect(r.detalhes[id(1)].camadas.map((c) => c.descricao)).toEqual(["Aterro", "Argila"]);
    expect(r.detalhes[id(1)].camadas[0].prof_ate_m).toBe(2.5);
    expect(r.detalhes[id(1)].na).toHaveLength(2);
    const selects = h.chamadas.filter((c) => c.op === "select").map((c) => c.tabela);
    expect(selects.filter((t) => t === "sondagem_camada")).toHaveLength(2); // 1 página de dados + a vazia que encerra; nunca por furo
    expect(r.unidades.map((u) => u.id)).toEqual(["u-at"]);
  });
});

describe("carregarFurosPerfil — por ids", () => {
  it("ids de rodovias diferentes: fica a rodovia mais frequente e avisa quem saiu; sem km também sai", async () => {
    h.tabelas.sondagem = [
      sondagem(1),
      sondagem(2),
      sondagem(3, { rodovia: "BR-242/BA", codigo: "SP-X" }),
      sondagem(4, { km: null, rodovia: null, codigo: "SP-SEMKM" }),
    ];
    const r = await carregarFurosPerfil("p1", { ids: [id(1), id(2), id(3), id(4)] });
    expect(r.rodovia).toBe("BR-116/BA");
    expect(r.furos.map((f) => f.codigo)).toEqual(["SP-01", "SP-02"]);
    const avisos = r.avisos.join(" ");
    expect(avisos).toMatch(/SP-X/);
    expect(avisos).toMatch(/BR-242\/BA/);
    expect(avisos).toMatch(/SP-SEMKM/);
    expect(h.chamadas).toContainEqual(expect.objectContaining({ tabela: "sondagem", op: "in", args: ["id", [id(1), id(2), id(3), id(4)]] }));
  });

  it("corredor não se aplica à seleção explícita", async () => {
    h.tabelas.sondagem = [sondagem(1, { distancia_eixo_m: 300 }), sondagem(2)];
    const r = await carregarFurosPerfil("p1", { ids: [id(1), id(2)] });
    expect(r.furos).toHaveLength(2);
  });

  it("lista vazia não consulta o banco", async () => {
    const r = await carregarFurosPerfil("p1", { ids: [] });
    expect(r.furos).toEqual([]);
    expect(h.chamadas.filter((c) => c.tabela === "sondagem")).toEqual([]);
  });
});

describe("carregarFurosPerfil — furo descartado sem distância (R18)", () => {
  it("distância nula com origem que não é a malha: sai do perfil com aviso nomeando o furo", async () => {
    h.tabelas.sondagem = [
      sondagem(1, { distancia_eixo_m: null, coord_origem: "malha" }),
      sondagem(2, { distancia_eixo_m: null, coord_origem: "utm" }),
      sondagem(3, { distancia_eixo_m: 90 }),
    ];
    const r = await carregarFurosPerfil("p1", TRECHO);
    expect(r.furos.map((f) => f.codigo)).toEqual(["SP-01"]);
    const aviso = r.avisos.find((a) => /SP-02/.test(a));
    expect(aviso).toMatch(/distância ao eixo/i);
    // fora do corredor por distância medida não é aviso (é o filtro pedido)
    expect(r.avisos.join(" ")).not.toMatch(/SP-03/);
  });
});

describe("carregarFurosPerfil — erros de leitura nunca somem", () => {
  it("falha ao ler os furos: marca erro de leitura (não é 'nenhum furo') e diz o que faltou", async () => {
    h.erros.sondagem = { message: "boom" };
    const r = await carregarFurosPerfil("p1", TRECHO);
    expect(r.falhaFuros).toBe(true);
    expect(r.furos).toEqual([]);
    expect(r.erros.join(" ")).toMatch(/Não foi possível carregar os furos/);
  });

  it("falha ao ler as camadas: perfil sai com os furos e um erro nomeando o que não carregou", async () => {
    h.tabelas.sondagem = [sondagem(1), sondagem(2)];
    h.erros.sondagem_camada = { message: "boom" };
    const r = await carregarFurosPerfil("p1", TRECHO);
    expect(r.falhaFuros).toBe(false);
    expect(r.furos).toHaveLength(2);
    expect(r.erros).toContain("Não foi possível carregar as camadas de 2 furos: o perfil está incompleto.");
  });

  it("falha nas leituras de NA, SPT e manobras também vira erro", async () => {
    h.tabelas.sondagem = [sondagem(1)];
    h.erros.sondagem_na = { message: "x" };
    h.erros.sondagem_spt = { message: "x" };
    h.erros.sondagem_manobra = { message: "x" };
    const r = await carregarFurosPerfil("p1", TRECHO);
    const erros = r.erros.join(" ");
    expect(erros).toMatch(/nível d'água de 1 furo:/);
    expect(erros).toMatch(/SPT de 1 furo:/);
    expect(erros).toMatch(/manobras de 1 furo:/);
  });

  it("sem erro de leitura a lista de erros fica vazia", async () => {
    h.tabelas.sondagem = [sondagem(1)];
    const r = await carregarFurosPerfil("p1", TRECHO);
    expect(r.erros).toEqual([]);
    expect(r.falhaFuros).toBe(false);
  });
});

describe("carregarFurosPerfil — catálogo de unidades e filhas paginadas", () => {
  it("falha ao ler o catálogo de unidades vira erro e os furos continuam saindo", async () => {
    h.tabelas.sondagem = [sondagem(1)];
    h.erros.sondagem_unidade = { message: "boom" };
    const r = await carregarFurosPerfil("p1", TRECHO);
    expect(r.erros).toContain(
      "Não foi possível carregar o catálogo de unidades geotécnicas: as camadas aparecem sem classificação."
    );
    expect(r.furos).toHaveLength(1);
    expect(r.unidades).toEqual([]);
    expect(h.chamadas).toContainEqual(expect.objectContaining({ tabela: "sondagem_unidade", op: "eq", args: ["projeto_id", "p1"] }));
  });

  it("filha com linhas além de uma página: lê todas as páginas (500 por vez) em ordem estável", async () => {
    h.tabelas.sondagem = [sondagem(1)];
    h.tabelas.sondagem_spt = Array.from({ length: 1100 }, (_, i) => ({ id: `s${i}`, sondagem_id: id(1), prof_m: i, golpes_1: 1 }));
    const r = await carregarFurosPerfil("p1", TRECHO);
    expect(r.detalhes[id(1)].spt).toHaveLength(1100);
    expect(r.erros).toEqual([]);
    const faixas = h.chamadas.filter((c) => c.tabela === "sondagem_spt" && c.op === "range").map((c) => c.args);
    expect(faixas).toEqual([[0, 499], [500, 999], [1000, 1499], [1100, 1599]]); // a última, vazia, encerra
    const ordens = h.chamadas.filter((c) => c.tabela === "sondagem_spt" && c.op === "order").map((c) => c.args[0]);
    expect(ordens).toEqual(Array(4).fill(["sondagem_id", "prof_m", "id"]).flat()); // 3 páginas + a vazia
  });

  it("erro na 2ª página: erro nomeado e nenhum dado parcial da tabela", async () => {
    h.tabelas.sondagem = [sondagem(1)];
    h.tabelas.sondagem_spt = Array.from({ length: 1100 }, (_, i) => ({ id: `s${i}`, sondagem_id: id(1), prof_m: i, golpes_1: 1 }));
    h.errosDesde.sondagem_spt = 500;
    const r = await carregarFurosPerfil("p1", TRECHO);
    expect(r.erros).toContain("Não foi possível carregar os ensaios SPT de 1 furo: o perfil está incompleto.");
    expect(r.detalhes[id(1)].spt).toEqual([]);
  });
});

describe("carregarFurosPerfil — paginação até a página vazia", () => {
  const spt = (n: number) => Array.from({ length: n }, (_, i) => ({ id: `s${i}`, sondagem_id: id(1), prof_m: i, golpes_1: 1 }));

  it("servidor que devolve no máximo 200 linhas por requisição: filha ainda vem inteira", async () => {
    h.tabelas.sondagem = [sondagem(1)];
    h.tabelas.sondagem_spt = spt(1100);
    h.teto.sondagem_spt = 200;
    const r = await carregarFurosPerfil("p1", TRECHO);
    expect(r.detalhes[id(1)].spt).toHaveLength(1100);
    expect(r.erros).toEqual([]);
  });

  it("servidor com teto de 40: os furos do trecho também vêm inteiros", async () => {
    h.tabelas.sondagem = Array.from({ length: 150 }, (_, i) => sondagem(i + 1, { km: 50 + (i + 1) / 100 }));
    h.teto.sondagem = 40;
    const r = await carregarFurosPerfil("p1", TRECHO);
    expect(r.erros).toEqual([]);
    expect(r.falhaFuros).toBe(false);
    expect(r.furos).toHaveLength(150); // abaixo de LIMITE_FUROS_PERFIL (200)
  });

  it("filha que nunca devolve página vazia: bate no teto de páginas e vira erro, não resultado completo", async () => {
    h.tabelas.sondagem = [sondagem(1)];
    h.tabelas.sondagem_spt = spt(1);
    h.semFim.sondagem_spt = true;
    const r = await carregarFurosPerfil("p1", TRECHO);
    expect(r.erros).toContain("Não foi possível carregar os ensaios SPT de 1 furo: o perfil está incompleto.");
    expect(r.detalhes[id(1)].spt).toEqual([]);
  });

  it("furos do trecho sem página vazia: estado de falha, não lista completa", async () => {
    h.tabelas.sondagem = [sondagem(1)];
    h.semFim.sondagem = true;
    const r = await carregarFurosPerfil("p1", TRECHO);
    expect(r.falhaFuros).toBe(true);
    expect(r.furos).toEqual([]);
  });
});

describe("carregarFurosPerfil — volume", () => {
  it("ids: lidos em lotes de 100 e limitados a 200 com aviso", async () => {
    const todos = Array.from({ length: 250 }, (_, i) => sondagem(i + 1, { km: 50 + (i + 1) / 1000 }));
    h.tabelas.sondagem = todos;
    const r = await carregarFurosPerfil("p1", { ids: todos.map((s) => s.id) });
    const ins = h.chamadas.filter((c) => c.tabela === "sondagem" && c.op === "in");
    expect(ins.length).toBe(2);
    ins.forEach((c) => expect((c.args[1] as string[]).length).toBeLessThanOrEqual(100));
    expect(r.furos).toHaveLength(LIMITE_FUROS_PERFIL);
    expect(r.avisos.join(" ")).toMatch(/250 furos selecionados/);
  });

  it("trecho: lê todas as páginas (o Data API devolve no máximo 1000 linhas; lemos de 500 em 500 por vez)", async () => {
    // 500 furos fora do corredor na 1ª página; os 2 que valem vêm na 2ª.
    const longe = Array.from({ length: 500 }, (_, i) => sondagem(i + 1, { km: 50.001, distancia_eixo_m: 300 }));
    h.tabelas.sondagem = [...longe, sondagem(2001, { km: 55, codigo: "SP-A" }), sondagem(2002, { km: 56, codigo: "SP-B" })];
    const r = await carregarFurosPerfil("p1", TRECHO);
    expect(r.furos.map((f) => f.codigo)).toEqual(["SP-A", "SP-B"]);
    const faixas = h.chamadas.filter((c) => c.tabela === "sondagem" && c.op === "range").map((c) => c.args);
    expect(faixas).toEqual([
      [0, 499],
      [500, 999],
      [502, 1001], // a vazia encerra
    ]);
  });
});
