import { describe, it, expect, vi, beforeEach } from "vitest";

const ordem: string[] = [];
const signOutMock = vi.fn(async () => {
  ordem.push("signOut");
});
const redirectMock = vi.fn((d: string) => {
  ordem.push(`redirect:${d}`);
  throw new Error(`REDIRECT:${d}`);
});

vi.mock("next/navigation", () => ({ redirect: (d: string) => redirectMock(d) }));
vi.mock("../auth", () => ({
  clearActiveObraId: async () => {
    ordem.push("obra");
  },
}));
const rpcMock = vi.fn(async (nome: string, args: unknown) => {
  ordem.push(`rpc:${nome}:${JSON.stringify(args)}`);
  return { error: null };
});
const assuncaoIdMock = vi.fn(async (): Promise<string | null> => null);
const getUserMock = vi.fn(async () => ({ data: { user: { id: "u1" } } }));
const warnMock = vi.fn();
vi.mock("../logger", () => ({ logger: { warn: (...a: unknown[]) => warnMock(...a), error: vi.fn(), info: vi.fn() } }));
vi.mock("../platform/cliente_cookie", () => ({
  getAssuncaoId: () => assuncaoIdMock(),
  clearClienteAssumido: async () => {
    ordem.push("cliente");
  },
}));
vi.mock("../supabase-server", () => ({
  createServerClient: async () => ({ auth: { signOut: signOutMock, getUser: getUserMock }, rpc: rpcMock }),
}));

import { logoutAction, registrarDescarteAction } from "../logout";

describe("logoutAction (T-209b)", () => {
  beforeEach(() => {
    ordem.length = 0;
    vi.clearAllMocks();
    assuncaoIdMock.mockResolvedValue(null);
  });

  it("apaga obra ativa e cliente assumido DESTE navegador, encerra a sessão e vai ao login", async () => {
    await expect(logoutAction()).rejects.toThrow("REDIRECT:/login");
    expect(ordem).toEqual(["obra", "cliente", "signOut", "redirect:/login"]);
  });

  it("por inatividade, com a tela de origem: vai ao login com o motivo e o next saneado (volta à mesma tela)", async () => {
    await expect(logoutAction("/lotes/abc?aba=2")).rejects.toThrow(
      "REDIRECT:/login?motivo=inatividade&next=%2Flotes%2Fabc%3Faba%3D2"
    );
    expect(ordem).toContain("signOut");
  });

  it("next externo ou malformado vira /home, nunca sai do app", async () => {
    await expect(logoutAction("//evil.example")).rejects.toThrow("next=%2Fhome");
    await expect(logoutAction("https://evil.example")).rejects.toThrow("next=%2Fhome");
  });

  it("T-262: com assunção aberta grava o fim 'logout' ANTES de apagar o cookie e a sessão", async () => {
    assuncaoIdMock.mockResolvedValue("a1");
    await expect(logoutAction()).rejects.toThrow("REDIRECT:/login");
    expect(ordem).toEqual([
      'rpc:platform_assuncao_encerrar:{"p_id":"a1","p_tipo":"logout"}',
      "obra",
      "cliente",
      "signOut",
      "redirect:/login",
    ]);
  });
});

describe("registrarDescarteAction (T-262)", () => {
  it("loga só usuário, contagem e tipos (nenhum conteúdo)", async () => {
    await registrarDescarteAction({ total: 3, tipos: { lote_status_update: 2, saida_create: 1 } });
    expect(warnMock).toHaveBeenCalledWith(
      { userId: "u1", total: 3, tipos: { lote_status_update: 2, saida_create: 1 } },
      expect.stringContaining("descartados")
    );
  });
});
