/**
 * Testes do GradeActionBar (T-40.B Phase 2c).
 *
 * Valida:
 *   - Renderização condicional por status (rascunho/em_coleta/em_ensaio/validado/descartado)
 *   - Salvar dispara onSaveManual e desabilita durante saving
 *   - Validar visível apenas quando podeValidar E status permite E não terminal
 *   - Repetir/Descartar com justificativa expandem form inline
 *   - Justificativa required + minLength=20
 *   - Hidden inputs (fichaId, novoStatus) presentes
 *   - Exportar Excel/PDF têm href correto + download attr
 *   - Ver histórico abre modal
 *   - action chamada via FormData
 *   - Erro inline exibido quando action retorna !ok
 *   - Ficha terminal oculta Salvar/Validar/Repetir/Descartar (mas mantém Exportar+Histórico)
 */
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { GradeActionBar } from "../GradeActionBar";
import { PodeEscreverProvider } from "@/lib/hooks/usePodeEscrever";
import type { FichaVersaoRow } from "@/lib/ficha/schema";
import type { FichaStatus } from "@/lib/ficha/status";

// Mock da action server-side.
vi.mock("@/app/(operacao)/fichas/actions", () => ({
  updateFichaStatusAction: vi.fn(async (_prev: unknown, _fd: FormData) => {
    return { ok: true as const, fichaId: "ficha-1" };
  }),
}));

import { updateFichaStatusAction } from "@/app/(operacao)/fichas/actions";

function makeVersao(v: number): FichaVersaoRow {
  return {
    id: `v${v}-id`,
    versao: v,
    atributos: {},
    resultado_bruto: {},
    resultado_calc: {},
    alterado_por: "x@x",
    alterado_em: "2026-08-04T12:00:00Z",
    motivo: null,
  };
}

function renderBar(
  overrides: Partial<{
    fichaId: string;
    status: FichaStatus;
    podeValidar: boolean;
    versoes: FichaVersaoRow[];
    onSaveManual: () => Promise<boolean> | boolean;
    autoSaveStatus: "idle" | "saving" | "saved" | "error";
  }> = {}
) {
  const onSaveManual =
    overrides.onSaveManual ?? vi.fn(async () => true);
  const utils = render(
    <GradeActionBar
      fichaId={overrides.fichaId ?? "ficha-1"}
      status={overrides.status ?? "em_ensaio"}
      podeValidar={overrides.podeValidar ?? true}
      versoes={overrides.versoes ?? [makeVersao(1)]}
      onSaveManual={onSaveManual}
      autoSaveStatus={overrides.autoSaveStatus ?? "idle"}
    />
  );
  return { ...utils, onSaveManual };
}

describe("GradeActionBar — render base", () => {
  it("renderiza o footer com role=region e aria-label", () => {
    renderBar();
    const bar = screen.getByTestId("grade-action-bar");
    expect(bar).toHaveAttribute("role", "region");
    expect(bar).toHaveAttribute("aria-label", "Ações da ficha");
  });

  it("data-status reflete status atual", () => {
    renderBar({ status: "em_coleta" });
    expect(screen.getByTestId("grade-action-bar")).toHaveAttribute(
      "data-status",
      "em_coleta"
    );
  });

  // Celular (390 px): grupo com shrink-0 mantém a largura dos 3 botões
  // lado a lado e passa da janela; max-w-full deixa os botões quebrarem de linha.
  it("grupo de exportação nunca passa da largura da barra (max-w-full, sem flex-shrink-0)", () => {
    renderBar();
    const grupo = screen.getByTestId("grade-action-bar-export-group");
    expect(grupo.className).toMatch(/\bmax-w-full\b/);
    expect(grupo.className).not.toMatch(/flex-shrink-0/);
  });
});

