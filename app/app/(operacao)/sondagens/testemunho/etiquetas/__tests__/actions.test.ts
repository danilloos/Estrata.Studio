import { describe, it, expect, vi, beforeEach } from "vitest";

const h = vi.hoisted(() => ({
  podeEscrever: vi.fn(),
  podeAnular: vi.fn(),
  contexto: vi.fn(),
  reservar: vi.fn(),
  anular: vi.fn(),
  projetoDaReserva: vi.fn(),
  revalidate: vi.fn(),
  requireUser: vi.fn(),
}));

vi.mock("@/lib/auth", () => ({
  requireUser: h.requireUser,
  getActiveObraContext: h.contexto,
  podeEscreverConcessao: h.podeEscrever,
  podeAnularCodigoTestemunho: h.podeAnular,
  SO_CONSULTA: "Seu papel nesta obra é só de consulta. Peça a um gestor para fazer a alteração.",
}));
vi.mock("@/lib/testemunho/queries", () => ({
  reservarCodigos: h.reservar,
  anularCodigo: h.anular,
  projetoDaReserva: h.projetoDaReserva,
}));
vi.mock("next/cache", () => ({ revalidatePath: h.revalidate }));

import { anularCodigoAction, reservarCodigosAction } from "../actions";

const form = (o: Record<string, string>) => {
  const f = new FormData();
  for (const [k, v] of Object.entries(o)) f.set(k, v);
  return f;
};
const ID = "00000000-0000-0000-0000-0000000000f1";

beforeEach(() => {
  vi.clearAllMocks();
  h.requireUser.mockResolvedValue({ id: "u1" });
  h.contexto.mockResolvedValue({ projetoId: "p1" });
  h.podeEscrever.mockResolvedValue(true);
  h.podeAnular.mockResolvedValue(true);
});

describe("reservarCodigosAction", () => {
  it("confere a sessão antes de tudo", async () => {
    h.requireUser.mockRejectedValue(new Error("NEXT_REDIRECT"));
    await expect(reservarCodigosAction(null, form({ quantidade: "3" }))).rejects.toThrow("NEXT_REDIRECT");
    expect(h.reservar).not.toHaveBeenCalled();
  });

  it("reserva na concessão da obra ativa e devolve o lote", async () => {
    h.reservar.mockResolvedValue({ ok: true, loteId: "L1", codigos: ["CP-0001", "CP-0002", "CP-0003"] });
    const r = await reservarCodigosAction(null, form({ quantidade: "3" }));
    expect(h.podeEscrever).toHaveBeenCalledWith("p1");
    expect(h.reservar).toHaveBeenCalledWith("p1", 3);
    expect(r).toEqual({ ok: true, loteId: "L1", total: 3 });
    expect(h.revalidate).toHaveBeenCalledWith("/sondagens/testemunho/etiquetas");
  });

  it("quantidade fora de 1 a 50 nem chama o banco", async () => {
    for (const q of ["0", "51", "x", ""]) {
      const r = await reservarCodigosAction(null, form({ quantidade: q }));
      expect(r).toMatchObject({ ok: false, fieldErrors: { quantidade: expect.stringMatching(/1 a 50/) } });
    }
    expect(h.reservar).not.toHaveBeenCalled();
  });

  it("papel sem permissão: frase de consulta, sem chamar o banco", async () => {
    h.podeEscrever.mockResolvedValue(false);
    const r = await reservarCodigosAction(null, form({ quantidade: "3" }));
    expect(r).toMatchObject({ ok: false, error: expect.stringMatching(/consulta|permiss/i) });
    expect(h.reservar).not.toHaveBeenCalled();
  });

  it("obra sem concessão: recusa com explicação", async () => {
    h.contexto.mockResolvedValue({ projetoId: null });
    const r = await reservarCodigosAction(null, form({ quantidade: "3" }));
    expect(r).toMatchObject({ ok: false, error: expect.stringMatching(/concessão/i) });
  });

  it("erro do banco volta como frase", async () => {
    h.reservar.mockResolvedValue({ ok: false, error: "Sem permissão para reservar." });
    expect(await reservarCodigosAction(null, form({ quantidade: "3" }))).toEqual({ ok: false, error: "Sem permissão para reservar." });
  });
});

describe("anularCodigoAction", () => {
  it("anula pela concessão da própria reserva, com o mesmo teste de permissão da tela", async () => {
    h.projetoDaReserva.mockResolvedValue("p9");
    h.anular.mockResolvedValue({ ok: true });
    const r = await anularCodigoAction(null, form({ reservaId: ID, motivo: "  não usado em campo " }));
    expect(h.podeAnular).toHaveBeenCalledWith("p9");
    expect(h.anular).toHaveBeenCalledWith(ID, "não usado em campo");
    expect(r).toEqual({ ok: true });
    expect(h.revalidate).toHaveBeenCalledWith("/sondagens/testemunho/etiquetas");
  });

  it("sem motivo ou com reserva inválida nem chama o banco", async () => {
    expect(await anularCodigoAction(null, form({ reservaId: ID, motivo: "  " }))).toMatchObject({
      ok: false,
      fieldErrors: { motivo: expect.any(String) },
    });
    expect(await anularCodigoAction(null, form({ reservaId: "abc", motivo: "ok" }))).toMatchObject({ ok: false });
    expect(h.anular).not.toHaveBeenCalled();
  });

  it("quem não é gestor nem administrador é recusado", async () => {
    h.projetoDaReserva.mockResolvedValue("p9");
    h.podeAnular.mockResolvedValue(false);
    const r = await anularCodigoAction(null, form({ reservaId: ID, motivo: "ok" }));
    expect(r).toMatchObject({ ok: false, error: expect.stringMatching(/gestor|administrador/i) });
    expect(h.anular).not.toHaveBeenCalled();
  });

  it("reserva que o usuário não enxerga (RLS): não encontrada", async () => {
    h.projetoDaReserva.mockResolvedValue(null);
    const r = await anularCodigoAction(null, form({ reservaId: ID, motivo: "ok" }));
    expect(r).toMatchObject({ ok: false, error: expect.stringMatching(/não encontrado/i) });
    expect(h.anular).not.toHaveBeenCalled();
  });
});
