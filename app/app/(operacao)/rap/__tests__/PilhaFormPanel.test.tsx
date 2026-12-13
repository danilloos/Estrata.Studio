import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import {
  PilhaFormPanel,
  type PilhaFormPanelProps,
} from "../PilhaFormPanel";

// Mock da Server Action createPilhaAction — capturamos FormData.
const createPilhaActionMock = vi.fn();
vi.mock("../actions", () => ({
  createPilhaAction: (prev: unknown, formData: FormData) =>
    createPilhaActionMock(prev, formData),
}));

const DEFAULT_PROPS: PilhaFormPanelProps = {
  defaultOpen: true,
  usinas: [],
};

describe("PilhaFormPanel", () => {
  beforeEach(() => {
    createPilhaActionMock.mockReset();
    createPilhaActionMock.mockResolvedValue({ ok: true, pilhaId: "pilha-new" });
  });

  describe("renderização básica", () => {
    it("renderiza FormPanel com título 'Cadastrar nova pilha'", () => {
      render(<PilhaFormPanel {...DEFAULT_PROPS} />);
      // Cadastro flutuante: o título aparece no gatilho e de novo no
      // cabeçalho do dialog quando aberto.
      expect(screen.getAllByText("Cadastrar nova pilha").length).toBeGreaterThan(0);
    });

    it("botão 'Salvar pilha' está presente", () => {
      render(<PilhaFormPanel {...DEFAULT_PROPS} />);
      expect(
        screen.getByRole("button", { name: /Salvar pilha/ })
      ).toBeInTheDocument();
    });

    it("renderiza TipBasic em Latitude, Longitude e Tipo de estoque", () => {
      render(<PilhaFormPanel {...DEFAULT_PROPS} />);
      // Os labels dos campos aparecem (com tooltip TipBasic embutido).
      expect(screen.getByText(/Latitude/)).toBeInTheDocument();
      expect(screen.getByText(/Longitude/)).toBeInTheDocument();
      expect(screen.getByText(/Tipo de estoque/)).toBeInTheDocument();
    });

    it("renderiza select de usina com opção 'pilha avulsa' + usinas recebidas (T-97)", () => {
      render(
        <PilhaFormPanel
          {...DEFAULT_PROPS}
          usinas={[{ id: "11111111-1111-1111-1111-111111111111", nome: "Usina Central", cnpj: null }]}
        />
      );
      const usinaSelect = screen.getByTestId("pilha-usina_id");
      expect(usinaSelect.querySelectorAll("option").length).toBe(2);
      expect(screen.getByText("Usina Central")).toBeInTheDocument();
    });

    it("renderiza selects de enum com option vazio + options do schema", () => {
      render(<PilhaFormPanel {...DEFAULT_PROPS} />);
      const sentido = screen.getByTestId("pilha-sentido");
      expect(sentido.querySelector('option[value=""]')?.textContent).toBe(
        "— Selecionar —"
      );
      // sentido tem 3 options: crescente, decrescente, ambos
      expect(sentido.querySelectorAll("option").length).toBe(4); // vazio + 3

      const tipo = screen.getByTestId("pilha-tipo_estoque");
      // tipo_estoque: definitivo + temporario
      expect(tipo.querySelectorAll("option").length).toBe(3); // vazio + 2

      const cerca = screen.getByTestId("pilha-cerca_tela");
      // cerca_tela: sem_protecao + telada + cercada
      expect(cerca.querySelectorAll("option").length).toBe(4); // vazio + 3
    });
  });

  describe("validação client-side (RHF + zod)", () => {
    it("submit com nome vazio mostra erro 'Informe o nome'", async () => {
      render(<PilhaFormPanel {...DEFAULT_PROPS} />);
      fireEvent.click(screen.getByRole("button", { name: /Salvar pilha/ }));
      expect(await screen.findByText(/Informe o nome/)).toBeInTheDocument();
      expect(createPilhaActionMock).not.toHaveBeenCalled();
    });

    it("nome > 140 chars mostra erro 'Máximo 140'", async () => {
      render(<PilhaFormPanel {...DEFAULT_PROPS} />);
      fireEvent.change(screen.getByTestId("pilha-nome"), {
        target: { value: "P".repeat(141) },
      });
      fireEvent.click(screen.getByRole("button", { name: /Salvar pilha/ }));
      expect(await screen.findByText(/Máximo 140/)).toBeInTheDocument();
      expect(createPilhaActionMock).not.toHaveBeenCalled();
    });

    it("latitude sem longitude bloqueia submit (refine client-side)", async () => {
      render(<PilhaFormPanel {...DEFAULT_PROPS} />);
      fireEvent.change(screen.getByTestId("pilha-nome"), {
        target: { value: "Pilha Norte" },
      });
      fireEvent.change(screen.getByTestId("pilha-latitude"), {
        target: { value: "-23.5" },
      });
      fireEvent.blur(screen.getByTestId("pilha-latitude"));
      fireEvent.click(screen.getByRole("button", { name: /Salvar pilha/ }));
      // Refine bloqueia: action NUNCA é chamada, independente de onde o
      // erro aparece visualmente. Essa é a propriedade testável de verdade.
      await new Promise((r) => setTimeout(r, 100));
      expect(createPilhaActionMock).not.toHaveBeenCalled();
    });

    it("MapsLinkInput: colar link resolve os 2 campos sem deixar erro falso de 'ambos ou nenhum' (regressão achada ao vivo)", async () => {
      render(<PilhaFormPanel {...DEFAULT_PROPS} />);
      fireEvent.change(screen.getByTestId("pilha-nome"), {
        target: { value: "Pilha Norte" },
      });

      const mapsInput = screen.getByTestId("maps-link-input-field");
      fireEvent.change(mapsInput, {
        target: { value: "https://www.google.com/maps/@-23.561356,-46.655981,17z" },
      });
      fireEvent.blur(mapsInput);

      await waitFor(() => {
        expect(screen.getByTestId("pilha-latitude")).toHaveValue(-23.561356);
        expect(screen.getByTestId("pilha-longitude")).toHaveValue(-46.655981);
      });
      // Setar latitude e longitude em sequência via setValue não pode deixar
      // o refine "ambos ou nenhum" preso — a 1ª chamada validaria com
      // longitude ainda undefined se ambas passassem shouldValidate:true.
      expect(
        screen.queryByText(/Latitude e longitude devem ser informados juntos/)
      ).toBeNull();
    });

    it("latitude fora da faixa mostra erro de range", async () => {
      render(<PilhaFormPanel {...DEFAULT_PROPS} />);
      fireEvent.change(screen.getByTestId("pilha-nome"), {
        target: { value: "Pilha Norte" },
      });
      fireEvent.change(screen.getByTestId("pilha-latitude"), {
        target: { value: "-91" },
      });
      fireEvent.change(screen.getByTestId("pilha-longitude"), {
        target: { value: "-46" },
      });
      fireEvent.click(screen.getByRole("button", { name: /Salvar pilha/ }));
      // Client zod ou server-side — ambos aceitam range inválido como erro.
      await new Promise((r) => setTimeout(r, 100));
      const hasClientErr = screen.queryByText(/Latitude mínima/i) !== null;
      const hasServerErr = screen.queryByTestId("pilha-form-server-error") !== null;
      // Ou o client pegou (preferred) ou o server pegou. Action NÃO deve
      // ser chamada com sucesso.
      expect(hasClientErr || hasServerErr).toBe(true);
    });
  });

  describe("submissão", () => {
    async function fillValid() {
      fireEvent.change(screen.getByTestId("pilha-nome"), {
        target: { value: "Pilha Norte KM 100" },
      });
      fireEvent.change(screen.getByTestId("pilha-tipo_estoque"), {
        target: { value: "definitivo" },
      });
      fireEvent.change(screen.getByTestId("pilha-rodovia"), {
        target: { value: "BR-116" },
      });
      fireEvent.change(screen.getByTestId("pilha-latitude"), {
        target: { value: "-23.5" },
      });
      fireEvent.change(screen.getByTestId("pilha-longitude"), {
        target: { value: "-46.6" },
      });
    }

    it("chama createPilhaAction com FormData quando válido", async () => {
      render(<PilhaFormPanel {...DEFAULT_PROPS} />);
      await fillValid();
      fireEvent.click(screen.getByRole("button", { name: /Salvar pilha/ }));

      await waitFor(() => {
        expect(createPilhaActionMock).toHaveBeenCalledTimes(1);
      });
      const [, formData] = createPilhaActionMock.mock.calls[0];
      expect(formData).toBeInstanceOf(FormData);
      expect(formData.get("nome")).toBe("Pilha Norte KM 100");
      expect(formData.get("tipo_estoque")).toBe("definitivo");
      expect(formData.get("rodovia")).toBe("BR-116");
      expect(formData.get("latitude")).toBe("-23.5");
      expect(formData.get("longitude")).toBe("-46.6");
    });

    it("inclui usina_id no FormData quando selecionado (T-97)", async () => {
      render(
        <PilhaFormPanel
          {...DEFAULT_PROPS}
          usinas={[{ id: "11111111-1111-1111-1111-111111111111", nome: "Usina Central", cnpj: null }]}
        />
      );
      await fillValid();
      fireEvent.change(screen.getByTestId("pilha-usina_id"), {
        target: { value: "11111111-1111-1111-1111-111111111111" },
      });
      fireEvent.click(screen.getByRole("button", { name: /Salvar pilha/ }));

      await waitFor(() => {
        expect(createPilhaActionMock).toHaveBeenCalledTimes(1);
      });
      const [, formData] = createPilhaActionMock.mock.calls[0];
      expect(formData.get("usina_id")).toBe("11111111-1111-1111-1111-111111111111");
    });

    it("em caso de sucesso, mostra mensagem de sucesso", async () => {
      render(<PilhaFormPanel {...DEFAULT_PROPS} />);
      await fillValid();
      fireEvent.click(screen.getByRole("button", { name: /Salvar pilha/ }));
      expect(await screen.findByTestId("pilha-form-success")).toBeInTheDocument();
    });

    it("em caso de sucesso, chama onCreated(pilhaId)", async () => {
      const onCreated = vi.fn();
      render(<PilhaFormPanel {...DEFAULT_PROPS} onCreated={onCreated} />);
      await fillValid();
      fireEvent.click(screen.getByRole("button", { name: /Salvar pilha/ }));
      await waitFor(() => {
        expect(onCreated).toHaveBeenCalledWith("pilha-new");
      });
    });

    it("em caso de erro de action, mostra alert de erro", async () => {
      createPilhaActionMock.mockResolvedValueOnce({
        ok: false,
        error: "Já existe uma pilha com este nome nesta obra.",
      });
      render(<PilhaFormPanel {...DEFAULT_PROPS} />);
      await fillValid();
      fireEvent.click(screen.getByRole("button", { name: /Salvar pilha/ }));
      expect(
        await screen.findByTestId("pilha-form-server-error")
      ).toHaveTextContent(/Já existe uma pilha/);
    });

    it("em caso de sucesso, limpa o campo nome", async () => {
      render(<PilhaFormPanel {...DEFAULT_PROPS} />);
      await fillValid();
      fireEvent.click(screen.getByRole("button", { name: /Salvar pilha/ }));
      await waitFor(() => {
        expect(createPilhaActionMock).toHaveBeenCalled();
      });
      await waitFor(() => {
        expect(
          (screen.getByTestId("pilha-nome") as HTMLInputElement).value
        ).toBe("");
      });
    });

    it("botão 'Limpar' reseta campos", async () => {
      render(<PilhaFormPanel {...DEFAULT_PROPS} />);
      fireEvent.change(screen.getByTestId("pilha-nome"), {
        target: { value: "Pilha Norte" },
      });
      fireEvent.click(screen.getByRole("button", { name: /Limpar/ }));
      expect(
        (screen.getByTestId("pilha-nome") as HTMLInputElement).value
      ).toBe("");
    });
  });

  describe("T-106 — qualidade do RAP", () => {
    it("renderiza os 3 percentuais e o select de contaminação", () => {
      render(<PilhaFormPanel {...DEFAULT_PROPS} />);
      expect(
        screen.getByTestId("pilha-teor_cap_residual_percent")
      ).toBeInTheDocument();
      expect(screen.getByTestId("pilha-umidade_percent")).toBeInTheDocument();
      expect(screen.getByTestId("pilha-finos_percent")).toBeInTheDocument();
      expect(screen.getByTestId("pilha-contaminacao")).toBeInTheDocument();
    });

    it("contaminação oferece o domínio fechado + opção 'não medida'", () => {
      render(<PilhaFormPanel {...DEFAULT_PROPS} />);
      const select = screen.getByTestId("pilha-contaminacao") as HTMLSelectElement;
      const values = Array.from(select.options).map((o) => o.value);
      expect(values).toEqual(["", "limpo", "organica", "inorganica"]);
    });

    it("envia os campos de qualidade preenchidos para a action", async () => {
      render(<PilhaFormPanel {...DEFAULT_PROPS} />);
      fireEvent.change(screen.getByTestId("pilha-nome"), {
        target: { value: "Pilha Norte" },
      });
      fireEvent.change(screen.getByTestId("pilha-teor_cap_residual_percent"), {
        target: { value: "4.5" },
      });
      fireEvent.change(screen.getByTestId("pilha-umidade_percent"), {
        target: { value: "3.2" },
      });
      fireEvent.change(screen.getByTestId("pilha-finos_percent"), {
        target: { value: "6" },
      });
      fireEvent.change(screen.getByTestId("pilha-contaminacao"), {
        target: { value: "organica" },
      });
      fireEvent.click(screen.getByRole("button", { name: /Salvar pilha/ }));

      await waitFor(() => {
        expect(createPilhaActionMock).toHaveBeenCalled();
      });
      const fd = createPilhaActionMock.mock.calls[0][1] as FormData;
      expect(fd.get("teor_cap_residual_percent")).toBe("4.5");
      expect(fd.get("umidade_percent")).toBe("3.2");
      expect(fd.get("finos_percent")).toBe("6");
      expect(fd.get("contaminacao")).toBe("organica");
    });

    it("qualidade é opcional — salva sem nenhum dos 4 campos", async () => {
      render(<PilhaFormPanel {...DEFAULT_PROPS} />);
      fireEvent.change(screen.getByTestId("pilha-nome"), {
        target: { value: "Pilha Sem Medicao" },
      });
      fireEvent.click(screen.getByRole("button", { name: /Salvar pilha/ }));

      await waitFor(() => {
        expect(createPilhaActionMock).toHaveBeenCalled();
      });
      const fd = createPilhaActionMock.mock.calls[0][1] as FormData;
      expect(fd.get("contaminacao")).toBeNull();
      expect(fd.get("umidade_percent")).toBeNull();
    });
  });
});
