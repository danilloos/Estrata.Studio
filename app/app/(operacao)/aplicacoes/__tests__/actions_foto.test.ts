import { describe, it, expect, vi, beforeEach } from "vitest";

/**
 * Foto da aplicação (0189): a action decide por `podeAnexarFotoAplicacao(aplicação)` (a mesma função do painel). Apontador
 * e fiscal anexam no que registraram; nos outros, recebem a frase da regra e nada é enviado. Os limites do servidor (8 MB,
 * tipo pelo conteúdo) valem para todos os papéis. O comportamento por papel e autor em banco: C800 a C806.
 */
const h = vi.hoisted(() => ({
  FRASE: "As fotos desta aplicação são anexadas por quem a registrou, pelo gestor ou pelo operador.",
  pode: vi.fn<(id?: string | null) => Promise<boolean>>(),
  anexar: vi.fn(),
  mime: vi.fn(),
}));

vi.mock("@/lib/auth", () => ({
  requireUser: async () => ({ id: "u-1" }),
  requireActiveObra: async () => "obra-1",
  podeEscrever: async () => false,
  podeRegistrarAplicacao: async () => true,
  podeAnexarFotoAplicacao: (id?: string | null) => h.pode(id),
  SO_CONSULTA: "Seu papel nesta obra é só de consulta.",
  SO_QUEM_REGISTROU_FOTOS: h.FRASE,
}));
vi.mock("@/lib/trecho/aplicacao/queries", () => ({
  createAplicacao: vi.fn(),
  attachAplicacaoFoto: (...a: unknown[]) => h.anexar(...a),
}));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("@/lib/anexo/tipo", () => ({ fotoComMimeReal: (f: File) => h.mime(f) }));

import { anexarFotoAction } from "../actions";

const FRASE = h.FRASE;

const foto = (bytes: number) => new File([new Uint8Array(bytes)], "pista.jpg", { type: "image/jpeg" });
const form = (f: File | null, id = "ap-1") => {
  const fd = new FormData();
  fd.set("aplicacao_id", id);
  if (f) fd.set("foto", f);
  return fd;
};

beforeEach(() => {
  h.pode.mockReset().mockResolvedValue(true);
  h.anexar.mockReset().mockResolvedValue({ id: "anexo-1" });
  h.mime.mockReset().mockImplementation(async (f: File) => ({ ok: true, file: f }));
});

describe("anexarFotoAction — quem anexa (0189)", () => {
  it("quem pode (autor apontador/fiscal, ou quem escreve): anexa e a decisão é pela aplicação do formulário", async () => {
    expect(await anexarFotoAction(null, form(foto(1000), "ap-9"))).toEqual({ ok: true, anexoId: "anexo-1" });
    expect(h.pode).toHaveBeenCalledWith("ap-9");
    expect(h.anexar).toHaveBeenCalledTimes(1);
  });

  it("quem não pode (aplicação de outro): recebe a frase da regra e nada é enviado", async () => {
    h.pode.mockResolvedValue(false);
    expect(await anexarFotoAction(null, form(foto(1000)))).toEqual({ ok: false, error: FRASE });
    expect(h.anexar).not.toHaveBeenCalled();
  });

  it("os limites do servidor valem para quem agora pode: acima de 8 MB e arquivo vazio são recusados", async () => {
    expect(await anexarFotoAction(null, form(foto(8 * 1024 * 1024 + 1)))).toEqual({ ok: false, error: "Foto acima de 8 MB." });
    expect(await anexarFotoAction(null, form(null))).toEqual({ ok: false, error: "Selecione uma foto." });
    expect(h.anexar).not.toHaveBeenCalled();
  });

  it("tipo pelo conteúdo: arquivo que não é imagem é recusado", async () => {
    h.mime.mockResolvedValue({ ok: false, error: "Arquivo não é uma imagem." });
    expect(await anexarFotoAction(null, form(foto(1000)))).toEqual({ ok: false, error: "Arquivo não é uma imagem." });
    expect(h.anexar).not.toHaveBeenCalled();
  });

  it("sem identificar a aplicação: recusa antes de consultar a permissão", async () => {
    expect((await anexarFotoAction(null, form(foto(1000), "")))?.ok).toBe(false);
    expect(h.anexar).not.toHaveBeenCalled();
  });
});
