/**
 * Testes do motor de sync (T-60) — sync.ts com store em memória + fetch fake.
 *
 * Cobertura:
 *   - offline: drain skipped, nada é enviado
 *   - 200 ok: op removida da fila
 *   - 409 conflito (stale): erro permanente, drain CONTINUA próximas ops
 *   - 401: interrompe drain inteiro, op volta a pending
 *   - 500 / network error: transiente, interrompe, op volta a pending
 *   - op órfã em "syncing" (drain interrompido) é resetada a pending
 *   - toSyncRequest: mapeamento dos 4 kinds (clientUpdatedAt = createdAt)
 */

import { describe, it, expect, vi } from "vitest";
import { drainQueue, toSyncRequest } from "../sync";
import { createMemoryStore } from "../db";
import { buildEnsaioCampoOp, buildLoteStatusOp, buildPontoColetaOp, enqueueOp, listOps, onQueueChanged } from "../queue";
import type { OfflineOp } from "../protocol";

function jsonResponse(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

/** Fetch fake programável por chamada (shift da fila). */
function fakeFetch(responses: Array<Response | Error>): typeof fetch {
  return (async () => {
    const next = responses.shift();
    if (next instanceof Error) throw next;
    if (!next) throw new Error("fetch fake sem resposta programada");
    return next;
  }) as unknown as typeof fetch;
}

const ONLINE = () => true;
const OFFLINE = () => false;

/** Captura os corpos POSTados. */
function recordingFetch(
  inner: typeof fetch,
  bodies: Array<Record<string, unknown>>
): typeof fetch {
  return (async (input: RequestInfo | URL, init?: RequestInit) => {
    if (init?.body) bodies.push(JSON.parse(String(init.body)));
    return inner(input, init);
  }) as unknown as typeof fetch;
}

async function withLoteOp(status = "pending"): Promise<{ store: ReturnType<typeof createMemoryStore>; op: OfflineOp }> {
  const store = createMemoryStore();
  const op = buildLoteStatusOp("00000000-0000-0000-0000-000000000011", "T-1", "valido", "");
  op.createdAt = "2026-08-15T10:00:00.000Z";
  if (status !== "pending") op.status = status as OfflineOp["status"];
  await enqueueOp(store, op);
  return { store, op };
}

describe("drainQueue", () => {
  it("offline: skip sem POST", async () => {
    const { store, op } = await withLoteOp();
    const result = await drainQueue({ store, isOnline: OFFLINE });
    expect(result.skipped).toBe("offline");
    expect(result.synced).toBe(0);
    expect(await listOps(store)).toHaveLength(1);
    expect(op.status).toBe("pending");
  });

  it("200 ok: remove a op da fila", async () => {
    const { store } = await withLoteOp();
    const result = await drainQueue({
      store,
      isOnline: ONLINE,
      fetchImpl: fakeFetch([jsonResponse(200, { ok: true, applied: true })]),
    });
    expect(result.synced).toBe(1);
    expect(await listOps(store)).toHaveLength(0);
  });

  it("200 ok: avisa quem acompanha a fila depois de retirar a op", async () => {
    const { store } = await withLoteOp();
    const restantes: Promise<number>[] = [];
    const parar = onQueueChanged(() => restantes.push(listOps(store).then((ops) => ops.length)));
    await drainQueue({ store, fetchImpl: fakeFetch([jsonResponse(200, { ok: true })]), isOnline: ONLINE });
    parar();
    expect((await Promise.all(restantes)).at(-1)).toBe(0);
  });

  it("200 com inserted:false (replay) também resolve (remove)", async () => {
    const { store } = await withLoteOp();
    const result = await drainQueue({
      store,
      isOnline: ONLINE,
      fetchImpl: fakeFetch([jsonResponse(200, { ok: true, inserted: false })]),
    });
    expect(result.synced).toBe(1);
    expect(await listOps(store)).toHaveLength(0);
  });

  it("409 stale: erro permanente e drain CONTINUA a próxima op", async () => {
    const store = createMemoryStore();
    const op1 = buildLoteStatusOp("00000000-0000-0000-0000-000000000011", "T-1", "valido", "");
    op1.createdAt = "2026-08-15T10:00:00.000Z";
    const op2 = buildLoteStatusOp("00000000-0000-0000-0000-000000000022", "T-2", "valido", "");
    op2.createdAt = "2026-08-15T10:01:00.000Z";
    await enqueueOp(store, op1);
    await enqueueOp(store, op2);

    const result = await drainQueue({
      store,
      isOnline: ONLINE,
      fetchImpl: fakeFetch([
        jsonResponse(409, { ok: false, code: "stale", error: "descartada" }),
        jsonResponse(200, { ok: true, applied: true }),
      ]),
    });
    expect(result.permanentFailures).toBe(1);
    expect(result.synced).toBe(1);
    const restantes = await listOps(store);
    expect(restantes).toHaveLength(1);
    expect(restantes[0].status).toBe("error");
    expect(restantes[0].lastErrorCode).toBe("stale");
  });

  it("401: interrompe drain e op volta a pending (transiente)", async () => {
    const { store, op } = await withLoteOp();
    const result = await drainQueue({
      store,
      isOnline: ONLINE,
      fetchImpl: fakeFetch([jsonResponse(401, { ok: false, code: "unauthorized", error: "x" })]),
    });
    expect(result.stopped).toBe("unauthorized");
    const restantes = await listOps(store);
    expect(restantes[0].id).toBe(op.id);
    expect(restantes[0].status).toBe("pending");
    expect(restantes[0].attempts).toBe(1);
  });

  it("500: transiente, interrompe, op volta a pending", async () => {
    const { store } = await withLoteOp();
    const result = await drainQueue({
      store,
      isOnline: ONLINE,
      fetchImpl: fakeFetch([jsonResponse(500, { ok: false, code: "server_error", error: "x" })]),
    });
    expect(result.stopped).toBe("transient");
    const restantes = await listOps(store);
    expect(restantes[0].status).toBe("pending");
  });

  it("network error: transiente, op volta a pending", async () => {
    const { store } = await withLoteOp();
    const result = await drainQueue({
      store,
      isOnline: ONLINE,
      fetchImpl: fakeFetch([new TypeError("Failed to fetch")]),
    });
    expect(result.stopped).toBe("transient");
    expect((await listOps(store))[0].status).toBe("pending");
  });

  it("op órfã em syncing (drain morto) é resetada e processada", async () => {
    const { store } = await withLoteOp("syncing");
    const result = await drainQueue({
      store,
      isOnline: ONLINE,
      fetchImpl: fakeFetch([jsonResponse(200, { ok: true, applied: true })]),
    });
    expect(result.synced).toBe(1);
    expect(await listOps(store)).toHaveLength(0);
  });

  it("erro permanente NÃO é reprocessado no drain automático", async () => {
    const store = createMemoryStore();
    const op = buildLoteStatusOp("00000000-0000-0000-0000-000000000011", "T-1", "valido", "");
    op.createdAt = "2026-08-15T10:00:00.000Z";
    op.status = "error";
    op.lastError = "descartada";
    await enqueueOp(store, op);
    const bodies: Array<Record<string, unknown>> = [];
    const result = await drainQueue({
      store,
      isOnline: ONLINE,
      fetchImpl: recordingFetch(
        fakeFetch([jsonResponse(200, { ok: true })]),
        bodies
      ),
    });
    expect(result.synced).toBe(0);
    expect(bodies).toHaveLength(0); // nenhum POST — error não é auto-retry
  });

  it("T-61.1: captura serverNow da resposta 200 e registra âncora de relógio", async () => {
    const { getClockOffsetMs, __resetClockForTests } = await import("../clock");
    __resetClockForTests();
    const { store } = await withLoteOp();
    // Server 90s adiantado em relação ao relógio local do teste.
    const fakeNow = Date.now();
    const dateNowSpy = vi.spyOn(Date, "now").mockReturnValue(fakeNow);
    try {
      await drainQueue({
        store,
        isOnline: ONLINE,
        fetchImpl: fakeFetch([
          jsonResponse(200, {
            ok: true,
            applied: true,
            serverNow: new Date(fakeNow + 90_000).toISOString(),
          }),
        ]),
      });
      expect(getClockOffsetMs()).toBe(90_000);
    } finally {
      dateNowSpy.mockRestore();
      __resetClockForTests();
    }
  });

  it("T-61.1: serverNow também capturado em resposta de ERRO permanente", async () => {
    const { getClockOffsetMs, __resetClockForTests } = await import("../clock");
    __resetClockForTests();
    const { store } = await withLoteOp();
    const fakeNow = Date.now();
    const dateNowSpy = vi.spyOn(Date, "now").mockReturnValue(fakeNow);
    try {
      await drainQueue({
        store,
        isOnline: ONLINE,
        fetchImpl: fakeFetch([
          jsonResponse(409, {
            ok: false,
            code: "stale",
            error: "descartada",
            serverNow: new Date(fakeNow - 45_000).toISOString(),
          }),
        ]),
      });
      expect(getClockOffsetMs()).toBe(-45_000);
    } finally {
      dateNowSpy.mockRestore();
      __resetClockForTests();
    }
  });
});

describe("toSyncRequest", () => {
  it("ensaio_campo_create: entries + trechoId + entidadeId + cpIds", () => {
    const fd = new FormData();
    fd.set("rodovia", "BR-116");
    fd.set("cp[0][cp_numero]", "CP-01");
    const op = buildEnsaioCampoOp(fd);
    const req = toSyncRequest(op) as Record<string, unknown>;
    expect(req.kind).toBe("ensaio_campo_create");
    expect(req.id).toBe(op.id);
    expect(req.trechoId).toBe((op.payload as { trechoId: string }).trechoId);
    expect(req.entidadeId).toBe((op.payload as { ensaioCampoId: string }).ensaioCampoId);
    expect(req.cpIds).toHaveLength(1);
  });

  it("0263: todo lançamento leva a hora em que foi feito no aparelho", () => {
    const op = buildEnsaioCampoOp(new FormData());
    expect((toSyncRequest(op) as Record<string, unknown>).registradoEm).toBe(op.createdAt);
  });

  it("lote_status_update: targetId + clientUpdatedAt = createdAt da op", () => {
    const op = buildLoteStatusOp("00000000-0000-0000-0000-000000000099", "T", "bloqueado", "motivo");
    const req = toSyncRequest(op) as Record<string, unknown>;
    expect(req.targetId).toBe("00000000-0000-0000-0000-000000000099");
    expect(req.novoStatus).toBe("bloqueado");
    expect(req.justificativa).toBe("motivo");
    expect(req.clientUpdatedAt).toBe(op.createdAt);
  });

  it("ponto_coleta_create: payload inteiro sob a chave pontoColeta — regressão do case faltante", () => {
    // Achado real: o switch em toSyncRequest não é exaustivamente checado
    // pelo TS (sem tipo de retorno explícito), então um case faltante não
    // vira erro de compilação — só um POST com body undefined em runtime.
    // Este teste é a rede de segurança pra esse padrão.
    const op = buildPontoColetaOp({
      jazidaId: "jazida-uuid",
      codigo: "PC-01",
      dataColeta: "2026-09-08",
      etapa: "etapa_1",
      campanha: "",
      tipoPonto: "",
      latitude: "-19.9",
      longitude: "-44.1",
      profundidadeM: "",
      nivelAguaM: "",
      observacao: "",
      capturadoLat: null,
      capturadoLng: null,
      camadas: [],
      evidenciasAmbientais: [],
    });
    const req = toSyncRequest(op) as Record<string, unknown>;
    expect(req).toBeDefined();
    expect(req.kind).toBe("ponto_coleta_create");
    expect((req.pontoColeta as { codigo: string }).codigo).toBe("PC-01");
  });
});
