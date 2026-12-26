import { describe, it, expect, vi, beforeEach } from "vitest";

const h = vi.hoisted(() => ({
  rpc: vi.fn(),
  respostas: {} as Record<string, { data: unknown; error: unknown }>,
  filtros: [] as { tabela: string; op: string; col: string; val: unknown }[],
  gravacoes: [] as { tabela: string; op: string; valores: unknown }[],
}));

vi.mock("server-only", () => ({}));
vi.mock("@/lib/logger", () => ({ logger: { warn: vi.fn(), error: vi.fn() } }));
vi.mock("@/lib/supabase-server", () => ({
  createServerClient: async () => ({
    rpc: h.rpc,
    from: (tabela: string) => {
      const c: Record<string, unknown> = {};
      const resp = () => h.respostas[tabela] ?? { data: [], error: null };
      for (const op of ["eq", "is", "in", "neq"]) {
        c[op] = (col: string, val: unknown) => {
          h.filtros.push({ tabela, op, col, val });
          return c;
        };
      }
      for (const m of ["select", "order", "limit"]) c[m] = () => c;
      for (const m of ["update", "insert"]) {
        c[m] = (valores: unknown) => {
          h.gravacoes.push({ tabela, op: m, valores });
          return c;
        };
      }
      c.maybeSingle = async () => {
        const r = resp();
        return { data: Array.isArray(r.data) ? (r.data[0] ?? null) : r.data, error: r.error };
      };
      c.then = (ok: (v: unknown) => unknown, ko: (e: unknown) => unknown) => Promise.resolve(resp()).then(ok, ko);
      return c;
    },
  }),
}));

import {
  cilindroParaFicha,
  cilindrosDaFicha,
  criarMoldagem,
  etiquetasDaMoldagem,
  fichaDoCilindro,
  fichasDosCilindros,
  fichasParaLigar,
  ligarCilindro,
  listarMoldagens,
  lerMoldagem,
  nomesDasObras,
  soltarCilindro,
  valoresDaFichaPeloCilindro,
} from "../queries";

const entrada = {
  projetoId: "p1",
  obraId: "o1",
  peca: "Laje",
  dataMoldagem: "2026-12-01",
  horaMoldagem: null,
  fckMpa: 30,
  notaFiscal: null,
  observacao: null,
  idades: [7, 28],
};

beforeEach(() => {
  h.rpc.mockReset();
  h.respostas = {};
  h.filtros = [];
  h.gravacoes = [];
});

describe("criarMoldagem", () => {
  it("chama a função única do banco com os parâmetros na ordem certa", async () => {
    h.rpc.mockResolvedValue({ data: { id: "m1", codigo: "CPC-0001" }, error: null });
    const r = await criarMoldagem(entrada);
    expect(h.rpc).toHaveBeenCalledWith("concreto_criar_moldagem", {
      p_projeto: "p1",
      p_obra: "o1",
      p_peca: "Laje",
      p_data_moldagem: "2026-12-01",
      p_hora_moldagem: null,
      p_fck_mpa: 30,
      p_nota_fiscal: null,
      p_observacao: null,
      p_idades: [7, 28],
    });
    expect(r).toEqual({ ok: true, id: "m1", codigo: "CPC-0001" });
  });

  it("erro do banco vira frase por SQLSTATE, sem texto cru", async () => {
    h.rpc.mockResolvedValue({ data: null, error: { code: "42501", message: "new row violates row-level security policy" } });
    expect(await criarMoldagem(entrada)).toEqual({ ok: false, error: expect.stringMatching(/permiss/i) });
    h.rpc.mockResolvedValue({ data: null, error: { code: "23514", message: "Informe de 1 a 50 cilindros." } });
    expect(await criarMoldagem(entrada)).toEqual({ ok: false, error: expect.stringMatching(/confira/i) });
    h.rpc.mockResolvedValue({ data: null, error: { code: "XX000", message: "boom interno" } });
    const r = await criarMoldagem(entrada);
    expect(r.ok).toBe(false);
    expect(JSON.stringify(r)).not.toContain("boom");
  });

  it("função que o banco ainda não tem: frase de atualização", async () => {
    h.rpc.mockResolvedValue({ data: null, error: { code: "PGRST202", message: "Could not find the function" } });
    expect(await criarMoldagem(entrada)).toEqual({ ok: false, error: expect.stringMatching(/atualiza/i) });
  });

  it("resposta sem linha é erro, nunca sucesso vazio", async () => {
    h.rpc.mockResolvedValue({ data: null, error: null });
    expect((await criarMoldagem(entrada)).ok).toBe(false);
  });
});

