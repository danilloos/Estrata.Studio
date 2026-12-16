import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen } from "@testing-library/react";

const h = vi.hoisted(() => ({ apontar: vi.fn(), conferir: vi.fn(), desde: vi.fn(), anteriores: vi.fn(), periodos: vi.fn() }));
vi.mock("@/lib/auth", () => ({
  requireUser: async () => ({ id: "u" }),
  requireActiveObra: async () => "o-1",
  podeApontar: h.apontar,
  podeConferirDescarga: h.conferir,
}));
vi.mock("@/lib/carga/queries", () => ({ listTermometrosVigentes: async () => [] }));
vi.mock("@/lib/descarga/queries", () => ({
  listTrechosDaObra: async () => [],
  listAplicacoesAbertas: async () => [],
  listAplicacoesParaFechar: h.anteriores,
  listDescargasDesde: h.desde,
  listPendenciasDescarga: async () => [],
  ultimoUsoDoApontador: async () => null,
  marcaDaObra: async () => ({ logo: { tipo: "texto", texto: "C" }, concessao: "C" }),
}));
vi.mock("@/lib/trecho/aplicacao/queries", () => ({ listPeriodosParaAplicacao: h.periodos }));
vi.mock("../DescargaForm", () => ({ DescargaForm: ({ periodos }: { periodos?: unknown[] }) => <div data-testid="form-stub" data-periodos={periodos?.length ?? 0} /> }));
vi.mock("../DescargasLista", () => ({ DescargasLista: () => <div data-testid="lista-stub" /> }));
vi.mock("../AplicacoesDoDia", () => ({
  AplicacoesDoDia: ({ anteriores }: { anteriores?: unknown[] }) => <div data-testid="aplicacoes-stub" data-anteriores={anteriores?.length ?? 0} />,
}));

import DescargaPage from "../page";

beforeEach(() => {
  for (const f of Object.values(h)) f.mockReset();
  h.desde.mockResolvedValue([]);
  h.anteriores.mockResolvedValue([]);
  h.periodos.mockResolvedValue([]);
});

describe("/descarga", () => {
  it("sem apontar nem conferir: mensagem, sem formulário (permissão pela obra ativa)", async () => {
    h.apontar.mockResolvedValue(false);
    h.conferir.mockResolvedValue(false);
    render(await DescargaPage());
    expect(screen.getByTestId("descarga-sem-permissao")).toBeInTheDocument();
    expect(h.apontar).toHaveBeenCalledWith("o-1");
  });

  it("gestor que só confere vê a lista, sem o formulário; o dia começa às 00:00 de Brasília", async () => {
    h.apontar.mockResolvedValue(false);
    h.conferir.mockResolvedValue(true);
    render(await DescargaPage());
    expect(screen.queryByTestId("form-stub")).toBeNull();
    expect(screen.getByTestId("lista-stub")).toBeInTheDocument();
    expect(h.desde.mock.calls[0][1]).toMatch(/^\d{4}-\d{2}-\d{2}T00:00:00-03:00$/);
  });

  it("apontador vê o formulário", async () => {
    h.apontar.mockResolvedValue(true);
    h.conferir.mockResolvedValue(false);
    render(await DescargaPage());
    expect(screen.getByTestId("form-stub")).toBeInTheDocument();
    expect(screen.getByTestId("aplicacoes-stub")).toBeInTheDocument();
  });

  it("T-272 F8: carrega os períodos da obra e passa ao formulário", async () => {
    h.apontar.mockResolvedValue(true);
    h.conferir.mockResolvedValue(false);
    h.periodos.mockResolvedValue([{ id: "p1" }, { id: "p2" }]);
    render(await DescargaPage());
    expect(h.periodos).toHaveBeenCalledWith("o-1");
    expect(screen.getByTestId("form-stub")).toHaveAttribute("data-periodos", "2");
  });

  it("6c: passa as abertas de dias anteriores (antes de hoje) para o destaque", async () => {
    h.apontar.mockResolvedValue(true);
    h.conferir.mockResolvedValue(true);
    h.anteriores.mockResolvedValue([{ id: "a-0" }]);
    render(await DescargaPage());
    expect(h.anteriores).toHaveBeenCalledWith("o-1", expect.stringMatching(/^\d{4}-\d{2}-\d{2}$/));
    expect(screen.getByTestId("aplicacoes-stub")).toHaveAttribute("data-anteriores", "1");
  });
});
