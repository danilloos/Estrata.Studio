import { describe, it, expect, vi, beforeEach } from "vitest";

/**
 * Registrar aplicação (0187): a action decide por `podeRegistrarAplicacao` (a mesma função do botão), não por
 * `podeEscrever`. Apontador e fiscal da usina registram; leitor não. A regra por papel é provada em banco (C766–C772).
 */
const h = vi.hoisted(() => ({
  podeRegistrar: vi.fn<(obra?: string | null) => Promise<boolean>>(),
  podeEscrever: vi.fn<(obra?: string | null) => Promise<boolean>>(),
  criar: vi.fn(),
}));

vi.mock("@/lib/auth", () => ({
  requireUser: async () => ({ id: "u-1" }),
  requireActiveObra: async () => "obra-1",
  podeEscrever: (o?: string | null) => h.podeEscrever(o),
  podeRegistrarAplicacao: (o?: string | null) => h.podeRegistrar(o),
  SO_CONSULTA: "Seu papel nesta obra é só de consulta.",
}));
vi.mock("@/lib/trecho/aplicacao/queries", () => ({ createAplicacao: (...a: unknown[]) => h.criar(...a) }));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("@/lib/anexo/tipo", () => ({ fotoComMimeReal: vi.fn() }));

import { createAplicacaoAction } from "../actions";

beforeEach(() => {
  h.podeRegistrar.mockReset().mockResolvedValue(true);
  h.podeEscrever.mockReset().mockResolvedValue(false);
  h.criar.mockReset();
});

describe("createAplicacaoAction — quem registra", () => {
  it("apontador ou fiscal (podeRegistrarAplicacao sim, podeEscrever não): passa da guarda", async () => {
    const r = await createAplicacaoAction(null, new FormData());
    expect(h.podeRegistrar).toHaveBeenCalled();
    expect(r).not.toEqual({ ok: false, error: "Seu papel nesta obra é só de consulta." });
  });

  it("leitor (podeRegistrarAplicacao não): só consulta, nada é gravado", async () => {
    h.podeRegistrar.mockResolvedValue(false);
    h.podeEscrever.mockResolvedValue(true);
    expect(await createAplicacaoAction(null, new FormData())).toEqual({ ok: false, error: "Seu papel nesta obra é só de consulta." });
    expect(h.criar).not.toHaveBeenCalled();
  });
});
