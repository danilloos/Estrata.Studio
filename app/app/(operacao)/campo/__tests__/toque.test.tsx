import { describe, it, expect, vi } from "vitest";
import { render } from "@testing-library/react";
import { renderToString } from "react-dom/server";

// Toque no campo (DECISÃO-230 A): o assistente de aplicação e a consulta do ticket vêm do servidor com botões que só
// funcionam depois de a tela carregar. Antes disso eles avisam que não estão prontos (e o envio nativo não acontece).
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn(), refresh: vi.fn() }) }));
vi.mock("../../aplicacoes/actions", () => ({ createAplicacaoAction: vi.fn() }));
vi.mock("../actions", () => ({ consultarTicketAction: vi.fn() }));
vi.mock("@/lib/offline/submit", () => ({ isOffline: () => false, isNetworkError: () => false, enqueueOfflineOp: vi.fn() }));
vi.mock("@/lib/offline/queue", () => ({ buildAplicacaoOp: vi.fn() }));
vi.mock("maplibre-gl", () => ({ default: { Map: vi.fn() } }));

import { AplicacaoCampoWizard } from "../AplicacaoCampoWizard";
import { CampoConsulta } from "../CampoConsulta";

const doc = (html: string) => new DOMParser().parseFromString(html, "text/html");
const LOTES = [{ id: "550e8400-e29b-41d4-a716-446655440000", ticket: "L-2026-001", data_usinagem: "2026-07-15" }];
const USINAS = [{ id: "11111111-1111-1111-1111-111111111111", nome: "Usina Norte", cnpj: null }];

describe("Assistente de aplicação: antes de carregar, 'Avançar' e 'Usar GPS atual' avisam que não estão prontos", () => {
  it("HTML do servidor", () => {
    const d = doc(renderToString(<AplicacaoCampoWizard lotes={LOTES} usinas={USINAS} />));
    for (const id of ["wizard-avancar", "wizard-gps-button"]) {
      const b = d.querySelector(`[data-testid="${id}"]`)!;
      expect(b.getAttribute("aria-disabled"), `${id}: esperava aria-disabled`).toBe("true");
    }
  });

  it("depois de montar, ficam prontos", () => {
    const { getByTestId } = render(<AplicacaoCampoWizard lotes={LOTES} usinas={USINAS} />);
    expect(getByTestId("wizard-avancar").hasAttribute("aria-disabled")).toBe(false);
    expect(getByTestId("wizard-gps-button").hasAttribute("aria-disabled")).toBe(false);
  });
});

describe("Consulta do ticket: o envio nativo antes de carregar recarregaria a página e apagaria o número digitado", () => {
  it("'Consultar' nasce desligado no HTML do servidor", () => {
    const b = doc(renderToString(<CampoConsulta podeVerLote podeRegistrar />)).querySelector('[data-testid="campo-btn-consultar"]')!;
    expect(b.hasAttribute("disabled")).toBe(true);
  });

  it("depois de montar, 'Consultar' liga", () => {
    const { getByTestId } = render(<CampoConsulta podeVerLote podeRegistrar />);
    expect((getByTestId("campo-btn-consultar") as HTMLButtonElement).disabled).toBe(false);
  });
});
