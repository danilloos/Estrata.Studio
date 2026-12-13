import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import { EnsaioListagem } from "../EnsaioListagem";
import type { EnsaioListRow } from "@/lib/ensaio/schema";

/**
 * T-64: filtros (etapa+parecer) + paginação viraram query params
 * (`patchSearchParams` → `router.push`) — o componente não filtra mais
 * client-side, os dois SegmentedControls só refletem os props recebidos.
 */
const pushMock = vi.fn();
let currentSearch = "";
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: pushMock, refresh: vi.fn(), replace: vi.fn() }),
  usePathname: () => "/ensaios",
  useSearchParams: () => new URLSearchParams(currentSearch),
}));

const ROWS: EnsaioListRow[] = [
  {
    id: "e1",
    data: "2026-07-29T10:30:00Z",
    familia: "misturas_asfalticas",
    etapa: "usinagem",
    ref_tipo: "lote",
    ref_id: "lote-1",
    ref_label: "LT-2026-0147",
    tipo: "teor_de_ligante",
    norma: "DNIT 041-ME",
    resultado_valor: 5.2,
    resultado_unidade: "%",
    parecer: "aprovado",
    responsavel: "Bruna Ferraz",
    laboratorio: "Lab Central",
    criado_em: "2026-07-29T10:35:00Z",
  },
  {
    id: "e2",
    data: "2026-07-28T08:00:00Z",
    familia: "misturas_asfalticas",
    etapa: "aplicacao",
    ref_tipo: "rodovia_km",
    ref_id: null,
    ref_label: "BR-116 km 423+500",
    tipo: "densidade_in_situ",
    norma: null,
    resultado_valor: 2.45,
    resultado_unidade: "g/cm³",
    parecer: "reprovado",
    responsavel: null,
    laboratorio: null,
    criado_em: "2026-07-28T08:30:00Z",
  },
  {
    id: "e3",
    data: "2026-07-27T14:00:00Z",
    familia: "ligantes",
    etapa: "laboratorio",
    ref_tipo: "ficha",
    ref_id: null,
    ref_label: "CP-001",
    tipo: "penetracao",
    norma: "NBR 15076",
    resultado_valor: "Faixa IV — conforme",
    resultado_unidade: null,
    parecer: "em_curso",
    responsavel: null,
    laboratorio: null,
    criado_em: "2026-07-27T14:30:00Z",
  },
  {
    id: "e4",
    data: "2026-07-26T11:00:00Z",
    familia: "solos_agregados",
    etapa: "usinagem",
    ref_tipo: "projeto_dosagem",
    ref_id: "pd-1",
    ref_label: null, // testa fallback → ENSAIO_REF_TIPO_LABEL
    tipo: "granulometria",
    norma: null,
    resultado_valor: null,
    resultado_unidade: null,
    parecer: null,
    responsavel: null,
    laboratorio: null,
    criado_em: "2026-07-26T11:30:00Z",
  },
];

function renderEnsaios(overrides: Partial<React.ComponentProps<typeof EnsaioListagem>> = {}) {
  return render(
    <EnsaioListagem
      rows={ROWS}
      page={1}
      total={ROWS.length}
      filtroEtapa="todos"
      filtroParecer="todos"
      {...overrides}
    />
  );
}

