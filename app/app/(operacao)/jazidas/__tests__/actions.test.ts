import { describe, it, expect, vi, beforeEach } from "vitest";

const createJazidaMock = vi.fn();
const updateJazidaMock = vi.fn();
const createPontoColetaMock = vi.fn();
const createPontoColetaCamadaMock = vi.fn();
const excluirPontoColetaCamadaMock = vi.fn();
const attachPontoFotoMock = vi.fn();
const revalidatePathMock = vi.fn();

vi.mock("@/lib/auth", () => ({ podeEscrever: vi.fn().mockResolvedValue(true), podeGerirJazida: vi.fn().mockResolvedValue(true), SO_CONSULTA: "so consulta",
  requireUser: async () => ({ id: "user-1" }),
}));
vi.mock("@/lib/jazida/queries", () => ({
  createJazida: (...args: unknown[]) => createJazidaMock(...args),
  updateJazida: (...args: unknown[]) => updateJazidaMock(...args),
  createPontoColeta: (...args: unknown[]) => createPontoColetaMock(...args),
  createPontoColetaCamada: (...args: unknown[]) => createPontoColetaCamadaMock(...args),
  excluirPontoColetaCamada: (...args: unknown[]) => excluirPontoColetaCamadaMock(...args),
  attachPontoFoto: (...args: unknown[]) => attachPontoFotoMock(...args),
}));
vi.mock("next/cache", () => ({
  revalidatePath: (...args: unknown[]) => revalidatePathMock(...args),
}));

import {
  criarJazidaAction,
  salvarJazidaAction,
  criarPontoColetaAction,
  criarCamadaAction,
  anexarPontoFotoAction,
} from "../actions";

const JAZIDA_INPUT = {
  codigo: "J-428B-S-116MG",
  nome_curto: "J428B",
  tipo: "jazida",
  confianca_localizacao: "sem",
};

beforeEach(() => {
  vi.clearAllMocks();
});

describe("criarJazidaAction", () => {
  it("rejeita input inválido sem chamar a query", async () => {
    const result = await criarJazidaAction({ codigo: "" }, null);
    expect(result.ok).toBe(false);
    expect(result.fieldErrors?.codigo).toBeTruthy();
    expect(createJazidaMock).not.toHaveBeenCalled();
  });

  it("sucesso → ok + revalidatePath", async () => {
    createJazidaMock.mockResolvedValue({ id: "j-1" });
    const result = await criarJazidaAction(JAZIDA_INPUT, null);
    expect(result.ok).toBe(true);
    expect(result.id).toBe("j-1");
    expect(revalidatePathMock).toHaveBeenCalledWith("/jazidas");
  });

  it("erro server-side propagado", async () => {
    createJazidaMock.mockResolvedValue({ error: "Já existe uma jazida com este código." });
    const result = await criarJazidaAction(JAZIDA_INPUT, null);
    expect(result.ok).toBe(false);
    expect(result.error).toContain("Já existe");
  });
});

describe("salvarJazidaAction", () => {
  it("sucesso revalida listagem e detalhe", async () => {
    updateJazidaMock.mockResolvedValue({ ok: true });
    const result = await salvarJazidaAction("j-1", JAZIDA_INPUT, null);
    expect(result.ok).toBe(true);
    expect(revalidatePathMock).toHaveBeenCalledWith("/jazidas");
    expect(revalidatePathMock).toHaveBeenCalledWith("/jazidas/j-1");
  });
});

describe("criarPontoColetaAction", () => {
  const JAZIDA_UUID = "00000000-0000-0000-0000-00000000a510";
  const PONTO_INPUT = {
    jazida_id: JAZIDA_UUID,
    codigo: "AM 01",
    data_coleta: "2026-05-12",
    latitude: -19,
    longitude: -41,
  };

  it("rejeita sem coordenadas", async () => {
    const { latitude: _a, longitude: _b, ...semCoords } = PONTO_INPUT;
    const result = await criarPontoColetaAction(semCoords, null);
    expect(result.ok).toBe(false);
    expect(createPontoColetaMock).not.toHaveBeenCalled();
  });

  it("sucesso revalida o detalhe da jazida", async () => {
    createPontoColetaMock.mockResolvedValue({ id: "p-1" });
    const result = await criarPontoColetaAction(PONTO_INPUT, null);
    expect(result.ok).toBe(true);
    expect(revalidatePathMock).toHaveBeenCalledWith(`/jazidas/${JAZIDA_UUID}`);
  });
});

