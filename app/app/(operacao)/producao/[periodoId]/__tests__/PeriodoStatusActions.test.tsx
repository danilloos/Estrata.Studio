import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import {
  PeriodoStatusActions,
  type PeriodoStatusActionsProps,
} from "../PeriodoStatusActions";
import type { PeriodoMedicaoDetalhe } from "@/lib/trecho/periodo/schema";
import { JUSTIFICATIVA_MIN } from "@/lib/trecho/status";

/**
 * PeriodoStatusActions (T-29.B) — testes do bloco de transições de status.
 *
 * Cobre:
 *   - renderização por status atual (aberto, em_fechamento, fechado, cancelado)
 *   - conjunto correto de botões por status (máquina PERIODO_TRANSICOES)
 *   - textarea de justificativa aparece apenas quando exigida
 *   - submissão invoca action com FormData (periodoId + novoStatus + justificativa?)
 *   - surfacing de erro server-side no form
 *   - estado terminal (cancelado) mostra mensagem informativa
 */

// Mock da Server Action — captura FormData.
const updatePeriodoStatusActionMock = vi.fn();
vi.mock("../actions", () => ({
  updatePeriodoStatusAction: (prev: unknown, formData: FormData) =>
    updatePeriodoStatusActionMock(prev, formData),
}));

// T-272 F7: reabrir período fechado nunca vai para a fila offline (DECISÃO-109); os demais destinos seguem na fila.
const enqueueOfflineOpMock = vi.fn();
const isOfflineMock = vi.fn(() => false);
vi.mock("@/lib/offline/submit", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/offline/submit")>()),
  enqueueOfflineOp: (...args: unknown[]) => enqueueOfflineOpMock(...args),
  isOffline: () => isOfflineMock(),
}));

const PERIODO_ID = "22222222-2222-2222-2222-222222222222";

function buildPeriodo(
  overrides: Partial<PeriodoMedicaoDetalhe> = {}
): PeriodoMedicaoDetalhe {
  return {
    id: PERIODO_ID,
    mes_referencia: "2026-07-01",
    numero: 1,
    status: "aberto",
    aberto_em: "2026-07-01",
    fechado_em: null,
    valor_acumulado: null,
    empreiteira_id: "e-1",
    empreiteira_nome: "Construtora ABC",
    qtd_etapas: 0,
    criado_em: "2026-07-01T10:00:00Z",
    atualizado_em: null,
    ...overrides,
  };
}

function renderWith(periodo: PeriodoMedicaoDetalhe, podeReabrir?: boolean, podeVerValor = false) {
  const props: PeriodoStatusActionsProps = { periodo, podeReabrir, podeVerValor };
  return render(<PeriodoStatusActions {...props} />);
}