describe("EnsaioListagem", () => {
  beforeEach(() => {
    pushMock.mockReset();
    currentSearch = "";
  });

  describe("renderização básica", () => {
    it("mostra header com contagem total", () => {
      renderEnsaios();
      expect(screen.getByText(/4 registros/)).toBeInTheDocument();
    });

    it("renderiza uma linha por ensaio (tipo)", () => {
      renderEnsaios();
      expect(screen.getByText("teor_de_ligante")).toBeInTheDocument();
      expect(screen.getByText("densidade_in_situ")).toBeInTheDocument();
      expect(screen.getByText("penetracao")).toBeInTheDocument();
      expect(screen.getByText("granulometria")).toBeInTheDocument();
    });

    it("coluna Etapa exibe rótulo pt-BR (ENSAIO_ETAPA_LABEL)", () => {
      renderEnsaios();
      expect(screen.getAllByText("Usinagem").length).toBeGreaterThanOrEqual(1);
      expect(screen.getAllByText("Aplicação").length).toBeGreaterThanOrEqual(1);
      expect(screen.getAllByText("Laboratório").length).toBeGreaterThanOrEqual(1);
    });

    it("coluna Referência exibe ref_label quando preenchido", () => {
      renderEnsaios();
      expect(screen.getByText("LT-2026-0147")).toBeInTheDocument();
      expect(screen.getByText("BR-116 km 423+500")).toBeInTheDocument();
      expect(screen.getByText("CP-001")).toBeInTheDocument();
    });

    it("coluna Referência faz fallback para ENSAIO_REF_TIPO_LABEL quando ref_label null", () => {
      renderEnsaios();
      expect(screen.getByText("Projeto de dosagem")).toBeInTheDocument();
    });

    it("formato de data é dd/mm/aaaa (sem hora)", () => {
      renderEnsaios();
      expect(screen.getByText("29/07/2026")).toBeInTheDocument();
      expect(screen.getByText("28/07/2026")).toBeInTheDocument();
      expect(screen.getByText("27/07/2026")).toBeInTheDocument();
      expect(screen.getByText("26/07/2026")).toBeInTheDocument();
    });

    it("resultado numérico formatado em pt-BR com até 3 casas + unidade", () => {
      renderEnsaios();
      expect(screen.getByText("5,2 %")).toBeInTheDocument();
      expect(screen.getByText("2,45 g/cm³")).toBeInTheDocument();
    });

    it("resultado stringcategórico mantém como está (sem unidade)", () => {
      renderEnsaios();
      expect(screen.getByText("Faixa IV — conforme")).toBeInTheDocument();
    });

    it("resultado null mostra '—'", () => {
      renderEnsaios();
      const tracos = screen.getAllByText("—");
      expect(tracos.length).toBeGreaterThanOrEqual(1);
    });

    it("renderiza StatusBadge com parecer de cada row", () => {
      renderEnsaios();
      const aprovado = document.querySelector('[data-status="aprovado"]');
      const reprovado = document.querySelector('[data-status="reprovado"]');
      const emExecucao = document.querySelector('[data-status="em-execucao"]');
      const rascunho = document.querySelector('[data-status="rascunho"]');
      expect(aprovado?.textContent).toContain("Aprovado");
      expect(reprovado?.textContent).toContain("Reprovado");
      expect(emExecucao?.textContent).toContain("execução");
      expect(rascunho?.textContent).toBeTruthy(); // null → rascunho
    });
  });

  describe("filtro por etapa (SegmentedControl → query param)", () => {
    it("filtroEtapa='todos' marca 'Todas' selecionado", () => {
      renderEnsaios();
      expect(screen.getByRole("radio", { name: "Todas" })).toHaveAttribute(
        "aria-checked",
        "true"
      );
    });

    it("clicar em 'Usinagem' navega para ?etapa=usinagem (reseta page)", () => {
      renderEnsaios();
      fireEvent.click(screen.getByRole("radio", { name: "Usinagem" }));
      expect(pushMock).toHaveBeenCalledWith("/ensaios?etapa=usinagem");
    });

    it("clicar em 'Aplicação' navega para ?etapa=aplicacao", () => {
      renderEnsaios();
      fireEvent.click(screen.getByRole("radio", { name: "Aplicação" }));
      expect(pushMock).toHaveBeenCalledWith("/ensaios?etapa=aplicacao");
    });

    it("clicar em etapa preserva o parecer já ativo na URL", () => {
      currentSearch = "parecer=aprovado";
      renderEnsaios({ filtroParecer: "aprovado" });
      fireEvent.click(screen.getByRole("radio", { name: "Laboratório" }));
      expect(pushMock).toHaveBeenCalledWith("/ensaios?parecer=aprovado&etapa=laboratorio");
    });
  });

  describe("filtro por parecer (SegmentedControl → query param)", () => {
    it("clicar em 'Aprovado' navega para ?parecer=aprovado", () => {
      renderEnsaios();
      fireEvent.click(screen.getByRole("radio", { name: "Aprovado" }));
      expect(pushMock).toHaveBeenCalledWith("/ensaios?parecer=aprovado");
    });

    it("clicar em 'Em curso' navega para ?parecer=em_curso", () => {
      renderEnsaios();
      fireEvent.click(screen.getByRole("radio", { name: "Em curso" }));
      expect(pushMock).toHaveBeenCalledWith("/ensaios?parecer=em_curso");
    });
  });

  describe("paginação", () => {
    it("total <= page size não renderiza Pagination", () => {
      renderEnsaios({ total: 4 });
      expect(document.querySelector("[data-pagination]")).not.toBeInTheDocument();
    });

    it("total > page size renderiza Pagination + navega ?page=2", () => {
      renderEnsaios({ total: 120, page: 1 });
      expect(screen.getByText("1–50 de 120")).toBeInTheDocument();
      fireEvent.click(screen.getByText("próxima ›"));
      expect(pushMock).toHaveBeenCalledWith("/ensaios?page=2");
    });
  });

  describe("click na linha", () => {
    it("clica em row → router.push para /ensaios/[id]", () => {
      renderEnsaios();
      const row = screen
        .getByTestId("ensaio-listagem")
        .querySelector('tr[data-row-key="e1"]') as HTMLElement;
      expect(row).toBeTruthy();
      fireEvent.click(row);
      expect(pushMock).toHaveBeenCalledWith("/ensaios/e1");
    });

    it("clica em outra row → router.push com id diferente", () => {
      renderEnsaios();
      const row = screen
        .getByTestId("ensaio-listagem")
        .querySelector('tr[data-row-key="e2"]') as HTMLElement;
      fireEvent.click(row);
      expect(pushMock).toHaveBeenCalledWith("/ensaios/e2");
    });
  });

  describe("estados vazios", () => {
    it("lista vazia sem filtro mostra msg 'Use o formulário acima'", () => {
      renderEnsaios({ rows: [], total: 0 });
      expect(
        screen.getByText(/Nenhum ensaio cadastrado. Use o formulário acima./i)
      ).toBeInTheDocument();
    });

    it("lista vazia com filtro ativo mostra msg específica", () => {
      renderEnsaios({ rows: [], total: 0, filtroParecer: "aprovado" });
      expect(
        screen.getByText(/Nenhum ensaio com os filtros selecionados./i)
      ).toBeInTheDocument();
    });
  });

  describe("a11y", () => {
    it("SegmentedControl de etapa tem role=radiogroup", () => {
      renderEnsaios();
      expect(
        screen.getByRole("radiogroup", { name: "Filtrar por etapa" })
      ).toBeInTheDocument();
    });

    it("SegmentedControl de parecer tem role=radiogroup", () => {
      renderEnsaios();
      expect(
        screen.getByRole("radiogroup", { name: "Filtrar por parecer" })
      ).toBeInTheDocument();
    });
  });
});
