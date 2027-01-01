import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen } from "@testing-library/react";

const h = vi.hoisted(() => ({
  getEmpreiteiraById: vi.fn(),
  listHabilitacoes: vi.fn(),
  listAccessibleObras: vi.fn(),
  obrasQuePossoGerir: vi.fn(),
  notFound: vi.fn(() => {
    throw new Error("NEXT_NOT_FOUND");
  }),
}));

vi.mock("next/navigation", () => ({ notFound: h.notFound }));
vi.mock("@/lib/auth", () => ({
  requireUser: async () => ({ id: "u" }),
  listAccessibleObras: h.listAccessibleObras,
  obrasQuePossoGerir: h.obrasQuePossoGerir,
}));
vi.mock("@/lib/empreiteira/queries", () => ({ getEmpreiteiraById: h.getEmpreiteiraById }));
vi.mock("@/lib/empreiteira/habilitacao_queries", () => ({ listHabilitacoes: h.listHabilitacoes }));
vi.mock("@/components/empreiteira/ObrasHabilitadas", () => ({
  ObrasHabilitadas: (p: { obrasHabilitaveis: { id: string }[]; habilitacoes: unknown[]; empreiteiraId: string; hoje: string }) => (
    <div data-testid="obras-habilitadas">{p.empreiteiraId}|{p.obrasHabilitaveis.map((o) => o.id).join(",")}|{p.habilitacoes.length}|{p.hoje}</div>
  ),
}));

import EmpreiteiraDetalhePage from "../page";

const obra = (id: string, role: string) => ({ id, nome: `Obra ${id}`, codigo: null, role, projeto_id: "p", projeto_nome: "P", projeto_codigo: null });
const params = (id = "emp-1") => ({ params: Promise.resolve({ id }) });

beforeEach(() => {
  vi.clearAllMocks();
  h.getEmpreiteiraById.mockResolvedValue({ id: "emp-1", nome: "Alfa", cnpj: "11222333000181", razao_social: "ALFA LTDA", situacao_cadastral: "ATIVA" });
  h.listHabilitacoes.mockResolvedValue([{ id: "h-1" }]);
  h.listAccessibleObras.mockResolvedValue([obra("o1", "admin"), obra("o2", "operador"), obra("o3", "gestor"), obra("o4", "fiscal_usina")]);
  // a regra (admin do cliente OU gestor_obra_ids) mora em lib/auth; a página só usa o resultado
  h.obrasQuePossoGerir.mockImplementation(async (obras: { id: string }[]) => obras.filter((o) => o.id === "o1" || o.id === "o3"));
});

describe("/empreiteiras/[id]", () => {
  it("o seletor usa obrasQuePossoGerir (fonte única), aplicada à lista de obras do usuário; o administrador da concessão entra", async () => {
    render(await EmpreiteiraDetalhePage(params()));
    expect(screen.getByRole("heading", { name: "Alfa" })).toBeInTheDocument();
    expect(screen.getByTestId("obras-habilitadas")).toHaveTextContent("emp-1|o1,o3|1");
    expect(h.obrasQuePossoGerir).toHaveBeenCalledTimes(1);
    expect((h.obrasQuePossoGerir.mock.calls[0][0] as { id: string }[]).map((o) => o.id)).toEqual(["o1", "o2", "o3", "o4"]);
  });
  it("sem nenhuma obra administrável, a seção ainda aparece (só leitura)", async () => {
    h.obrasQuePossoGerir.mockResolvedValue([]);
    render(await EmpreiteiraDetalhePage(params()));
    expect(screen.getByTestId("obras-habilitadas")).toHaveTextContent("emp-1||1");
  });
  it("'hoje' é a data de Brasília", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-12-11T01:30:00Z"));
    try {
      render(await EmpreiteiraDetalhePage(params()));
      expect(screen.getByTestId("obras-habilitadas")).toHaveTextContent("|2026-12-10");
    } finally {
      vi.useRealTimers();
    }
  });
  it("empreiteira inexistente (ou de outro cliente) é 404", async () => {
    h.getEmpreiteiraById.mockResolvedValue(null);
    await expect(EmpreiteiraDetalhePage(params("x"))).rejects.toThrow("NEXT_NOT_FOUND");
  });
});
