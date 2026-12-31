/** 0259: assinar grava o cálculo de agora e assina a versão que ficou; validar fala claro quando a assinatura falta ou caiu. */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { MSG_MUDOU_DEPOIS_DE_ASSINADA, RECUSA_MUDOU_DEPOIS, RECUSA_SEM_ASSINATURA } from "../assinatura";

type R = { data: unknown; error: { code?: string; message: string } | null };
const h = vi.hoisted(() => ({
  ficha: null as Record<string, unknown> | null,
  updates: [] as { patch: Record<string, unknown>; filtros: Record<string, unknown> }[],
  respostas: [] as unknown[],
  rpc: vi.fn(),
  calcular: vi.fn(),
  vazios: vi.fn(),
}));

vi.mock("@/lib/logger", () => ({ logger: { warn: vi.fn(), error: vi.fn(), info: vi.fn() } }));
vi.mock("@/lib/supabase-server", () => ({
  createServerClient: async () => ({
    from: () => {
      const filtros: Record<string, unknown> = {};
      let resposta: () => unknown = () => ({ data: h.ficha, error: null });
      const b: Record<string, unknown> = {
        select: () => b,
        is: () => b,
        eq: (c: string, v: unknown) => ((filtros[c] = v), b),
        update: (patch: Record<string, unknown>) => {
          h.updates.push({ patch, filtros });
          const r = h.respostas.shift() ?? { data: { id: "f1", versao: 3 }, error: null };
          resposta = () => r;
          return b;
        },
        maybeSingle: async () => resposta(),
        then: (ok: (v: unknown) => unknown) => Promise.resolve(resposta()).then(ok),
      };
      return b;
    },
    rpc: h.rpc,
  }),
}));
vi.mock("@/lib/auth", () => ({
  requireUser: async () => ({ id: "u1" }),
  resolveUserContext: async () => ({ is_tenant_admin: true, is_gestor_obra: true }),
}));
vi.mock("@/lib/gate/queries", () => ({ getGateEfetivo: async () => undefined }));
vi.mock("@/lib/ficha/calculo", () => ({ calcularParaGravar: h.calcular }));
vi.mock("@/lib/ficha/recalculo_gmm", () => ({ recalcularFichasDaGmm: vi.fn() }));
vi.mock("@/lib/ficha/traco", () => ({ conferirTraco: vi.fn() }));
vi.mock("@/lib/tarefa/nc/queries", () => ({ criarNcAutomatica: vi.fn() }));
vi.mock("@/lib/tarefa/card_lote/queries", () => ({ fecharCardSeFichasCompletas: vi.fn() }));
vi.mock("@/lib/nfe/queries", () => ({ updateNfeStatus: vi.fn() }));
vi.mock("@/lib/lote/escopo", () => ({ filtroLotesDaObra: vi.fn() }));
vi.mock("@/lib/fe_habilitada/queries", () => ({ listFeCodesHabilitadas: vi.fn() }));
vi.mock("@/lib/domain/ficha_catalogo/_helpers", () => ({
  getSpec: () => ({ fe_code: "FE17" }),
  camposObrigatoriosVazios: h.vazios,
  mensagemCompletude: () => "Faltam campos.",
}));

import { assinarFicha, updateFichaStatus } from "../queries";

const CALCULO = { resultado_calc: { x: 2 }, inconsistencias: [], limites_aplicados: {} };
const erro = (code: string, message: string): R => ({ data: null, error: { code, message } });

beforeEach(() => {
  h.ficha = { id: "f1", status: "em_ensaio", versao: 3, fe_code: "FE17", variante: null, atributos: {}, projeto_dosagem_id: null, resultado_bruto: { a: 1 }, resultado_calc: { x: 1 } };
  h.updates.length = 0;
  h.respostas.length = 0;
  h.rpc.mockReset().mockResolvedValue({ data: "s1", error: null });
  h.calcular.mockReset().mockResolvedValue(CALCULO);
  h.vazios.mockReset().mockReturnValue([]);
});

describe("assinarFicha", () => {
  it("grava o cálculo na versão vista e assina a versão que ficou gravada", async () => {
    h.respostas.push({ data: { versao: 4 }, error: null });
    expect(await assinarFicha("f1", "o1", 3)).toEqual({});
    expect(h.updates).toEqual([{ patch: CALCULO, filtros: { id: "f1", obra_id: "o1", status: "em_ensaio", versao: 3 } }]);
    expect(h.rpc).toHaveBeenCalledWith("assinar_ficha", { p_ficha: "f1", p_versao: 4 });
  });

  it("ficha mudada por outra pessoa, fora de Em ensaio ou incompleta: não assina nem grava", async () => {
    expect((await assinarFicha("f1", "o1", 2)).error).toMatch(/mudou depois/);
    h.vazios.mockReturnValue(["a"]);
    expect((await assinarFicha("f1", "o1", 3)).error).toBe("Faltam campos.");
    h.ficha = { ...h.ficha, status: "rascunho" };
    expect((await assinarFicha("f1", "o1", 3)).error).toMatch(/Em ensaio/);
    h.ficha = null;
    expect((await assinarFicha("f1", "o1", 3)).error).toMatch(/não encontrada/);
    expect(h.updates).toEqual([]);
    expect(h.rpc).not.toHaveBeenCalled();
  });

  it("gravação que não acha a versão: não assina", async () => {
    h.respostas.push({ data: null, error: null });
    expect((await assinarFicha("f1", "o1", 3)).error).toMatch(/mudou depois/);
    expect(h.rpc).not.toHaveBeenCalled();
  });

  it("recusa do banco vira a frase da tela", async () => {
    h.rpc.mockResolvedValue(erro("42501", "Só o laboratorista responsável assina o laudo."));
    expect((await assinarFicha("f1", "o1", 3)).error).toBe("Só o laboratorista responsável assina o laudo.");
  });
});

describe("updateFichaStatus e a assinatura", () => {
  it("resultado diferente do assinado: grava só o cálculo (anula) e pede nova assinatura", async () => {
    h.respostas.push(erro("23514", RECUSA_MUDOU_DEPOIS));
    const r = await updateFichaStatus("f1", "o1", "validado", { justificativa: "Conferido com a planilha do laboratório." });
    expect(r.error).toBe(MSG_MUDOU_DEPOIS_DE_ASSINADA);
    expect(h.updates[1]).toEqual({ patch: CALCULO, filtros: { id: "f1", obra_id: "o1", status: "em_ensaio", versao: 3 } });
  });

  it("sem assinatura: diz o que falta e onde ver", async () => {
    h.respostas.push(erro("23514", RECUSA_SEM_ASSINATURA));
    const r = await updateFichaStatus("f1", "o1", "validado", { justificativa: "Conferido com a planilha do laboratório." });
    expect(r.error).toMatch(/Falta a assinatura/);
    expect(h.updates).toHaveLength(1);
  });
});
