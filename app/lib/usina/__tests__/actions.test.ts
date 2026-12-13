import { describe, it, expect, vi, beforeEach } from "vitest";

const h = vi.hoisted(() => ({
  podeGerirUsina: vi.fn(),
  getUsinaById: vi.fn(),
  definirCodigoUsina: vi.fn(),
  definirLocalizacaoUsina: vi.fn(),
}));

vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("@/lib/auth", () => ({
  requireActiveObra: async () => "obra-A",
  podeGerirUsina: h.podeGerirUsina,
}));
vi.mock("../queries", () => ({
  getUsinaById: h.getUsinaById,
  definirCodigoUsina: h.definirCodigoUsina,
  definirLocalizacaoUsina: h.definirLocalizacaoUsina,
}));

import { definirCodigoUsinaAction, definirLocalizacaoUsinaAction } from "../actions";

describe("definirLocalizacaoUsinaAction (T-250 4b-d)", () => {
  beforeEach(() => h.definirLocalizacaoUsina.mockResolvedValue({ ok: true }));

  it("sem podeGerirUsina (mesma função do botão): recusa antes de gravar", async () => {
    h.podeGerirUsina.mockResolvedValue(false);
    expect(await definirLocalizacaoUsinaAction("u-1", "-12.97", "-38.5")).toMatchObject({ ok: false });
    expect(h.podeGerirUsina).toHaveBeenCalledWith("obra-A");
    expect(h.definirLocalizacaoUsina).not.toHaveBeenCalled();
  });

  it("usina que não atende a obra ativa: recusa", async () => {
    h.getUsinaById.mockResolvedValue(null);
    expect(await definirLocalizacaoUsinaAction("u-B", "-12.97", "-38.5")).toMatchObject({ ok: false });
    expect(h.definirLocalizacaoUsina).not.toHaveBeenCalled();
  });

  it("fora da faixa ou vazio: recusa (lat -90..90, lng -180..180)", async () => {
    for (const [lat, lng] of [["95", "-38.5"], ["-12.97", "181"], ["", "-38.5"], ["-12.97", ""], ["abc", "1"]]) {
      expect(await definirLocalizacaoUsinaAction("u-1", lat, lng)).toMatchObject({ ok: false });
    }
    expect(h.definirLocalizacaoUsina).not.toHaveBeenCalled();
  });

  it("válida (aceita vírgula decimal): grava só latitude e longitude", async () => {
    expect(await definirLocalizacaoUsinaAction("u-1", "-12,970000", "-38.5")).toEqual({ ok: true, id: "u-1" });
    expect(h.definirLocalizacaoUsina).toHaveBeenCalledWith("u-1", -12.97, -38.5);
  });
});

beforeEach(() => {
  vi.clearAllMocks();
  h.podeGerirUsina.mockResolvedValue(true);
  h.getUsinaById.mockResolvedValue({ id: "u-1", nome: "Usina", codigo: null });
  h.definirCodigoUsina.mockResolvedValue({ ok: true });
});

describe("definirCodigoUsinaAction (T-250)", () => {
  it("sem podeGerirUsina: recusa antes de gravar", async () => {
    h.podeGerirUsina.mockResolvedValue(false);
    expect(await definirCodigoUsinaAction("u-1", "NOV01")).toMatchObject({ ok: false });
    expect(h.definirCodigoUsina).not.toHaveBeenCalled();
  });

  it("usina que não atende a obra ativa (só da obra B): recusa", async () => {
    h.getUsinaById.mockResolvedValue(null);
    const r = await definirCodigoUsinaAction("u-da-obra-B", "NOV01");
    expect(r).toMatchObject({ ok: false });
    expect(h.getUsinaById).toHaveBeenCalledWith("u-da-obra-B", "obra-A");
    expect(h.definirCodigoUsina).not.toHaveBeenCalled();
  });

  it("código inválido (menos de 3, mais de 6, vazio): recusa", async () => {
    for (const ruim of ["AB", "ABCDEFG", ""]) {
      expect(await definirCodigoUsinaAction("u-1", ruim)).toMatchObject({ ok: false });
    }
    expect(h.definirCodigoUsina).not.toHaveBeenCalled();
  });

  it("código válido: normaliza e grava", async () => {
    expect(await definirCodigoUsinaAction("u-1", " nov-01 ")).toEqual({ ok: true, id: "u-1" });
    expect(h.definirCodigoUsina).toHaveBeenCalledWith("u-1", "NOV01");
  });

  it("erro do banco volta ao usuário", async () => {
    h.definirCodigoUsina.mockResolvedValue({ ok: false, error: "Já existe uma usina com este código neste cliente." });
    expect(await definirCodigoUsinaAction("u-1", "NOV01")).toEqual({
      ok: false,
      error: "Já existe uma usina com este código neste cliente.",
    });
  });
});
