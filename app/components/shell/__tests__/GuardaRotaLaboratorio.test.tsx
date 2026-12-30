import { describe, it, expect, vi, beforeEach } from "vitest";
import { render } from "@testing-library/react";

/**
 * DECISÃO-374: o layout (operacao) persiste na navegação dentro do app, então a trava de rota do laboratório
 * (que roda no servidor, a cada carga completa) também precisa valer na navegação suave. Este guarda do cliente usa
 * a mesma regra (`rotaPermitidaAoLaboratorio`) e manda para /fichas.
 */
const h = vi.hoisted(() => ({ pathname: "/fichas", replace: vi.fn() }));
vi.mock("next/navigation", () => ({
  usePathname: () => h.pathname,
  useRouter: () => ({ replace: h.replace }),
}));

import { GuardaRotaLaboratorio } from "../GuardaRotaLaboratorio";

beforeEach(() => h.replace.mockReset());

describe("GuardaRotaLaboratorio", () => {
  it.each(["/fichas", "/fichas/abc/grade", "/fichas/nova", "/perfil", "/recebimento", "/recebimento/abc"])("em %s: não redireciona", (rota) => {
    h.pathname = rota;
    render(<GuardaRotaLaboratorio />);
    expect(h.replace).not.toHaveBeenCalled();
  });

  it.each(["/home", "/mapas", "/lotes/abc", "/admin", "/fichasx"])("em %s: troca para /fichas", (rota) => {
    h.pathname = rota;
    render(<GuardaRotaLaboratorio />);
    expect(h.replace).toHaveBeenCalledWith("/fichas");
  });

  it("não desenha nada", () => {
    h.pathname = "/fichas";
    const { container } = render(<GuardaRotaLaboratorio />);
    expect(container.innerHTML).toBe("");
  });
});
