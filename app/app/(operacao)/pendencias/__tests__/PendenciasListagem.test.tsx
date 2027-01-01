import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import { PodeEscreverProvider } from "@/lib/hooks/usePodeEscrever";
import { PendenciasListagem } from "../PendenciasListagem";
import type {
  PendenciaCounts,
  PendenciaRow,
} from "@/lib/pendencia/schema";

// Mock next/navigation.useRouter para podermos verificar push().
const pushMock = vi.fn();
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: pushMock, refresh: vi.fn(), replace: vi.fn() }),
}));

// --- Fixtures -------------------------------------------------------------

const COUNTS_FULL: PendenciaCounts = {
  nfe: 2,
  lote: 1,
  pilha: 1,
  ensaio: 2,
  amarracao: 0,
  amostragem: 0,
  aplicacao: 0,
  total: 6,
};

const ROWS: PendenciaRow[] = [
  {
    id: "nfe-1",
    origem_tipo: "nfe",
    titulo: "000.001",
    motivo: "Sem lote vinculado — Distribuidora Alpha",
    status_origem: "pendente",
    badge_status: "pendente",
    criado_em: "2026-07-24T10:00:00Z",
    href: "/nfe/nfe-1",
  },
  {
    id: "nfe-2",
    origem_tipo: "nfe",
    titulo: "000.002",
    motivo: "NF-e bloqueada — —",
    status_origem: "bloqueado",
    badge_status: "bloqueado",
    criado_em: "2026-07-23T11:00:00Z",
    href: "/nfe/nfe-2",
  },
  {
    id: "lote-1",
    origem_tipo: "lote",
    titulo: "LT-2026-0001",
    motivo: "Teor fora da tolerância",
    status_origem: "bloqueado",
    badge_status: "bloqueado",
    criado_em: "2026-07-22T15:00:00Z",
    href: "/lotes/lote-1",
  },
  {
    id: "pilha-1",
    origem_tipo: "pilha",
    titulo: "Pilha Norte",
    motivo: "Contaminação orgânica — material estranho na pilha",
    status_origem: "atencao",
    badge_status: "atencao",
    criado_em: "2026-07-21T08:00:00Z",
    href: "/rap/pilha-1",
  },
  {
    id: "ensaio-1",
    origem_tipo: "ensaio",
    titulo: "teor_de_ligante",
    motivo: "Ensaio reprovado",
    status_origem: "reprovado",
    badge_status: "reprovado",
    criado_em: "2026-07-20T11:00:00Z",
    href: "/ensaios/ensaio-1",
  },
  {
    id: "ensaio-2",
    origem_tipo: "ensaio",
    titulo: "penetracao",
    motivo: "Ensaio precisa ser refeito",
    status_origem: "repetir",
    badge_status: "rascunho",
    criado_em: "2026-07-19T11:00:00Z",
    href: "/ensaios/ensaio-2",
  },
];

// --- Setup ----------------------------------------------------------------

beforeEach(() => {
  pushMock.mockReset();
});

// --- Testes ---------------------------------------------------------------

