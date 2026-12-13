import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import { NfeListagem } from "../NfeListagem";
import type { NfeListRow } from "@/lib/nfe/schema";

/**
 * T-64: filtro + paginação viraram query params (`patchSearchParams` →
 * `router.push`) — o componente não filtra mais client-side.
 */
const pushMock = vi.fn();
let currentSearch = "";
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: pushMock, refresh: vi.fn(), replace: vi.fn() }),
  usePathname: () => "/nfe",
  useSearchParams: () => new URLSearchParams(currentSearch),
}));

const ROWS: NfeListRow[] = [
  {
    id: "1",
    numero: "NF-001",
    data_nf: "2026-07-14",
    quantidade_t: 19.2,
    status: "rascunho",
    fornecedor_id: null,
    fornecedor_nome: "Petrobras",
    ligante_id: "l1",
    ligante_nome: "CAP 50/70",
    ligante_codigo: "COT.LIG.001",
    local_entrega_id: null,
    local_entrega_nome: null,
    ensaios: null,
    observacao: null,
    criado_em: "2026-07-14T10:00:00Z",
  },
  {
    id: "2",
    numero: "NF-002",
    data_nf: "2026-07-13",
    quantidade_t: 8.5,
    status: "pendente",
    fornecedor_id: null,
    fornecedor_nome: null,
    ligante_id: "l2",
    ligante_nome: "Emulsão RR-2C",
    ligante_codigo: "COT.LIG.002",
    local_entrega_id: null,
    local_entrega_nome: null,
    ensaios: null,
    observacao: null,
    criado_em: "2026-07-13T08:00:00Z",
  },
  {
    id: "3",
    numero: "NF-003",
    data_nf: "2026-07-12",
    quantidade_t: 12,
    status: "bloqueado",
    fornecedor_id: null,
    fornecedor_nome: "X Lab",
    ligante_id: "l1",
    ligante_nome: "CAP 50/70",
    ligante_codigo: "COT.LIG.001",
    local_entrega_id: null,
    local_entrega_nome: null,
    ensaios: null,
    observacao: null,
    criado_em: "2026-07-12T08:00:00Z",
  },
];

function renderNfes(overrides: Partial<React.ComponentProps<typeof NfeListagem>> = {}) {
  return render(
    <NfeListagem rows={ROWS} page={1} total={ROWS.length} filtro="todos" {...overrides} />
  );
}

