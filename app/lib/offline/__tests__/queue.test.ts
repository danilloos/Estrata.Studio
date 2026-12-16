/**
 * Testes da fila offline (T-60) — queue.ts com store em memória.
 *
 * Cobertura:
 *   - buildEnsaioCampoOp/buildAplicacaoOp: UUIDs estáveis, entries extraídas,
 *     cpIds na ordem dos índices cp[N], summary
 *   - buildLoteStatusOp/buildPeriodoStatusOp
 *   - listOps: FIFO por createdAt
 *   - markError/retryOp/dismissOp: transições de status permitidas
 *   - protocol: mapas inversos de transição + justificativa por destino
 */

import { describe, it, expect } from "vitest";
import {
  buildAplicacaoOp,
  buildEnsaioCampoOp,
  buildLoteStatusOp,
  buildPeriodoStatusOp,
  buildPontoColetaOp,
  dismissOp,
  enqueueOp,
  listOps,
  markError,
  retryOp,
  uuid,
} from "../queue";
import { createMemoryStore } from "../db";
import {
  LOTE_FROM_STATUSES,
  PERIODO_FROM_STATUSES,
  PERIODO_TRANSICOES_SO_ONLINE,
  updateExigeJustificativa,
  type AplicacaoCreatePayload,
  type EnsaioCampoCreatePayload,
} from "../protocol";

function ensaioFormData(): FormData {
  const fd = new FormData();
  fd.set("rodovia", "BR-116");
  fd.set("km_inicial", "10");
  fd.set("km_final", "11");
  fd.set("sentido", "crescente");
  fd.set("pista", "principal");
  fd.set("faixa", "faixa_a");
  fd.set("latitude", "-20.5");
  fd.set("longitude", "-45.6");
  fd.set("tipo_ensaio", "densidade_in_situ");
  fd.set("data_ensaio", "2026-08-15");
  fd.set("cp[1][cp_numero]", "CP-02");
  fd.set("cp[1][data_extracao]", "2026-08-15");
  fd.set("cp[0][cp_numero]", "CP-01");
  fd.set("cp[0][data_extracao]", "2026-08-15");
  return fd;
}

describe("uuid", () => {
  it("gera v4 únicos (36 chars, versão 4)", () => {
    const a = uuid();
    const b = uuid();
    expect(a).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
    expect(a).not.toBe(b);
  });
});

describe("buildEnsaioCampoOp", () => {
  it("extrai entries, gera UUIDs estáveis e cpIds ordenados", () => {
    const op = buildEnsaioCampoOp(ensaioFormData());
    expect(op.kind).toBe("ensaio_campo_create");
    const payload = op.payload as EnsaioCampoCreatePayload;
    expect(payload.entries["rodovia"]).toBe("BR-116");
    expect(payload.entries["cp[0][cp_numero]"]).toBe("CP-01");
    expect(payload.cpIds).toHaveLength(2);
    // UUIDs válidos e distintos
    for (const id of [op.id, payload.trechoId, payload.ensaioCampoId, ...payload.cpIds]) {
      expect(id).toMatch(/^[0-9a-f-]{36}$/);
    }
    expect(new Set([op.id, payload.trechoId, payload.ensaioCampoId, ...payload.cpIds]).size).toBe(5);
  });

  it("re-chamadas geram UUIDs NOVOS (op distinta)", () => {
    const a = buildEnsaioCampoOp(ensaioFormData());
    const b = buildEnsaioCampoOp(ensaioFormData());
    expect(a.id).not.toBe(b.id);
  });

  it("summary inclui rodovia, km e contagem de CPs", () => {
    const op = buildEnsaioCampoOp(ensaioFormData());
    expect(op.summary).toContain("BR-116");
    expect(op.summary).toContain("2 CP");
  });
});

