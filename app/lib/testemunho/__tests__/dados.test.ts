import { describe, it, expect, vi, beforeEach } from "vitest";

const h = vi.hoisted(() => ({
  /** Resposta de cada tabela; `dado` e `sondagem` são lidas por maybeSingle, a escrita responde `escrita`. */
  respostas: {} as Record<string, { data: unknown; error: unknown }>,
  escrita: { data: [{ id: "d1" }], error: null } as { data?: unknown; error: unknown },
  /** Respostas próprias de uma escrita (`insert`, `update`); sem entrada, vale `escrita`. */
  porOp: {} as Record<string, { data?: unknown; error: unknown }>,
  ops: [] as { tabela: string; op: string; args: unknown[] }[],
}));

vi.mock("server-only", () => ({}));
vi.mock("@/lib/logger", () => ({ logger: { warn: vi.fn(), error: vi.fn() } }));
vi.mock("@/lib/auth", () => ({ requireUser: async () => ({ id: "u1" }) }));
vi.mock("@/lib/supabase-server", () => ({
  createServerClient: async () => ({
    from: (tabela: string) => {
      const c: Record<string, unknown> = {};
      for (const op of ["select", "eq", "is"]) {
        c[op] = (...args: unknown[]) => {
          h.ops.push({ tabela, op, args });
          return c;
        };
      }
      let ultima = "";
      for (const op of ["upsert", "update", "insert"]) {
        c[op] = (...args: unknown[]) => {
          h.ops.push({ tabela, op, args });
          ultima = op;
          return c;
        };
      }
      c.maybeSingle = async () => h.respostas[tabela] ?? { data: null, error: null };
      c.then = (ok: (v: unknown) => unknown, ko: (e: unknown) => unknown) => Promise.resolve(h.porOp[ultima] ?? h.escrita).then(ok, ko);
      return c;
    },
  }),
}));

import { lerDadoTestemunho, marcarExtraido, registrarFechamento, salvarProducao } from "../dados";

const SOND = { id: "s1", tenant_id: "t1", projeto_id: "p1", tipo: "testemunho" };
const escrita = (tabela: string, op: string) => h.ops.find((o) => o.tabela === tabela && o.op === op);

beforeEach(() => {
  h.respostas = { sondagem: { data: SOND, error: null }, testemunho_dado: { data: null, error: null } };
  h.escrita = { data: [{ id: "d1" }], error: null };
  h.porOp = {};
  h.ops = [];
});

describe("lerDadoTestemunho", () => {
  it("devolve o dado com o instante em campo local de Brasília", async () => {
    h.respostas.testemunho_dado = {
      data: { data_camada: "2026-12-01", carga_nota_fiscal: "NF 10", traco_dosagem: null, extraido_em: "2026-12-24T17:30:00+00:00", tapado_em: null, tapamento_material: null },
      error: null,
    };
    const r = await lerDadoTestemunho("s1");
    expect(r).toEqual({
      ok: true,
      dado: expect.objectContaining({ extraidoEm: "2026-12-24T17:30:00+00:00", extraidoLocal: "2026-12-24T14:30", dataCamada: "2026-12-01", cargaNotaFiscal: "NF 10" }),
    });
  });
  it("sem linha: dado null", async () => {
    expect(await lerDadoTestemunho("s1")).toEqual({ ok: true, dado: null });
  });
  it("leitura que falha é erro, nunca 'sem dado'", async () => {
    h.respostas.testemunho_dado = { data: null, error: { code: "XX000", message: "boom" } };
    expect(await lerDadoTestemunho("s1")).toEqual({ ok: false, error: expect.stringMatching(/carregar/i) });
  });
});

