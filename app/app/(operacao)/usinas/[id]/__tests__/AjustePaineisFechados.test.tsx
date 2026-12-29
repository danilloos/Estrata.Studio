import { describe, it, expect, vi } from "vitest";
import { render } from "@testing-library/react";
import { AjusteRapFormPanel } from "../AjusteRapFormPanel";

vi.mock("../actions", () => ({
  criarAjusteRapAction: vi.fn(),
}));
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: vi.fn() }) }));

// T-250.3 passe visual: os dois painéis abriam sozinhos (defaultOpen) e o
// overlay cobria a seção "Lotes" da usina, deixando "Abrir lote" inerte.
describe("painéis de ajuste da usina", () => {
  it("RAP começa fechado", () => {
    const { container } = render(<AjusteRapFormPanel usinaId="u-1" />);
    expect(container.querySelector("[data-form-panel-body]")).toBeNull();
  });
});
