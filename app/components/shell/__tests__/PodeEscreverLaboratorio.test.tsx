import { describe, it, expect, vi } from "vitest";
import { render, screen } from "@testing-library/react";

/**
 * O layout persiste na navegação suave, então o `podeEscrever` do laboratório (escreve só em /fichas) tem de seguir a
 * rota atual no cliente, pela mesma regra (`rotaDeFichas`).
 */
const h = vi.hoisted(() => ({ pathname: "/fichas" }));
vi.mock("next/navigation", () => ({ usePathname: () => h.pathname }));

import { PodeEscreverLaboratorio } from "../PodeEscreverLaboratorio";
import { usePodeEscrever } from "@/lib/hooks/usePodeEscrever";

function Sonda() {
  return <span data-testid="sonda">{String(usePodeEscrever())}</span>;
}
const pode = () => {
  render(
    <PodeEscreverLaboratorio>
      <Sonda />
    </PodeEscreverLaboratorio>
  );
  return screen.getByTestId("sonda").textContent;
};

describe("PodeEscreverLaboratorio", () => {
  it.each(["/fichas", "/fichas/x", "/fichas/x/grade", "/fichas/nova"])("em %s: escreve", (rota) => {
    h.pathname = rota;
    expect(pode()).toBe("true");
  });

  it.each(["/perfil", "/home", "/fichasx"])("em %s: só lê", (rota) => {
    h.pathname = rota;
    expect(pode()).toBe("false");
  });

  it("a troca de rota muda o valor sem recarregar", () => {
    h.pathname = "/perfil";
    const { rerender } = render(
      <PodeEscreverLaboratorio>
        <Sonda />
      </PodeEscreverLaboratorio>
    );
    expect(screen.getByTestId("sonda").textContent).toBe("false");
    h.pathname = "/fichas/abc";
    rerender(
      <PodeEscreverLaboratorio>
        <Sonda />
      </PodeEscreverLaboratorio>
    );
    expect(screen.getByTestId("sonda").textContent).toBe("true");
  });
});
