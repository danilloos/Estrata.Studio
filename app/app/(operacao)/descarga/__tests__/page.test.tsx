import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen } from "@testing-library/react";

const h = vi.hoisted(() => ({ apontar: vi.fn(), conferir: vi.fn(), desde: vi.fn(), anteriores: vi.fn(), periodos: vi.fn(), abertas: vi.fn(), fechar: vi.fn() }));
vi.mock("@/lib/auth", () => ({
  requireUser: async () => ({ id: "u" }),
  requireActiveObra: async () => "o-1",
  podeApontar: h.apontar,
  podeConferirDescarga: h.conferir,
  podeFecharAplicacao: h.fechar,
}));
vi.mock("@/lib/carga/queries", () => ({ listTermometrosVigentes: async () => [] }));
vi.mock("@/lib/descarga/queries", () => ({
  listTrechosDaObra: async () => [],
  listAplicacoesAbertas: h.abertas,
  listAplicacoesParaFechar: h.anteriores,
  listDescargasDesde: h.desde,
  listPendenciasDescarga: async () => [],
  ultimoUsoDoApontador: async () => null,
  marcaDaObra: async () => ({ logo: { tipo: "texto", texto: "C" }, concessao: "C" }),
}));
vi.mock("@/lib/trecho/aplicacao/queries", () => ({ listPeriodosParaAplicacao: h.periodos }));
vi.mock("../DescargaForm", () => ({
  DescargaForm: ({ periodos, aplicacoes }: { periodos?: unknown[]; aplicacoes?: { id: string }[] }) => (
    <div data-testid="form-stub" data-periodos={periodos?.length ?? 0} data-aplicacoes={(aplicacoes ?? []).map((a) => a.id).join(",")} />
  ),
}));
vi.mock("../DescargasLista", () => ({ DescargasLista: () => <div data-testid="lista-stub" /> }));
vi.mock("../AplicacoesDoDia", () => ({
  AplicacoesDoDia: ({ aplicacoes, anteriores, agora }: { aplicacoes?: { id: string; podeFechar?: boolean }[]; anteriores?: { id: string; podeFechar?: boolean }[]; agora?: string }) => (
    <div data-testid="aplicacoes-stub" data-anteriores={anteriores?.length ?? 0} data-anteriores-ids={(anteriores ?? []).map((a) => a.id).join(",")}
      data-pode-fechar={[...(anteriores ?? []), ...(aplicacoes ?? [])].map((a) => `${a.id}:${a.podeFechar}`).join(",")}
      data-aplicacoes={(aplicacoes ?? []).map((a) => a.id).join(",")} data-agora={agora ?? ""} />
  ),
}));

vi.mock("@/lib/cadastro/pendentes", () => ({ cadastrosPendentes: async () => [] }));

import DescargaPage from "../page";

beforeEach(() => {
  for (const f of Object.values(h)) f.mockReset();
  h.desde.mockResolvedValue([]);
  h.anteriores.mockResolvedValue([]);
  h.abertas.mockResolvedValue([]);
  h.periodos.mockResolvedValue([]);
  h.fechar.mockResolvedValue(true);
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

  it("0204 (P6): cada aplicação aberta leva podeFechar, decidido por podeFecharAplicacao (a mesma função da action)", async () => {
    h.apontar.mockResolvedValue(true);
    h.conferir.mockResolvedValue(false);
    h.abertas.mockResolvedValue([{ id: "minha", criadoPor: "u" }, { id: "alheia", criadoPor: "x" }]);
    h.fechar.mockImplementation(async (id: string) => id === "minha");
    render(await DescargaPage());
    expect(h.fechar).toHaveBeenCalledWith("alheia");
    expect(screen.getByTestId("aplicacoes-stub")).toHaveAttribute("data-pode-fechar", "minha:true,alheia:false");
  });

  it("T-272 F8: carrega os períodos da obra e passa ao formulário", async () => {
    h.apontar.mockResolvedValue(true);
    h.conferir.mockResolvedValue(false);
    h.periodos.mockResolvedValue([{ id: "p1" }, { id: "p2" }]);
    render(await DescargaPage());
    expect(h.periodos).toHaveBeenCalledWith("o-1");
    expect(screen.getByTestId("form-stub")).toHaveAttribute("data-periodos", "2");
  });

  // Adaptado na fatia 4: a abertas de outro mês (não somam; só fecham) seguem em `anteriores`; o item de teste agora
  // traz a data (antes bastava `{ id }`, o que a regra nova trata como "de hoje").
  it("6c: passa as abertas de outro mês (antes de hoje, fora do período) para a lista de só fechar", async () => {
    h.apontar.mockResolvedValue(true);
    h.conferir.mockResolvedValue(true);
    h.anteriores.mockResolvedValue([{ id: "a-0", data: "2020-01-15", criadoPor: "u" }]);
    render(await DescargaPage());
    expect(h.anteriores).toHaveBeenCalledWith("o-1", expect.stringMatching(/^\d{4}-\d{2}-\d{2}$/));
    expect(screen.getByTestId("aplicacoes-stub")).toHaveAttribute("data-anteriores", "1");
  });

  describe("fatia 4 (DECISÃO-223): descarga entra em aplicação aberta de outro dia do mesmo período", () => {
    beforeEach(() => {
      vi.useFakeTimers({ toFake: ["Date"] });
      vi.setSystemTime(new Date("2026-12-16T15:00:00-03:00"));
    });
    afterEach(() => vi.useRealTimers());

    const ap = (id: string, data: string, criadoPor: string) => ({ id, data, criadoPor, abertaEm: `${data}T10:00:00-03:00` });

    it("o formulário recebe as de hoje e as de dias anteriores do mesmo mês SÓ do próprio apontador; o resto só fecha", async () => {
      h.apontar.mockResolvedValue(true);
      h.conferir.mockResolvedValue(false);
      h.abertas.mockResolvedValue([ap("hoje-outro", "2026-12-16", "x"), ap("hoje-meu", "2026-12-16", "u")]);
      h.anteriores.mockResolvedValue([
        ap("mes-passado-meu", "2026-11-30", "u"),
        ap("ontem-outro", "2026-12-15", "x"),
        ap("ontem-meu", "2026-12-15", "u"),
      ]);
      render(await DescargaPage());
      expect(screen.getByTestId("form-stub")).toHaveAttribute("data-aplicacoes", "ontem-meu,hoje-outro,hoje-meu");
      const lista = screen.getByTestId("aplicacoes-stub");
      expect(lista).toHaveAttribute("data-aplicacoes", "ontem-meu,hoje-outro,hoje-meu");
      expect(lista).toHaveAttribute("data-anteriores-ids", "mes-passado-meu,ontem-outro");
    });

    it("passa o 'agora' do servidor (texto ISO) para a regra de 12 horas, sem depender do relógio do aparelho", async () => {
      h.apontar.mockResolvedValue(true);
      h.conferir.mockResolvedValue(false);
      render(await DescargaPage());
      expect(new Date(screen.getByTestId("aplicacoes-stub").getAttribute("data-agora")!).toISOString()).toBe("2026-12-16T18:00:00.000Z");
    });
  });
});
