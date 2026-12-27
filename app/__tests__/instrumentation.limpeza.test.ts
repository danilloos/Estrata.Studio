import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// A limpeza diária da proteção de acesso é disparada no arranque do servidor (Node), nunca no edge nem sem banco, e uma
// falha dela não pode impedir o arranque.
const m = vi.hoisted(() => ({
  deve: vi.fn(),
  iniciar: vi.fn(),
  devePrazo: vi.fn(),
  iniciarPrazo: vi.fn(),
}));

vi.mock("@sentry/nextjs", () => ({ captureRequestError: vi.fn() }));
vi.mock("../sentry.server.config", () => ({}));
vi.mock("../sentry.edge.config", () => ({}));
vi.mock("../lib/lgpd/purga_fotos", () => ({ deveRodarPurga: () => false, purgarFotosOriginaisNoArranque: vi.fn() }));
vi.mock("../lib/neon/limpeza-protecao", () => ({ deveRodarLimpeza: m.deve, iniciarLimpezaDiaria: m.iniciar }));
vi.mock("../lib/tarefa/nc/aviso_prazo", () => ({ deveRodarAvisoPrazo: m.devePrazo, iniciarAvisoPrazo: m.iniciarPrazo }));

import { register } from "../instrumentation";

describe("instrumentation — limpeza diária da proteção de acesso", () => {
  const runtimeAntes = process.env.NEXT_RUNTIME;
  beforeEach(() => {
    m.deve.mockReset();
    m.iniciar.mockReset();
    m.devePrazo.mockReset();
    m.iniciarPrazo.mockReset();
    process.env.NEXT_RUNTIME = "nodejs";
  });
  afterEach(() => {
    if (runtimeAntes === undefined) delete process.env.NEXT_RUNTIME;
    else process.env.NEXT_RUNTIME = runtimeAntes;
  });

  it("no servidor Node com banco configurado, inicia a limpeza", async () => {
    m.deve.mockReturnValue(true);
    await register();
    expect(m.iniciar).toHaveBeenCalledTimes(1);
  });

  it("sem banco (ou durante o build), não inicia", async () => {
    m.deve.mockReturnValue(false);
    await register();
    expect(m.iniciar).not.toHaveBeenCalled();
  });

  it("no edge, não inicia", async () => {
    process.env.NEXT_RUNTIME = "edge";
    m.deve.mockReturnValue(true);
    await register();
    expect(m.iniciar).not.toHaveBeenCalled();
  });

  it("falha ao iniciar não derruba o arranque", async () => {
    m.deve.mockReturnValue(true);
    m.iniciar.mockImplementation(() => {
      throw new Error("falhou");
    });
    await expect(register()).resolves.toBeUndefined();
  });

  it("inicia o aviso de prazo da NC mesmo se a limpeza falhou; falha dele também não derruba o arranque", async () => {
    m.deve.mockImplementation(() => {
      throw new Error("falhou");
    });
    m.devePrazo.mockReturnValue(true);
    await register();
    expect(m.iniciarPrazo).toHaveBeenCalledTimes(1);
    m.iniciarPrazo.mockImplementation(() => {
      throw new Error("falhou");
    });
    await expect(register()).resolves.toBeUndefined();
  });
});