describe("GradeActionBar — Salvar", () => {
  it("click Salvar dispara onSaveManual", async () => {
    const { onSaveManual } = renderBar({ status: "em_ensaio" });
    fireEvent.click(screen.getByTestId("grade-action-salvar"));
    await waitFor(() => {
      expect(onSaveManual).toHaveBeenCalledTimes(1);
    });
  });

  it("desabilita Salvar durante autoSaveStatus=saving", () => {
    renderBar({ status: "em_ensaio", autoSaveStatus: "saving" });
    expect(screen.getByTestId("grade-action-salvar")).toBeDisabled();
  });

  it("exibe 'Salvando…' durante saving local após click", async () => {
    let resolveSave: (v: boolean) => void = () => undefined;
    const onSaveManual = vi.fn(
      () => new Promise<boolean>((resolve) => (resolveSave = resolve))
    );
    renderBar({ status: "em_ensaio", onSaveManual });
    fireEvent.click(screen.getByTestId("grade-action-salvar"));
    await waitFor(() => {
      expect(screen.getByTestId("grade-action-salvar")).toHaveTextContent(
        "Salvando…"
      );
    });
    resolveSave(true);
  });

  it("oculta Salvar quando onSaveManual undefined", () => {
    render(
      <GradeActionBar
        fichaId="ficha-1"
        status="em_ensaio"
        podeValidar
        versoes={[makeVersao(1)]}
      />
    );
    expect(screen.queryByTestId("grade-action-salvar")).toBeNull();
  });
});

describe("GradeActionBar — Visibilidade por status", () => {
  it("status=rascunho: Salvar + Descartar visíveis; Validar/Repetir ocultos", () => {
    renderBar({ status: "rascunho", podeValidar: true });
    expect(screen.getByTestId("grade-action-salvar")).toBeInTheDocument();
    expect(screen.getByTestId("grade-action-descartado")).toBeInTheDocument();
    expect(screen.queryByTestId("grade-action-validado")).toBeNull();
    expect(screen.queryByTestId("grade-action-repetido")).toBeNull();
  });

  it("status=em_coleta: Salvar + Descartar visíveis; Validar/Repetir ocultos", () => {
    renderBar({ status: "em_coleta", podeValidar: true });
    expect(screen.getByTestId("grade-action-descartado")).toBeInTheDocument();
    expect(screen.queryByTestId("grade-action-validado")).toBeNull();
  });

  it("status=em_ensaio + podeValidar=true: Salvar + Validar + Reprovar + Repetir + Descartar visíveis", () => {
    renderBar({ status: "em_ensaio", podeValidar: true });
    expect(screen.getByTestId("grade-action-salvar")).toBeInTheDocument();
    // Validar exige justificativa (2026-08-29, DS §6.3) → botão toggle inicial.
    expect(screen.getByTestId("grade-action-validado")).toBeInTheDocument();
    // Reprovar exige justificativa (funil Control S3 — NC automática) → botão toggle inicial.
    expect(screen.getByTestId("grade-action-reprovado")).toBeInTheDocument();
    // Repetir/Descartar exigem justificativa → botão toggle inicial.
    expect(screen.getByTestId("grade-action-repetido")).toBeInTheDocument();
    expect(screen.getByTestId("grade-action-descartado")).toBeInTheDocument();
  });

  // "repetido" exige validador (exigeValidador em lib/ficha/status.ts) — a
  // action e a RLS recusam quem não é admin/gestor, então o botão some junto.
  it("status=em_ensaio + podeValidar=false: Validar/Reprovar/Repetir ocultos; Descartar ainda visível", () => {
    renderBar({ status: "em_ensaio", podeValidar: false });
    expect(screen.queryByTestId("grade-action-validado")).toBeNull();
    expect(screen.queryByTestId("grade-action-reprovado")).toBeNull();
    expect(screen.queryByTestId("grade-action-repetido")).toBeNull();
    expect(screen.getByTestId("grade-action-descartado")).toBeInTheDocument();
  });

  // P-02: validado só oferece os destinos da máquina (reprovado/repetido),
  // nunca Salvar/Validar/Descartar. Adaptado de propósito (antes: nenhum botão).
  it("status=validado (terminal): só Reprovar e Repetir (destinos da máquina)", () => {
    renderBar({ status: "validado", podeValidar: true });
    expect(screen.queryByTestId("grade-action-salvar")).toBeNull();
    expect(screen.queryByTestId("grade-action-validado")).toBeNull();
    expect(screen.getByTestId("grade-action-reprovado")).toBeInTheDocument();
    expect(screen.getByTestId("grade-action-repetido")).toBeInTheDocument();
    expect(screen.queryByTestId("grade-action-descartado")).toBeNull();
    expect(screen.getByTestId("grade-action-bar")).toHaveAttribute(
      "data-terminal",
      "true"
    );
  });

  it("status=descartado (terminal sink): nenhum botão de status visível", () => {
    renderBar({ status: "descartado", podeValidar: true });
    expect(screen.queryByTestId("grade-action-salvar")).toBeNull();
    expect(screen.queryByTestId("grade-action-validado")).toBeNull();
    expect(screen.queryByTestId("grade-action-repetido")).toBeNull();
    expect(screen.queryByTestId("grade-action-descartado")).toBeNull();
  });
});

