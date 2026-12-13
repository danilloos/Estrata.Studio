import { describe, it, expect, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import type { DosagemDetalhe } from "@/lib/projeto_dosagem/schema";

vi.mock("../actions", () => ({ updateDosagemStatusAction: vi.fn() }));

import { DosagemStatusActions } from "../DosagemStatusActions";

function dosagem(status: string): DosagemDetalhe {
  return {
    id: "dos-1",
    project_id: "projeto-1",
    numero: "DOS-1",
    tipo_ligante: "CAP 50/70",
    faixa: null,
    teor_ligante_alvo: 5,
    teor_rap_alvo: 0,
    temperatura_alvo: null,
    mistura_tipo: null,
    status,
    ativo: true,
    criado_em: "2026-01-01",
    aprovado_por: null,
    aprovado_em: null,
    justificativa: null,
    componentes: [],
    curva: {},
  };
}

describe("DosagemStatusActions — botão de aprovar (T-272 F3, SEC-5 item 4)", () => {
  it("podeAprovar=false: não renderiza a ação de aprovar, mas mantém obsoleto", () => {
    render(<DosagemStatusActions dosagem={dosagem("valido")} podeAprovar={false} />);
    expect(screen.queryByTestId("dosagem-status-button-aprovado")).not.toBeInTheDocument();
    expect(screen.queryByTestId("dosagem-status-form-aprovado")).not.toBeInTheDocument();
    expect(screen.getByTestId("dosagem-status-button-obsoleto")).toBeInTheDocument();
  });

  it("podeAprovar=true: mostra a ação de aprovar", () => {
    render(<DosagemStatusActions dosagem={dosagem("valido")} podeAprovar />);
    expect(screen.getByTestId("dosagem-status-button-aprovado")).toBeInTheDocument();
  });

  it("podeAprovar=false não afeta as outras transições (rascunho → válida)", () => {
    render(<DosagemStatusActions dosagem={dosagem("rascunho")} podeAprovar={false} />);
    expect(screen.getByTestId("dosagem-status-button-valido")).toBeInTheDocument();
  });
});
