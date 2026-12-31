import { beforeEach, describe, expect, it, vi } from "vitest";

const lerAmostraDeJazida = vi.fn();
vi.mock("@/lib/auth", () => ({ requireUser: async () => ({ id: "u-1" }) }));
vi.mock("@/lib/amostra_campo/queries", () => ({ lerAmostra: async () => ({ ok: true, amostra: null }), lerHistorico: async () => ({ registros: [], fichas: [] }) }));
vi.mock("@/lib/jazida_amostragem/queries", () => ({ lerAmostraDeJazida: (id: string) => lerAmostraDeJazida(id) }));
vi.mock("@/lib/laboratorio/queries", () => ({ listLaboratorios: async () => [] }));
vi.mock("next/navigation", () => ({
  notFound: () => {
    throw new Error("404");
  },
  redirect: (para: string) => {
    throw new Error(`para ${para}`);
  },
}));
vi.mock("../MudarAmostra", () => ({}));

import AmostraPage from "../page";

const ID = "11111111-1111-4111-8111-111111111111";
const abrir = () => AmostraPage({ params: Promise.resolve({ id: ID }), searchParams: Promise.resolve({}) });

describe("QR da etiqueta de amostra de jazida", () => {
  beforeEach(() => lerAmostraDeJazida.mockReset());

  it("leva à jazida quando a amostra é de jazida", async () => {
    lerAmostraDeJazida.mockResolvedValue({ jazidaId: "j-1" });
    await expect(abrir()).rejects.toThrow("para /jazidas/j-1");
    expect(lerAmostraDeJazida).toHaveBeenCalledWith(ID);
  });

  it("dá página não encontrada quando não é de lugar nenhum", async () => {
    lerAmostraDeJazida.mockResolvedValue(null);
    await expect(abrir()).rejects.toThrow("404");
  });
});
