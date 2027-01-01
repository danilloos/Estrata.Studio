import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import { LoteListagem } from "../LoteListagem";
import type { LoteListRow } from "@/lib/lote/schema";

/**
 * T-64: filtro + paginação viraram query params (`patchSearchParams` →
 * `router.push`) — o componente não filtra mais client-side. Mocka
 * usePathname/useSearchParams além de useRouter (usados por
 * `usePatchSearchParams`).
 */
const pushMock = vi.fn();
let currentSearch = "";
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: pushMock, refresh: vi.fn(), replace: vi.fn() }),
  usePathname: () => "/lotes",
  useSearchParams: () => new URLSearchParams(currentSearch),
}));

const ROWS: LoteListRow[] = [
  {
    id: "1",
    ticket: "045820",
    data_usinagem: "2026-07-16",
    quantidade_usinada_t: 80.5,
    status: "rascunho",
    dosagem_id: "d1",
    dosagem_numero: "PD-001",
    tipo_ligante: "CAP 50/70",
    teor_ligante_alvo: 5.0,
    teor_ligante_aferido: 5.2,
    teor_rap_aferido: 15.0,
    nfe_id: null,
    nfe_numero: null,
    pilha_id: null,
    pilha_nome: null,
    observacao: null,
    criado_em: "2026-07-16T10:00:00Z",
  },
  {
    id: "2",
    ticket: "045821",
    data_usinagem: "2026-07-15",
    quantidade_usinada_t: 50,
    status: "valido",
    dosagem_id: "d1",
    dosagem_numero: "PD-001",
    tipo_ligante: "CAP 50/70",
    teor_ligante_alvo: 5.0,
    teor_ligante_aferido: 4.95,
    teor_rap_aferido: null,
    nfe_id: "nf-1",
    nfe_numero: "NF-001",
    pilha_id: null,
    pilha_nome: null,
    observacao: null,
    criado_em: "2026-07-15T08:00:00Z",
  },
  {
    id: "3",
    ticket: "045822",
    data_usinagem: "2026-07-14",
    quantidade_usinada_t: 30.123,
    status: "bloqueado",
    dosagem_id: "d2",
    dosagem_numero: "PD-002",
    tipo_ligante: "Emulsão RR-2C",
    teor_ligante_alvo: 4.5,
    teor_ligante_aferido: null,
    teor_rap_aferido: null,
    nfe_id: null,
    nfe_numero: null,
    pilha_id: null,
    pilha_nome: null,
    observacao: null,
    criado_em: "2026-07-14T08:00:00Z",
  },
];

function renderLotes(overrides: Partial<React.ComponentProps<typeof LoteListagem>> = {}) {
  return render(
    <LoteListagem rows={ROWS} page={1} total={ROWS.length} filtro="todos" {...overrides} />
  );
}

