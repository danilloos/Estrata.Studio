import { describe, it, expect, vi } from "vitest";
import { render, screen, fireEvent, within } from "@testing-library/react";
import { PendenciasListagem } from "../PendenciasListagem";
import { PENDENCIA_FILTER_OPTIONS, PENDENCIA_ORIGEM_LABEL, type PendenciaCounts, type PendenciaRow } from "@/lib/pendencia/schema";

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn(), refresh: vi.fn(), replace: vi.fn() }) }));

// Fatia 4 (DECISÃO-223): a aplicação esquecida aberta aparece na lista de pendências que o gestor já usa.
const COUNTS: PendenciaCounts = { nfe: 1, lote: 0, pilha: 0, ensaio: 0, amarracao: 0, amostragem: 0, aplicacao: 1, total: 2 };
const ROWS: PendenciaRow[] = [
  {
    id: "ap-1", origem_tipo: "aplicacao", titulo: "BR-000 km 10+000", status_origem: "aberta", badge_status: "atencao",
    motivo: "Aberta há 18 horas (desde 15/12/2026), 28,500 t. Só fecha informando a área.", criado_em: "2026-12-15T06:00:00-03:00", href: "/descarga",
  },
  {
    id: "nfe-1", origem_tipo: "nfe", titulo: "000.001", status_origem: "pendente", badge_status: "pendente",
    motivo: "Sem lote vinculado — Distribuidora Alpha", criado_em: "2026-07-24T10:00:00Z", href: "/nfe/nfe-1",
  },
];

describe("PendenciasListagem — aplicação esquecida", () => {
  it("o rótulo da origem e a opção de filtro existem", () => {
    expect(PENDENCIA_ORIGEM_LABEL.aplicacao).toBe("Aplicação esquecida");
    expect(PENDENCIA_FILTER_OPTIONS.some((o) => o.value === "aplicacao" && o.label === "Aplicação esquecida")).toBe(true);
  });

  it("a linha mostra a origem, o trecho e o motivo; o filtro isola só as aplicações", () => {
    render(<PendenciasListagem rows={ROWS} counts={COUNTS} />);
    const tabela = screen.getByTestId("pendencias-data-table");
    expect(within(tabela).getByText("Aplicação esquecida")).toBeInTheDocument();
    expect(within(tabela).getByText("BR-000 km 10+000")).toBeInTheDocument();
    expect(within(tabela).getByText(/Aberta há 18 horas/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("radio", { name: "Aplicação esquecida" }));
    expect(within(screen.getByTestId("pendencias-data-table")).queryByText("000.001")).toBeNull();
    expect(within(screen.getByTestId("pendencias-data-table")).getByText("BR-000 km 10+000")).toBeInTheDocument();
  });
});
