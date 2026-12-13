/**
 * T-214 C-10 — chegar em /login significa sem sessão válida (logout ou sessão
 * expirada): o cache de páginas do service worker deve ser limpo.
 */
import { describe, it, expect, vi } from "vitest";
import { render } from "@testing-library/react";
import { LoginScene } from "../LoginScene";

vi.mock("next/navigation", () => ({
  useRouter: () => ({ refresh: vi.fn(), push: vi.fn(), replace: vi.fn() }),
}));
vi.mock("@/lib/neon/auth-actions", () => ({ entrarAction: vi.fn() }));
const limpar = vi.fn();
vi.mock("@/lib/offline/sw_limpar", () => ({ pedirLimpezaCachePaginas: () => limpar() }));

describe("LoginScene — limpeza do cache do SW", () => {
  it("pede a limpeza ao montar", () => {
    render(<LoginScene nextPath="/home" />);
    expect(limpar).toHaveBeenCalledTimes(1);
  });
});