// 2026-08-29: "validar" entrou em exigeJustificativaFicha (DS §6.3 ação
// irreversível) — antes era form direto sem justificativa.
describe("GradeActionBar — Validar com justificativa", () => {
  it("exige click + expansão para mostrar textarea", () => {
    renderBar({ status: "em_ensaio", podeValidar: true });
    expect(screen.getByTestId("grade-action-validado")).toBeInTheDocument();
    expect(
      screen.queryByTestId("grade-action-justificativa-validado")
    ).toBeNull();
    fireEvent.click(screen.getByTestId("grade-action-validado"));
    expect(
      screen.getByTestId("grade-action-justificativa-validado")
    ).toBeInTheDocument();
  });

  it("form expandido carrega hidden inputs fichaId + novoStatus corretos", () => {
    renderBar({ status: "em_ensaio", podeValidar: true });
    fireEvent.click(screen.getByTestId("grade-action-validado"));
    const form = screen.getByTestId("grade-action-form-validado");
    expect(form.querySelector('input[name="fichaId"]')).toHaveValue("ficha-1");
    expect(form.querySelector('input[name="novoStatus"]')).toHaveValue(
      "validado"
    );
  });

  it("submit envia justificativa via FormData", async () => {
    renderBar({ status: "em_ensaio", podeValidar: true });
    fireEvent.click(screen.getByTestId("grade-action-validado"));
    fireEvent.change(
      screen.getByTestId("grade-action-justificativa-validado"),
      { target: { value: "Todos os parâmetros dentro da faixa de aceitação." } }
    );
    fireEvent.click(screen.getByTestId("grade-action-submit-validado"));
    await waitFor(() => {
      expect(updateFichaStatusAction).toHaveBeenCalled();
    });
    const lastCall = (updateFichaStatusAction as unknown as ReturnType<typeof vi.fn>).mock.calls.at(-1);
    const fd = lastCall?.[1] as FormData;
    expect(fd.get("fichaId")).toBe("ficha-1");
    expect(fd.get("novoStatus")).toBe("validado");
    expect(String(fd.get("justificativa") ?? "").length).toBeGreaterThanOrEqual(
      20
    );
  });
});

describe("GradeActionBar — Repetir com justificativa", () => {
  it("exige click + expansão para mostrar textarea", () => {
    renderBar({ status: "em_ensaio", podeValidar: true });
    // Botão inicial.
    expect(screen.getByTestId("grade-action-repetido")).toBeInTheDocument();
    expect(
      screen.queryByTestId("grade-action-justificativa-repetido")
    ).toBeNull();
    // Click expande.
    fireEvent.click(screen.getByTestId("grade-action-repetido"));
    expect(
      screen.getByTestId("grade-action-justificativa-repetido")
    ).toBeInTheDocument();
  });

  it("textarea tem required + minLength=20", () => {
    renderBar({ status: "em_ensaio", podeValidar: true });
    fireEvent.click(screen.getByTestId("grade-action-repetido"));
    const ta = screen.getByTestId(
      "grade-action-justificativa-repetido"
    ) as HTMLTextAreaElement;
    expect(ta.required).toBe(true);
    expect(ta.minLength).toBe(20);
  });

  it("submit Repetir envia justificativa via FormData", async () => {
    renderBar({ status: "em_ensaio", podeValidar: true });
    fireEvent.click(screen.getByTestId("grade-action-repetido"));
    fireEvent.change(
      screen.getByTestId("grade-action-justificativa-repetido"),
      { target: { value: "Resultado divergente — reensaio necessário." } }
    );
    fireEvent.click(screen.getByTestId("grade-action-submit-repetido"));
    await waitFor(() => {
      expect(updateFichaStatusAction).toHaveBeenCalled();
    });
    const lastCall = (updateFichaStatusAction as unknown as ReturnType<typeof vi.fn>).mock.calls.at(-1);
    const fd = lastCall?.[1] as FormData;
    expect(fd.get("novoStatus")).toBe("repetido");
    expect(String(fd.get("justificativa") ?? "").length).toBeGreaterThanOrEqual(
      20
    );
  });

  it("Cancelar recolhe form", () => {
    renderBar({ status: "em_ensaio", podeValidar: true });
    fireEvent.click(screen.getByTestId("grade-action-repetido"));
    fireEvent.click(screen.getByTestId("grade-action-cancel-repetido"));
    expect(
      screen.queryByTestId("grade-action-justificativa-repetido")
    ).toBeNull();
  });
});

