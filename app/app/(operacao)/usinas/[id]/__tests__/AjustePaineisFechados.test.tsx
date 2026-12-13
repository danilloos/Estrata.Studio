import { describe, it, expect, vi } from "vitest";
import { render } from "@testing-library/react";
import { AjusteLiganteFormPanel } from "../AjusteLiganteFormPanel";
import { AjusteRapFormPanel } from "../AjusteRapFormPanel";

vi.mock("../actions", () => ({
  criarAjusteLiganteAction: vi.fn(),
  criarAjusteRapAction: vi.fn(),
}));
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: vi.fn() }) }));

// T-250.3 passe visual: os dois painéis abriam sozinhos (defaultOpen) e o
// overlay cobria a seção "Lotes" da usina, deixando "Abrir lote" inerte.
describe("painéis de ajuste da usina", () => {
  it("ligante começa fechado", () => {
    const { container } = render(<AjusteLiganteFormPanel usinaId="u-1" ligantes={[]} />);
    expect(container.querySelector("[data-form-panel-body]")).toBeNull();
  });

  it("RAP começa fechado", () => {
    const { container } = render(<AjusteRapFormPanel usinaId="u-1" />);
    expect(container.querySelector("[data-form-panel-body]")).toBeNull();
  });
});