describe("marcarExtraido", () => {
  it("converte o horário de Brasília para instante com -03:00 e grava quem marcou", async () => {
    const r = await marcarExtraido("s1", "2026-12-24T14:30", new Date("2026-12-25T12:00:00Z"));
    expect(r).toEqual({ ok: true });
    const op = escrita("testemunho_dado", "insert");
    expect(op?.args[0]).toEqual({
      tenant_id: "t1",
      projeto_id: "p1",
      sondagem_id: "s1",
      extraido_em: "2026-12-24T14:30:00-03:00",
      extraido_por: "u1",
    });
  });

  const QUANDO = "2026-12-24T14:30";
  const AGORA = new Date("2026-12-25T12:00:00Z");
  const soSeVazio = () => h.ops.some((o) => o.op === "is" && o.args[0] === "extraido_em" && o.args[1] === null);

  it("com a produção já gravada: atualiza só se ninguém marcou antes", async () => {
    h.respostas.testemunho_dado = { data: { extraido_em: null, tapado_em: null }, error: null };
    expect(await marcarExtraido("s1", QUANDO, AGORA)).toEqual({ ok: true });
    expect(escrita("testemunho_dado", "update")?.args[0]).toEqual({ extraido_em: "2026-12-24T14:30:00-03:00", extraido_por: "u1" });
    expect(escrita("testemunho_dado", "insert")).toBeUndefined();
    expect(soSeVazio()).toBe(true);
  });
  it("outra pessoa marcou no mesmo instante (nenhuma linha mudou): avisa, não diz que gravou", async () => {
    h.respostas.testemunho_dado = { data: { extraido_em: null, tapado_em: null }, error: null };
    h.escrita = { data: [], error: null };
    expect(await marcarExtraido("s1", QUANDO, AGORA)).toEqual({ ok: false, error: expect.stringMatching(/atualize a página/i) });
  });
  it("outra pessoa criou a linha no mesmo instante (23505): tenta atualizar, só se ainda não marcado", async () => {
    h.porOp.insert = { data: null, error: { code: "23505", message: "duplicate key" } };
    expect(await marcarExtraido("s1", QUANDO, AGORA)).toEqual({ ok: true });
    expect(escrita("testemunho_dado", "update")).toBeDefined();
    expect(soSeVazio()).toBe(true);
  });
  it("recusa do banco por outro motivo não manda anexar a foto", async () => {
    h.escrita = { data: null, error: { code: "23514", message: 'violates check constraint "testemunho_dado_tapado_apos_extraido"' } };
    const r = await marcarExtraido("s1", QUANDO, AGORA);
    expect(r).toEqual({ ok: false, error: expect.not.stringMatching(/foto/i) });
  });
  it("recusa data inválida e data no futuro, sem escrever", async () => {
    expect(await marcarExtraido("s1", "24/12/2026", new Date())).toEqual({ ok: false, error: expect.stringMatching(/data e a hora/i) });
    expect(await marcarExtraido("s1", "2027-01-01T10:00", new Date("2026-12-25T12:00:00Z"))).toEqual({ ok: false, error: expect.stringMatching(/futuro/i) });
    expect(escrita("testemunho_dado", "insert")).toBeUndefined();
  });
  it("recusa quem já foi marcado como extraído", async () => {
    h.respostas.testemunho_dado = { data: { extraido_em: "2026-12-20T10:00:00+00:00" }, error: null };
    expect(await marcarExtraido("s1", "2026-12-24T14:30", new Date("2026-12-25T12:00:00Z"))).toEqual({ ok: false, error: expect.stringMatching(/já foi marcado/i) });
    expect(escrita("testemunho_dado", "update")).toBeUndefined();
  });
  it("sem foto na pista o banco recusa (23514) e a frase pede a foto", async () => {
    h.escrita = { error: { code: "23514", message: "Para marcar como extraído, anexe a foto do testemunho na pista." } };
    expect(await marcarExtraido("s1", "2026-12-24T14:30", new Date("2026-12-25T12:00:00Z"))).toEqual({ ok: false, error: expect.stringMatching(/foto da pista/i) });
  });
  it("sondagem de outro tipo ou escondida pela RLS: recusa", async () => {
    h.respostas.sondagem = { data: { ...SOND, tipo: "spt" }, error: null };
    expect(await marcarExtraido("s1", "2026-12-24T14:30")).toEqual({ ok: false, error: expect.stringMatching(/testemunho/i) });
    h.respostas.sondagem = { data: null, error: null };
    expect(await marcarExtraido("s1", "2026-12-24T14:30")).toEqual({ ok: false, error: expect.stringMatching(/não encontrad/i) });
  });
});

