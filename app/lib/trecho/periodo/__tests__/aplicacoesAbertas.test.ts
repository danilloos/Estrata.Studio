import { describe, it, expect, vi, beforeEach } from "vitest";

/**
 * T-272 F8 (DECISÃO-135): sair de `aberto` exige zero aplicações abertas no período. A definição de "aberta" é a do SQL
 * (0174): por descarga, não fechada, não excluída, status rascunho/em_execucao e quantidade_t > 0.
 */
let statusAtual = "aberto";
let abertas: unknown[] = [];
let abertasError: { code?: string; message?: string } | null = null;
let updateError: { code?: string; message?: string } | null = null;
const updateMock = vi.fn();
const aplicacaoCalls: Array<[string, ...unknown[]]> = [];
let aplicacaoFrom = 0;

function aplicacaoChain() {
  const c: Record<string, unknown> = {};
  for (const m of ["eq", "is", "in", "gt", "order"]) {
    c[m] = (...a: unknown[]) => {
      aplicacaoCalls.push([m, ...a]);
      return c;
    };
  }
  c.then = (res: (v: unknown) => unknown) => res({ data: abertasError ? null : abertas, error: abertasError });
  return c;
}

function periodoSelectChain() {
  const c: Record<string, unknown> = {};
  for (const m of ["eq", "is", "select"]) c[m] = () => c;
  c.maybeSingle = () => Promise.resolve({ data: { id: "p1", status: statusAtual }, error: null });
  return c;
}

vi.mock("@/lib/supabase-server", () => ({
  createServerClient: async () => ({
    from: (tabela: string) => {
      if (tabela === "aplicacao_cbuq") {
        aplicacaoFrom++;
        return { select: () => aplicacaoChain() };
      }
      return {
        select: () => periodoSelectChain(),
        update: (patch: unknown) => {
          updateMock(patch);
          const c: Record<string, unknown> = {};
          c.eq = () => c;
          c.then = (res: (v: unknown) => unknown) => res({ error: updateError });
          return c;
        },
      };
    },
  }),
}));
vi.mock("@/lib/auth", () => ({ requireUser: vi.fn() }));
vi.mock("@/lib/tenant", () => ({ resolveTenantId: vi.fn() }));
vi.mock("server-only", () => ({}));

import { listAplicacoesAbertasDoPeriodo, updatePeriodoStatus } from "../queries";

const LINHA = {
  id: "a1",
  data_aplicacao: "2026-07-10",
  quantidade_t: "12.5",
  trecho: { rodovia: "BR-116", km_inicial: "100", km_final: "100.5" },
};

describe("listAplicacoesAbertasDoPeriodo", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    abertas = [];
    abertasError = null;
    aplicacaoCalls.length = 0;
    aplicacaoFrom = 0;
  });

  it("filtra pela mesma definição de 'aberta' do SQL", async () => {
    await listAplicacoesAbertasDoPeriodo("p1", "o1");
    expect(aplicacaoCalls).toContainEqual(["eq", "periodo_medicao_id", "p1"]);
    expect(aplicacaoCalls).toContainEqual(["eq", "obra_id", "o1"]);
    expect(aplicacaoCalls).toContainEqual(["eq", "por_descarga", true]);
    expect(aplicacaoCalls).toContainEqual(["is", "fechada_em", null]);
    expect(aplicacaoCalls).toContainEqual(["is", "excluido_em", null]);
    expect(aplicacaoCalls).toContainEqual(["in", "status", ["rascunho", "em_execucao"]]);
    expect(aplicacaoCalls).toContainEqual(["gt", "quantidade_t", 0]);
  });

  it("normaliza a linha (número e trecho)", async () => {
    abertas = [LINHA];
    const r = await listAplicacoesAbertasDoPeriodo("p1", "o1");
    expect(r).toEqual([
      { id: "a1", data_aplicacao: "2026-07-10", quantidade_t: 12.5, rodovia: "BR-116", km_inicial: 100, km_final: 100.5 },
    ]);
  });

  it("erro de leitura: lista vazia (não bloqueia a tela)", async () => {
    abertasError = { message: "boom" };
    expect(await listAplicacoesAbertasDoPeriodo("p1", "o1")).toEqual([]);
  });
});

describe("updatePeriodoStatus — sair de aberto com aplicação aberta", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    statusAtual = "aberto";
    abertas = [];
    abertasError = null;
    updateError = null;
    aplicacaoCalls.length = 0;
    aplicacaoFrom = 0;
  });

  it.each(["em_fechamento", "fechado", "cancelado"] as const)(
    "%s com aplicação aberta: recusa em português e não escreve",
    async (destino) => {
      abertas = [LINHA, { ...LINHA, id: "a2" }];
      const r = await updatePeriodoStatus("p1", "o1", destino, "Justificativa longa o bastante");
      expect(r.error).toMatch(/2 aplicações abertas/);
      expect(r.error).toMatch(/área/i);
      expect(updateMock).not.toHaveBeenCalled();
    }
  );

  it("uma aplicação aberta: frase no singular", async () => {
    abertas = [LINHA];
    const r = await updatePeriodoStatus("p1", "o1", "em_fechamento");
    expect(r.error).toMatch(/1 aplicação aberta/);
  });

  it("sem aplicação aberta: segue e grava", async () => {
    const r = await updatePeriodoStatus("p1", "o1", "em_fechamento");
    expect(r.error).toBeUndefined();
    expect(updateMock).toHaveBeenCalled();
  });

  it("de em_fechamento/fechado a transição não consulta aplicações", async () => {
    statusAtual = "em_fechamento";
    await updatePeriodoStatus("p1", "o1", "fechado");
    expect(aplicacaoFrom).toBe(0);
  });

  it("PM002 do banco (corrida) vira a frase da aplicação aberta", async () => {
    updateError = { code: "PM002", message: "O período tem 1 aplicação aberta" };
    const r = await updatePeriodoStatus("p1", "o1", "em_fechamento");
    expect(r.error).toMatch(/aplica/i);
    expect(r.error).toMatch(/área/i);
  });
});
