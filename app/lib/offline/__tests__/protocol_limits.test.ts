/**
 * T-158 (c) — tetos de tamanho do corpo de `POST /api/sync`.
 *
 * O que estes testes protegem: os ARRAYS do payload de ponto de coleta
 * (`camadas`, `evidenciasAmbientais`) não passam por NENHUM schema adiante no
 * handler — o `PONTO_COLETA_FORM_SCHEMA` só olha os campos do ponto. Se o
 * `.max()` sumir daqui, o único portão de volume some junto e um usuário
 * autenticado manda uma operação com centenas de milhares de camadas (o rate
 * limit trava frequência, não tamanho).
 */

import { describe, it, expect } from "vitest";
import { SYNC_BODY_SCHEMA, SYNC_LIMITS } from "../protocol";

const UUID_A = "11111111-1111-4111-8111-111111111111";
const UUID_B = "22222222-2222-4222-8222-222222222222";
const UUID_C = "33333333-3333-4333-8333-333333333333";

function camada(i: number) {
  return {
    id: UUID_C,
    ordem: i,
    cotaInicialM: "0",
    cotaFinalM: "1",
    espessuraM: "1",
    horizonteAproveitavel: false,
    descricao: "argila",
  };
}

function pontoColetaBody(over: {
  camadas?: ReturnType<typeof camada>[];
  evidenciasAmbientais?: { itemKey: string; status: string }[];
  observacao?: string;
}) {
  return {
    id: UUID_A,
    kind: "ponto_coleta_create" as const,
    pontoColeta: {
      pontoColetaId: UUID_B,
      jazidaId: UUID_C,
      codigo: "PC-01",
      dataColeta: "2026-09-13",
      etapa: "",
      campanha: "",
      tipoPonto: "",
      latitude: "-23.5",
      longitude: "-46.6",
      profundidadeM: "",
      nivelAguaM: "",
      observacao: over.observacao ?? "",
      capturadoLat: null,
      capturadoLng: null,
      camadas: over.camadas ?? [camada(1)],
      evidenciasAmbientais: over.evidenciasAmbientais ?? [],
    },
  };
}

describe("SYNC_BODY_SCHEMA — tetos de volume (T-158 c)", () => {
  it("aceita um ponto de coleta com o número máximo de camadas", () => {
    const body = pontoColetaBody({
      camadas: Array.from({ length: SYNC_LIMITS.camadas }, (_, i) => camada(i)),
    });

    expect(SYNC_BODY_SCHEMA.safeParse(body).success).toBe(true);
  });

  it("rejeita quando o array de camadas passa do teto", () => {
    const body = pontoColetaBody({
      camadas: Array.from({ length: SYNC_LIMITS.camadas + 1 }, (_, i) => camada(i)),
    });

    const parsed = SYNC_BODY_SCHEMA.safeParse(body);

    expect(parsed.success).toBe(false);
    if (!parsed.success) {
      expect(parsed.error.issues[0].message).toMatch(/Máximo 200 camadas/);
    }
  });

  it("rejeita quando o array de evidências ambientais passa do teto", () => {
    const body = pontoColetaBody({
      evidenciasAmbientais: Array.from(
        { length: SYNC_LIMITS.evidencias + 1 },
        () => ({ itemKey: "licenca", status: "ok" })
      ),
    });

    const parsed = SYNC_BODY_SCHEMA.safeParse(body);

    expect(parsed.success).toBe(false);
    if (!parsed.success) {
      expect(parsed.error.issues[0].message).toMatch(/Máximo 50 evidências/);
    }
  });

  it("rejeita texto livre acima do teto longo", () => {
    const body = pontoColetaBody({
      observacao: "x".repeat(SYNC_LIMITS.textoLongo + 1),
    });

    expect(SYNC_BODY_SCHEMA.safeParse(body).success).toBe(false);
  });

  it("rejeita `entries` com campos demais (payload de ensaio de campo)", () => {
    const entries: Record<string, string> = {};
    for (let i = 0; i <= SYNC_LIMITS.entriesCampos; i++) {
      entries[`campo_${i}`] = "1";
    }

    const parsed = SYNC_BODY_SCHEMA.safeParse({
      id: UUID_A,
      kind: "ensaio_campo_create",
      entries,
      trechoId: UUID_B,
      entidadeId: UUID_C,
      cpIds: [UUID_C],
    });

    expect(parsed.success).toBe(false);
  });

  it("rejeita `cpIds` acima do teto de corpos de prova", () => {
    const parsed = SYNC_BODY_SCHEMA.safeParse({
      id: UUID_A,
      kind: "ensaio_campo_create",
      entries: { a: "1" },
      trechoId: UUID_B,
      entidadeId: UUID_C,
      cpIds: Array.from({ length: SYNC_LIMITS.corposProva + 1 }, () => UUID_C),
    });

    expect(parsed.success).toBe(false);
  });

  it("não estorva o payload normal de campo (1 ponto, 3 camadas, 6 evidências)", () => {
    // Tamanho representativo do uso real: a matriz de evidências do T-119
    // tem 6 itens e uma sondagem típica descreve poucas camadas.
    const body = pontoColetaBody({
      camadas: [camada(1), camada(2), camada(3)],
      evidenciasAmbientais: Array.from({ length: 6 }, (_, i) => ({
        itemKey: `item_${i}`,
        status: "conforme",
      })),
      observacao: "Material argiloso, nível d'água não atingido.",
    });

    expect(SYNC_BODY_SCHEMA.safeParse(body).success).toBe(true);
  });
});