describe("LoteListagem", () => {
  beforeEach(() => {
    pushMock.mockReset();
    currentSearch = "";
  });

  describe("lote novo da usina (T-250 fatia 3)", () => {
    const NOVOS: LoteListRow[] = [
      { ...ROWS[0], id: "n1", ticket: "USI03-20261130-001", codigo: "USI03-20261130-001", usina: "Usina Central", ciclo: "aberto" },
      { ...ROWS[1], id: "n2", ticket: "USI03-20261129-001", codigo: "USI03-20261129-001", usina: "Usina Central", ciclo: "fechado" },
    ];

    it("mostra o código novo, a usina e o selo aberto/fechado separado do status", () => {
      renderLotes({ rows: [...NOVOS, ROWS[2]], total: 3 });
      expect(screen.getByText("USI03-20261130-001")).toBeInTheDocument();
      expect(screen.getAllByText("Usina Central")).toHaveLength(2);
      expect(screen.getByText("Aberto")).toBeInTheDocument();
      expect(screen.getByText("Fechado")).toBeInTheDocument();
      // o status de qualidade segue ao lado (selo próprio)
      expect(screen.getAllByText("Válido").length).toBeGreaterThan(0);
    });

    it("lote antigo não tem selo aberto/fechado", () => {
      renderLotes({ rows: [ROWS[2]], total: 1 });
      expect(screen.queryByText("Aberto")).not.toBeInTheDocument();
      expect(screen.queryByText("Fechado")).not.toBeInTheDocument();
    });
  });

  describe("renderização básica", () => {
    it("mostra header com contagem total (não filtered.length)", () => {
      renderLotes({ total: 3 });
      expect(screen.getByText(/3 registros/)).toBeInTheDocument();
    });

    it("renderiza uma linha por lote (ticket)", () => {
      renderLotes();
      expect(screen.getByText("045820")).toBeInTheDocument();
      expect(screen.getByText("045821")).toBeInTheDocument();
      expect(screen.getByText("045822")).toBeInTheDocument();
    });

    it("formato de data é dd/mm/aaaa", () => {
      renderLotes();
      expect(screen.getByText("16/07/2026")).toBeInTheDocument();
      expect(screen.getByText("15/07/2026")).toBeInTheDocument();
    });

    it("renderiza StatusBadge com status da row", () => {
      renderLotes();
      const rascunho = document.querySelector('[data-status="rascunho"]');
      const valido = document.querySelector('[data-status="valido"]');
      const bloqueado = document.querySelector('[data-status="bloqueado"]');
      expect(rascunho?.textContent).toContain("Rascunho");
      expect(valido?.textContent).toContain("Válido");
      expect(bloqueado?.textContent).toContain("Bloqueado");
    });

    it("mostra coluna de dosagem (número · tipo_ligante)", () => {
      renderLotes();
      expect(screen.getAllByText(/PD-001/).length).toBeGreaterThanOrEqual(1);
      expect(screen.getAllByText(/CAP 50\/70/).length).toBeGreaterThanOrEqual(1);
      expect(screen.getByText(/PD-002/)).toBeInTheDocument();
      expect(screen.getByText(/Emulsão RR-2C/)).toBeInTheDocument();
    });

    it("teores formatados em pt-BR com vírgula decimal + %", () => {
      renderLotes();
      expect(screen.getAllByText("5,0%").length).toBeGreaterThanOrEqual(1);
      expect(screen.getByText("5,2%")).toBeInTheDocument();
    });

    it("teores aferidos nulos mostram '—'", () => {
      renderLotes();
      const tracos = screen.getAllByText("—");
      expect(tracos.length).toBeGreaterThanOrEqual(2);
    });

    it("massa formatada em toneladas com 3 casas decimais", () => {
      renderLotes();
      expect(screen.getByText("80,5")).toBeInTheDocument();
      expect(screen.getByText("30,123")).toBeInTheDocument();
    });
  });

  describe("coluna %RAP com tooltip", () => {
    it("header '% RAP' está presente como rótulo de TipBasic", () => {
      renderLotes();
      expect(screen.getByText(/% RAP/)).toBeInTheDocument();
    });

    it("valor aferido de RAP aparece quando preenchido", () => {
      renderLotes();
      expect(screen.getByText("15,0%")).toBeInTheDocument();
    });
  });

  describe("filtro por status (SegmentedControl → query param)", () => {
    it("filtro 'todos' marca o SegmentedControl em 'Todos'", () => {
      renderLotes({ filtro: "todos" });
      expect(screen.getByRole("radio", { name: "Todos" })).toHaveAttribute(
        "aria-checked",
        "true"
      );
    });

    it("clicar em 'Rascunho' navega para ?status=rascunho (reseta page)", () => {
      renderLotes();
      fireEvent.click(screen.getByRole("radio", { name: "Rascunho" }));
      expect(pushMock).toHaveBeenCalledWith("/lotes?status=rascunho");
    });

    it("clicar em 'Todos' remove o param status (não escreve status=todos)", () => {
      currentSearch = "status=bloqueado";
      renderLotes({ filtro: "bloqueado" });
      fireEvent.click(screen.getByRole("radio", { name: "Todos" }));
      expect(pushMock).toHaveBeenCalledWith("/lotes");
    });

    it("trocar filtro preserva outros params (ex.: page existente é removido, não outros)", () => {
      currentSearch = "page=3";
      renderLotes({ page: 3 });
      fireEvent.click(screen.getByRole("radio", { name: "Válido" }));
      // page é explicitamente resetado no onChange (patch page:null) — não deve sobrar page=3.
      expect(pushMock).toHaveBeenCalledWith("/lotes?status=valido");
    });

    it("prop filtro='bloqueado' mostra mensagem vazia específica quando rows=[]", () => {
      renderLotes({ rows: [], total: 0, filtro: "liberado" });
      expect(
        screen.getByText(/Nenhum lote com status "Liberado"/i)
      ).toBeInTheDocument();
    });
  });

  describe("paginação", () => {
    it("total <= page size não renderiza Pagination", () => {
      renderLotes({ total: 3 });
      expect(document.querySelector("[data-pagination]")).not.toBeInTheDocument();
    });

    it("total > page size renderiza Pagination com o range certo", () => {
      renderLotes({ total: 120, page: 1 });
      expect(screen.getByText("1–50 de 120")).toBeInTheDocument();
    });

    it("ir para próxima página navega para ?page=2", () => {
      renderLotes({ total: 120, page: 1 });
      fireEvent.click(screen.getByText("próxima"));
      expect(pushMock).toHaveBeenCalledWith("/lotes?page=2");
    });

    it("voltar para page=1 remove o param (não escreve page=1)", () => {
      currentSearch = "page=2";
      renderLotes({ total: 120, page: 2 });
      fireEvent.click(screen.getByText("anterior"));
      expect(pushMock).toHaveBeenCalledWith("/lotes");
    });
  });

  describe("click na linha", () => {
    it("clica em row → router.push para /lotes/[id]", () => {
      renderLotes();
      const row = screen
        .getByTestId("lote-listagem")
        .querySelector('tr[data-row-key="1"]') as HTMLElement;
      expect(row).toBeTruthy();
      fireEvent.click(row);
      expect(pushMock).toHaveBeenCalledWith("/lotes/1");
    });

    it("clica em outra row → router.push com id diferente", () => {
      renderLotes();
      const row = screen
        .getByTestId("lote-listagem")
        .querySelector('tr[data-row-key="2"]') as HTMLElement;
      fireEvent.click(row);
      expect(pushMock).toHaveBeenCalledWith("/lotes/2");
    });
  });

  describe("estados vazios", () => {
    it("lista vazia sem filtro mostra msg 'Use o formulário acima'", () => {
      renderLotes({ rows: [], total: 0 });
      expect(
        screen.getByText(/Nenhum lote cadastrado. Use o formulário acima./i)
      ).toBeInTheDocument();
    });

    it("lista vazia com filtro mostra msg específica do filtro", () => {
      renderLotes({ rows: [], total: 0, filtro: "bloqueado" });
      expect(
        screen.getByText(/Nenhum lote com status "Bloqueado"/i)
      ).toBeInTheDocument();
    });
  });

  describe("a11y", () => {
    it("SegmentedControl tem role=radiogroup", () => {
      renderLotes();
      expect(
        screen.getByRole("radiogroup", { name: "Filtrar por status" })
      ).toBeInTheDocument();
    });
  });
});

describe("LoteListagem: produzida e aplicada em separado (0263)", () => {
  it("mostra as duas colunas; leitura que falhou mostra traço, não zero", () => {
    const { rerender } = render(
      <LoteListagem rows={ROWS.slice(0, 1)} page={1} total={1} filtro="todos" massas={{ "1": { aplicada: 61.25, devolvida: 4 } }} />
    );
    expect(screen.getAllByText("Produzida (t)").length).toBeGreaterThan(0);
    expect(screen.getAllByText("Aplicada (t)").length).toBeGreaterThan(0);
    expect(screen.getAllByText("61,25").length).toBeGreaterThan(0);
    rerender(<LoteListagem rows={ROWS.slice(0, 1)} page={1} total={1} filtro="todos" massas={null} />);
    expect(screen.queryByText("61,25")).toBeNull();
    expect(screen.queryByText("0")).toBeNull();
  });
});
