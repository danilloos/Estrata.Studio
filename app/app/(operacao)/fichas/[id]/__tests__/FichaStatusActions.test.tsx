/**
 * Testes do FichaStatusActions (T-40.0).
 *
 * Padrão espelhado em `lotes/[id]/__tests__/LoteStatusActions.test.tsx`:
 *   - Mock da Server Action updateFichaStatusAction.
 *   - Fixture tipada FichaDetalheRow com buildFicha(overrides).
 *   - Cobertura da state machine (FICHA_TRANSICOES) + data-* contratos.
 *
 * Cobre:
 *   - Renderização básica (section + título + status atual badge).
 *   - Botões por estado (rascunho, em_coleta, em_ensaio, validado, descartado).
 *   - Estado terminal (descartado) mostra mensagem em vez de botões.
 *   - Textarea condicional de justificativa (descartado/reprovado/repetido).
 *   - Select de parecer técnico (validado/reprovado/repetido).
 *   - Inputs hidden (fichaId + novoStatus).
 *   - Submit chama action com FormData correto.
 *   - Erro inline quando action retorna { ok: false }.
 */
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { FichaStatusActions } from "../FichaStatusActions";
import type { FichaDetalheRow as FichaDetalheData } from "@/lib/ficha/schema";

// Mock da Server Action updateFichaStatusAction — capturamos FormData.
const updateFichaStatusActionMock = vi.fn();
vi.mock("../../actions", () => ({
  updateFichaStatusAction: (prev: unknown, formData: FormData) =>
    updateFichaStatusActionMock(prev, formData),
}));

// ---- Fixtures ----

function buildFicha(
  overrides: Partial<FichaDetalheData> = {}
): FichaDetalheData {
  return {
    id: "ficha-1",
    unique_id: "FE17-2026-000001",
    codigo_exibicao: "PCS-000001",
    fe_code: "FE17",
    familia: "ligantes",
    variante: null,
    unidade: "Lab Central",
    obra: "Obra BR-116",
    rodovia: null,
    pista: null,
    registro_num: null,
    estaca_km: "423+500",
    faixa: null,
    posicao: null,
    hora_ensaio: null,
    contrato: "001/2026",
    data_coleta: "2026-08-01",
    data_ensaio: "2026-08-02",
    atributos: {},
    resultado_bruto: {},
    resultado_calc: null,
    inconsistencias: null,
    status: "rascunho",
    parecer: null,
    versao: 1,
    motivo_reprovacao: null,
    coletado_por: null,
    ensaiado_por: null,
    validado_por: null,
    validado_em: null,
    ensaio_id: null,
    projeto_dosagem_id: null,
    lote_usinagem_id: null,
    nfe_id: null,
    nfe_numero: null,
    criado_por: null,
    criado_em: "2026-08-01T10:00:00Z",
    atualizado_em: "2026-08-01T10:00:00Z",
    badge_status: "rascunho",
    ...overrides,
  };
}