describe("criarCamadaAction", () => {
  it("rejeita ordem não-inteira", async () => {
    const result = await criarCamadaAction("p-1", "j-1", {
      ordem: "0",
      cota_inicial_m: "",
      cota_final_m: "",
      espessura_m: "",
      horizonte_aproveitavel: true,
      descricao: "",
    });
    expect(result.ok).toBe(false);
    expect(createPontoColetaCamadaMock).not.toHaveBeenCalled();
  });

  it("converte vírgula decimal e salva", async () => {
    createPontoColetaCamadaMock.mockResolvedValue({ id: "c-1" });
    const result = await criarCamadaAction("p-1", "j-1", {
      ordem: "1",
      cota_inicial_m: "0",
      cota_final_m: "1,5",
      espessura_m: "1,5",
      horizonte_aproveitavel: true,
      descricao: "Cascalho",
    });
    expect(result.ok).toBe(true);
    expect(createPontoColetaCamadaMock).toHaveBeenCalledWith("p-1", {
      ordem: 1,
      cota_inicial_m: 0,
      cota_final_m: 1.5,
      espessura_m: 1.5,
      horizonte_aproveitavel: true,
      descricao: "Cascalho",
    });
  });
});

describe("anexarPontoFotoAction", () => {
  function fdWith(file: unknown): FormData {
    const fd = new FormData();
    fd.set("ponto_coleta_id", "p-1");
    fd.set("jazida_id", "j-1");
    fd.set("foto", file as File);
    return fd;
  }

  it("rejeita arquivo que não é imagem", async () => {
    const file = new File(["x"], "doc.pdf", { type: "application/pdf" });
    const result = await anexarPontoFotoAction(null, fdWith(file));
    expect(result.ok).toBe(false);
    expect(result.error).toContain("PNG, JPEG ou WEBP");
  });

  it("rejeita SVG declarado como imagem (tipo pelo conteúdo)", async () => {
    const svg = new File(["<svg xmlns='http://www.w3.org/2000/svg'/>"], "x.svg", {
      type: "image/svg+xml",
    });
    const result = await anexarPontoFotoAction(null, fdWith(svg));
    expect(result.ok).toBe(false);
    expect(attachPontoFotoMock).not.toHaveBeenCalled();
  });

  it("rejeita sem arquivo", async () => {
    const result = await anexarPontoFotoAction(null, fdWith(null));
    expect(result.ok).toBe(false);
    expect(attachPontoFotoMock).not.toHaveBeenCalled();
  });

  it("sucesso chama attachPontoFoto", async () => {
    attachPontoFotoMock.mockResolvedValue({ id: "f-1" });
    // T-214 A-02: o tipo vem do conteúdo — assinatura JPEG.
    const file = new File([new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0, 0, 0, 0])], "foto.jpg", {
      type: "image/jpeg",
    });
    const result = await anexarPontoFotoAction(null, fdWith(file));
    expect(result.ok).toBe(true);
    expect(attachPontoFotoMock).toHaveBeenCalledTimes(1);
  });

  it("envio único: leva o identificador até a gravação; sem ele ou fora do formato segue sem", async () => {
    const ENVIO = "9b1f6c1e-3c2a-4d57-8a77-2f0c6f5a1e11";
    attachPontoFotoMock.mockResolvedValue({ id: ENVIO });
    const jpeg = () =>
      new File([new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0, 0, 0, 0])], "foto.jpg", { type: "image/jpeg" });
    const comEnvio = (v: string | null) => {
      const fd = fdWith(jpeg());
      if (v !== null) fd.set("envio_id", v);
      return fd;
    };
    await anexarPontoFotoAction(null, comEnvio(ENVIO));
    await anexarPontoFotoAction(null, comEnvio(ENVIO));
    await anexarPontoFotoAction(null, comEnvio("nao-e-uuid"));
    await anexarPontoFotoAction(null, comEnvio(null));
    expect(attachPontoFotoMock).toHaveBeenNthCalledWith(1, expect.objectContaining({ envioId: ENVIO }));
    expect(attachPontoFotoMock).toHaveBeenNthCalledWith(2, expect.objectContaining({ envioId: ENVIO }));
    expect(attachPontoFotoMock).toHaveBeenNthCalledWith(3, expect.objectContaining({ envioId: undefined }));
    expect(attachPontoFotoMock).toHaveBeenNthCalledWith(4, expect.objectContaining({ envioId: undefined }));
  });
});
