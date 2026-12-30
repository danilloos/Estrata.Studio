/**
 * Prazo de guarda das cargas (migration 0256): schema e paridade com o banco, a action, as leituras da tela e o disparo da rotina.
 */
import { readFileSync } from "node:fs";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const m = vi.hoisted(() => ({
  ctx: null as null | { tenantId: string | null; isTenantAdmin: boolean; isPlatformAdmin: boolean },
  rpcs: [] as { nome: string; args: unknown }[],
  erroRpc: null as null | { code?: string; message?: string },
  tenant: { data: null as unknown, error: null as unknown },
  contagem: { count: null as number | null, error: null as unknown },
  filtros: [] as unknown[][],
  consultas: [] as string[],
  resposta: null as unknown,
  erroSql: null as Error | null,
  info: vi.fn(),
  warn: vi.fn(),
}));

vi.mock("server-only", () => ({}));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("@/lib/logger", () => ({ logger: { warn: m.warn, error: vi.fn(), info: m.info } }));
vi.mock("@/lib/auth", () => ({
  autorizar: async () => m.ctx,
  podeAdministrar: (c: typeof m.ctx) => Boolean(c && (c.isTenantAdmin || c.isPlatformAdmin)),
}));
vi.mock("@/lib/supabase-admin", () => ({
  adminSql: () => async (partes: TemplateStringsArray) => {
    m.consultas.push(partes.join("?"));
    if (m.erroSql) throw m.erroSql;
    return [{ r: m.resposta }];
  },
}));
vi.mock("@/lib/supabase-server", () => ({
  createServerClient: async () => ({
    rpc: async (nome: string, args: unknown) => {
      if (nome === "current_tenant_id") return { data: "t-1", error: null };
      m.rpcs.push({ nome, args });
      return { error: m.erroRpc };
    },
    from: (tabela: string) => {
      const q: Record<string, unknown> = {};
      for (const f of ["select", "eq", "is", "lt"]) q[f] = (...a: unknown[]) => (m.filtros.push([tabela, f, ...a]), q);
      q.maybeSingle = async () => m.tenant;
      q.then = (ok: (v: unknown) => unknown) => Promise.resolve(m.contagem).then(ok);
      return q;
    },
  }),
}));

import { ESPERA_DIAS, GUARDA_ANOS_MAX, GuardaCargaSchema, comecaEm } from "../guarda_carga";
import { definirGuardaCargaAction } from "../guarda_carga_actions";
import { contarSaidasVencidas, getGuardaCarga } from "../guarda_carga_queries";
import { anonimizarCargasVencidas, iniciarGuardaCarga, pararGuardaCargaParaTeste } from "../guarda_carga_rotina";

const SQL = readFileSync(path.resolve(__dirname, "../../../../db/migrations/0256_guarda_carga_anonimizacao.sql"), "utf8");
const HORA = 60 * 60 * 1000;

beforeEach(() => {
  m.ctx = { tenantId: "t-1", isTenantAdmin: true, isPlatformAdmin: false };
  m.rpcs = [];
  m.erroRpc = null;
  m.tenant = { data: null, error: null };
  m.contagem = { count: null, error: null };
  m.filtros = [];
  m.consultas = [];
  m.resposta = null;
  m.erroSql = null;
  m.info.mockClear();
  m.warn.mockClear();
});

describe("GuardaCargaSchema", () => {
  it("aceita anos inteiros de 1 a 60 e nulo; recusa o resto", () => {
    for (const anos of [1, 35, GUARDA_ANOS_MAX, null]) expect(GuardaCargaSchema.safeParse({ anos }).success).toBe(true);
    for (const anos of [0, 61, 2.5, NaN, "5", undefined]) expect(GuardaCargaSchema.safeParse({ anos }).success).toBe(false);
  });

  it("limite e espera são os mesmos do banco", () => {
    expect(SQL).toContain(`guarda_carga_anos between 1 and ${GUARDA_ANOS_MAX}`);
    expect(SQL).toContain(`p_anos not between 1 and ${GUARDA_ANOS_MAX}`);
    const esperas = [...SQL.matchAll(/guarda_carga_desde <= now\(\) - interval '(\d+) days'/g)].map((x) => Number(x[1]));
    expect(esperas).toEqual([ESPERA_DIAS, ESPERA_DIAS, ESPERA_DIAS]);
  });

  it("começa a valer 7 dias depois de definido", () => {
    expect(comecaEm("2026-12-30T12:00:00.000Z").toISOString()).toBe("2027-01-06T12:00:00.000Z");
  });
});

