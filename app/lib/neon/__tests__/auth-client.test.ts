import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// O cliente do Better Auth roda no servidor e manda o cabeçalho Origin. Ele não
// olha o host do usuário: o valor é fixo por configuração. O Better Auth confere
// esse valor contra a lista de origens confiáveis dele (fora do repositório).

async function origemEnviada(): Promise<string> {
  vi.resetModules();
  const fetchMock = vi.fn().mockResolvedValue({ ok: false, status: 401, statusText: "x", json: async () => ({}) });
  vi.stubGlobal("fetch", fetchMock);
  const { getSessionUser } = await import("../auth-client");
  await getSessionUser("token");
  const [, init] = fetchMock.mock.calls[0];
  return (init.headers as Record<string, string>).Origin;
}

describe("auth-client — cabeçalho Origin enviado ao Better Auth", () => {
  beforeEach(() => {
    vi.stubEnv("NEON_AUTH_BASE_URL", "https://auth.exemplo.test/auth");
  });
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
  });

  it("sem NEON_AUTH_ORIGIN nem NEXT_PUBLIC_APP_URL (dev/teste) usa o padrão neutro local", async () => {
    vi.stubEnv("NEON_AUTH_ORIGIN", undefined);
    vi.stubEnv("NEXT_PUBLIC_APP_URL", undefined);

    expect(await origemEnviada()).toBe("http://localhost:3000");
  });

  it("em produção sem nenhuma das duas: não inventa origem e não lança (o middleware também usa)", async () => {
    vi.stubEnv("NODE_ENV", "production");
    vi.stubEnv("NEON_AUTH_ORIGIN", undefined);
    vi.stubEnv("NEXT_PUBLIC_APP_URL", "");

    expect(await origemEnviada()).toBeUndefined();
  });

  it("NEON_AUTH_ORIGIN manda, sem barra final", async () => {
    vi.stubEnv("NEON_AUTH_ORIGIN", "http://localhost:3000/");
    vi.stubEnv("NEXT_PUBLIC_APP_URL", "https://app.exemplo.com.br");

    expect(await origemEnviada()).toBe("http://localhost:3000");
  });

  it("Onda 4: o nome neutro AUTH_ORIGIN vale quando o antigo não existe; o antigo vence quando os dois existem", async () => {
    vi.stubEnv("NEON_AUTH_ORIGIN", undefined);
    vi.stubEnv("AUTH_ORIGIN", "https://proprio.exemplo.com.br/");
    expect(await origemEnviada()).toBe("https://proprio.exemplo.com.br");
    vi.stubEnv("NEON_AUTH_ORIGIN", "https://hospedado.exemplo.com.br");
    expect(await origemEnviada()).toBe("https://hospedado.exemplo.com.br");
  });

  it("Onda 4: o endereço do login vem do nome neutro quando o antigo não existe", async () => {
    vi.stubEnv("NEON_AUTH_BASE_URL", undefined);
    vi.stubEnv("AUTH_BASE_URL", "http://auth:3000/auth");
    vi.resetModules();
    const fetchMock = vi.fn().mockResolvedValue({ ok: false, status: 401, statusText: "x", json: async () => ({}) });
    vi.stubGlobal("fetch", fetchMock);
    const { getSessionUser } = await import("../auth-client");
    await getSessionUser("token");
    expect(fetchMock.mock.calls[0][0]).toBe("http://auth:3000/auth/get-session");
  });

  it("sem NEON_AUTH_ORIGIN segue NEXT_PUBLIC_APP_URL", async () => {
    vi.stubEnv("NEON_AUTH_ORIGIN", undefined);
    vi.stubEnv("NEXT_PUBLIC_APP_URL", "https://app.exemplo.com.br");

    expect(await origemEnviada()).toBe("https://app.exemplo.com.br");
  });
});
