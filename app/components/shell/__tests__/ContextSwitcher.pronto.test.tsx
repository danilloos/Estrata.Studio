import { describe, it, expect, vi } from "vitest";
import { render } from "@testing-library/react";
import { renderToString } from "react-dom/server";

vi.mock("next/navigation", () => ({ usePathname: () => "/home" }));
vi.mock("@/lib/obra/actions", () => ({ setActiveObraIdAction: vi.fn(async () => ({ ok: true as const })) }));

import { ContextSwitcher, type ConcessaoGrupo } from "../ContextSwitcher";

const CONC: ConcessaoGrupo[] = [
  { projetoId: "p-1", projetoNome: "Concessão A", ativa: true, obras: [{ id: "o-1", nome: "Obra 1", codigo: "O1", ativa: true }] },
];

describe("ContextSwitcher: o botão da troca de obra não engole o toque antes de carregar", () => {
  it("no HTML do servidor o botão avisa que ainda não está pronto", () => {
    const html = renderToString(<ContextSwitcher concessoes={CONC} logoUrl={null} tenantNome="Cliente" />);
    const b = new DOMParser().parseFromString(html, "text/html").querySelector("[data-context-switcher-button]")!;
    expect(b.getAttribute("aria-disabled"), "Esperava aria-disabled antes de carregar.").toBe("true");
    expect(b.getAttribute("data-pronto")).toBe("false");
  });

  it("depois de montar, o botão fica pronto", () => {
    const { container } = render(<ContextSwitcher concessoes={CONC} logoUrl={null} tenantNome="Cliente" />);
    const b = container.querySelector("[data-context-switcher-button]")!;
    expect(b.getAttribute("data-pronto")).toBe("true");
    expect(b.hasAttribute("aria-disabled")).toBe(false);
  });
});
