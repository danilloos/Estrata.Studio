import { describe, it, expect, vi, beforeEach } from "vitest";

type QueryResult = { data: unknown; error: unknown };

function makeChain(result: QueryResult) {
  const chain: Record<string, unknown> = {
    data: result.data,
    error: result.error,
    eq: () => chain,
    is: () => chain,
    order: () => chain,
    select: () => chain,
    maybeSingle: () => Promise.resolve(result),
    single: () => Promise.resolve(result),
    update: () => chain,
    delete: () => Promise.resolve(result),
  };
  return chain as never;
}

function buildSupabase(fromResults: Record<string, QueryResult>) {
  return {
    from: (table: string) => {
      const result = fromResults[table] ?? { data: null, error: null };
      const chain = makeChain(result) as Record<string, unknown>;
      const insertChain = {
        ...(makeChain(result) as Record<string, unknown>),
        select: () => makeChain(result),
      };
      return { ...chain, insert: () => insertChain };
    },
  };
}

let supabaseMock: ReturnType<typeof buildSupabase>;
const requireUserMock = vi.fn();

vi.mock("@/lib/supabase-server", () => ({
  createServerClient: async () => supabaseMock,
}));
vi.mock("@/lib/auth", () => ({
  requireUser: async () => requireUserMock(),
}));

import { getGateEfetivo, salvarGateRegra } from "../queries";

const TENANT_ID = "tenant-1";
const USER_ID = "user-1";
const OBRA_1 = "00000000-0000-0000-0000-00000000a100";

beforeEach(() => {
  requireUserMock.mockReset();
  requireUserMock.mockResolvedValue({ id: USER_ID });
});

describe("getGateEfetivo — cascata com fallback pro default do domínio", () => {
  it("sem config → default hardcoded", async () => {
    supabaseMock = buildSupabase({ gate_regra: { data: [], error: null } });
    expect(await getGateEfetivo(OBRA_1, "bloquear_lote")).toEqual({
      exigeGestor: false,
      exigeJustificativa: true,
    });
  });

  it("override da obra vence default do tenant", async () => {
    supabaseMock = buildSupabase({
      gate_regra: {
        data: [
          { gate_code: "aprovar_dosagem", obra_id: null, exige_gestor: true, exige_justificativa: false },
          { gate_code: "aprovar_dosagem", obra_id: OBRA_1, exige_gestor: false, exige_justificativa: true },
        ],
        error: null,
      },
    });
    expect(await getGateEfetivo(OBRA_1, "aprovar_dosagem")).toEqual({
      exigeGestor: false,
      exigeJustificativa: true,
    });
  });
});

describe("salvarGateRegra — select-then-branch", () => {
  it("rejeita gate_code inválido sem tocar o banco", async () => {
    supabaseMock = buildSupabase({});
    const r = await salvarGateRegra({
      obraId: null,
      gateCode: "invalido",
      exigeGestor: true,
      exigeJustificativa: true,
    });
    expect(r.ok).toBe(false);
  });

  it("salva no escopo default do tenant (obraId null)", async () => {
    supabaseMock = buildSupabase({
      app_user: { data: { tenant_id: TENANT_ID }, error: null },
      gate_regra: { data: { id: "gate-1" }, error: null },
    });
    const r = await salvarGateRegra({
      obraId: null,
      gateCode: "bloquear_lote",
      exigeGestor: true,
      exigeJustificativa: true,
    });
    expect(r).toEqual({ ok: true, id: "gate-1" });
  });

  it("salva no escopo de override de obra", async () => {
    supabaseMock = buildSupabase({
      app_user: { data: { tenant_id: TENANT_ID }, error: null },
      gate_regra: { data: { id: "gate-2" }, error: null },
    });
    const r = await salvarGateRegra({
      obraId: OBRA_1,
      gateCode: "aprovar_dosagem",
      exigeGestor: false,
      exigeJustificativa: true,
    });
    expect(r).toEqual({ ok: true, id: "gate-2" });
  });
});