describe("registrarFechamento", () => {
  const EXTRAIDO = { extraido_em: "2026-12-24T17:30:00+00:00", tapado_em: null };
  const AGORA = new Date("2026-12-25T12:00:00Z");

  it("grava data e material juntos, com quem fechou", async () => {
    h.respostas.testemunho_dado = { data: EXTRAIDO, error: null };
    const r = await registrarFechamento("s1", "2026-12-24T16:00", "  Concreto asfáltico a quente  ", AGORA);
    expect(r).toEqual({ ok: true });
    const op = escrita("testemunho_dado", "update");
    expect(op?.args[0]).toEqual({ tapado_em: "2026-12-24T16:00:00-03:00", tapado_por: "u1", tapamento_material: "Concreto asfáltico a quente" });
    expect(h.ops.some((o) => o.op === "eq" && o.args[0] === "sondagem_id" && o.args[1] === "s1")).toBe(true);
  });
  it("antes da extração: recusa sem escrever", async () => {
    h.respostas.testemunho_dado = { data: null, error: null };
    expect(await registrarFechamento("s1", "2026-12-24T16:00", "CBUQ", AGORA)).toEqual({ ok: false, error: expect.stringMatching(/antes de registrar o fechamento/i) });
    h.respostas.testemunho_dado = { data: { extraido_em: null, tapado_em: null }, error: null };
    expect(await registrarFechamento("s1", "2026-12-24T16:00", "CBUQ", AGORA)).toEqual({ ok: false, error: expect.stringMatching(/antes de registrar o fechamento/i) });
    expect(escrita("testemunho_dado", "update")).toBeUndefined();
  });
  it("fechamento antes da extração, material em branco, já fechado e futuro: recusa", async () => {
    h.respostas.testemunho_dado = { data: EXTRAIDO, error: null };
    // extraído às 14:30 em Brasília; fechamento às 13:00 do mesmo dia
    expect(await registrarFechamento("s1", "2026-12-24T13:00", "CBUQ", AGORA)).toEqual({ ok: false, error: expect.stringMatching(/antes da extração/i) });
    expect(await registrarFechamento("s1", "2026-12-24T16:00", "   ", AGORA)).toEqual({ ok: false, error: expect.stringMatching(/material/i) });
    expect(await registrarFechamento("s1", "2027-02-01T16:00", "CBUQ", AGORA)).toEqual({ ok: false, error: expect.stringMatching(/futuro/i) });
    h.respostas.testemunho_dado = { data: { ...EXTRAIDO, tapado_em: "2026-12-24T19:00:00+00:00" }, error: null };
    expect(await registrarFechamento("s1", "2026-12-24T16:00", "CBUQ", AGORA)).toEqual({ ok: false, error: expect.stringMatching(/já foi registrado/i) });
    expect(escrita("testemunho_dado", "update")).toBeUndefined();
  });
  it("outra pessoa fechou no mesmo instante: a gravação só vale se ainda aberto, e zero linhas é aviso", async () => {
    h.respostas.testemunho_dado = { data: EXTRAIDO, error: null };
    h.escrita = { data: [], error: null };
    expect(await registrarFechamento("s1", "2026-12-24T16:00", "CBUQ", AGORA)).toEqual({ ok: false, error: expect.stringMatching(/atualize a página/i) });
    expect(h.ops.some((o) => o.op === "is" && o.args[0] === "tapado_em" && o.args[1] === null)).toBe(true);
  });
  it("erro do banco vira frase por SQLSTATE", async () => {
    h.respostas.testemunho_dado = { data: EXTRAIDO, error: null };
    h.escrita = { error: { code: "42501", message: "new row violates row-level security policy" } };
    expect(await registrarFechamento("s1", "2026-12-24T16:00", "CBUQ", AGORA)).toEqual({ ok: false, error: expect.stringMatching(/permiss/i) });
  });
});

describe("salvarProducao", () => {
  it("grava só os três campos de produção (não toca em extração) e troca vazio por null", async () => {
    const r = await salvarProducao("s1", { dataCamada: "2026-12-01", cargaNotaFiscal: " NF 10 ", tracoDosagem: "" });
    expect(r).toEqual({ ok: true });
    const op = escrita("testemunho_dado", "upsert");
    expect(op?.args[0]).toEqual({ tenant_id: "t1", projeto_id: "p1", sondagem_id: "s1", data_camada: "2026-12-01", carga_nota_fiscal: "NF 10", traco_dosagem: null });
    expect(op?.args[1]).toEqual({ onConflict: "sondagem_id" });
  });
  it("recusa data que não existe", async () => {
    expect(await salvarProducao("s1", { dataCamada: "2026-02-30", cargaNotaFiscal: "", tracoDosagem: "" })).toEqual({ ok: false, error: expect.stringMatching(/data da camada/i) });
    expect(escrita("testemunho_dado", "upsert")).toBeUndefined();
  });
  it("campo de texto grande demais: recusa", async () => {
    expect(await salvarProducao("s1", { dataCamada: "", cargaNotaFiscal: "x".repeat(201), tracoDosagem: "" })).toEqual({ ok: false, error: expect.stringMatching(/200/) });
  });
});
