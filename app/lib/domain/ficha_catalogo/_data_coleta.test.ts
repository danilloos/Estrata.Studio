import { describe, it, expect } from "vitest";
import { hojeLocal } from "../format";
import { avaliarDataColeta, DIAS_ALERTA_DATA_COLETA } from "./_data_coleta";

const HOJE = "2026-12-16";

describe("avaliarDataColeta (cálculo puro)", () => {
  it("hoje: ok", () => {
    expect(avaliarDataColeta("2026-12-16", HOJE)).toEqual({ estado: "ok" });
  });

  it("amanhã: bloqueio (data futura é impossível)", () => {
    const r = avaliarDataColeta("2026-12-17", HOJE);
    expect(r.estado).toBe("bloqueio");
    expect(r.estado !== "ok" && r.mensagem).toMatch(/depois de hoje|futura/i);
  });

  it("limite de 60 dias: 60 dias atrás é ok, 61 dias atrás é aviso", () => {
    expect(DIAS_ALERTA_DATA_COLETA).toBe(60);
    expect(avaliarDataColeta("2026-10-17", HOJE)).toEqual({ estado: "ok" }); // 60 dias
    const r = avaliarDataColeta("2026-10-16", HOJE); // 61 dias
    expect(r.estado).toBe("aviso");
    expect(r.estado !== "ok" && r.mensagem).toMatch(/60 dias/);
  });

  it("vazio, texto solto e data inexistente não são julgados aqui (formato é de outro validador)", () => {
    expect(avaliarDataColeta("", HOJE)).toEqual({ estado: "ok" });
    expect(avaliarDataColeta(undefined, HOJE)).toEqual({ estado: "ok" });
    expect(avaliarDataColeta("amanhã", HOJE)).toEqual({ estado: "ok" });
    expect(avaliarDataColeta("2026-02-30", HOJE)).toEqual({ estado: "ok" });
  });

  it("atravessa virada de mês e de ano", () => {
    expect(avaliarDataColeta("2027-01-01", "2026-12-31").estado).toBe("bloqueio");
    expect(avaliarDataColeta("2026-11-01", "2027-01-01").estado).toBe("aviso");
    expect(avaliarDataColeta("2026-11-02", "2027-01-01")).toEqual({ estado: "ok" }); // 60 dias
  });

  it("virada de dia em Brasília: 23:59 local ainda é o dia; 00:00 local vira o dia seguinte", () => {
    const antes = hojeLocal(new Date("2026-12-17T02:59:00Z")); // 23:59 em Brasília
    const depois = hojeLocal(new Date("2026-12-17T03:00:00Z")); // 00:00 em Brasília
    expect(antes).toBe("2026-12-16");
    expect(depois).toBe("2026-12-17");
    expect(avaliarDataColeta("2026-12-17", antes).estado).toBe("bloqueio");
    expect(avaliarDataColeta("2026-12-17", depois)).toEqual({ estado: "ok" });
  });
});