describe("buildAplicacaoOp", () => {
  it("extrai entries + 2 UUIDs (trecho, aplicação)", () => {
    const fd = new FormData();
    fd.set("rodovia", "SP-150");
    fd.set("km_inicial", "20");
    fd.set("km_final", "21");
    fd.set("sentido", "crescente");
    fd.set("pista", "principal");
    fd.set("faixa", "faixa_a");
    fd.set("latitude", "-22.5");
    fd.set("longitude", "-46.6");
    fd.set("data_aplicacao", "2026-08-15");
    fd.set("motivo_aplicacao", "manutencao_corretiva");
    fd.set("espessura_mm", "50");
    fd.set("area_m2", "1000");
    fd.set("quantidade_t", "120");
    const op = buildAplicacaoOp(fd);
    const payload = op.payload as AplicacaoCreatePayload;
    expect(payload.entries["motivo_aplicacao"]).toBe("manutencao_corretiva");
    expect(payload.trechoId).not.toBe(payload.aplicacaoId);
  });

  it("0199: com envio_id no formulário, a aplicação da fila usa esse identificador (reenvio absorvido pelo banco)", () => {
    const ENVIO = "9b1f6c1e-3c2a-4d57-8a77-2f0c6f5a1e11";
    const fd = new FormData();
    fd.set("rodovia", "SP-150");
    fd.set("envio_id", ENVIO);
    const payload = buildAplicacaoOp(fd).payload as AplicacaoCreatePayload;
    expect(payload.aplicacaoId).toBe(ENVIO);
    expect(payload.trechoId).not.toBe(ENVIO);
  });

  it("0199: envio_id que não é UUID é ignorado (identificador novo)", () => {
    const fd = new FormData();
    fd.set("envio_id", "lixo");
    const payload = buildAplicacaoOp(fd).payload as AplicacaoCreatePayload;
    expect(payload.aplicacaoId).not.toBe("lixo");
  });
});

describe("buildLoteStatusOp / buildPeriodoStatusOp", () => {
  it("summary mostra ticket → label do status", () => {
    const op = buildLoteStatusOp("lote-uuid", "TICKET-42", "bloqueado", "desvio grande");
    expect(op.summary).toContain("TICKET-42");
    expect(op.summary).toContain("Bloqueado");
  });

  it("summary do período mostra mês → label", () => {
    const op = buildPeriodoStatusOp("per-uuid", "2026/08", "fechado", "");
    expect(op.summary).toContain("2026/08");
    expect(op.summary).toContain("Fechado");
  });
});

describe("T-125 buildPontoColetaOp", () => {
  function input() {
    return {
      jazidaId: "jazida-uuid",
      codigo: "PC-01",
      dataColeta: "2026-09-08",
      etapa: "etapa_1",
      campanha: "",
      tipoPonto: "poco",
      latitude: "-19.9",
      longitude: "-44.1",
      profundidadeM: "1.5",
      nivelAguaM: "",
      observacao: "",
      capturadoLat: -19.91,
      capturadoLng: -44.11,
      camadas: [
        { ordem: 1, cotaInicialM: "0", cotaFinalM: "1", espessuraM: "1", horizonteAproveitavel: true, descricao: "" },
      ],
      evidenciasAmbientais: [{ itemKey: "ambiental_app", status: "ok" }],
    };
  }

  it("gera pontoColetaId + ids de camada estáveis, ordem 1-based", () => {
    const op = buildPontoColetaOp(input());
    expect(op.kind).toBe("ponto_coleta_create");
    const payload = op.payload as import("../protocol").PontoColetaCreatePayload;
    expect(payload.pontoColetaId).toMatch(/^[0-9a-f-]{36}$/);
    expect(payload.camadas).toHaveLength(1);
    expect(payload.camadas[0].id).toMatch(/^[0-9a-f-]{36}$/);
    expect(payload.camadas[0].ordem).toBe(1);
    expect(payload.evidenciasAmbientais).toEqual([{ itemKey: "ambiental_app", status: "ok" }]);
  });

  it("re-chamadas geram pontoColetaId NOVO", () => {
    const a = buildPontoColetaOp(input());
    const b = buildPontoColetaOp(input());
    expect(a.id).not.toBe(b.id);
    const pa = a.payload as import("../protocol").PontoColetaCreatePayload;
    const pb = b.payload as import("../protocol").PontoColetaCreatePayload;
    expect(pa.pontoColetaId).not.toBe(pb.pontoColetaId);
  });

  it("summary inclui código e contagem de camadas", () => {
    const op = buildPontoColetaOp(input());
    expect(op.summary).toContain("PC-01");
    expect(op.summary).toContain("1 camada");
  });
});

