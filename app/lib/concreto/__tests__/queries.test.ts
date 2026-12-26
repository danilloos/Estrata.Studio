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
  criarMoldagem,
  etiquetasDaMoldagem,
  fichaDoCilindro,
  ligarCilindro,
  listarMoldagens,
  lerMoldagem,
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
  it("uma etiqueta por cilindro, com o nome do cliente", async () => {
    h.respostas.concreto_moldagem = {
      data: [
        {
          codigo: "CPC-0001",
          peca_concretada: "Laje",
          data_moldagem: "2026-12-01",
          fck_mpa: "30.00",
          concreto_cilindro: [
            { numero: 2, idade_prevista_dias: 28, data_prevista_rompimento: "2026-12-29" },
            { numero: 1, idade_prevista_dias: 7, data_prevista_rompimento: "2026-12-08" },
          ],
        },
      ],
      error: null,
    };
    h.respostas.tenant = { data: [{ nome: "Concessionária Exemplo" }], error: null };
    const r = await etiquetasDaMoldagem("m1");
    expect(r?.map((e) => e.codigo)).toEqual(["CPC-0001-1", "CPC-0001-2"]);
    expect(r?.[0].dataPrevista).toBe("08/12/2026");
    expect(r?.[0].concessionaria).toBe("Concessionária Exemplo");
  });

  it("moldagem que não aparece: null", async () => {
    h.respostas.concreto_moldagem = { data: [], error: null };
    expect(await etiquetasDaMoldagem("nao")).toBeNull();
  });
});
