import { describe, it, expect } from "vitest";
import { FUSO_PADRAO, hojeLocal, inicioDoMesLocal } from "../format";

// T-201 (B-11): o servidor roda em UTC. Depois das 21h de Brasília,
// `new Date().toISOString().slice(0, 10)` já é o dia seguinte.
describe("hojeLocal — data de hoje no fuso da obra", () => {
  it("21h30 de Brasília (00h30 UTC do dia seguinte) ainda é hoje", () => {
    const agora = new Date("2026-11-22T00:30:00Z");
    expect(agora.toISOString().slice(0, 10)).toBe("2026-11-22");
    expect(hojeLocal(agora)).toBe("2026-11-21");
  });

  it("meio-dia é o mesmo dia nos dois relógios", () => {
    expect(hojeLocal(new Date("2026-11-21T15:00:00Z"))).toBe("2026-11-21");
  });

  it("aceita outro fuso", () => {
    expect(hojeLocal(new Date("2026-11-22T00:30:00Z"), "UTC")).toBe("2026-11-22");
  });

  it("fuso padrão é o de Brasília", () => {
    expect(FUSO_PADRAO).toBe("America/Sao_Paulo");
  });
});

describe("inicioDoMesLocal — 1º dia do mês no fuso da obra", () => {
  it("noite do último dia do mês em Brasília ainda é o mês corrente", () => {
    const agora = new Date("2026-12-01T01:00:00Z"); // 30/11 22h em Brasília
    expect(inicioDoMesLocal(0, agora)).toBe("2026-11-01");
  });

  it("mês anterior atravessa a virada do ano", () => {
    expect(inicioDoMesLocal(1, new Date("2026-01-15T12:00:00Z"))).toBe("2025-12-01");
  });

  it("vários meses atrás", () => {
    expect(inicioDoMesLocal(5, new Date("2026-11-21T12:00:00Z"))).toBe("2026-06-01");
  });
});
