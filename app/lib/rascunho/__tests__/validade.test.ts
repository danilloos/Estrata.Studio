import { describe, expect, it } from "vitest";
import { fimDaValidade, rascunhoVencido } from "../validade";

// Datas montadas no fuso do aparelho (o mesmo que a regra usa): o teste vale em qualquer TZ.
const local = (a: number, m: number, d: number, h = 0, min = 0, s = 0, ms = 0) => new Date(a, m - 1, d, h, min, s, ms).getTime();

describe("rascunhoVencido (vale até o fim do dia seguinte ao da última edição)", () => {
  const SALVO = local(2026, 12, 10, 15, 30);

  it("no mesmo dia vale", () => {
    expect(rascunhoVencido(SALVO, local(2026, 12, 10, 15, 31))).toBe(false);
    expect(rascunhoVencido(SALVO, local(2026, 12, 10, 23, 59, 59))).toBe(false);
  });

  it("no dia seguinte às 23:59 ainda vale", () => {
    expect(rascunhoVencido(SALVO, local(2026, 12, 11, 0, 0))).toBe(false);
    expect(rascunhoVencido(SALVO, local(2026, 12, 11, 23, 59))).toBe(false);
    expect(rascunhoVencido(SALVO, local(2026, 12, 11, 23, 59, 59, 999))).toBe(false);
  });

  it("no dia depois, às 00:00, vence", () => {
    expect(rascunhoVencido(SALVO, local(2026, 12, 12, 0, 0))).toBe(true);
    expect(rascunhoVencido(SALVO, local(2026, 12, 12, 8, 0))).toBe(true);
  });

  it("salvo às 23:59 vale só até o fim do dia seguinte (não conta 24 h)", () => {
    const tarde = local(2026, 12, 10, 23, 59);
    expect(rascunhoVencido(tarde, local(2026, 12, 11, 23, 59))).toBe(false);
    expect(rascunhoVencido(tarde, local(2026, 12, 12, 0, 0))).toBe(true);
  });

  it("vira de mês e de ano", () => {
    const fim = local(2026, 12, 31, 22, 0);
    expect(rascunhoVencido(fim, local(2027, 1, 1, 23, 59))).toBe(false);
    expect(rascunhoVencido(fim, local(2027, 1, 2, 0, 0))).toBe(true);
  });

  it("fimDaValidade devolve a meia-noite que abre o segundo dia depois da edição", () => {
    expect(fimDaValidade(SALVO)).toBe(local(2026, 12, 12, 0, 0));
  });

  it("relógio do aparelho atrás da edição (data futura) não vence", () => {
    expect(rascunhoVencido(SALVO, SALVO - 3600_000)).toBe(false);
  });
});
