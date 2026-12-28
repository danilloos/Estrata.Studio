// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from "vitest";

const listNcs = vi.fn(async (_filtro: unknown) => []);
const contarNcsCanceladas = vi.fn(async (_filtro: unknown) => 0);

vi.mock("@/lib/auth", () => ({
  exigirVerRelatorios: vi.fn(async () => undefined),
  getActiveObraContext: vi.fn(async () => ({ obraId: "obra-ativa" })),
  podeContestarNc: vi.fn(async () => false),
  podeGerirNc: vi.fn(async () => false),
  podeMoverNc: vi.fn(async () => false),
  requireUser: vi.fn(async () => ({ id: "u-1" })),
}));
vi.mock("@/lib/tarefa/nc/queries", () => ({
  listNcs: (f: unknown) => listNcs(f),
  contarConversaNc: vi.fn(async () => new Map()),
  contarNcsCanceladas: (f: unknown) => contarNcsCanceladas(f),
  contarOutrosDecisoresNc: vi.fn(),
  listFichasReprovadasSemNc: vi.fn(),
  listPedidosCancelamentoNc: vi.fn(async () => new Map()),
  listRepeticoesNc: vi.fn(async () => new Map()),
  listContestacoesNc: vi.fn(async () => new Map()),
}));
vi.mock("@/lib/tarefa/queries", () => ({ listMembrosObra: vi.fn(async () => []) }));
vi.mock("../actions", () => ({
  abrirNcAction: vi.fn(),
  contestarNcAction: vi.fn(),
  conversaNcAction: vi.fn(),
  decidirCancelamentoNcAction: vi.fn(),
  linhaDoTempoNcAction: vi.fn(),
  moverNcAction: vi.fn(),
  ocorrenciasNcAction: vi.fn(),
  pedirCancelamentoNcAction: vi.fn(),
  repetirEnsaioNcAction: vi.fn(),
  responderContestacaoNcAction: vi.fn(),
  retirarCancelamentoNcAction: vi.fn(),
  salvarNcAction: vi.fn(),
  transferirResponsavelNcAction: vi.fn(),
}));
vi.mock("../NcBoard", () => ({ NcBoard: () => null }));
vi.mock("../NcFormPanel", () => ({ NcFormPanel: () => null }));
vi.mock("../FichasSemNc", () => ({ FichasSemNc: () => null }));

import { renderToStaticMarkup } from "react-dom/server";
import NcPage from "../page";

const abrir = (sp: Record<string, string>) => NcPage({ searchParams: Promise.resolve(sp) });

describe("/nc: alcance da lista", () => {
  beforeEach(() => vi.clearAllMocks());

  it("link de uma NC (e-mail, tarefa, NC duplicada) procura em todas as obras e nas canceladas", async () => {
    await abrir({ nc: "nc-de-outra-obra" });
    expect(listNcs).toHaveBeenCalledWith({ obraId: null, incluirCanceladas: true });
  });

  it("o topo diz quantas foram canceladas no mês e leva à lista", async () => {
    contarNcsCanceladas.mockImplementation(async (f: unknown) => ((f as { desde?: string }).desde ? 2 : 9));
    const html = renderToStaticMarkup(await abrir({}));
    expect(html).toMatch(/<a[^>]*href="\/nc\?canceladas=1"[^>]*>2 canceladas neste mês<\/a>/);
    expect(contarNcsCanceladas).toHaveBeenCalledWith({ obraId: "obra-ativa", desde: expect.stringMatching(/^\d{4}-\d{2}-01T00:00:00-03:00$/) });
  });

  it("sem link de NC fica na obra ativa e sem as canceladas", async () => {
    await abrir({});
    expect(listNcs).toHaveBeenCalledWith({ obraId: "obra-ativa", incluirCanceladas: false });
  });
});
