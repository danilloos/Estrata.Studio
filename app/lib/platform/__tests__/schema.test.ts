import { describe, it, expect } from "vitest";
import { INACTIVITY_TIMEOUT_MS } from "@/lib/session-timeout";
import { fimExibido, motivoAssuncaoSchema, motivoLegivel } from "../schema";

const AGORA = Date.parse("2026-12-02T12:00:00Z");
const iso = (msAtras: number) => new Date(AGORA - msAtras).toISOString();

describe("motivoAssuncaoSchema (T-262)", () => {
  it("aceita item da lista sem texto", () => {
    expect(motivoAssuncaoSchema.safeParse({ tipo: "implantacao" }).success).toBe(true);
  });
  it("'outro' exige texto", () => {
    expect(motivoAssuncaoSchema.safeParse({ tipo: "outro" }).success).toBe(false);
    expect(motivoAssuncaoSchema.safeParse({ tipo: "outro", texto: "   " }).success).toBe(false);
    expect(motivoAssuncaoSchema.safeParse({ tipo: "outro", texto: "reunião" }).success).toBe(true);
  });
  it("recusa tipo fora da lista e texto acima de 200", () => {
    expect(motivoAssuncaoSchema.safeParse({ tipo: "curiosidade" }).success).toBe(false);
    expect(motivoAssuncaoSchema.safeParse({ tipo: "implantacao", texto: "x".repeat(201) }).success).toBe(false);
  });
});

describe("fimExibido (T-262)", () => {
  it("fim gravado vale como está", () => {
    const fim = iso(1000);
    expect(fimExibido({ fim, fimTipo: "voltou", ultimoAcesso: iso(9e6) }, AGORA)).toEqual({ fim, tipo: "voltou" });
  });
  it("sem fim e acesso recente: em andamento", () => {
    expect(fimExibido({ fim: null, fimTipo: null, ultimoAcesso: iso(60_000) }, AGORA)).toEqual({ fim: null, tipo: "em_andamento" });
  });
  it("sem fim e último acesso há mais de 1 h: fim = último acesso, por expiração", () => {
    const ultimo = iso(INACTIVITY_TIMEOUT_MS + 1000);
    expect(fimExibido({ fim: null, fimTipo: null, ultimoAcesso: ultimo }, AGORA)).toEqual({ fim: ultimo, tipo: "expirou" });
  });
});

describe("motivoLegivel", () => {
  it("junta rótulo e texto", () => {
    expect(motivoLegivel("outro", "reunião")).toBe("Outro: reunião");
    expect(motivoLegivel("implantacao", null)).toBe("Implantação");
  });
});
