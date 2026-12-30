import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen } from "@testing-library/react";

/**
 * T-281 J2: o layout `(concessao)` é o `(operacao)` com obra OPCIONAL. Sem cookie, ou com cookie
 * de obra que o usuário não alcança, o Shell abre sem obra e sem escrita; o aceite dos Termos
 * continua valendo.
 */
const h = vi.hoisted(() => ({ soLab: vi.fn(), cookie: vi.fn(), montar: vi.fn(), redirect: vi.fn(), portal: vi.fn() }));

vi.mock("next/navigation", () => ({
  redirect: (to: string) => {
    h.redirect(to);
    throw new Error(`REDIRECT:${to}`);
  },
}));
vi.mock("@/lib/auth", () => ({
  requireUser: async () => ({ id: "u1", email: "u@x.com" }),
  getActiveObraId: () => h.cookie(),
  ehSoLaboratorio: () => h.soLab(),
}));
vi.mock("@/lib/shell/contexto", () => ({ montarContextoShell: (...a: unknown[]) => h.montar(...a) }));
vi.mock("@/components/shell/Shell", () => ({ Shell: ({ children }: { children: React.ReactNode }) => <div>{children}</div> }));
vi.mock("@/components/ui/ConnectivityPortal", () => ({
  ConnectivityPortal: (p: { origem?: unknown }) => {
    h.portal(p.origem);
    return null;
  },
}));
vi.mock("@/lib/hooks/usePodeEscrever", async (orig) => {
  const real = await orig<typeof import("@/lib/hooks/usePodeEscrever")>();
  return {
    ...real,
    PodeEscreverProvider: ({ podeEscrever, children }: { podeEscrever: boolean; children: React.ReactNode }) => (
      <div data-testid="provider" data-escreve={String(podeEscrever)}>
        {children}
      </div>
    ),
  };
});

import ConcessaoLayout from "../layout";

const CTX = { precisaAceitar: false, escreve: true, obraAcessivel: true, sidebar: {}, topbar: {} };

beforeEach(() => {
  for (const f of Object.values(h)) f.mockReset();
  h.montar.mockResolvedValue(CTX);
  h.soLab.mockResolvedValue(false);
});

describe("layout (concessao)", () => {
  it("sem cookie de obra: renderiza, sem escrita e sem origem offline", async () => {
    h.cookie.mockResolvedValue(null);
    render(await ConcessaoLayout({ children: <p>filho</p> }));
    expect(h.montar).toHaveBeenCalledWith({ id: "u1", email: "u@x.com" }, null);
    expect(screen.getByText("filho")).toBeInTheDocument();
    expect(screen.getByTestId("provider").dataset.escreve).toBe("false");
    expect(h.portal).toHaveBeenCalledWith(undefined);
  });

  it("cookie de obra alcançável: passa a obra ao contexto e à fila offline", async () => {
    h.cookie.mockResolvedValue("o1");
    render(await ConcessaoLayout({ children: <p>filho</p> }));
    expect(h.montar).toHaveBeenCalledWith(expect.anything(), "o1");
    expect(screen.getByTestId("provider").dataset.escreve).toBe("true");
    expect(h.portal).toHaveBeenCalledWith({ obraId: "o1", userId: "u1" });
  });

  it("cookie de obra que o usuário não alcança mais conta como sem obra", async () => {
    h.cookie.mockResolvedValue("o-velha");
    h.montar.mockResolvedValue({ ...CTX, obraAcessivel: false });
    render(await ConcessaoLayout({ children: <p>filho</p> }));
    expect(screen.getByTestId("provider").dataset.escreve).toBe("false");
    expect(h.portal).toHaveBeenCalledWith(undefined);
  });

  it("quem é só laboratório vê a moldura do papel dele, sem obra, mesmo com cookie antigo de obra", async () => {
    h.soLab.mockResolvedValue(true);
    h.cookie.mockResolvedValue("o1");
    render(await ConcessaoLayout({ children: <p>filho</p> }));
    expect(h.montar).toHaveBeenCalledWith({ id: "u1", email: "u@x.com" }, null, "laboratorio");
    expect(screen.getByTestId("provider").dataset.escreve).toBe("false");
    expect(h.portal).toHaveBeenCalledWith(undefined);
  });

  it("sem aceite dos Termos vai a /aceite, como no (operacao)", async () => {
    h.cookie.mockResolvedValue(null);
    h.montar.mockResolvedValue({ ...CTX, precisaAceitar: true });
    await expect(ConcessaoLayout({ children: <p>x</p> })).rejects.toThrow("REDIRECT:/aceite");
  });
});
