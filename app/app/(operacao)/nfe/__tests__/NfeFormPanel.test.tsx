import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { NfeFormPanel, type NfeFormPanelProps } from "../NfeFormPanel";
import { msgSemPedidoEmAberto } from "@/lib/nfe/schema";

// Mock da Server Action createNfeAction — capturamos FormData.
const createNfeActionMock = vi.fn();
vi.mock("../actions", () => ({
  createNfeAction: (prev: unknown, formData: FormData) =>
    createNfeActionMock(prev, formData),
}));

const FORN_ID = "11111111-1111-1111-1111-111111111111";
const OUTRO_FORN_ID = "11111111-1111-1111-1111-111111111112";
const PED_ID = "550e8400-e29b-41d4-a716-446655440000";
const PED2_ID = "550e8400-e29b-41d4-a716-446655440001";
const PED_OUTRO_ID = "550e8400-e29b-41d4-a716-446655440002";
const USINA_ID = "33333333-3333-3333-3333-333333333333";
const OUTRA_USINA_ID = "44444444-4444-4444-4444-444444444444";
const LIG_ID = "55555555-5555-5555-5555-555555555555";

const FORNECEDORES = [
  { id: FORN_ID, nome: "Petrobras", cnpj: null },
  { id: OUTRO_FORN_ID, nome: "Outro Fornecedor", cnpj: null },
];
const LOCAIS = [{ id: "22222222-2222-2222-2222-222222222222", nome: "Usina 1" }];

/** Pedido em aberto, como `lerPedidosEmAberto` devolve. */
function pedido(o: Record<string, unknown> = {}) {
  return {
    id: PED_ID,
    numero: 7,
    obraId: "obra-1",
    fornecedorId: FORN_ID,
    fornecedorNome: "Petrobras",
    usinaId: USINA_ID,
    usinaNome: "Usina Central",
    liganteId: LIG_ID,
    liganteNome: "CAP 50/70",
    quantidadeT: 100,
    recebidoT: 0,
    aCaminhoT: 0,
    faltaT: 100,
    situacao: "pedido",
    aCaminhoSemNota: false,
    ...o,
  } as NfeFormPanelProps["pedidos"][number];
}

const DEFAULT_PROPS: NfeFormPanelProps = {
  fornecedores: FORNECEDORES,
  pedidos: [pedido()],
  locais: LOCAIS,
  defaultOpen: true,
};

function escolherFornecedor(id = FORN_ID) {
  fireEvent.change(screen.getByTestId("nfe-fornecedor_id"), { target: { value: id } });
}

