import { describe, it, expect, vi, afterEach, beforeEach } from "vitest";

const initMock = vi.hoisted(() => vi.fn());
vi.mock("@sentry/nextjs", () => ({ init: initMock }));

import { initSentry } from "../sentry";
import { emDeployProducao } from "../deploy-env";

/**
 * T-214 D1: build de produção rodado localmente (`next start`) tem
 * NODE_ENV=production e o DSN do .env.local — mandava evento ao projeto Sentry
 * real. Só o deploy do Render (RENDER=true) inicializa.
 */
describe("emDeployProducao", () => {
  afterEach(() => vi.unstubAllEnvs());

  it("exige NODE_ENV=production E RENDER=true", () => {
    vi.stubEnv("NODE_ENV", "production");
    vi.stubEnv("RENDER", "true");
    expect(emDeployProducao()).toBe(true);
  });

  it("build de produção local (sem RENDER) → false", () => {
    vi.stubEnv("NODE_ENV", "production");
    vi.stubEnv("RENDER", "");
    expect(emDeployProducao()).toBe(false);
  });

  it("MONITORAMENTO_ATIVO=1 (ou true) em produção liga, sem depender do fornecedor de hospedagem", () => {
    vi.stubEnv("NODE_ENV", "production");
    vi.stubEnv("RENDER", "");
    for (const v of ["1", "true"]) {
      vi.stubEnv("MONITORAMENTO_ATIVO", v);
      expect(emDeployProducao()).toBe(true);
    }
    for (const v of ["0", "false", ""]) {
      vi.stubEnv("MONITORAMENTO_ATIVO", v);
      expect(emDeployProducao()).toBe(false);
    }
  });

  it("MONITORAMENTO_ATIVO fora de produção → false", () => {
    vi.stubEnv("NODE_ENV", "development");
    vi.stubEnv("MONITORAMENTO_ATIVO", "1");
    expect(emDeployProducao()).toBe(false);
  });

  it("Render fora de produção → false", () => {
    vi.stubEnv("NODE_ENV", "development");
    vi.stubEnv("RENDER", "true");
    expect(emDeployProducao()).toBe(false);
  });
});

describe("initSentry (server)", () => {
  // jsdom define `window`; no servidor ele não existe.
  beforeEach(() => vi.stubGlobal("window", undefined));
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
    vi.clearAllMocks();
  });

  it("com DSN mas fora do deploy de produção → não inicializa", () => {
    vi.stubEnv("NEXT_PUBLIC_SENTRY_DSN", "https://k@o.ingest.sentry.io/1");
    vi.stubEnv("NODE_ENV", "production");
    vi.stubEnv("RENDER", "");
    initSentry();
    expect(initMock).not.toHaveBeenCalled();
  });

  it("com DSN no deploy de produção → inicializa", () => {
    vi.stubEnv("NEXT_PUBLIC_SENTRY_DSN", "https://k@o.ingest.sentry.io/1");
    vi.stubEnv("NODE_ENV", "production");
    vi.stubEnv("RENDER", "true");
    initSentry();
    expect(initMock).toHaveBeenCalledTimes(1);
  });
});
