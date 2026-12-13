import { describe, it, expect, vi, beforeEach } from "vitest";
import { getPlatformContexto, listAssuncoes, listClientesAtivos, listClientesComMarca, tocarAssuncaoAtual } from "../queries";

const rpcMock = vi.fn();
const fromMock = vi.fn();
vi.mock("@/lib/supabase-server", () => ({
  createServerClient: () => Promise.resolve({ rpc: rpcMock, from: fromMock }),
}));
const assuncaoIdMock = vi.fn();
vi.mock("../cliente_cookie", () => ({ getAssuncaoId: () => assuncaoIdMock() }));

const adminFromMock = vi.fn();
const createAdminMock = vi.fn(() => ({ from: adminFromMock }));
vi.mock("@/lib/supabase-admin", () => ({ createAdminClient: () => createAdminMock() }));

const LINHA = {
  is_platform_admin: true,
  usuario_nome: "Ana",
  origem_id: "o1",
  origem_nome: "VDC",
  ativo_id: "c1",
  ativo_nome: "Concessionária Exemplo",
  assumindo: true,
  ultimo_id: "c1",
};

describe("getPlatformContexto", () => {
  beforeEach(() => vi.clearAllMocks());

  it("mapeia a linha da RPC", async () => {
    rpcMock.mockResolvedValue({ data: [LINHA], error: null });
    expect(await getPlatformContexto()).toEqual({
      isPlatformAdmin: true,
      usuarioNome: "Ana",
      origem: { id: "o1", nome: "VDC" },
      ativo: { id: "c1", nome: "Concessionária Exemplo" },
      assumindo: true,
      ultimoId: "c1",
    });
    expect(rpcMock).toHaveBeenCalledWith("platform_contexto");
  });

  it("devolve null sem linha ou com erro", async () => {
    rpcMock.mockResolvedValue({ data: [], error: null });
    expect(await getPlatformContexto()).toBeNull();
    rpcMock.mockResolvedValue({ data: null, error: { message: "x" } });
    expect(await getPlatformContexto()).toBeNull();
  });
});

describe("listClientesAtivos", () => {
  beforeEach(() => vi.clearAllMocks());

  it("devolve [] e nem cria o admin client para quem não é Master", async () => {
    rpcMock.mockResolvedValue({ data: false, error: null });
    expect(await listClientesAtivos()).toEqual([]);
    expect(createAdminMock).not.toHaveBeenCalled();
  });

  it("Master recebe os clientes ativos mapeados", async () => {
    rpcMock.mockResolvedValue({ data: true, error: null });
    adminFromMock.mockReturnValue({
      select: () => ({
        eq: () => ({
          order: () => Promise.resolve({ data: [{ id: "a", nome: "A" }, { id: "b", nome: "B" }] }),
        }),
      }),
    });
    expect(await listClientesAtivos()).toEqual([
      { id: "a", nome: "A" },
      { id: "b", nome: "B" },
    ]);
    expect(adminFromMock).toHaveBeenCalledWith("tenant");
  });
});

