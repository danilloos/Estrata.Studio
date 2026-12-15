import { describe, it, expect, vi, beforeEach } from "vitest";

const redirectMock = vi.fn((destino: string) => {
  throw new Error(`REDIRECT:${destino}`);
});
const ctxMock = vi.fn();
const listaMock = vi.fn();

vi.mock("next/navigation", () => ({ redirect: (d: string) => redirectMock(d) }));
vi.mock("@/lib/platform/queries", () => ({
  getPlatformContexto: () => ctxMock(),
  listClientesComMarca: () => listaMock(),
}));
vi.mock("../EscolhaCliente", () => ({ EscolhaCliente: () => null }));

import ClientesPage from "../page";

describe("/clientes (T-209)", () => {
  beforeEach(() => vi.clearAllMocks());

  it("quem não é Master Admin é mandado para /obras e nada é listado", async () => {
    ctxMock.mockResolvedValue({ isPlatformAdmin: false });
    await expect(ClientesPage()).rejects.toThrow("REDIRECT:/obras");
    expect(listaMock).not.toHaveBeenCalled();
  });

  it("sem contexto (sem app_user) também vai para /obras", async () => {
    ctxMock.mockResolvedValue(null);
    await expect(ClientesPage()).rejects.toThrow("REDIRECT:/obras");
  });

  it("Master Admin recebe a tela com origem, último e clientes", async () => {
    ctxMock.mockResolvedValue({
      isPlatformAdmin: true,
      origem: { id: "o", nome: "VDC" },
      ultimoId: "c",
    });
    listaMock.mockResolvedValue([{ id: "o", nome: "VDC" }]);
    const el = (await ClientesPage()) as { props: Record<string, unknown> };
    expect(el.props).toEqual({
      origemId: "o",
      ultimoId: "c",
      clientes: [{ id: "o", nome: "VDC" }],
    });
  });

  it("F2: o next do login segue para a tela, saneado (externo vira undefined)", async () => {
    ctxMock.mockResolvedValue({ isPlatformAdmin: true, origem: { id: "o", nome: "VDC" }, ultimoId: null });
    listaMock.mockResolvedValue([]);
    const ok = (await ClientesPage({ searchParams: Promise.resolve({ next: "/fichas/f1?aba=1" }) })) as { props: { proximo?: string } };
    expect(ok.props.proximo).toBe("/fichas/f1?aba=1");
    const ruim = (await ClientesPage({ searchParams: Promise.resolve({ next: "//evil.example" }) })) as { props: { proximo?: string } };
    expect(ruim.props.proximo).toBeUndefined();
  });
});
