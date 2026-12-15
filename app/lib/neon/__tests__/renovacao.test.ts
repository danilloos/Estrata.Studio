import { describe, it, expect, vi, beforeEach } from "vitest";

// Renovação do token de acesso: só uma RECUSA do serviço de login (401/403) derruba a sessão. Erro 5xx, tempo esgotado
// ou exceção são indisponibilidade temporária: nada de apagar cookie e nada de dar acesso sem token válido.
const renovarJwt = vi.fn();
vi.mock("../auth-client", () => ({ getJwt: vi.fn(), renovarJwt: (...a: unknown[]) => renovarJwt(...a) }));

import { jwtDaSessao, reiniciarMemoriaDoLogin } from "../session";

// Só o `exp` importa aqui (`segundosParaExpirar` lê sem verificar assinatura); quem verifica é `verificarJwt`.
async function tokenCom(segundos: number): Promise<string> {
  const b64 = (o: object) => Buffer.from(JSON.stringify(o)).toString("base64url");
  const exp = Math.floor(Date.now() / 1000) + segundos;
  return `${b64({ alg: "ES256", typ: "JWT" })}.${b64({ sub: "u1", exp })}.assinatura`;
}

describe("jwtDaSessao — falha ao renovar", () => {
  // A pausa depois de falha por indisponibilidade (renovacao.pausa.test.ts) é memória do processo: cada caso começa limpo.
  beforeEach(() => {
    renovarJwt.mockReset();
    reiniciarMemoriaDoLogin();
  });

  it("serviço de login recusa (sessão revogada): null, o chamador apaga os cookies", async () => {
    renovarJwt.mockResolvedValue({ estado: "recusado" });
    expect(await jwtDaSessao("sessao", await tokenCom(-30))).toBeNull();
  });

  it("serviço de login indisponível e token já vencido: indisponível, nunca sessão nem null", async () => {
    renovarJwt.mockResolvedValue({ estado: "indisponivel" });
    const r = await jwtDaSessao("sessao", await tokenCom(-30));
    expect(r).toEqual({ indisponivel: true });
  });

  it("serviço de login indisponível e sem token no cookie: indisponível", async () => {
    renovarJwt.mockResolvedValue({ estado: "indisponivel" });
    expect(await jwtDaSessao("sessao", undefined)).toEqual({ indisponivel: true });
  });

  it("serviço de login indisponível mas o token atual ainda vale (30 s): segue com ele, sem renovar", async () => {
    renovarJwt.mockResolvedValue({ estado: "indisponivel" });
    const atual = await tokenCom(30);
    expect(await jwtDaSessao("sessao", atual)).toEqual({ jwt: atual, renovado: false });
  });

  it("renovação com sucesso devolve o token novo", async () => {
    renovarJwt.mockResolvedValue({ estado: "ok", jwt: "novo" });
    expect(await jwtDaSessao("sessao", await tokenCom(-30))).toEqual({ jwt: "novo", renovado: true });
  });
});
