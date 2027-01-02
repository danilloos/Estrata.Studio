/**
 * T-214 B-01 — o `/api/sync` recusa operação feita em outra obra ou por outro
 * usuário (segunda barreira; o drain do cliente já não as envia).
 */
import { beforeEach, describe, expect, it, vi } from "vitest";

const OBRA_COOKIE = "00000000-0000-0000-0000-00000000000a";
const OBRA_OUTRA = "00000000-0000-0000-0000-00000000000b";
const USER = "00000000-0000-0000-0000-000000000001";
const USER_OUTRO = "00000000-0000-0000-0000-000000000002";

const h = vi.hoisted(() => ({
  from: vi.fn(),
  momentos: [] as (string | undefined)[],
  // `user_has_obra` precisa de `true`; as demais RPCs podem ser trocadas por teste (T-272 F8).
  rpcOutras: vi.fn(async (_nome?: string, _args?: unknown): Promise<{ data: unknown; error: unknown }> => ({
    data: true,
    error: null,
  })),
}));

vi.mock("@/lib/rate-limit", () => ({ estourouLimite: () => false, respostaRateLimit: vi.fn() }));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("next/headers", () => ({
  cookies: async () => ({ get: () => ({ value: OBRA_COOKIE }) }),
}));
vi.mock("@/lib/supabase-server", () => ({
  comMomentoDoRegistro: (iso: string | undefined, fazer: () => Promise<unknown>) => (h.momentos.push(iso), fazer()),
  createServerClient: async () => ({
    auth: { getUser: async () => ({ data: { user: { id: USER } } }) },
    rpc: async (nome: string, args: unknown) =>
      nome === "user_has_obra" ? { data: true, error: null } : h.rpcOutras(nome, args),
    from: h.from,
  }),
}));

import { POST } from "../route";

function corpo(extra: Record<string, unknown>) {
  return {
    id: "00000000-0000-0000-0000-0000000000f1",
    kind: "lote_status_update",
    targetId: "00000000-0000-0000-0000-000000000011",
    novoStatus: "valido",
    justificativa: "",
    clientUpdatedAt: "2026-11-19T10:00:00.000Z",
    ...extra,
  };
}

async function enviar(body: unknown) {
  const req = new Request("http://localhost/api/sync", { method: "POST", body: JSON.stringify(body) });
  const res = await POST(req as never);
  return { status: res.status, json: (await res.json()) as { ok: boolean; code?: string; error?: string } };
}

describe("POST /api/sync — origem da operação (B-01)", () => {
  beforeEach(() => h.from.mockReset());

  it("recusa operação feita em outra obra, sem gravar nada", async () => {
    const r = await enviar(corpo({ origemObraId: OBRA_OUTRA, origemUserId: USER }));
    expect(r.status).toBe(409);
    expect(r.json.code).toBe("origem_divergente");
    expect(r.json.error).toMatch(/outra obra/i);
    expect(h.from).not.toHaveBeenCalled();
  });

  it("recusa operação feita por outro usuário neste aparelho, sem gravar nada", async () => {
    const r = await enviar(corpo({ origemObraId: OBRA_COOKIE, origemUserId: USER_OUTRO }));
    expect(r.status).toBe(409);
    expect(r.json.code).toBe("origem_divergente");
    expect(r.json.error).toMatch(/outro usuário/i);
    expect(h.from).not.toHaveBeenCalled();
  });

  it("aceita origem igual à sessão (não recusa por origem)", async () => {
    const r = await enviar(corpo({ origemObraId: OBRA_COOKIE, origemUserId: USER })).catch(() => null);
    expect(r?.json.error ?? "").not.toMatch(/outra obra|outro usuário/i);
  });
});

// ----------------------------------------------------------------------------
// T-272 F8: trava de período de medição (PM001/PM002/PM003) no replay offline
// ----------------------------------------------------------------------------

const P1 = "11111111-1111-1111-1111-111111111111";

function corpoAplicacao(extra: Record<string, string> = {}) {
  return {
    id: "00000000-0000-0000-0000-0000000000f2",
    kind: "aplicacao_create",
    trechoId: "00000000-0000-0000-0000-0000000000a1",
    entidadeId: "00000000-0000-0000-0000-0000000000a2",
    entries: {
      rodovia: "BR-116",
      km_inicial: "1",
      km_final: "2",
      sentido: "crescente",
      pista: "principal",
      faixa: "faixa_a",
      latitude: "-23",
      longitude: "-46",
      data_aplicacao: "2026-11-10",
      motivo_aplicacao: "manutencao_corretiva",
      espessura_mm: "50",
      area_m2: "10",
      quantidade_t: "2",
      ...extra,
    },
  };
}

type RespErro = { ok: boolean; code?: string; error?: string };

