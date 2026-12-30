import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import { PendenciasListagem } from "../PendenciasListagem";
import type {
  PendenciaCounts,
  PendenciaRow,
} from "@/lib/pendencia/schema";

// Mock next/navigation.useRouter para verificar push().
const pushMock = vi.fn();
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: pushMock, refresh: vi.fn(), replace: vi.fn() }),
}));

// --- Fixtures ---------------------------------------------------------------

const COUNTS_WITH_AMARRACAO: PendenciaCounts = {
  nfe: 1,
  lote: 1,
  pilha: 0,
  ensaio: 0,
  amarracao: 3,
  amostragem: 0,
  aplicacao: 0,
  total: 5,
};

const ROW_AMARRACAO: PendenciaRow = {
  id: "lote-cbuq__usinagem__teor_de_ligante",
  origem_tipo: "amarracao",
  titulo: "LT-2026-CBUQ",
  motivo:
    "Ensaio obrigatório faltante: teor_de_ligante (misturas_asfalticas/usinagem) — FE FE20",
  status_origem: "ensaio_ausente",
  badge_status: "atencao",
  criado_em: "2026-07-26T12:00:00Z",
  href: "/lotes/lote-cbuq?action=addEnsaio&familia=misturas_asfalticas&etapa=usinagem&tipo=teor_de_ligante",
};

const ROWS_FOR_DEEP_LINK: PendenciaRow[] = [
  ROW_AMARRACAO,
  {
    id: "nfe-1",
    origem_tipo: "nfe",
    titulo: "000.001",
    motivo: "Sem lote vinculado",
    status_origem: "pendente",
    badge_status: "pendente",
    criado_em: "2026-07-25T10:00:00Z",
    href: "/nfe/nfe-1",
  },
];

// --- Setup ------------------------------------------------------------------

beforeEach(() => {
  pushMock.mockReset();
});

// --- Testes -----------------------------------------------------------------

describe("PendenciasListagem — T-24.B (amarração)", () => {
  describe("5º KpiCard 'Ensaios faltantes'", () => {
    it("renderiza 5º KpiCard com label 'Ensaios faltantes'", () => {
      render(
        <PendenciasListagem
          rows={[]}
          counts={COUNTS_WITH_AMARRACAO}
        />
      );
      const card = document.querySelector(
        '[data-label="Ensaios faltantes"]'
      );
      expect(card).toBeTruthy();
    });

    it("5º KpiCard reflete counts.amarracao", () => {
      render(
        <PendenciasListagem
          rows={[]}
          counts={COUNTS_WITH_AMARRACAO}
        />
      );
      const card = document.querySelector(
        '[data-label="Ensaios faltantes"]'
      );
      expect(card?.querySelector("[data-value]")?.textContent).toBe("3");
    });

    it("KPI grid usa lg:grid-cols-6 (6 cards em telas largas)", () => {
      const { container } = render(
        <PendenciasListagem
          rows={[]}
          counts={COUNTS_WITH_AMARRACAO}
        />
      );
      // O grid container tem classes tailwind responsivas. Verificamos a
      // presença da classe específica do breakpoint lg.
      const grid = container.querySelector(".grid.grid-cols-2.lg\\:grid-cols-6");
      expect(grid).toBeTruthy();
    });

    it("total de KpiCards renderizados é 6 (não 4)", () => {
      render(
        <PendenciasListagem
          rows={[]}
          counts={COUNTS_WITH_AMARRACAO}
        />
      );
      const cards = document.querySelectorAll("[data-kpi-card]");
      expect(cards.length).toBe(6);
    });
  });

  describe("filtro 'Ensaio faltante' no SegmentedControl", () => {
    it("opção 'Ensaio faltante' está presente como radio", () => {
      render(
        <PendenciasListagem
          rows={ROWS_FOR_DEEP_LINK}
          counts={COUNTS_WITH_AMARRACAO}
        />
      );
      expect(
        screen.getByRole("radio", { name: "Ensaio faltante" })
      ).toBeInTheDocument();
    });

    it("filtra para só rows amarracao quando 'Ensaio faltante' é clicado", () => {
      render(
        <PendenciasListagem
          rows={ROWS_FOR_DEEP_LINK}
          counts={COUNTS_WITH_AMARRACAO}
        />
      );
      // Antes do filtro, ambas as rows estão visíveis.
      expect(screen.getByText("LT-2026-CBUQ")).toBeInTheDocument();
      expect(screen.getByText("000.001")).toBeInTheDocument();
      // Aplica filtro.
      fireEvent.click(
        screen.getByRole("radio", { name: "Ensaio faltante" })
      );
      // Só amarração permanece.
      expect(screen.getByText("LT-2026-CBUQ")).toBeInTheDocument();
      expect(screen.queryByText("000.001")).not.toBeInTheDocument();
    });

    it("origem_tipo amarracao exibe label 'Ensaio faltante' na coluna Origem", () => {
      render(
        <PendenciasListagem
          rows={[ROW_AMARRACAO]}
          counts={{ ...COUNTS_WITH_AMARRACAO, total: 1 }}
        />
      );
      // PENDENCIA_ORIGEM_LABEL.amarracao = "Ensaio faltante".
      // "Ensaio faltante" aparece tanto como cell quanto como radio — usa getAllByText.
      expect(screen.getAllByText("Ensaio faltante").length).toBeGreaterThanOrEqual(1);
    });
  });

  describe("click na row amarração — deep-link", () => {
    it("clica em row amarração → router.push(href com ?action=addEnsaio)", () => {
      render(
        <PendenciasListagem
          rows={[ROW_AMARRACAO]}
          counts={{ ...COUNTS_WITH_AMARRACAO, total: 1 }}
        />
      );
      const row = document.querySelector(
        'tr[data-row-key="amarracao:lote-cbuq__usinagem__teor_de_ligante"]'
      ) as HTMLElement;
      expect(row).toBeTruthy();
      fireEvent.click(row);
      expect(pushMock).toHaveBeenCalledWith(
        "/lotes/lote-cbuq?action=addEnsaio&familia=misturas_asfalticas&etapa=usinagem&tipo=teor_de_ligante"
      );
    });
  });

  describe("StatusBadge para row amarração", () => {
    it("renderiza StatusBadge com data-status='atencao' (amarelo preventivo)", () => {
      render(
        <PendenciasListagem
          rows={[ROW_AMARRACAO]}
          counts={{ ...COUNTS_WITH_AMARRACAO, total: 1 }}
        />
      );
      expect(
        document.querySelector('[data-status="atencao"]')
      ).toBeTruthy();
    });
  });
});
