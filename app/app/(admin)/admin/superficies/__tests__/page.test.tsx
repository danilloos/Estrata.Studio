import { describe, it, expect, vi, beforeEach } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";

const autorizarMock = vi.fn();
vi.mock("@/lib/auth", () => ({
  autorizar: () => autorizarMock(),
  podeAdministrar: (ctx: { isTenantAdmin?: boolean; isPlatformAdmin?: boolean } | null) => Boolean(ctx?.isTenantAdmin || ctx?.isPlatformAdmin),
  podeAdministrarCliente: (ctx: { isTenantAdmin?: boolean } | null) => Boolean(ctx?.isTenantAdmin),
}));

const projetosMock = vi.fn();
vi.mock("@/lib/admin/queries", () => ({ listProjetosOptions: () => projetosMock() }));

const painelMock = vi.fn();
vi.mock("@/lib/admin/superficie/queries", () => ({ lerPainelSuperficies: (...a: unknown[]) => painelMock(...a) }));

vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: vi.fn() }) }));
vi.mock("@/lib/admin/superficie/actions", () => ({ descartarArquivoAction: vi.fn() }));

import SuperficiesPage from "../page";

const ID = "33333333-3333-3333-3333-333333333333";
const TENANT = "99999999-9999-9999-9999-999999999999";

const painelVazio = {
  superficies: [],
  cliente: { pontosEsperados: 0, pontosGravados: 0, tetoCliente: 150_000_000, tetoArquivo: 5_000_000, padrao: true },
};

beforeEach(() => {
  vi.clearAllMocks();
  autorizarMock.mockResolvedValue({ isTenantAdmin: true, tenantId: TENANT });
  projetosMock.mockResolvedValue([{ id: ID, nome: "Concessionária Exemplo" }]);
  painelMock.mockResolvedValue(painelVazio);
});

const abrir = async (concessao?: string) =>
  render(await SuperficiesPage({ searchParams: Promise.resolve(concessao ? { concessao } : {}) }));