describe("leitura", () => {
  it("listarMoldagens: só da concessão e não excluídas, mais novas primeiro; erro é erro, nunca lista vazia", async () => {
    h.respostas.concreto_moldagem = { data: [{ id: "m1", codigo: "CPC-0001" }], error: null };
    const r = await listarMoldagens("p1");
    expect(r).toEqual({ ok: true, moldagens: [{ id: "m1", codigo: "CPC-0001" }] });
    expect(h.filtros).toContainEqual({ tabela: "concreto_moldagem", op: "eq", col: "projeto_id", val: "p1" });
    expect(h.filtros).toContainEqual({ tabela: "concreto_moldagem", op: "is", col: "excluido_em", val: null });
    h.respostas.concreto_moldagem = { data: null, error: { code: "XX000", message: "boom" } };
    expect((await listarMoldagens("p1")).ok).toBe(false);
  });

  it("lerMoldagem: moldagem com os cilindros em ordem; sem linha, null", async () => {
    h.respostas.concreto_moldagem = { data: [{ id: "m1", codigo: "CPC-0001", concreto_cilindro: [{ numero: 2 }, { numero: 1 }] }], error: null };
    const m = await lerMoldagem("m1");
    expect(m?.codigo).toBe("CPC-0001");
    expect(m?.concreto_cilindro.map((c) => c.numero)).toEqual([1, 2]);
    h.respostas.concreto_moldagem = { data: [], error: null };
    expect(await lerMoldagem("nao")).toBeNull();
  });
});

describe("ligar e soltar", () => {
  it("ligarCilindro grava ficha e posição no cilindro", async () => {
    h.respostas.concreto_cilindro = { data: [{ id: "c1" }], error: null };
    const r = await ligarCilindro("c1", "f1", "cp1");
    expect(r).toEqual({ ok: true });
    expect(h.gravacoes).toContainEqual({ tabela: "concreto_cilindro", op: "update", valores: { ficha_id: "f1", ficha_posicao: "cp1" } });
    expect(h.filtros).toContainEqual({ tabela: "concreto_cilindro", op: "eq", col: "id", val: "c1" });
  });

  it("zero linha mudada (a RLS escondeu o cilindro) é erro, não sucesso", async () => {
    h.respostas.concreto_cilindro = { data: [], error: null };
    expect((await ligarCilindro("c1", "f1", "cp1")).ok).toBe(false);
    expect((await soltarCilindro("c1")).ok).toBe(false);
  });

  it("recusa do banco por regra (23514) e por posição ocupada (23505) viram frases", async () => {
    h.respostas.concreto_cilindro = { data: null, error: { code: "23514", message: "Este cilindro e o da ficha são de moldagens diferentes." } };
    expect(await ligarCilindro("c1", "f1", "cp1")).toEqual({ ok: false, error: expect.stringMatching(/ficha/i) });
    h.respostas.concreto_cilindro = { data: null, error: { code: "23505", message: "duplicate key" } };
    expect(await ligarCilindro("c1", "f1", "cp1")).toEqual({ ok: false, error: expect.stringMatching(/posição/i) });
    h.respostas.concreto_cilindro = { data: null, error: { code: "42501", message: "x" } };
    expect(await ligarCilindro("c1", "f1", "cp1")).toEqual({ ok: false, error: expect.stringMatching(/permiss/i) });
  });

  it("soltarCilindro zera ficha e posição", async () => {
    h.respostas.concreto_cilindro = { data: [{ id: "c1" }], error: null };
    expect(await soltarCilindro("c1")).toEqual({ ok: true });
    expect(h.gravacoes).toContainEqual({ tabela: "concreto_cilindro", op: "update", valores: { ficha_id: null, ficha_posicao: null } });
  });

  it("fichaDoCilindro devolve a ficha ligada, ou null", async () => {
    h.respostas.concreto_cilindro = { data: [{ ficha_id: "f9" }], error: null };
    expect(await fichaDoCilindro("c1")).toEqual({ ok: true, fichaId: "f9" });
    h.respostas.concreto_cilindro = { data: [{ ficha_id: null }], error: null };
    expect(await fichaDoCilindro("c1")).toEqual({ ok: true, fichaId: null });
    h.respostas.concreto_cilindro = { data: [], error: null };
    expect(await fichaDoCilindro("c1")).toEqual({ ok: false, error: expect.any(String) });
  });
});