describe("NfeListagem", () => {
  beforeEach(() => {
    pushMock.mockReset();
    currentSearch = "";
  });

  describe("renderização básica", () => {
    it("mostra header com contagem total", () => {
      renderNfes();
      expect(screen.getByText(/3 registros/)).toBeInTheDocument();
    });

    it("renderiza uma linha por NF-e", () => {
      renderNfes();
      expect(screen.getByText("NF-001")).toBeInTheDocument();
      expect(screen.getByText("NF-002")).toBeInTheDocument();
      expect(screen.getByText("NF-003")).toBeInTheDocument();
    });

    it("mostra fornecedor ou '—' quando ausente", () => {
      renderNfes();
      expect(screen.getByText("Petrobras")).toBeInTheDocument();
      const tracos = screen.getAllByText("—");
      expect(tracos.length).toBeGreaterThanOrEqual(1);
    });

    it("renderiza StatusBadge com status da row", () => {
      renderNfes();
      const rascunho = document.querySelector('[data-status="rascunho"]');
      const pendente = document.querySelector('[data-status="pendente"]');
      const bloqueado = document.querySelector('[data-status="bloqueado"]');
      expect(rascunho?.textContent).toContain("Rascunho");
      expect(pendente?.textContent).toContain("Pendente");
      expect(bloqueado?.textContent).toContain("Bloqueado");
    });

    it("formato de data é dd/mm/aaaa", () => {
      renderNfes();
      expect(screen.getByText("14/07/2026")).toBeInTheDocument();
    });

    it("volume formatado em pt-BR com vírgula decimal", () => {
      renderNfes();
      expect(screen.getByText("19,2")).toBeInTheDocument();
      expect(screen.getByText("8,5")).toBeInTheDocument();
    });
  });

  describe("coluna Anexos", () => {
    it("badge 0 em cinza quando sem anexos", () => {
      renderNfes();
      const zeros = screen.getAllByLabelText(/0 anexo\(s\)/);
      expect(zeros.length).toBe(3);
    });

    it("badge >0 em verde quando há anexos", () => {
      const anexoCount = new Map([["1", 2]]);
      renderNfes({ anexoCount });
      const dois = screen.getByLabelText("2 anexo(s)");
      expect(dois).toBeInTheDocument();
    });
  });

  describe("filtro por status (SegmentedControl → query param)", () => {
    it("filtro 'todos' marca o SegmentedControl em 'Todos'", () => {
      renderNfes();
      expect(screen.getByRole("radio", { name: "Todos" })).toHaveAttribute(
        "aria-checked",
        "true"
      );
    });

    it("clicar em 'Rascunho' navega para ?status=rascunho", () => {
      renderNfes();
      fireEvent.click(screen.getByRole("radio", { name: "Rascunho" }));
      expect(pushMock).toHaveBeenCalledWith("/nfe?status=rascunho");
    });

    it("clicar em 'Pendente' navega para ?status=pendente", () => {
      renderNfes();
      fireEvent.click(screen.getByRole("radio", { name: "Pendente" }));
      expect(pushMock).toHaveBeenCalledWith("/nfe?status=pendente");
    });

    it("clicar em 'Todos' remove o param status", () => {
      currentSearch = "status=bloqueado";
      renderNfes({ filtro: "bloqueado" });
      fireEvent.click(screen.getByRole("radio", { name: "Todos" }));
      expect(pushMock).toHaveBeenCalledWith("/nfe");
    });
  });

  describe("paginação", () => {
    it("total <= page size não renderiza Pagination", () => {
      renderNfes({ total: 3 });
      expect(document.querySelector("[data-pagination]")).not.toBeInTheDocument();
    });

    it("total > page size renderiza Pagination + navega ?page=2", () => {
      renderNfes({ total: 120, page: 1 });
      expect(screen.getByText("1–50 de 120")).toBeInTheDocument();
      fireEvent.click(screen.getByText("próxima ›"));
      expect(pushMock).toHaveBeenCalledWith("/nfe?page=2");
    });
  });

  describe("click na linha", () => {
    it("clica em row → router.push para /nfe/[id]", () => {
      renderNfes();
      const row = screen
        .getByTestId("nfe-listagem")
        .querySelector('tr[data-row-key="1"]') as HTMLElement;
      expect(row).toBeTruthy();
      fireEvent.click(row);
      expect(pushMock).toHaveBeenCalledWith("/nfe/1");
    });
  });

  describe("estados vazios", () => {
    it("lista vazia sem filtro mostra msg 'Use o formulário acima'", () => {
      renderNfes({ rows: [], total: 0 });
      expect(
        screen.getByText(/Nenhuma NF-e cadastrada. Use o formulário acima./)
      ).toBeInTheDocument();
    });

    it("lista vazia com filtro mostra msg específica do filtro", () => {
      renderNfes({ rows: [], total: 0, filtro: "pendente" });
      expect(screen.getByText(/Nenhuma NF-e com status "Pendente"/)).toBeInTheDocument();
    });

    it("filtro sem matches mostra msg específica", () => {
      renderNfes({ rows: [], total: 0, filtro: "valido" });
      expect(screen.getByText(/Nenhuma NF-e com status "Válido"/)).toBeInTheDocument();
    });
  });

  describe("a11y", () => {
    it("SegmentedControl tem role=radiogroup", () => {
      renderNfes();
      expect(
        screen.getByRole("radiogroup", { name: "Filtrar por status" })
      ).toBeInTheDocument();
    });
  });
});
