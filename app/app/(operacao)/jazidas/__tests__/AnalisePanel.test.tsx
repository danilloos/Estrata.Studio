import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { AnalisePanel } from "../AnalisePanel";
import type { JazidaAnaliseRow, JazidaEvidenciaRow } from "@/lib/jazida_ciclo/schema";

/**
 * T-123 — painel de análise técnica: score via motor T-120 (client, puro),
 * sugestão automática vs validação humana obrigatória.
 */

vi.mock("next/navigation", () => ({
  useRouter: () => ({ refresh: vi.fn() }),
}));

const criarAnaliseActionMock = vi.fn();

vi.mock("../ciclo_actions", () => ({
  criarAnaliseAction: (input: unknown, notaDetalhe: unknown, sugestaoAutomatica: unknown) =>
    criarAnaliseActionMock(input, notaDetalhe, sugestaoAutomatica),
}));

const JAZIDA_ID = "11111111-1111-1111-1111-111111111111";

function evidenciaOk(item_key: string): JazidaEvidenciaRow {
  return {
    id: "e1",
    jazida_id: JAZIDA_ID,
    item_key: item_key as JazidaEvidenciaRow["item_key"],
    status: "ok",
    origem_status: "campo",
    rastreabilidade: null,
    observacao: null,
  };
}

