/**
 * T-214 B-01 / B-02 — origem da operação offline e logout sem perder a fila.
 *
 * B-01: a operação offline não guardava obra nem usuário de origem; o
 * `/api/sync` gravava na obra ativa do MOMENTO do envio. Agora cada op leva
 * `origem` (carimbada no enqueue) e o drain só envia as do contexto atual.
 *
 * B-02: logout manual e por inatividade apagavam a fila inteira, inclusive o
 * que não tinha sido enviado. Agora o manual pede confirmação e o de
 * inatividade mantém as ops carimbadas.
 */

import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/logout", () => ({ logoutAction: vi.fn(), registrarDescarteAction: vi.fn() }));
import { createMemoryStore, limparAoExpirarSessao } from "../db";
import { buildLoteStatusOp, enqueueOp, listOps } from "../queue";
import { drainQueue, toSyncRequest } from "../sync";
import { definirOrigemOffline, pertenceAoContexto } from "../origem";
import { sairComFilaProtegida } from "../logout";
import type { OfflineOp } from "../protocol";

const OBRA_A = "00000000-0000-0000-0000-00000000000a";
const OBRA_B = "00000000-0000-0000-0000-00000000000b";
const USER_1 = "00000000-0000-0000-0000-000000000001";
const USER_2 = "00000000-0000-0000-0000-000000000002";

function op(origem?: OfflineOp["origem"], status: OfflineOp["status"] = "pending"): OfflineOp {
  const o = buildLoteStatusOp("00000000-0000-0000-0000-000000000011", "T-1", "valido", "");
  return { ...o, origem, status };
}

function okFetch(bodies: Array<Record<string, unknown>>): typeof fetch {
  return (async (_input: RequestInfo | URL, init?: RequestInit) => {
    if (init?.body) bodies.push(JSON.parse(String(init.body)));
    return new Response(JSON.stringify({ ok: true }), { status: 200 });
  }) as unknown as typeof fetch;
}

afterEach(() => definirOrigemOffline(null));

describe("5b — saída de carga: o contexto é o usuário, não a obra ativa", () => {
  it("saida_create feita na obra A sai mesmo com a obra B ativa (mesmo usuário); de outro usuário, não", () => {
    const saida = { kind: "saida_create" as const, origem: { obraId: OBRA_A, userId: USER_1 } };
    expect(pertenceAoContexto(saida, { obraId: OBRA_B, userId: USER_1 })).toBe(true);
    expect(pertenceAoContexto(saida, { obraId: OBRA_A, userId: USER_2 })).toBe(false);
    // os outros kinds continuam presos à obra
    expect(pertenceAoContexto({ kind: "lote_status_update", origem: { obraId: OBRA_A, userId: USER_1 } }, { obraId: OBRA_B, userId: USER_1 })).toBe(false);
  });
});

describe("B-01 — origem da operação", () => {
  it("enqueueOp carimba a obra e o usuário do contexto atual", async () => {
    definirOrigemOffline({ obraId: OBRA_A, userId: USER_1 });
    const store = createMemoryStore();
    await enqueueOp(store, op());
    const [salva] = await listOps(store);
    expect(salva.origem).toEqual({ obraId: OBRA_A, userId: USER_1 });
  });

  it("enqueueOp não troca uma origem já carimbada", async () => {
    definirOrigemOffline({ obraId: OBRA_B, userId: USER_2 });
    const store = createMemoryStore();
    await enqueueOp(store, op({ obraId: OBRA_A, userId: USER_1 }));
    const [salva] = await listOps(store);
    expect(salva.origem).toEqual({ obraId: OBRA_A, userId: USER_1 });
  });

  it("toSyncRequest envia a origem ao servidor", () => {
    const req = toSyncRequest(op({ obraId: OBRA_A, userId: USER_1 }));
    expect(req).toMatchObject({ origemObraId: OBRA_A, origemUserId: USER_1 });
  });

  it("drain envia só as ops da obra e do usuário atuais; as outras ficam pendentes", async () => {
    const daObraA = op({ obraId: OBRA_A, userId: USER_1 });
    const daObraB = op({ obraId: OBRA_B, userId: USER_1 });
    const deOutroUsuario = op({ obraId: OBRA_A, userId: USER_2 });
    const store = createMemoryStore([daObraA, daObraB, deOutroUsuario]);
    const bodies: Array<Record<string, unknown>> = [];

    const r = await drainQueue({
      store,
      fetchImpl: okFetch(bodies),
      isOnline: () => true,
      origemAtual: { obraId: OBRA_A, userId: USER_1 },
    });

    expect(bodies.map((b) => b.id)).toEqual([daObraA.id]);
    expect(r.synced).toBe(1);
    const restantes = await listOps(store);
    expect(restantes.map((o) => o.id).sort()).toEqual([daObraB.id, deOutroUsuario.id].sort());
    expect(restantes.every((o) => o.status === "pending")).toBe(true);
  });

  it("drain envia op antiga sem origem (fila de antes da correção)", async () => {
    const antiga = op(undefined);
    const store = createMemoryStore([antiga]);
    const bodies: Array<Record<string, unknown>> = [];
    await drainQueue({
      store,
      fetchImpl: okFetch(bodies),
      isOnline: () => true,
      origemAtual: { obraId: OBRA_A, userId: USER_1 },
    });
    expect(bodies.map((b) => b.id)).toEqual([antiga.id]);
  });
});

