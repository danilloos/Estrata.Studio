import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { NfeFormPanel, type NfeFormPanelProps } from "../NfeFormPanel";

// Mock da Server Action createNfeAction — capturamos FormData.
const createNfeActionMock = vi.fn();
vi.mock("../actions", () => ({
  createNfeAction: (prev: unknown, formData: FormData) =>
    createNfeActionMock(prev, formData),
}));

const LIGANTES = [
  {
    id: "550e8400-e29b-41d4-a716-446655440000",
    nome: "CAP 50/70",
    codigo: "COT.LIG.001",
  },
];
const FORNECEDORES = [
  { id: "11111111-1111-1111-1111-111111111111", nome: "Petrobras", cnpj: null },
];
const LOCAIS = [{ id: "22222222-2222-2222-2222-222222222222", nome: "Usina 1" }];

const DEFAULT_PROPS: NfeFormPanelProps = {
  ligantes: LIGANTES,
  fornecedores: FORNECEDORES,
  locais: LOCAIS,
  defaultOpen: true,
};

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

    it("renderiza TipBasic em Ligante e Ensaios anexos", () => {
      render(<NfeFormPanel {...DEFAULT_PROPS} />);
      // "Ligante *" aparece em TipBasic de Ligante; "Ensaios anexos" no outro
      expect(screen.getAllByText(/Ligante/).length).toBeGreaterThan(0);
      expect(screen.getAllByText(/Ensaios anexos/).length).toBeGreaterThan(0);
    });

    it("renderiza select de ligante com option vazio + options do catálogo", () => {
      render(<NfeFormPanel {...DEFAULT_PROPS} />);
      const select = screen.getByTestId("nfe-ligante_id");
      expect(select).toBeInTheDocument();
      expect(select.querySelector('option[value=""]')?.textContent).toBe(
        "— Selecionar —"
      );
      expect(
        select.querySelector(
          'option[value="550e8400-e29b-41d4-a716-446655440000"]'
        )?.textContent
      ).toContain("CAP 50/70");
    });
  });

  describe("validação client-side (RHF + zod)", () => {
    it("submit com campos vazios mostra erros dos obrigatórios", async () => {
      render(<NfeFormPanel {...DEFAULT_PROPS} />);
      fireEvent.click(screen.getByRole("button", { name: /Salvar rascunho/ }));
      // Número é obrigatório
      expect(await screen.findByText(/Informe o número da NF-e/)).toBeInTheDocument();
      // createNfeAction não deve ser chamado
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
      fireEvent.change(screen.getByTestId("nfe-ligante_id"), {
        target: { value: "550e8400-e29b-41d4-a716-446655440000" },
      });
      fireEvent.change(screen.getByTestId("nfe-quantidade_t"), {
        target: { value: "0" },
      });
      fireEvent.click(screen.getByRole("button", { name: /Salvar rascunho/ }));
      expect(
        await screen.findByText(/Quantidade deve ser maior que zero/)
      ).toBeInTheDocument();
    });

    it("ligante não selecionado mostra erro", async () => {
      render(<NfeFormPanel {...DEFAULT_PROPS} />);
      fireEvent.change(screen.getByTestId("nfe-numero"), {
        target: { value: "NF-001" },
      });
      fireEvent.change(screen.getByTestId("nfe-data_nf"), {
        target: { value: "2026-07-14" },
      });
      fireEvent.click(screen.getByRole("button", { name: /Salvar rascunho/ }));
      expect(await screen.findByText(/Selecione o ligante/)).toBeInTheDocument();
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
      fireEvent.change(screen.getByTestId("nfe-ligante_id"), {
        target: { value: "550e8400-e29b-41d4-a716-446655440000" },
      });
      fireEvent.change(screen.getByTestId("nfe-quantidade_t"), {
        target: { value: "19.2" },
      });
    }

    it("chama createNfeAction com FormData quando válido", async () => {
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
      expect(formData.get("ligante_id")).toBe(
        "550e8400-e29b-41d4-a716-446655440000"
      );
      expect(formData.get("quantidade_t")).toBe("19.2");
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
    const USINA_ID = "33333333-3333-3333-3333-333333333333";
    const OUTRA_USINA_ID = "44444444-4444-4444-4444-444444444444";
    const USINAS = [{ id: USINA_ID, nome: "Usina Central" }];
    const TANQUES = [
      { id: "t-1", codigo: "TQ-01", usina_id: USINA_ID, ligante_id: LIGANTES[0].id },
      // Tanque de outro ligante na MESMA usina — não deve aparecer.
      { id: "t-2", codigo: "TQ-02", usina_id: USINA_ID, ligante_id: "outro-ligante" },
      // Tanque do MESMO ligante em outra usina — não deve aparecer.
      { id: "t-3", codigo: "TQ-03", usina_id: OUTRA_USINA_ID, ligante_id: LIGANTES[0].id },
    ];

    it("não renderiza o select de tanque sem usina+ligante escolhidos", () => {
      render(<NfeFormPanel {...DEFAULT_PROPS} usinas={USINAS} tanques={TANQUES} />);
      expect(screen.queryByTestId("nfe-tanque_id")).not.toBeInTheDocument();
    });

    it("mostra só os tanques da usina+ligante escolhidos", () => {
      render(<NfeFormPanel {...DEFAULT_PROPS} usinas={USINAS} tanques={TANQUES} />);

      fireEvent.change(screen.getByTestId("nfe-ligante_id"), {
        target: { value: LIGANTES[0].id },
      });
      fireEvent.change(screen.getByTestId("nfe-usina_id"), {
        target: { value: USINA_ID },
      });

      const select = screen.getByTestId("nfe-tanque_id") as HTMLSelectElement;
      const options = Array.from(select.options).map((o) => o.textContent);
      expect(options).toContain("TQ-01");
      expect(options).not.toContain("TQ-02");
      expect(options).not.toContain("TQ-03");
    });

    it("trocar o ligante depois de escolher tanque esconde o select de novo", () => {
      render(<NfeFormPanel {...DEFAULT_PROPS} usinas={USINAS} tanques={TANQUES} />);

      fireEvent.change(screen.getByTestId("nfe-ligante_id"), {
        target: { value: LIGANTES[0].id },
      });
      fireEvent.change(screen.getByTestId("nfe-usina_id"), {
        target: { value: USINA_ID },
      });
      expect(screen.getByTestId("nfe-tanque_id")).toBeInTheDocument();

      fireEvent.change(screen.getByTestId("nfe-ligante_id"), {
        target: { value: "" },
      });
      expect(screen.queryByTestId("nfe-tanque_id")).not.toBeInTheDocument();
    });
  });
});