describe("NfeFormPanel", () => {
  beforeEach(() => {
    createNfeActionMock.mockReset();
    createNfeActionMock.mockResolvedValue({ ok: true, nfId: "nf-new" });
  });

  describe("renderização básica", () => {
    it("renderiza FormPanel com título 'Cadastrar nova NF-e'", () => {
      render(<NfeFormPanel {...DEFAULT_PROPS} />);
      expect(screen.getAllByText("Cadastrar nova NF-e")[0]).toBeInTheDocument();
    });

    it("botão 'Salvar rascunho' está presente", () => {
      render(<NfeFormPanel {...DEFAULT_PROPS} />);
      expect(
        screen.getByRole("button", { name: /Salvar rascunho/ })
      ).toBeInTheDocument();
    });

    it("renderiza TipBasic em Pedido e Ensaios anexos", () => {
      render(<NfeFormPanel {...DEFAULT_PROPS} />);
      expect(screen.getAllByText(/Pedido/).length).toBeGreaterThan(0);
      expect(screen.getAllByText(/Ensaios anexos/).length).toBeGreaterThan(0);
    });

    it("não tem mais seletor de ligante nem de usina: os dois vêm do pedido", () => {
      render(<NfeFormPanel {...DEFAULT_PROPS} />);
      expect(screen.queryByTestId("nfe-ligante_id")).not.toBeInTheDocument();
      expect(screen.queryByTestId("nfe-usina_id")).not.toBeInTheDocument();
    });

    it("a lista de fornecedores traz só os que a página mandou (homologados)", () => {
      render(<NfeFormPanel {...DEFAULT_PROPS} />);
      const select = screen.getByTestId("nfe-fornecedor_id") as HTMLSelectElement;
      expect(select.querySelector('option[value=""]')?.textContent).toBe("— Selecionar —");
      expect(Array.from(select.options).map((o) => o.textContent)).toEqual([
        "— Selecionar —",
        "Petrobras",
        "Outro Fornecedor",
      ]);
    });
  });

  describe("fornecedor e pedido", () => {
    it("antes de escolher o fornecedor, pede para escolher e não mostra pedidos", () => {
      render(<NfeFormPanel {...DEFAULT_PROPS} />);
      const select = screen.getByTestId("nfe-pedido_id") as HTMLSelectElement;
      expect(select).toBeDisabled();
      expect(Array.from(select.options).map((o) => o.value)).toEqual([""]);
    });

    it("um pedido em aberto vem escolhido, com usina e ligante travados", async () => {
      render(<NfeFormPanel {...DEFAULT_PROPS} />);
      escolherFornecedor();
      await waitFor(() => {
        expect((screen.getByTestId("nfe-pedido_id") as HTMLSelectElement).value).toBe(PED_ID);
      });
      expect(screen.getByTestId("nfe-usina")).toHaveTextContent("Usina Central");
      expect(screen.getByTestId("nfe-ligante")).toHaveTextContent("CAP 50/70");
    });

    it("vários pedidos: a pessoa escolhe; só os do fornecedor aparecem", async () => {
      const pedidos = [
        pedido(),
        pedido({ id: PED2_ID, numero: 8, liganteNome: "CAP 30/45" }),
        pedido({ id: PED_OUTRO_ID, numero: 9, fornecedorId: OUTRO_FORN_ID, fornecedorNome: "Outro Fornecedor" }),
      ];
      render(<NfeFormPanel {...DEFAULT_PROPS} pedidos={pedidos} />);
      escolherFornecedor();
      const select = screen.getByTestId("nfe-pedido_id") as HTMLSelectElement;
      const valores = Array.from(select.options).map((o) => o.value);
      expect(valores).toEqual(["", PED_ID, PED2_ID]);
      expect(select.value).toBe("");
      expect(screen.queryByTestId("nfe-usina")).not.toBeInTheDocument();

      fireEvent.change(select, { target: { value: PED2_ID } });
      expect(screen.getByTestId("nfe-ligante")).toHaveTextContent("CAP 30/45");
    });

    it("trocar o fornecedor limpa o pedido escolhido", () => {
      const pedidos = [pedido(), pedido({ id: PED2_ID, numero: 8 }), pedido({ id: PED_OUTRO_ID, numero: 9, fornecedorId: OUTRO_FORN_ID })];
      render(<NfeFormPanel {...DEFAULT_PROPS} pedidos={pedidos} />);
      escolherFornecedor();
      fireEvent.change(screen.getByTestId("nfe-pedido_id"), { target: { value: PED2_ID } });
      escolherFornecedor("");
      expect((screen.getByTestId("nfe-pedido_id") as HTMLSelectElement).value).toBe("");
    });

    it("fornecedor sem pedido em aberto mostra a frase e não deixa escolher pedido", () => {
      render(<NfeFormPanel {...DEFAULT_PROPS} pedidos={[]} />);
      escolherFornecedor();
      expect(screen.getByTestId("nfe-sem-pedido")).toHaveTextContent(msgSemPedidoEmAberto("Petrobras"));
      expect(screen.getByTestId("nfe-pedido_id")).toBeDisabled();
    });

    it("erro ao ler os pedidos aparece no lugar da lista", () => {
      render(<NfeFormPanel {...DEFAULT_PROPS} pedidos={[]} pedidosErro="Não foi possível ler os pedidos." />);
      expect(screen.getByTestId("nfe-pedidos-erro")).toHaveTextContent("Não foi possível ler os pedidos.");
    });

    it("pedido com caminhão sem nota mostra o aviso do caminhão", async () => {
      render(<NfeFormPanel {...DEFAULT_PROPS} pedidos={[pedido({ aCaminhoSemNota: true })]} />);
      escolherFornecedor();
      expect(await screen.findByTestId("nfe-aviso-caminhao")).toBeInTheDocument();
    });
  });

  describe("validação client-side (RHF + zod)", () => {
    it("submit com campos vazios mostra erros dos obrigatórios", async () => {
      render(<NfeFormPanel {...DEFAULT_PROPS} />);
      fireEvent.click(screen.getByRole("button", { name: /Salvar rascunho/ }));
      expect(await screen.findByText(/Informe o número da NF-e/)).toBeInTheDocument();
      expect(createNfeActionMock).not.toHaveBeenCalled();
    });

    it("data_nf obrigatória mostra erro", async () => {
      render(<NfeFormPanel {...DEFAULT_PROPS} />);
      fireEvent.change(screen.getByTestId("nfe-numero"), {
        target: { value: "NF-001" },
      });
      fireEvent.click(screen.getByRole("button", { name: /Salvar rascunho/ }));
      expect(await screen.findByText(/Data da NF-e é obrigatória/)).toBeInTheDocument();
    });

    it("quantidade_t = 0 mostra erro 'maior que zero'", async () => {
      render(<NfeFormPanel {...DEFAULT_PROPS} />);
      fireEvent.change(screen.getByTestId("nfe-numero"), {
        target: { value: "NF-001" },
      });
      fireEvent.change(screen.getByTestId("nfe-data_nf"), {
        target: { value: "2026-07-14" },
      });
      escolherFornecedor();
      fireEvent.change(screen.getByTestId("nfe-quantidade_t"), {
        target: { value: "0" },
      });
      fireEvent.click(screen.getByRole("button", { name: /Salvar rascunho/ }));
      expect(
        await screen.findByText(/Quantidade deve ser maior que zero/)
      ).toBeInTheDocument();
    });

    it("pedido não escolhido mostra a frase do pedido", async () => {
      render(<NfeFormPanel {...DEFAULT_PROPS} />);
      fireEvent.change(screen.getByTestId("nfe-numero"), {
        target: { value: "NF-001" },
      });
      fireEvent.change(screen.getByTestId("nfe-data_nf"), {
        target: { value: "2026-07-14" },
      });
      fireEvent.click(screen.getByRole("button", { name: /Salvar rascunho/ }));
      expect(await screen.findByText("Escolha o pedido de ligante desta nota.")).toBeInTheDocument();
      expect(screen.getByText("Escolha o fornecedor.")).toBeInTheDocument();
      expect(createNfeActionMock).not.toHaveBeenCalled();
    });
  });

  describe("aviso de quantidade", () => {
    it("quantidade acima do que falta mostra o aviso e o botão continua ativo", async () => {
      render(<NfeFormPanel {...DEFAULT_PROPS} pedidos={[pedido({ faltaT: 30.5 })]} />);
      escolherFornecedor();
      await waitFor(() => {
        expect((screen.getByTestId("nfe-pedido_id") as HTMLSelectElement).value).toBe(PED_ID);
      });
      fireEvent.change(screen.getByTestId("nfe-quantidade_t"), { target: { value: "40" } });
      expect(await screen.findByTestId("nfe-aviso-quantidade")).toHaveTextContent("30,5");
      expect(screen.getByRole("button", { name: /Salvar rascunho/ })).toBeEnabled();
    });

    it("quantidade dentro do que falta não mostra aviso", async () => {
      render(<NfeFormPanel {...DEFAULT_PROPS} pedidos={[pedido({ faltaT: 30.5 })]} />);
      escolherFornecedor();
      await waitFor(() => {
        expect((screen.getByTestId("nfe-pedido_id") as HTMLSelectElement).value).toBe(PED_ID);
      });
      fireEvent.change(screen.getByTestId("nfe-quantidade_t"), { target: { value: "30" } });
      expect(screen.queryByTestId("nfe-aviso-quantidade")).not.toBeInTheDocument();
    });
  });

  describe("submissão", () => {
    async function fillRequired() {
      fireEvent.change(screen.getByTestId("nfe-numero"), {
        target: { value: "NF-001" },
      });
      fireEvent.change(screen.getByTestId("nfe-data_nf"), {
        target: { value: "2026-07-14" },
      });
      escolherFornecedor();
      await waitFor(() => {
        expect((screen.getByTestId("nfe-pedido_id") as HTMLSelectElement).value).toBe(PED_ID);
      });
      fireEvent.change(screen.getByTestId("nfe-quantidade_t"), {
        target: { value: "19.2" },
      });
    }

    it("chama createNfeAction com FormData quando válido (pedido e fornecedor, sem ligante nem usina)", async () => {
      render(<NfeFormPanel {...DEFAULT_PROPS} />);
      await fillRequired();
      fireEvent.click(screen.getByRole("button", { name: /Salvar rascunho/ }));

      await waitFor(() => {
        expect(createNfeActionMock).toHaveBeenCalledTimes(1);
      });
      const [, formData] = createNfeActionMock.mock.calls[0];
      expect(formData).toBeInstanceOf(FormData);
      expect(formData.get("numero")).toBe("NF-001");
      expect(formData.get("data_nf")).toBe("2026-07-14");
      expect(formData.get("pedido_id")).toBe(PED_ID);
      expect(formData.get("fornecedor_id")).toBe(FORN_ID);
      expect(formData.get("quantidade_t")).toBe("19.2");
      expect(formData.has("ligante_id")).toBe(false);
      expect(formData.has("usina_id")).toBe(false);
    });

    it("em caso de sucesso, mostra mensagem de sucesso", async () => {
      render(<NfeFormPanel {...DEFAULT_PROPS} />);
      await fillRequired();
      fireEvent.click(screen.getByRole("button", { name: /Salvar rascunho/ }));
      expect(await screen.findByTestId("nfe-form-success")).toBeInTheDocument();
    });

    it("em caso de erro de action, mostra alert de erro", async () => {
      createNfeActionMock.mockResolvedValueOnce({
        ok: false,
        error: "Já existe uma NF-e com este número nesta obra.",
      });
      render(<NfeFormPanel {...DEFAULT_PROPS} />);
      await fillRequired();
      fireEvent.click(screen.getByRole("button", { name: /Salvar rascunho/ }));
      expect(await screen.findByTestId("nfe-form-server-error")).toHaveTextContent(
        /Já existe uma NF-e/
      );
    });

    it("em caso de sucesso, limpa campos obrigatórios", async () => {
      render(<NfeFormPanel {...DEFAULT_PROPS} />);
      await fillRequired();
      fireEvent.click(screen.getByRole("button", { name: /Salvar rascunho/ }));
      await waitFor(() => {
        expect(createNfeActionMock).toHaveBeenCalled();
      });
      await waitFor(() => {
        expect(
          (screen.getByTestId("nfe-numero") as HTMLInputElement).value
        ).toBe("");
      });
    });

    it("botão mostra 'Salvando…' durante pending", async () => {
      let resolveAction: (v: unknown) => void = () => {};
      createNfeActionMock.mockReturnValueOnce(
        new Promise((res) => {
          resolveAction = res;
        })
      );
      render(<NfeFormPanel {...DEFAULT_PROPS} />);
      await fillRequired();
      fireEvent.click(screen.getByRole("button", { name: /Salvar rascunho/ }));
      await waitFor(() => {
        expect(
          screen.getByRole("button", { name: /Salvando…/ })
        ).toBeDisabled();
      });
      resolveAction({ ok: true, nfId: "x" });
    });

    it("botão 'Limpar' reseta campos e mensagens", async () => {
      render(<NfeFormPanel {...DEFAULT_PROPS} />);
      fireEvent.change(screen.getByTestId("nfe-numero"), {
        target: { value: "NF-001" },
      });
      fireEvent.click(screen.getByRole("button", { name: /Limpar/ }));
      expect(
        (screen.getByTestId("nfe-numero") as HTMLInputElement).value
      ).toBe("");
    });
  });

  describe("tanque de destino (T-104)", () => {
    const TANQUES = [
      { id: "t-1", codigo: "TQ-01", usina_id: USINA_ID, ligante_id: LIG_ID },
      // Tanque de outro ligante na MESMA usina — não deve aparecer.
      { id: "t-2", codigo: "TQ-02", usina_id: USINA_ID, ligante_id: "outro-ligante" },
      // Tanque do MESMO ligante em outra usina — não deve aparecer.
      { id: "t-3", codigo: "TQ-03", usina_id: OUTRA_USINA_ID, ligante_id: LIG_ID },
    ];

    it("não renderiza o select de tanque sem pedido escolhido", () => {
      render(<NfeFormPanel {...DEFAULT_PROPS} tanques={TANQUES} />);
      expect(screen.queryByTestId("nfe-tanque_id")).not.toBeInTheDocument();
    });

    it("mostra só os tanques da usina+ligante do pedido escolhido", async () => {
      render(<NfeFormPanel {...DEFAULT_PROPS} tanques={TANQUES} />);
      escolherFornecedor();

      const select = (await screen.findByTestId("nfe-tanque_id")) as HTMLSelectElement;
      const options = Array.from(select.options).map((o) => o.textContent);
      expect(options).toContain("TQ-01");
      expect(options).not.toContain("TQ-02");
      expect(options).not.toContain("TQ-03");
    });

    it("trocar o fornecedor depois de escolher o pedido esconde o select de novo", async () => {
      render(<NfeFormPanel {...DEFAULT_PROPS} tanques={TANQUES} />);
      escolherFornecedor();
      expect(await screen.findByTestId("nfe-tanque_id")).toBeInTheDocument();

      escolherFornecedor("");
      expect(screen.queryByTestId("nfe-tanque_id")).not.toBeInTheDocument();
    });
  });
});
