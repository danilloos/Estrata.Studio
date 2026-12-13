import { describe, it, expect } from "vitest";

import {
  JAZIDA_FORM_SCHEMA,
  PONTO_COLETA_FORM_SCHEMA,
  buildJazidaPayload,
  buildPontoColetaInsert,
} from "../schema";

describe("JAZIDA_FORM_SCHEMA", () => {
  const base = {
    codigo: "J-428B-S-116MG",
    nome_curto: "J428B",
    tipo: "jazida" as const,
    uf: "mg",
    sentido: "s",
    km_ref: "428",
    latitude: -19.008,
    longitude: -41.987,
    confianca_localizacao: "alta" as const,
  };

  it("normaliza UF e sentido para maiúsculas", () => {
    const parsed = JAZIDA_FORM_SCHEMA.safeParse(base);
    expect(parsed.success).toBe(true);
    if (parsed.success) {
      expect(parsed.data.uf).toBe("MG");
      expect(parsed.data.sentido).toBe("S");
      expect(parsed.data.km_ref).toBe(428);
    }
  });

  it("rejeita UF com tamanho errado", () => {
    const parsed = JAZIDA_FORM_SCHEMA.safeParse({ ...base, uf: "MGX" });
    expect(parsed.success).toBe(false);
  });

  it("rejeita latitude sem longitude", () => {
    const { longitude: _drop, ...semLng } = base;
    const parsed = JAZIDA_FORM_SCHEMA.safeParse(semLng);
    expect(parsed.success).toBe(false);
    if (!parsed.success) {
      expect(parsed.error.issues.some((i) => i.path[0] === "latitude")).toBe(true);
    }
  });

  it("rejeita tipo fora do enum", () => {
    const parsed = JAZIDA_FORM_SCHEMA.safeParse({ ...base, tipo: "usina" });
    expect(parsed.success).toBe(false);
  });

  it("volume negativo é rejeitado", () => {
    const parsed = JAZIDA_FORM_SCHEMA.safeParse({ ...base, volume_aproveitavel_m3: "-10" });
    expect(parsed.success).toBe(false);
  });
});

describe("buildJazidaPayload", () => {
  it("monta geom [lng,lat] quando coords informadas", () => {
    const parsed = JAZIDA_FORM_SCHEMA.safeParse({
      codigo: "J-428B-S-116MG",
      nome_curto: "J428B",
      tipo: "jazida",
      latitude: -19.5,
      longitude: -41.5,
      confianca_localizacao: "media",
    });
    expect(parsed.success).toBe(true);
    if (!parsed.success) return;
    const payload = buildJazidaPayload(parsed.data);
    expect(payload.geom).toEqual({ type: "Point", coordinates: [-41.5, -19.5] });
    expect(payload.latitude).toBe(-19.5);
    expect(payload.km_ref).toBeNull();
  });

  it("geom null quando sem coords", () => {
    const parsed = JAZIDA_FORM_SCHEMA.safeParse({
      codigo: "J-100-S-116MG",
      nome_curto: "J100",
      tipo: "emprestimo",
      confianca_localizacao: "sem",
    });
    expect(parsed.success).toBe(true);
    if (!parsed.success) return;
    const payload = buildJazidaPayload(parsed.data);
    expect(payload.geom).toBeNull();
    expect(payload.latitude).toBeNull();
  });
});

describe("PONTO_COLETA_FORM_SCHEMA", () => {
  const base = {
    jazida_id: "00000000-0000-0000-0000-000000000001",
    codigo: "AM 01",
    data_coleta: "2026-05-12",
    latitude: -19.008,
    longitude: -41.987,
    profundidade_m: "1,5",
  };

  it("aceita ponto válido e converte profundidade com vírgula", () => {
    const parsed = PONTO_COLETA_FORM_SCHEMA.safeParse(base);
    expect(parsed.success).toBe(true);
    if (parsed.success) {
      expect(parsed.data.profundidade_m).toBe(1.5);
    }
  });

  it("exige coordenadas (ponto existe para o mapa)", () => {
    const { latitude: _a, longitude: _b, ...semCoords } = base;
    const parsed = PONTO_COLETA_FORM_SCHEMA.safeParse(semCoords);
    expect(parsed.success).toBe(false);
  });

  it("exige data de coleta", () => {
    const parsed = PONTO_COLETA_FORM_SCHEMA.safeParse({ ...base, data_coleta: "" });
    expect(parsed.success).toBe(false);
  });
});

describe("buildPontoColetaInsert", () => {
  it("geom sempre presente com coords obrigatórias", () => {
    const parsed = PONTO_COLETA_FORM_SCHEMA.safeParse({
      jazida_id: "00000000-0000-0000-0000-000000000001",
      codigo: "AM 01",
      data_coleta: "2026-05-12",
      latitude: -19,
      longitude: -41,
      etapa: "etapa_2",
      campanha: "Nova Coleta 12-05-26",
    });
    expect(parsed.success).toBe(true);
    if (!parsed.success) return;
    const payload = buildPontoColetaInsert(parsed.data);
    expect(payload.geom).toEqual({ type: "Point", coordinates: [-41, -19] });
    expect(payload.etapa).toBe("etapa_2");
    expect(payload.campanha).toBe("Nova Coleta 12-05-26");
  });
});