function ui(digitado: string | null = null) {
  return {
    avisar: vi.fn(),
    pedirDescarte: vi.fn(() => digitado),
    registrarDescarte: vi.fn(async () => undefined),
  };
}

describe("B-02 / T-262 — logout manual não apaga registro sem proteção", () => {
  it("registro pendente BLOQUEIA o logout: avisa, não sai e não apaga", async () => {
    const store = createMemoryStore([op({ obraId: OBRA_A, userId: USER_1 })]);
    const u = ui();
    const sair = await sairComFilaProtegida(u, store);
    expect(u.avisar).toHaveBeenCalledWith("1 registro ainda não foi enviado. Conecte-se à internet e espere o envio para sair.");
    expect(sair).toBe(false);
    expect(u.pedirDescarte).not.toHaveBeenCalled();
    expect(await listOps(store)).toHaveLength(1);
  });

  it("registro enviando também bloqueia", async () => {
    const store = createMemoryStore([op(undefined, "syncing")]);
    const u = ui();
    expect(await sairComFilaProtegida(u, store)).toBe(false);
    expect(u.avisar).toHaveBeenCalled();
  });

  it("pendente + erro: bloqueia pelo pendente, sem pedir descarte", async () => {
    const store = createMemoryStore([op(undefined, "pending"), op(undefined, "error")]);
    const u = ui("DESCARTAR");
    expect(await sairComFilaProtegida(u, store)).toBe(false);
    expect(u.pedirDescarte).not.toHaveBeenCalled();
    expect(await listOps(store)).toHaveLength(2);
  });

  it("erro permanente: digitar DESCARTAR registra no servidor e apaga", async () => {
    const store = createMemoryStore([op(undefined, "error")]);
    const [kind] = await listOpsKinds(store);
    const u = ui("DESCARTAR");
    expect(await sairComFilaProtegida(u, store)).toBe(true);
    expect(u.registrarDescarte).toHaveBeenCalledWith({ total: 1, tipos: { [kind]: 1 } });
    expect(await listOps(store)).toHaveLength(0);
  });

  it("erro permanente: outra palavra ou cancelar não sai nem apaga", async () => {
    const store = createMemoryStore([op(undefined, "error")]);
    expect(await sairComFilaProtegida(ui("descartar?"), store)).toBe(false);
    expect(await sairComFilaProtegida(ui(null), store)).toBe(false);
    expect(await listOps(store)).toHaveLength(1);
  });

  it("sem internet: avisa e não sai nem apaga, mesmo com DESCARTAR (T259v D4)", async () => {
    const store = createMemoryStore([op(undefined, "error")]);
    const u = { ...ui("DESCARTAR"), online: () => false };
    expect(await sairComFilaProtegida(u, store)).toBe(false);
    expect(u.avisar).toHaveBeenCalledWith("Sem internet. Conecte-se para sair da conta.");
    expect(u.pedirDescarte).not.toHaveBeenCalled();
    expect(await listOps(store)).toHaveLength(1);
  });

  it("logout manual sem nada pendente não pergunta nem avisa", async () => {
    const store = createMemoryStore();
    const u = ui();
    expect(await sairComFilaProtegida(u, store)).toBe(true);
    expect(u.avisar).not.toHaveBeenCalled();
    expect(u.pedirDescarte).not.toHaveBeenCalled();
  });

  it("logout por inatividade mantém as ops carimbadas e tira só as sem origem", async () => {
    const carimbada = op({ obraId: OBRA_A, userId: USER_1 });
    const semOrigem = op(undefined);
    const store = createMemoryStore([carimbada, semOrigem]);
    await limparAoExpirarSessao(store);
    expect((await listOps(store)).map((o) => o.id)).toEqual([carimbada.id]);
  });
});

async function listOpsKinds(store: Parameters<typeof listOps>[0]) {
  return (await listOps(store)).map((o) => o.kind as string);
}

describe("T-214 — ajustes da revisão", () => {
  it("logout manual conta e apaga só os registros de quem sai", async () => {
    definirOrigemOffline({ obraId: OBRA_A, userId: USER_1 });
    const meu = op({ obraId: OBRA_A, userId: USER_1 }, "error");
    const deOutro = op({ obraId: OBRA_A, userId: USER_2 });
    const store = createMemoryStore([meu, deOutro]);
    const u = ui("DESCARTAR");
    expect(await sairComFilaProtegida(u, store)).toBe(true);
    expect(u.registrarDescarte).toHaveBeenCalledWith(expect.objectContaining({ total: 1 }));
    expect((await listOps(store)).map((o) => o.id)).toEqual([deOutro.id]);
  });

  it("recusa por origem divergente (409) deixa o registro pendente, sem erro", async () => {
    const o = op({ obraId: OBRA_A, userId: USER_1 });
    const store = createMemoryStore([o]);
    const fetchImpl = (async () =>
      new Response(JSON.stringify({ ok: false, code: "origem_divergente", error: "x" }), { status: 409 })) as unknown as typeof fetch;
    await drainQueue({ store, fetchImpl, isOnline: () => true, origemAtual: { obraId: OBRA_A, userId: USER_1 } });
    const [depois] = await listOps(store);
    expect(depois.status).toBe("pending");
    expect(depois.lastErrorCode).toBeUndefined();
  });
});