describe("GradeActionBar — Reprovar com justificativa (funil Control S3)", () => {
  it("exige click + expansão para mostrar textarea", () => {
    renderBar({ status: "em_ensaio", podeValidar: true });
    expect(screen.getByTestId("grade-action-reprovado")).toBeInTheDocument();
    expect(
      screen.queryByTestId("grade-action-justificativa-reprovado")
    ).toBeNull();
    fireEvent.click(screen.getByTestId("grade-action-reprovado"));
    expect(
      screen.getByTestId("grade-action-justificativa-reprovado")
    ).toBeInTheDocument();
  });

  it("submit Reprovar envia justificativa via FormData — dispara a NC no server", async () => {
    renderBar({ status: "em_ensaio", podeValidar: true });
    fireEvent.click(screen.getByTestId("grade-action-reprovado"));
    fireEvent.change(
      screen.getByTestId("grade-action-justificativa-reprovado"),
      { target: { value: "GC abaixo do mínimo contratual (95% < 97%)." } }
    );
    fireEvent.click(screen.getByTestId("grade-action-submit-reprovado"));
    await waitFor(() => {
      expect(updateFichaStatusAction).toHaveBeenCalled();
    });
    const lastCall = (updateFichaStatusAction as unknown as ReturnType<typeof vi.fn>).mock.calls.at(-1);
    const fd = lastCall?.[1] as FormData;
    expect(fd.get("novoStatus")).toBe("reprovado");
    expect(String(fd.get("justificativa") ?? "").length).toBeGreaterThanOrEqual(
      20
    );
  });
});

describe("GradeActionBar — Descartar (terminal)", () => {
  it("exige justificativa (terminal sink)", () => {
    renderBar({ status: "em_ensaio", podeValidar: true });
    fireEvent.click(screen.getByTestId("grade-action-descartado"));
    expect(
      screen.getByTestId("grade-action-justificativa-descartado")
    ).toBeInTheDocument();
    expect(
      screen.getByTestId("grade-action-form-descartado")
    ).toHaveAttribute("data-exige-justificativa", "true");
  });
});

describe("GradeActionBar — Exportar", () => {
  // T-200: só 7 das 14 FEs têm modelo de planilha; nas outras o botão levava
  // a um erro 501 em tela crua.
  it("sem modelo de Excel para a FE o botão some; PDF continua", () => {
    render(
      <GradeActionBar
        fichaId="ficha-xyz"
        status="rascunho"
        podeValidar={false}
        versoes={[]}
        excelDisponivel={false}
      />
    );
    expect(screen.queryByTestId("grade-action-export-xlsx")).not.toBeInTheDocument();
    expect(screen.getByTestId("grade-action-export-pdf")).toBeInTheDocument();
  });

  it("Exportar Excel link tem href correto + download attr", () => {
    renderBar({ fichaId: "ficha-xyz", status: "em_ensaio" });
    const link = screen.getByTestId("grade-action-export-xlsx");
    expect(link).toHaveAttribute(
      "href",
      "/api/fichas/ficha-xyz/export?format=xlsx"
    );
    expect(link).toHaveAttribute("download");
  });

  it("Exportar PDF link tem href correto + download attr", () => {
    renderBar({ fichaId: "ficha-xyz", status: "em_ensaio" });
    const link = screen.getByTestId("grade-action-export-pdf");
    expect(link).toHaveAttribute(
      "href",
      "/api/fichas/ficha-xyz/export?format=pdf"
    );
    expect(link).toHaveAttribute("download");
  });

  it("Exportar Excel/PDF permanecem visíveis em status terminal", () => {
    renderBar({ status: "validado" });
    expect(screen.getByTestId("grade-action-export-xlsx")).toBeInTheDocument();
    expect(screen.getByTestId("grade-action-export-pdf")).toBeInTheDocument();
  });
});

describe("GradeActionBar — PDF antes da validação (0228)", () => {
  it.each(["rascunho", "em_coleta", "em_ensaio", "reprovado", "repetido", "descartado"] as const)(
    "%s: o botão do PDF diz que não está validado",
    (status) => {
      renderBar({ status });
      expect(screen.getByTestId("grade-action-export-pdf")).toHaveTextContent("Exportar PDF (não validado)");
    }
  );

  it("validado: o botão é só 'Exportar PDF'", () => {
    renderBar({ status: "validado" });
    const t = screen.getByTestId("grade-action-export-pdf").textContent ?? "";
    expect(t.trim()).toBe("Exportar PDF");
  });

  it("sem permissão de baixar (exportDisponivel=false) não há botão de PDF nem de Excel", () => {
    render(
      <GradeActionBar fichaId="f" status="em_ensaio" podeValidar={false} versoes={[]} exportDisponivel={false} />
    );
    expect(screen.queryByTestId("grade-action-export-pdf")).not.toBeInTheDocument();
    expect(screen.queryByTestId("grade-action-export-xlsx")).not.toBeInTheDocument();
  });
});

