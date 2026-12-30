import { describe, it, expect, vi, beforeEach } from "vitest";

/**
 * Cadastro manual (0204, fatia 6): a action decide por `podeGerirAplicacao` (a mesma função do botão), não por
 * `podeEscrever`. Só gestor e administrador cadastram à mão; apontador, fiscal, operador e leitor não. A regra por papel
 * é provada em banco (C1001–C1003). Substitui a regra da 0187 (`podeRegistrarAplicacao`, removida).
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
  podeGerirAplicacao: (o?: string | null) => h.podeRegistrar(o),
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
  it("gestor ou administrador (podeGerirAplicacao sim): passa da guarda", async () => {
    const r = await createAplicacaoAction(null, new FormData());
    expect(h.podeRegistrar).toHaveBeenCalled();
    expect(r).not.toMatchObject({ error: expect.stringMatching(/só o gestor/i) });
  });

  it("apontador, fiscal, operador ou leitor (podeGerirAplicacao não): nada é gravado, mesmo se podeEscrever", async () => {
    h.podeRegistrar.mockResolvedValue(false);
    h.podeEscrever.mockResolvedValue(true);
    expect(await createAplicacaoAction(null, new FormData())).toMatchObject({ ok: false, error: expect.stringMatching(/só o gestor/i) });
    expect(h.criar).not.toHaveBeenCalled();
  });
});

describe("createAplicacaoAction — envio único (0199)", () => {
  const ENVIO = "9b1f6c1e-3c2a-4d57-8a77-2f0c6f5a1e11";
  const valido = (envio?: string) => {
    const fd = new FormData();
    for (const [k, v] of Object.entries({
      rodovia: "SP-150", km_inicial: "20", km_final: "21", sentido: "crescente", pista: "principal", faixa: "faixa_a",
      latitude: "-22.5", longitude: "-46.6", data_aplicacao: "2026-08-15", motivo_aplicacao: "manutencao_corretiva",
      espessura_mm: "50", area_m2: "1000", quantidade_t: "120",
    })) fd.set(k, v);
    if (envio) fd.set("envio_id", envio);
    return fd;
  };

  it("leva o identificador do envio para a gravação; o segundo envio devolve a mesma aplicação, sem erro", async () => {
    h.criar.mockResolvedValue({ id: ENVIO });
    const a = await createAplicacaoAction(null, valido(ENVIO));
    const b = await createAplicacaoAction(null, valido(ENVIO));
    expect(a).toEqual({ ok: true, aplicacaoId: ENVIO });
    expect(b).toEqual(a);
    expect(h.criar.mock.calls[0][3]).toBe(ENVIO);
    expect(h.criar.mock.calls[1][3]).toBe(ENVIO);
  });

  it("sem identificador válido (tela antiga ou texto qualquer): grava sem identificador, como antes", async () => {
    h.criar.mockResolvedValue({ id: "ap-1" });
    await createAplicacaoAction(null, valido());
    await createAplicacaoAction(null, valido("isto-nao-e-uuid"));
    expect(h.criar.mock.calls[0][3]).toBeUndefined();
    expect(h.criar.mock.calls[1][3]).toBeUndefined();
  });
});
