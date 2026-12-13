import { describe, it, expect, vi } from "vitest";
import { render, screen } from "@testing-library/react";

/**
 * T-272 F8 (DECISÃO-135): lista das aplicações abertas que impedem fechar o período, e o bloqueio dos botões
 * que saem de `aberto` em `PeriodoStatusActions`.
 */
vi.mock("next/link", () => ({
  default: ({ children, href }: { children: React.ReactNode; href: string }) => <a href={href}>{children}</a>,
}));
vi.mock("../actions", () => ({ updatePeriodoStatusAction: vi.fn() }));

import { AplicacoesAbertasDoPeriodo } from "../AplicacoesAbertasDoPeriodo";
import { PeriodoStatusActions } from "../PeriodoStatusActions";
import type { PeriodoMedicaoDetalhe } from "@/lib/trecho/periodo/schema";

const APLICACOES = [
  { id: "a1", data_aplicacao: "2026-07-10", quantidade_t: 12.5, rodovia: "BR-116", km_inicial: 100, km_final: 100.5 },
  { id: "a2", data_aplicacao: "2026-07-11", quantidade_t: 8, rodovia: "BR-116", km_inicial: 101, km_final: 101.2 },
];

function periodo(status: PeriodoMedicaoDetalhe["status"]): PeriodoMedicaoDetalhe {
  return {
    id: "p-1",
    mes_referencia: "2026-07-01",
    numero: 1,
    status,
    aberto_em: "2026-07-01",
    fechado_em: null,
    valor_acumulado: null,
    empreiteira_id: "e-1",
    empreiteira_nome: "Construtora ABC",
    qtd_etapas: 0,
    criado_em: "2026-07-01T10:00:00Z",
    atualizado_em: null,
  };
}

describe("AplicacoesAbertasDoPeriodo", () => {
  it("sem aplicação aberta: não renderiza nada", () => {
    const { container } = render(<AplicacoesAbertasDoPeriodo aplicacoes={[]} />);
    expect(container).toBeEmptyDOMElement();
  });

  it("explica a regra e lista data, km, tonelada e o link para informar a área", () => {
    render(<AplicacoesAbertasDoPeriodo aplicacoes={APLICACOES} />);
    const bloco = screen.getByTestId("aplicacoes-abertas-periodo");
    expect(bloco).toHaveTextContent(/2 aplicações abertas/);
    expect(bloco).toHaveTextContent(/não pode ser fechado enquanto/i);
    expect(bloco).toHaveTextContent("10/07/2026");
    expect(bloco).toHaveTextContent("BR-116");
    expect(bloco).toHaveTextContent(/12,5/);
    const links = screen.getAllByRole("link", { name: /informar a área/i });
    expect(links).toHaveLength(2);
    expect(links[0]).toHaveAttribute("href", "/descarga");
  });

  it("uma aplicação: singular", () => {
    render(<AplicacoesAbertasDoPeriodo aplicacoes={[APLICACOES[0]]} />);
    expect(screen.getByTestId("aplicacoes-abertas-periodo")).toHaveTextContent(/1 aplicação aberta/);
  });
});

describe("PeriodoStatusActions com aplicações abertas", () => {
  it("aberto + abertas: Iniciar fechamento, Fechar e Cancelar ficam desabilitados com o motivo visível", () => {
    render(<PeriodoStatusActions periodo={periodo("aberto")} aplicacoesAbertas={2} />);
    for (const t of ["em_fechamento", "fechado", "cancelado"]) {
      expect(screen.getByTestId(`periodo-status-button-${t}`)).toBeDisabled();
    }
    expect(screen.getByTestId("periodo-status-bloqueio")).toHaveTextContent(/informe a área/i);
  });

  it("aberto sem abertas: botões habilitados e sem aviso", () => {
    render(<PeriodoStatusActions periodo={periodo("aberto")} aplicacoesAbertas={0} />);
    expect(screen.getByTestId("periodo-status-button-fechado")).not.toBeDisabled();
    expect(screen.queryByTestId("periodo-status-bloqueio")).toBeNull();
  });

  it("em_fechamento: o bloqueio não se aplica (só vale ao sair de aberto)", () => {
    render(<PeriodoStatusActions periodo={periodo("em_fechamento")} aplicacoesAbertas={2} />);
    expect(screen.getByTestId("periodo-status-button-fechado")).not.toBeDisabled();
    expect(screen.queryByTestId("periodo-status-bloqueio")).toBeNull();
  });
});
