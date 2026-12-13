/**
 * T-250 fatia 5 (DECISÃO-83, L27): saída de carga feita sem internet na fila offline. Duas etapas no
 * drain: 1) a saída (JSON em /api/sync → fn_sync_saida); 2) as 3 fotos (multipart em
 * /api/sync/saida-fotos). Entre as duas a op guarda `sincronizada`, e a próxima tentativa só manda as fotos.
 */
import { describe, it, expect } from "vitest";
import { drainQueue, toSyncRequest } from "../sync";
import { createMemoryStore } from "../db";
import { avisoDescarte, buildSaidaOp, enqueueOp, listOps, marcarEnvioMotorista } from "../queue";
import type { SaidaCreatePayload } from "../protocol";

const ONLINE = () => true;
const jpeg = (n: string) => new Blob([new Uint8Array([0xff, 0xd8, 0xff, n.length])], { type: "image/jpeg" });

function entrada(): Omit<SaidaCreatePayload, "sincronizada" | "envioMotoristaPendente"> {
  return {
    usinaId: "u-1",
    motoristaWhatsapp: "5571999998888",
    fotos: { termometro: jpeg("t"), caminhao: jpeg("ce") },
    dados: {
      saida_id: "11111111-1111-4111-8111-111111111111", lote_id: "11111111-1111-4111-8111-111111111112",
      caminhao_id: "11111111-1111-4111-8111-111111111113", obra_id: "11111111-1111-4111-8111-111111111114",
      termometro_id: "11111111-1111-4111-8111-111111111115", rodovia: "BR-116", km: "410,5", sentido: "norte",
      faixa: "faixa_a", peso_t: "18", temperatura_c: "160", ticket_balanca: "TK-1", codigo: "FFNA-AA2C",
      data_hora: "2026-12-01T12:00:00.000Z", gps: null, copia_desatualizada: false,
    },
    ticket: {
      codigo: "FFNA-AA2C", status: "emitida", dataHora: "2026-12-01T12:00:00.000Z", placa: "ABC1D23", pesoT: 18,
      temperaturaC: 160, ticketBalanca: "TK-1", lote: "USI01-20261201-001", usina: "Usina", traco: "DOS-1",
      cliente: "", obra: "Obra 1", rodovia: "BR-116", km: 410.5, sentido: "norte", faixa: "faixa_a",
      retencaoDestino: null, retencaoEncerrada: false, localizacao: null, localizacaoImprecisa: false, fotosPendentes: true,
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

describe("buildSaidaOp / toSyncRequest", () => {
  it("monta a op saida_create com resumo e o corpo do /api/sync SEM as fotos", () => {
    const op = buildSaidaOp(entrada());
    expect(op.kind).toBe("saida_create");
    expect(op.summary).toMatch(/FFNA-AA2C/);
    expect(op.summary).toMatch(/ABC1D23|ABC-1D23/);
    const corpo = toSyncRequest(op) as Record<string, unknown>;
    expect(corpo).toMatchObject({ id: op.id, kind: "saida_create", saida: { codigo: "FFNA-AA2C", saida_id: entrada().dados.saida_id } });
    expect(JSON.stringify(corpo)).not.toMatch(/fotos|ticket"/);
  });
});

describe("drainQueue — saida_create", () => {
  it("T-260 (D14): saída antiga na fila, gravada com a foto original, sobe sem ela", async () => {
    const store = createMemoryStore();
    const antiga = entrada();
    await enqueueOp(store, buildSaidaOp({ ...antiga, fotos: { ...antiga.fotos, caminhaoOriginal: jpeg("co") } }));
    const chamadas: Chamada[] = [];
    const r = await drainQueue({
      store, isOnline: ONLINE,
      fetchImpl: fetchProgramado([json(200, { ok: true, saidaId: "s" }), json(200, { ok: true })], chamadas),
    });
    expect(r.synced).toBe(1);
    const fd = chamadas[1].init?.body as FormData;
    expect(fd.get("foto_caminhao")).toBeInstanceOf(Blob);
    expect(fd.get("foto_caminhao_original")).toBeNull();
  });

  it("manda a saída, depois as 2 fotos (multipart) e só então tira da fila", async () => {
    const store = createMemoryStore();
    await enqueueOp(store, buildSaidaOp(entrada()));
    const chamadas: Chamada[] = [];
    const r = await drainQueue({
      store, isOnline: ONLINE,
      fetchImpl: fetchProgramado([json(200, { ok: true, saidaId: "s" }), json(200, { ok: true })], chamadas),
    });
    expect(r.synced).toBe(1);
    expect(await listOps(store)).toHaveLength(0);
    expect(chamadas.map((c) => c.url)).toEqual(["/api/sync", "/api/sync/saida-fotos"]);
    const fd = chamadas[1].init?.body as FormData;
    expect(fd.get("saida_id")).toBe(entrada().dados.saida_id);
    for (const campo of ["foto_termometro", "foto_caminhao"]) expect(fd.get(campo)).toBeInstanceOf(Blob);
    expect(fd.get("foto_caminhao_original")).toBeNull();
  });

  it("fotos falharam (rede): a saída fica marcada como sincronizada e a próxima vez só sobe as fotos", async () => {
    const store = createMemoryStore();
    await enqueueOp(store, buildSaidaOp(entrada()));
    const c1: Chamada[] = [];
    const r1 = await drainQueue({ store, isOnline: ONLINE, fetchImpl: fetchProgramado([json(200, { ok: true }), new TypeError("rede")], c1) });
    expect(r1.stopped).toBe("transient");
    const [op] = await listOps(store);
    expect(op.status).toBe("pending");
    expect((op.payload as SaidaCreatePayload).sincronizada).toBe(true);
    const c2: Chamada[] = [];
    const r2 = await drainQueue({ store, isOnline: ONLINE, fetchImpl: fetchProgramado([json(200, { ok: true })], c2) });
    expect(r2.synced).toBe(1);
    expect(c2.map((c) => c.url)).toEqual(["/api/sync/saida-fotos"]);
  });

  it("saída recusada de vez (403): erro permanente na fila, fotos não sobem", async () => {
    const store = createMemoryStore();
    await enqueueOp(store, buildSaidaOp(entrada()));
    const chamadas: Chamada[] = [];
    const r = await drainQueue({
      store, isOnline: ONLINE,
      fetchImpl: fetchProgramado([json(403, { ok: false, code: "forbidden", error: "Sem permissão" })], chamadas),
    });
    expect(r.permanentFailures).toBe(1);
    expect(chamadas).toHaveLength(1);
    const [op] = await listOps(store);
    expect(op.status).toBe("error");
  });

  it("5b: dados já no servidor e as fotos voltam 4xx: NÃO vira 'recusada' — fica pendente para tentar de novo", async () => {
    const store = createMemoryStore();
    await enqueueOp(store, buildSaidaOp(entrada()));
    const r = await drainQueue({
      store, isOnline: ONLINE,
      fetchImpl: fetchProgramado([json(200, { ok: true }), json(400, { ok: false, code: "validation", error: "foto" })], []),
    });
    expect(r.permanentFailures).toBe(0);
    const [op] = await listOps(store);
    expect(op.status).toBe("pending");
    expect((op.payload as SaidaCreatePayload).sincronizada).toBe(true);
  });

  it("5b: descartar saída já no servidor exige confirmação que avisa a perda das fotos", () => {
    const op = buildSaidaOp(entrada());
    expect(avisoDescarte(op)).toBeNull();
    expect(avisoDescarte({ ...op, payload: { ...(op.payload as SaidaCreatePayload), sincronizada: true } })).toMatch(/fotos.*perdidas|apaga as fotos/i);
  });

  it("marcarEnvioMotorista guarda o pedido de envio feito sem sinal", async () => {
    const store = createMemoryStore();
    const op = buildSaidaOp(entrada());
    await enqueueOp(store, op);
    await marcarEnvioMotorista(store, op.id, true);
    const [salva] = await listOps(store);
    expect((salva.payload as SaidaCreatePayload).envioMotoristaPendente).toBe(true);
  });
});