describe("PeriodoStatusActions", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    updatePeriodoStatusActionMock.mockResolvedValue({ ok: true });
    isOfflineMock.mockReturnValue(false);
    enqueueOfflineOpMock.mockResolvedValue(true);
  });

  // -------------------------------------------------------------------------
  // Renderização por status atual
  // -------------------------------------------------------------------------
  it("renderiza section com aria-label e testid", () => {
    renderWith(buildPeriodo());
    expect(
      screen.getByTestId("periodo-status-actions")
    ).toBeInTheDocument();
    expect(
      screen.getByRole("region", { name: "Status do período" })
    ).toBeInTheDocument();
  });

  it("mostra status atual como badge com label pt-BR", () => {
    renderWith(buildPeriodo({ status: "aberto" }));
    expect(screen.getByText("Aberto")).toBeInTheDocument();
  });

  it("mostra timestamp de fechamento quando período fechado", () => {
    renderWith(
      buildPeriodo({
        status: "fechado",
        fechado_em: "2026-07-29T15:30:00Z",
      })
    );
    // O texto inclui "fechado em" — não testamos o formato exato porque
    // depende do timezone do JSDOM. Verificamos a substring.
    expect(screen.getByText(/fechado em/)).toBeInTheDocument();
  });

  it("mostra valor acumulado quando período fechado", () => {
    renderWith(
      buildPeriodo({
        status: "fechado",
        valor_acumulado: 12345.67,
        fechado_em: "2026-07-29T15:30:00Z",
      }),
      undefined,
      true
    );
    // 12345.67 → formatado pt-BR: "12.345,67"
    expect(screen.getByText(/12\.345,67/)).toBeInTheDocument();
  });

  it("operador não vê o valor acumulado do período fechado", () => {
    renderWith(
      buildPeriodo({ status: "fechado", valor_acumulado: null, fechado_em: "2026-07-29T15:30:00Z" })
    );
    expect(screen.getByText(/fechado em/)).toBeInTheDocument();
    expect(screen.queryByText(/valor acumulado/i)).toBeNull();
    expect(screen.queryByText(/R\$/)).toBeNull();
  });

  it("sem permissão de valor, mesmo um valor que chegue na prop não aparece", () => {
    renderWith(buildPeriodo({ status: "fechado", valor_acumulado: 999, fechado_em: "2026-07-29T15:30:00Z" }));
    expect(screen.queryByText(/999/)).toBeNull();
  });

  // -------------------------------------------------------------------------
  // Botões de transição por status
  // -------------------------------------------------------------------------
  it("aberto renderiza 3 botões: Iniciar fechamento, Fechar período, Cancelar", () => {
    renderWith(buildPeriodo({ status: "aberto" }));
    expect(
      screen.getByTestId("periodo-status-button-em_fechamento")
    ).toHaveTextContent("Iniciar fechamento");
    expect(
      screen.getByTestId("periodo-status-button-fechado")
    ).toHaveTextContent("Fechar período");
    expect(
      screen.getByTestId("periodo-status-button-cancelado")
    ).toHaveTextContent("Cancelar período");
    // Reabrir NÃO disponível a partir de aberto.
    expect(
      screen.queryByTestId("periodo-status-button-aberto")
    ).not.toBeInTheDocument();
  });

  it("em_fechamento renderiza 3 botões: Reabrir, Fechar período, Cancelar", () => {
    renderWith(buildPeriodo({ status: "em_fechamento" }));
    expect(
      screen.getByTestId("periodo-status-button-aberto")
    ).toHaveTextContent("Reabrir período");
    expect(
      screen.getByTestId("periodo-status-button-fechado")
    ).toBeInTheDocument();
    expect(
      screen.getByTestId("periodo-status-button-cancelado")
    ).toBeInTheDocument();
    // Iniciar fechamento não disponível (já está em fechamento).
    expect(
      screen.queryByTestId("periodo-status-button-em_fechamento")
    ).not.toBeInTheDocument();
  });

  it("fechado renderiza apenas Cancelar (trigger DB restringe)", () => {
    renderWith(
      buildPeriodo({
        status: "fechado",
        fechado_em: "2026-07-29T15:30:00Z",
      })
    );
    expect(
      screen.getByTestId("periodo-status-button-cancelado")
    ).toBeInTheDocument();
    expect(
      screen.queryByTestId("periodo-status-button-aberto")
    ).not.toBeInTheDocument();
    expect(
      screen.queryByTestId("periodo-status-button-em_fechamento")
    ).not.toBeInTheDocument();
    expect(
      screen.queryByTestId("periodo-status-button-fechado")
    ).not.toBeInTheDocument();
  });

  // T-272 F7 (DECISÃO-109/114): "Reabrir período" no fechado, só para quem a página diz que pode (admin/gestor).
  describe("reabrir período fechado (T-272 F7)", () => {
    const fechado = () => buildPeriodo({ status: "fechado", fechado_em: "2026-07-29T15:30:00Z" });
    const JUST = "Erro de medição na base do trecho";

    function preencheEConfirma(texto: string) {
      fireEvent.click(screen.getByTestId("periodo-status-button-aberto"));
      const textarea = document.querySelector("[data-confirm-dialog-justificativa]") as HTMLTextAreaElement;
      fireEvent.change(textarea, { target: { value: texto } });
      fireEvent.click(document.querySelector("[data-confirm-dialog-confirmar]")!);
    }

    it("podeReabrir=true: mostra 'Reabrir período' com justificativa obrigatória, ao lado de Cancelar", () => {
      renderWith(fechado(), true);
      expect(screen.getByTestId("periodo-status-button-aberto")).toHaveTextContent("Reabrir período");
      expect(screen.getByTestId("periodo-status-form-aberto")).toHaveAttribute("data-exige-justificativa", "true");
      expect(screen.getByTestId("periodo-status-button-cancelado")).toBeInTheDocument();
    });

    it("podeReabrir=false (operador): esconde 'Reabrir período'", () => {
      renderWith(fechado(), false);
      expect(screen.queryByTestId("periodo-status-button-aberto")).not.toBeInTheDocument();
      expect(screen.getByTestId("periodo-status-button-cancelado")).toBeInTheDocument();
    });

    it("confirmar envia novoStatus=aberto com a justificativa digitada", async () => {
      renderWith(fechado(), true);
      preencheEConfirma(JUST);
      await waitFor(() => expect(updatePeriodoStatusActionMock).toHaveBeenCalledTimes(1));
      const fd: FormData = updatePeriodoStatusActionMock.mock.calls[0][1];
      expect(fd.get("periodoId")).toBe(PERIODO_ID);
      expect(fd.get("novoStatus")).toBe("aberto");
      expect(fd.get("justificativa")).toBe(JUST);
    });

    it("offline: a reabertura NÃO entra na fila; chama a action online", async () => {
      isOfflineMock.mockReturnValue(true);
      renderWith(fechado(), true);
      preencheEConfirma(JUST);
      await waitFor(() => expect(updatePeriodoStatusActionMock).toHaveBeenCalledTimes(1));
      expect(enqueueOfflineOpMock).not.toHaveBeenCalled();
    });

    it("offline: reabrir de em_fechamento continua indo para a fila", async () => {
      isOfflineMock.mockReturnValue(true);
      renderWith(buildPeriodo({ status: "em_fechamento" }), true);
      preencheEConfirma(JUST);
      await waitFor(() => expect(enqueueOfflineOpMock).toHaveBeenCalledTimes(1));
      expect(updatePeriodoStatusActionMock).not.toHaveBeenCalled();
    });
  });

  // Avisos do diálogo por transição: só o que é verdade (reabrir e fechar se desfazem; cancelar não).
  describe("aviso do diálogo por transição", () => {
    const abre = (target: string) =>
      fireEvent.click(screen.getByTestId(`periodo-status-button-${target}`));
    const descricao = () =>
      (document.querySelector("[data-confirm-dialog]") as HTMLElement).textContent ?? "";

    it("reabrir: não diz que não pode ser desfeita; diz que fica na trilha de auditoria", () => {
      renderWith(buildPeriodo({ status: "fechado", fechado_em: "2026-07-29T15:30:00Z" }), true);
      abre("aberto");
      expect(descricao()).toContain(
        "A reabertura fica registrada na trilha de auditoria, com a justificativa."
      );
      expect(descricao()).not.toMatch(/não pode ser desfeita/);
    });

    it("fechar: não diz que não pode ser desfeita (o gestor reabre)", () => {
      renderWith(buildPeriodo({ status: "aberto" }));
      abre("fechado");
      expect(descricao()).toContain("O gestor ou o admin pode reabrir o período depois.");
      expect(descricao()).not.toMatch(/não pode ser desfeita/);
    });

    it("cancelar (estado terminal): mantém o aviso de que não pode ser desfeita", () => {
      renderWith(buildPeriodo({ status: "aberto" }));
      abre("cancelado");
      expect(descricao()).toMatch(/não pode ser desfeita/);
    });
  });

  // Justificativa curta ou recusa do servidor: o diálogo fica aberto (D3 do passe visual de 2026-12-04).
  describe("reabrir: justificativa curta e recusa do servidor", () => {
    const fechado = () => buildPeriodo({ status: "fechado", fechado_em: "2026-07-29T15:30:00Z" });
    const ta = () =>
      document.querySelector("[data-confirm-dialog-justificativa]") as HTMLTextAreaElement | null;
    const confirmar = () => fireEvent.click(document.querySelector("[data-confirm-dialog-confirmar]")!);

    it("texto abaixo do mínimo: action não é chamada, diálogo e texto ficam, mensagem junto do campo", () => {
      renderWith(fechado(), true);
      fireEvent.click(screen.getByTestId("periodo-status-button-aberto"));
      expect(screen.getByTestId("periodo-status-dialog-dica-aberto")).toHaveTextContent(
        `mínimo de ${JUSTIFICATIVA_MIN} caracteres`
      );
      fireEvent.change(ta()!, { target: { value: "curto" } });
      confirmar();
      expect(updatePeriodoStatusActionMock).not.toHaveBeenCalled();
      expect(ta()!.value).toBe("curto");
      expect(screen.getByTestId("periodo-status-dialog-erro-aberto")).toHaveTextContent(
        `A justificativa precisa de pelo menos ${JUSTIFICATIVA_MIN} caracteres.`
      );
    });

    it("servidor recusa: diálogo fica aberto com o texto e a frase do servidor", async () => {
      updatePeriodoStatusActionMock.mockResolvedValue({ ok: false, error: "Recusado pelo banco." });
      renderWith(fechado(), true);
      fireEvent.click(screen.getByTestId("periodo-status-button-aberto"));
      fireEvent.change(ta()!, { target: { value: "Erro de medição na base do trecho" } });
      confirmar();
      await waitFor(() =>
        expect(screen.getByTestId("periodo-status-dialog-erro-aberto")).toHaveTextContent(
          "Recusado pelo banco."
        )
      );
      expect(ta()!.value).toBe("Erro de medição na base do trecho");
    });
  });

  it("cancelado mostra mensagem de estado terminal — sem botões", () => {
    renderWith(buildPeriodo({ status: "cancelado" }));
    expect(
      screen.getByTestId("periodo-status-terminal")
    ).toBeInTheDocument();
    expect(
      screen.getByText(/Período cancelado — estado terminal/)
    ).toBeInTheDocument();
    expect(
      screen.queryByTestId("periodo-status-acoes")
    ).not.toBeInTheDocument();
  });

  // -------------------------------------------------------------------------
  // Justificativa — ConfirmDialog (T-87a) para transições irreversíveis
  // -------------------------------------------------------------------------
  it("'Cancelar' (qualquer origem) abre ConfirmDialog com textarea de justificativa", () => {
    renderWith(buildPeriodo({ status: "aberto" }));
    const formCancelar = screen.getByTestId("periodo-status-form-cancelado");
    expect(formCancelar).toHaveAttribute(
      "data-exige-justificativa",
      "true"
    );
    expect(document.querySelector("[data-confirm-dialog-justificativa]")).toBeNull();
    fireEvent.click(screen.getByTestId("periodo-status-button-cancelado"));
    expect(document.querySelector("[data-confirm-dialog-justificativa]")).toBeInTheDocument();
  });

  it("'Reabrir' (em_fechamento) abre ConfirmDialog com textarea de justificativa", () => {
    renderWith(buildPeriodo({ status: "em_fechamento" }));
    const formReabrir = screen.getByTestId("periodo-status-form-aberto");
    expect(formReabrir).toHaveAttribute(
      "data-exige-justificativa",
      "true"
    );
    fireEvent.click(screen.getByTestId("periodo-status-button-aberto"));
    expect(document.querySelector("[data-confirm-dialog-justificativa]")).toBeInTheDocument();
  });

  // 2026-08-29: "fechar período" entrou em exigeJustificativaPeriodo (DS
  // §6.3 ação irreversível) — antes era opcional/sem diálogo.
  it("'Fechar período' (aberto) abre ConfirmDialog com textarea de justificativa", () => {
    renderWith(buildPeriodo({ status: "aberto" }));
    const formFechar = screen.getByTestId("periodo-status-form-fechado");
    expect(formFechar).toHaveAttribute("data-exige-justificativa", "true");
    expect(document.querySelector("[data-confirm-dialog-justificativa]")).toBeNull();
    fireEvent.click(screen.getByTestId("periodo-status-button-fechado"));
    expect(document.querySelector("[data-confirm-dialog-justificativa]")).toBeInTheDocument();
  });

  it("form 'Iniciar fechamento' (aberto) NÃO tem textarea", () => {
    renderWith(buildPeriodo({ status: "aberto" }));
    const formIniciar = screen.getByTestId(
      "periodo-status-form-em_fechamento"
    );
    expect(formIniciar).toHaveAttribute(
      "data-exige-justificativa",
      "false"
    );
  });

  // -------------------------------------------------------------------------
  // Submissão
  // -------------------------------------------------------------------------
  it("confirmar 'Fechar período' no ConfirmDialog envia periodoId + novoStatus=fechado + justificativa", async () => {
    renderWith(buildPeriodo({ status: "aberto" }));
    fireEvent.click(screen.getByTestId("periodo-status-button-fechado"));
    const textarea = document.querySelector(
      "[data-confirm-dialog-justificativa]"
    ) as HTMLTextAreaElement;
    fireEvent.change(textarea, {
      target: { value: "Produção do mês integralmente medida e conferida." },
    });
    fireEvent.click(document.querySelector("[data-confirm-dialog-confirmar]")!);

    await waitFor(() => {
      expect(updatePeriodoStatusActionMock).toHaveBeenCalledTimes(1);
    });

    const formData: FormData =
      updatePeriodoStatusActionMock.mock.calls[0][1];
    expect(formData.get("periodoId")).toBe(PERIODO_ID);
    expect(formData.get("novoStatus")).toBe("fechado");
    expect(formData.get("justificativa")).toBe(
      "Produção do mês integralmente medida e conferida."
    );
  });

  it("confirmar 'Cancelar' no ConfirmDialog envia a justificativa digitada", async () => {
    renderWith(buildPeriodo({ status: "aberto" }));
    fireEvent.click(screen.getByTestId("periodo-status-button-cancelado"));
    const textarea = document.querySelector(
      "[data-confirm-dialog-justificativa]"
    ) as HTMLTextAreaElement;
    fireEvent.change(textarea, {
      target: { value: "Período aberto por engano sem lançamentos." },
    });
    fireEvent.click(document.querySelector("[data-confirm-dialog-confirmar]")!);

    await waitFor(() => {
      expect(updatePeriodoStatusActionMock).toHaveBeenCalledTimes(1);
    });

    const formData: FormData =
      updatePeriodoStatusActionMock.mock.calls[0][1];
    expect(formData.get("periodoId")).toBe(PERIODO_ID);
    expect(formData.get("novoStatus")).toBe("cancelado");
    expect(formData.get("justificativa")).toBe(
      "Período aberto por engano sem lançamentos."
    );
  });

  it("submit mostra erro retornado pela action (transição inválida)", async () => {
    updatePeriodoStatusActionMock.mockResolvedValue({
      ok: false,
      error: "Transição aberto → aberto não é permitida.",
    });

    renderWith(buildPeriodo({ status: "aberto" }));
    fireEvent.click(screen.getByTestId("periodo-status-button-fechado"));
    const textarea = document.querySelector(
      "[data-confirm-dialog-justificativa]"
    ) as HTMLTextAreaElement;
    fireEvent.change(textarea, {
      target: { value: "Produção do mês integralmente medida e conferida." },
    });
    fireEvent.click(document.querySelector("[data-confirm-dialog-confirmar]")!);

    await waitFor(() => {
      expect(
        // Mudou de propósito (D3): a recusa fica no diálogo, que continua aberto; antes o diálogo fechava
        // e a frase aparecia só sob o botão (`periodo-status-error-fechado`, que volta a aparecer ao cancelar).
        screen.getByTestId("periodo-status-dialog-erro-fechado")
      ).toHaveTextContent("Transição aberto → aberto não é permitida.");
    });
  });

  it("botão dispara transição durante pending (useTransition)", async () => {
    // Action nunca resolve — mantém pending true por toda a duração do teste.
    // Nota: useTransition é sensível ao agendamento do React em jsdom; este
    // teste garante que o submit invoca a action sem travar a UI. O texto
    // "Salvando…" é difícil de asserir confiavelmente em JSDOM (timing de
    // re-render), então verificamos o efeito observável: action foi chamada.
    updatePeriodoStatusActionMock.mockReturnValue(new Promise(() => {}));

    renderWith(buildPeriodo({ status: "aberto" }));
    fireEvent.click(
      screen.getByTestId("periodo-status-button-em_fechamento")
    );

    await waitFor(() => {
      expect(updatePeriodoStatusActionMock).toHaveBeenCalledTimes(1);
    });
  });
});

