import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

/**
 * Disparo da limpeza diária da proteção de acesso (migration 0192). A trava de verdade (no máximo uma vez a cada 23 h,
 * no total, com duas instâncias) está no banco; aqui se prova o que o aplicativo faz: dispara ao subir e a cada hora,
 * não repete no mesmo processo depois de limpar, registra só contagens e NUNCA derruba quem o disparou.
 */
const m = vi.hoisted(() => ({
  chamadas: [] as string[],
  resposta: null as unknown,
  erro: null as Error | null,
  info: vi.fn(),
  warn: vi.fn(),
}));

vi.mock("server-only", () => ({}));
vi.mock("@/lib/logger", () => ({ logger: { info: m.info, warn: m.warn, error: vi.fn() } }));
vi.mock("@/lib/supabase-admin", () => ({
  adminSql: () => async (strings: TemplateStringsArray) => {
    m.chamadas.push(strings.join("?"));
    if (m.erro) throw m.erro;
    return [{ r: m.resposta }];
  },
}));

import { deveRodarLimpeza, iniciarLimpezaDiaria, limparProtecaoDeAcesso, reiniciarLimpezaParaTeste } from "../limpeza-protecao";

const CONTAGENS = { limite_tentativa: 7, espera_login: 2, espera_login_conta: 1, espera_login_lugar: 0, espera_login_balde: 3 };
const HORA = 60 * 60 * 1000;

beforeEach(() => {
  m.chamadas.length = 0;
  m.resposta = null;
  m.erro = null;
  m.info.mockClear();
  m.warn.mockClear();
  reiniciarLimpezaParaTeste();
  vi.useFakeTimers();
});
afterEach(() => {
  reiniciarLimpezaParaTeste();
  vi.useRealTimers();
});

describe("deveRodarLimpeza", () => {
  it("roda com o endereço do banco configurado", () => {
    expect(deveRodarLimpeza({ DATABASE_URL_ADMIN: "postgres://x" })).toBe(true);
    expect(deveRodarLimpeza({ NEON_DATABASE_URL: "postgres://x" })).toBe(true);
  });
  it("não roda sem banco nem durante o `next build`", () => {
    expect(deveRodarLimpeza({})).toBe(false);
    expect(deveRodarLimpeza({ DATABASE_URL_ADMIN: "postgres://x", NEXT_PHASE: "phase-production-build" })).toBe(false);
  });
});

describe("limparProtecaoDeAcesso", () => {
  it("chama a função do banco e registra SÓ as contagens", async () => {
    m.resposta = CONTAGENS;
    expect(await limparProtecaoDeAcesso()).toEqual(CONTAGENS);
    expect(m.chamadas[0]).toContain("limpar_protecao_acesso");
    expect(m.info).toHaveBeenCalledTimes(1);
    expect(m.info.mock.calls[0][0]).toEqual(CONTAGENS);
  });

  it("não era a hora (banco devolve null): nada é registrado", async () => {
    m.resposta = null;
    expect(await limparProtecaoDeAcesso()).toBeNull();
    expect(m.info).not.toHaveBeenCalled();
  });

  it("falha do banco não lança: devolve null e avisa no log", async () => {
    m.erro = new Error("banco fora");
    await expect(limparProtecaoDeAcesso()).resolves.toBeNull();
    expect(m.warn).toHaveBeenCalledTimes(1);
  });

  it("depois de limpar, este processo não pergunta de novo ao banco por 23 h; passado o prazo, pergunta", async () => {
    m.resposta = CONTAGENS;
    await limparProtecaoDeAcesso();
    await limparProtecaoDeAcesso();
    await limparProtecaoDeAcesso();
    expect(m.chamadas).toHaveLength(1);
    vi.setSystemTime(Date.now() + 22 * HORA);
    await limparProtecaoDeAcesso();
    expect(m.chamadas).toHaveLength(1);
    vi.setSystemTime(Date.now() + 2 * HORA);
    await limparProtecaoDeAcesso();
    expect(m.chamadas).toHaveLength(2);
  });

  it("quando o banco diz que não era a hora (outra instância limpou), o processo pergunta de novo na hora seguinte", async () => {
    m.resposta = null;
    await limparProtecaoDeAcesso();
    await limparProtecaoDeAcesso();
    expect(m.chamadas).toHaveLength(2);
  });
});

describe("iniciarLimpezaDiaria", () => {
  it("dispara ao subir e depois a cada hora, com um único temporizador (chamar duas vezes não duplica)", async () => {
    m.resposta = null;
    iniciarLimpezaDiaria();
    iniciarLimpezaDiaria();
    await vi.advanceTimersByTimeAsync(0);
    expect(m.chamadas).toHaveLength(1);
    await vi.advanceTimersByTimeAsync(3 * HORA);
    expect(m.chamadas).toHaveLength(4);
  });

  it("falha da limpeza não derruba nada e o temporizador continua", async () => {
    m.erro = new Error("banco fora");
    expect(() => iniciarLimpezaDiaria()).not.toThrow();
    await vi.advanceTimersByTimeAsync(2 * HORA);
    expect(m.chamadas.length).toBeGreaterThanOrEqual(3);
    m.erro = null;
    m.resposta = CONTAGENS;
    await vi.advanceTimersByTimeAsync(HORA);
    expect(m.info).toHaveBeenCalledTimes(1);
  });

  it("o temporizador não segura o processo aberto (unref)", () => {
    const unref = vi.fn();
    const espiao = vi.spyOn(globalThis, "setInterval").mockReturnValue({ unref } as unknown as ReturnType<typeof setInterval>);
    iniciarLimpezaDiaria();
    expect(unref).toHaveBeenCalled();
    espiao.mockRestore();
  });
});
