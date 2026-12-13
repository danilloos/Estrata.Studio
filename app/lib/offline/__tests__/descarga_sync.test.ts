/**
 * T-250 fatia 6 (DECISÃO-90): descarga feita sem internet na fila offline. Duas etapas, como a saída:
 * 1) a descarga (JSON em /api/sync → fn_sync_descarga); 2) as 2 fotos (termômetro e descarga estampada) em
 * multipart em /api/sync/descarga-fotos. Entre as duas a op guarda `sincronizada`.
 */
import { describe, it, expect } from "vitest";
import { drainQueue, toSyncRequest } from "../sync";
import { createMemoryStore } from "../db";
import { avisoDescarte, buildDescargaOp, enqueueOp, listOps } from "../queue";
import { SYNC_BODY_SCHEMA, origemPorUsuario, type DescargaCreatePayload } from "../protocol";

const ONLINE = () => true;
const jpeg = (n: string) => new Blob([new Uint8Array([0xff, 0xd8, 0xff, n.length])], { type: "image/jpeg" });

function entrada(): Omit<DescargaCreatePayload, "sincronizada"> {
  return {
    fotos: { termometro: jpeg("t"), descarga: jpeg("d") },
    resumo: { placa: "ABC1D23", obra: "Obra 1" },
    dados: {
      descarga_id: "11111111-1111-4111-8111-111111111111",
      obra_id: "11111111-1111-4111-8111-111111111114",
      codigo: "K7M2-Q9T6", rodovia: "BR-116", km: "410,05", faixa: "faixa_a", temperatura_c: "152",
      termometro_id: "11111111-1111-4111-8111-111111111115",
      aplicacao_id: "11111111-1111-4111-8111-111111111116",
      aplicacao_nova: { trecho_id: "11111111-1111-4111-8111-111111111117", motivo: "manutencao_corretiva", espessura_mm: "50" },
      data_hora: "2026-12-01T12:00:00.000Z", gps: null,
    },
  };
}

type Chamada = { url: string; init?: RequestInit };
function fetchProgramado(respostas: (Response | Error)[], chamadas: Chamada[]): typeof fetch {
  return (async (url: RequestInfo | URL, init?: RequestInit) => {
    chamadas.push({ url: String(url), init });
    const r = respostas.shift();
    if (r instanceof Error) throw r;
    if (!r) throw new Error("sem resposta programada");
    return r;
  }) as unknown as typeof fetch;
}
const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });

describe("buildDescargaOp / toSyncRequest", () => {
  it("monta a op descarga_create com resumo; o corpo do /api/sync vai SEM as fotos e passa no schema", () => {
    const op = buildDescargaOp(entrada());
    expect(op.kind).toBe("descarga_create");
    expect(op.summary).toMatch(/K7M2-Q9T6/);
    const corpo = toSyncRequest(op) as Record<string, unknown>;
    expect(corpo).toMatchObject({ id: op.id, kind: "descarga_create", descarga: { codigo: "K7M2-Q9T6" } });
    expect(JSON.stringify(corpo)).not.toMatch(/fotos/);
    expect(SYNC_BODY_SCHEMA.safeParse(corpo).success).toBe(true);
  });
  it("6b: manda o horário em que entrou na fila (clientUpdatedAt = createdAt) para a regra das 24 h", () => {
    const op = buildDescargaOp(entrada());
    expect(toSyncRequest(op)).toMatchObject({ clientUpdatedAt: op.createdAt });
  });
  it("a descarga é da obra (origem pela obra ativa, não só pelo usuário)", () => {
    expect(origemPorUsuario("descarga_create")).toBe(false);
  });
});

describe("drainQueue — descarga_create", () => {
  it("manda a descarga, depois as 2 fotos (multipart) e só então tira da fila", async () => {
    const store = createMemoryStore();
    await enqueueOp(store, buildDescargaOp(entrada()));
    const chamadas: Chamada[] = [];
    const r = await drainQueue({
      store, isOnline: ONLINE,
      fetchImpl: fetchProgramado([json(200, { ok: true }), json(200, { ok: true })], chamadas),
    });
    expect(r.synced).toBe(1);
    expect(await listOps(store)).toHaveLength(0);
    expect(chamadas.map((c) => c.url)).toEqual(["/api/sync", "/api/sync/descarga-fotos"]);
    const fd = chamadas[1].init?.body as FormData;
    expect(fd.get("descarga_id")).toBe(entrada().dados.descarga_id);
    for (const campo of ["foto_termometro", "foto_descarga"]) expect(fd.get(campo)).toBeInstanceOf(Blob);
  });

  it("carga ainda não sincronizada (503): fica pendente; fotos não sobem", async () => {
    const store = createMemoryStore();
    await enqueueOp(store, buildDescargaOp(entrada()));
    const chamadas: Chamada[] = [];
    const r = await drainQueue({
      store, isOnline: ONLINE,
      fetchImpl: fetchProgramado([json(503, { ok: false, code: "server_error", error: "Carga ainda não sincronizada" })], chamadas),
    });
    expect(r.stopped).toBe("transient");
    expect(chamadas).toHaveLength(1);
    const [op] = await listOps(store);
    expect(op.status).toBe("pending");
    expect((op.payload as DescargaCreatePayload).sincronizada).toBeFalsy();
  });

  it("6c: A esperando a carga (503 'aguardando') + B e C válidas → B e C sobem; A fica pendente com tentativa", async () => {
    const store = createMemoryStore();
    const a = buildDescargaOp(entrada());
    const b = buildDescargaOp({ ...entrada(), dados: { ...entrada().dados, descarga_id: "22222222-2222-4222-8222-222222222222" } });
    const c = buildDescargaOp({ ...entrada(), dados: { ...entrada().dados, descarga_id: "33333333-3333-4333-8333-333333333333" } });
    for (const op of [a, b, c]) await enqueueOp(store, op);
    // Responde pela descarga (a ordem da fila no mesmo milissegundo não é fixa): A espera a carga; B e C sobem.
    const fetchImpl = (async (url: RequestInfo | URL, init?: RequestInit) => {
      if (String(url) === "/api/sync" && String(init?.body).includes((a.payload as DescargaCreatePayload).dados.descarga_id)) {
        return json(503, { ok: false, code: "aguardando", error: "Carga ainda não sincronizada" });
      }
      return json(200, { ok: true });
    }) as unknown as typeof fetch;
    const r = await drainQueue({ store, isOnline: ONLINE, fetchImpl });
    expect(r.synced).toBe(2);
    expect(r.stopped).toBeUndefined();
    const resto = await listOps(store);
    expect(resto.map((o) => o.id)).toEqual([a.id]);
    expect(resto[0].status).toBe("pending");
    expect(resto[0].attempts).toBe(1);
  });

  it("dados no servidor e fotos com 4xx: continua pendente (não vira recusa) e o descarte avisa a perda das fotos", async () => {
    const store = createMemoryStore();
    await enqueueOp(store, buildDescargaOp(entrada()));
    await drainQueue({
      store, isOnline: ONLINE,
      fetchImpl: fetchProgramado([json(200, { ok: true }), json(400, { ok: false, code: "validation", error: "foto" })], []),
    });
    const [op] = await listOps(store);
    expect(op.status).toBe("pending");
    expect((op.payload as DescargaCreatePayload).sincronizada).toBe(true);
    expect(avisoDescarte(op)).toMatch(/fotos/);
  });
});