describe("queue store ops", () => {
  it("listOps ordena FIFO por createdAt", async () => {
    const store = createMemoryStore();
    const older = buildLoteStatusOp("a", "T1", "valido", "");
    const newer = buildLoteStatusOp("b", "T2", "bloqueado", "motivo técnico");
    // Garante ordem determinística de createdAt.
    older.createdAt = "2026-08-15T10:00:00.000Z";
    newer.createdAt = "2026-08-15T10:05:00.000Z";
    // Insere fora de ordem — listOps deve ordenar.
    await enqueueOp(store, newer);
    await enqueueOp(store, older);
    const ops = await listOps(store);
    expect(ops.map((o) => o.id)).toEqual([older.id, newer.id]);
  });

  it("markError marca erro permanente; retry volta a pending; dismiss remove", async () => {
    const store = createMemoryStore();
    const op = buildLoteStatusOp("a", "T1", "valido", "");
    await enqueueOp(store, op);

    await markError(store, op.id, "stale", "Outra atualização mais recente foi aplicada");
    let ops = await listOps(store);
    expect(ops[0].status).toBe("error");
    expect(ops[0].lastError).toContain("mais recente");
    expect(ops[0].attempts).toBe(1);

    // retry manual limpa o erro
    await retryOp(store, op.id);
    ops = await listOps(store);
    expect(ops[0].status).toBe("pending");
    expect(ops[0].lastError).toBeUndefined();

    // dismiss remove
    await dismissOp(store, op.id);
    expect(await listOps(store)).toHaveLength(0);
  });

  it("retryOp ignora op que não está em error", async () => {
    const store = createMemoryStore();
    const op = buildLoteStatusOp("a", "T1", "valido", "");
    await enqueueOp(store, op);
    await retryOp(store, op.id); // pending — não deve mudar nada nem falhar
    const ops = await listOps(store);
    expect(ops[0].status).toBe("pending");
  });
});

describe("protocol — mapas inversos", () => {
  it("LOTE_FROM_STATUSES espelha LOTE_TRANSICOES invertida", () => {
    expect(LOTE_FROM_STATUSES.valido).toEqual(["rascunho", "bloqueado"]);
    expect(LOTE_FROM_STATUSES.bloqueado).toEqual(["rascunho", "valido"]);
    expect(LOTE_FROM_STATUSES.liberado).toEqual(["bloqueado"]);
    expect(LOTE_FROM_STATUSES.rascunho).toEqual([]);
  });

  it("PERIODO_FROM_STATUSES espelha PERIODO_TRANSICOES invertida", () => {
    expect(PERIODO_FROM_STATUSES.aberto).toEqual(["em_fechamento"]);
    expect(PERIODO_FROM_STATUSES.em_fechamento).toEqual(["aberto"]);
    expect([...PERIODO_FROM_STATUSES.fechado].sort()).toEqual(["aberto", "em_fechamento"]);
    expect([...PERIODO_FROM_STATUSES.cancelado].sort()).toEqual([
      "aberto",
      "em_fechamento",
      "fechado",
    ]);
  });

  it("T-272 F7: fechado→aberto é só online e fica fora do mapa inverso offline", () => {
    expect(PERIODO_TRANSICOES_SO_ONLINE).toContainEqual(["fechado", "aberto"]);
    expect(PERIODO_FROM_STATUSES.aberto).not.toContain("fechado");
  });

  it("justificativa obrigatória por destino (regra offline)", () => {
    expect(updateExigeJustificativa("lote_status_update", "bloqueado")).toBe(true);
    expect(updateExigeJustificativa("lote_status_update", "liberado")).toBe(true);
    expect(updateExigeJustificativa("lote_status_update", "valido")).toBe(false);
    expect(updateExigeJustificativa("periodo_status_update", "cancelado")).toBe(true);
    expect(updateExigeJustificativa("periodo_status_update", "aberto")).toBe(true);
    // fechado (2026-08-29): DS §6.3 lista "fechar período" como ação
    // irreversível — alinhado com cancelar/reabrir.
    expect(updateExigeJustificativa("periodo_status_update", "fechado")).toBe(true);
    expect(updateExigeJustificativa("periodo_status_update", "em_fechamento")).toBe(false);
  });
});