describe("definirGuardaCargaAction", () => {
  it("quem não administra o cliente é recusado sem chegar ao banco", async () => {
    m.ctx = { tenantId: "t-1", isTenantAdmin: false, isPlatformAdmin: false };
    expect((await definirGuardaCargaAction({ anos: 5 })).ok).toBe(false);
    expect(m.rpcs).toEqual([]);
  });

  it("valor fora do limite volta com o erro no campo", async () => {
    const r = await definirGuardaCargaAction({ anos: 0 });
    expect(r.ok).toBe(false);
    expect(r.fieldErrors?.anos).toMatch(/1 a 60/);
    expect(m.rpcs).toEqual([]);
  });

  it("grava e retira pela função do banco", async () => {
    expect(await definirGuardaCargaAction({ anos: 35 })).toEqual({ ok: true });
    expect(await definirGuardaCargaAction({ anos: null })).toEqual({ ok: true });
    expect(m.rpcs).toEqual([
      { nome: "guarda_carga_definir", args: { p_anos: 35 } },
      { nome: "guarda_carga_definir", args: { p_anos: null } },
    ]);
  });

  it("recusa do banco vira mensagem, sem o texto do banco", async () => {
    m.erroRpc = { code: "42501", message: "detalhe interno" };
    const r = await definirGuardaCargaAction({ anos: 5 });
    expect(r.ok).toBe(false);
    expect(r.error).toMatch(/permissão/i);
    expect(r.error).not.toMatch(/interno/);
  });
});

describe("leituras da tela", () => {
  it("devolve o prazo do próprio cliente", async () => {
    m.tenant = { data: { guarda_carga_anos: 35, guarda_carga_desde: "2026-12-30T12:00:00+00:00" }, error: null };
    expect(await getGuardaCarga()).toEqual({ anos: 35, desde: "2026-12-30T12:00:00+00:00" });
    expect(m.filtros).toContainEqual(["tenant", "eq", "id", "t-1"]);
  });

  it("sem prazo é diferente de falha na leitura", async () => {
    m.tenant = { data: { guarda_carga_anos: null, guarda_carga_desde: null }, error: null };
    expect(await getGuardaCarga()).toEqual({ anos: null, desde: null });
    m.tenant = { data: null, error: { message: "fora" } };
    expect(await getGuardaCarga()).toBeNull();
    m.tenant = { data: null, error: null };
    expect(await getGuardaCarga()).toBeNull();
  });

  it("conta as saídas que já passaram do prazo e ainda têm localização; falha é nulo, não zero", async () => {
    m.contagem = { count: 12, error: null };
    expect(await contarSaidasVencidas(2, new Date("2026-12-30T12:00:00Z"))).toBe(12);
    expect(m.filtros).toContainEqual(["saida_carga", "eq", "tenant_id", "t-1"]);
    expect(m.filtros).toContainEqual(["saida_carga", "is", "anonimizada_em", null]);
    expect(m.filtros).toContainEqual(["saida_carga", "lt", "data_hora", "2024-12-30T12:00:00.000Z"]);
    m.contagem = { count: null, error: { message: "fora" } };
    expect(await contarSaidasVencidas(2)).toBeNull();
  });
});

describe("rotina", () => {
  beforeEach(() => void vi.useFakeTimers());
  afterEach(() => {
    pararGuardaCargaParaTeste();
    vi.useRealTimers();
  });

  it("chama a função do banco e registra só as contagens; fora de hora não registra nada", async () => {
    await anonimizarCargasVencidas();
    expect(m.consultas[0]).toContain("anonimizar_cargas_vencidas()");
    expect(m.info).not.toHaveBeenCalled();
    m.resposta = { saidas: 3, descargas: 2 };
    await anonimizarCargasVencidas();
    expect(m.info.mock.calls[0][0]).toEqual({ saidas: 3, descargas: 2 });
  });

  it("falha do banco não lança e o temporizador continua", async () => {
    m.erroSql = new Error("banco fora");
    iniciarGuardaCarga();
    iniciarGuardaCarga();
    await vi.advanceTimersByTimeAsync(2 * HORA);
    expect(m.consultas).toHaveLength(3);
    expect(m.warn).toHaveBeenCalledTimes(3);
  });
});
