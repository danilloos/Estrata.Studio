import { describe, it, expect, vi, beforeEach } from "vitest";
import { render } from "@testing-library/react";

/**
 * 0227 (M3): o laboratório fica restrito às telas de ficha (e perfil) dentro de `(operacao)`, num lugar só (este layout).
 * Rota fora da lista volta para /fichas; o provedor `podeEscrever` é verdadeiro para ele só dentro de /fichas.
 */
const h = vi.hoisted(() => ({
  soLab: { valor: true },
  pathname: { valor: "/fichas" as string | null },
  redirect: vi.fn((url: string) => {
    throw new Error(`REDIRECT:${url}`);
  }),
}));

vi.mock("next/navigation", () => ({ redirect: h.redirect }));
vi.mock("next/headers", () => ({
  headers: async () => ({ get: (n: string) => (n === "x-pathname" ? h.pathname.valor : null) }),
}));
vi.mock("@/lib/auth", () => ({
  requireUser: async () => ({ id: "u1", email: "u@x.com" }),
  requireActiveObra: async () => "o1",
  ehSoLaboratorio: async () => h.soLab.valor,
  aquecerObraAtiva: async () => {},
}));
vi.mock("@/lib/admin/schema", () => ({ PAPEL_LABORATORIO: "laboratorio" }));
vi.mock("@/lib/shell/contexto", () => ({
  montarContextoShell: async () => ({ accentVars: {}, sidebar: null, topbar: null, precisaAceitar: false, escreve: false, clienteId: null }),
}));
vi.mock("@/lib/hooks/usePodeEscrever", () => ({
  PodeEscreverProvider: ({ podeEscrever, children }: { podeEscrever: boolean; children: React.ReactNode }) => (
    <div data-testid="provider" data-pode={String(podeEscrever)}>
      {children}
    </div>
  ),
}));
vi.mock("@/components/shell/Shell", () => ({ Shell: ({ children }: { children: React.ReactNode }) => <div>{children}</div> }));
vi.mock("@/components/ui/ConnectivityPortal", () => ({ ConnectivityPortal: () => null }));
// Cliente: o valor segue a rota atual (aqui, o caminho do teste; a regra real tem teste próprio em PodeEscreverLaboratorio.test).
vi.mock("@/components/shell/PodeEscreverLaboratorio", () => ({
  PodeEscreverLaboratorio: ({ children }: { children: React.ReactNode }) => (
    <div data-testid="provider" data-pode={String(h.pathname.valor !== null && h.pathname.valor.startsWith("/fichas"))}>
      {children}
    </div>
  ),
}));
vi.mock("@/components/shell/GuardaRotaLaboratorio", () => ({ GuardaRotaLaboratorio: () => <i data-testid="guarda-lab" /> }));

import OperacaoLayout from "../layout";

async function montar() {
  const el = await OperacaoLayout({ children: <span data-testid="filho" /> });
  return render(el);
}

beforeEach(() => {
  vi.clearAllMocks();
  h.soLab.valor = true;
  h.pathname.valor = "/fichas";
});

describe("layout (operacao) — laboratório", () => {
  it("dentro de /fichas: renderiza e pode escrever", async () => {
    h.pathname.valor = "/fichas/abc/grade";
    const { getByTestId } = await montar();
    expect(getByTestId("provider").getAttribute("data-pode")).toBe("true");
    expect(h.redirect).not.toHaveBeenCalled();
  });

  it("no perfil: renderiza, mas só lê (não escreve)", async () => {
    h.pathname.valor = "/perfil";
    const { getByTestId } = await montar();
    expect(getByTestId("provider").getAttribute("data-pode")).toBe("false");
    expect(h.redirect).not.toHaveBeenCalled();
  });

  it.each(["/home", "/mapas", "/lotes/abc", "/nc", "/sondagens"])("em %s: volta para /fichas", async (rota) => {
    h.pathname.valor = rota;
    await expect(montar()).rejects.toThrow("REDIRECT:/fichas");
  });

  it("sem o cabeçalho do caminho: não redireciona (evita laço) e não escreve", async () => {
    h.pathname.valor = null;
    const { getByTestId } = await montar();
    expect(getByTestId("provider").getAttribute("data-pode")).toBe("false");
    expect(h.redirect).not.toHaveBeenCalled();
  });

  // DECISÃO-374: o layout persiste na navegação suave; o guarda do cliente repete a regra a cada troca de rota.
  it("laboratório: monta o guarda de rota do cliente (navegação suave)", async () => {
    const { queryByTestId } = await montar();
    expect(queryByTestId("guarda-lab")).not.toBeNull();
  });

  it("outros papéis: sem guarda de rota", async () => {
    h.soLab.valor = false;
    const { queryByTestId } = await montar();
    expect(queryByTestId("guarda-lab")).toBeNull();
  });

  it("outros papéis: nada muda (não lê o caminho nem redireciona)", async () => {
    h.soLab.valor = false;
    h.pathname.valor = "/mapas";
    const { getByTestId } = await montar();
    expect(getByTestId("provider").getAttribute("data-pode")).toBe("false"); // ctx.escreve do contexto
    expect(h.redirect).not.toHaveBeenCalled();
  });
});