describe("GradeActionBar — Histórico", () => {
  it("Ver histórico exibe contador de versões", () => {
    renderBar({
      versoes: [makeVersao(1), makeVersao(2), makeVersao(3)],
    });
    expect(screen.getByTestId("grade-action-historico-count")).toHaveTextContent(
      "3"
    );
  });

  it("omite contador quando versoes vazio", () => {
    renderBar({ versoes: [] });
    expect(screen.queryByTestId("grade-action-historico-count")).toBeNull();
  });

  it("click Ver histórico abre o modal", () => {
    renderBar({ versoes: [makeVersao(1)] });
    expect(screen.queryByTestId("grade-historico-dialog")).toBeNull();
    fireEvent.click(screen.getByTestId("grade-action-historico"));
    expect(screen.getByTestId("grade-historico-dialog")).toBeInTheDocument();
  });
});

describe("GradeActionBar — Erro inline", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("exibe erro quando action retorna !ok", async () => {
    (updateFichaStatusAction as unknown as ReturnType<typeof vi.fn>).mockResolvedValueOnce(
      { ok: false, error: "Sem permissão de validador" }
    );
    renderBar({ status: "em_ensaio", podeValidar: true });
    fireEvent.click(screen.getByTestId("grade-action-validado"));
    fireEvent.change(
      screen.getByTestId("grade-action-justificativa-validado"),
      { target: { value: "Todos os parâmetros dentro da faixa de aceitação." } }
    );
    fireEvent.click(screen.getByTestId("grade-action-submit-validado"));
    await waitFor(() => {
      expect(
        screen.getByTestId("grade-action-error-validado")
      ).toHaveTextContent("Sem permissão de validador");
    });
  });
});

describe("GradeActionBar — avanço de status (A6)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  // 0227 (laboratório): a barra mostra só os destinos que `podeTransitarFicha` aceita.
  it("destinosPermitidos: esconde o que a action recusaria (avanço fora da lista, Validar, Reprovar, Descartar)", () => {
    render(
      <GradeActionBar
        fichaId="ficha-1"
        status="rascunho"
        podeValidar
        versoes={[makeVersao(1)]}
        destinosPermitidos={["em_coleta"]}
      />
    );
    expect(screen.getByTestId("grade-action-form-em_coleta")).toBeInTheDocument();
    expect(screen.queryByTestId("grade-action-form-em_ensaio")).toBeNull();
    expect(screen.queryByTestId("grade-action-descartado")).toBeNull();
  });

  it("rascunho: mostra avanço para em_coleta e em_ensaio, sem Validar", () => {
    renderBar({ status: "rascunho" });
    expect(screen.getByTestId("grade-action-form-em_coleta")).toBeInTheDocument();
    expect(screen.getByTestId("grade-action-form-em_ensaio")).toBeInTheDocument();
    expect(screen.queryByTestId("grade-action-validado")).toBeNull();
  });

  it.each(["em_coleta", "repetido"] as const)(
    "%s: mostra avanço para em_ensaio",
    (status) => {
      renderBar({ status });
      expect(screen.getByTestId("grade-action-form-em_ensaio")).toBeInTheDocument();
    }
  );

  // T-272 F4: reabrir ficha repetido é só de gestor/admin; operador cria ficha nova.
  it("repetido + podeValidar=false (operador): sem avanço para em_ensaio", () => {
    renderBar({ status: "repetido", podeValidar: false });
    expect(screen.queryByTestId("grade-action-form-em_ensaio")).toBeNull();
  });

  it("avanço não exige justificativa e funciona com podeValidar=false", () => {
    renderBar({ status: "rascunho", podeValidar: false });
    expect(screen.getByTestId("grade-action-form-em_ensaio")).toHaveAttribute(
      "data-exige-justificativa",
      "false"
    );
  });

  it("clicar em em_ensaio chama updateFichaStatusAction com novoStatus e fichaId", async () => {
    renderBar({ status: "rascunho", podeValidar: false, fichaId: "ficha-9" });
    fireEvent.click(screen.getByTestId("grade-action-submit-em_ensaio"));
    await waitFor(() => {
      expect(updateFichaStatusAction).toHaveBeenCalledTimes(1);
    });
    const fd = (
      updateFichaStatusAction as unknown as ReturnType<typeof vi.fn>
    ).mock.calls[0][1] as FormData;
    expect(fd.get("novoStatus")).toBe("em_ensaio");
    expect(fd.get("fichaId")).toBe("ficha-9");
  });

  it.each(["em_ensaio", "descartado"] as const)(
    "%s: não mostra avanço",
    (status) => {
      renderBar({ status });
      expect(screen.queryByTestId("grade-action-form-em_coleta")).toBeNull();
      expect(screen.queryByTestId("grade-action-form-em_ensaio")).toBeNull();
    }
  );
});