describe("listClientesComMarca (T-216)", () => {
  beforeEach(() => vi.clearAllMocks());

  const tabelas = (projetos: { data: unknown; error?: unknown }) =>
    adminFromMock.mockImplementation((t: string) =>
      t === "tenant"
        ? { select: () => ({ eq: () => ({ order: () => Promise.resolve({ data: [
            { id: "a", nome: "A", logo_url: "https://x/a.png" },
            { id: "b", nome: "B", logo_url: null },
          ] }) }) }) }
        : { select: () => ({ is: () => ({ order: () => Promise.resolve(projetos) }) }) },
    );

  it("devolve [] e nem cria o admin client para quem não é Master", async () => {
    rpcMock.mockResolvedValue({ data: false, error: null });
    expect(await listClientesComMarca()).toEqual([]);
    expect(createAdminMock).not.toHaveBeenCalled();
  });

  it("erro na checagem de Master também devolve [] sem ler nada", async () => {
    rpcMock.mockResolvedValue({ data: null, error: { message: "x" } });
    expect(await listClientesComMarca()).toEqual([]);
    expect(createAdminMock).not.toHaveBeenCalled();
  });

  it("Master recebe logo do cliente e as concessões de cada cliente", async () => {
    rpcMock.mockResolvedValue({ data: true, error: null });
    tabelas({ data: [
      { id: "p1", nome: "Rota", logo_url: "https://x/p1.png", tenant_id: "a" },
      { id: "p2", nome: "Outra", logo_url: null, tenant_id: "a" },
      { id: "p9", nome: "De cliente inativo", logo_url: null, tenant_id: "z" },
    ] });
    expect(await listClientesComMarca()).toEqual([
      { id: "a", nome: "A", logoUrl: "https://x/a.png", concessoes: [
        { id: "p1", nome: "Rota", logoUrl: "https://x/p1.png" },
        { id: "p2", nome: "Outra", logoUrl: null },
      ] },
      { id: "b", nome: "B", logoUrl: null, concessoes: [] },
    ]);
  });

  it("falha ao ler concessões mantém os clientes, sem concessões", async () => {
    rpcMock.mockResolvedValue({ data: true, error: null });
    tabelas({ data: null, error: { message: "x" } });
    const r = await listClientesComMarca();
    expect(r.map((c) => c.concessoes)).toEqual([[], []]);
  });
});

describe("listAssuncoes (T-262)", () => {
  beforeEach(() => vi.clearAllMocks());

  function consulta(resultado: unknown) {
    const eq = vi.fn(() => Promise.resolve(resultado));
    const q: Record<string, unknown> = { then: (r: (v: unknown) => unknown) => Promise.resolve(resultado).then(r), eq };
    const limit = vi.fn(() => q);
    const order = vi.fn(() => ({ limit }));
    const select = vi.fn(() => ({ order }));
    fromMock.mockReturnValue({ select });
    return { eq };
  }
  const L = {
    id: "a1", master_nome: "Ana", tenant_id: "t1", motivo_tipo: "outro", motivo_texto: "x",
    inicio: "2026-12-02T10:00:00Z", ultimo_acesso: "2026-12-02T10:05:00Z", fim: null, fim_tipo: null,
  };

  it("mapeia linhas e, para Master, traz o nome do cliente pelo admin client", async () => {
    consulta({ data: [L], error: null });
    rpcMock.mockResolvedValue({ data: true });
    adminFromMock.mockReturnValue({ select: () => ({ in: () => Promise.resolve({ data: [{ id: "t1", nome: "Concessionária Exemplo" }] }) }) });
    const r = await listAssuncoes();
    expect(fromMock).toHaveBeenCalledWith("platform_assuncao");
    expect(r).toEqual([
      { id: "a1", masterNome: "Ana", tenantId: "t1", tenantNome: "Concessionária Exemplo", motivoTipo: "outro", motivoTexto: "x",
        inicio: L.inicio, ultimoAcesso: L.ultimo_acesso, fim: null, fimTipo: null },
    ]);
  });

  it("quem não é Master não usa o admin client (nome do cliente fica nulo)", async () => {
    consulta({ data: [L], error: null });
    rpcMock.mockResolvedValue({ data: false });
    const r = await listAssuncoes();
    expect(createAdminMock).not.toHaveBeenCalled();
    expect(r[0].tenantNome).toBeNull();
  });

  it("erro de leitura devolve []", async () => {
    consulta({ data: null, error: { message: "x" } });
    expect(await listAssuncoes()).toEqual([]);
  });
});

describe("tocarAssuncaoAtual (T-262)", () => {
  beforeEach(() => vi.clearAllMocks());
  it("sem cookie não chama o banco", async () => {
    assuncaoIdMock.mockResolvedValue(null);
    await tocarAssuncaoAtual();
    expect(rpcMock).not.toHaveBeenCalled();
  });
  it("com cookie chama a RPC e nunca lança", async () => {
    assuncaoIdMock.mockResolvedValue("a1");
    rpcMock.mockRejectedValue(new Error("boom"));
    await expect(tocarAssuncaoAtual()).resolves.toBeUndefined();
    expect(rpcMock).toHaveBeenCalledWith("platform_assuncao_tocar", { p_id: "a1" });
  });
});