describe("valoresDaFichaPeloCilindro", () => {
  it("junta cilindro e moldagem e devolve o que a ficha FE07 pode receber", async () => {
    h.respostas.concreto_cilindro = {
      data: [{ idade_prevista_dias: 7, concreto_moldagem: { data_moldagem: "2026-12-01", fck_mpa: "30.00" } }],
      error: null,
    };
    const r = await valoresDaFichaPeloCilindro("c1", "FE07");
    expect(r).toEqual({
      ok: true,
      valores: { atributos: { fck_projeto_mpa: 30 }, resultado_bruto: { data_moldagem: "2026-12-01", idade_dias: 7 } },
    });
  });

  it("ficha de outro tipo: erro explícito; cilindro que não aparece: erro", async () => {
    h.respostas.concreto_cilindro = {
      data: [{ idade_prevista_dias: 7, concreto_moldagem: { data_moldagem: "2026-12-01", fck_mpa: 30 } }],
      error: null,
    };
    expect((await valoresDaFichaPeloCilindro("c1", "FE17")).ok).toBe(false);
    h.respostas.concreto_cilindro = { data: [], error: null };
    expect((await valoresDaFichaPeloCilindro("c1", "FE07")).ok).toBe(false);
  });
});

describe("etiquetasDaMoldagem", () => {
  const moldagemComCilindros = {
    id: "m1",
    codigo: "CPC-0001",
    obra_id: "o1",
    peca_concretada: "Laje",
    data_moldagem: "2026-12-01",
    fck_mpa: "30.00",
    nota_fiscal: "NF 77",
    concreto_cilindro: [
      { id: "c2", numero: 2, idade_prevista_dias: 28, data_prevista_rompimento: "2026-12-29" },
      { id: "c1", numero: 1, idade_prevista_dias: 7, data_prevista_rompimento: "2026-12-08" },
    ],
  };

  it("uma etiqueta por cilindro, com o nome do cliente, a obra, a nota e o QR que abre a moldagem", async () => {
    h.respostas.concreto_moldagem = { data: [moldagemComCilindros], error: null };
    h.respostas.tenant = { data: [{ nome: "Concessionária Exemplo" }], error: null };
    h.respostas.obra = { data: [{ id: "o1", nome: "Obra Exemplo" }], error: null };
    const r = await etiquetasDaMoldagem("m1");
    expect(r?.map((e) => e.codigo)).toEqual(["CPC-0001-1", "CPC-0001-2"]);
    expect(r?.[0].dataPrevista).toBe("08/12/2026");
    expect(r?.[0].concessionaria).toBe("Concessionária Exemplo");
    expect(r?.[0].obra).toBe("Obra Exemplo");
    expect(r?.[0].notaFiscal).toBe("NF 77");
    expect(r?.[0].qr).toMatch(/\/concreto\/m1#cilindro-1$/);
  });

  it("com o cilindro informado, só a etiqueta dele; cilindro que não é da moldagem: null", async () => {
    h.respostas.concreto_moldagem = { data: [moldagemComCilindros], error: null };
    h.respostas.obra = { data: [{ id: "o1", nome: "Obra Exemplo" }], error: null };
    const r = await etiquetasDaMoldagem("m1", "c2");
    expect(r?.map((e) => e.codigo)).toEqual(["CPC-0001-2"]);
    expect(await etiquetasDaMoldagem("m1", "outro")).toBeNull();
  });

  it("moldagem que não aparece: null", async () => {
    h.respostas.concreto_moldagem = { data: [], error: null };
    expect(await etiquetasDaMoldagem("nao")).toBeNull();
  });
});

describe("nomesDasObras", () => {
  it("lê as obras pela tabela; as que a tabela não mostra (laboratório) vêm da visão mínima", async () => {
    h.respostas.obra = { data: [{ id: "o1", nome: "Obra Um" }], error: null };
    h.respostas.vw_laboratorio_obra = { data: [{ id: "o2", nome: "Obra Dois" }], error: null };
    expect(await nomesDasObras(["o1", "o2"])).toEqual({ o1: "Obra Um", o2: "Obra Dois" });
  });

  it("lista vazia não vai ao banco", async () => {
    h.filtros = [];
    expect(await nomesDasObras([])).toEqual({});
    expect(h.filtros).toEqual([]);
  });
});

describe("listarMoldagens com cilindros", () => {
  it("sem concessão (laboratório, que não tem obra ativa) não filtra por concessão: a RLS limita", async () => {
    h.respostas.concreto_moldagem = { data: [{ id: "m1" }], error: null };
    await listarMoldagens(null);
    expect(h.filtros.some((f) => f.col === "projeto_id")).toBe(false);
  });
});

describe("fichasParaLigar", () => {
  const cil = { moldagem_id: "m1", idade_prevista_dias: 28 };

  it("fichas FE07/FE08 abertas da obra, com a posição livre; ficha de outra moldagem fica de fora", async () => {
    h.respostas.ficha_en_saio = {
      data: [
        { id: "f1", codigo_exibicao: "ENS-1", unique_id: "u1", fe_code: "FE07", status: "rascunho" },
        { id: "f2", codigo_exibicao: null, unique_id: "u2", fe_code: "FE08", status: "em_coleta" },
        { id: "f3", codigo_exibicao: "ENS-3", unique_id: "u3", fe_code: "FE07", status: "em_ensaio" },
      ],
      error: null,
    };
    h.respostas.concreto_cilindro = {
      data: [
        { ficha_id: "f1", ficha_posicao: "cp1", moldagem_id: "m1", idade_prevista_dias: 28 },
        { ficha_id: "f3", ficha_posicao: "cp1", moldagem_id: "m9", idade_prevista_dias: 28 },
      ],
      error: null,
    };
    const r = await fichasParaLigar("o1", cil);
    expect(r.ok && r.fichas).toEqual([
      { id: "f1", rotulo: "ENS-1", feCode: "FE07", posicoesLivres: ["cp2"] },
      { id: "f2", rotulo: "u2", feCode: "FE08", posicoesLivres: ["cp1", "cp2"] },
    ]);
    expect(h.filtros).toContainEqual({ tabela: "ficha_en_saio", op: "eq", col: "obra_id", val: "o1" });
    expect(h.filtros).toContainEqual({ tabela: "ficha_en_saio", op: "is", col: "excluido_em", val: null });
    expect(h.filtros).toContainEqual({ tabela: "ficha_en_saio", op: "in", col: "fe_code", val: ["FE07", "FE08"] });
    expect(h.filtros).toContainEqual({ tabela: "ficha_en_saio", op: "in", col: "status", val: ["rascunho", "em_coleta", "em_ensaio"] });
  });

  it("erro de leitura é erro, nunca lista vazia", async () => {
    h.respostas.ficha_en_saio = { data: null, error: { code: "XX000", message: "boom" } };
    expect((await fichasParaLigar("o1", cil)).ok).toBe(false);
  });
});

describe("fichasDosCilindros e cilindrosDaFicha", () => {
  it("rótulo e tipo de cada ficha ligada, por id", async () => {
    h.respostas.ficha_en_saio = {
      data: [{ id: "f1", codigo_exibicao: "ENS-1", unique_id: "u1", fe_code: "FE07" }],
      error: null,
    };
    expect(await fichasDosCilindros(["f1"])).toEqual({ f1: { rotulo: "ENS-1", feCode: "FE07" } });
    expect(await fichasDosCilindros([])).toEqual({});
  });

  it("cilindros ligados a uma ficha, com o código da moldagem, em ordem", async () => {
    h.respostas.concreto_cilindro = {
      data: [
        { id: "c2", numero: 2, ficha_posicao: "cp2", concreto_moldagem: { id: "m1", codigo: "CPC-0001" } },
        { id: "c1", numero: 1, ficha_posicao: "cp1", concreto_moldagem: [{ id: "m1", codigo: "CPC-0001" }] },
      ],
      error: null,
    };
    const r = await cilindrosDaFicha("f1");
    expect(r).toEqual([
      { id: "c1", moldagemId: "m1", numero: 1, codigo: "CPC-0001-1", posicao: "cp1" },
      { id: "c2", moldagemId: "m1", numero: 2, codigo: "CPC-0001-2", posicao: "cp2" },
    ]);
    expect(h.filtros).toContainEqual({ tabela: "concreto_cilindro", op: "eq", col: "ficha_id", val: "f1" });
  });
});

describe("cilindroParaFicha", () => {
  it("devolve moldagem, obra, idade e a ficha ligada; sem linha, erro", async () => {
    h.respostas.concreto_cilindro = {
      data: [{ id: "c1", moldagem_id: "m1", idade_prevista_dias: 7, ficha_id: null, concreto_moldagem: { obra_id: "o1" } }],
      error: null,
    };
    expect(await cilindroParaFicha("c1")).toEqual({ ok: true, moldagemId: "m1", obraId: "o1", idade: 7, fichaId: null });
    h.respostas.concreto_cilindro = { data: [], error: null };
    expect((await cilindroParaFicha("c1")).ok).toBe(false);
  });
});
