import { beforeEach, describe, expect, it, vi } from "vitest";

const h = vi.hoisted(() => ({
  registrar: vi.fn(), corrigir: vi.fn(), cancelar: vi.fn(), despachar: vi.fn(), cancelarEnvio: vi.fn(), decidir: vi.fn(), receber: vi.fn(),
  lerAmostra: vi.fn(), lerEnvio: vi.fn(), createFicha: vi.fn(),
  podeRegistrar: vi.fn(), podeCancelar: vi.fn(), podeReceber: vi.fn(), podePreencher: vi.fn(),
}));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("@/lib/auth", () => ({
  requireUser: async () => ({ id: "u1" }),
  podeRegistrarAmostra: h.podeRegistrar,
  podeCancelarRemessa: h.podeCancelar,
  podeReceberRemessa: h.podeReceber,
  podePreencherFicha: h.podePreencher,
  SO_CONSULTA: "Seu papel nesta obra é só de consulta.",
}));
vi.mock("@/lib/amostra_campo/gravar", () => ({
  registrarAmostra: h.registrar, corrigirAmostra: h.corrigir, cancelarAmostra: h.cancelar, despacharAmostras: h.despachar,
  cancelarEnvioAmostra: h.cancelarEnvio, decidirAmostra: h.decidir, receberAmostra: h.receber,
}));
vi.mock("@/lib/amostra_campo/queries", () => ({ lerAmostra: h.lerAmostra, lerEnvioAmostra: h.lerEnvio }));
vi.mock("@/lib/ficha/queries", () => ({ createFicha: h.createFicha }));

import {
  abrirFichaDaAmostraAction, cancelarAmostraAction, cancelarEnvioAmostraAction, corrigirAmostraAction,
  decidirAmostraAction, despacharAmostrasAction, receberAmostraAction, registrarAmostraAction,
} from "../actions";

const A = "00000000-0000-4000-8000-0000000000a1";
const L = "00000000-0000-4000-8000-0000000000b1";
const entrada = { material: "mistura" as const, origem: "usina_caminhao", local: "Caminhão 3", massa: "12,5", colhidaEm: "2026-12-20T08:30", laboratorioId: L, ensaios: ["FE20"] };
const envio = { laboratorioId: L, data: "2026-12-20", transportadoPor: "Fulano", observacao: "", amostras: [A] };
const chegada = () => {
  const f = new FormData();
  f.set("amostraId", A);
  f.set("chegada", "em_ordem");
  return f;
};
const GRAVACOES = [h.registrar, h.corrigir, h.cancelar, h.despachar, h.cancelarEnvio, h.decidir, h.receber, h.createFicha];

beforeEach(() => {
  vi.clearAllMocks();
  for (const p of [h.podeRegistrar, h.podeCancelar, h.podeReceber, h.podePreencher]) p.mockResolvedValue(true);
  for (const g of GRAVACOES) g.mockResolvedValue({ ok: true, id: "novo" });
  h.lerAmostra.mockResolvedValue({ ok: true, amostra: { id: A, obraId: "o1", projetoId: "p1", obra: "Obra", material: "mistura", local: "Caminhão 3", colhidaEm: "2026-12-20T11:30:00Z" } });
  h.lerEnvio.mockResolvedValue({ ok: true, envio: { id: L, projetoId: "p1" } });
});

const TODAS: [string, () => Promise<{ ok: boolean }>][] = [
  ["registrar", () => registrarAmostraAction("o1", entrada)],
  ["corrigir", () => corrigirAmostraAction(A, entrada)],
  ["cancelar", () => cancelarAmostraAction(A, "Motivo")],
  ["despachar", () => despacharAmostrasAction(envio)],
  ["cancelar envio", () => cancelarEnvioAmostraAction(L, "Motivo")],
  ["receber", () => receberAmostraAction(chegada())],
  ["decidir", () => decidirAmostraAction(A, L, "ensaiar", "Motivo")],
  ["abrir ficha", () => abrirFichaDaAmostraAction(A, "FE20")],
];

describe("ações da amostra colhida", () => {
  it.each(TODAS)("%s: com permissão grava", async (_n, acao) => {
    expect((await acao()).ok).toBe(true);
  });
  it.each(TODAS)("%s: sem permissão não grava nada", async (_n, acao) => {
    for (const p of [h.podeRegistrar, h.podeCancelar, h.podeReceber, h.podePreencher]) p.mockResolvedValue(false);
    expect((await acao()).ok).toBe(false);
    for (const g of GRAVACOES) expect(g).not.toHaveBeenCalled();
  });
  it.each(TODAS.slice(1))("%s: registro que a pessoa não vê é recusado", async (_n, acao) => {
    h.lerAmostra.mockResolvedValue({ ok: true, amostra: null });
    h.lerEnvio.mockResolvedValue({ ok: true, envio: null });
    expect((await acao()).ok).toBe(false);
    for (const g of GRAVACOES) expect(g).not.toHaveBeenCalled();
  });
  it("campo inválido volta com o erro de cada campo", async () => {
    const r = await registrarAmostraAction("o1", { ...entrada, local: "", massa: "x" });
    expect(r).toMatchObject({ ok: false, fieldErrors: { local: expect.any(String), massa: expect.any(String) } });
  });
  it("a ficha nasce ligada à amostra, com local e data da coleta; ensaio de outro material é recusado", async () => {
    await abrirFichaDaAmostraAction(A, "FE20");
    expect(h.createFicha).toHaveBeenCalledWith("o1", expect.objectContaining({ amostra_campo_id: A, estaca_km: "Caminhão 3", data_coleta: "2026-12-20" }));
    expect((await abrirFichaDaAmostraAction(A, "FE17")).ok).toBe(false);
  });
});