describe("T-123 AnalisePanel", () => {
  beforeEach(() => {
    criarAnaliseActionMock.mockReset().mockResolvedValue({ ok: true, id: "an-1" });
  });

  it("mostra estado vazio quando não há análise ativa", () => {
    render(
      <AnalisePanel
        podeAnalisar
        jazidaId={JAZIDA_ID}
        analiseAtiva={null}
        evidencias={[]}
        contexto={{ etapaAtual: 1, origem: "jazida" }}
      />
    );
    expect(screen.getByText(/Nenhuma análise registrada/i)).toBeInTheDocument();
  });

  it("quem não é administrador do cliente lê a análise e não recebe o formulário", () => {
    render(<AnalisePanel podeAnalisar={false} jazidaId={JAZIDA_ID} analiseAtiva={null} evidencias={[]} contexto={{ etapaAtual: 1, origem: "jazida" }} />);
    expect(screen.getByText("Só o administrador do cliente registra análise.")).toBeInTheDocument();
    expect(screen.queryByRole("button")).toBeNull();
  });

  it("mostra a nota e o parecer da análise ativa", () => {
    const analise: JazidaAnaliseRow = {
      id: "an-1",
      jazida_id: JAZIDA_ID,
      revisao: 1,
      nota: 3.5,
      nota_detalhe: null,
      conclusao_viabilidade: "viavel_com_restricoes",
      status_tecnico: "apta_com_condicionantes",
      confianca: "media",
      uso_indicado: "sub_base",
      acao_recomendada: "complementar_ensaios",
      ins_ref: null,
      sugestao_automatica: null,
      parecer: "Parecer registrado.",
      validado_por: "user-x",
      validado_em: "2026-09-08T00:00:00Z",
    };
    render(
      <AnalisePanel
        podeAnalisar
        jazidaId={JAZIDA_ID}
        analiseAtiva={analise}
        evidencias={[]}
        contexto={{ etapaAtual: 1, origem: "jazida" }}
      />
    );
    expect(screen.getByText("3,5")).toBeInTheDocument();
    expect(screen.getByText("Parecer registrado.")).toBeInTheDocument();
  });

  it("calcula a sugestão do motor ao clicar 'Calcular sugestão'", () => {
    // Arrange
    render(
      <AnalisePanel
        podeAnalisar
        jazidaId={JAZIDA_ID}
        analiseAtiva={null}
        evidencias={[evidenciaOk("isc_cbr")]}
        contexto={{ etapaAtual: 1, origem: "jazida" }}
      />
    );

    // Act
    fireEvent.click(screen.getByRole("button", { name: /^\+ Nova (análise|revisão)$/ }));
    fireEvent.click(screen.getByTestId("calcular-sugestao"));

    // Assert — o form de parecer aparece com valores pré-preenchidos
    expect(screen.getByTestId("analise-parecer")).toBeInTheDocument();
  });

  it("exige parecer preenchido antes de habilitar salvar — pré-preenchido pela sugestão do motor, mas some se o humano apagar", () => {
    // O motor pré-preenche `parecer` com `sugestao_automatica.parecer_sugerido`
    // (sugestão automática ≠ validação em branco); o gate exige não-vazio,
    // testável esvaziando o campo manualmente.
    render(
      <AnalisePanel
        podeAnalisar
        jazidaId={JAZIDA_ID}
        analiseAtiva={null}
        evidencias={[]}
        contexto={{ etapaAtual: 1, origem: "jazida" }}
      />
    );

    fireEvent.click(screen.getByRole("button", { name: /^\+ Nova (análise|revisão)$/ }));
    fireEvent.click(screen.getByTestId("calcular-sugestao"));

    const salvar = screen.getByTestId("analise-salvar") as HTMLButtonElement;
    expect(salvar.disabled).toBe(false);

    fireEvent.change(screen.getByTestId("analise-parecer"), { target: { value: "  " } });
    expect((screen.getByTestId("analise-salvar") as HTMLButtonElement).disabled).toBe(true);
  });

  it("chama criarAnaliseAction com o payload do form + memória de cálculo", async () => {
    // Arrange
    render(
      <AnalisePanel
        podeAnalisar
        jazidaId={JAZIDA_ID}
        analiseAtiva={null}
        evidencias={[evidenciaOk("isc_cbr")]}
        contexto={{ etapaAtual: 1, origem: "jazida" }}
      />
    );
    fireEvent.click(screen.getByRole("button", { name: /^\+ Nova (análise|revisão)$/ }));
    fireEvent.click(screen.getByTestId("calcular-sugestao"));

    // Act
    fireEvent.change(screen.getByTestId("analise-parecer"), {
      target: { value: "Parecer humano final." },
    });
    fireEvent.click(screen.getByTestId("analise-salvar"));

    // Assert
    await waitFor(() =>
      expect(criarAnaliseActionMock).toHaveBeenCalledWith(
        expect.objectContaining({ jazida_id: JAZIDA_ID, parecer: "Parecer humano final." }),
        expect.anything(),
        expect.anything()
      )
    );
  });

  it("T-127: pré-preenche CBR médio/mínimo derivado dos ensaios FE02 vinculados", () => {
    // Arrange / Act
    render(
      <AnalisePanel
        podeAnalisar
        jazidaId={JAZIDA_ID}
        analiseAtiva={null}
        evidencias={[]}
        contexto={{ etapaAtual: 1, origem: "jazida" }}
        cbrDerivado={{ n: 2, cbrMedioPct: 10.3, cbrMinimoPct: 8 }}
      />
    );
    fireEvent.click(screen.getByRole("button", { name: /^\+ Nova (análise|revisão)$/ }));

    // Assert — inputs pré-preenchidos (editáveis) + nota de proveniência
    expect((screen.getByLabelText("CBR médio (%)") as HTMLInputElement).value).toBe("10.3");
    expect((screen.getByLabelText("CBR mínimo (%)") as HTMLInputElement).value).toBe("8");
    expect(screen.getByTestId("cbr-derivado-nota")).toHaveTextContent("2 ensaios FE02");
  });

  it("T-127: sem ensaios vinculados os inputs de CBR abrem vazios e sem nota", () => {
    render(
      <AnalisePanel
        podeAnalisar
        jazidaId={JAZIDA_ID}
        analiseAtiva={null}
        evidencias={[]}
        contexto={{ etapaAtual: 1, origem: "jazida" }}
      />
    );
    fireEvent.click(screen.getByRole("button", { name: /^\+ Nova (análise|revisão)$/ }));

    expect((screen.getByLabelText("CBR médio (%)") as HTMLInputElement).value).toBe("");
    expect(screen.queryByTestId("cbr-derivado-nota")).toBeNull();
  });
});
