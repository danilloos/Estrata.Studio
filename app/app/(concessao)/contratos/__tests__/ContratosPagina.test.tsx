import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, within } from "@testing-library/react";

/**
 * Página /contratos: número, empresa, validade, situação e valor total. Quem não vê preço nem tem empresa recebe a recusa
 * antes de qualquer leitura; falha de leitura mostra ErrorState, nunca lista vazia. Quem escreve na concessão vê "Novo contrato".
 */
const h = vi.hoisted(() => ({
  projetoId: "p1" as string | null,
  cookie: "o1",
  obraAtiva: true,
  ve: true,
  escreve: true,
  contratos: [] as unknown[],
  empresas: [] as unknown[],
  falha: false,
  listar: vi.fn(),
}));

vi.mock("@/lib/auth", () => ({
  requireUser: async () => ({ id: "u1" }),
  getActiveObraId: async () => (h.obraAtiva ? h.cookie : null),
  // Mesma fonte do layout: só vale a obra do cookie que está entre as acessíveis.
  listAccessibleObras: async () => (h.projetoId ? [{ id: "o1", projeto_id: h.projetoId }] : []),
  podeVerContratos: async () => h.ve,
  podeVerPreco: async () => h.escreve,
}));
vi.mock("@/lib/contratos/queries", () => ({
  listarContratos: async (...a: unknown[]) => {
    h.listar(...a);
    if (h.falha) throw new Error("listarContratos");
    return h.contratos;
  },
  listarEmpresas: async () => h.empresas,
}));
vi.mock("@/lib/contratos/actions", () => ({ salvarContratoAction: vi.fn() }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: vi.fn(), push: vi.fn() }), usePathname: () => "/contratos", useSearchParams: () => new URLSearchParams() }));

import ContratosPagina from "../page";

const SERVICOS = [
  { quantidade: 100, preco: 10.5 },
  { quantidade: 2.5, preco: 400 },
];
const base = { projeto_id: "p1", objeto: null, usina_id: null, data_base: "2027-01-01", encerrado_em: null, encerrado_motivo: null, servicos: SERVICOS };
const CONTRATOS = [
  { ...base, id: "c1", numero: "TESTE-001", empreiteira_id: "e1", vig_ini: "2027-01-01", vig_fim: "2099-12-31" },
  { ...base, id: "c2", numero: "TESTE-002", empreiteira_id: "e1", vig_ini: "2020-01-01", vig_fim: "2027-03-31" },
  { ...base, id: "c3", numero: "TESTE-003", empreiteira_id: null, usina_id: "u9", vig_ini: "2020-01-01", vig_fim: "2020-12-31", servicos: [] },
  { ...base, id: "c4", numero: "TESTE-004", empreiteira_id: "e1", vig_ini: "2020-01-01", vig_fim: "2099-12-31", encerrado_em: "2027-01-15T10:00:00Z", encerrado_motivo: "Fim da obra" },
];

async function abrir() {
  return render(await ContratosPagina());
}

beforeEach(() => {
  vi.clearAllMocks();
  // Só o relógio: a situação do contrato depende de "hoje".
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2027-03-10T15:00:00Z"));
  h.projetoId = "p1";
  h.cookie = "o1";
  h.obraAtiva = true;
  h.ve = true;
  h.escreve = true;
  h.contratos = CONTRATOS;
  h.empresas = [
    { id: "e1", tipo: "empreiteira", nome: "TESTE Empreiteira Alfa" },
    { id: "u9", tipo: "usina", nome: "TESTE Usina Beta" },
  ];
  h.falha = false;
});

afterEach(() => vi.useRealTimers());

