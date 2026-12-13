import { describe, it, expect } from "vitest";
import {
  DESCARGA_CONFERENCIA_MOTIVOS,
  DESCARGA_CONFERENCIA_MOTIVO_LABEL,
  DESCARGA_MOTIVOS_BLOQUEIO,
  podeAceitarPendencia,
} from "../status";
import { DESCARGA_OFFLINE_SCHEMA, REGISTRAR_DESCARGA_SCHEMA } from "../schema";

// T-272 F8 (0175): motivo de conferência e período escolhido da aplicação nova.
describe("motivo periodo_fechado", () => {
  it("está na lista, com o rótulo combinado, e NÃO bloqueia a aceitação", () => {
    expect(DESCARGA_CONFERENCIA_MOTIVOS).toContain("periodo_fechado");
    expect(DESCARGA_CONFERENCIA_MOTIVO_LABEL.periodo_fechado).toBe(
      "Período de medição fechado (reabra o período ou cancele a descarga)"
    );
    expect(DESCARGA_MOTIVOS_BLOQUEIO).not.toContain("periodo_fechado");
    expect(podeAceitarPendencia(["periodo_fechado"])).toBe(true);
  });
});

describe("aplicacao_nova.periodo_medicao_id", () => {
  const BASE = {
    descarga_id: "11111111-1111-4111-8111-111111111111",
    obra_id: "22222222-2222-4222-8222-222222222222",
    codigo: "K7M2-Q9T6", rodovia: "BR-116", km: "410", faixa: "faixa_a", temperatura_c: "150",
    termometro_id: "33333333-3333-4333-8333-333333333333",
    aplicacao_id: "44444444-4444-4444-8444-444444444444",
  };
  const NOVA = { trecho_id: "55555555-5555-4555-8555-555555555555", motivo: "manutencao_corretiva", espessura_mm: "50" };
  const PERIODO = "66666666-6666-4666-8666-666666666666";

  it("é opcional (app antigo, mês com 1 período) e aceita uuid", () => {
    expect(REGISTRAR_DESCARGA_SCHEMA.safeParse({ ...BASE, aplicacao_nova: NOVA }).success).toBe(true);
    const r = REGISTRAR_DESCARGA_SCHEMA.safeParse({ ...BASE, aplicacao_nova: { ...NOVA, periodo_medicao_id: PERIODO } });
    expect(r.success && r.data.aplicacao_nova?.periodo_medicao_id).toBe(PERIODO);
  });

  it("uuid inválido é recusado; também vale no schema da fila", () => {
    expect(REGISTRAR_DESCARGA_SCHEMA.safeParse({ ...BASE, aplicacao_nova: { ...NOVA, periodo_medicao_id: "x" } }).success).toBe(false);
    const off = DESCARGA_OFFLINE_SCHEMA.safeParse({
      ...BASE, aplicacao_nova: { ...NOVA, periodo_medicao_id: PERIODO }, data_hora: "2026-12-01T12:00:00.000Z", gps: null,
    });
    expect(off.success && off.data.aplicacao_nova?.periodo_medicao_id).toBe(PERIODO);
  });
});
