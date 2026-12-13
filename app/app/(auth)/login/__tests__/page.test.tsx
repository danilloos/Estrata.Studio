import { describe, it, expect, vi, beforeEach } from "vitest";
import type { ReactElement } from "react";

/**
 * T-207: usuário logado nunca vê o login. Sem obra ativa (ou ?stage=picker) vai
 * para /obras (a escolha de obra saiu do login), levando `next` quando houver;
 * com obra ativa segue para `next` ou /home. Só o anônimo renderiza o form.
 */

const m = vi.hoisted(() => ({
  getUser: vi.fn(),
  getActiveObraId: vi.fn(),
  redirect: vi.fn(),
}));

vi.mock("next/navigation", () => ({ redirect: m.redirect }));
vi.mock("@/lib/supabase-server", () => ({
  createServerClient: async () => ({ auth: { getUser: m.getUser } }),
}));
vi.mock("@/lib/auth", () => ({ getActiveObraId: m.getActiveObraId }));
vi.mock("../LoginScene", () => ({ LoginScene: () => null }));

import LoginPage from "../page";

const LOGADO = { data: { user: { id: "u", email: "a@x.com" } } };

async function render(sp: Record<string, string> = {}) {
  const el = (await LoginPage({ searchParams: Promise.resolve(sp) })) as ReactElement<{
    nextPath: string;
  }>;
  return el.props;
}

beforeEach(() => {
  vi.clearAllMocks();
  m.getActiveObraId.mockResolvedValue(null);
  m.redirect.mockImplementation(() => {
    throw new Error("NEXT_REDIRECT");
  });
});

describe("(auth)/login/page", () => {
  it("anônimo: renderiza o login", async () => {
    m.getUser.mockResolvedValue({ data: { user: null } });

    expect((await render({ next: "/fichas" })).nextPath).toBe("/fichas");
    expect(m.redirect).not.toHaveBeenCalled();
  });

  it("logado sem obra ativa (inclui conta restaurada): redireciona para /obras", async () => {
    m.getUser.mockResolvedValue(LOGADO);

    await expect(render()).rejects.toThrow("NEXT_REDIRECT");
    expect(m.redirect).toHaveBeenCalledWith("/obras");
  });

  it("logado sem obra ativa com next: /obras?next= codificado", async () => {
    m.getUser.mockResolvedValue(LOGADO);

    await expect(render({ next: "/fichas" })).rejects.toThrow("NEXT_REDIRECT");
    expect(m.redirect).toHaveBeenCalledWith("/obras?next=%2Ffichas");
  });

  it("logado com obra ativa e ?stage=picker: /obras", async () => {
    m.getUser.mockResolvedValue(LOGADO);
    m.getActiveObraId.mockResolvedValue("o1");

    await expect(render({ stage: "picker" })).rejects.toThrow("NEXT_REDIRECT");
    expect(m.redirect).toHaveBeenCalledWith("/obras");
  });

  it("logado com obra ativa e sem stage: /home", async () => {
    m.getUser.mockResolvedValue(LOGADO);
    m.getActiveObraId.mockResolvedValue("o1");

    await expect(render()).rejects.toThrow("NEXT_REDIRECT");
    expect(m.redirect).toHaveBeenCalledWith("/home");
  });

  it("logado com obra ativa e next externo: /home", async () => {
    m.getUser.mockResolvedValue(LOGADO);
    m.getActiveObraId.mockResolvedValue("o1");

    await expect(render({ next: "https://evil.example" })).rejects.toThrow("NEXT_REDIRECT");
    expect(m.redirect).toHaveBeenCalledWith("/home");
  });

  it("logado com obra ativa e next: vai para next", async () => {
    m.getUser.mockResolvedValue(LOGADO);
    m.getActiveObraId.mockResolvedValue("o1");

    await expect(render({ next: "/fichas" })).rejects.toThrow("NEXT_REDIRECT");
    expect(m.redirect).toHaveBeenCalledWith("/fichas");
  });
});
