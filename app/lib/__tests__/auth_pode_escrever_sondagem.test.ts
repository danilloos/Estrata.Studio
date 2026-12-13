import { describe, it, expect, vi, beforeEach } from "vitest";

/**
 * T-281 J2 (DECISÃO-128): a sondagem vale pela PRÓPRIA concessão, não pela obra ativa.
 * `podeEscreverConcessao` espelha `pode_escrever_projeto` (migration 0127); `podeEscreverSondagem`
 * lê a concessão do furo pela sessão do usuário (RLS) e delega.
 */
const rpcMock = vi.fn();
const linhaSondagem = vi.fn();
const lido = { tabela: "", coluna: "", id: "" };

vi.mock("@/lib/supabase-server", () => ({
  createServerClient: async () => ({
    rpc: rpcMock,
    from(tabela: string) {
      lido.tabela = tabela;
      const b = {
        select: (c: string) => {
          lido.coluna = c;
          return b;
        },
        eq: (_col: string, v: string) => {
          lido.id = v;
          return b;
        },
        maybeSingle: () => linhaSondagem(),
      };
      return b;
    },
  }),
}));
vi.mock("next/headers", () => ({
  // Cookie de obra ativa de OUTRA concessão: nenhuma das duas funções pode olhar para ele.
  cookies: () => ({ get: () => ({ value: "obra-de-outra-concessao" }), set: () => {}, delete: () => {} }),
}));
vi.mock("next/navigation", () => ({ redirect: vi.fn() }));

import { podeEscreverConcessao, podeEscreverSondagem } from "../auth";

describe("podeEscreverConcessao", () => {
  beforeEach(() => vi.clearAllMocks());

  it("consulta pode_escrever_projeto com a concessão informada", async () => {
    rpcMock.mockResolvedValue({ data: true, error: null });
    expect(await podeEscreverConcessao("proj-1")).toBe(true);
    expect(rpcMock).toHaveBeenCalledWith("pode_escrever_projeto", { p_projeto: "proj-1" });
  });

  it("leitor (banco devolve false) não escreve", async () => {
    rpcMock.mockResolvedValue({ data: false, error: null });
    expect(await podeEscreverConcessao("proj-1")).toBe(false);
  });

  it("erro da RPC nega por padrão", async () => {
    rpcMock.mockResolvedValue({ data: null, error: { message: "boom" } });
    expect(await podeEscreverConcessao("proj-1")).toBe(false);
  });

  it("sem concessão nem chama o banco", async () => {
    expect(await podeEscreverConcessao("")).toBe(false);
    expect(rpcMock).not.toHaveBeenCalled();
  });
});

describe("podeEscreverSondagem", () => {
  beforeEach(() => vi.clearAllMocks());

  it("julga pela concessão do furo, não pela obra ativa (cookie de outra concessão)", async () => {
    linhaSondagem.mockResolvedValue({ data: { projeto_id: "proj-do-furo" }, error: null });
    rpcMock.mockResolvedValue({ data: true, error: null });
    expect(await podeEscreverSondagem("s1")).toBe(true);
    expect(lido).toEqual({ tabela: "sondagem", coluna: "projeto_id", id: "s1" });
    expect(rpcMock).toHaveBeenCalledWith("pode_escrever_projeto", { p_projeto: "proj-do-furo" });
    expect(rpcMock).not.toHaveBeenCalledWith("pode_escrever_obra", expect.anything());
  });

  it("leitor da concessão do furo não escreve", async () => {
    linhaSondagem.mockResolvedValue({ data: { projeto_id: "proj-do-furo" }, error: null });
    rpcMock.mockResolvedValue({ data: false, error: null });
    expect(await podeEscreverSondagem("s1")).toBe(false);
  });

  it("furo que a RLS esconde (sem linha) nega sem consultar a RPC", async () => {
    linhaSondagem.mockResolvedValue({ data: null, error: null });
    expect(await podeEscreverSondagem("s1")).toBe(false);
    expect(rpcMock).not.toHaveBeenCalled();
  });

  it("erro na leitura do furo nega", async () => {
    linhaSondagem.mockResolvedValue({ data: null, error: { message: "boom" } });
    expect(await podeEscreverSondagem("s1")).toBe(false);
    expect(rpcMock).not.toHaveBeenCalled();
  });
});
