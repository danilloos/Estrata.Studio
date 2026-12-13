import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import {
  AplicacaoFormPanel,
  type AplicacaoFormPanelProps,
} from "../AplicacaoFormPanel";

// Mock da Server Action createAplicacaoAction — capturamos FormData.
const createAplicacaoActionMock = vi.fn();
vi.mock("../actions", () => ({
  createAplicacaoAction: (prev: unknown, formData: FormData) =>
    createAplicacaoActionMock(prev, formData),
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

const LOTES = [
  {
    id: "550e8400-e29b-41d4-a716-446655440000",
    ticket: "L-2026-001",
    data_usinagem: "2026-07-15",
  },
];

const USINAS = [
  { id: "11111111-1111-1111-1111-111111111111", nome: "Usina Norte", cnpj: null },
];

const DEFAULT_PROPS: AplicacaoFormPanelProps = {
  lotes: LOTES,
  usinas: USINAS,
  defaultOpen: true,
};

/**
 * Helper: preenche todos os campos obrigatórios com valores válidos.
 * Útil para testes de submit bem-sucedido.
 */
async function fillValidForm() {
  fireEvent.change(screen.getByTestId("trecho-rodovia"), {
    target: { value: "BR-116" },
  });
  fireEvent.change(screen.getByTestId("trecho-km_inicial"), {
    target: { value: "100" },
  });
  fireEvent.change(screen.getByTestId("trecho-km_final"), {
    target: { value: "100.5" },
  });
  fireEvent.change(screen.getByTestId("trecho-latitude"), {
    target: { value: "-23.5" },
  });
  fireEvent.change(screen.getByTestId("trecho-longitude"), {
    target: { value: "-46.6" },
  });
  fireEvent.change(screen.getByTestId("aplicacao-data_aplicacao"), {
    target: { value: "2026-07-15" },
  });
  fireEvent.change(screen.getByTestId("aplicacao-espessura_mm"), {
    target: { value: "50" },
  });
  fireEvent.change(screen.getByTestId("aplicacao-area_m2"), {
    target: { value: "1240" },
  });
  fireEvent.change(screen.getByTestId("aplicacao-quantidade_t"), {
    target: { value: "62" },
  });
}

describe("AplicacaoFormPanel", () => {
  beforeEach(() => {
    createAplicacaoActionMock.mockReset();
    createAplicacaoActionMock.mockResolvedValue({
      ok: true,
      aplicacaoId: "ap-new",
    });
  });

  describe("renderização básica", () => {
    it("renderiza FormPanel com título 'Cadastrar nova aplicação'", () => {
      render(<AplicacaoFormPanel {...DEFAULT_PROPS} />);
      expect(
        screen.getAllByText("Cadastrar nova aplicação")[0]
      ).toBeInTheDocument();
    });

    it("botão 'Salvar aplicação' está presente", () => {
      render(<AplicacaoFormPanel {...DEFAULT_PROPS} />);
      expect(
        screen.getByRole("button", { name: /Salvar aplicação/ })
      ).toBeInTheDocument();
    });

    it("renderiza select de lote com option vazio + options", () => {
      render(<AplicacaoFormPanel {...DEFAULT_PROPS} />);
      const select = screen.getByTestId("aplicacao-lote_id");
      expect(select).toBeInTheDocument();
      expect(select.querySelector('option[value=""]')?.textContent).toBe(
        "— Sem lote vinculado —"
      );
      expect(
        select.querySelector(
          'option[value="550e8400-e29b-41d4-a716-446655440000"]'
        )?.textContent
      ).toBe("L-2026-001");
    });

    it("renderiza select de usina com option vazio + options", () => {
      render(<AplicacaoFormPanel {...DEFAULT_PROPS} />);
      const select = screen.getByTestId("aplicacao-usina_id");
      expect(select).toBeInTheDocument();
      expect(select.querySelector('option[value=""]')?.textContent).toBe(
        "— Sem usina vinculada —"
      );
      expect(
        select.querySelector(
          'option[value="11111111-1111-1111-1111-111111111111"]'
        )?.textContent
      ).toBe("Usina Norte");
    });

    it("renderiza SegmentedControl de sentido (default crescente)", () => {
      render(<AplicacaoFormPanel {...DEFAULT_PROPS} />);
      const rg = screen.getByRole("radiogroup", { name: "Sentido da rodovia" });
      expect(rg).toBeInTheDocument();
      expect(rg.getAttribute("data-value")).toBe("crescente");
    });

    it("renderiza SegmentedControl de pista (default principal)", () => {
      render(<AplicacaoFormPanel {...DEFAULT_PROPS} />);
      const rg = screen.getByRole("radiogroup", { name: "Tipo de pista" });
      expect(rg).toBeInTheDocument();
      expect(rg.getAttribute("data-value")).toBe("principal");
    });

    it("renderiza SegmentedControl de faixa (default faixa_a)", () => {
      render(<AplicacaoFormPanel {...DEFAULT_PROPS} />);
      const rg = screen.getByRole("radiogroup", { name: "Faixa de rolamento" });
      expect(rg).toBeInTheDocument();
      expect(rg.getAttribute("data-value")).toBe("faixa_a");
    });

    it("renderiza SegmentedControl de motivo (default manutencao_corretiva)", () => {
      render(<AplicacaoFormPanel {...DEFAULT_PROPS} />);
      const rg = screen.getByRole("radiogroup", {
        name: "Motivo da aplicação",
      });
      expect(rg).toBeInTheDocument();
      expect(rg.getAttribute("data-value")).toBe("manutencao_corretiva");
    });
  });

  describe("validação zod", () => {
    it("rejeita submit sem campos obrigatórios (exibe erro de rodovia)", async () => {
      render(<AplicacaoFormPanel {...DEFAULT_PROPS} />);
      fireEvent.click(screen.getByTestId("aplicacao-submit"));

      await waitFor(() => {
        // Pelo menos um erro de campo deve aparecer.
        const errors = screen.getAllByRole("alert");
        expect(errors.length).toBeGreaterThan(0);
      });
    });

    it("rejeita submit com km_final < km_inicial (CHECK constraint)", async () => {
      render(<AplicacaoFormPanel {...DEFAULT_PROPS} />);
      await fillValidForm();
      // Inverte ordem dos KMs.
      fireEvent.change(screen.getByTestId("trecho-km_inicial"), {
        target: { value: "200" },
      });
      fireEvent.change(screen.getByTestId("trecho-km_final"), {
        target: { value: "100" },
      });
      fireEvent.click(screen.getByTestId("aplicacao-submit"));

      await waitFor(() => {
        expect(
          screen.getByText(/KM final deve ser maior ou igual ao inicial/)
        ).toBeInTheDocument();
      });
    });
  });

  describe("submit", () => {
    it("em submit válido chama action com FormData contendo rodovia", async () => {
      render(<AplicacaoFormPanel {...DEFAULT_PROPS} />);
      await fillValidForm();
      fireEvent.click(screen.getByTestId("aplicacao-submit"));

      await waitFor(() => {
        expect(createAplicacaoActionMock).toHaveBeenCalledTimes(1);
      });
      const formData = createAplicacaoActionMock.mock.calls[0][1] as FormData;
      expect(formData.get("rodovia")).toBe("BR-116");
      expect(formData.get("km_inicial")).toBe("100");
      expect(formData.get("km_final")).toBe("100.5");
    });

    it("em sucesso mostra banner 'Aplicação salva'", async () => {
      render(<AplicacaoFormPanel {...DEFAULT_PROPS} />);
      await fillValidForm();
      fireEvent.click(screen.getByTestId("aplicacao-submit"));

      await waitFor(() => {
        expect(screen.getByTestId("aplicacao-form-success")).toBeInTheDocument();
      });
    });

    it("em erro do server mostra banner de erro", async () => {
      createAplicacaoActionMock.mockResolvedValueOnce({
        ok: false,
        error: "RLS bloqueou",
      });
      render(<AplicacaoFormPanel {...DEFAULT_PROPS} />);
      await fillValidForm();
      fireEvent.click(screen.getByTestId("aplicacao-submit"));

      await waitFor(() => {
        expect(
          screen.getByTestId("aplicacao-form-server-error")
        ).toBeInTheDocument();
        expect(screen.getByText(/RLS bloqueou/)).toBeInTheDocument();
      });
    });

    // T-272 F8 (D2): o painel é mais alto que a tela; o erro precisa receber o foco (o navegador rola até ele).
    it("D2: em erro do server o foco vai para o aviso de erro", async () => {
      createAplicacaoActionMock.mockResolvedValueOnce({ ok: false, error: "Período não aberto" });
      render(<AplicacaoFormPanel {...DEFAULT_PROPS} />);
      await fillValidForm();
      fireEvent.click(screen.getByTestId("aplicacao-submit"));
      const aviso = await screen.findByTestId("aplicacao-form-server-error");
      await waitFor(() => expect(document.activeElement).toBe(aviso));
      expect(aviso).toHaveAttribute("role", "alert");
    });

    describe("período de medição (T-272 F8)", () => {
      const PA = "aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa";
      const PB = "bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb";
      const jul1 = { id: PA, mes_referencia: "2026-07-01", numero: 1, status: "aberto" };
      const jul2 = { id: PB, mes_referencia: "2026-07-01", numero: 2, status: "aberto" };

      it("mês com 2 períodos: pede a escolha e não chama a action sem ela", async () => {
        render(<AplicacaoFormPanel {...DEFAULT_PROPS} periodos={[jul1, jul2]} />);
        await fillValidForm();
        expect(screen.getByTestId("aplicacao-periodo_medicao_id")).toBeInTheDocument();
        fireEvent.click(screen.getByTestId("aplicacao-submit"));
        await waitFor(() => {
          expect(screen.getByText("Escolha o período desta aplicação.")).toBeInTheDocument();
        });
        expect(createAplicacaoActionMock).not.toHaveBeenCalled();
      });

      it("mês com 2 períodos: manda o período escolhido no FormData", async () => {
        render(<AplicacaoFormPanel {...DEFAULT_PROPS} periodos={[jul1, jul2]} />);
        await fillValidForm();
        fireEvent.change(screen.getByTestId("aplicacao-periodo_medicao_id"), { target: { value: PB } });
        fireEvent.click(screen.getByTestId("aplicacao-submit"));
        await waitFor(() => expect(createAplicacaoActionMock).toHaveBeenCalledTimes(1));
        const fd = createAplicacaoActionMock.mock.calls[0][1] as FormData;
        expect(fd.get("periodo_medicao_id")).toBe(PB);
      });

      it("mês com 1 período: aviso automático e submit sem escolha", async () => {
        render(<AplicacaoFormPanel {...DEFAULT_PROPS} periodos={[jul1]} />);
        await fillValidForm();
        expect(screen.getByTestId("aplicacao-periodo-aviso").textContent).toMatch(/Período do mês: 07\/2026/);
        fireEvent.click(screen.getByTestId("aplicacao-submit"));
        await waitFor(() => expect(createAplicacaoActionMock).toHaveBeenCalledTimes(1));
        const fd = createAplicacaoActionMock.mock.calls[0][1] as FormData;
        expect(fd.has("periodo_medicao_id")).toBe(false);
      });

      it("mês sem período: avisa 'Sem período'", async () => {
        render(<AplicacaoFormPanel {...DEFAULT_PROPS} periodos={[]} />);
        await fillValidForm();
        expect(screen.getByTestId("aplicacao-periodo-aviso").textContent).toMatch(/^Sem período:/);
      });
    });

    it("botão Limpar reseta campos visíveis", () => {
      render(<AplicacaoFormPanel {...DEFAULT_PROPS} />);
      fireEvent.change(screen.getByTestId("trecho-rodovia"), {
        target: { value: "BR-116" },
      });
      expect(screen.getByTestId("trecho-rodovia")).toHaveValue("BR-116");

      fireEvent.click(screen.getByTestId("aplicacao-reset"));
      expect(screen.getByTestId("trecho-rodovia")).toHaveValue("");
    });
  });
});
