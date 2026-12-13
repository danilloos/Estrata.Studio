import { describe, it, expect, vi } from "vitest";

vi.mock("server-only", () => ({}));
vi.mock("@/lib/logger", () => ({ logger: { warn: vi.fn(), error: vi.fn() } }));

const isMock = vi.fn();
const linhas = [
  {
    id: "o1",
    nome: "Duplicação",
    codigo: null,
    tipo_catalogo: "duplicacao",
    tipo_cliente_id: null,
    tipo_obra_cliente: null,
    ano_concessao: 3,
    lote_concessao_id: null,
    obra_faixa: [],
    trecho: [
      { id: "t2", rodovia: "BR-116/BA", km_inicial: "15", km_final: "20", sentido: "crescente" },
      { id: "t1", rodovia: "BR-116/BA", km_inicial: "10", km_final: "15", sentido: null },
    ],
  },
];

vi.mock("@/lib/supabase-server", () => ({
  createServerClient: async () => {
    const chain = {
      select: () => chain,
      eq: () => chain,
      is: (col: string, v: unknown) => {
        isMock(col, v);
        return chain;
      },
      order: async () => ({ data: linhas, error: null }),
    };
    return { from: () => chain };
  },
}));

import { listObrasComFaixas } from "../queries";

describe("T-169 f7 listObrasComFaixas — segmentos", () => {
  it("filtra segmento arquivado no embed e ordena por km (numérico)", async () => {
    const [obra] = await listObrasComFaixas("p1");
    // Sem este filtro, "Remover segmento" (soft-delete) não some da tela.
    expect(isMock).toHaveBeenCalledWith("trecho.excluido_em", null);
    expect(obra.trechos.map((t) => [t.id, t.km_inicial])).toEqual([
      ["t1", 10],
      ["t2", 15],
    ]);
  });
});