describe("PendenciasListagem", () => {
  it("só consulta não recebe Delegar (a tela de tarefas não abre para ele)", () => {
    render(<PodeEscreverProvider podeEscrever={false}><PendenciasListagem rows={ROWS} counts={COUNTS_FULL} /></PodeEscreverProvider>);
    expect(screen.getByTestId("pendencias-data-table")).toBeInTheDocument();
    expect(screen.queryByText("Delegar")).toBeNull();
  });

  describe("renderização básica", () => {
    it("mostra header com contagem de registros", () => {
      render(<PendenciasListagem rows={ROWS} counts={COUNTS_FULL} />);
      expect(screen.getByText(/6 registros/)).toBeInTheDocument();
    });

    it("mostra singular '1 registro' quando há só 1 row", () => {
      render(
        <PendenciasListagem
          rows={ROWS.slice(0, 1)}
          counts={{ ...COUNTS_FULL, nfe: 1, lote: 0, pilha: 0, ensaio: 0, amarracao: 0, total: 1 }}
        />
      );
      expect(screen.getByText(/1 registro/)).toBeInTheDocument();
    });
  });

  describe("KPI cards (6 cards por origem — Fase 3 adicionou 6º)", () => {
    it("renderiza 6 KpiCards com labels canônicos", () => {
      render(<PendenciasListagem rows={ROWS} counts={COUNTS_FULL} />);
      // KpiCard expõe data-label para selectors estáveis.
      const labels = [
        "NF-e pendentes",
        "Lotes em atenção",
        "Pilhas contaminadas",
        "Ensaios reprovados",
        "Ensaios faltantes",
        "Amostragem PCT",
      ];
      for (const label of labels) {
        const card = document.querySelector(`[data-label="${label}"]`);
        expect(card).toBeTruthy();
      }
    });

    it("KpiCard NF-e reflete counts.nfe", () => {
      render(<PendenciasListagem rows={ROWS} counts={COUNTS_FULL} />);
      const card = document.querySelector('[data-label="NF-e pendentes"]');
      expect(card?.querySelector("[data-value]")?.textContent).toBe("2");
    });

    it("KpiCard Lote reflete counts.lote", () => {
      render(<PendenciasListagem rows={ROWS} counts={COUNTS_FULL} />);
      const card = document.querySelector('[data-label="Lotes em atenção"]');
      expect(card?.querySelector("[data-value]")?.textContent).toBe("1");
    });

    it("KpiCard Pilha reflete counts.pilha", () => {
      render(<PendenciasListagem rows={ROWS} counts={COUNTS_FULL} />);
      const card = document.querySelector('[data-label="Pilhas contaminadas"]');
      expect(card?.querySelector("[data-value]")?.textContent).toBe("1");
    });

    it("KpiCard Ensaio reflete counts.ensaio", () => {
      render(<PendenciasListagem rows={ROWS} counts={COUNTS_FULL} />);
      const card = document.querySelector('[data-label="Ensaios reprovados"]');
      expect(card?.querySelector("[data-value]")?.textContent).toBe("2");
    });

    it("KpiCards mostram 0 quando counts é tudo zero", () => {
      render(
        <PendenciasListagem
          rows={[]}
          counts={{ nfe: 0, lote: 0, pilha: 0, ensaio: 0, amarracao: 0, amostragem: 0, aplicacao: 0, total: 0 }}
        />
      );
      const cards = document.querySelectorAll("[data-kpi-card]");
      expect(cards.length).toBe(6);
      cards.forEach((c) => {
        expect(c.querySelector("[data-value]")?.textContent).toBe("0");
      });
    });
  });

  describe("DataTable (4 colunas)", () => {
    it("renderiza colunas canônicas no header", () => {
      render(<PendenciasListagem rows={ROWS} counts={COUNTS_FULL} />);
      expect(screen.getByText("Origem")).toBeInTheDocument();
      expect(screen.getByText("Item")).toBeInTheDocument();
      expect(screen.getByText("Motivo")).toBeInTheDocument();
      expect(screen.getByText("Status")).toBeInTheDocument();
    });

    it("coluna Origem mostra rótulo pt-BR por origem_tipo", () => {
      render(<PendenciasListagem rows={ROWS} counts={COUNTS_FULL} />);
      // PENDENCIA_ORIGEM_LABEL: nfe→"NF-e", lote→"Lote", pilha→"Pilha RAP", ensaio→"Ensaio"
      // Labels aparecem tanto como cell (coluna Origem) quanto como opção do
      // filtro SegmentedControl — usamos getAllByText para os duplicados
      // ("NF-e", "Lote", "Ensaio") e getByText para o não-duplicado ("Pilha RAP"
      // não colide com a opção "Pilha" do filtro).
      expect(screen.getAllByText("NF-e").length).toBeGreaterThanOrEqual(1);
      expect(screen.getAllByText("Lote").length).toBeGreaterThanOrEqual(1);
      expect(screen.getByText("Pilha RAP")).toBeInTheDocument();
      expect(screen.getAllByText("Ensaio").length).toBeGreaterThanOrEqual(1);
    });

    it("coluna Item mostra titulo da row", () => {
      render(<PendenciasListagem rows={ROWS} counts={COUNTS_FULL} />);
      expect(screen.getByText("000.001")).toBeInTheDocument();
      expect(screen.getByText("LT-2026-0001")).toBeInTheDocument();
      expect(screen.getByText("Pilha Norte")).toBeInTheDocument();
      expect(screen.getByText("teor_de_ligante")).toBeInTheDocument();
    });

    it("coluna Motivo mostra descrição humana", () => {
      render(<PendenciasListagem rows={ROWS} counts={COUNTS_FULL} />);
      expect(
        screen.getByText("Sem lote vinculado — Distribuidora Alpha")
      ).toBeInTheDocument();
      expect(
        screen.getByText("Teor fora da tolerância")
      ).toBeInTheDocument();
      expect(
        screen.getByText("Contaminação orgânica — material estranho na pilha")
      ).toBeInTheDocument();
    });

    it("coluna Status renderiza StatusBadge com badge_status", () => {
      render(<PendenciasListagem rows={ROWS} counts={COUNTS_FULL} />);
      expect(document.querySelector('[data-status="pendente"]')).toBeTruthy();
      expect(document.querySelector('[data-status="bloqueado"]')).toBeTruthy();
      expect(document.querySelector('[data-status="atencao"]')).toBeTruthy();
      expect(document.querySelector('[data-status="reprovado"]')).toBeTruthy();
      expect(document.querySelector('[data-status="rascunho"]')).toBeTruthy();
    });
  });

  describe("filtro SegmentedControl", () => {
    it("filtro default 'Todas' mostra todas as rows", () => {
      render(<PendenciasListagem rows={ROWS} counts={COUNTS_FULL} />);
      expect(screen.getByText("000.001")).toBeInTheDocument();
      expect(screen.getByText("LT-2026-0001")).toBeInTheDocument();
      expect(screen.getByText("Pilha Norte")).toBeInTheDocument();
      expect(screen.getByText("teor_de_ligante")).toBeInTheDocument();
    });

    it("filtro 'NF-e' mostra só rows de nfe", () => {
      render(<PendenciasListagem rows={ROWS} counts={COUNTS_FULL} />);
      // "NF-e" aparece em filtro + cell; clicar no radio NF-e (do radiogroup
      // "Filtrar por origem") é estável via getByRole.
      fireEvent.click(
        screen.getByRole("radio", { name: "NF-e" })
      );
      expect(screen.getByText("000.001")).toBeInTheDocument();
      expect(screen.getByText("000.002")).toBeInTheDocument();
      expect(screen.queryByText("LT-2026-0001")).not.toBeInTheDocument();
      expect(screen.queryByText("Pilha Norte")).not.toBeInTheDocument();
      expect(screen.queryByText("teor_de_ligante")).not.toBeInTheDocument();
    });

    it("filtro 'Lote' mostra só rows de lote", () => {
      render(<PendenciasListagem rows={ROWS} counts={COUNTS_FULL} />);
      fireEvent.click(screen.getByRole("radio", { name: "Lote" }));
      expect(screen.getByText("LT-2026-0001")).toBeInTheDocument();
      expect(screen.queryByText("000.001")).not.toBeInTheDocument();
    });

    it("filtro 'Pilha' mostra só rows de pilha", () => {
      render(<PendenciasListagem rows={ROWS} counts={COUNTS_FULL} />);
      fireEvent.click(screen.getByRole("radio", { name: "Pilha" }));
      expect(screen.getByText("Pilha Norte")).toBeInTheDocument();
      expect(screen.queryByText("000.001")).not.toBeInTheDocument();
    });

    it("filtro 'Ensaio' mostra só rows de ensaio", () => {
      render(<PendenciasListagem rows={ROWS} counts={COUNTS_FULL} />);
      fireEvent.click(screen.getByRole("radio", { name: "Ensaio" }));
      expect(screen.getByText("teor_de_ligante")).toBeInTheDocument();
      expect(screen.getByText("penetracao")).toBeInTheDocument();
      expect(screen.queryByText("000.001")).not.toBeInTheDocument();
    });

    it("atualiza contagem 'X registros' ao filtrar", () => {
      render(<PendenciasListagem rows={ROWS} counts={COUNTS_FULL} />);
      fireEvent.click(screen.getByRole("radio", { name: "Pilha" }));
      expect(screen.getByText(/1 registro/)).toBeInTheDocument();
      expect(screen.queryByText(/6 registros/)).not.toBeInTheDocument();
    });
  });

  describe("click na linha", () => {
    it("clica em row nfe → router.push(/nfe/[id])", () => {
      render(<PendenciasListagem rows={ROWS} counts={COUNTS_FULL} />);
      const row = screen
        .getByTestId("pendencias-listagem")
        .querySelector('tr[data-row-key="nfe:nfe-1"]') as HTMLElement;
      expect(row).toBeTruthy();
      fireEvent.click(row);
      expect(pushMock).toHaveBeenCalledWith("/nfe/nfe-1");
    });

    it("clica em row lote → router.push(/lotes/[id])", () => {
      render(<PendenciasListagem rows={ROWS} counts={COUNTS_FULL} />);
      const row = screen
        .getByTestId("pendencias-listagem")
        .querySelector('tr[data-row-key="lote:lote-1"]') as HTMLElement;
      fireEvent.click(row);
      expect(pushMock).toHaveBeenCalledWith("/lotes/lote-1");
    });

    it("clica em row pilha → router.push(/rap/[id])", () => {
      render(<PendenciasListagem rows={ROWS} counts={COUNTS_FULL} />);
      const row = screen
        .getByTestId("pendencias-listagem")
        .querySelector('tr[data-row-key="pilha:pilha-1"]') as HTMLElement;
      fireEvent.click(row);
      expect(pushMock).toHaveBeenCalledWith("/rap/pilha-1");
    });

    it("clica em row ensaio → router.push(/ensaios/[id]) (T-27 entregue)", () => {
      render(<PendenciasListagem rows={ROWS} counts={COUNTS_FULL} />);
      const row = screen
        .getByTestId("pendencias-listagem")
        .querySelector('tr[data-row-key="ensaio:ensaio-1"]') as HTMLElement;
      fireEvent.click(row);
      // T-27 entregue — agora aponta para o detalhe do ensaio.
      expect(pushMock).toHaveBeenCalledWith("/ensaios/ensaio-1");
    });
  });

  describe("estados vazios", () => {
    it("rows=[] sem filtro mostra msg canônica 'Nenhuma pendência no momento'", () => {
      render(
        <PendenciasListagem
          rows={[]}
          counts={{ nfe: 0, lote: 0, pilha: 0, ensaio: 0, amarracao: 0, amostragem: 0, aplicacao: 0, total: 0 }}
        />
      );
      expect(
        screen.getByText(/Nenhuma pendência no momento/i)
      ).toBeInTheDocument();
    });

    it("filtro sem matches mostra msg específica do filtro", () => {
      // Só rows de nfe, mas filtra por 'Lote'.
      render(
        <PendenciasListagem
          rows={[ROWS[0]]}
          counts={{ nfe: 1, lote: 0, pilha: 0, ensaio: 0, amarracao: 0, amostragem: 0, aplicacao: 0, total: 1 }}
        />
      );
      fireEvent.click(screen.getByRole("radio", { name: "Lote" }));
      expect(
        screen.getByText(/Nenhuma pendência com origem "Lote"/i)
      ).toBeInTheDocument();
    });
  });

  describe("a11y", () => {
    it("SegmentedControl de origem tem role=radiogroup com aria-label", () => {
      render(<PendenciasListagem rows={ROWS} counts={COUNTS_FULL} />);
      expect(
        screen.getByRole("radiogroup", { name: "Filtrar por origem" })
      ).toBeInTheDocument();
    });
  });
});
