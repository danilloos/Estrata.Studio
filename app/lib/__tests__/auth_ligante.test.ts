import { describe, it, expect, vi, beforeEach } from "vitest";

/**
 * Conta de ligante (0249): `podeReceberLigante` e `podeGerirLigante` espelham `pode_receber_ligante(usina)` e
 * `pode_gerir_ligante(usina)`. Marcar "a caminho" é do gestor e do operador (quem escreve em alguma obra da usina),
 * não do fiscal da usina. Botão e action usam as mesmas funções (SEC-5 item 4); erro na RPC nega.
 */
const h = vi.hoisted(() => ({
  rpc: vi.fn(),
  obrasDaUsina: { data: [] as { obra_id: string }[] | null, error: null as unknown },
  escreve: {} as Record<string, boolean>,
}));
vi.mock("@/lib/supabase-server", () => ({
  createServerClient: async () => ({
    rpc: (nome: string, args: Record<string, string>) => (nome === "pode_escrever_obra" ? Promise.resolve({ data: h.escreve[args.p_obra] ?? false, error: null }) : h.rpc(nome, args)),
    from: (tabela: string) => ({ select: () => ({ eq: async () => (tabela === "usina_obra" ? h.obrasDaUsina : { data: [], error: null }) }) }),
  }),
}));
vi.mock("next/headers", () => ({ cookies: () => ({ get: () => undefined, set: () => {}, delete: () => {} }) }));
vi.mock("next/navigation", () => ({ redirect: vi.fn() }));

import { podeGerirLigante, podeMarcarLigante, podeReceberLigante, podeVerLigantes } from "../auth";

beforeEach(() => {
  vi.clearAllMocks();
  h.rpc.mockResolvedValue({ data: true, error: null });
  h.obrasDaUsina = { data: [], error: null };
  h.escreve = {};
});

describe("podeReceberLigante e podeGerirLigante", () => {
  it("chamam as funções do banco com a usina", async () => {
    expect(await podeReceberLigante("u-1")).toBe(true);
    expect(h.rpc).toHaveBeenCalledWith("pode_receber_ligante", { p_usina: "u-1" });
    expect(await podeGerirLigante("u-1")).toBe(true);
    expect(h.rpc).toHaveBeenCalledWith("pode_gerir_ligante", { p_usina: "u-1" });
  });

  it("negam quando o banco nega, em erro da RPC e sem usina (sem consultar)", async () => {
    h.rpc.mockResolvedValue({ data: false, error: null });
    expect(await podeReceberLigante("u-1")).toBe(false);
    expect(await podeGerirLigante("u-1")).toBe(false);
    h.rpc.mockResolvedValue({ data: true, error: { message: "boom" } });
    expect(await podeReceberLigante("u-1")).toBe(false);
    expect(await podeGerirLigante("u-1")).toBe(false);
    h.rpc.mockClear();
    expect(await podeReceberLigante("")).toBe(false);
    expect(await podeGerirLigante("")).toBe(false);
    expect(h.rpc).not.toHaveBeenCalled();
  });
});

describe("podeMarcarLigante", () => {
  it("o gestor da usina marca, sem olhar as obras", async () => {
    expect(await podeMarcarLigante("u-1")).toBe(true);
    expect(h.rpc).toHaveBeenCalledWith("pode_gerir_ligante", { p_usina: "u-1" });
  });

  it("o operador (escreve em alguma obra da usina) marca", async () => {
    h.rpc.mockResolvedValue({ data: false, error: null });
    h.obrasDaUsina = { data: [{ obra_id: "o1" }, { obra_id: "o2" }], error: null };
    h.escreve = { o2: true };
    expect(await podeMarcarLigante("u-1")).toBe(true);
  });

  it("o fiscal da usina não marca: pode receber, mas não escreve em obra", async () => {
    h.rpc.mockImplementation(async (nome: string) => ({ data: nome === "pode_receber_ligante", error: null }));
    h.obrasDaUsina = { data: [{ obra_id: "o1" }], error: null };
    expect(await podeReceberLigante("u-1")).toBe(true);
    expect(await podeMarcarLigante("u-1")).toBe(false);
  });

  it("nega sem obra ligada, em erro de leitura e sem usina", async () => {
    h.rpc.mockResolvedValue({ data: false, error: null });
    expect(await podeMarcarLigante("u-1")).toBe(false);
    h.obrasDaUsina = { data: null, error: { message: "boom" } };
    expect(await podeMarcarLigante("u-1")).toBe(false);
    expect(await podeMarcarLigante("")).toBe(false);
  });
});

describe("podeVerLigantes", () => {
  it("é a regra de quem vê lotes: relatórios da obra ou fiscal da usina (a leitura da conta no banco)", async () => {
    h.rpc.mockImplementation(async (nome: string) => ({ data: nome === "pode_fiscalizar_usina", error: null }));
    expect(await podeVerLigantes("o-1")).toBe(true);
    h.rpc.mockResolvedValue({ data: false, error: null });
    expect(await podeVerLigantes("o-1")).toBe(false);
  });
});