describe("página /contratos", () => {
  it("lista mostra número, empresa, validade e situação", async () => {
    await abrir();
    expect(screen.getByRole("heading", { level: 1, name: "Contratos" })).toBeInTheDocument();
    const linha = (n: string) => screen.getByRole("row", { name: new RegExp(n) });

    const vigente = linha("TESTE-001");
    expect(within(vigente).getByRole("link", { name: "TESTE-001" })).toHaveAttribute("href", "/contratos/c1");
    expect(within(vigente).getByText("TESTE Empreiteira Alfa")).toBeInTheDocument();
    expect(within(vigente).getByText("01/01/2027 a 31/12/2099")).toBeInTheDocument();
    expect(within(vigente).getByText("Vigente")).toBeInTheDocument();
    expect(within(vigente).getByText("R$ 2.050,00")).toBeInTheDocument();

    expect(within(linha("TESTE-002")).getByText("Vence em até 60 dias")).toBeInTheDocument();
    expect(within(linha("TESTE-003")).getByText("TESTE Usina Beta")).toBeInTheDocument();
    expect(within(linha("TESTE-003")).getByText("Vencido")).toBeInTheDocument();
    expect(within(linha("TESTE-004")).getByText("Encerrado")).toBeInTheDocument();
  });

  it("contrato sem serviço com preço mostra 'sem preço' no lugar do valor", async () => {
    await abrir();
    expect(within(screen.getByRole("row", { name: /TESTE-003/ })).getByText("sem preço")).toBeInTheDocument();
  });

  it("operador abre a lista por endereço direto: recusa antes de chamar o banco", async () => {
    h.ve = false;
    await abrir();
    expect(h.listar).not.toHaveBeenCalled();
    expect(screen.getByRole("alert")).toHaveTextContent(/não dá acesso a contratos/i);
    expect(screen.queryByRole("table")).toBeNull();
  });

  it("erro de leitura mostra ErrorState", async () => {
    h.falha = true;
    await abrir();
    expect(document.querySelector("[data-error-state]")).not.toBeNull();
    expect(screen.queryByText(/nenhum contrato/i)).toBeNull();
    expect(screen.queryByRole("table")).toBeNull();
  });

  it("lista vazia diz que não há contrato", async () => {
    h.contratos = [];
    await abrir();
    expect(screen.getByText(/nenhum contrato/i)).toBeInTheDocument();
  });

  it("quem escreve na concessão vê 'Novo contrato'; a pessoa da empresa, só leitura", async () => {
    await abrir();
    expect(screen.getByRole("button", { name: /novo contrato/i })).toBeInTheDocument();
  });

  it("sem permissão de escrita não há botão de cadastro", async () => {
    h.escreve = false;
    await abrir();
    expect(screen.queryByRole("button", { name: /novo contrato/i })).toBeNull();
    expect(screen.getByRole("table")).toBeInTheDocument();
  });

  it("a pessoa da empresa sem obra ativa lê os contratos dela, sem cadastro", async () => {
    h.obraAtiva = false;
    h.projetoId = null;
    h.escreve = false;
    await abrir();
    expect(h.listar).toHaveBeenCalledWith(null);
    expect(screen.queryByRole("button", { name: /novo contrato/i })).toBeNull();
  });

  // M-3: a pessoa da empresa vê todos os contratos que pode ler, com ou sem obra ativa.
  it("a pessoa da empresa com obra ativa também lê todos os contratos dela (sem filtro de concessão)", async () => {
    h.escreve = false;
    await abrir();
    expect(h.listar).toHaveBeenCalledWith(null);
  });

  it("administrador ou gestor com obra ativa segue filtrado pela concessão da obra", async () => {
    await abrir();
    expect(h.listar).toHaveBeenCalledWith("p1");
    expect(screen.getByRole("button", { name: /novo contrato/i })).toBeInTheDocument();
  });

  // M-4: cookie velho (obra que a pessoa não alcança mais) = sem obra ativa.
  it("cookie de obra fora das acessíveis age como sem obra ativa: sem filtro e sem botão de cadastro", async () => {
    h.projetoId = null; // o layout não acha a obra do cookie entre as acessíveis
    h.cookie = "o-velha";
    await abrir();
    expect(h.listar).toHaveBeenCalledWith(null);
    expect(screen.queryByRole("button", { name: /novo contrato/i })).toBeNull();
  });

  // M-8: empresa removida não aparece na lista de empresas (RLS/filtro), mas o contrato ainda aponta para ela.
  it("contrato de empresa removida mostra 'Empresa removida', não '—'", async () => {
    h.contratos = [{ ...CONTRATOS[0], id: "c9", numero: "TESTE-009", empreiteira_id: "e-apagada" }];
    await abrir();
    expect(within(screen.getByRole("row", { name: /TESTE-009/ })).getByText("Empresa removida")).toBeInTheDocument();
  });
});
