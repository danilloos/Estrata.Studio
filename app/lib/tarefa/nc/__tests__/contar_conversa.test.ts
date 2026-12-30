import { beforeEach, describe, expect, it, vi } from "vitest";
import { PREFIXO_OCORRENCIA_LOCALIZACAO } from "../ocorrencias";

const h = vi.hoisted(() => ({
  chamadas: [] as string[],
  respostas: {} as Record<string, { data: unknown[] | null; error: unknown }>,
}));

vi.mock("server-only", () => ({}));
vi.mock("@/lib/logger", () => ({ logger: { warn: vi.fn(), error: vi.fn(), info: vi.fn() } }));
vi.mock("@/lib/supabase-admin", () => ({ createAdminClient: vi.fn() }));
vi.mock("@/lib/supabase-server", () => ({
  createServerClient: async () => ({
    from: (t: string) => {
      const b: Record<string, unknown> = {};
      for (const op of ["select", "eq", "in", "is", "not"]) {
        b[op] = (...a: unknown[]) => (h.chamadas.push(`${t}.${op}(${a.map(String).join(",")})`), b);
      }
      b.then = (res: (v: unknown) => unknown) => Promise.resolve(h.respostas[t]).then(res);
      return b;
    },
  }),
}));

import { contarConversaNc } from "../queries";

beforeEach(() => {
  h.chamadas.length = 0;
  h.respostas = {
    tarefa_comentario: { data: [{ tarefa_id: "a" }, { tarefa_id: "a" }], error: null },
    anexo: { data: [{ entidade_id: "b" }], error: null },
  };
});

describe("contarConversaNc", () => {
  it("soma por NC, sem comentário excluído nem ocorrência do banco, e só anexo de tarefa", async () => {
    const m = await contarConversaNc(["a", "b"]);
    expect(m.get("a")).toEqual({ comentarios: 2, anexos: 0 });
    expect(m.get("b")).toEqual({ comentarios: 0, anexos: 1 });
    expect(h.chamadas).toContain("tarefa_comentario.is(excluido_em,null)");
    expect(h.chamadas).toContain(`tarefa_comentario.not(conteudo,like,${PREFIXO_OCORRENCIA_LOCALIZACAO}%)`);
    expect(h.chamadas).toContain("anexo.eq(entidade_tipo,tarefa)");
  });
  it("sem NC não consulta; erro de leitura não derruba o quadro", async () => {
    expect((await contarConversaNc([])).size).toBe(0);
    expect(h.chamadas).toEqual([]);
    h.respostas.anexo = { data: null, error: { message: "falhou" } };
    expect((await contarConversaNc(["a"])).get("a")).toEqual({ comentarios: 2, anexos: 0 });
  });
});
