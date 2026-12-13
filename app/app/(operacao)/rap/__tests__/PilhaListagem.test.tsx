import { describe, it, expect, vi } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import { PilhaListagem } from "../PilhaListagem";
import type { PilhaSummary } from "@/lib/pilha/schema";

function buildPilha(
  overrides: Partial<PilhaSummary> = {}
): PilhaSummary {
  return {
    id: "p-1",
    nome: "Pilha Norte",
    status: "disponivel",
    usina_id: null,
    usina_nome: null,
    rodovia: "BR-116",
    km: "KM 100",
    municipio: "Curitiba",
    volume_m3: 1200,
    massa_t: 1800,
    contaminacao: null,
    latitude: -23.5,
    longitude: -46.6,
    atualizado_em: "2026-07-21T10:00:00Z",
    ...overrides,
  };
}

describe("PilhaListagem", () => {
  describe("estado vazio", () => {
    it("mostra mensagem de empty state quando não há pilhas", () => {
      render(<PilhaListagem pilhas={[]} />);
      expect(screen.getByTestId("pilha-listagem-empty")).toBeInTheDocument();
      expect(screen.getByText(/Nenhuma pilha cadastrada/)).toBeInTheDocument();
    });
  });

  describe("renderização de cards", () => {
    it("renderiza um card para cada pilha", () => {
      const pilhas = [
        buildPilha({ id: "p-1", nome: "Pilha Norte" }),
        buildPilha({ id: "p-2", nome: "Pilha Sul", status: "atencao" }),
      ];
      render(<PilhaListagem pilhas={pilhas} />);
      expect(screen.getByText("Pilha Norte")).toBeInTheDocument();
      expect(screen.getByText("Pilha Sul")).toBeInTheDocument();
    });

    it("mostra rodovia e km quando presentes", () => {
      render(
        <PilhaListagem
          pilhas={[buildPilha({ rodovia: "BR-116", km: "KM 100" })]}
        />
      );
      expect(screen.getByText("BR-116 · KM 100")).toBeInTheDocument();
    });

    it("mostra volume e massa quando presentes", () => {
      render(
        <PilhaListagem
          pilhas={[buildPilha({ volume_m3: 1200, massa_t: 1800 })]}
        />
      );
      expect(screen.getByText(/1,200 m³|1200 m³/)).toBeInTheDocument();
      expect(screen.getByText(/1,800 t|1800 t/)).toBeInTheDocument();
    });

    it("renderiza StatusBadge com label correto para cada status", () => {
      const pilhas = [
        buildPilha({ id: "p-1", status: "disponivel" }),
        buildPilha({ id: "p-2", status: "atencao" }),
      ];
      render(<PilhaListagem pilhas={pilhas} />);
      expect(screen.getByText("Disponível")).toBeInTheDocument();
      expect(screen.getByText("Atenção")).toBeInTheDocument();
    });

    it("não mostra linha de rodovia/km quando ambos null", () => {
      render(
        <PilhaListagem
          pilhas={[buildPilha({ rodovia: null, km: null })]}
        />
      );
      expect(screen.queryByText(/BR-116/)).not.toBeInTheDocument();
    });

    it("mostra 'Baia da usina' quando usina_nome presente (T-97)", () => {
      render(
        <PilhaListagem
          pilhas={[buildPilha({ usina_id: "usina-1", usina_nome: "Usina Central" })]}
        />
      );
      expect(screen.getByText(/Baia da usina:/)).toBeInTheDocument();
      expect(screen.getByText("Usina Central")).toBeInTheDocument();
    });

    it("não mostra linha de usina quando pilha é avulsa", () => {
      render(<PilhaListagem pilhas={[buildPilha({ usina_id: null, usina_nome: null })]} />);
      expect(screen.queryByText(/Baia da usina:/)).not.toBeInTheDocument();
    });
  });

  describe("interação", () => {
    it("click no card chama onSelect(id)", () => {
      const onSelect = vi.fn();
      render(
        <PilhaListagem
          pilhas={[buildPilha({ id: "p-1" })]}
          onSelect={onSelect}
        />
      );
      fireEvent.click(screen.getByTestId("pilha-card-p-1"));
      expect(onSelect).toHaveBeenCalledWith("p-1");
    });

    it("mouseEnter no card chama onSelect(id)", () => {
      const onSelect = vi.fn();
      render(
        <PilhaListagem
          pilhas={[buildPilha({ id: "p-1" })]}
          onSelect={onSelect}
        />
      );
      fireEvent.mouseEnter(screen.getByTestId("pilha-card-p-1"));
      expect(onSelect).toHaveBeenCalledWith("p-1");
    });

    it("card selecionado recebe borda forest-ink (data-selected=true)", () => {
      render(
        <PilhaListagem
          pilhas={[
            buildPilha({ id: "p-1" }),
            buildPilha({ id: "p-2" }),
          ]}
          selectedId="p-1"
        />
      );
      const selected = screen.getByTestId("pilha-card-p-1");
      const unselected = screen.getByTestId("pilha-card-p-2");
      expect(selected.getAttribute("data-selected")).toBe("true");
      expect(unselected.getAttribute("data-selected")).toBeNull();
      expect(selected.getAttribute("aria-pressed")).toBe("true");
    });
  });
});
