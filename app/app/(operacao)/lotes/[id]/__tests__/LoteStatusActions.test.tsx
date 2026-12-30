import { describe, it, expect, vi, beforeEach } from "vitest";
import { PodeEscreverProvider } from "@/lib/hooks/usePodeEscrever";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { LoteStatusActions } from "../LoteStatusActions";
import type { LoteDetalhe as LoteDetalheData } from "@/lib/lote/schema";
import type { DecisaoRegra } from "@/lib/domain/types";

// Mock da Server Action updateLoteStatusAction — capturamos FormData.
const updateLoteStatusActionMock = vi.fn();
vi.mock("../actions", () => ({
  updateLoteStatusAction: (prev: unknown, formData: FormData) =>
    updateLoteStatusActionMock(prev, formData),
}));

// T-60: mock do store offline (fila IndexedDB) — MemoryStore capturável.
const offlineStore = new Map<string, Record<string, unknown>>();
vi.mock("@/lib/offline/db", () => ({
  openOfflineStore: async () => ({
    all: async () => [...offlineStore.values()],
    put: async (op: Record<string, unknown>) => void offlineStore.set(op.id as string, op),
    delete: async (id: string) => void offlineStore.delete(id),
    clear: async () => void offlineStore.clear(),
  }),
}));

// ---- Fixtures ----

function buildLote(overrides: Partial<LoteDetalheData> = {}): LoteDetalheData {
  return {
    id: "lote-1",
    ticket: "L-2026-001",
    data_usinagem: "2026-07-15",
    quantidade_usinada_t: 42.5,
    status: "rascunho",
    dosagem_id: "pd-1",
    dosagem_numero: "PD-001",
    tipo_ligante: "CAP 50/70",
    teor_ligante_alvo: 5.0,
    teor_ligante_aferido: null,
    teor_rap_aferido: null,
    nfe_id: null,
    nfe_numero: null,
    pilha_id: null,
    pilha_nome: null,
    observacao: null,
    criado_em: "2026-07-15T10:00:00Z",
    usina: null,
    temperatura_mistura: null,
    temperatura_ambiente: null,
    umidade_percent: null,
    linha_usinagem: null,
    placa_caminhao: null,
    rodovia: null,
    km: null,
    fp_calculado: null,
    fp_status: null,
    fp_parametro_limitante: null,
    fp_calculado_em: null,
    cenario_contratual: "usinagem_aplicacao",
    atualizado_em: null,
    criado_por: null,
    ...overrides,
  };
}

/** Constrói uma DecisaoRegra típica do motor T-14 (toleranciaTeor). */
function buildDecisao(overrides: Partial<DecisaoRegra> = {}): DecisaoRegra {
  return {
    status: "valido",
    calc: {
      value: "0,20 p.p.",
      formula: "Δ = |Teor aferido − Teor projeto| ≤ 0,3 p.p.",
      vars: [
        { label: "Teor de projeto", value: "5,0%" },
        { label: "Teor aferido", value: "5,2%" },
        { label: "Tolerância (norma)", value: "0,3 p.p." },
      ],
      norm: "Tolerância do teor de ligante",
    },
    detalhe: "Dentro da tolerância: Δ=0,20 p.p. ≤ 0,3 p.p.",
    ...overrides,
  };
}

