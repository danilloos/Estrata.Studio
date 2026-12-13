import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen } from "@testing-library/react";

const autorizarMock = vi.fn();
vi.mock("@/lib/auth", () => ({
  autorizar: () => autorizarMock(),
  podeAdministrar: (ctx: { isTenantAdmin?: boolean } | null) => Boolean(ctx?.isTenantAdmin),
}));

const projetosMock = vi.fn();
vi.mock("@/lib/admin/queries", () => ({ listProjetosOptions: () => projetosMock() }));

const concessaoMock = vi.fn();
const thsMock = vi.fn();
const previaMock = vi.fn();
const acessosMock = vi.fn();
const duplicacoesMock = vi.fn();
vi.mock("@/lib/admin/trecho/queries", () => ({
  lerConcessaoTrechos: (...a: unknown[]) => concessaoMock(...a),
  listarTrechosHomogeneos: (...a: unknown[]) => thsMock(...a),
  listarObrasQueAtravessam: (...a: unknown[]) => previaMock(...a),
  listarAcessos: (...a: unknown[]) => acessosMock(...a),
  listarDuplicacoesSemLado: (...a: unknown[]) => duplicacoesMock(...a),
}));
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: vi.fn() }) }));
vi.mock("@/lib/admin/trecho/actions", () => ({}));

import TrechosPage from "../page";

const ID = "33333333-3333-3333-3333-333333333333";

beforeEach(() => {
  vi.clearAllMocks();
  autorizarMock.mockResolvedValue({ isTenantAdmin: true });
  projetosMock.mockResolvedValue([{ id: ID, nome: "Concessionária Exemplo" }]);
  concessaoMock.mockResolvedValue({ id: ID, nome: "Concessionária Exemplo", rotulo_lote: "Zona" });
  thsMock.mockResolvedValue([]);
  previaMock.mockResolvedValue([]);
  acessosMock.mockResolvedValue([]);
  duplicacoesMock.mockResolvedValue([]);
});

const abrir = async (concessao?: string) =>
  render(await TrechosPage({ searchParams: Promise.resolve(concessao ? { concessao } : {}) }));

describe("/admin/trechos", () => {
  it("quem não administra vê a recusa e nada é lido", async () => {
    autorizarMock.mockResolvedValue({ isTenantAdmin: false });
    await abrir(ID);
    expect(screen.getByText("Só o administrador do cliente acessa os trechos homogêneos.")).toBeInTheDocument();
    expect(thsMock).not.toHaveBeenCalled();
  });

  it("sem concessão cadastrada", async () => {
    projetosMock.mockResolvedValue([]);
    await abrir();
    expect(screen.getByText("Nenhuma concessão cadastrada.")).toBeInTheDocument();
  });

  it("com mais de uma concessão e nenhuma escolhida, pede para escolher", async () => {
    projetosMock.mockResolvedValue([
      { id: ID, nome: "Concessionária Exemplo" },
      { id: "44444444-4444-4444-4444-444444444444", nome: "Outra" },
    ]);
    await abrir();
    expect(screen.getByRole("link", { name: "Outra" })).toHaveAttribute(
      "href",
      "/admin/trechos?concessao=44444444-4444-4444-4444-444444444444"
    );
    expect(thsMock).not.toHaveBeenCalled();
  });

  it("com uma única concessão, abre direto e mostra as quatro seções", async () => {
    await abrir();
    for (const nome of [
      "Trechos homogêneos da concessão",
      "Obras que atravessam mais de um trecho",
      "Acessos e obra principal",
      "Duplicações sem lado informado",
    ]) {
      expect(screen.getByRole("heading", { name: nome })).toBeInTheDocument();
    }
    expect(thsMock).toHaveBeenCalledWith(ID);
  });

  it("id forjado na URL é ignorado", async () => {
    projetosMock.mockResolvedValue([
      { id: ID, nome: "A" },
      { id: "44444444-4444-4444-4444-444444444444", nome: "B" },
    ]);
    await abrir("55555555-5555-5555-5555-555555555555");
    expect(thsMock).not.toHaveBeenCalled();
  });

  it("falha na leitura mostra erro em palavras, sem quebrar a página", async () => {
    thsMock.mockRejectedValue(new Error("boom"));
    await abrir();
    expect(screen.getByText("Não foi possível ler os trechos desta concessão.")).toBeInTheDocument();
  });
});