describe("FichaStatusActions", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    updateFichaStatusActionMock.mockResolvedValue({ ok: true });
  });

  // ------------------------------------------------------------------------
  // Bloco "Status da ficha" — estrutura básica
  // ------------------------------------------------------------------------

  it("renderiza section com testid 'ficha-detalhe-status-actions'", () => {
    render(<FichaStatusActions ficha={buildFicha()} />);
    expect(
      document.querySelector('[data-testid="ficha-detalhe-status-actions"]')
    ).not.toBeNull();
  });

  it("mostra título 'Status da ficha' e label 'Status atual:'", () => {
    render(<FichaStatusActions ficha={buildFicha()} />);
    expect(screen.getByText("Status da ficha")).toBeInTheDocument();
    expect(screen.getByText("Status atual:")).toBeInTheDocument();
  });

  it("renderiza <StatusBadge> com badge_status mapeado dentro da section", () => {
    // fichaToBadgeStatus("validado") = "aprovado" — o StatusBadge renderiza
    // data-status com o valor mapeado para o design system (StatusBadgeStatus),
    // não o status bruto da ficha.
    render(<FichaStatusActions ficha={buildFicha({ status: "validado" })} />);
    const badge = document.querySelector(
      '[data-testid="ficha-detalhe-status-actions"] [data-status]'
    );
    expect(badge).not.toBeNull();
    expect(badge?.getAttribute("data-status")).toBe("aprovado");
  });

  // ------------------------------------------------------------------------
  // Botões de transição — state machine FICHA_TRANSICOES
  // ------------------------------------------------------------------------

  it("podeDescartar=false (0227): esconde Descartar e mantém a transição de preenchimento", () => {
    render(<FichaStatusActions ficha={buildFicha({ status: "rascunho" })} podeDescartar={false} />);
    expect(screen.getByTestId("ficha-status-button-em_coleta")).toBeInTheDocument();
    expect(screen.queryByTestId("ficha-status-button-descartado")).not.toBeInTheDocument();
  });

  it("destinosPermitidos (0227, laboratório): mostra só o que a action aceita (voltar a rascunho sim, validar/reprovar não)", () => {
    render(
      <FichaStatusActions
        ficha={buildFicha({ status: "em_ensaio" })}
        podeValidar
        destinosPermitidos={["rascunho"]}
      />
    );
    expect(screen.getByTestId("ficha-status-button-rascunho")).toBeInTheDocument();
    expect(screen.queryByTestId("ficha-status-button-validado")).not.toBeInTheDocument();
    expect(screen.queryByTestId("ficha-status-button-reprovado")).not.toBeInTheDocument();
    expect(screen.queryByTestId("ficha-status-button-descartado")).not.toBeInTheDocument();
  });

  it("rascunho: renderiza botão para em_coleta", () => {
    render(<FichaStatusActions ficha={buildFicha({ status: "rascunho" })} />);
    // FICHA_TRANSICOES.rascunho = ['em_coleta', 'descartado']
    expect(
      screen.getByTestId("ficha-status-button-em_coleta")
    ).toBeInTheDocument();
    expect(
      screen.getByTestId("ficha-status-button-descartado")
    ).toBeInTheDocument();
  });

  it("validado: renderiza botões para reprovado e repetido (não terminal)", () => {
    render(<FichaStatusActions ficha={buildFicha({ status: "validado" })} podeValidar />);
    // FICHA_TRANSICOES.validado = ['reprovado', 'repetido']
    expect(
      screen.getByTestId("ficha-status-button-reprovado")
    ).toBeInTheDocument();
    expect(
      screen.getByTestId("ficha-status-button-repetido")
    ).toBeInTheDocument();
  });

  it("descartado: estado terminal — mostra mensagem e nenhum botão", () => {
    render(<FichaStatusActions ficha={buildFicha({ status: "descartado" })} />);
    expect(screen.getByTestId("ficha-status-terminal")).toBeInTheDocument();
    expect(screen.getByTestId("ficha-status-terminal").textContent).toMatch(
      /estado terminal/i
    );
    // Nenhum botão de transição
    expect(
      screen.queryByTestId("ficha-status-button-em_coleta")
    ).toBeNull();
    expect(
      screen.queryByTestId("ficha-status-button-descartado")
    ).toBeNull();
  });

  // ------------------------------------------------------------------------
  // T-272 F11 (DECISÃO-116) — validar/reprovar/repetir só para gestor da obra e admin
  // (mesmo `podeValidar` da grade, vindo de `ehValidadorFicha` na página). Oculto, não desabilitado.
  // ------------------------------------------------------------------------

  it("operador (podeValidar=false): em_ensaio não mostra validar, mas mostra descartar", () => {
    render(<FichaStatusActions ficha={buildFicha({ status: "em_ensaio" })} podeValidar={false} />);
    expect(screen.queryByTestId("ficha-status-button-validado")).toBeNull();
    expect(screen.queryByTestId("ficha-status-form-validado")).toBeNull();
    expect(screen.getByTestId("ficha-status-button-descartado")).toBeInTheDocument();
  });

  it("operador (sem a prop): nega por padrão — validado não mostra reprovar nem repetir", () => {
    render(<FichaStatusActions ficha={buildFicha({ status: "validado" })} />);
    expect(screen.queryByTestId("ficha-status-button-reprovado")).toBeNull();
    expect(screen.queryByTestId("ficha-status-button-repetido")).toBeNull();
    expect(screen.queryByTestId("ficha-status-button-validado")).toBeNull();
  });

  it("operador: em_coleta mantém as ações que ele pode fazer (em_ensaio)", () => {
    render(<FichaStatusActions ficha={buildFicha({ status: "em_coleta" })} podeValidar={false} />);
    expect(screen.getByTestId("ficha-status-button-em_ensaio")).toBeInTheDocument();
  });

  it("operador: sem ação visível não deixa bloco vazio de ações", () => {
    render(<FichaStatusActions ficha={buildFicha({ status: "validado" })} podeValidar={false} />);
    expect(screen.queryByTestId("ficha-status-acoes")).toBeNull();
    expect(screen.getByTestId("ficha-detalhe-status-actions")).toBeInTheDocument();
  });

  it("gestor/admin (podeValidar=true): em_ensaio mostra validar e descartar", () => {
    render(<FichaStatusActions ficha={buildFicha({ status: "em_ensaio" })} podeValidar />);
    expect(screen.getByTestId("ficha-status-button-validado")).toBeInTheDocument();
    expect(screen.getByTestId("ficha-status-button-descartado")).toBeInTheDocument();
  });

  it("gestor/admin: validado mostra reprovar e repetir", () => {
    render(<FichaStatusActions ficha={buildFicha({ status: "validado" })} podeValidar />);
    expect(screen.getByTestId("ficha-status-button-reprovado")).toBeInTheDocument();
    expect(screen.getByTestId("ficha-status-button-repetido")).toBeInTheDocument();
  });

  // ------------------------------------------------------------------------
  // Justificativa — ConfirmDialog (T-87a) para transições irreversíveis
  // ------------------------------------------------------------------------

  it("descartado abre ConfirmDialog com textarea de justificativa", () => {
    render(<FichaStatusActions ficha={buildFicha({ status: "rascunho" })} />);
    expect(document.querySelector("[data-confirm-dialog-justificativa]")).toBeNull();
    fireEvent.click(screen.getByTestId("ficha-status-button-descartado"));
    expect(document.querySelector("[data-confirm-dialog-justificativa]")).toBeInTheDocument();
  });

  it("form em_coleta NÃO abre ConfirmDialog — submit direto", () => {
    render(<FichaStatusActions ficha={buildFicha({ status: "rascunho" })} />);
    expect(
      document.querySelector('[data-testid="ficha-status-form-em_coleta"]')?.tagName
    ).toBe("FORM");
  });

  // ------------------------------------------------------------------------
  // Parecer técnico — select dentro do ConfirmDialog (reprovado/repetido)
  // ------------------------------------------------------------------------

  it("reprovado: ConfirmDialog inclui select de parecer técnico", () => {
    render(<FichaStatusActions ficha={buildFicha({ status: "validado" })} podeValidar />);
    fireEvent.click(screen.getByTestId("ficha-status-button-reprovado"));
    expect(
      screen.getByTestId("ficha-status-parecer-reprovado")
    ).toBeInTheDocument();
  });

  it("repetido: ConfirmDialog inclui select de parecer técnico", () => {
    render(<FichaStatusActions ficha={buildFicha({ status: "validado" })} podeValidar />);
    fireEvent.click(screen.getByTestId("ficha-status-button-repetido"));
    expect(
      screen.getByTestId("ficha-status-parecer-repetido")
    ).toBeInTheDocument();
  });

  // 2026-08-29: "validar ficha" virou ConfirmDialog (DS §6.3 ação
  // irreversível) — antes era form direto sem justificativa.
  it("em_ensaio: validado abre ConfirmDialog com select de parecer técnico", () => {
    render(<FichaStatusActions ficha={buildFicha({ status: "em_ensaio" })} podeValidar />);
    expect(document.querySelector("[data-confirm-dialog-justificativa]")).toBeNull();
    fireEvent.click(screen.getByTestId("ficha-status-button-validado"));
    expect(document.querySelector("[data-confirm-dialog-justificativa]")).toBeInTheDocument();
    expect(
      screen.getByTestId("ficha-status-parecer-validado")
    ).toBeInTheDocument();
  });

  it("em_ensaio: form validado expõe data-exige-justificativa=true", () => {
    render(<FichaStatusActions ficha={buildFicha({ status: "em_ensaio" })} podeValidar />);
    const formValidado = document.querySelector(
      '[data-testid="ficha-status-form-validado"]'
    );
    expect(formValidado?.getAttribute("data-exige-justificativa")).toBe("true");
  });

  // ------------------------------------------------------------------------
  // Inputs hidden (fichaId + novoStatus) — só nas transições sem justificativa
  // ------------------------------------------------------------------------

  it("form sem justificativa carrega input hidden fichaId + novoStatus com valores corretos", () => {
    render(
      <FichaStatusActions
        ficha={buildFicha({ id: "ficha-abc", status: "rascunho" })}
      />
    );
    const formEmColeta = document.querySelector(
      '[data-testid="ficha-status-form-em_coleta"]'
    ) as HTMLFormElement;
    expect(formEmColeta).not.toBeNull();

    const fichaIdInput = formEmColeta.querySelector(
      'input[name="fichaId"]'
    ) as HTMLInputElement;
    const novoStatusInput = formEmColeta.querySelector(
      'input[name="novoStatus"]'
    ) as HTMLInputElement;
    expect(fichaIdInput.value).toBe("ficha-abc");
    expect(novoStatusInput.value).toBe("em_coleta");
  });

  // ------------------------------------------------------------------------
  // Atributos data-* (contrato de integração)
  // ------------------------------------------------------------------------

  it("cada form expõe data-status-atual, data-status-destino e data-exige-justificativa", () => {
    render(<FichaStatusActions ficha={buildFicha({ status: "rascunho" })} />);
    const formEmColeta = document.querySelector(
      '[data-testid="ficha-status-form-em_coleta"]'
    );
    expect(formEmColeta?.getAttribute("data-status-atual")).toBe("rascunho");
    expect(formEmColeta?.getAttribute("data-status-destino")).toBe("em_coleta");
    expect(formEmColeta?.getAttribute("data-exige-justificativa")).toBe(
      "false"
    );

    const formDescartado = document.querySelector(
      '[data-testid="ficha-status-form-descartado"]'
    );
    expect(formDescartado?.getAttribute("data-exige-justificativa")).toBe(
      "true"
    );
  });

  // ------------------------------------------------------------------------
  // Submit — chama action com FormData
  // ------------------------------------------------------------------------

  it("submit do form em_coleta chama action com FormData correto", async () => {
    render(
      <FichaStatusActions
        ficha={buildFicha({ id: "ficha-xyz", status: "rascunho" })}
      />
    );
    const form = document.querySelector(
      '[data-testid="ficha-status-form-em_coleta"]'
    ) as HTMLFormElement;
    fireEvent.submit(form);

    await waitFor(() => {
      expect(updateFichaStatusActionMock).toHaveBeenCalledTimes(1);
    });
    const [prev, formData] = updateFichaStatusActionMock.mock.calls[0];
    expect(prev).toBeNull();
    expect(formData.get("fichaId")).toBe("ficha-xyz");
    expect(formData.get("novoStatus")).toBe("em_coleta");
  });

  it("confirmar 'descartar' no ConfirmDialog envia a justificativa digitada", async () => {
    render(
      <FichaStatusActions
        ficha={buildFicha({ id: "ficha-xyz", status: "rascunho" })}
      />
    );
    fireEvent.click(screen.getByTestId("ficha-status-button-descartado"));
    const textarea = document.querySelector(
      "[data-confirm-dialog-justificativa]"
    ) as HTMLTextAreaElement;
    fireEvent.change(textarea, {
      target: {
        value: "Amostra contaminada — ensaio comprometido, descarte necessário.",
      },
    });
    fireEvent.click(document.querySelector("[data-confirm-dialog-confirmar]")!);

    await waitFor(() => {
      expect(updateFichaStatusActionMock).toHaveBeenCalledTimes(1);
    });
    const [, formData] = updateFichaStatusActionMock.mock.calls[0];
    expect(formData.get("fichaId")).toBe("ficha-xyz");
    expect(formData.get("novoStatus")).toBe("descartado");
    expect(formData.get("justificativa")).toBe(
      "Amostra contaminada — ensaio comprometido, descarte necessário."
    );
  });

  it("exibe mensagem de erro quando action retorna { ok: false }", async () => {
    updateFichaStatusActionMock.mockResolvedValue({
      ok: false,
      error: "Transição não permitida.",
    });
    render(
      <FichaStatusActions
        ficha={buildFicha({ id: "ficha-xyz", status: "rascunho" })}
      />
    );
    const form = document.querySelector(
      '[data-testid="ficha-status-form-em_coleta"]'
    ) as HTMLFormElement;
    fireEvent.submit(form);

    await waitFor(() => {
      expect(
        screen.getByTestId("ficha-status-error-em_coleta")
      ).toBeInTheDocument();
    });
    expect(
      screen.getByTestId("ficha-status-error-em_coleta").textContent
    ).toMatch(/não permitida/);
  });
});

describe("FichaStatusActions — Devolver para correção (DECISÃO-364/368)", () => {
  it("quem valida vê 'Devolver para correção' com motivo obrigatório", () => {
    render(<FichaStatusActions ficha={buildFicha({ status: "em_ensaio" })} podeValidar />);
    expect(screen.getByRole("button", { name: "Devolver para correção" })).toBeInTheDocument();
    expect(document.querySelector('[data-status-destino="rascunho"]')).toHaveAttribute("data-exige-justificativa", "true");
  });
  it("quem preenche continua com 'Reabrir como rascunho', sem motivo", () => {
    render(<FichaStatusActions ficha={buildFicha({ status: "em_ensaio" })} />);
    expect(screen.getByRole("button", { name: "Reabrir como rascunho" })).toBeInTheDocument();
    expect(document.querySelector('[data-status-destino="rascunho"]')).toHaveAttribute("data-exige-justificativa", "false");
  });
});
