import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import {
  ProducaoFormPanel,
  type ProducaoFormPanelProps,
} from "../ProducaoFormPanel";
import type { PeriodoMedicaoListRow } from "@/lib/trecho/periodo/schema";

/**
 * ProducaoFormPanel (T-29) — testes do formulário de produção.
 *
 * Cobre: gate de status (disabled quando periodo não-aberto), validação zod,
 * submit sucesso/erro, etapa_outro_descricao condicional, reset.
 */

// Mock da Server Action — captura FormData.
const createProducaoEtapaActionMock = vi.fn();
vi.mock("../actions", () => ({
  createProducaoEtapaAction: (prev: unknown, formData: FormData) =>
    createProducaoEtapaActionMock(prev, formData),
}));

// Mock maplibre-gl — TrechoFields não usa, mas se algum import transitivo
// disparar, mantém JSDOM seguro.
vi.mock("maplibre-gl", () => ({
  default: {
    Map: vi.fn(() => ({
      addSource: vi.fn(),
      addLayer: vi.fn(),
      getSource: vi.fn(),
      on: vi.fn(),
      remove: vi.fn(),
    })),
  },
}));

const PERIODO_ABERTO: PeriodoMedicaoListRow = {
  id: "22222222-2222-2222-2222-222222222222",
  mes_referencia: "2026-07-01",
  numero: 1,
  status: "aberto",
  aberto_em: "2026-07-01",
  fechado_em: null,
  valor_acumulado: null,
  empreiteira_id: "e-default",
  empreiteira_nome: "Construtora ABC",
  qtd_etapas: 0,
  criado_em: "2026-07-01T10:00:00Z",
};

const EMPREITEIRAS = [
  { id: "33333333-3333-3333-3333-333333333333", nome: "Construtora ABC" },
  { id: "44444444-4444-4444-4444-444444444444", nome: "Obras Ltd." },
];

const DEFAULT_PROPS: ProducaoFormPanelProps = {
  periodo: PERIODO_ABERTO,
  empreiteiras: EMPREITEIRAS,
  disabled: false,
};

/**
 * Helper: preenche todos os campos obrigatórios com valores válidos.
 */
async function fillValidForm() {
  fireEvent.change(screen.getByTestId("producao-trecho-rodovia"), {
    target: { value: "BR-116" },
  });
  fireEvent.change(screen.getByTestId("producao-trecho-km_inicial"), {
    target: { value: "100" },
  });
  fireEvent.change(screen.getByTestId("producao-trecho-km_final"), {
    target: { value: "100.5" },
  });
  fireEvent.change(screen.getByTestId("producao-trecho-latitude"), {
    target: { value: "-23.5" },
  });
  fireEvent.change(screen.getByTestId("producao-trecho-longitude"), {
    target: { value: "-46.6" },
  });
  fireEvent.change(screen.getByTestId("producao-empreiteira_id"), {
    target: { value: "33333333-3333-3333-3333-333333333333" },
  });
  fireEvent.change(screen.getByTestId("producao-quantidade"), {
    target: { value: "1500" },
  });
}

/** O cadastro só abre pelo botão (DECISÃO-122): abre antes de procurar campos. */
function renderAberto(ui: React.ReactElement) {
  const r = render(ui);
  fireEvent.click(screen.getByRole("button", { name: "+ Nova produção" }));
  return r;
}

