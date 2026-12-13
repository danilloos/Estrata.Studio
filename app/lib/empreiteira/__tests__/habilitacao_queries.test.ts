import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";

type Result = { data: unknown; error: unknown };
interface Chamada { tabela: string; op: string; args: unknown[] }

const chamadas: Chamada[] = [];
let respostas: Record<string, Result[]> = {};

function proximo(tabela: string): Result {
  const fila = respostas[tabela] ?? [];
  return fila.length > 1 ? fila.shift()! : (fila[0] ?? { data: null, error: null });
}
function chain(tabela: string): PromiseLike<Result> & Record<string, unknown> {
  const c: Record<string, unknown> = {};
  for (const op of ["select", "insert", "update", "eq", "is", "order", "single", "maybeSingle", "in"]) {
    c[op] = (...args: unknown[]) => {
      chamadas.push({ tabela, op, args });
      return c;
    };
  }
  c.then = (resolve: (v: Result) => void) => Promise.resolve(proximo(tabela)).then(resolve);
  return c as PromiseLike<Result> & Record<string, unknown>;
}

vi.mock("@/lib/supabase-server", () => ({ createServerClient: async () => ({ from: (t: string) => chain(t) }) }));
vi.mock("@/lib/auth", () => ({ requireUser: async () => ({ id: "user-1" }) }));
vi.mock("@/lib/tenant", () => ({ resolveTenantId: async () => "tenant-1" }));

import {
  listHabilitacoes,
  getHabilitacao,
  habilitarEmpreiteira,
  atualizarHabilitacao,
  encerrarHabilitacao,
} from "../habilitacao_queries";

const V = { obra_id: "obra-1", data_inicio: "2026-12-01", data_fim: undefined, contrato_numero: "CT-9" };

beforeEach(() => {
  chamadas.length = 0;
  respostas = {};
  vi.useFakeTimers();
  vi.setSystemTime(new Date("2026-12-10T15:00:00Z"));
});
afterEach(() => vi.useRealTimers());

const op = (tabela: string, o: string) => chamadas.find((c) => c.tabela === tabela && c.op === o);

describe("listHabilitacoes", () => {
  it("devolve as habilitações da empreiteira com o nome da obra, mais recentes primeiro", async () => {
    respostas = {
      obra_empreiteira: [
        {
          data: [
            { id: "h-1", obra_id: "obra-1", contrato_numero: "CT-9", data_inicio: "2026-12-01", data_fim: null, ativa: true, excluido_em: null,
              obra: { nome: "Obra Norte", codigo: "ON" } },
          ],
          error: null,
        },
      ],
    };
    const rows = await listHabilitacoes("emp-1");
    expect(rows).toEqual([
      { id: "h-1", obra_id: "obra-1", obra_nome: "Obra Norte", contrato_numero: "CT-9", data_inicio: "2026-12-01", data_fim: null, ativa: true, excluido_em: null },
    ]);
    expect(op("obra_empreiteira", "eq")?.args).toEqual(["empreiteira_id", "emp-1"]);
  });
  it("erro de leitura vira lista vazia", async () => {
    respostas = { obra_empreiteira: [{ data: null, error: { message: "x" } }] };
    expect(await listHabilitacoes("emp-1")).toEqual([]);
  });
});

describe("getHabilitacao", () => {
  it("devolve obra e empreiteira da habilitação (para conferir a permissão na obra certa)", async () => {
    respostas = { obra_empreiteira: [{ data: { id: "h-1", obra_id: "obra-1", empreiteira_id: "emp-1", data_inicio: "2026-12-01" }, error: null }] };
    expect(await getHabilitacao("h-1")).toMatchObject({ id: "h-1", obra_id: "obra-1", empreiteira_id: "emp-1" });
  });
  it("inexistente (ou de outro cliente, pela RLS) é null", async () => {
    respostas = { obra_empreiteira: [{ data: null, error: null }] };
    expect(await getHabilitacao("h-x")).toBeNull();
  });
});

