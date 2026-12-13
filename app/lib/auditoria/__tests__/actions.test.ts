import { describe, it, expect, vi, beforeEach } from "vitest";

const rpcMock = vi.fn();
const supabaseMock = { rpc: (...args: unknown[]) => rpcMock(...args) };

vi.mock("@/lib/supabase-server", () => ({
  createServerClient: async () => supabaseMock,
}));

vi.mock("@/lib/auth", () => ({ requireUser: () => Promise.resolve({ id: "u1" }) }));

const revalidatePathMock = vi.fn();
vi.mock("next/cache", () => ({
  revalidatePath: (path: string) => revalidatePathMock(path),
}));

import { restaurarVersaoAction } from "../actions";

beforeEach(() => {
  vi.clearAllMocks();
});

describe("restaurarVersaoAction", () => {
  it("rejeita entidade_tipo fora do allowlist sem chamar a RPC", async () => {
    const result = await restaurarVersaoAction(
      // @ts-expect-error — testando entrada fora da allowlist
      "app_user",
      "id-1",
      "aud-1",
      "/fresagem/id-1"
    );
    expect(result.ok).toBe(false);
    expect(rpcMock).not.toHaveBeenCalled();
  });

  it("chama a RPC com os parâmetros corretos e revalida a rota", async () => {
    rpcMock.mockResolvedValue({ error: null });
    const result = await restaurarVersaoAction(
      "fresagem_registro",
      "f-1",
      "aud-1",
      "/fresagem/f-1",
      { lat: -23.5, lng: -46.6 }
    );
    expect(result).toEqual({ ok: true });
    expect(rpcMock).toHaveBeenCalledWith("restaurar_versao", {
      p_entidade_tipo: "fresagem_registro",
      p_entidade_id: "f-1",
      p_auditoria_id: "aud-1",
      p_capturado_lat: -23.5,
      p_capturado_lng: -46.6,
    });
    expect(revalidatePathMock).toHaveBeenCalledWith("/fresagem/f-1");
  });

  it("traduz erro de acesso negado", async () => {
    rpcMock.mockResolvedValue({ error: { message: "Acesso negado ao restauro." } });
    const result = await restaurarVersaoAction("fresagem_registro", "f-1", "aud-1", "/fresagem/f-1");
    expect(result.ok).toBe(false);
    expect(result.error).toContain("Sem permissão");
  });

  it("traduz erro de janela expirada", async () => {
    rpcMock.mockResolvedValue({ error: { message: "Versão fora da janela de restauro (últimas 2 versões)." } });
    const result = await restaurarVersaoAction("fresagem_registro", "f-1", "aud-1", "/fresagem/f-1");
    expect(result.ok).toBe(false);
    expect(result.error).toContain("não está mais disponível");
  });

  it("mensagem genérica em erro desconhecido", async () => {
    rpcMock.mockResolvedValue({ error: { message: "conexão perdida" } });
    const result = await restaurarVersaoAction("fresagem_registro", "f-1", "aud-1", "/fresagem/f-1");
    expect(result.ok).toBe(false);
    expect(result.error).toContain("Falha ao restaurar");
  });
});
