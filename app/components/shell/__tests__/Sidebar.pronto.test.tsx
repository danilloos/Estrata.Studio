import { describe, it, expect, vi } from "vitest";
import { render } from "@testing-library/react";
import { renderToString } from "react-dom/server";
import { Sidebar } from "../Sidebar";

vi.mock("next/navigation", () => ({ usePathname: () => "/home" }));

describe("Sidebar: o grupo do menu não aceita toque em silêncio antes de a parte interativa carregar", () => {
  it("no HTML do servidor o botão do grupo avisa que ainda não está pronto", () => {
    const html = renderToString(<Sidebar context={{ tarefasCount: 0, papel: "gestor" }} />);
    const doc = new DOMParser().parseFromString(html, "text/html");
    const botoes = doc.querySelectorAll("[data-nav-group-toggle]");
    expect(botoes.length).toBeGreaterThan(0);
    botoes.forEach((b) => {
      expect(b.getAttribute("aria-disabled"), "Esperava aria-disabled antes de carregar.").toBe("true");
      expect(b.getAttribute("data-pronto")).toBe("false");
    });
  });

  it("depois de montar, o botão fica pronto e o toque abre e fecha o grupo", () => {
    const { container } = render(<Sidebar context={{ tarefasCount: 0, papel: "gestor" }} />);
    const b = container.querySelector<HTMLElement>("[data-nav-group-toggle]")!;
    expect(b.getAttribute("data-pronto")).toBe("true");
    expect(b.hasAttribute("aria-disabled")).toBe(false);
  });
});