describe("habilitarEmpreiteira", () => {
  it("insere o vínculo com tenant, vigência e contrato", async () => {
    respostas = { obra_empreiteira: [{ data: { id: "h-1" }, error: null }] };
    expect(await habilitarEmpreiteira("emp-1", V)).toEqual({ id: "h-1" });
    expect(op("obra_empreiteira", "insert")?.args[0]).toEqual({
      tenant_id: "tenant-1",
      obra_id: "obra-1",
      empreiteira_id: "emp-1",
      contrato_numero: "CT-9",
      data_inicio: "2026-12-01",
      data_fim: null,
      ativa: true,
      criado_por: "user-1",
    });
  });
  it("vínculo repetido (23505) pede para editar a vigência", async () => {
    respostas = { obra_empreiteira: [{ data: null, error: { code: "23505", message: "dup" } }] };
    expect(await habilitarEmpreiteira("emp-1", V)).toEqual({
      error: "Esta empreiteira já está habilitada nesta obra; edite a vigência.",
    });
  });
  it("RLS (42501) diz quem pode habilitar; outros erros usam a frase padrão", async () => {
    respostas = { obra_empreiteira: [{ data: null, error: { code: "42501", message: "rls" } }] };
    expect((await habilitarEmpreiteira("emp-1", V)).error).toMatch(/administrador do cliente ou gestor/i);
    respostas = { obra_empreiteira: [{ data: null, error: { code: "XX000", message: "?" } }] };
    expect((await habilitarEmpreiteira("emp-1", V)).error).toBe("Falha ao salvar a habilitação.");
  });
});

describe("atualizarHabilitacao", () => {
  it("troca início, fim e contrato e reativa (ativa=true); 0 linhas = sem acesso", async () => {
    respostas = { obra_empreiteira: [{ data: [{ id: "h-1" }], error: null }] };
    expect(await atualizarHabilitacao("h-1", { ...V, data_fim: "2026-12-31" })).toEqual({ ok: true });
    expect(op("obra_empreiteira", "update")?.args[0]).toEqual({
      contrato_numero: "CT-9",
      data_inicio: "2026-12-01",
      data_fim: "2026-12-31",
      ativa: true,
    });
    respostas = { obra_empreiteira: [{ data: [], error: null }] };
    expect(await atualizarHabilitacao("h-1", V)).toMatchObject({ ok: false });
  });
});

describe("encerrarHabilitacao", () => {
  it("encerra JÁ: grava fim = hoje E ativa = false, sem apagar", async () => {
    respostas = {
      obra_empreiteira: [
        { data: { id: "h-1", data_inicio: "2026-12-01", data_fim: null, ativa: true }, error: null },
        { data: [{ id: "h-1" }], error: null },
      ],
    };
    expect(await encerrarHabilitacao("h-1")).toEqual({ ok: true });
    expect(op("obra_empreiteira", "update")?.args[0]).toEqual({ data_fim: "2026-12-10", ativa: false });
    expect(chamadas.some((c) => c.op === "delete")).toBe(false);
  });
  it("'hoje' é a data de Brasília: 01h30 UTC de 11/12 ainda é 10/12 em São Paulo", async () => {
    vi.setSystemTime(new Date("2026-12-11T01:30:00Z"));
    respostas = {
      obra_empreiteira: [
        { data: { id: "h-1", data_inicio: "2026-12-01", data_fim: null, ativa: true }, error: null },
        { data: [{ id: "h-1" }], error: null },
      ],
    };
    await encerrarHabilitacao("h-1");
    expect(op("obra_empreiteira", "update")?.args[0]).toEqual({ data_fim: "2026-12-10", ativa: false });
  });
  it("habilitação que ainda não começou (futura) é desativada, pois fim < início seria inválido", async () => {
    respostas = {
      obra_empreiteira: [
        { data: { id: "h-1", data_inicio: "2026-12-20", data_fim: null, ativa: true }, error: null },
        { data: [{ id: "h-1" }], error: null },
      ],
    };
    expect(await encerrarHabilitacao("h-1")).toEqual({ ok: true });
    expect(op("obra_empreiteira", "update")?.args[0]).toEqual({ ativa: false });
  });
});
