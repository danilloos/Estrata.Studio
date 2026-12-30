/**
 * Data da coleta no servidor (burlar a tela não adianta): data depois de hoje é RECUSADA;
 * data com mais de 60 dias grava (a tela mostra o alerta); ficha antiga continua abrindo e salvando.
 * "Hoje" é o dia no fuso da operação (Brasília).
 */
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { updateFichaBodyAction, type UpdateFichaBodyState } from "../actions";
import type { FichaSpec } from "@/lib/domain/ficha_catalogo/_types";

const requireUserMock = vi.fn();
const requireActiveObraMock = vi.fn();
vi.mock("@/lib/auth", () => ({ podeEscrever: vi.fn().mockResolvedValue(true), SO_CONSULTA: "so consulta",
  podePreencherFicha: vi.fn().mockResolvedValue(true),
  requireObraDaFicha: () => requireActiveObraMock(),
  requireUser: () => requireUserMock(),
  requireActiveObra: () => requireActiveObraMock(),
}));

const updateFichaBodyMock = vi.fn();
const getFichaByIdMock = vi.fn();
vi.mock("@/lib/ficha/queries", () => ({
  updateFichaBody: (...args: unknown[]) => updateFichaBodyMock(...args),
  getFichaById: (...args: unknown[]) => getFichaByIdMock(...args),
}));

const getSpecMock = vi.fn();
vi.mock("@/lib/domain/ficha_catalogo/_helpers", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/domain/ficha_catalogo/_helpers")>();
  return { ...actual, getSpec: (...args: unknown[]) => getSpecMock(...args) };
});

vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("@/lib/limite_aceite/ficha_gates", () => ({ getLimitesFichaFlatValues: vi.fn().mockResolvedValue({}) }));
vi.mock("@/lib/ficha/valores_projeto", () => ({
  valoresDeProjetoDaFicha: vi.fn().mockResolvedValue({}),
  brutoDeProjetoDaFicha: vi.fn().mockResolvedValue({}),
  resolverFe02Ref: vi.fn().mockResolvedValue({ valores: {}, invalida: false }),
}));

const FICHA_ID = "11111111-1111-1111-1111-111111111111";

const SPEC: FichaSpec = {
  fe_code: "FE_TESTE",
  familia: "ligantes",
  titulo: "Spec de teste",
  norma_principal: "TEST",
  descricao_brief: "",
  regras_r: [],
  atributos: [{ name: "data_coleta", label: "Data da coleta", tipo: "date", required: false }],
  resultado_bruto: [{ name: "livre", label: "Campo livre", tipo: "number", required: false }],
  formulas: [],
};

function form(atributos: Record<string, unknown>): FormData {
  const fd = new FormData();
  fd.set("fichaId", FICHA_ID);
  fd.set("feCode", "FE_TESTE");
  fd.set("status", "rascunho");
  fd.set("atributos", JSON.stringify(atributos));
  fd.set("resultado_bruto", JSON.stringify({ livre: 1 }));
  return fd;
}

const erro = (s: UpdateFichaBodyState): string => (s && !s.ok ? (s.error ?? "") : "");

describe("updateFichaBodyAction — data da coleta", () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ["Date"], now: new Date("2026-12-16T15:00:00Z") });
    requireUserMock.mockReset().mockResolvedValue({ id: "user-1" });
    requireActiveObraMock.mockReset().mockResolvedValue("obra-1");
    updateFichaBodyMock.mockReset().mockResolvedValue({ id: FICHA_ID, versao: 2 });
    getFichaByIdMock.mockReset().mockResolvedValue(null);
    getSpecMock.mockReset().mockReturnValue(SPEC);
  });
  afterEach(() => vi.useRealTimers());

  it("hoje: grava", async () => {
    const s = await updateFichaBodyAction(null, form({ data_coleta: "2026-12-16" }));
    expect(s?.ok).toBe(true);
    expect(updateFichaBodyMock).toHaveBeenCalledTimes(1);
  });

  it("amanhã: recusa, com frase clara, e não grava", async () => {
    const s = await updateFichaBodyAction(null, form({ data_coleta: "2026-12-17" }));
    expect(erro(s)).toMatch(/Data da coleta/);
    expect(erro(s)).toMatch(/depois de hoje/i);
    expect(updateFichaBodyMock).not.toHaveBeenCalled();
  });

  it("60 dias atrás e 61 dias atrás: os dois gravam (61 só gera alerta na tela)", async () => {
    expect((await updateFichaBodyAction(null, form({ data_coleta: "2026-10-17" })))?.ok).toBe(true);
    expect((await updateFichaBodyAction(null, form({ data_coleta: "2026-10-16" })))?.ok).toBe(true);
    expect(updateFichaBodyMock).toHaveBeenCalledTimes(2);
  });

  it("ficha antiga com data de meses atrás abre e salva sem recusa", async () => {
    getFichaByIdMock.mockResolvedValue({ atributos: { data_coleta: "2026-03-01" }, resultado_bruto: {} });
    const s = await updateFichaBodyAction(null, form({ data_coleta: "2026-03-01" }));
    expect(s?.ok).toBe(true);
  });

  it("data futura que JÁ estava salva e não mudou não impede salvar o resto", async () => {
    getFichaByIdMock.mockResolvedValue({ atributos: { data_coleta: "2026-12-20" }, resultado_bruto: {} });
    const s = await updateFichaBodyAction(null, form({ data_coleta: "2026-12-20" }));
    expect(s?.ok).toBe(true);
  });

  it("virada de dia em Brasília: às 23:59 locais o dia seguinte ainda é futuro; à 00:00 já é hoje", async () => {
    vi.setSystemTime(new Date("2026-12-17T02:59:00Z"));
    expect(erro(await updateFichaBodyAction(null, form({ data_coleta: "2026-12-17" })))).toMatch(/depois de hoje/i);
    vi.setSystemTime(new Date("2026-12-17T03:00:00Z"));
    expect((await updateFichaBodyAction(null, form({ data_coleta: "2026-12-17" })))?.ok).toBe(true);
  });

  it("ficha sem o atributo data_coleta na spec não é julgada", async () => {
    getSpecMock.mockReturnValue({ ...SPEC, atributos: [] });
    const s = await updateFichaBodyAction(null, form({}));
    expect(s?.ok).toBe(true);
  });
});
