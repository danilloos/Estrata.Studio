import { describe, it, expect, vi, afterEach, beforeEach } from "vitest";

/**
 * Etapa 8 (Sentry 11): o padrão novo da 11 (`dataCollection` omitido) coleta cookies,
 * corpos HTTP e usuário/IP. Este teste lê as opções que cada runtime realmente passa a
 * `Sentry.init` e trava a coleta mínima — uma atualização futura que perca estas opções
 * derruba a suíte. Dado pessoal (LGPD): sem cookie, corpo, cabeçalho, e-mail, IP.
 */
const initMock = vi.hoisted(() => vi.fn());
vi.mock("@sentry/nextjs", () => ({ init: initMock, captureRouterTransitionStart: vi.fn() }));

const COLETA_MINIMA = {
  userInfo: false,
  cookies: false,
  httpHeaders: { request: false, response: false },
  httpBodies: [],
  urlQueryParams: false,
  graphQL: { document: false, variables: false },
  genAI: { inputs: false, outputs: false },
  mcp: { inputs: false, outputs: false },
  databaseQueryData: false,
  queues: false,
  stackFrameVariables: false,
  frameContextLines: 5,
};

const DSN = "https://k@o1.ingest.sentry.io/1";

// Os 3 pontos de entrada reais: Node, Edge e browser.
const RUNTIMES = [
  { nome: "servidor (Node)", arquivo: "../../sentry.server.config", browser: false },
  { nome: "edge (middleware)", arquivo: "../../sentry.edge.config", browser: false },
  { nome: "browser", arquivo: "../../instrumentation-client", browser: true },
] as const;

describe.each(RUNTIMES)("Sentry.init — $nome", ({ arquivo, browser }) => {
  beforeEach(() => {
    vi.resetModules();
    initMock.mockClear();
    if (browser) {
      (window as unknown as { __SENTRY_DSN__?: string }).__SENTRY_DSN__ = DSN;
    } else {
      vi.stubGlobal("window", undefined);
      vi.stubEnv("NEXT_PUBLIC_SENTRY_DSN", DSN);
      vi.stubEnv("NODE_ENV", "production");
      vi.stubEnv("MONITORAMENTO_ATIVO", "1");
    }
  });
  afterEach(() => {
    delete (window as unknown as { __SENTRY_DSN__?: string } | undefined)?.__SENTRY_DSN__;
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
  });

  async function opcoes() {
    await import(/* @vite-ignore */ arquivo);
    expect(initMock).toHaveBeenCalledTimes(1);
    return initMock.mock.calls[0][0] as Record<string, unknown>;
  }

  it("passa dataCollection explícito com tudo desligado", async () => {
    expect((await opcoes()).dataCollection).toEqual(COLETA_MINIMA);
  });

  it("não liga nada que a 10 não ligava: sem tracing, replay, logs, perfil ou sendDefaultPii", async () => {
    const o = await opcoes();
    expect(o.tracesSampleRate).toBe(0);
    for (const k of ["sendDefaultPii", "enableLogs", "replaysSessionSampleRate", "replaysOnErrorSampleRate", "profilesSampleRate", "profileSessionSampleRate", "integrations"]) {
      expect(o[k], k).toBeUndefined();
    }
  });

  it("beforeSend é a segunda barreira: tira cookie, corpo, e-mail e IP do evento", async () => {
    const o = await opcoes();
    const out = (o.beforeSend as (e: unknown) => { request: Record<string, unknown>; user: Record<string, unknown> })({
      request: { url: "https://x/a?token=1", cookies: { a: "b" }, data: { senha: "x" }, headers: { cookie: "a=b" } },
      user: { email: "a@b.c", ip_address: "1.2.3.4" },
    });
    expect(JSON.stringify(out)).not.toMatch(/a=b|"senha"|a@b\.c|1\.2\.3\.4|token=1/);
  });
});
