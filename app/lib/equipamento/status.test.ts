import { describe, it, expect } from "vitest";
import {
  computeCalibracaoStatus,
  calibracaoToBadgeStatus,
  CALIBRACAO_STATUS_LABEL,
} from "./status";

const HOJE = new Date(2026, 7, 17); // 17/08/2026 (mês 0-indexed)

describe("computeCalibracaoStatus", () => {
  it("null → sem_certificado", () => {
    expect(computeCalibracaoStatus(null, HOJE)).toBe("sem_certificado");
  });

  it("data inválida → sem_certificado", () => {
    expect(computeCalibracaoStatus("não-é-data", HOJE)).toBe("sem_certificado");
  });

  it("validade no passado → vencido", () => {
    expect(computeCalibracaoStatus("2026-08-01", HOJE)).toBe("vencido");
  });

  it("validade ontem → vencido", () => {
    expect(computeCalibracaoStatus("2026-08-16", HOJE)).toBe("vencido");
  });

  it("validade hoje → a_vencer (0 dias, dentro do limiar de 60)", () => {
    expect(computeCalibracaoStatus("2026-08-17", HOJE)).toBe("a_vencer");
  });

  it("validade em 60 dias exatos → a_vencer (limiar inclusivo)", () => {
    // 2026-08-17 + 60 dias = 2026-10-16
    expect(computeCalibracaoStatus("2026-10-16", HOJE)).toBe("a_vencer");
  });

  it("validade em 61 dias → valido (fora do limiar)", () => {
    expect(computeCalibracaoStatus("2026-10-17", HOJE)).toBe("valido");
  });

  it("validade distante (1 ano) → valido", () => {
    expect(computeCalibracaoStatus("2027-08-17", HOJE)).toBe("valido");
  });
});

describe("calibracaoToBadgeStatus", () => {
  it("mapeia cada status pro tom certo do StatusBadge", () => {
    expect(calibracaoToBadgeStatus("valido")).toBe("valido");
    expect(calibracaoToBadgeStatus("a_vencer")).toBe("atencao");
    expect(calibracaoToBadgeStatus("vencido")).toBe("bloqueado");
    expect(calibracaoToBadgeStatus("sem_certificado")).toBe("rascunho");
  });
});

describe("CALIBRACAO_STATUS_LABEL", () => {
  it("tem label pt-BR pros 4 status", () => {
    expect(CALIBRACAO_STATUS_LABEL.valido).toBe("Válido");
    expect(CALIBRACAO_STATUS_LABEL.a_vencer).toBe("A vencer");
    expect(CALIBRACAO_STATUS_LABEL.vencido).toBe("Vencido");
    expect(CALIBRACAO_STATUS_LABEL.sem_certificado).toBe("Sem certificado");
  });
});