describe("PeriodoStatusActions — lançamentos sem valor na confirmação do fechamento", () => {
  const abrirFechar = (props: Partial<PeriodoStatusActionsProps>) => {
    render(<PeriodoStatusActions periodo={buildPeriodo({ status: "aberto" })} {...props} />);
    fireEvent.click(screen.getByTestId("periodo-status-button-fechado"));
  };

  it("quem vê valor: a confirmação diz quantos lançamentos estão sem valor e que não entram na soma", () => {
    abrirFechar({ podeVerValor: true, lancamentosSemValor: 3 });
    expect(
      screen.getByText(/3 lançamentos sem valor em reais\. O valor acumulado do período não conta esses lançamentos\./)
    ).toBeInTheDocument();
  });

  it("um lançamento: frase no singular", () => {
    abrirFechar({ podeVerValor: true, lancamentosSemValor: 1 });
    expect(screen.getByText(/ 1 lançamento sem valor em reais\./)).toBeInTheDocument();
  });

  it("nenhum lançamento sem valor: sem aviso", () => {
    abrirFechar({ podeVerValor: true, lancamentosSemValor: 0 });
    expect(screen.queryByText(/sem valor em reais/)).toBeNull();
  });

  it("quem não vê valor: sem aviso, mesmo que a contagem chegue na prop", () => {
    abrirFechar({ podeVerValor: false, lancamentosSemValor: 3 });
    expect(screen.queryByText(/sem valor em reais/)).toBeNull();
  });

  it("o aviso não bloqueia: a justificativa continua confirmando o fechamento", async () => {
    abrirFechar({ podeVerValor: true, lancamentosSemValor: 2 });
    fireEvent.change(document.querySelector("[data-confirm-dialog-justificativa]") as HTMLTextAreaElement, {
      target: { value: "Fechamento do mês de julho." },
    });
    fireEvent.click(document.querySelector("[data-confirm-dialog-confirmar]")!);
    await waitFor(() => expect(updatePeriodoStatusActionMock).toHaveBeenCalledTimes(1));
  });
});
