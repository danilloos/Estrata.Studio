import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { FICHA_INSERT_SCHEMA } from "../schema";

const base = {
  fe_code: "FE17",
  familia: "ligantes",
  unidade: "Lab Central",
  obra: "Obra Teste",
  estaca_km: "423+500",
  contrato: "Contrato 001/2026",
  data_coleta: "2026-12-16",
  data_ensaio: "2026-12-16",
  atributos: {},
  resultado_bruto: {},
};

describe("FICHA_INSERT_SCHEMA — data de coleta futura", () => {
  beforeEach(() => vi.useFakeTimers({ toFake: ["Date"], now: new Date("2026-12-16T15:00:00Z") }));
  afterEach(() => vi.useRealTimers());

  it("hoje passa; amanhã é recusado com frase clara", () => {
    expect(FICHA_INSERT_SCHEMA.safeParse(base).success).toBe(true);
    const r = FICHA_INSERT_SCHEMA.safeParse({ ...base, data_coleta: "2026-12-17" });
    expect(r.success).toBe(false);
    expect(!r.success && r.error.issues[0].message).toMatch(/depois de hoje/i);
  });

  it("data antiga (mais de 60 dias) passa: só alerta, não recusa", () => {
    expect(FICHA_INSERT_SCHEMA.safeParse({ ...base, data_coleta: "2026-03-01" }).success).toBe(true);
  });

  it("23:59 em Brasília: o dia seguinte ainda é futuro", () => {
    vi.setSystemTime(new Date("2026-12-17T02:59:00Z"));
    expect(FICHA_INSERT_SCHEMA.safeParse({ ...base, data_coleta: "2026-12-17" }).success).toBe(false);
    vi.setSystemTime(new Date("2026-12-17T03:00:00Z"));
    expect(FICHA_INSERT_SCHEMA.safeParse({ ...base, data_coleta: "2026-12-17" }).success).toBe(true);
  });
});
