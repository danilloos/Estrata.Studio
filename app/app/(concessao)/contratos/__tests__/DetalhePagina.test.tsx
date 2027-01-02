import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, within } from "@testing-library/react";

/**
 * Página /contratos/[id]: dados do contrato, serviços com o preço vigente e o histórico de preços de cada um, com a data-base.
 * A pessoa da empresa lê e não vê botão de escrita. Falha de leitura mostra ErrorState.
 */
const h = vi.hoisted(() => ({ ve: true, escreve: true, detalhe: null as unknown, falha: false, obter: vi.fn() }));

vi.mock("@/lib/auth", () => ({
  requireUser: async () => ({ id: "u1" }),
  podeVerContratos: async () => h.ve,
  podeVerPreco: async () => h.escreve,
}));
vi.mock("@/lib/contratos/queries", () => ({
  obterContrato: async (...a: unknown[]) => {
    h.obter(...a);
    if (h.falha) throw new Error("obterContrato");
    return h.detalhe;
  },
  listarEmpresas: async () => [{ id: "e1", tipo: "empreiteira", nome: "TESTE Empreiteira Alfa" }],
}));
vi.mock("@/lib/contratos/actions", () => ({
  salvarContratoAction: vi.fn(),
  salvarServicoAction: vi.fn(),
  novoPrecoAction: vi.fn(),
  encerrarContratoAction: vi.fn(),
  analisarServicosAction: vi.fn(),
  importarServicosAction: vi.fn(),
}));
vi.mock("next/navigation", () => ({
  useRouter: () => ({ refresh: vi.fn(), push: vi.fn() }),
  usePathname: () => "/contratos/c1",
  useSearchParams: () => new URLSearchParams(),
  notFound: () => {
    throw new Error("NEXT_NOT_FOUND");
  },
}));

import DetalhePagina from "../[id]/page";

const ID = "00000000-0000-0000-0000-0000000000c1";

const DETALHE = {
  contrato: {
    id: ID,
    projeto_id: "p1",
    numero: "TESTE-001",
    objeto: "Objeto inventado para teste",
    empreiteira_id: "e1",
    usina_id: null,
    vig_ini: "2027-01-01",
    vig_fim: "2099-12-31",
    data_base: "2027-01-01",
    encerrado_em: null,
    encerrado_motivo: null,
  },
  servicos: [
    {
      id: "s1",
      codigo: "S-01",
      aditivo: null,
      descricao: "Serviço de teste um",
      unidade: "m2",
      quantidade: 100,
      preco: 12.5,
      data_base: "2027-06-01",
      precos: [
        { data_base: "2027-06-01", preco: 12.5 },
        { data_base: "2027-01-01", preco: 10.25 },
      ],
    },
    {
      id: "s2",
      codigo: "S-01",
      aditivo: "Aditivo 1",
      descricao: "Aditivo do serviço um",
      unidade: "m2",
      quantidade: 40,
      preco: 10.25,
      data_base: "2027-01-01",
      precos: [{ data_base: "2027-01-01", preco: 10.25 }],
    },
    { id: "s3", codigo: "S-02", aditivo: null, descricao: "Serviço sem preço ainda", unidade: "vb", quantidade: 1, preco: null, data_base: null, precos: [] },
  ],
};

async function abrir() {
  return render(await DetalhePagina({ params: Promise.resolve({ id: ID }) }));
}

beforeEach(() => {
  vi.clearAllMocks();
  h.ve = true;
  h.escreve = true;
  h.detalhe = DETALHE;
  h.falha = false;
});

describe("página /contratos/[id]", () => {
  it("mostra os dados do contrato, a empresa e a data-base", async () => {
    await abrir();
    expect(screen.getByRole("heading", { level: 1, name: /TESTE-001/ })).toBeInTheDocument();
    expect(screen.getByText("TESTE Empreiteira Alfa")).toBeInTheDocument();
    expect(screen.getByText("Objeto inventado para teste")).toBeInTheDocument();
    expect(screen.getByText("01/01/2027 a 31/12/2099")).toBeInTheDocument();
  });

  it("contrato de empresa removida mostra 'Empresa removida', não '—'", async () => {
    h.detalhe = { ...DETALHE, contrato: { ...DETALHE.contrato, empreiteira_id: "e-apagada" } };
    await abrir();
    expect(screen.getByText("Empresa removida")).toBeInTheDocument();
  });

  it("detalhe mostra histórico de preços do serviço, com a data-base de cada um", async () => {
    await abrir();
    const historico = screen.getAllByRole("list", { name: /histórico de preços/i })[0];
    const itens = within(historico).getAllByRole("listitem").map((li) => li.textContent);
    expect(itens).toEqual(["01/06/2027: R$ 12,50", "01/01/2027: R$ 10,25"]);
  });

  it("o serviço aditivo aparece como linha própria, com o aditivo identificado", async () => {
    await abrir();
    const linhas = screen.getAllByRole("row", { name: /S-01/ });
    expect(linhas).toHaveLength(2);
    expect(within(linhas[1]).getByText("Aditivo 1")).toBeInTheDocument();
  });

  it('serviço sem preço mostra "sem preço"; o total soma só os que têm preço', async () => {
    await abrir();
    const sem = screen.getByRole("row", { name: /S-02/ });
    expect(within(sem).getByText("sem preço")).toBeInTheDocument();
    // 100 × 12,50 + 40 × 10,25 = 1.660,00
    expect(screen.getByText("R$ 1.660,00")).toBeInTheDocument();
  });

  it("quem escreve vê Novo serviço, Importar planilha, Novo preço, Editar e Encerrar", async () => {
    await abrir();
    for (const nome of [/novo serviço/i, /importar planilha/i, /novo preço/i, /editar contrato/i, /encerrar contrato/i]) {
      expect(screen.getByRole("button", { name: nome })).toBeInTheDocument();
    }
  });

  it("a pessoa da empresa lê o contrato e não vê botão de escrita", async () => {
    h.escreve = false;
    await abrir();
    expect(screen.getByRole("heading", { level: 1, name: /TESTE-001/ })).toBeInTheDocument();
    expect(screen.queryByRole("button")).toBeNull();
  });

  it("contrato encerrado não tem botão de escrita e mostra o motivo", async () => {
    h.detalhe = { ...DETALHE, contrato: { ...DETALHE.contrato, encerrado_em: "2027-02-01T10:00:00Z", encerrado_motivo: "Fim da obra" } };
    await abrir();
    expect(screen.getByText(/Fim da obra/)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /novo serviço|importar planilha|novo preço|encerrar contrato/i })).toBeNull();
  });

  it("quem não vê preço nem tem empresa é recusado antes de ler o contrato", async () => {
    h.ve = false;
    await abrir();
    expect(h.obter).not.toHaveBeenCalled();
    expect(screen.getByRole("alert")).toHaveTextContent(/não dá acesso a contratos/i);
  });

  it("erro de leitura mostra ErrorState", async () => {
    h.falha = true;
    await abrir();
    expect(document.querySelector("[data-error-state]")).not.toBeNull();
    expect(screen.queryByRole("table")).toBeNull();
  });

  it("contrato que não existe (ou que a RLS esconde) dá 404", async () => {
    h.detalhe = null;
    await expect(abrir()).rejects.toThrow("NEXT_NOT_FOUND");
  });
});
