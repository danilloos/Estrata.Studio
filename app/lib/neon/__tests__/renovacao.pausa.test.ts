import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// Nos últimos 60 s do token com o serviço de login fora, cada página demorava ~25 s: várias tentativas de renovação
// por pedido (5 s cada). Agora: uma tentativa; depois de uma falha por indisponibilidade, nenhuma outra por alguns
// segundos (memória do processo). Recusa (401/403) e sucesso não pausam nada.
const renovarJwt = vi.fn();
vi.mock("../auth-client", () => ({ getJwt: vi.fn(), renovarJwt: (...a: unknown[]) => renovarJwt(...a) }));

import { jwtDaSessao, reiniciarMemoriaDoLogin } from "../session";

function tokenCom(segundos: number): string {
  const b64 = (o: object) => Buffer.from(JSON.stringify(o)).toString("base64url");
  const exp = Math.floor(Date.now() / 1000) + segundos;
  return `${b64({ alg: "ES256", typ: "JWT" })}.${b64({ sub: "u1", exp })}.assinatura`;
}

describe("jwtDaSessao — pausa depois de falha por indisponibilidade", () => {
  beforeEach(() => {
    renovarJwt.mockReset();
    reiniciarMemoriaDoLogin();
    vi.useFakeTimers({ toFake: ["Date"] });
  });
  afterEach(() => vi.useRealTimers());

  it("token ainda vale (30 s) e o login está fora: várias chamadas no mesmo pedido fazem UMA tentativa só", async () => {
    renovarJwt.mockResolvedValue({ estado: "indisponivel" });
    const atual = tokenCom(30);

    for (let i = 0; i < 5; i++) {
      expect(await jwtDaSessao("sessao", atual)).toEqual({ jwt: atual, renovado: false });
    }

    expect(renovarJwt).toHaveBeenCalledTimes(1);
  });

  it("token vencido e o login fora: continua indisponível durante a pausa, sem nova tentativa", async () => {
    renovarJwt.mockResolvedValue({ estado: "indisponivel" });
    const vencido = tokenCom(-30);

    expect(await jwtDaSessao("sessao", vencido)).toEqual({ indisponivel: true });
    expect(await jwtDaSessao("sessao", vencido)).toEqual({ indisponivel: true });

    expect(renovarJwt).toHaveBeenCalledTimes(1);
  });

  it("passada a pausa (10 s), tenta de novo; voltando o serviço, renova", async () => {
    renovarJwt.mockResolvedValueOnce({ estado: "indisponivel" }).mockResolvedValueOnce({ estado: "ok", jwt: "novo" });
    const vencido = tokenCom(-30);

    expect(await jwtDaSessao("sessao", vencido)).toEqual({ indisponivel: true });
    vi.setSystemTime(Date.now() + 9_000);
    expect(await jwtDaSessao("sessao", vencido)).toEqual({ indisponivel: true });
    expect(renovarJwt).toHaveBeenCalledTimes(1);

    vi.setSystemTime(Date.now() + 2_000);
    expect(await jwtDaSessao("sessao", vencido)).toEqual({ jwt: "novo", renovado: true });
    expect(renovarJwt).toHaveBeenCalledTimes(2);
  });

  it("recusa de verdade (sessão revogada) NÃO pausa: a próxima chamada pergunta de novo", async () => {
    renovarJwt.mockResolvedValue({ estado: "recusado" });
    const vencido = tokenCom(-30);

    expect(await jwtDaSessao("sessao", vencido)).toBeNull();
    expect(await jwtDaSessao("sessao", vencido)).toBeNull();

    expect(renovarJwt).toHaveBeenCalledTimes(2);
  });

  it("token com folga (mais de 60 s) nunca chama o serviço de login, pausa ou não", async () => {
    const folgado = tokenCom(120);
    expect(await jwtDaSessao("sessao", folgado)).toEqual({ jwt: folgado, renovado: false });
    expect(renovarJwt).not.toHaveBeenCalled();
  });

  it("sem sessão: null, sem chamar o serviço de login", async () => {
    expect(await jwtDaSessao(null, tokenCom(5))).toBeNull();
    expect(renovarJwt).not.toHaveBeenCalled();
  });
});