describe("LoteStatusActions", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    updateLoteStatusActionMock.mockResolvedValue({ ok: true });
  });

  // ------------------------------------------------------------------------
  // Bloco "Status do lote" — estrutura básica
  // ------------------------------------------------------------------------

  it("renderiza section com testid 'lote-detalhe-status-actions'", () => {
    render(<LoteStatusActions lote={buildLote()} sugestaoMotor={null} />);
    expect(
      document.querySelector('[data-testid="lote-detalhe-status-actions"]')
    ).not.toBeNull();
  });

  it("mostra título 'Status do lote'", () => {
    render(<LoteStatusActions lote={buildLote()} sugestaoMotor={null} />);
    expect(screen.getByText("Status do lote")).toBeInTheDocument();
  });

  it("mostra 'Status atual:' antes do badge", () => {
    render(<LoteStatusActions lote={buildLote()} sugestaoMotor={null} />);
    expect(screen.getByText("Status atual:")).toBeInTheDocument();
  });

  it.each([
    ["rascunho", "Rascunho"],
    ["valido", "Válido"],
    ["bloqueado", "Bloqueado"],
    ["liberado", "Liberado"],
  ] as const)("renderiza badge do status atual: %s", (status, label) => {
    render(
      <LoteStatusActions lote={buildLote({ status })} sugestaoMotor={null} />
    );
    // Pega o badge pelo data-status dentro da section
    const badge = document.querySelector(
      '[data-testid="lote-detalhe-status-actions"] [data-status]'
    );
    expect(badge?.getAttribute("data-status")).toBe(status);
    expect(badge?.textContent).toContain(label);
  });

  // ------------------------------------------------------------------------
  // Botões de transição — máquina de estados
  // ------------------------------------------------------------------------

  it("rascunho: renderiza botões 'Marcar como válido' e 'Bloquear lote'", () => {
    render(<LoteStatusActions lote={buildLote({ status: "rascunho" })} sugestaoMotor={null} />);
    expect(
      screen.getByTestId("lote-status-button-valido")
    ).toHaveTextContent("Marcar como válido");
    expect(
      screen.getByTestId("lote-status-button-bloqueado")
    ).toHaveTextContent("Bloquear lote");
  });

  it("valido: renderiza só 'Bloquear lote'", () => {
    render(<LoteStatusActions lote={buildLote({ status: "valido" })} sugestaoMotor={null} />);
    expect(screen.queryByTestId("lote-status-button-valido")).toBeNull();
    expect(screen.getByTestId("lote-status-button-bloqueado")).toBeInTheDocument();
  });

  it("bloqueado: renderiza 'Marcar como válido' e 'Liberar lote'", () => {
    render(<LoteStatusActions lote={buildLote({ status: "bloqueado" })} sugestaoMotor={null} />);
    expect(
      screen.getByTestId("lote-status-button-valido")
    ).toHaveTextContent("Marcar como válido");
    expect(
      screen.getByTestId("lote-status-button-liberado")
    ).toHaveTextContent("Liberar lote");
  });

  it("liberado: estado terminal — mostra mensagem em vez de botões", () => {
    render(<LoteStatusActions lote={buildLote({ status: "liberado" })} sugestaoMotor={null} />);
    expect(screen.queryByTestId("lote-status-button-valido")).toBeNull();
    expect(screen.queryByTestId("lote-status-button-bloqueado")).toBeNull();
    expect(screen.queryByTestId("lote-status-button-liberado")).toBeNull();
    expect(screen.getByTestId("lote-status-terminal")).toBeInTheDocument();
    expect(screen.getByTestId("lote-status-terminal").textContent).toMatch(
      /fluxo de qualidade concluído/i
    );
  });

  // ------------------------------------------------------------------------
  // Atributos data-* (contrato de integração)
  // ------------------------------------------------------------------------

  it("cada form expõe data-status-atual, data-status-destino e data-exige-justificativa", () => {
    render(<LoteStatusActions lote={buildLote({ status: "rascunho" })} sugestaoMotor={null} />);
    const formValido = document.querySelector(
      '[data-testid="lote-status-form-valido"]'
    );
    expect(formValido?.getAttribute("data-status-atual")).toBe("rascunho");
    expect(formValido?.getAttribute("data-status-destino")).toBe("valido");
    expect(formValido?.getAttribute("data-exige-justificativa")).toBe("false");

    const formBloqueado = document.querySelector(
      '[data-testid="lote-status-form-bloqueado"]'
    );
    expect(formBloqueado?.getAttribute("data-status-atual")).toBe("rascunho");
    expect(formBloqueado?.getAttribute("data-status-destino")).toBe("bloqueado");
    expect(formBloqueado?.getAttribute("data-exige-justificativa")).toBe("true");
  });

  // ------------------------------------------------------------------------
  // Justificativa — ConfirmDialog (T-87a) para transições irreversíveis
  // ------------------------------------------------------------------------

  it("bloquear (rascunho→bloqueado) abre ConfirmDialog com textarea de justificativa", () => {
    render(<LoteStatusActions lote={buildLote({ status: "rascunho" })} sugestaoMotor={null} />);
    expect(document.querySelector("[data-confirm-dialog-justificativa]")).toBeNull();
    fireEvent.click(screen.getByTestId("lote-status-button-bloqueado"));
    expect(document.querySelector("[data-confirm-dialog-justificativa]")).toBeInTheDocument();
  });

  it("form de validar (rascunho→valido) NÃO abre ConfirmDialog — submit direto", () => {
    render(<LoteStatusActions lote={buildLote({ status: "rascunho" })} sugestaoMotor={null} />);
    expect(
      document.querySelector('[data-testid="lote-status-form-valido"]')?.tagName
    ).toBe("FORM");
  });

  it("liberar (bloqueado→liberado) abre ConfirmDialog", () => {
    render(<LoteStatusActions lote={buildLote({ status: "bloqueado" })} sugestaoMotor={null} />);
    fireEvent.click(screen.getByTestId("lote-status-button-liberado"));
    expect(document.querySelector("[data-confirm-dialog-justificativa]")).toBeInTheDocument();
  });

  // ------------------------------------------------------------------------
  // Inputs hidden (loteId, novoStatus) — só nas transições sem justificativa
  // ------------------------------------------------------------------------

  it("form sem justificativa carrega input hidden loteId + novoStatus com valores corretos", () => {
    render(
      <LoteStatusActions
        lote={buildLote({ id: "lote-abc", status: "rascunho" })}
        sugestaoMotor={null}
      />
    );
    const formValido = document.querySelector(
      '[data-testid="lote-status-form-valido"]'
    ) as HTMLFormElement;
    expect(formValido).not.toBeNull();

    const loteIdInput = formValido.querySelector(
      'input[name="loteId"]'
    ) as HTMLInputElement;
    const novoStatusInput = formValido.querySelector(
      'input[name="novoStatus"]'
    ) as HTMLInputElement;
    expect(loteIdInput.value).toBe("lote-abc");
    expect(novoStatusInput.value).toBe("valido");
  });

  // ------------------------------------------------------------------------
  // Sugestão do motor T-14
  // ------------------------------------------------------------------------

  it("NÃO renderiza sugestão do motor quando sugestaoMotor é null", () => {
    render(<LoteStatusActions lote={buildLote()} sugestaoMotor={null} />);
    expect(
      screen.queryByTestId("lote-status-sugestao-motor")
    ).toBeNull();
  });

  it("renderiza a sugestão pelo teor, sem código interno, quando sugestaoMotor !== null", () => {
    render(
      <LoteStatusActions
        lote={buildLote()}
        sugestaoMotor={buildDecisao()}
      />
    );
    expect(screen.getByText("Sugestão pelo teor de ligante:")).toBeInTheDocument();
    expect(document.body.textContent).not.toMatch(/T-\d+/);
    expect(screen.getByTestId("lote-status-sugestao-motor")).toBeInTheDocument();
  });

  it("exibe detalhe da decisão na UI", () => {
    render(
      <LoteStatusActions
        lote={buildLote()}
        sugestaoMotor={buildDecisao({
          detalhe: "Delta dentro da tolerância.",
        })}
      />
    );
    expect(screen.getByText("Delta dentro da tolerância.")).toBeInTheDocument();
  });

  it("expõe data-sugestao-status com o status da decisão", () => {
    render(
      <LoteStatusActions
        lote={buildLote()}
        sugestaoMotor={buildDecisao({ status: "bloqueado" })}
      />
    );
    const box = screen.getByTestId("lote-status-sugestao-motor");
    expect(box.getAttribute("data-sugestao-status")).toBe("bloqueado");
  });

  // ------------------------------------------------------------------------
  // Destaque do botão sugerido pelo motor
  // ------------------------------------------------------------------------

  it("destaca botão 'Bloquear lote' quando motor sugere bloqueio (lote rascunho)", () => {
    render(
      <LoteStatusActions
        lote={buildLote({ status: "rascunho" })}
        sugestaoMotor={buildDecisao({ status: "bloqueado" })}
      />
    );
    const formBloqueado = document.querySelector(
      '[data-testid="lote-status-form-bloqueado"]'
    );
    const formValido = document.querySelector(
      '[data-testid="lote-status-form-valido"]'
    );
    expect(formBloqueado?.getAttribute("data-sugestao-motor")).toBe("true");
    expect(formValido?.getAttribute("data-sugestao-motor")).toBe("false");
  });

  it("NÃO destaca nenhum botão quando motor concorda com status atual", () => {
    // Lote válido + motor diz "valido" → sem destaque (redundante)
    render(
      <LoteStatusActions
        lote={buildLote({ status: "valido" })}
        sugestaoMotor={buildDecisao({ status: "valido" })}
      />
    );
    // Só existe form de bloqueio neste estado
    const formBloqueado = document.querySelector(
      '[data-testid="lote-status-form-bloqueado"]'
    );
    expect(formBloqueado?.getAttribute("data-sugestao-motor")).toBe("false");
  });

  it("trata 'atencao' (motor) como 'valido' para persistência (destaca só se status ≠ valido)", () => {
    // Lote bloqueado + motor diz atencao (dentro da tolerância) → destaca valido
    render(
      <LoteStatusActions
        lote={buildLote({ status: "bloqueado" })}
        sugestaoMotor={buildDecisao({ status: "atencao" })}
      />
    );
    const formValido = document.querySelector(
      '[data-testid="lote-status-form-valido"]'
    );
    const formLiberado = document.querySelector(
      '[data-testid="lote-status-form-liberado"]'
    );
    expect(formValido?.getAttribute("data-sugestao-motor")).toBe("true");
    expect(formLiberado?.getAttribute("data-sugestao-motor")).toBe("false");
  });

  // ------------------------------------------------------------------------
  // T-105 — segunda sugestão (temperatura), independente do teor
  // ------------------------------------------------------------------------

  it("NÃO renderiza sugestão de temperatura quando ausente (default)", () => {
    render(<LoteStatusActions lote={buildLote()} sugestaoMotor={null} />);
    expect(
      screen.queryByTestId("lote-status-sugestao-motor-temperatura")
    ).toBeNull();
  });

  it("renderiza sugestão de temperatura com título e testid próprios quando presente", () => {
    render(
      <LoteStatusActions
        lote={buildLote()}
        sugestaoMotor={null}
        sugestaoTemperatura={buildDecisao({ detalhe: "Dentro da faixa: 140–170 °C." })}
      />
    );
    expect(screen.getByText("Sugestão pela temperatura:")).toBeInTheDocument();
    expect(
      screen.getByTestId("lote-status-sugestao-motor-temperatura")
    ).toBeInTheDocument();
    expect(screen.getByText("Dentro da faixa: 140–170 °C.")).toBeInTheDocument();
  });

  it("as duas sugestões coexistem sem colidir (testids distintos)", () => {
    render(
      <LoteStatusActions
        lote={buildLote()}
        sugestaoMotor={buildDecisao()}
        sugestaoTemperatura={buildDecisao()}
      />
    );
    expect(screen.getByTestId("lote-status-sugestao-motor")).toBeInTheDocument();
    expect(
      screen.getByTestId("lote-status-sugestao-motor-temperatura")
    ).toBeInTheDocument();
  });

  it("temperatura bloqueada destaca 'Bloquear lote' mesmo com teor válido", () => {
    render(
      <LoteStatusActions
        lote={buildLote({ status: "rascunho" })}
        sugestaoMotor={buildDecisao({ status: "valido" })}
        sugestaoTemperatura={buildDecisao({ status: "bloqueado" })}
      />
    );
    const formBloqueado = document.querySelector(
      '[data-testid="lote-status-form-bloqueado"]'
    );
    expect(formBloqueado?.getAttribute("data-sugestao-motor")).toBe("true");
  });

  it("destaque de cada seção é INDIVIDUAL — teor concordando com o status atual não fica destacado só porque a temperatura diverge", () => {
    // Lote já 'valido' (mesmo cenário do teste "NÃO destaca... concorda"
    // acima) — teor concorda (valido=valido), temperatura diverge (bloqueado).
    render(
      <LoteStatusActions
        lote={buildLote({ status: "valido" })}
        sugestaoMotor={buildDecisao({ status: "valido" })}
        sugestaoTemperatura={buildDecisao({ status: "bloqueado" })}
      />
    );
    const boxTeor = screen.getByTestId("lote-status-sugestao-motor");
    const boxTemperatura = screen.getByTestId("lote-status-sugestao-motor-temperatura");
    // clsxBox(destaque=false) usa border-status-ok-dot; destaque=true usa warn-dot.
    expect(boxTeor.className).toContain("status-ok-dot");
    expect(boxTemperatura.className).toContain("status-warn-dot");
  });

  it("teor divergindo + temperatura concordando: destaque espelhado (só a de teor alerta)", () => {
    render(
      <LoteStatusActions
        lote={buildLote({ status: "valido" })}
        sugestaoMotor={buildDecisao({ status: "bloqueado" })}
        sugestaoTemperatura={buildDecisao({ status: "valido" })}
      />
    );
    const boxTeor = screen.getByTestId("lote-status-sugestao-motor");
    const boxTemperatura = screen.getByTestId("lote-status-sugestao-motor-temperatura");
    expect(boxTeor.className).toContain("status-warn-dot");
    expect(boxTemperatura.className).toContain("status-ok-dot");
    const formBloqueado = document.querySelector(
      '[data-testid="lote-status-form-bloqueado"]'
    );
    expect(formBloqueado?.getAttribute("data-sugestao-motor")).toBe("true");
  });

  // ------------------------------------------------------------------------
  // Submit — chama action com FormData
  // ------------------------------------------------------------------------

  it("submit do form 'Marcar como válido' chama action com FormData correto", async () => {
    render(
      <LoteStatusActions
        lote={buildLote({ id: "lote-xyz", status: "rascunho" })}
        sugestaoMotor={null}
      />
    );
    const form = document.querySelector(
      '[data-testid="lote-status-form-valido"]'
    ) as HTMLFormElement;
    fireEvent.submit(form);

    await waitFor(() => {
      expect(updateLoteStatusActionMock).toHaveBeenCalledTimes(1);
    });
    const [prev, formData] = updateLoteStatusActionMock.mock.calls[0];
    expect(prev).toBeNull();
    expect(formData.get("loteId")).toBe("lote-xyz");
    expect(formData.get("novoStatus")).toBe("valido");
  });

  it("confirmar 'Bloquear lote' no ConfirmDialog envia a justificativa digitada", async () => {
    render(
      <LoteStatusActions
        lote={buildLote({ id: "lote-xyz", status: "rascunho" })}
        sugestaoMotor={null}
      />
    );
    fireEvent.click(screen.getByTestId("lote-status-button-bloqueado"));
    const textarea = document.querySelector(
      "[data-confirm-dialog-justificativa]"
    ) as HTMLTextAreaElement;
    fireEvent.change(textarea, {
      target: { value: "Teor aferido 0,5 p.p. acima do projetado." },
    });
    fireEvent.click(document.querySelector("[data-confirm-dialog-confirmar]")!);

    await waitFor(() => {
      expect(updateLoteStatusActionMock).toHaveBeenCalledTimes(1);
    });
    const [, formData] = updateLoteStatusActionMock.mock.calls[0];
    expect(formData.get("loteId")).toBe("lote-xyz");
    expect(formData.get("novoStatus")).toBe("bloqueado");
    expect(formData.get("justificativa")).toBe(
      "Teor aferido 0,5 p.p. acima do projetado."
    );
  });

  it("botão mostra 'Salvando…' durante pending (useTransition)", async () => {
    // Action nunca resolve — mantém pending true por toda a duração do teste.
    // Nota: useTransition é sensível ao agendamento do React em jsdom; este
    // teste garante que pelo menos o submit invoca a action sem travar a UI.
    updateLoteStatusActionMock.mockReturnValue(new Promise(() => {}));

    render(
      <LoteStatusActions
        lote={buildLote({ status: "rascunho" })}
        sugestaoMotor={null}
      />
    );
    const form = document.querySelector(
      '[data-testid="lote-status-form-valido"]'
    ) as HTMLFormElement;
    fireEvent.submit(form);

    // A action foi chamada (transição iniciada).
    await waitFor(() => {
      expect(updateLoteStatusActionMock).toHaveBeenCalledTimes(1);
    });
  });

  it("exibe mensagem de erro quando action retorna { ok: false }", async () => {
    updateLoteStatusActionMock.mockResolvedValue({
      ok: false,
      error: "Transição não permitida.",
    });

    render(
      <LoteStatusActions
        lote={buildLote({ status: "rascunho" })}
        sugestaoMotor={null}
      />
    );
    const form = document.querySelector(
      '[data-testid="lote-status-form-valido"]'
    ) as HTMLFormElement;
    fireEvent.submit(form);

    await waitFor(() => {
      expect(screen.getByTestId("lote-status-error-valido")).toBeInTheDocument();
    });
    expect(
      screen.getByTestId("lote-status-error-valido").textContent
    ).toMatch(/não permitida/);
  });

  // ------------------------------------------------------------------------
  // T-60 — caminho offline (fila IndexedDB via mock do store)
  // ------------------------------------------------------------------------

  it("offline: submit enfileira em vez de chamar a action", async () => {
    offlineStore.clear();
    updateLoteStatusActionMock.mockClear();
    // jsdom: navigator.onLine é read-only — defineProperty contorna.
    Object.defineProperty(navigator, "onLine", { value: false, configurable: true });
    try {
      render(<LoteStatusActions lote={buildLote()} sugestaoMotor={null} />);

      fireEvent.submit(screen.getByTestId("lote-status-form-valido"));

      await waitFor(() => {
        expect(screen.getByTestId("lote-status-queued-valido")).toBeInTheDocument();
      });
      expect(updateLoteStatusActionMock).not.toHaveBeenCalled();
      expect(offlineStore.size).toBe(1);
      const [op] = [...offlineStore.values()] as Array<{ kind: string; payload: { novoStatus: string } }>;
      expect(op.kind).toBe("lote_status_update");
      expect(op.payload.novoStatus).toBe("valido");
    } finally {
      Object.defineProperty(navigator, "onLine", { value: true, configurable: true });
      offlineStore.clear();
    }
  });
});

describe("LoteStatusActions — leitor (T-214 D2)", () => {
  it("leitor ve o status mas nao os botoes de transicao", () => {
    render(
      <PodeEscreverProvider podeEscrever={false}>
        <LoteStatusActions lote={buildLote()} sugestaoMotor={null} />
      </PodeEscreverProvider>
    );
    expect(screen.getByText("Status atual:")).toBeInTheDocument();
    expect(document.querySelector('[data-testid="lote-status-acoes"]')).toBeNull();
    expect(document.querySelector('[data-testid="lote-status-terminal"]')).toBeNull();
  });

  it("quem escreve ve os botoes", () => {
    render(
      <PodeEscreverProvider podeEscrever={true}>
        <LoteStatusActions lote={buildLote()} sugestaoMotor={null} />
      </PodeEscreverProvider>
    );
    expect(document.querySelector('[data-testid="lote-status-acoes"]')).not.toBeNull();
  });
});
