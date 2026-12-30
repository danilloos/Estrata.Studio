import { describe, it, expect, vi, beforeEach } from "vitest";
import { USER_ROLES, PAPEIS_VER_RELATORIOS, papelVeRelatorios } from "@/lib/admin/schema";

/**
 * P-04 (decisão do dono, 2026-12-14): "Ver relatórios" (fichas de ensaio, indicadores e quadro de NC)
 * é de owner, admin, gestor, operador e leitor; fiscal da usina e apontador ficam de fora.
 * `podeVerRelatorios` espelha `pode_ver_relatorios` (migration 0176); `papelVeRelatorios` é a mesma
 * regra pelo papel, usada pelo menu e pela matriz.
 */

const rpcMock = vi.fn();
const fromMock = vi.fn();
const getUserMock = vi.fn();
vi.mock("@/lib/supabase-server", () => ({
  createServerClient: async () => ({ rpc: rpcMock, from: fromMock, auth: { getUser: getUserMock } }),
}));

let cookieValue: string | undefined;
vi.mock("next/headers", () => ({
  cookies: () => ({
    get: () => (cookieValue === undefined ? undefined : { value: cookieValue }),
    set: () => {},
    delete: () => {},
  }),
}));
const redirectMock = vi.fn((url: string) => {
  throw new Error(`REDIRECT ${url}`);
});
vi.mock("next/navigation", () => ({ redirect: (url: string) => redirectMock(url) }));
vi.mock("@/lib/logger", () => ({ logger: { warn: vi.fn(), error: vi.fn(), info: vi.fn() } }));

import { podeVerRelatorios, exigirVerRelatorios } from "../auth";

/** Banco ainda sem a migration 0176: a RPC não existe. */
const SEM_FUNCAO = { data: null, error: { code: "PGRST202", message: "Could not find the function public.pode_ver_relatorios" } };

/** `from(tabela)` de leitura encadeável que devolve `linha` no `maybeSingle()`. */
function leitura(linha: unknown) {
  const q: Record<string, unknown> = {};
  q.select = () => q;
  q.eq = () => q;
  q.maybeSingle = async () => ({ data: linha, error: null });
  return q;
}

/** Fallback pelo papel: obra → projeto, membership do usuário nesse projeto. */
function bancoAntigo(papel: string | null, admin = false) {
  rpcMock.mockImplementation(async (fn: string) => (fn === "is_tenant_admin" ? { data: admin, error: null } : SEM_FUNCAO));
  getUserMock.mockResolvedValue({ data: { user: { id: "u1" } } });
  fromMock.mockImplementation((tabela: string) =>
    tabela === "obra" ? leitura({ projeto_id: "p1" }) : leitura(papel === null ? null : { role: papel })
  );
}

describe("papelVeRelatorios (regra pelo papel)", () => {
  it.each([
    ["owner", true],
    ["admin", true],
    ["gestor", true],
    ["operador", true],
    ["leitor", true],
    ["fiscal_usina", false],
    ["apontador", false],
  ] as const)("%s → %s", (papel, esperado) => {
    expect(papelVeRelatorios(papel)).toBe(esperado);
  });

  it("papel desconhecido, nulo ou indefinido não vê", () => {
    expect(papelVeRelatorios("qualquer")).toBe(false);
    expect(papelVeRelatorios(null)).toBe(false);
    expect(papelVeRelatorios(undefined)).toBe(false);
  });

  it("PAPEIS_VER_RELATORIOS = todos os papéis menos fiscal_usina, apontador e laboratorio (0226: o laboratório vê só as fichas, por pode_ver_fichas)", () => {
    expect([...PAPEIS_VER_RELATORIOS].sort()).toEqual(
      USER_ROLES.filter((r) => r !== "fiscal_usina" && r !== "apontador" && r !== "laboratorio").sort()
    );
  });
});

describe("podeVerRelatorios", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    cookieValue = "obra-ativa";
  });

  it("consulta pode_ver_relatorios com a obra informada", async () => {
    rpcMock.mockResolvedValue({ data: true, error: null });
    expect(await podeVerRelatorios("obra-x")).toBe(true);
    expect(rpcMock).toHaveBeenCalledWith("pode_ver_relatorios", { p_obra: "obra-x" });
  });

  it("sem argumento usa a obra ativa do cookie", async () => {
    rpcMock.mockResolvedValue({ data: true, error: null });
    await podeVerRelatorios();
    expect(rpcMock).toHaveBeenCalledWith("pode_ver_relatorios", { p_obra: "obra-ativa" });
  });

  it("fiscal ou apontador (banco devolve false) não vê", async () => {
    rpcMock.mockResolvedValue({ data: false, error: null });
    expect(await podeVerRelatorios("obra-x")).toBe(false);
  });

  it("erro qualquer da RPC nega por padrão", async () => {
    rpcMock.mockResolvedValue({ data: null, error: { code: "57014", message: "boom" } });
    expect(await podeVerRelatorios("obra-x")).toBe(false);
  });

  it("sem obra ativa nem argumento nega sem consultar o banco", async () => {
    cookieValue = undefined;
    expect(await podeVerRelatorios()).toBe(false);
    expect(rpcMock).not.toHaveBeenCalled();
  });

  describe("banco sem a migration 0176 (app novo, banco antigo): mesma regra pelo papel", () => {
    it.each([
      ["leitor", true],
      ["operador", true],
      ["gestor", true],
      ["fiscal_usina", false],
      ["apontador", false],
    ] as const)("%s → %s", async (papel, esperado) => {
      bancoAntigo(papel);
      expect(await podeVerRelatorios("obra-x")).toBe(esperado);
    });

    it("admin do cliente vê mesmo sem papel no projeto", async () => {
      bancoAntigo(null, true);
      expect(await podeVerRelatorios("obra-x")).toBe(true);
    });

    it("sem papel e sem ser admin, nega", async () => {
      bancoAntigo(null, false);
      expect(await podeVerRelatorios("obra-x")).toBe(false);
    });
  });
});

describe("exigirVerRelatorios (páginas)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    cookieValue = "obra-ativa";
  });

  /** Obra ativa válida (`user_has_obra`) e a resposta de `pode_ver_relatorios`. */
  function rpcObraValida(ve: boolean) {
    rpcMock.mockImplementation(async (fn: string) => ({ data: fn === "user_has_obra" ? true : ve, error: null }));
  }

  // Q-04 (r2): mudança de propósito — o destino continua /home, agora com o aviso do porquê (antes: "/home" puro, sem explicação).
  it("quem não vê relatórios volta para /home com o aviso (mesmo destino do requireAdmin)", async () => {
    rpcObraValida(false);
    await expect(exigirVerRelatorios()).rejects.toThrow("REDIRECT /home?aviso=sem-relatorios");
    expect(rpcMock).toHaveBeenCalledWith("pode_ver_relatorios", { p_obra: "obra-ativa" });
  });

  it("quem vê segue sem redirecionar e recebe a obra ativa", async () => {
    rpcObraValida(true);
    await expect(exigirVerRelatorios()).resolves.toBe("obra-ativa");
    expect(redirectMock).not.toHaveBeenCalled();
  });

  it("sem obra ativa vai para /obras, como as outras telas da obra", async () => {
    cookieValue = undefined;
    await expect(exigirVerRelatorios()).rejects.toThrow("REDIRECT /obras");
    expect(rpcMock).not.toHaveBeenCalled();
  });
});
