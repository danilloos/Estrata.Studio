import { beforeEach, describe, expect, it, vi } from "vitest";

/** 0250: depois do primeiro lote, o ligante e o teor da receita não mudam; o resto da receita continua editável. */
type Op = { tabela: string; op: "insert" | "update" | "delete"; dado?: unknown; filtros: [string, string, unknown][] };
const h = vi.hoisted(() => ({
  ops: [] as Op[],
  rpc: vi.fn(),
  atuais: { data: [] as unknown, error: null as unknown },
  erroInsert: null as unknown,
}));
vi.mock("server-only", () => ({}));
vi.mock("@/lib/auth", () => ({ requireUser: async () => ({ id: "u1" }), getActiveObraContext: async () => ({ projetoId: "p1" }) }));
vi.mock("@/lib/tenant", () => ({ resolveTenantId: async () => "t1" }));
vi.mock("@/lib/logger", () => ({ logger: { warn: vi.fn(), error: vi.fn() } }));
vi.mock("@/lib/supabase-server", () => ({
  createServerClient: async () => ({
    rpc: h.rpc,
    from: (tabela: string) => {
      let op: Op | null = null;
      const c: Record<string, unknown> = {};
      const nova = (o: Op["op"]) => (dado?: unknown) => {
        op = { tabela, op: o, dado, filtros: [] };
        h.ops.push(op);
        return c;
      };
      c.insert = nova("insert");
      c.update = nova("update");
      c.delete = nova("delete");
      for (const f of ["eq", "neq", "in"]) c[f] = (col: string, v: unknown) => (op?.filtros.push([f, col, v]), c);
      c.select = () => c;
      c.order = () => c;
      c.then = (ok: (v: unknown) => unknown) => {
        const comps = tabela === "projeto_dosagem_componente";
        const r = !op && comps ? h.atuais : { data: null, error: comps && op?.op === "insert" ? h.erroInsert : null };
        return Promise.resolve(r).then(ok);
      };
      return c;
    },
  }),
}));

import { updateDosagem } from "../queries";
import { DOSAGEM_FORM_SCHEMA } from "../schema";
import { MSG_DOSAGEM_TEOR_TRAVADO } from "../status";

const CAP = "00000000-0000-4000-8000-0000000000a1";
const BRITA = "00000000-0000-4000-8000-0000000000b2";
const JAZIDA = "00000000-0000-4000-8000-0000000000c3";
const receita = (cap: Record<string, unknown> = {}) =>
  DOSAGEM_FORM_SCHEMA.parse({
    numero: "D-1",
    tipo_ligante: "CAP 50/70",
    componentes: [
      { classe: "AGREGADO", material_petreo_id: BRITA, percentual: 94.8 },
      { classe: "CAP", ligante_id: CAP, percentual: 5.2, ...cap },
    ],
  });
const gravado = (extra: Record<string, unknown> = {}) => ({ id: "c1", classe: "CAP", ligante_id: CAP, percentual: "5.200", origem_id: null, ordem: 2, ...extra });
const nos = (op: Op["op"]) => h.ops.filter((o) => o.tabela === "projeto_dosagem_componente" && o.op === op);

beforeEach(() => {
  h.ops.length = 0;
  h.atuais = { data: [gravado()], error: null };
  h.erroInsert = null;
  h.rpc.mockReset().mockResolvedValue({ data: true, error: null });
});

describe("updateDosagem com receita que já tem lote", () => {
  it("ligante e teor iguais: troca só os outros componentes, sem apagar nem recriar o ligante", async () => {
    expect(await updateDosagem("d1", receita())).toEqual({ ok: true });
    expect(nos("delete")[0].filtros).toEqual(expect.arrayContaining([["neq", "classe", "CAP"], ["neq", "classe", "EMULSAO"]]));
    expect((nos("insert")[0].dado as { classe: string; ordem: number }[]).map((c) => [c.classe, c.ordem])).toEqual([["AGREGADO", 1]]);
    expect(nos("update")).toHaveLength(0);
    expect(h.rpc).not.toHaveBeenCalled();
  });

  it("só a origem ou a posição do ligante mudou: atualiza essas colunas na linha dele", async () => {
    h.atuais = { data: [gravado({ ordem: 1 })], error: null };
    expect(await updateDosagem("d1", receita({ origem_id: JAZIDA }))).toEqual({ ok: true });
    expect(nos("update")).toHaveLength(1);
    expect(nos("update")[0]).toMatchObject({ dado: { origem_id: JAZIDA, ordem: 2 }, filtros: expect.arrayContaining([["eq", "id", "c1"]]) });
  });

  it("teor mudou e há lote: recusa com a frase antes de gravar qualquer coisa", async () => {
    expect(await updateDosagem("d1", receita({ percentual: 5.3 }))).toEqual({ ok: false, error: MSG_DOSAGEM_TEOR_TRAVADO });
    expect(h.rpc).toHaveBeenCalledWith("dosagem_teor_travado", { p_dosagem: "d1" });
    expect(h.ops).toHaveLength(0);
  });

  it("teor mudou e não há lote, ou o banco ainda não tem a trava: troca tudo", async () => {
    for (const resposta of [{ data: false, error: null }, { data: null, error: { code: "PGRST202", message: "x" } }]) {
      h.ops.length = 0;
      h.rpc.mockResolvedValue(resposta);
      expect(await updateDosagem("d1", receita({ percentual: 5.3 }))).toEqual({ ok: true });
      expect(nos("insert")[0].dado).toHaveLength(2);
      expect(nos("delete")[0].filtros.some(([f]) => f === "neq")).toBe(false);
    }
  });

  it("receita sem ligante recebe o primeiro mesmo com lote: não pergunta pela trava", async () => {
    h.atuais = { data: [], error: null };
    expect(await updateDosagem("d1", receita())).toEqual({ ok: true });
    expect(h.rpc).not.toHaveBeenCalled();
    expect(nos("insert")[0].dado).toHaveLength(2);
  });

  it("falha ao ler o ligante atual ou ao conferir a trava: não grava nada", async () => {
    h.atuais = { data: null, error: { code: "XX000", message: "boom" } };
    expect((await updateDosagem("d1", receita())).ok).toBe(false);
    h.atuais = { data: [gravado()], error: null };
    h.rpc.mockResolvedValue({ data: null, error: { code: "XX000", message: "boom" } });
    expect((await updateDosagem("d1", receita({ percentual: 5.3 }))).ok).toBe(false);
    expect(h.ops).toHaveLength(0);
  });

  it("primeiro lote nasceu no meio da gravação: a recusa do banco vira a mesma frase", async () => {
    h.rpc.mockResolvedValue({ data: false, error: null });
    h.erroInsert = { code: "23514", message: MSG_DOSAGEM_TEOR_TRAVADO };
    expect(await updateDosagem("d1", receita({ percentual: 5.3 }))).toEqual({ ok: false, error: MSG_DOSAGEM_TEOR_TRAVADO });
  });
});