describe("ProducaoFormPanel", () => {
  beforeEach(() => {
    createProducaoEtapaActionMock.mockReset();
    createProducaoEtapaActionMock.mockResolvedValue({
      ok: true,
      producaoId: "pe-new",
    });
  });

  describe("abertura do cadastro", () => {
    it("não abre sozinho: só o botão '+ Nova produção' aparece", () => {
      render(<ProducaoFormPanel {...DEFAULT_PROPS} />);
      expect(screen.getByRole("button", { name: "+ Nova produção" })).toBeInTheDocument();
      expect(screen.queryByTestId("producao-submit")).toBeNull();
      expect(screen.queryByRole("dialog")).toBeNull();
    });

    it("o botão abre a janela 'Cadastrar nova produção'", () => {
      render(<ProducaoFormPanel {...DEFAULT_PROPS} />);
      fireEvent.click(screen.getByRole("button", { name: "+ Nova produção" }));
      expect(screen.getByRole("dialog")).toBeInTheDocument();
      expect(screen.getByTestId("producao-submit")).toBeInTheDocument();
    });
  });

  describe("renderização básica", () => {
    it("renderiza FormPanel com título 'Cadastrar nova produção'", () => {
      renderAberto(<ProducaoFormPanel {...DEFAULT_PROPS} />);
      expect(
        screen.getAllByText("Cadastrar nova produção")[0]
      ).toBeInTheDocument();
    });

    it("botão 'Salvar produção' está presente", () => {
      renderAberto(<ProducaoFormPanel {...DEFAULT_PROPS} />);
      expect(
        screen.getByRole("button", { name: /Salvar produção/ })
      ).toBeInTheDocument();
    });

    it("renderiza SegmentedControl de etapa (default base_pavimentacao)", () => {
      renderAberto(<ProducaoFormPanel {...DEFAULT_PROPS} />);
      const rg = screen.getByRole("radiogroup", { name: "Etapa de serviço" });
      expect(rg).toBeInTheDocument();
      expect(rg.getAttribute("data-value")).toBe("base_pavimentacao");
    });

    it("renderiza SegmentedControl de unidade (default m3)", () => {
      renderAberto(<ProducaoFormPanel {...DEFAULT_PROPS} />);
      const rg = screen.getByRole("radiogroup", { name: "Unidade de produção" });
      expect(rg).toBeInTheDocument();
      expect(rg.getAttribute("data-value")).toBe("m3");
    });

    it("renderiza hidden input com periodo_medicao_id", () => {
      renderAberto(<ProducaoFormPanel {...DEFAULT_PROPS} />);
      const hidden = screen.getByTestId("producao-periodo_medicao_id");
      expect(hidden).toBeInTheDocument();
      expect(hidden).toHaveValue("22222222-2222-2222-2222-222222222222");
    });
  });

  describe("valor unitário (migration 0271)", () => {
    it("operador não vê campo nem colunas de valor: sem o campo e sem valor_unitario no envio", async () => {
      renderAberto(<ProducaoFormPanel {...DEFAULT_PROPS} />);
      expect(screen.queryByTestId("producao-valor_unitario")).toBeNull();
      expect(screen.queryByText(/Valor unitário/i)).toBeNull();
      await fillValidForm();
      fireEvent.click(screen.getByTestId("producao-submit"));
      await waitFor(() => expect(createProducaoEtapaActionMock).toHaveBeenCalledTimes(1));
      const formData = createProducaoEtapaActionMock.mock.calls[0][1] as FormData;
      expect(formData.has("valor_unitario")).toBe(false);
    });

    it("gestor vê e grava valor: campo aparece e o valor vai no envio", async () => {
      renderAberto(<ProducaoFormPanel {...DEFAULT_PROPS} podeVerValor />);
      const campo = screen.getByTestId("producao-valor_unitario");
      expect(campo).toBeInTheDocument();
      await fillValidForm();
      fireEvent.change(campo, { target: { value: "12.5" } });
      fireEvent.click(screen.getByTestId("producao-submit"));
      await waitFor(() => expect(createProducaoEtapaActionMock).toHaveBeenCalledTimes(1));
      const formData = createProducaoEtapaActionMock.mock.calls[0][1] as FormData;
      expect(formData.get("valor_unitario")).toBe("12.5");
    });
  });

  describe("gate de status (crítico)", () => {
    it("NÃO desabilita submit quando periodo.status='aberto'", () => {
      renderAberto(<ProducaoFormPanel {...DEFAULT_PROPS} disabled={false} />);
      expect(screen.getByTestId("producao-submit")).not.toBeDisabled();
    });

    it("desabilita submit quando disabled=true (período não-aberto)", () => {
      renderAberto(<ProducaoFormPanel {...DEFAULT_PROPS} disabled={true} />);
      expect(screen.getByTestId("producao-submit")).toBeDisabled();
      expect(screen.getByTestId("producao-reset")).toBeDisabled();
    });

    it("desabilita submit quando periodo.status='fechado'", () => {
      renderAberto(
        <ProducaoFormPanel
          {...DEFAULT_PROPS}
          periodo={{ ...PERIODO_ABERTO, status: "fechado" }}
          disabled={true}
        />
      );
      expect(screen.getByTestId("producao-submit")).toBeDisabled();
    });
  });

  describe("etapa_outro_descricao condicional", () => {
    it("não renderiza input etapa_outro_descricao quando etapa !== 'outro'", () => {
      renderAberto(<ProducaoFormPanel {...DEFAULT_PROPS} />);
      expect(
        screen.queryByTestId("producao-etapa_outro_descricao")
      ).not.toBeInTheDocument();
    });

    it("renderiza input etapa_outro_descricao quando etapa='outro'", async () => {
      renderAberto(<ProducaoFormPanel {...DEFAULT_PROPS} />);
      // Clica no botão "Outro" do SegmentedControl
      const outroBtn = screen.getByRole("radio", { name: "Outro" });
      fireEvent.click(outroBtn);
      expect(
        await screen.findByTestId("producao-etapa_outro_descricao")
      ).toBeInTheDocument();
    });
  });

  describe("validação zod", () => {
    it("rejeita submit sem campos obrigatórios", async () => {
      renderAberto(<ProducaoFormPanel {...DEFAULT_PROPS} />);
      fireEvent.click(screen.getByTestId("producao-submit"));

      await waitFor(() => {
        const errors = screen.getAllByRole("alert");
        expect(errors.length).toBeGreaterThan(0);
      });
    });

    it("rejeita submit com km_final < km_inicial", async () => {
      renderAberto(<ProducaoFormPanel {...DEFAULT_PROPS} />);
      await fillValidForm();
      fireEvent.change(screen.getByTestId("producao-trecho-km_inicial"), {
        target: { value: "200" },
      });
      fireEvent.change(screen.getByTestId("producao-trecho-km_final"), {
        target: { value: "100" },
      });
      fireEvent.click(screen.getByTestId("producao-submit"));

      await waitFor(() => {
        expect(
          screen.getByText(/KM final deve ser maior ou igual ao inicial/)
        ).toBeInTheDocument();
      });
    });
  });

  describe("submit", () => {
    it("em submit válido chama action com FormData", async () => {
      renderAberto(<ProducaoFormPanel {...DEFAULT_PROPS} />);
      await fillValidForm();
      fireEvent.click(screen.getByTestId("producao-submit"));

      await waitFor(() => {
        expect(createProducaoEtapaActionMock).toHaveBeenCalledTimes(1);
      });
      const formData = createProducaoEtapaActionMock.mock.calls[0][1] as FormData;
      expect(formData.get("rodovia")).toBe("BR-116");
      expect(formData.get("km_inicial")).toBe("100");
      expect(formData.get("quantidade")).toBe("1500");
    });

    it("em sucesso mostra banner 'Produção salva'", async () => {
      renderAberto(<ProducaoFormPanel {...DEFAULT_PROPS} />);
      await fillValidForm();
      fireEvent.click(screen.getByTestId("producao-submit"));

      await waitFor(() => {
        expect(screen.getByTestId("producao-form-success")).toBeInTheDocument();
      });
    });

    it("salvo sem valor (aviso): mostra o aviso, limpa o formulário e um segundo Salvar não envia de novo", async () => {
      const aviso = "O lançamento foi salvo sem o valor em reais. O gestor ou o administrador informa o valor na lista de produção.";
      createProducaoEtapaActionMock.mockResolvedValueOnce({ ok: true, producaoId: "pe-new", aviso });
      renderAberto(<ProducaoFormPanel {...DEFAULT_PROPS} podeVerValor />);
      await fillValidForm();
      fireEvent.change(screen.getByTestId("producao-valor_unitario"), { target: { value: "12.5" } });
      fireEvent.click(screen.getByTestId("producao-submit"));

      await waitFor(() => expect(screen.getByText(aviso)).toBeInTheDocument());
      expect(screen.queryByTestId("producao-form-server-error")).toBeNull();
      expect(screen.getByTestId("producao-trecho-rodovia")).toHaveValue("");

      fireEvent.click(screen.getByTestId("producao-submit"));
      await waitFor(() => expect(screen.getAllByRole("alert").length).toBeGreaterThan(0));
      expect(createProducaoEtapaActionMock).toHaveBeenCalledTimes(1);
    });

    it("em erro do server mostra banner de erro", async () => {
      createProducaoEtapaActionMock.mockResolvedValueOnce({
        ok: false,
        error: "Período fechado",
      });
      renderAberto(<ProducaoFormPanel {...DEFAULT_PROPS} />);
      await fillValidForm();
      fireEvent.click(screen.getByTestId("producao-submit"));

      await waitFor(() => {
        expect(
          screen.getByTestId("producao-form-server-error")
        ).toBeInTheDocument();
        expect(screen.getByText(/Período fechado/)).toBeInTheDocument();
      });
    });

    it("botão Limpar reseta campos visíveis", () => {
      renderAberto(<ProducaoFormPanel {...DEFAULT_PROPS} />);
      fireEvent.change(screen.getByTestId("producao-trecho-rodovia"), {
        target: { value: "BR-116" },
      });
      expect(screen.getByTestId("producao-trecho-rodovia")).toHaveValue(
        "BR-116"
      );

      fireEvent.click(screen.getByTestId("producao-reset"));
      expect(screen.getByTestId("producao-trecho-rodovia")).toHaveValue("");
    });
  });
});
