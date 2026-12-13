import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { estourouLimite, respostaRateLimit, _tamanhoBaldesParaTeste } from "@/lib/rate-limit";

describe("estourouLimite", () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("permite até o limite dentro da janela", () => {
    const chave = `teste:${Math.random()}`;
    expect(estourouLimite(chave, 3, 60_000)).toBe(false);
    expect(estourouLimite(chave, 3, 60_000)).toBe(false);
    expect(estourouLimite(chave, 3, 60_000)).toBe(false);
  });

  it("bloqueia a partir da requisição que excede o limite", () => {
    const chave = `teste:${Math.random()}`;
    estourouLimite(chave, 2, 60_000);
    estourouLimite(chave, 2, 60_000);
    expect(estourouLimite(chave, 2, 60_000)).toBe(true);
  });

  it("chaves diferentes têm baldes independentes — usuário A não bloqueia usuário B", () => {
    const a = `teste:a:${Math.random()}`;
    const b = `teste:b:${Math.random()}`;
    estourouLimite(a, 1, 60_000);
    expect(estourouLimite(a, 1, 60_000)).toBe(true);
    expect(estourouLimite(b, 1, 60_000)).toBe(false);
  });

  it("reabre a janela depois de expirar", () => {
    const chave = `teste:${Math.random()}`;
    estourouLimite(chave, 1, 60_000);
    expect(estourouLimite(chave, 1, 60_000)).toBe(true);
    vi.advanceTimersByTime(60_001);
    expect(estourouLimite(chave, 1, 60_000)).toBe(false);
  });

  it("expurga baldes vencidos ao inserir — chave distinta por request não cresce sem limite (T-191b)", () => {
    // Relógio explícito: o falso recomeça a cada teste, e o intervalo do expurgo
    // conta do último expurgo (estado do módulo, compartilhado entre testes).
    vi.setSystemTime(new Date("2031-01-01T00:00:00Z"));
    for (let i = 0; i < 500; i++) estourouLimite(`expurgo:${i}`, 3, 1000);
    expect(_tamanhoBaldesParaTeste()).toBeGreaterThanOrEqual(500);
    vi.advanceTimersByTime(61_000);
    estourouLimite("expurgo:novo", 3, 1000);
    expect(_tamanhoBaldesParaTeste()).toBeLessThan(10);
  });

  it("o expurgo não apaga balde ainda vigente", () => {
    vi.setSystemTime(new Date("2032-01-01T00:00:00Z"));
    const viva = `teste:viva:${Math.random()}`;
    estourouLimite(viva, 1, 10 * 60_000);
    vi.advanceTimersByTime(61_000);
    estourouLimite(`teste:gatilho:${Math.random()}`, 1, 1000);
    expect(estourouLimite(viva, 1, 10 * 60_000)).toBe(true);
    // O expurgo rodou de fato: sobram só a vigente e o gatilho.
    expect(_tamanhoBaldesParaTeste()).toBe(2);
  });
});

describe("respostaRateLimit", () => {
  it("devolve 429 com Retry-After e sem cache", async () => {
    const res = respostaRateLimit();
    expect(res.status).toBe(429);
    expect(res.headers.get("Retry-After")).toBe("60");
    expect(res.headers.get("Cache-Control")).toBe("no-store");
    const body = await res.json();
    expect(body.error).toBeTruthy();
  });
});