describe("GradeActionBar — reabertura de ficha finalizada (P-02)", () => {
  it("reprovado + validador: mostra Repetir ensaio, não Reprovar nem Validar", () => {
    renderBar({ status: "reprovado", podeValidar: true });
    expect(screen.getByTestId("grade-action-repetido")).toHaveTextContent("Repetir ensaio");
    expect(screen.queryByTestId("grade-action-reprovado")).toBeNull();
    expect(screen.queryByTestId("grade-action-validado")).toBeNull();
  });

  it("validado + sem papel de validador: nenhum botão de status", () => {
    renderBar({ status: "validado", podeValidar: false });
    expect(screen.queryByTestId("grade-action-reprovado")).toBeNull();
    expect(screen.queryByTestId("grade-action-repetido")).toBeNull();
  });

  it("Reprovar numa ficha validada continua exigindo justificativa de 20 caracteres", () => {
    renderBar({ status: "validado", podeValidar: true });
    fireEvent.click(screen.getByTestId("grade-action-reprovado"));
    const campo = screen.getByTestId("grade-action-justificativa-reprovado");
    expect(campo).toHaveAttribute("minlength", "20");
    expect(campo).toBeRequired();
  });
});

describe("GradeActionBar — somente leitura (P-05)", () => {
  function renderLeitor(status: FichaStatus) {
    return render(
      <PodeEscreverProvider podeEscrever={false}>
        <GradeActionBar
          fichaId="ficha-1"
          status={status}
          podeValidar={true}
          versoes={[makeVersao(1)]}
          onSaveManual={vi.fn(async () => true)}
          autoSaveStatus="idle"
        />
      </PodeEscreverProvider>
    );
  }

  it.each(["rascunho", "em_ensaio", "validado", "reprovado", "repetido"] as const)(
    "%s: leitor não vê nenhum botão de escrita, mas exporta e vê histórico",
    (status) => {
      renderLeitor(status);
      expect(screen.queryByTestId("grade-action-salvar")).toBeNull();
      for (const alvo of [
        "em_coleta",
        "em_ensaio",
        "validado",
        "reprovado",
        "repetido",
        "descartado",
      ]) {
        expect(screen.queryByTestId(`grade-action-form-${alvo}`)).toBeNull();
        expect(screen.queryByTestId(`grade-action-${alvo}`)).toBeNull();
      }
      expect(screen.getByTestId("grade-action-export-pdf")).toBeInTheDocument();
      expect(screen.getByTestId("grade-action-historico")).toBeInTheDocument();
    }
  );
});

describe("GradeActionBar — Devolver para correção (DECISÃO-364/368)", () => {
  it("quem valida devolve a ficha em ensaio com motivo obrigatório", () => {
    renderBar({ status: "em_ensaio", podeValidar: true });
    const botao = screen.getByTestId("grade-action-rascunho");
    expect(botao).toHaveTextContent("Devolver para correção");
    fireEvent.click(botao);
    expect(screen.getByTestId("grade-action-justificativa-rascunho")).toBeRequired();
    expect(screen.getByTestId("grade-action-submit-rascunho")).toHaveTextContent("Devolver para correção");
  });
  it("quem não valida não vê o botão", () => {
    renderBar({ status: "em_ensaio", podeValidar: false });
    expect(screen.queryByText("Devolver para correção")).toBeNull();
  });
  it.each(["rascunho", "em_coleta", "validado", "reprovado"] as const)("não aparece em %s", (status) => {
    renderBar({ status, podeValidar: true });
    expect(screen.queryByText("Devolver para correção")).toBeNull();
  });
});