describe("/admin/superficies", () => {
  it("quem não administra vê a recusa e nada é lido", async () => {
    autorizarMock.mockResolvedValue({ isTenantAdmin: false, tenantId: TENANT });
    await abrir(ID);
    expect(screen.getByText("Só o administrador do cliente acessa as superfícies topográficas.")).toBeInTheDocument();
    expect(painelMock).not.toHaveBeenCalled();
    expect(projetosMock).not.toHaveBeenCalled();
  });

  it("sem sessão, também recusa", async () => {
    autorizarMock.mockResolvedValue(null);
    await abrir();
    expect(screen.getByText(/Só o administrador/)).toBeInTheDocument();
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
    expect(screen.getByRole("link", { name: "Outra" })).toHaveAttribute("href", "/admin/superficies?concessao=44444444-4444-4444-4444-444444444444");
    expect(painelMock).not.toHaveBeenCalled();
  });

  it("com uma única concessão abre direto: título, cartões e estado vazio", async () => {
    await abrir();
    expect(screen.getByRole("heading", { level: 1, name: "Superfícies topográficas" })).toBeInTheDocument();
    expect(painelMock).toHaveBeenCalledWith(ID, TENANT);
    expect(screen.getByText("Superfícies")).toBeInTheDocument();
    expect(screen.getByText(/carga é feita por comando/i)).toBeInTheDocument();
  });

  it("com dados mostra a tabela", async () => {
    painelMock.mockResolvedValue({
      ...painelVazio,
      superficies: [{
        id: "s1", tipo: "primitivo", nome: "Terreno primitivo", versao: 1, estado: "publicada", anulada: false, anuladaEm: null, anuladaPor: null, anuladaMotivo: null, fuso: "24 S",
        datumVertical: "Altitude de teste", dtLevantamento: null, arquivosCompletos: 1, arquivosEmCarga: 0, pontosGravados: 10, bytesBlocos: 100, arquivos: [],
      }],
    });
    await abrir();
    expect(screen.getByTestId("superficies-tabela")).toBeInTheDocument();
  });

  it("o administrador vê o botão Descartar no arquivo em carga (mesma permissão da action)", async () => {
    painelMock.mockResolvedValue({
      ...painelVazio,
      superficies: [{
        id: "s1", tipo: "primitivo", nome: "Terreno primitivo", versao: 1, estado: "em_carga", anulada: false, anuladaEm: null, anuladaPor: null, anuladaMotivo: null, fuso: "24 S",
        datumVertical: "Altitude de teste", dtLevantamento: null, arquivosCompletos: 0, arquivosEmCarga: 1, pontosGravados: 5, bytesBlocos: 100,
        arquivos: [{ id: "a1", nome: "parado.xml", dtLevantamento: null, fase: "blocos", pontosEsperados: 10, pontosGravados: 5, blocosGravados: 1, abertoPor: null, criadoEm: "2026-02-01T15:00:00Z", objetoConferidoEm: null }],
      }],
    });
    await abrir();
    fireEvent.click(screen.getByRole("button", { name: /^Arquivos de / }));
    expect(screen.getByTestId("descartar-a1")).toBeInTheDocument();
  });

  it("o administrador da plataforma abre a tela, mas não vê o botão Descartar (o banco só aceita o administrador do cliente)", async () => {
    autorizarMock.mockResolvedValue({ isTenantAdmin: false, isPlatformAdmin: true, tenantId: TENANT });
    painelMock.mockResolvedValue({
      ...painelVazio,
      superficies: [{
        id: "s1", tipo: "primitivo", nome: "Terreno primitivo", versao: 1, estado: "em_carga", anulada: false, anuladaEm: null, anuladaPor: null, anuladaMotivo: null, fuso: "24 S",
        datumVertical: "Altitude de teste", dtLevantamento: null, arquivosCompletos: 0, arquivosEmCarga: 1, pontosGravados: 5, bytesBlocos: 100,
        arquivos: [{ id: "a1", nome: "parado.xml", dtLevantamento: null, fase: "blocos", pontosEsperados: 10, pontosGravados: 5, blocosGravados: 1, abertoPor: null, criadoEm: "2026-02-01T15:00:00Z", objetoConferidoEm: null }],
      }],
    });
    await abrir();
    expect(screen.getByTestId("superficies-tabela")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /^Arquivos de / }));
    expect(screen.getByText("parado.xml")).toBeInTheDocument();
    expect(screen.queryByTestId("descartar-a1")).toBeNull();
  });

  it("o administrador do cliente vê o botão Medir arquivo, com os tetos da tela", async () => {
    painelMock.mockResolvedValue({ ...painelVazio, cliente: { ...painelVazio.cliente, pontosEsperados: 50_000_000 } });
    await abrir();
    expect(screen.getByRole("button", { name: /medir arquivo/i })).toBeInTheDocument();
    expect(screen.getByText(/use um computador/i)).toBeInTheDocument();
  });

  it("o administrador da plataforma não vê o botão Medir arquivo", async () => {
    autorizarMock.mockResolvedValue({ isTenantAdmin: false, isPlatformAdmin: true, tenantId: TENANT });
    await abrir();
    expect(screen.queryByRole("button", { name: /medir arquivo/i })).toBeNull();
    expect(screen.queryByText(/use um computador/i)).toBeNull();
  });

  it("id forjado na URL é ignorado", async () => {
    projetosMock.mockResolvedValue([
      { id: ID, nome: "A" },
      { id: "44444444-4444-4444-4444-444444444444", nome: "B" },
    ]);
    await abrir("55555555-5555-5555-5555-555555555555");
    expect(painelMock).not.toHaveBeenCalled();
    expect(screen.getByRole("link", { name: "A" })).toBeInTheDocument();
  });

  it("falha na leitura mostra erro em palavras, não tela vazia", async () => {
    painelMock.mockRejectedValue(new Error("x"));
    await abrir();
    expect(screen.getByText("Falha na leitura")).toBeInTheDocument();
    expect(screen.queryByText(/carga é feita por comando/i)).toBeNull();
  });
});