describe("POST /api/sync — trava de período (T-272 F8)", () => {
  beforeEach(() => h.rpcOutras.mockReset());

  it("manda periodo_medicao_id no payload da aplicação", async () => {
    h.rpcOutras.mockResolvedValue({ data: { inserted: true }, error: null });
    await enviar(corpoAplicacao({ periodo_medicao_id: P1 }));
    const [nome, args] = h.rpcOutras.mock.calls[0] as unknown as [string, { p_payload: { aplicacao: Record<string, unknown> } }];
    expect(nome).toBe("fn_sync_aplicacao_cbuq");
    expect(args.p_payload.aplicacao.periodo_medicao_id).toBe(P1);
  });

  it("sem escolha, manda período vazio (o banco decide)", async () => {
    h.rpcOutras.mockResolvedValue({ data: { inserted: true }, error: null });
    await enviar(corpoAplicacao());
    const [, args] = h.rpcOutras.mock.calls[0] as unknown as [string, { p_payload: { aplicacao: Record<string, unknown> } }];
    expect(args.p_payload.aplicacao.periodo_medicao_id).toBe("");
  });

  it("PM001 na aplicação: 400 validation que manda reabrir e manter na fila", async () => {
    h.rpcOutras.mockResolvedValue({ data: null, error: { code: "PM001", message: "x" } });
    const r = await enviar(corpoAplicacao());
    expect(r.status).toBe(400);
    expect(r.json.code).toBe("validation");
    expect(r.json.error).toMatch(/não está aberto/i);
    expect(r.json.error).toMatch(/Tentar de novo/);
  });

  it("0263: obra parada (OB001): 400 validation, o lançamento continua na fila", async () => {
    h.rpcOutras.mockResolvedValue({ data: null, error: { code: "OB001", message: "x" } });
    const r = await enviar(corpoAplicacao());
    expect(r.status).toBe(400);
    expect(r.json.code).toBe("validation");
    expect(r.json.error).toMatch(/pausada ou encerrada/i);
    expect(r.json.error).toMatch(/Tentar de novo/);
  });

  it("0263: a hora em que o lançamento foi feito acompanha a gravação; pendência antiga, sem hora, passa", async () => {
    h.rpcOutras.mockResolvedValue({ data: { inserted: true }, error: null });
    h.momentos.length = 0;
    await enviar({ ...corpoAplicacao(), registradoEm: "2026-12-30T10:00:00.000Z" });
    expect((await enviar(corpoAplicacao())).status).toBe(200);
    expect(h.momentos).toEqual(["2026-12-30T10:00:00.000Z", undefined]);
  });

  it("PM003 na aplicação: 400 validation pedindo o período", async () => {
    h.rpcOutras.mockResolvedValue({ data: null, error: { code: "PM003", message: "x" } });
    const r = await enviar(corpoAplicacao());
    expect(r.status).toBe(400);
    expect(r.json.code).toBe("validation");
    expect(r.json.error).toMatch(/mais de um período/i);
  });

  it("PM002 no fechamento do período (periodo_status_update): 400 validation com a frase própria", async () => {
    h.rpcOutras.mockResolvedValue({ data: null, error: { code: "PM002", message: "x" } });
    const r = (await enviar(
      corpo({ kind: "periodo_status_update", novoStatus: "em_fechamento" })
    )) as { status: number; json: RespErro };
    expect(r.status).toBe(400);
    expect(r.json.code).toBe("validation");
    expect(r.json.error).toMatch(/sem área/i);
  });

  // GUARDA de formato, não prova da regra: quem decide se a pessoa vê valor é o banco (`fn_sync_status_update`, 0271;
  // prova no teste SQL de isolamento). A rota só não pode inventar 0 nem deixar a chave sumir quando o valor vem nulo ou ausente.
  it.each([
    ["nulo", null],
    ["ausente", undefined],
  ])("guarda: valor_acumulado %s na resposta do banco sai como valorAcumulado nulo, nunca 0", async (_nome, valor) => {
    h.rpcOutras.mockResolvedValue({
      data: { applied: true, current_status: "em_fechamento", previous_status: "aberto", valor_acumulado: valor },
      error: null,
    });
    const r = (await enviar(corpo({ kind: "periodo_status_update", novoStatus: "em_fechamento" }))) as {
      status: number;
      json: { ok: boolean; valorAcumulado?: number | null };
    };
    expect(r.status).toBe(200);
    expect(r.json.ok).toBe(true);
    expect(r.json).toHaveProperty("valorAcumulado", null);
  });

  it("resposta de sincronização para gestor: o valor passa como veio", async () => {
    h.rpcOutras.mockResolvedValue({
      data: { applied: true, current_status: "fechado", previous_status: "em_fechamento", valor_acumulado: 321.5 },
      error: null,
    });
    const r = (await enviar(corpo({ kind: "periodo_status_update", novoStatus: "fechado", justificativa: "Produção medida e conferida." }))) as {
      status: number;
      json: { valorAcumulado?: number | null };
    };
    expect(r.json.valorAcumulado).toBe(321.5);
  });
});
