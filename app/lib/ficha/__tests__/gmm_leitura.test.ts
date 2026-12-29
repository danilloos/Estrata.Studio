import { describe, it, expect, vi, beforeEach } from "vitest";

/** DECISÃO-474: a origem da densidade máxima no laudo e o aviso ao gestor sobre ficha validada cuja origem mudou. */
const h = vi.hoisted(() => ({
  respostas: [] as { data: unknown; error: unknown }[],
  filtros: [] as unknown[][],
}));
vi.mock("server-only", () => ({}));
vi.mock("@/lib/logger", () => ({ logger: { warn: vi.fn(), error: vi.fn(), info: vi.fn() } }));
vi.mock("@/lib/db/paginar", () => ({
  lerPaginado: async (montar: () => PromiseLike<{ data: unknown; error: unknown }>) => {
    const { data, error } = await montar();
    return error ? { ok: false, error } : { ok: true, rows: data };
  },
}));
vi.mock("@/lib/supabase-server", () => ({
  createServerClient: async () => ({
    from: () => {
      const resposta = h.respostas.shift();
      if (!resposta) throw new Error("consulta não esperada");
      const q: Record<string, unknown> = { then: (ok: (v: unknown) => unknown) => Promise.resolve(resposta).then(ok) };
      for (const m of ["select", "eq", "in", "is", "not"]) q[m] = (...a: unknown[]) => (h.filtros.push([m, ...a]), q);
      q.maybeSingle = async () => resposta;
      return q;
    },
  }),
}));

import { fichasComGmmMudada, leitorGmm, origemGmmParaLaudo } from "../gmm_leitura";

const F34 = "f3400000-0000-4000-8000-000000000001";
const ficha = { fe_code: "FE22", atributos: { gmm_ref_origem_id: F34 }, resultado_bruto: { densidade_maxima_teorica_gmm: 2.5 } };
const origem = { codigo_exibicao: "PCS-9", status: "validado", validado_em: "2031-08-01T02:00:00Z", gmm: 2.5001 };

beforeEach(() => {
  h.respostas = [];
  h.filtros = [];
});

describe("origemGmmParaLaudo", () => {
  it("origem validada com o mesmo valor: código e dia da validação em Brasília", async () => {
    h.respostas = [{ data: origem, error: null }];
    expect(await origemGmmParaLaudo(ficha, "o1")).toBe("PCS-9, validado em 31/07/2031");
    expect(h.filtros).toContainEqual(["eq", "obra_id", "o1"]);
    expect(h.filtros).toContainEqual(["is", "excluido_em", null]);
  });
  it.each([
    ["valor corrigido depois", { ...origem, gmm: 2.51 }],
    ["origem em correção", { ...origem, status: "em_ensaio" }],
    ["sem data de validação", { ...origem, validado_em: null }],
  ])("%s: só o código, sem data que não corresponde ao valor impresso", async (_nome, data) => {
    h.respostas = [{ data, error: null }];
    expect(await origemGmmParaLaudo(ficha, "o1")).toBe("PCS-9");
  });
  it("origem retirada: o laudo diz; leitura que falhou: o laudo não sai sem a origem", async () => {
    h.respostas = [{ data: null, error: null }, { data: null, error: { message: "x" } }];
    expect(await origemGmmParaLaudo(ficha, "o1")).toBe("ensaio de origem retirado");
    await expect(origemGmmParaLaudo(ficha, "o1")).rejects.toThrow("densidade máxima");
  });
  it("valor digitado no lugar de um ensaio: o laudo diz, sem consulta", async () => {
    expect(await origemGmmParaLaudo({ ...ficha, atributos: { gmm_ref_id: "manual", gmm_ref_origem_id: null } }, "o1")).toBe("valor digitado");
  });
  it("ficha que não usa densidade máxima ou sem escolha: nem consulta", async () => {
    expect(await origemGmmParaLaudo({ ...ficha, fe_code: "FE17" }, "o1")).toBeUndefined();
    expect(await origemGmmParaLaudo({ ...ficha, atributos: {} }, "o1")).toBeUndefined();
    expect(await origemGmmParaLaudo({ ...ficha, atributos: null }, "o1")).toBeUndefined();
  });
});

describe("leitorGmm", () => {
  it("lê os ensaios uma vez por obra, também quando a leitura falha", async () => {
    h.respostas = [{ data: [], error: null }, { data: null, error: { message: "x" } }];
    const ler = leitorGmm();
    expect(await ler("FE22", "o1", "T1")).toEqual({ tracoId: "T1", opcoes: [] });
    expect(await ler("FE20", "o1", null)).toEqual({ tracoId: null, opcoes: [] });
    expect(await ler("FE17", "o3", "T1")).toBeUndefined();
    expect(await ler("FE22", "o2", "T1")).toBeUndefined();
    expect(await ler("FE22", "o2", "T1")).toBeUndefined();
    expect(h.respostas).toHaveLength(0);
  });
});

describe("fichasComGmmMudada", () => {
  const linha = (id: string, fe_code: string, campo: string, valor: unknown, origemId = F34) => ({
    id, codigo_exibicao: `PCS-${id}`, fe_code, origem: origemId, [campo]: valor,
  });
  const validada = { id: F34, codigo_exibicao: "PCS-9", gmm: 2.5, validado_em: "2031-08-01T00:00:00Z", projeto_dosagem_id: null };

  it("devolve só as validadas com valor diferente ou com origem que não vale mais", async () => {
    h.respostas = [
      {
        data: [
          linha("1", "FE22", "densidade_maxima_teorica_gmm", 2.5),
          linha("2", "FE20", "rice_gmm", 2.4),
          linha("3", "FE19", "gmm_referencia", 2.5, "outra"),
        ],
        error: null,
      },
      { data: [validada], error: null },
    ];
    expect(await fichasComGmmMudada("o1")).toEqual([{ id: "2", codigo: "PCS-2" }, { id: "3", codigo: "PCS-3" }]);
    expect(h.filtros).toContainEqual(["eq", "status", "validado"]);
    expect(h.filtros).toContainEqual(["in", "fe_code", ["FE19", "FE20", "FE22", "FE33"]]);
  });
  it("nenhuma ficha com origem: não lê os ensaios", async () => {
    h.respostas = [{ data: [], error: null }];
    expect(await fichasComGmmMudada("o1")).toEqual([]);
  });
  it("falha em qualquer das leituras: sem aviso (não acusa mudança que não conferiu)", async () => {
    h.respostas = [{ data: null, error: { message: "x" } }];
    expect(await fichasComGmmMudada("o1")).toEqual([]);
    h.respostas = [{ data: [linha("2", "FE20", "rice_gmm", 2.4)], error: null }, { data: null, error: { message: "x" } }];
    expect(await fichasComGmmMudada("o1")).toEqual([]);
  });
});
